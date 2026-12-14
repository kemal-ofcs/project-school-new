import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { periksaSimpanJurnal } from "@/lib/services/cakupan-guru";
import { saveTeachingJournal } from "@/lib/services/teaching-journal";

export const runtime = "nodejs";

const draftSchema = z
  .object({
    id_jurnal: z.string().max(200).nullish(),
    id_presensi_mapel: z.string().trim().min(1).max(200),
    materi_disampaikan: z.string().max(4000).nullish(),
    kendala: z.string().max(4000).nullish(),
    tindak_lanjut: z.string().max(4000).nullish(),
    paraf_nama: z.string().max(200).nullish(),
    terapkan_gabungan: z.boolean().optional(),
    tp_ids: z.array(z.string().max(120)).max(50).nullish(),
  })
  .strict();

const bodySchema = z.union([
  z.object({ draft: draftSchema }).strict(),
  draftSchema,
]);

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "teaching_journal.manage",
    );
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError("Data jurnal mengajar tidak valid.", 400);
    }
    const rawDraft = "draft" in parsed.data ? parsed.data.draft : parsed.data;
    const draft = {
      ...rawDraft,
      id_jurnal: rawDraft.id_jurnal ?? undefined,
    };

    // T-63: tanpa `teaching_journal.manage_all`, jurnal hanya boleh diisi oleh
    // guru pemilik sesi dalam jendela 7 hari dan nama paraf dikunci ke guru itu.
    const { parafNama } = await periksaSimpanJurnal(
      getServerDatabase(),
      actor,
      {
        id_jurnal: draft.id_jurnal,
        id_presensi_mapel: draft.id_presensi_mapel,
        paraf_nama: draft.paraf_nama,
      },
    );

    const result = await saveTeachingJournal(actor.username, {
      id_jurnal: draft.id_jurnal,
      id_presensi_mapel: draft.id_presensi_mapel,
      materi_disampaikan: draft.materi_disampaikan,
      kendala: draft.kendala,
      tindak_lanjut: draft.tindak_lanjut,
      paraf_nama: parafNama,
      terapkan_gabungan:
        "terapkan_gabungan" in draft && draft.terapkan_gabungan === true,
      tp_ids: draft.tp_ids,
    });
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
