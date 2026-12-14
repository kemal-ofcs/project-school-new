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
import { deleteMasterTp } from "@/lib/services/master-tp";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    idTp: z.string().trim().min(1).max(160),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireAnyWebPermission(request, [
      "grades.manage",
      "grades.configure",
    ]);
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson({ sukses: false, pesan: "ID TP tidak valid." }, 400);
    }
    return noStoreJson(
      await deleteMasterTp(getServerDatabase(), actor, parsed.data.idTp),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
