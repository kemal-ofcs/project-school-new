import type { NextRequest } from "next/server";
import { z } from "zod";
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
import { classWorkspace } from "@/lib/services/intrakurikuler";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1).max(160),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1).max(160),
    id_mapel: z.string().trim().min(1).max(160),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.view");
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan workspace penilaian tidak valid." },
        400,
      );
    }
    const d = parsed.data;
    return noStoreJson(
      await classWorkspace(
        getServerDatabase(),
        actor,
        d.id_tahun_ajaran,
        d.semester,
        d.id_rombel,
        d.id_mapel,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
