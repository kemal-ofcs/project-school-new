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
import { logAnalyticsExport } from "@/lib/services/executive-analytics";
import { analyticsAuditLogRequestSchema } from "@/lib/validations/executive-analytics";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "analytics.export");
    await ensureServerDatabaseInitialized();

    const body = await readJsonBody<unknown>(request);
    const parsed = analyticsAuditLogRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiRequestError("Payload audit ekspor tidak valid.", 400);
    }

    const client = getServerDatabase();
    const result = await logAnalyticsExport(client, actor, parsed.data);
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
