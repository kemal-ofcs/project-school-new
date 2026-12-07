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
import {
  idGuruPresensi,
  periksaSuntingPresensi,
  periksaTanggalPresensi,
} from "@/lib/services/cakupan-guru";
import {
  type StudentAttendanceDraftItem,
  saveClassAttendance,
} from "@/lib/services/class-attendance";
import { IZIN_PRESENSI_SEMUA_GURU } from "@/lib/validations/cakupan-guru";

export const runtime = "nodejs";

const itemSchema = z
  .object({
    id_siswa: z.string().max(200),
    status: z.string().max(40),
    catatan: z.string().max(1000).nullish(),
  })
  .strict();

const draftSchema = z
  .object({
    id_presensi_mapel: z.string().max(200).nullish(),
    id_tahun_ajaran: z.string().max(200),
    id_rombel: z.string().max(200),
    id_mapel: z.string().max(200),
    id_guru: z.string().max(200),
    tanggal: z.string().max(20),
    jam_ke: z.string().max(20),
    materi_pokok: z.string().max(2000).nullish(),
    catatan: z.string().max(2000).nullish(),
    items: z.array(itemSchema).max(2000),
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
      "class_attendance.manage",
    );
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError("Data presensi tidak valid.", 400);
    }
    const rawDraft = "draft" in parsed.data ? parsed.data.draft : parsed.data;
    const draft = {
      ...rawDraft,
      id_presensi_mapel: rawDraft.id_presensi_mapel ?? undefined,
      items: rawDraft.items.map((item) => ({
        ...item,
        status: item.status as StudentAttendanceDraftItem["status"],
      })),
    };

    if (!draft.id_rombel || !draft.id_mapel || !draft.tanggal) {
      throw new ApiRequestError("Data presensi tidak lengkap.", 400);
    }

    // T-32/T-36/T-62: tanpa izin semua guru, presensi dicatat atas nama akun
    // sendiri (hari ini s.d. 7 hari lalu), dan penyuntingan sesi lama hanya
    // boleh atas sesi milik sendiri yang masih dalam jendela 7 hari.
    const client = getServerDatabase();
    const idGuru = idGuruPresensi(actor, draft.id_guru);
    await periksaSuntingPresensi(client, actor, draft.id_presensi_mapel);
    await periksaTanggalPresensi(client, actor, draft.tanggal);
    const semuaGuru =
      actor.isSuperadmin ||
      actor.permissions.includes(IZIN_PRESENSI_SEMUA_GURU);
    const result = await saveClassAttendance(
      {
        ...draft,
        id_guru: idGuru,
      },
      { semuaGuru },
    );
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
