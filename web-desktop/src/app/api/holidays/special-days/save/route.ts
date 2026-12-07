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
import { saveSpecialDays } from "@/lib/services/hari-khusus";

export const runtime = "nodejs";

const saveSchema = z
  .object({
    items: z.array(z.unknown()),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "holidays.manage");
    await ensureServerDatabaseInitialized();

    const parsed = saveSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError("Payload daftar hari khusus tidak valid.", 400);
    }

    return noStoreJson(await saveSpecialDays(parsed.data.items));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
