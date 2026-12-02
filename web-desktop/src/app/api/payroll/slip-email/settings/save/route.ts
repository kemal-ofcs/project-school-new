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
import { saveSlipEmailSettings } from "@/lib/services/payroll-slip-email";
import { IZIN_SLIP_EMAIL_PENGATURAN } from "@/lib/validations/payroll-slip-email";

export const runtime = "nodejs";

const settingsDraftSchema = z
  .object({
    aktif: z.boolean(),
    replyTo: z.string().max(150),
    subjekTemplate: z.string().max(300),
    pesanPembuka: z.string().max(1200),
    pesanPenutup: z.string().max(1200),
  })
  .strict();

const bodySchema = z.object({ draft: settingsDraftSchema }).strict();

/** Simpan pengaturan dan template email slip gaji; cermin `desktop_payroll_slip_email_settings_save`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      IZIN_SLIP_EMAIL_PENGATURAN,
      true,
    );
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          pesan: "Data pengaturan email slip gaji tidak valid.",
        },
        400,
      );
    }
    return noStoreJson(
      await saveSlipEmailSettings(
        getServerDatabase(),
        parsed.data.draft,
        actor.username,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
