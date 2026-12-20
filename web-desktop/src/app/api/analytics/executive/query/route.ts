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
import { getExecutiveAnalytics } from "@/lib/services/executive-analytics";
import { executiveAnalyticsFilterSchema } from "@/lib/validations/executive-analytics";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "analytics.dashboard.view",
    );
    await ensureServerDatabaseInitialized();

    const body = await readJsonBody<unknown>(request).catch(() => ({}));
    const parsed = executiveAnalyticsFilterSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiRequestError("Filter analitik tidak valid.", 400);
    }

    const client = getServerDatabase();
    const result = await getExecutiveAnalytics(client, actor, parsed.data);
    return noStoreJson({ sukses: true, data: result });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
