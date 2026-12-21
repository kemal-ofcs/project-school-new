import type { NextRequest } from "next/server";
import { z } from "zod";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import {
  assertWebLicense,
  requireWebSession,
} from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import {
  assertSameOriginMutation,
  getClientAddress,
} from "@/lib/server/http/request-security";
import {
  catatKejadianKeamanan,
  saveRootBlockPolicy,
} from "@/lib/services/keamanan";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    blokirRoot: z.boolean(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebSession(request);
    if (!actor.isSuperadmin) {
      throw new AuthorizationError(
        "Hanya Superadmin yang dapat mengubah kebijakan perangkat root.",
        403,
      );
    }
    await assertWebLicense(request, "settings.manage");
    await ensureServerDatabaseInitialized();

    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          pesan: parsed.error.issues[0]?.message ?? "Permintaan tidak valid.",
        },
        400,
      );
    }

    const client = getServerDatabase();
    const hasil = await saveRootBlockPolicy(client, parsed.data.blokirRoot);
    await catatKejadianKeamanan(client, {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: parsed.data.blokirRoot
        ? "Kebijakan blokir total perangkat Android ter-root diaktifkan."
        : "Kebijakan blokir total perangkat Android ter-root diubah ke mode hybrid.",
    });
    return noStoreJson({ sukses: true, ...hasil });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
