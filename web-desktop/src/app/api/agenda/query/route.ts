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
import { ambilKalenderTerpadu } from "@/lib/services/agenda-radar";
import { KalenderQuerySchema } from "@/lib/validations/agenda-radar";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const user = await requireWebPermission(request, "calendar.view");
    await ensureServerDatabaseInitialized();

    const raw = await readJsonBody<unknown>(request);
    const parsed = KalenderQuerySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiRequestError(
        parsed.error.issues[0]?.message ?? "Parameter kalender tidak valid.",
        400,
      );
    }

    const client = getServerDatabase();
    const data = await ambilKalenderTerpadu(client, user, parsed.data);
    return noStoreJson({ sukses: true, ...data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
