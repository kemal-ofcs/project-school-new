import type { NextRequest } from "next/server";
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

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "teaching_journal.manage",
    );
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody<{
      draft?: {
        id_jurnal?: string;
        id_presensi_mapel: string;
        materi_disampaikan?: string | null;
        kendala?: string | null;
        tindak_lanjut?: string | null;
        paraf_nama?: string | null;
        terapkan_gabungan?: boolean;
      };
      id_jurnal?: string;
      id_presensi_mapel?: string;
      materi_disampaikan?: string | null;
      kendala?: string | null;
      tindak_lanjut?: string | null;
      paraf_nama?: string | null;
    }>(request);

    const draft = body?.draft || body;
    if (!draft || !draft.id_presensi_mapel) {
      throw new ApiRequestError("Tautan sesi presensi mapel wajib diisi.", 400);
    }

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
    });
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
