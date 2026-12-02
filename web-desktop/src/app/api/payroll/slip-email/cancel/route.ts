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
import { cancelQueuedSlipEmail } from "@/lib/services/payroll-slip-email";
import { IZIN_SLIP_EMAIL_KIRIM } from "@/lib/validations/payroll-slip-email";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    idKirim: z.string().trim().min(1).max(120),
  })
  .strict();

/** Batalkan antrean email slip gaji berstatus Menunggu; cermin `desktop_payroll_slip_email_cancel`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, IZIN_SLIP_EMAIL_KIRIM);
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "ID pengiriman tidak valid." },
        400,
      );
    }
    return noStoreJson(
      await cancelQueuedSlipEmail(
        getServerDatabase(),
        parsed.data.idKirim,
        actor.username,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
