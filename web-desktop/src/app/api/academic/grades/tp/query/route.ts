import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAnyWebPermission } from "@/lib/server/auth/authorize";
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
import { listMasterTp } from "@/lib/services/master-tp";
import type { Semester } from "@/types/grades";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    id_tahun_ajaran: z.string().max(160).nullish(),
    semester: z.enum(["Ganjil", "Genap"]).nullish(),
    id_unit: z.string().max(160).nullish(),
    fase: z.string().max(20).nullish(),
    id_mapel: z.string().max(160).nullish(),
    hanya_aktif: z.boolean().optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireAnyWebPermission(request, [
      "grades.view",
      "grades.manage",
      "grades.configure",
      "teaching_journal.view",
      "teaching_journal.manage",
    ]);
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Filter Master TP tidak valid." },
        400,
      );
    }
    return noStoreJson(
      await listMasterTp(getServerDatabase(), {
        ...parsed.data,
        semester: (parsed.data.semester ?? null) as Semester | null,
      }),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
