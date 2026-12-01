import type { NextRequest } from "next/server";
import { requireAnyWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getAcademicYears } from "@/lib/services/academic";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireAnyWebPermission(request, [
      "academic.view",
      "class_attendance.view",
      "teaching_journal.view",
      "grades.view",
    ]);
    await ensureServerDatabaseInitialized();
    const years = await getAcademicYears();
    return noStoreJson({ sukses: true, years });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
