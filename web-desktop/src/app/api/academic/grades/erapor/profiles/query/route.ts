import type { NextRequest } from "next/server";
import { requireAnyWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { listEraporProfiles } from "@/lib/services/erapor-profile";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireAnyWebPermission(request, [
      "grades.view",
      "grades.manage",
      "grades.erapor_mapper",
    ]);
    await ensureServerDatabaseInitialized();
    return noStoreJson(await listEraporProfiles(getServerDatabase()));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
