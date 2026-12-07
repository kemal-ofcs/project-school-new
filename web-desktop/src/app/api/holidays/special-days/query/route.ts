import type { NextRequest } from "next/server";
import { requireWebSession } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getSpecialDays } from "@/lib/services/hari-khusus";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebSession(request);
    await ensureServerDatabaseInitialized();
    return noStoreJson({ items: await getSpecialDays() });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
