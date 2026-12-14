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
import { deleteEkskulScore } from "@/lib/services/non-intrakurikuler";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "grades.extracurricular");
    await ensureServerDatabaseInitialized();
    const body = await readJsonBody(request);
    return noStoreJson(
      await deleteEkskulScore(getServerDatabase(), actor, body),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
