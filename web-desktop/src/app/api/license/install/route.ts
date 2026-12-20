import type { NextRequest } from "next/server";
import { z } from "zod";
import { WEB_SESSION_COOKIE } from "@/lib/auth/web-session";
import { readWebSession } from "@/lib/server/auth/session";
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
  aksesPublik,
  assertSameOriginMutation,
  getClientAddress,
} from "@/lib/server/http/request-security";
import {
  checkInstallableLicense,
  isLicenseEnforced,
  resolveWebLicense,
  storeLicense,
  toLicenseStatus,
} from "@/lib/server/license";
import { catatKejadianKeamanan } from "@/lib/services/keamanan";

export const runtime = "nodejs";

const bodySchema = z
  .object({ license: z.string().min(1).max(65_536) })
  .strict();

/**
 * Pasang lisensi dari teks `LIS1.…`. Padanan `desktop_install_license`, dengan
 * aturan yang sama:
 *
 * - Tanpa sesi hanya bila lisensi saat ini TIDAK aktif penuh. Saat itulah
 *   tidak ada yang bisa login untuk memasangnya. Yang membuatnya aman adalah
 *   tanda tangannya: hanya penerbit yang bisa membuat teks yang lolos.
 * - Mengganti lisensi yang masih aktif menuntut Superadmin.
 * - Hanya lisensi yang aktif penuh UNTUK SERVER INI yang diterima, supaya
 *   tidak ada yang mengunci dirinya keluar.
 */
export async function POST(request: NextRequest) {
  aksesPublik(
    "aktivasi saat lisensi belum aktif; mengganti lisensi aktif menuntut Superadmin",
  );
  try {
    assertSameOriginMutation(request);
    if (!isLicenseEnforced()) {
      return noStoreJson(
        { sukses: false, pesan: "Pemasangan ini tidak memakai lisensi." },
        404,
      );
    }
    const parsed = bodySchema.safeParse(await readJsonBody(request, 70_000));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Teks lisensi tidak valid." },
        400,
      );
    }

    await ensureServerDatabaseInitialized();
    const database = getServerDatabase();
    const current = await resolveWebLicense(database, request);
    // Saat lisensi masih aktif maupun baca-saja, Superadmin sudah bisa login:
    // penggantian lisensi menuntut sesi Superadmin sebelum payload diuji
    // (temuan A2-35 & A2-43 keputusan E2). Tanpa sesi hanya diizinkan saat
    // `missing`, `invalid`, atau `device_not_listed` (tidak ada yang bisa login).
    if (
      current.evaluation.state === "active" ||
      current.evaluation.state === "read_only"
    ) {
      const actor = await readWebSession(
        request.cookies.get(WEB_SESSION_COOKIE)?.value ?? "",
      );
      if (!actor?.isSuperadmin) {
        return noStoreJson(
          {
            sukses: false,
            pesan:
              "Penggantian lisensi hanya bisa dilakukan oleh Superadmin setelah login.",
          },
          403,
        );
      }
    }

    try {
      await checkInstallableLicense(database, request, parsed.data.license);
    } catch (error) {
      return noStoreJson(
        {
          sukses: false,
          pesan: error instanceof Error ? error.message : "Lisensi tidak sah.",
        },
        400,
      );
    }
    await storeLicense(database, parsed.data.license);
    await catatKejadianKeamanan(database, {
      jenis: "keamanan_db_lisensi",
      tingkat: "tinggi",
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: "Lisensi aktif server dipasang atau diperbarui.",
    });

    const next = await resolveWebLicense(database, request);
    return noStoreJson({
      sukses: true,
      status: toLicenseStatus(next.evaluation, next.context),
    });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
