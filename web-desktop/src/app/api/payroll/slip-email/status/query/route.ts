import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getSlipEmailRunStatus } from "@/lib/services/payroll-slip-email";
import { IZIN_SLIP_EMAIL_LIHAT } from "@/lib/validations/payroll-slip-email";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    runId: z.string().trim().min(1).max(120),
  })
  .strict();

/** Status pengiriman email slip untuk satu batch payroll; cermin `desktop_payroll_slip_email_status`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, IZIN_SLIP_EMAIL_LIHAT);
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "ID batch payroll tidak valid." },
        400,
      );
    }
    return noStoreJson(
      await getSlipEmailRunStatus(getServerDatabase(), parsed.data.runId),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
