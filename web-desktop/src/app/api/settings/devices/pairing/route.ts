import type { NextRequest } from "next/server";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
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
import { catatKejadianKeamanan } from "@/lib/services/keamanan";
import { durasiPairingSchema } from "@/lib/validations/perangkat";

export const runtime = "nodejs";

const requestSchema = z
  .object({
    password: z.string().min(1, "Password Superadmin wajib diisi.").max(256),
    durasiMenit: durasiPairingSchema,
  })
  .strict();

function resolvePublicServerUrl(request: NextRequest): string {
  const configured = process.env.KOS_SITE_ADDRESS?.trim();
  if (configured) {
    if (configured.startsWith("http://") || configured.startsWith("https://")) {
      return configured.replace(/\/+$/, "");
    }
    return `https://${configured.replace(/\/+$/, "")}`;
  }
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    "localhost";
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  return `${proto}://${host}`;
}

/**
 * Buat kode koneksi `KOSP2.` (3-tier, nol token database) dari Web Admin
 * melalui endpoint internal `sekolah-sync-server`. Khusus Superadmin.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebSession(request);
    if (!actor.isSuperadmin) {
      throw new AuthorizationError(
        "Hanya Superadmin yang dapat membuat kode koneksi perangkat.",
        403,
      );
    }
    await assertWebLicense(request, "settings.manage");
    await ensureServerDatabaseInitialized();

    const parsed = requestSchema.safeParse(await readJsonBody(request));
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
    const rowRes = await client.execute({
      sql: "SELECT password_hash FROM master_operator WHERE id = ? AND status_aktif = 1 LIMIT 1;",
      args: [actor.id],
    });
    const storedHash = String(rowRes.rows[0]?.password_hash ?? "");
    const passwordValid =
      storedHash.length > 0 &&
      (await verifyPassword(parsed.data.password, storedHash));
    if (!passwordValid) {
      return noStoreJson(
        { sukses: false, pesan: "Password Superadmin tidak sesuai." },
        401,
      );
    }

    const syncInternalUrl = process.env.KOS_SYNC_INTERNAL_URL?.trim().replace(
      /\/+$/,
      "",
    );
    const syncInternalSecret = process.env.KOS_SYNC_INTERNAL_SECRET?.trim();
    if (!syncInternalUrl || !syncInternalSecret) {
      return noStoreJson(
        {
          sukses: false,
          pesan:
            "Server sinkronisasi 3-tier belum dikonfigurasi (KOS_SYNC_INTERNAL_URL / KOS_SYNC_INTERNAL_SECRET).",
        },
        503,
      );
    }

    const response = await fetch(`${syncInternalUrl}/_internal/pair/generate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-kos-internal-secret": syncInternalSecret,
      },
      body: JSON.stringify({
        serverUrl: resolvePublicServerUrl(request),
        dibuatOleh: actor.username,
        durasiMenit: parsed.data.durasiMenit,
      }),
      signal: AbortSignal.timeout(5_000),
    });

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      message?: string;
      pairing?: unknown;
    } | null;

    if (!response.ok || !data?.ok || !data.pairing) {
      return noStoreJson(
        {
          sukses: false,
          pesan:
            data?.message ??
            "Server sinkronisasi menolak pembuatan kode koneksi.",
        },
        response.status >= 400 && response.status < 600 ? response.status : 502,
      );
    }

    await catatKejadianKeamanan(client, {
      jenis: "keamanan_perangkat",
      tingkat: "info",
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Kode koneksi KOSP2 dibuat (berlaku ${parsed.data.durasiMenit} menit).`,
    });

    return noStoreJson({ sukses: true, pairing: data.pairing });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
