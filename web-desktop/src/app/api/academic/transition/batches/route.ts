import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getTransitionBatches } from "@/lib/services/academic/transition";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "academic.view");
    await ensureServerDatabaseInitialized();

    const body = await readJsonBody<{ limit?: number }>(request).catch(() => ({
      limit: 50,
    }));
    const batches = await getTransitionBatches(body.limit ?? 50);
    return noStoreJson({ sukses: true, batches });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
