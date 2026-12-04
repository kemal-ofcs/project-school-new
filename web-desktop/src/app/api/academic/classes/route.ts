import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  deleteAcademicClass,
  saveAcademicClass,
  saveAcademicClassesBatch,
} from "@/lib/services/academic";
import { academicClassRouteBodySchema } from "@/lib/validations/rombel";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "academic.manage");
    await ensureServerDatabaseInitialized();

    const rawBody = await readJsonBody<unknown>(request);
    const parsed = academicClassRouteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      throw new ApiRequestError(firstIssue || "Draft rombel tidak valid.", 400);
    }

    const body = parsed.data;
    if ("action" in body && body.action === "delete") {
      return noStoreJson(await deleteAcademicClass(body.id));
    }
    if ("action" in body && body.action === "batch") {
      return noStoreJson(await saveAcademicClassesBatch(body.drafts));
    }
    return noStoreJson(await saveAcademicClass(body.draft));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
