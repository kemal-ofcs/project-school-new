import "server-only";

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { dirname } from "node:path";
import type { Client } from "@libsql/client";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { kirimPesanInstanKeamanan } from "@/lib/services/telegram";
import {
  type CanaryAccountRecord,
  type EventLogKeamanan,
  formatLogKeamananJson,
  idAntreanKeamananCooldown,
  idAntreanKeamananTunggal,
  type JalurKeamanan,
  type KeamananLogRecord,
  type KeamananPanelData,
  type KejadianKeamanan,
  MAKS_CANARY_AKTIF,
  MAKS_RINGKASAN_KEAMANAN,
  normalisasiUsernameCanary,
  pesanKeamanan,
  SQL_CEK_CANARY_AKTIF,
  SQL_INSERT_LOG_KEAMANAN,
  SQL_LIST_CANARY,
  SQL_LIST_LOG_KEAMANAN,
  type TingkatKeamanan,
  validasiCatatanCanary,
  validasiUsernameCanary,
} from "@/lib/validations/keamanan-canary";

function teks(nilai: unknown): string {
  return nilai === null || nilai === undefined ? "" : String(nilai);
}

function potongBersih(raw: string, maks: number): string {
  const cleaned = raw.replace(/[\r\n]+/g, " ").trim();
  const chars = Array.from(cleaned);
  return chars.length <= maks
    ? chars.join("")
    : `${chars.slice(0, maks - 1).join("")}…`;
}

function randomHex8(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const MAX_SECURITY_LOG_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Tambah 1 baris JSON ke berkas log keamanan dengan rotasi tunggal (`.1`)
 * bila ukuran mencapai batas. Kegagalan tulis tidak pernah memblokir login.
 */
export function appendSecurityLogFile(
  logPath: string,
  line: string,
  maxBytes = MAX_SECURITY_LOG_BYTES,
): void {
  try {
    mkdirSync(dirname(logPath), { recursive: true });
    if (existsSync(logPath) && statSync(logPath).size >= maxBytes) {
      renameSync(logPath, `${logPath}.1`);
    }
    appendFileSync(logPath, `${line}\n`, "utf8");
  } catch {
    console.error("Gagal menulis berkas log keamanan.");
  }
}

/** Cetak 1 baris JSON terstruktur ke stderr dan opsional ke berkas untuk CrowdSec. */
export function emitStructuredSecurityLog(
  event: EventLogKeamanan,
  detail: { ip: string; jalur: string; username: string },
) {
  const baris = formatLogKeamananJson({
    event,
    ip: detail.ip,
    jalur: detail.jalur,
    username: normalisasiUsernameCanary(detail.username),
    ts: new Date().toISOString(),
  });
  console.warn(baris);
  const logFile = process.env.KOS_SECURITY_LOG_FILE?.trim();
  if (logFile) {
    appendSecurityLogFile(logFile, baris);
  }
}

export async function isCanaryUsername(
  client: Client,
  username: string,
): Promise<boolean> {
  const norm = normalisasiUsernameCanary(username);
  if (norm.length < 3 || norm.length > 64) return false;
  try {
    const res = await client.execute({
      sql: SQL_CEK_CANARY_AKTIF,
      args: [norm],
    });
    return res.rows.length > 0;
  } catch {
    return false;
  }
}

export async function assertNotCanaryUsername(
  client: Client,
  username: string,
): Promise<void> {
  const norm = normalisasiUsernameCanary(username);
  if (!norm) return;
  const res = await client.execute({
    sql: "SELECT username_norm FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
    args: [norm],
  });
  if (res.rows.length > 0) {
    throw new Error(
      "Username tersebut sedang dipakai sebagai akun jebakan (Canary).",
    );
  }
}

export async function isNewSuperadminIp(
  client: Client,
  username: string,
  ipKlien: string,
): Promise<boolean> {
  const norm = normalisasiUsernameCanary(username);
  const ip = potongBersih(ipKlien, 80);
  if (!norm || !ip) return false;
  try {
    const res = await client.execute({
      sql: "SELECT 1 AS ada FROM keamanan_log_kejadian WHERE jenis = 'keamanan_login_superadmin' AND username_target = ? AND ip_klien = ? LIMIT 1;",
      args: [norm, ip],
    });
    return res.rows.length === 0;
  } catch {
    return false;
  }
}

export interface CatatKejadianKeamananInput {
  idKejadian?: string;
  jenis: KejadianKeamanan;
  tingkat: TingkatKeamanan;
  usernameTarget?: string;
  pelaku?: string;
  ipKlien?: string;
  perangkat?: string;
  jalur: JalurKeamanan;
  ringkasan: string;
}

/**
 * Catat kejadian keamanan ke `keamanan_log_kejadian` dan antrekan/kirim
 * ke grup Telegram `keamanan` secara best-effort tanpa memengaruhi respons
 * HTTP ke pemanggil.
 */
export async function catatKejadianKeamanan(
  client: Client,
  input: CatatKejadianKeamananInput,
  options?: { epochDetik?: number; tungguKirim?: boolean },
): Promise<void> {
  try {
    const epoch = options?.epochDetik ?? Math.floor(Date.now() / 1_000);
    const ringkasan = potongBersih(input.ringkasan, MAKS_RINGKASAN_KEAMANAN);
    const target = potongBersih(input.usernameTarget ?? "", 64);
    const pelaku = potongBersih(input.pelaku ?? "", 64);
    const ipKlien = potongBersih(input.ipKlien ?? "", 80);
    const perangkat = potongBersih(input.perangkat ?? "", 80);
    const idKejadian =
      input.idKejadian?.trim() || `sec-${input.jenis}-${epoch}-${randomHex8()}`;

    await client.execute({
      sql: SQL_INSERT_LOG_KEAMANAN,
      args: [
        idKejadian,
        input.jenis,
        input.tingkat,
        target,
        pelaku,
        ipKlien,
        perangkat,
        input.jalur,
        ringkasan,
      ],
    });

    const idNotifikasi =
      input.jenis === "keamanan_canary" ||
      input.jenis === "keamanan_brute_force"
        ? idAntreanKeamananCooldown(
            input.jenis,
            `${ipKlien || perangkat}|${normalisasiUsernameCanary(target)}`,
            epoch,
          )
        : input.jenis === "keamanan_login_superadmin"
          ? idAntreanKeamananCooldown(
              input.jenis,
              `${normalisasiUsernameCanary(target)}|${perangkat || ipKlien}`,
              epoch,
            )
          : idAntreanKeamananTunggal(input.jenis, idKejadian);

    const isiPesan = pesanKeamanan({
      jenis: input.jenis,
      tingkat: input.tingkat,
      usernameTarget: target,
      pelaku,
      ipKlien,
      perangkat,
      jalur: input.jalur,
      ringkasan,
    });

    const kirimPromise = kirimPesanInstanKeamanan(client, {
      idNotifikasi,
      kejadian: input.jenis,
      isiPesan,
    });
    if (options?.tungguKirim) {
      await kirimPromise;
    } else {
      void kirimPromise;
    }
  } catch {
    console.error("Gagal mencatat kejadian keamanan.");
  }
}

export async function getKeamananPanel(
  client: Client,
): Promise<KeamananPanelData> {
  const [canaryRes, logRes, rootRes] = await Promise.all([
    client.execute(SQL_LIST_CANARY),
    client.execute(SQL_LIST_LOG_KEAMANAN),
    client.execute(
      "SELECT value FROM setting_gex_system WHERE key = 'keamanan_blokir_root' LIMIT 1;",
    ),
  ]);
  const rootRaw = teks(rootRes.rows[0]?.value).trim().toLowerCase();
  const blokirRoot = rootRaw === "1" || rootRaw === "true";
  const canary: CanaryAccountRecord[] = canaryRes.rows.map((row) => ({
    usernameNorm: teks(row.username_norm),
    catatan: teks(row.catatan),
    aktif: Number(row.aktif ?? 0) === 1,
    dibuatOleh: teks(row.dibuat_oleh),
    dibuatWib: teks(row.dibuat_wib),
    createdAt: teks(row.created_at),
  }));
  const logs: KeamananLogRecord[] = logRes.rows.map((row) => ({
    idKejadian: teks(row.id_kejadian),
    jenis: teks(row.jenis),
    tingkat: teks(row.tingkat),
    usernameTarget: teks(row.username_target),
    pelaku: teks(row.pelaku),
    ipKlien: teks(row.ip_klien),
    perangkat: teks(row.perangkat),
    jalur: teks(row.jalur),
    ringkasan: teks(row.ringkasan),
    waktuWib: teks(row.waktu_wib),
    createdAt: teks(row.created_at),
  }));
  return { canary, logs, blokirRoot };
}

export async function saveRootBlockPolicy(
  client: Client,
  blokirRoot: boolean,
): Promise<{ blokirRoot: boolean }> {
  await client.execute({
    sql: "INSERT INTO setting_gex_system (key, value) VALUES ('keamanan_blokir_root', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
    args: [blokirRoot ? "1" : "0"],
  });
  return { blokirRoot };
}

async function countActiveCanary(client: Client): Promise<number> {
  const res = await client.execute(
    "SELECT COUNT(*) AS total FROM app_security_canary WHERE aktif = 1;",
  );
  return Number(res.rows[0]?.total ?? 0);
}

export async function addCanaryAccount(
  client: Client,
  input: { username: string; catatan: string; dibuatOleh: string },
): Promise<KeamananPanelData> {
  let usernameNorm: string;
  let catatan: string;
  try {
    usernameNorm = validasiUsernameCanary(input.username);
    catatan = validasiCatatanCanary(input.catatan);
  } catch (error) {
    throw new ApiRequestError(
      error instanceof Error ? error.message : "Input Canary tidak valid.",
      400,
    );
  }

  const existingOp = await client.execute({
    sql: "SELECT 1 AS ada FROM master_operator WHERE LOWER(username) = ? LIMIT 1;",
    args: [usernameNorm],
  });
  if (existingOp.rows.length > 0) {
    throw new ApiRequestError(
      "Username tersebut sudah terdaftar sebagai akun operator aktif/lama.",
      400,
    );
  }
  const existingCanary = await client.execute({
    sql: "SELECT 1 AS ada FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
    args: [usernameNorm],
  });
  if (existingCanary.rows.length > 0) {
    throw new ApiRequestError("Username Canary tersebut sudah ada.", 400);
  }
  if ((await countActiveCanary(client)) >= MAKS_CANARY_AKTIF) {
    throw new ApiRequestError(
      `Maksimal ${MAKS_CANARY_AKTIF} username Canary aktif per sekolah.`,
      400,
    );
  }
  await client.execute({
    sql: "INSERT INTO app_security_canary (username_norm, catatan, aktif, dibuat_oleh, created_at) VALUES (?, ?, 1, ?, datetime('now'));",
    args: [usernameNorm, catatan, input.dibuatOleh],
  });
  return getKeamananPanel(client);
}

export async function toggleCanaryAccount(
  client: Client,
  usernameNorm: string,
  aktif: boolean,
): Promise<KeamananPanelData> {
  let norm: string;
  try {
    norm = validasiUsernameCanary(usernameNorm);
  } catch (error) {
    throw new ApiRequestError(
      error instanceof Error ? error.message : "Username Canary tidak valid.",
      400,
    );
  }
  const existing = await client.execute({
    sql: "SELECT aktif FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
    args: [norm],
  });
  const row = existing.rows[0];
  if (!row) {
    throw new ApiRequestError("Username Canary tidak ditemukan.", 404);
  }
  const sedangAktif = Number(row.aktif ?? 0) === 1;
  if (
    aktif &&
    !sedangAktif &&
    (await countActiveCanary(client)) >= MAKS_CANARY_AKTIF
  ) {
    throw new ApiRequestError(
      `Maksimal ${MAKS_CANARY_AKTIF} username Canary aktif per sekolah.`,
      400,
    );
  }
  await client.execute({
    sql: "UPDATE app_security_canary SET aktif = ? WHERE username_norm = ?;",
    args: [aktif ? 1 : 0, norm],
  });
  return getKeamananPanel(client);
}

export async function deleteCanaryAccount(
  client: Client,
  usernameNorm: string,
): Promise<KeamananPanelData> {
  let norm: string;
  try {
    norm = validasiUsernameCanary(usernameNorm);
  } catch (error) {
    throw new ApiRequestError(
      error instanceof Error ? error.message : "Username Canary tidak valid.",
      400,
    );
  }
  await client.execute({
    sql: "DELETE FROM app_security_canary WHERE username_norm = ?;",
    args: [norm],
  });
  return getKeamananPanel(client);
}
