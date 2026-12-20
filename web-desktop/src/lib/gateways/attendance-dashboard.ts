"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type { AttendanceDashboardMetrics } from "@/lib/services/attendance-dashboard";

export type {
  AttendanceDashboardAnomaliBolosItem,
  AttendanceDashboardCategoryMetrics,
  AttendanceDashboardMetrics,
  AttendanceDashboardRombelItem,
  AttendanceDashboardTeacherItem,
} from "@/lib/services/attendance-dashboard";

export async function getAttendanceDashboardMetrics(params?: {
  tanggal?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
}): Promise<AttendanceDashboardMetrics> {
  if (isDesktopRuntime()) {
    return invokeDesktop<AttendanceDashboardMetrics>(
      "desktop_get_attendance_dashboard_metrics",
      {
        tanggal: params?.tanggal,
        tanggalMulai: params?.tanggal_mulai,
        tanggalSelesai: params?.tanggal_selesai,
      },
    );
  }

  const result = await requestWebApi<{ data: AttendanceDashboardMetrics }>(
    "/api/academic/dashboard/metrics/query",
    "POST",
    params ?? {},
  );
  return result.data;
}
