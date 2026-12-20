import { type NextRequest, NextResponse } from "next/server";
import {
  applyCanaryLockoutPenalty,
  clearLoginFailures,
  consumeLoginAttempt,
} from "@/lib/auth/login-rate-limit";
import { hashSessionToken } from "@/lib/auth/session-token";
import { verifyDummyPassword } from "@/lib/server/auth/authenticate";
import {
  completePasswordReset,
  confirmResetAccount,
  inspectResetToken,
  lookupResetAccount,
  PasswordResetError,
  recoverWithRecoveryCode,
  resolvePasswordResetRoute,
  swapResetChallenge,
  verifyResetLiveness,
} from "@/lib/server/auth/password-reset";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import { toApiErrorResponse } from "@/lib/server/http/api-response";
import {
  JsonBodyError,
  readBoundedJsonBody,
} from "@/lib/server/http/json-body";
import {
  aksesPublik,
  assertSameOriginMutation,
  getClientAddress,
} from "@/lib/server/http/request-security";
import {
  catatKejadianKeamanan,
  emitStructuredSecurityLog,
  isCanaryUsername,
} from "@/lib/services/keamanan";
import { normalisasiUsernameCanary } from "@/lib/validations/keamanan-canary";

export const runtime = "nodejs";

/**
 * Seluruh alur "Lupa Password" berbagi satu route handler.
 *
 * Endpoint ini terbuka tanpa sesi, jadi setiap langkah wajib melewati rate
 * limit yang sama dengan login. Menyebarnya ke lima berkas route hanya akan
 * memperbanyak tempat yang bisa lupa memasang penjaga itu.
 *
 * `POST` (bukan `GET`) untuk semua langkah, termasuk pembacaan token: build
 * Desktop/Mobile memakai `output: "export"` yang tidak bisa melayani route
 * handler `GET`.
 */
type ResetStep =
  | "lookup"
  | "confirm"
  | "verify"
  | "swap-challenge"
  | "inspect-token"
  | "complete"
  | "route"
  | "recover-with-code";

interface ResetBody {
  step?: unknown;
  identifier?: unknown;
  confirmation?: unknown;
  requestId?: unknown;
  challengeToken?: unknown;
  stepIndex?: unknown;
  frames?: unknown;
  photoBase64?: unknown;
  photoMime?: unknown;
  token?: unknown;
  password?: unknown;
  code?: unknown;
  newPassword?: unknown;
}

/** Payload verifikasi memuat frame piksel mentah, jadi batasnya lebih besar. */
const MAX_BODY_BYTES = 4_194_304;

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { sukses: false, pesan: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function okResponse(payload: Record<string, unknown>) {
  return NextResponse.json(
    { sukses: true, ...payload },
    { headers: { "Cache-Control": "no-store" } },
  );
}

function text(value: unknown, max = 120) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

export async function POST(request: NextRequest) {
  aksesPublik("lupa password, dijaga rate limit");
  try {
    assertSameOriginMutation(request);

    let body: ResetBody;
    try {
      body = await readBoundedJsonBody<ResetBody>(request, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof JsonBodyError) {
        return errorResponse(
          error.status === 413
            ? "Payload permintaan terlalu besar."
            : "Payload permintaan tidak valid.",
          error.status,
        );
      }
      return errorResponse("Payload permintaan tidak valid.", 400);
    }

    const step = text(body.step, 32) as ResetStep;
    await ensureServerDatabaseInitialized();
    const database = getServerDatabase();
    const clientAddress = getClientAddress(request);

    // Dibaca layar "Lupa Password" sebelum ia menjanjikan email apa pun. Hanya
    // membaca setelan, tidak menyentuh akun, jadi sengaja di luar rate limit:
    // memuat ulang halaman tidak boleh menghabiskan kuota, dan langkah yang selalu
    // sukses tidak boleh bisa dipakai untuk mengosongkan kuota IP.
    if (step === "route") {
      return okResponse({ route: await resolvePasswordResetRoute(database) });
    }

    // Kunci rate limit dibedakan per langkah. Hanya langkah yang membawa
    // identitas akun yang dikunci lintas-IP per akun; langkah bertoken melewati
    // bucket lintas-IP (`skipAccountBucket: true`) supaya satu penyerang tidak
    // bisa memblokir langkah tersebut bagi semua pengguna lain (temuan A2-31).
    const hasIdentifier = ["lookup", "confirm", "recover-with-code"].includes(
      step,
    );
    const rateIdentity = hasIdentifier
      ? `reset:${step}:${text(body.identifier, 64)}`
      : `reset:${step}`;
    const rateOptions = { skipAccountBucket: !hasIdentifier };
    const rateLimit = await consumeLoginAttempt(
      database,
      clientAddress,
      rateIdentity,
      new Date(),
      rateOptions,
    );
    if (!rateLimit.allowed) {
      const response = errorResponse(
        `Terlalu banyak percobaan. Coba lagi dalam ${rateLimit.retryAfterSeconds} detik.`,
        429,
      );
      response.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
      return response;
    }

    if (hasIdentifier) {
      const identifier = text(body.identifier);
      if (await isCanaryUsername(database, identifier)) {
        const usernameNorm = normalisasiUsernameCanary(identifier);
        await verifyDummyPassword("canary-reset");
        await applyCanaryLockoutPenalty(database, clientAddress, usernameNorm);
        emitStructuredSecurityLog("SECURITY_CANARY", {
          ip: clientAddress,
          jalur: "web_reset",
          username: usernameNorm,
        });
        await catatKejadianKeamanan(database, {
          jenis: "keamanan_canary",
          tingkat: "kritis",
          usernameTarget: usernameNorm,
          ipKlien: clientAddress,
          jalur: "web_reset",
          ringkasan: `Percobaan lupa password (${step}) ke akun jebakan (Canary).`,
        });
        if (step === "recover-with-code") {
          return errorResponse(
            "Kode pemulihan tidak sesuai, atau sudah pernah dipakai.",
            409,
          );
        }
        return errorResponse(
          "Akun dengan username atau email tersebut tidak ditemukan.",
          404,
        );
      }
    }

    switch (step) {
      // `lookup` dan `confirm` TIDAK membersihkan kuota: keduanya hanya butuh
      // username yang benar, bukan bukti apa pun. Bila keberhasilannya
      // mengosongkan kuota IP, pencarian yang kena akan menghapus hitungan
      // tebakan yang meleset, dan seluruh daftar akun bisa dipetakan dari satu
      // alamat.
      case "lookup": {
        const account = await lookupResetAccount(
          database,
          text(body.identifier),
        );
        return okResponse({ account });
      }
      case "confirm": {
        const issued = await confirmResetAccount(
          database,
          text(body.identifier),
          text(body.confirmation),
          {
            ipHash: await hashSessionToken(`reset-ip:${clientAddress}`),
            userAgentHash: await hashSessionToken(
              `reset-ua:${request.headers.get("user-agent") ?? ""}`,
            ),
          },
        );
        return okResponse({ challenge: issued });
      }
      case "verify": {
        const result = await verifyResetLiveness(database, {
          requestId: text(body.requestId, 64),
          challengeToken: text(body.challengeToken, 256),
          frames: body.frames,
          photoBase64:
            typeof body.photoBase64 === "string" ? body.photoBase64 : "",
          photoMime: text(body.photoMime, 40) || "image/jpeg",
        });
        await clearLoginFailures(
          database,
          clientAddress,
          rateIdentity,
          rateOptions,
        );
        return okResponse({ delivery: result });
      }
      case "swap-challenge": {
        const challenges = await swapResetChallenge(
          database,
          text(body.requestId, 64),
          text(body.challengeToken, 256),
          Number(body.stepIndex),
        );
        await clearLoginFailures(
          database,
          clientAddress,
          rateIdentity,
          rateOptions,
        );
        return okResponse({ challenges });
      }
      case "inspect-token": {
        const info = await inspectResetToken(database, text(body.token, 256));
        await clearLoginFailures(
          database,
          clientAddress,
          rateIdentity,
          rateOptions,
        );
        return okResponse({ token: info });
      }
      // Jalur kode cetak: tanpa sesi, karena yang memakainya justru orang yang
      // sedang terkunci di luar. Yang menjaganya adalah kode sekali pakai itu
      // sendiri — disimpan sebagai hash, dihapus begitu dipakai — ditambah rate
      // limit di atas, supaya kode 8 karakter tidak bisa ditebak dengan
      // mencoba terus-menerus.
      case "recover-with-code": {
        const result = await recoverWithRecoveryCode(database, {
          identifier: text(body.identifier),
          code: text(body.code, 64),
          newPassword:
            typeof body.newPassword === "string" ? body.newPassword : "",
        });
        await clearLoginFailures(
          database,
          clientAddress,
          rateIdentity,
          rateOptions,
        );
        return okResponse(result);
      }
      case "complete": {
        const result = await completePasswordReset(
          database,
          text(body.token, 256),
          typeof body.password === "string" ? body.password : "",
        );
        await clearLoginFailures(
          database,
          clientAddress,
          rateIdentity,
          rateOptions,
        );
        return okResponse({
          username: result.username,
          pesan:
            "Password berhasil diganti. Silakan login dengan password baru.",
        });
      }
      default:
        return errorResponse("Langkah pemulihan password tidak dikenal.", 400);
    }
  } catch (error) {
    if (error instanceof PasswordResetError) {
      return errorResponse(error.message, error.status);
    }
    return toApiErrorResponse(error);
  }
}
