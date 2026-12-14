import type { NextRequest } from "next/server";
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
import { getHomeroomWorkspace } from "@/lib/services/rapor-beku";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireAnyWebPermission(request, [
      "grades.homeroom",
      "grades.view",
      "grades.manage_all",
    ]);
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody(request);
    return noStoreJson(
      await getHomeroomWorkspace(getServerDatabase(), actor, body),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
