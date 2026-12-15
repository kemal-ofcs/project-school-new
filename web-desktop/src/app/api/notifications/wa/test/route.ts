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
import { sendWaTestMessage } from "@/lib/services/wa-sender";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    phone: z.string().trim().min(1, "Nomor tujuan uji wajib diisi."),
    provider: z.enum(["fonnte", "wablas", "gowa", "custom"]).optional(),
    apiKey: z.string().optional(),
    apiUrl: z.string().nullable().optional(),
    senderNumber: z.string().nullable().optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "notification.manage");
    await ensureServerDatabaseInitialized();

    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          message:
            parsed.error.issues[0]?.message ||
            "Permintaan pesan uji tidak valid.",
        },
        400,
      );
    }

    const client = getServerDatabase();
    const result = await sendWaTestMessage(client, parsed.data);
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
