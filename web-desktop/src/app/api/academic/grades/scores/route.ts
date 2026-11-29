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
import { saveScores } from "@/lib/services/grades";
import type { SimpanNilaiDraft } from "@/types/grades";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.manage");
    await ensureServerDatabaseInitialized();

    const draft = await readJsonBody<SimpanNilaiDraft>(request);
    const client = getServerDatabase();
    // T-34: tanpa izin semua guru, hanya penilaian dari tugas sendiri.
    await periksaCakupanNilai(client, actor, String(draft.id_penilaian ?? ""));
    await tolakNilaiTerkunci(client, actor, String(draft.id_penilaian ?? ""));
    const hasil = await saveScores(client, draft);
    return noStoreJson({ sukses: true, ...hasil });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
