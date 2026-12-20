import type { NextRequest } from "next/server";
import { z } from "zod";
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
  AttendanceDashboardValidationError,
  getAttendanceDashboardMetrics,
} from "@/lib/services/attendance-dashboard";

export const runtime = "nodejs";

const dashboardQuerySchema = z
  .object({
    tanggal: z.string().trim().max(20).optional(),
    tanggal_mulai: z.string().trim().max(20).optional(),
    tanggal_selesai: z.string().trim().max(20).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "attendance_dashboard.view");
    await ensureServerDatabaseInitialized();

    const rawBody = await readJsonBody<unknown>(request).catch(() => ({}));
    const parsed = dashboardQuerySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiRequestError("Parameter filter dasbor tidak valid.", 400);
    }

    const result = await getAttendanceDashboardMetrics(parsed.data);
    return noStoreJson({ sukses: true, data: result });
  } catch (error) {
    if (error instanceof AttendanceDashboardValidationError) {
      return toApiErrorResponse(new ApiRequestError(error.message, 400));
    }
    return toApiErrorResponse(error);
  }
}
