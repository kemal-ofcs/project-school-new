import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { listKokurikulerDimensions } from "@/lib/services/kokurikuler";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "grades.view");
    return noStoreJson(listKokurikulerDimensions());
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
