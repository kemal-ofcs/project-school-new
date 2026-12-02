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
import { enqueueManualSlipEmails } from "@/lib/services/payroll-slip-email";
import { IZIN_SLIP_EMAIL_KIRIM } from "@/lib/validations/payroll-slip-email";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    runId: z.string().trim().min(1).max(120),
    payrollItemId: z.string().trim().min(1).max(120).optional(),
    hanyaBelumTerkirim: z.boolean().optional(),
  })
  .strict();

/** Antrekan pengiriman manual email slip gaji; cermin `desktop_payroll_slip_email_enqueue`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, IZIN_SLIP_EMAIL_KIRIM);
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          pesan: "Permintaan pengiriman slip gaji tidak valid.",
        },
        400,
      );
    }
    return noStoreJson(
      await enqueueManualSlipEmails(
        getServerDatabase(),
        parsed.data,
        actor.username,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
