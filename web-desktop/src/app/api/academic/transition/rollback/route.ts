import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { rollbackAcademicTransition } from "@/lib/services/academic/transition";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const user = await requireWebPermission(request, "academic.transition");
    await ensureServerDatabaseInitialized();

    const body = await readJsonBody<unknown>(request);
    const result = await rollbackAcademicTransition(body, {
      id: user.id,
      username: user.username,
      namaOperator: user.nama_operator,
    });
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
