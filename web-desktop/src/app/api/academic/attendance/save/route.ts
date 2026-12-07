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
import {
  idGuruPresensi,
  periksaSuntingPresensi,
  periksaTanggalPresensi,
} from "@/lib/services/cakupan-guru";
import {
  type SaveClassAttendanceDraft,
  saveClassAttendance,
} from "@/lib/services/class-attendance";
import { IZIN_PRESENSI_SEMUA_GURU } from "@/lib/validations/cakupan-guru";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "class_attendance.manage",
    );
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody<
      { draft?: SaveClassAttendanceDraft } & SaveClassAttendanceDraft
    >(request);
    const draft = body?.draft || body;

    if (!draft || !draft.id_rombel || !draft.id_mapel || !draft.tanggal) {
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
