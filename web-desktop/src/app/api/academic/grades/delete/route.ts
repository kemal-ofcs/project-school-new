import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  periksaCakupanNilai,
  tolakNilaiTerkunci,
} from "@/lib/services/cakupan-guru";
import { deleteAssessment } from "@/lib/services/grades";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.delete");
    await ensureServerDatabaseInitialized();

    const { idPenilaian } = await readJsonBody<{ idPenilaian: string }>(
      request,
    );
    const id = String(idPenilaian ?? "").trim();
    if (!id) {
      return noStoreJson(
        { sukses: false, pesan: "ID penilaian wajib diisi." },
        400,
      );
    }
    const db = getServerDatabase();
    await periksaCakupanNilai(db, actor, id);
    await tolakNilaiTerkunci(db, actor, id);
    await deleteAssessment(db, id);
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
