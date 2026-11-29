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
  periksaTanggalPresensi,
} from "@/lib/services/cakupan-guru";
import {
  type SaveClassAttendanceDraft,
  saveClassAttendance,
} from "@/lib/services/class-attendance";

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

    // T-32: tanpa izin semua guru, presensi dicatat atas nama akun sendiri,
    // dan T-36: hanya untuk hari ini sampai 7 hari lalu.
    await periksaTanggalPresensi(getServerDatabase(), actor, draft.tanggal);
    const result = await saveClassAttendance({
      ...draft,
      id_guru: idGuruPresensi(actor, draft.id_guru),
    });
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
