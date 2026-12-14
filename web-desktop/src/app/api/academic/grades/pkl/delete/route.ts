import type { NextRequest } from "next/server";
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
import { deletePklSmk } from "@/lib/services/non-intrakurikuler";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.pkl");
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody(request);
    return noStoreJson(await deletePklSmk(getServerDatabase(), actor, body));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
