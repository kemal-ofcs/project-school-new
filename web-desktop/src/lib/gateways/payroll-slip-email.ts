"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  SlipEmailDrainResult,
  SlipEmailEnqueueResult,
  SlipEmailRunStatus,
  SlipEmailSettings,
  SlipEmailSettingsDraft,
} from "@/lib/validations/payroll-slip-email";

export async function getSlipEmailSettingsGateway(): Promise<SlipEmailSettings> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SlipEmailSettings>(
      "desktop_payroll_slip_email_settings",
    );
  }
  return requestWebApi<SlipEmailSettings>(
    "/api/payroll/slip-email/settings/query",
    "POST",
    {},
  );
}

export async function saveSlipEmailSettingsGateway(
  draft: SlipEmailSettingsDraft,
): Promise<SlipEmailSettings> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SlipEmailSettings>(
      "desktop_payroll_slip_email_settings_save",
      { draft },
    );
  }
  return requestWebApi<SlipEmailSettings>(
    "/api/payroll/slip-email/settings/save",
    "POST",
    { draft },
  );
}

export async function getSlipEmailRunStatusGateway(
  runId: string,
): Promise<SlipEmailRunStatus> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SlipEmailRunStatus>(
      "desktop_payroll_slip_email_status",
      { runId },
    );
  }
  return requestWebApi<SlipEmailRunStatus>(
    "/api/payroll/slip-email/status/query",
    "POST",
    { runId },
  );
}

export async function enqueueSlipEmailGateway(input: {
  runId: string;
  payrollItemId?: string;
  hanyaBelumTerkirim?: boolean;
}): Promise<SlipEmailEnqueueResult> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SlipEmailEnqueueResult>(
      "desktop_payroll_slip_email_enqueue",
      {
        runId: input.runId,
        payrollItemId: input.payrollItemId ?? null,
        hanyaBelumTerkirim: input.hanyaBelumTerkirim ?? true,
      },
    );
  }
  return requestWebApi<SlipEmailEnqueueResult>(
    "/api/payroll/slip-email/enqueue",
    "POST",
    input,
  );
}

export async function cancelSlipEmailGateway(
  idKirim: string,
): Promise<{ idKirim: string; dibatalkan: boolean }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ idKirim: string; dibatalkan: boolean }>(
      "desktop_payroll_slip_email_cancel",
      { idKirim },
    );
  }
  return requestWebApi<{ idKirim: string; dibatalkan: boolean }>(
    "/api/payroll/slip-email/cancel",
    "POST",
    { idKirim },
  );
}

export async function drainSlipEmailGateway(
  manualTrigger = false,
): Promise<SlipEmailDrainResult> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SlipEmailDrainResult>(
      "desktop_payroll_slip_email_drain",
      { manualTrigger },
    );
  }
  return requestWebApi<SlipEmailDrainResult>(
    "/api/payroll/slip-email/drain",
    "POST",
    { manualTrigger },
  );
}
