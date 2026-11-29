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
import { setLock } from "@/lib/services/nilai-akhir";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    idTahunAjaran: z.string().trim().min(1).max(80),
    semester: z.enum(["Ganjil", "Genap"]),
    terkunci: z.boolean(),
  })
  .strict();

/** Kunci atau buka nilai satu semester (T-40). Cerminan `desktop_grade_set_lock`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "grades.configure");
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan kunci nilai tidak valid." },
        400,
      );
    }
    return noStoreJson(
      await setLock(
        getServerDatabase(),
        parsed.data.idTahunAjaran,
        parsed.data.semester,
        parsed.data.terkunci,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
