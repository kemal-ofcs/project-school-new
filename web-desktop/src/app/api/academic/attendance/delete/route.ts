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
import { periksaHapusPresensi } from "@/lib/services/cakupan-guru";
import { deleteClassAttendance } from "@/lib/services/class-attendance";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    // T-64: selaras dengan Rust & `SENSITIVE_MUTATION_PERMISSIONS`, bukan khusus
    // Superadmin; role tanpa `class_attendance.manage_all` hanya bisa menghapus
    // sesi miliknya sendiri.
    const actor = await requireWebPermission(
      request,
      "class_attendance.delete",
    );
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody<{
      id_presensi_mapel?: string;
      idPresensiMapel?: string;
    }>(request);
    const id = body?.idPresensiMapel || body?.id_presensi_mapel;

    if (!id || typeof id !== "string") {
      throw new ApiRequestError("id_presensi_mapel wajib disertakan.", 400);
    }

    await periksaHapusPresensi(getServerDatabase(), actor, id);
    const result = await deleteClassAttendance(id);
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
