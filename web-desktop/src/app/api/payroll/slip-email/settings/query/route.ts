import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getSlipEmailSettings } from "@/lib/services/payroll-slip-email";
import { IZIN_SLIP_EMAIL_PENGATURAN } from "@/lib/validations/payroll-slip-email";

export const runtime = "nodejs";

/** Pengaturan kirim email slip gaji (khusus cloud); cermin `desktop_payroll_slip_email_settings`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, IZIN_SLIP_EMAIL_PENGATURAN, true);
    await ensureServerDatabaseInitialized();
    return noStoreJson(await getSlipEmailSettings(getServerDatabase()));
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
