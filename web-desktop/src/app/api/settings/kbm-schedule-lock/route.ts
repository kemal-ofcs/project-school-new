import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { saveKbmScheduleLock } from "@/lib/services/hari-khusus";

export const runtime = "nodejs";

const lockSchema = z
  .object({
    aktif: z.boolean(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "settings.manage");
    await ensureServerDatabaseInitialized();

    const parsed = lockSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError(
        "Payload sakelar kunci jadwal KBM tidak valid.",
        400,
      );
    }

    return noStoreJson(await saveKbmScheduleLock(parsed.data.aktif));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
