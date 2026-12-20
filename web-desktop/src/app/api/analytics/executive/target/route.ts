import type { NextRequest } from "next/server";
import { requireAnyWebPermission } from "@/lib/server/auth/authorize";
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
import { saveAnalyticsTarget } from "@/lib/services/executive-analytics";
import { analyticsTargetSchema } from "@/lib/validations/executive-analytics";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireAnyWebPermission(request, [
      "analytics.scope.all",
      "settings.manage",
    ]);
    await ensureServerDatabaseInitialized();

    const body = await readJsonBody<unknown>(request);
    const parsed = analyticsTargetSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiRequestError(
        "Target kehadiran harus antara 50% sampai 100%.",
        400,
      );
    }

    const client = getServerDatabase();
    const result = await saveAnalyticsTarget(
      client,
      parsed.data.targetKehadiranPersen,
    );
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
