"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  AnalyticsAuditLogRequest,
  AnalyticsEnvelope,
  DrilldownResponse,
  ExecutiveAnalyticsFilter,
  ExecutiveAnalyticsSeries,
  ExecutiveDrilldownRequest,
} from "@/lib/validations/executive-analytics";

export type {
  ActionableAlert,
  AnalyticsAuditLogRequest,
  AnalyticsDateRange,
  AnalyticsEnvelope,
  AnalyticsFinanceMode,
  AnalyticsPersonnelGroup,
  AnalyticsTab,
  AttendanceGroupRow,
  AttendancePersonRow,
  AttendanceSeries,
  CategorySlice,
  DrilldownFinanceRow,
  DrilldownHeatmapCell,
  DrilldownInventoryRow,
  DrilldownResponse,
  ExecutiveAnalyticsFilter,
  ExecutiveAnalyticsSeries,
  ExecutiveDrilldownRequest,
  FinanceSeries,
  InventoryAnomalyItem,
  InventorySeries,
  KpiCardMetric,
  ScopeApplied,
  TimeSeriesPoint,
  UnitOption,
} from "@/lib/validations/executive-analytics";

export async function getExecutiveAnalytics(
  filter: ExecutiveAnalyticsFilter,
): Promise<AnalyticsEnvelope<ExecutiveAnalyticsSeries>> {
  if (isDesktopRuntime()) {
    return invokeDesktop<AnalyticsEnvelope<ExecutiveAnalyticsSeries>>(
      "desktop_get_executive_analytics",
      { filter },
    );
  }
  const result = await requestWebApi<{
    data: AnalyticsEnvelope<ExecutiveAnalyticsSeries>;
  }>("/api/analytics/executive/query", "POST", filter);
  return result.data;
}

export async function getExecutiveDrilldown(
  request: ExecutiveDrilldownRequest,
): Promise<DrilldownResponse> {
  if (isDesktopRuntime()) {
    return invokeDesktop<DrilldownResponse>("desktop_get_executive_drilldown", {
      request,
    });
  }
  const result = await requestWebApi<{ data: DrilldownResponse }>(
    "/api/analytics/executive/drilldown",
    "POST",
    request,
  );
  return result.data;
}

export async function logAnalyticsExport(
  request: AnalyticsAuditLogRequest,
): Promise<{ sukses: boolean }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ sukses: boolean }>("desktop_log_analytics_export", {
      request,
    });
  }
  return requestWebApi<{ sukses: boolean }>(
    "/api/analytics/executive/audit",
    "POST",
    request,
  );
}

export async function saveAnalyticsTarget(
  targetPersen: number,
): Promise<{ sukses: boolean; target_persen: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ sukses: boolean; target_persen: number }>(
      "desktop_save_analytics_target",
      { targetPersen },
    );
  }
  return requestWebApi<{ sukses: boolean; target_persen: number }>(
    "/api/analytics/executive/target",
    "POST",
    { targetKehadiranPersen: targetPersen },
  );
}
