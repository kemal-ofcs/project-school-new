import type { NextRequest } from "next/server";
import { WEB_SESSION_COOKIE } from "@/lib/auth/web-session";
import { readWebSession } from "@/lib/server/auth/session";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import {
  aksesPublik,
  assertSameOriginMutation,
} from "@/lib/server/http/request-security";
import {
  checkLicenseOnlineWeb,
  isLicenseEnforced,
  resolveWebLicense,
} from "@/lib/server/license";

export const runtime = "nodejs";

/**
 * Sinkronkan status lisensi & tarik pembaruan lisensi dari Portal secara manual.
 * Tanpa sesi hanya bila lisensi saat ini tidak aktif penuh (misalnya baca-saja
 * atau dicabut), supaya admin tetap bisa menarik perpanjangan lisensi baru.
 */
export async function POST(request: NextRequest) {
  aksesPublik(
    "sinkronisasi status/perpanjangan lisensi saat mode baca-saja/terblokir",
  );
  try {
    assertSameOriginMutation(request);
    if (!isLicenseEnforced()) {
      return noStoreJson(
        { sukses: false, pesan: "Pemasangan ini tidak memakai lisensi." },
        404,
      );
    }

    await ensureServerDatabaseInitialized();
    const database = getServerDatabase();
    const current = await resolveWebLicense(database, request);
    const actor = await readWebSession(
      request.cookies.get(WEB_SESSION_COOKIE)?.value ?? "",
    );
    if (current.evaluation.state === "active" && !actor) {
      return noStoreJson(
        {
          sukses: false,
          pesan: "Silakan login untuk menyinkronkan lisensi.",
        },
        401,
      );
    }

    const result = await checkLicenseOnlineWeb(database, request);
    if (result.status.license && !actor?.isSuperadmin) {
      result.status.license = {
        ...result.status.license,
        devices: [],
        webInstance: null,
        websites: [],
      };
    }

    return noStoreJson({
      sukses: true,
      ...result,
    });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
