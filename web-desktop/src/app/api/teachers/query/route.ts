import type { NextRequest } from "next/server";
import {
  requireAnyWebPermission,
  requireWebPermission,
} from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getTeacherOptions, getTeachers } from "@/lib/services/academic";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const body = await readJsonBody<{ ringkas?: boolean }>(request).catch(
      () => ({ ringkas: false }),
    );
    if (body?.ringkas === true) {
      await requireAnyWebPermission(request, [
        "teachers.view",
        "class_attendance.view",
        "teaching_journal.view",
      ]);
      await ensureServerDatabaseInitialized();
      const teachers = await getTeacherOptions();
      return noStoreJson({ sukses: true, teachers });
    }
    await requireWebPermission(request, "teachers.view");
    await ensureServerDatabaseInitialized();
    const teachers = await getTeachers();
    return noStoreJson({ sukses: true, teachers });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
