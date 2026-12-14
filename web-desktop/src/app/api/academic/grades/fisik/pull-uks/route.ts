import type { NextRequest } from "next/server";
import {
  requireAnyWebPermission,
  requireWebPermission,
} from "@/lib/server/auth/authorize";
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
import { pullFisikDariUks } from "@/lib/services/non-intrakurikuler";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "uks.view");
    const actor = await requireAnyWebPermission(request, [
      "grades.homeroom",
      "grades.manage_all",
    ]);
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody(request);
    return noStoreJson(
      await pullFisikDariUks(getServerDatabase(), actor, body),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
