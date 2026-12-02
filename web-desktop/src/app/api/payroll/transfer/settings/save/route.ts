import type { NextRequest } from "next/server";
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
import { simpanPengaturanTransfer } from "@/lib/services/transfer";
import {
  IZIN_PENGATURAN,
  pengaturanTransferSchema,
} from "@/lib/validations/transfer";

export const runtime = "nodejs";

/** Simpan atau nonaktifkan bank, rekening debet, atau format; cermin `desktop_transfer_settings_save`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, IZIN_PENGATURAN, true);
    await ensureServerDatabaseInitialized();
    const parsed = pengaturanTransferSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Data pengaturan transfer tidak valid." },
        400,
      );
    }
    return noStoreJson(
      await simpanPengaturanTransfer(
        getServerDatabase(),
        actor.username,
        parsed.data,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
