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
  periksaCakupanPenilaian,
  tolakNilaiTerkunci,
} from "@/lib/services/cakupan-guru";
import { saveAssessment } from "@/lib/services/grades";
import type { PenilaianDraft } from "@/types/grades";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.manage");
    await ensureServerDatabaseInitialized();

    const draft = await readJsonBody<PenilaianDraft>(request);
    const client = getServerDatabase();
    // T-34: tanpa izin semua guru, hanya mapel/rombel yang ditugaskan.
    const idGuru = await periksaCakupanPenilaian(client, actor, draft);
    // T-40: semester terkunci hanya bisa diubah pemegang izin semua guru.
    await tolakNilaiTerkunci(client, actor, String(draft.id_penilaian ?? ""), {
      idTahunAjaran: String(draft.id_tahun_ajaran ?? ""),
      semester: String(draft.semester ?? ""),
    });
    const hasil = await saveAssessment(client, { ...draft, id_guru: idGuru });
    return noStoreJson({ sukses: true, ...hasil });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
