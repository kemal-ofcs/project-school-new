import "server-only";

import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import type { Client } from "@libsql/client";
import type {
  LicenseDirective,
  LicenseDirectiveAction,
  LicenseKind,
  LicenseOnlineCheckResult,
  LicensePayload,
  LicenseReadOnlyReason,
  LicenseState,
  LicenseStatus,
} from "@/lib/license/types";

/**
 * Lisensi offline Ed25519 (format `LIS1`) untuk versi Web self-hosted.
 *
 * Cermin `desktop/license.rs`: format, aturan isi, dan pesannya WAJIB sama, dan
 * ketiganya (alat penerbit, Rust, berkas ini) diuji dengan vektor yang sama
 * (`VEKTOR_V1`..`VEKTOR_V3`). Lisensinya juga sama: satu teks di kunci
 * `app_license` tabel `setting_gex_system`, dipasang sekali per lembaga.
 *
 * Yang berbeda hanya IDENTITAS yang diikat. Desktop mengikat ke perangkat;
 * server Web tidak punya perangkat yang stabil (kontainer bisa dibuat ulang
 * kapan saja), jadi yang diikat adalah database-nya: sebuah id acak yang lahir
 * sekali di database itu, lalu di-hash menjadi kode berawalan `S`. Lisensi
 * wajib mencantumkan kode itu di `instance_web`. `website` adalah kunci
 * tambahan untuk pemasangan yang terbuka ke internet; pemasangan jaringan lokal
 * tidak memakainya, karena mewajibkan domain berarti mewajibkan sekolah online.
 *
 * Batasnya perlu diketahui: server ini berjalan di mesin milik pembeli. Tanda
 * tangan mencegah lisensi DIPALSUKAN; ia tidak mencegah pemeriksaannya DIBUANG
 * oleh orang yang menambal kode terkompilasi, dan pembeli yang menyalin seluruh
 * database ke server kedua ikut membawa id-nya.
 *
 * Berkas ini disalin apa adanya ke `web-public` (`sync-shared-lib.ts`), jadi ia
 * tidak boleh mengimpor apa pun yang hanya ada di `web-desktop`: tidak ada
 * gateway, tidak ada RBAC, tidak ada `initDatabaseSchema`.
 */

export const LICENSE_PRODUCT = "kos-absensi";
export const LICENSE_SETTING_KEY = "app_license";
export const LICENSE_DIRECTIVE_SETTING_KEY = "app_license_directive";
/** Id acak pemasangan ini. Kode instance diturunkan darinya, tidak disimpan. */
export const WEB_INSTANCE_SETTING_KEY = "web_instance_id";
export const LICENSE_ISSUER = "Kemal Office Studio";

/** Sama dengan `PRODUCT_PUBLIC_KEY_HEX` di `license.rs`. Aman dibagikan. */
const PRODUCT_PUBLIC_KEY_HEX =
  "213db2e48a0fb72b5776206f83d84b71ea005e7a1c41b6291b07ec3dcbabad97";

const LICENSE_PREFIX = "LIS1";
const DIRECTIVE_PREFIX = "LDIR1";
const MAX_LICENSE_TEXT = 16_384;
const MAX_DIRECTIVE_TEXT = 4_096;
const MAX_DIRECTIVE_MESSAGE_CHARS = 300;
const DIRECTIVE_ACTIONS: readonly LicenseDirectiveAction[] = [
  "ok",
  "warning",
  "suspended",
  "revoked",
];
const DIRECTIVE_KEYS: readonly string[] = [
  "v",
  "produk",
  "license_id",
  "seq",
  "issued_at",
  "action",
  "due_date",
  "message",
];
const LICENSE_ID_PATTERN = /^[A-Za-z0-9-]{1,40}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HEARTBEAT_THROTTLE_MS = 6 * 3_600_000;
const MAX_DEVICES = 200;
const MAX_HOLDER_CHARS = 120;
const MAX_WEBSITES = 10;
const LICENSE_KINDS: readonly string[] = ["beli_putus", "sewa"];
const LICENSE_KEYS: readonly string[] = [
  "v",
  "produk",
  "id",
  "pemegang",
  "jenis",
  "terbit",
  "pembaruan_sampai",
  "berlaku_sampai",
  "perangkat",
  "kunci_mobile",
  "instance_web",
  "website",
];

/** Sama dengan `READ_ONLY_EXTRA_PERMISSIONS` di `license.rs`. */
const READ_ONLY_EXTRA_PERMISSIONS: readonly string[] = [
  "sync.retry",
  "database_backup.export",
];

const DEVICE_CODE_PATTERN =
  /^[WLAM]-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/;
const INSTANCE_CODE_PATTERN =
  /^S-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * Apakah build ini menegakkan lisensi. Nilainya ditanam saat BUILD lewat `env`
 * di `next.config.ts`, bukan dibaca dari `.env` server: sakelar yang dibaca saat
 * jalan bisa dimatikan pembeli dengan satu baris. Image pembeli dibangun dengan
 * nilai 1; deployment milik pemilik aplikasi tidak.
 */
export function isLicenseEnforced() {
  return process.env.KOS_LICENSE_ENFORCED === "1";
}

/** Tanggal build (WIB), ditanam `next.config.ts`. Padanan `BUILD_DATE` Rust. */
export function licenseBuildDate() {
  return process.env.KOS_BUILD_DATE ?? "";
}

/** URL Portal Lisensi (ditanam saat build), kosong bila offline-only. */
export function licenseServerUrl(): string | null {
  const raw = (process.env.KOS_LICENSE_SERVER_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!raw) return null;
  if (
    raw.startsWith("https://") ||
    raw.startsWith("http://localhost") ||
    raw.startsWith("http://127.0.0.1")
  ) {
    return raw;
  }
  return null;
}

export interface LicenseEvaluation {
  state: LicenseState;
  readOnlyReason: LicenseReadOnlyReason | null;
  message: string | null;
  license: LicensePayload | null;
  directiveAction: LicenseDirectiveAction | null;
  directiveMessage: string | null;
  directiveDueDate: string | null;
}

/** `YYYY-MM-DD` persis dan tanggal yang benar-benar ada. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (days[month - 1] ?? 0);
}

/** Cermin `alamatWebsiteSah` (penerbit) dan `is_website_host` (Rust). */
export function isWebsiteHost(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 4 || value.length > 253) {
    return false;
  }
  const labels = value.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (label.length < 1 || label.length > 63) return false;
    if (!/^[a-z0-9-]+$/.test(label)) return false;
    if (label.startsWith("-") || label.endsWith("-")) return false;
  }
  return /[a-z]/.test(labels[labels.length - 1] ?? "");
}

/**
 * Cermin `validasiLisensi` (penerbit) dan `validate_payload` (Rust): urutan
 * pemeriksaan dan pesannya sama.
 */
export function validateLicensePayload(value: unknown): {
  product: string;
  license: LicensePayload;
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Isi lisensi harus berupa objek JSON.");
  }
  const object = value as Record<string, unknown>;
  for (const key of Object.keys(object)) {
    if (!LICENSE_KEYS.includes(key)) {
      throw new Error(`Kolom lisensi tidak dikenal: ${key}.`);
    }
  }
  if (object.v !== 1) throw new Error("Versi lisensi tidak didukung.");
  const product = object.produk;
  if (
    typeof product !== "string" ||
    !/^[a-z0-9][a-z0-9-]{1,39}$/.test(product)
  ) {
    throw new Error("Kode produk tidak sah.");
  }
  const id = object.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(id)) {
    throw new Error("ID lisensi tidak sah.");
  }
  const holder = object.pemegang;
  if (
    typeof holder !== "string" ||
    holder.length === 0 ||
    holder.trim() !== holder ||
    [...holder].length > MAX_HOLDER_CHARS ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: justru itu yang ditolak
    /[\u0000-\u001f\u007f]/.test(holder)
  ) {
    throw new Error("Nama pemegang lisensi tidak sah.");
  }
  const kind = object.jenis;
  if (typeof kind !== "string" || !LICENSE_KINDS.includes(kind)) {
    throw new Error("Jenis lisensi tidak dikenal.");
  }
  const issued = object.terbit;
  if (!isCalendarDate(issued)) throw new Error("Tanggal terbit tidak sah.");
  const updatesUntil = object.pembaruan_sampai;
  if (!isCalendarDate(updatesUntil)) {
    throw new Error("Tanggal pembaruan_sampai tidak sah.");
  }
  if (updatesUntil < issued) {
    throw new Error("pembaruan_sampai tidak boleh sebelum tanggal terbit.");
  }
  let validUntil: string | null = null;
  if (kind === "beli_putus") {
    if (object.berlaku_sampai !== null) {
      throw new Error("Lisensi beli_putus tidak punya berlaku_sampai.");
    }
  } else {
    if (!isCalendarDate(object.berlaku_sampai)) {
      throw new Error("Lisensi sewa wajib punya berlaku_sampai.");
    }
    if (object.berlaku_sampai < issued) {
      throw new Error("berlaku_sampai tidak boleh sebelum tanggal terbit.");
    }
    validUntil = object.berlaku_sampai;
  }
  const devices = object.perangkat;
  if (!Array.isArray(devices) || devices.length > MAX_DEVICES) {
    throw new Error(
      `Daftar perangkat harus berupa array berisi maksimal ${MAX_DEVICES} kode.`,
    );
  }
  const codes: string[] = [];
  for (const device of devices) {
    if (typeof device !== "string" || !DEVICE_CODE_PATTERN.test(device)) {
      throw new Error(`Kode perangkat tidak sah: ${String(device)}.`);
    }
    if (codes.includes(device)) {
      throw new Error(`Kode perangkat ganda: ${device}.`);
    }
    codes.push(device);
  }
  if (typeof object.kunci_mobile !== "boolean") {
    throw new Error("kunci_mobile harus true atau false.");
  }
  let webInstance: string | null = null;
  if ("instance_web" in object) {
    if (
      typeof object.instance_web !== "string" ||
      !INSTANCE_CODE_PATTERN.test(object.instance_web)
    ) {
      throw new Error("Kode instance Web tidak sah.");
    }
    webInstance = object.instance_web;
  }
  const websites: string[] = [];
  if ("website" in object) {
    if (webInstance === null) {
      throw new Error("website hanya berlaku bersama instance_web.");
    }
    const entries = object.website;
    if (
      !Array.isArray(entries) ||
      entries.length < 1 ||
      entries.length > MAX_WEBSITES
    ) {
      throw new Error(
        `Daftar website harus berupa array berisi 1-${MAX_WEBSITES} alamat.`,
      );
    }
    for (const entry of entries) {
      if (!isWebsiteHost(entry)) {
        throw new Error(`Alamat website tidak sah: ${String(entry)}.`);
      }
      if (websites.includes(entry)) {
        throw new Error(`Alamat website ganda: ${entry}.`);
      }
      websites.push(entry);
    }
  }
  return {
    product,
    license: {
      id,
      holder,
      kind: kind as LicenseKind,
      issued,
      updatesUntil,
      validUntil,
      devices: codes,
      lockMobile: object.kunci_mobile,
      webInstance,
      websites,
    },
  };
}

/** Cermin `compact_license_text`: buang SEMUA spasi, tab, dan baris baru. */
export function compactLicenseText(text: string) {
  return text.replace(/\s+/g, "");
}

/**
 * Verifikasi tanda tangan lalu validasi isi. Tanda tangan dihitung atas byte
 * `LIS1.<payload>` persis seperti tertulis, jadi JSON-nya tidak pernah disusun
 * ulang. Cermin `parse_license`.
 */
export function parseLicense(
  rawText: string,
  publicKeyHex: string,
  expectedProduct = LICENSE_PRODUCT,
): LicensePayload {
  if (rawText.length > MAX_LICENSE_TEXT * 4) {
    throw new Error("Teks lisensi terlalu panjang.");
  }
  const text = compactLicenseText(rawText);
  if (text.length > MAX_LICENSE_TEXT) {
    throw new Error("Teks lisensi terlalu panjang.");
  }
  const parts = text.split(".");
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) {
    throw new Error("Teks bukan lisensi LIS1.");
  }
  const [prefix, body, signature] = parts as [string, string, string];
  // `Buffer.from(..., "base64url")` tidak pernah menolak: karakter asing ia
  // lewati diam-diam. Rust menolaknya, jadi di sini diperiksa lebih dulu.
  if (!BASE64URL_PATTERN.test(signature)) {
    throw new Error("Tanda tangan lisensi rusak.");
  }
  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(publicKeyHex, "hex"),
    ]),
    format: "der",
    type: "spki",
  });
  let verified = false;
  try {
    verified = verify(
      null,
      Buffer.from(`${prefix}.${body}`, "utf8"),
      publicKey,
      Buffer.from(signature, "base64url"),
    );
  } catch {
    verified = false;
  }
  if (!verified) throw new Error("Tanda tangan lisensi tidak cocok.");
  let value: unknown;
  try {
    if (!BASE64URL_PATTERN.test(body)) throw new Error("rusak");
    value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new Error("Isi lisensi rusak.");
  }
  const { product, license } = validateLicensePayload(value);
  if (product !== expectedProduct) {
    throw new Error(`Lisensi ini diterbitkan untuk produk lain (${product}).`);
  }
  return license;
}

function expiredMessage(until: string) {
  return `Masa berlaku lisensi berakhir pada ${until}. Aplikasi berjalan dalam mode baca-saja: data tetap bisa dilihat, diekspor, dan disinkronkan. Aktifkan lisensi baru untuk kembali mengubah data.`;
}

function versionMessage(updatesUntil: string, buildDate: string) {
  return `Versi aplikasi ini (build ${buildDate}) lebih baru dari masa pembaruan lisensi (sampai ${updatesUntil}). Aplikasi berjalan dalam mode baca-saja. Perpanjang paket pembaruan, atau pasang kembali versi yang dirilis sebelum tanggal itu.`;
}

function suspendedMessage(custom: string | null) {
  return (
    custom ??
    `Akses aplikasi ditangguhkan sementara ke mode baca-saja oleh ${LICENSE_ISSUER}. Data tetap bisa dilihat, diekspor, dan disinkronkan.`
  );
}

function revokedMessage(custom: string | null) {
  return (
    custom ??
    `Lisensi ini telah dicabut oleh ${LICENSE_ISSUER}. Pasang lisensi baru yang sah untuk melanjutkan.`
  );
}

function isIsoUtc(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_UTC_PATTERN.test(value)) return false;
  if (!isCalendarDate(value.slice(0, 10))) return false;
  const hh = Number(value.slice(11, 13));
  const mm = Number(value.slice(14, 16));
  const ss = Number(value.slice(17, 19));
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59;
}

export function parseDirective(
  rawText: string,
  publicKeyHex = PRODUCT_PUBLIC_KEY_HEX,
  expectedProduct = LICENSE_PRODUCT,
): LicenseDirective {
  if (rawText.length > MAX_DIRECTIVE_TEXT * 2) {
    throw new Error("Teks directive terlalu panjang.");
  }
  const text = compactLicenseText(rawText);
  if (text.length > MAX_DIRECTIVE_TEXT) {
    throw new Error("Teks directive terlalu panjang.");
  }
  const parts = text.split(".");
  if (parts.length !== 3 || parts[0] !== DIRECTIVE_PREFIX) {
    throw new Error("Teks bukan directive LDIR1.");
  }
  const [prefix, body, signature] = parts as [string, string, string];
  if (!BASE64URL_PATTERN.test(signature)) {
    throw new Error("Tanda tangan directive rusak.");
  }
  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(publicKeyHex, "hex"),
    ]),
    format: "der",
    type: "spki",
  });
  let verified = false;
  try {
    verified = verify(
      null,
      Buffer.from(`${prefix}.${body}`, "utf8"),
      publicKey,
      Buffer.from(signature, "base64url"),
    );
  } catch {
    verified = false;
  }
  if (!verified) throw new Error("Tanda tangan directive tidak cocok.");
  let value: unknown;
  try {
    if (!BASE64URL_PATTERN.test(body)) throw new Error("rusak");
    value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new Error("Isi directive rusak.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Isi directive harus berupa objek JSON.");
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!DIRECTIVE_KEYS.includes(key)) {
      throw new Error(`Kolom directive tidak dikenal: ${key}.`);
    }
  }
  if (obj.v !== 1) throw new Error("Versi directive tidak didukung.");
  if (typeof obj.produk !== "string" || obj.produk !== expectedProduct) {
    throw new Error("Kode produk directive tidak cocok.");
  }
  if (
    typeof obj.license_id !== "string" ||
    !LICENSE_ID_PATTERN.test(obj.license_id)
  ) {
    throw new Error("ID lisensi directive tidak sah.");
  }
  if (
    typeof obj.seq !== "number" ||
    !Number.isInteger(obj.seq) ||
    obj.seq < 1
  ) {
    throw new Error("Nomor urut directive tidak sah.");
  }
  if (!isIsoUtc(obj.issued_at)) {
    throw new Error("Timestamp directive tidak sah.");
  }
  if (
    typeof obj.action !== "string" ||
    !(DIRECTIVE_ACTIONS as readonly string[]).includes(obj.action)
  ) {
    throw new Error("Aksi directive tidak dikenal.");
  }
  if (obj.due_date !== null && !isCalendarDate(obj.due_date)) {
    throw new Error("Tanggal batas waktu directive tidak sah.");
  }
  if (obj.message !== null) {
    if (
      typeof obj.message !== "string" ||
      obj.message.trim() !== obj.message ||
      obj.message.length === 0 ||
      [...obj.message].length > MAX_DIRECTIVE_MESSAGE_CHARS ||
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control chars are rejected
      /[\u0000-\u001f\u007f]/.test(obj.message)
    ) {
      throw new Error("Pesan directive tidak sah.");
    }
  }
  return {
    produk: obj.produk,
    licenseId: obj.license_id,
    seq: obj.seq,
    issuedAt: obj.issued_at,
    action: obj.action as LicenseDirectiveAction,
    dueDate: obj.due_date,
    message: obj.message,
  };
}

export function isSignedDirectiveText(
  text: string,
  publicKeyHex = PRODUCT_PUBLIC_KEY_HEX,
): boolean {
  try {
    parseDirective(text, publicKeyHex);
    return true;
  } catch {
    return false;
  }
}

export function shouldAcceptDirective(
  incoming: LicenseDirective,
  current: LicenseDirective | null,
): boolean {
  if (!current) return true;
  if (current.licenseId === incoming.licenseId && incoming.seq < current.seq) {
    return false;
  }
  return true;
}

/**
 * Nilai sebuah lisensi untuk server ini. Padanan `evaluate` di Rust, dengan
 * kode instance dan alamat sebagai pengganti kode perangkat.
 *
 * Tiga penolakan "pemasangan ini tidak tercantum" memakai status yang sama
 * dengan Desktop (`device_not_listed`), supaya layar aktivasi yang sudah ada
 * menanganinya tanpa cabang baru.
 */
export function evaluateWebLicense(input: {
  text: string | null;
  publicKeyHex: string;
  instanceCode: string;
  /** Host permintaan tanpa port; `null` bila tidak terbaca. */
  host: string | null;
  buildDate: string;
  today: string;
  directiveText?: string | null;
}): LicenseEvaluation {
  const blocked = (
    state: LicenseState,
    message: string,
    license: LicensePayload | null = null,
  ): LicenseEvaluation => ({
    state,
    readOnlyReason: null,
    message,
    license,
    directiveAction: null,
    directiveMessage: null,
    directiveDueDate: null,
  });

  const text = input.text?.trim() ?? "";
  if (!text) {
    return blocked(
      "missing",
      `Server ini belum memiliki lisensi. Kirim kode server di bawah kepada ${LICENSE_ISSUER} untuk mendapatkannya.`,
    );
  }
  let license: LicensePayload;
  try {
    license = parseLicense(text, input.publicKeyHex);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return blocked("invalid", `Lisensi tidak sah: ${reason}`);
  }
  if (license.webInstance === null) {
    return blocked(
      "device_not_listed",
      `Lisensi ${license.holder} belum mencakup versi Web. Kirim kode server ini (${input.instanceCode}) kepada ${LICENSE_ISSUER} untuk ditambahkan.`,
      license,
    );
  }
  if (license.webInstance !== input.instanceCode) {
    return blocked(
      "device_not_listed",
      `Server ini (${input.instanceCode}) tidak terdaftar di lisensi ${license.holder}. Kirim kode server ini kepada ${LICENSE_ISSUER} untuk ditambahkan.`,
      license,
    );
  }
  if (
    license.websites.length > 0 &&
    (input.host === null || !license.websites.includes(input.host))
  ) {
    return blocked(
      "device_not_listed",
      `Alamat ${input.host ?? "ini"} tidak tercantum di lisensi ${license.holder}. Buka aplikasi lewat alamat yang terdaftar, atau minta ${LICENSE_ISSUER} menambahkan alamat ini.`,
      license,
    );
  }

  let directive: LicenseDirective | null = null;
  const rawDirective = input.directiveText?.trim() ?? "";
  if (rawDirective) {
    try {
      const parsed = parseDirective(rawDirective, input.publicKeyHex);
      if (parsed.licenseId === license.id) {
        directive = parsed;
      }
    } catch {
      // Directive rusak atau tanda tangan tidak cocok diabaikan (fail-open).
    }
  }

  if (directive?.action === "revoked") {
    return {
      state: "revoked",
      readOnlyReason: null,
      message: revokedMessage(directive.message),
      license,
      directiveAction: "revoked",
      directiveMessage: directive.message,
      directiveDueDate: directive.dueDate,
    };
  }

  if (license.validUntil !== null && input.today > license.validUntil) {
    return {
      state: "read_only",
      readOnlyReason: "expired",
      message: expiredMessage(license.validUntil),
      license,
      directiveAction: directive?.action ?? null,
      directiveMessage: directive?.message ?? null,
      directiveDueDate: directive?.dueDate ?? null,
    };
  }
  if (input.buildDate > license.updatesUntil) {
    return {
      state: "read_only",
      readOnlyReason: "version_not_covered",
      message: versionMessage(license.updatesUntil, input.buildDate),
      license,
      directiveAction: directive?.action ?? null,
      directiveMessage: directive?.message ?? null,
      directiveDueDate: directive?.dueDate ?? null,
    };
  }
  if (directive?.action === "suspended") {
    return {
      state: "read_only",
      readOnlyReason: "suspended",
      message: suspendedMessage(directive.message),
      license,
      directiveAction: "suspended",
      directiveMessage: directive.message,
      directiveDueDate: directive.dueDate,
    };
  }
  return {
    state: "active",
    readOnlyReason: null,
    message: null,
    license,
    directiveAction: directive?.action ?? null,
    directiveMessage: directive?.message ?? null,
    directiveDueDate: directive?.dueDate ?? null,
  };
}

/** Cermin `read_only_allows`. */
export function readOnlyAllows(permission: string) {
  return (
    permission.endsWith(".view") ||
    READ_ONLY_EXTRA_PERMISSIONS.includes(permission)
  );
}

/**
 * Cermin `device_code` di Rust dengan awalan `S`: 16 hex pertama SHA-256 id
 * mentah. Nama produk ikut di-hash supaya id yang sama memberi kode berbeda
 * untuk tiap aplikasi milik penerbit yang sama.
 */
export function instanceCodeFromId(rawId: string) {
  const hex = createHash("sha256")
    .update(`lisensi-perangkat-v1:${LICENSE_PRODUCT}:${rawId}`, "utf8")
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `S-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

/** Cermin `rental_days_left`: hari terakhir sewa = 1, sewa yang lewat = 0. */
export function rentalDaysLeft(validUntil: string, today: string) {
  const day = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;
  return Math.max(0, Math.round(day(validUntil) - day(today)) + 1);
}

/**
 * Host yang dipakai pengguna, dengan aturan yang SAMA dengan pemeriksaan
 * same-origin (`isSameOriginRequest`): `x-forwarded-host` bila ada, selain itu
 * `host`. Memakai sumber yang sama berarti proxy yang memalsukan host supaya
 * cocok dengan lisensi sekaligus mematahkan pemeriksaan same-origin, karena
 * browser tetap mengirim Origin yang sebenarnya.
 */
export function requestHost(request: Request): string | null {
  const forwarded = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const raw = forwarded || request.headers.get("host") || "";
  const host = raw.replace(/:\d+$/, "").toLowerCase();
  return host || null;
}

// ---------------------------------------------------------------------------
// I/O
// ---------------------------------------------------------------------------

interface LicenseContext {
  text: string | null;
  directiveText: string | null;
  /** Kosong bila id instance belum ada dan pemanggil tidak boleh membuatnya. */
  instanceCode: string;
  today: string;
}

export interface LicenseReadOptions {
  /**
   * `false` untuk pembaca yang tidak boleh menulis ke database, yaitu situs
   * publik. Tanpa id instance, lisensi apa pun dinilai "tidak tercantum":
   * id-nya baru lahir saat aplikasi admin dibuka pertama kali.
   */
  createInstance?: boolean;
  /**
   * Hanya diisi oleh tes, yang menandatangani lisensinya dengan kunci uji;
   * kunci privat produk tidak pernah ada di repo ini.
   */
  publicKeyHex?: string;
}

/** Lisensi jarang berubah; satu pembacaan cukup untuk banyak permintaan. */
const CONTEXT_TTL_MS = 30_000;
let cachedContext: {
  at: number;
  client: Client;
  value: LicenseContext;
} | null = null;

export function invalidateLicenseCache() {
  cachedContext = null;
}

async function readContextRow(client: Client) {
  const result = await client.execute({
    // Tanggal dari jam DATABASE dan dalam WIB, sama seperti seluruh tanggal
    // operasional aplikasi; jam proses server bisa berbeda zona.
    sql: `SELECT
        (SELECT value FROM setting_gex_system WHERE key = ?) AS license_text,
        (SELECT value FROM setting_gex_system WHERE key = ?) AS directive_text,
        (SELECT value FROM setting_gex_system WHERE key = ?) AS instance_id,
        date('now', '+7 hours') AS today;`,
    args: [
      LICENSE_SETTING_KEY,
      LICENSE_DIRECTIVE_SETTING_KEY,
      WEB_INSTANCE_SETTING_KEY,
    ],
  });
  const row = result.rows[0];
  return {
    text: row?.license_text == null ? null : String(row.license_text),
    directiveText:
      row?.directive_text == null ? null : String(row.directive_text),
    instanceId: row?.instance_id == null ? "" : String(row.instance_id).trim(),
    today: String(row?.today ?? ""),
  };
}

/**
 * Lisensi tersimpan, kode instance, dan tanggal hari ini.
 *
 * Id instance lahir di sini pada pembacaan pertama. `DO NOTHING` membuat dua
 * permintaan pertama yang bersamaan berakhir dengan id yang sama: yang kalah
 * membaca ulang milik yang menang.
 */
export async function loadLicenseContext(
  client: Client,
  options: LicenseReadOptions = {},
): Promise<LicenseContext> {
  const now = Date.now();
  if (
    cachedContext &&
    cachedContext.client === client &&
    now - cachedContext.at < CONTEXT_TTL_MS
  ) {
    return cachedContext.value;
  }
  let row = await readContextRow(client);
  if (!row.instanceId && options.createInstance !== false) {
    await client.execute({
      sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING;",
      args: [WEB_INSTANCE_SETTING_KEY, randomBytes(16).toString("hex")],
    });
    row = await readContextRow(client);
  }
  const value = {
    text: row.text,
    directiveText: row.directiveText,
    instanceCode: row.instanceId ? instanceCodeFromId(row.instanceId) : "",
    today: row.today,
  };
  // Jangan cache konteks yang belum memiliki `instanceCode` (misalnya pembacaan
  // publik `createInstance: false` sebelum pemasangan awal), supaya pemanggilan
  // berikutnya yang boleh membuat `web_instance_id` tidak terhalang cache 30 dtk
  // (temuan A2-43).
  if (value.instanceCode) {
    cachedContext = { at: now, client, value };
  }
  return value;
}

export function toLicenseStatus(
  evaluation: LicenseEvaluation,
  context: LicenseContext,
): LicenseStatus {
  return {
    state: evaluation.state,
    readOnlyReason: evaluation.readOnlyReason,
    message: evaluation.message,
    license: evaluation.license,
    daysLeft: evaluation.license?.validUntil
      ? rentalDaysLeft(evaluation.license.validUntil, context.today)
      : null,
    deviceCode: context.instanceCode,
    deviceBound: true,
    buildDate: licenseBuildDate(),
    directiveAction: evaluation.directiveAction,
    directiveMessage: evaluation.directiveMessage,
    directiveDueDate: evaluation.directiveDueDate,
    onlineCheckEnabled: Boolean(licenseServerUrl()),
  };
}

export async function resolveWebLicense(
  client: Client,
  request: Request,
  options: LicenseReadOptions = {},
) {
  const internalUrl = process.env.KOS_SYNC_INTERNAL_URL?.trim().replace(
    /\/+$/,
    "",
  );
  if (isLicenseEnforced() && internalUrl && !options.publicKeyHex) {
    try {
      const response = await fetch(`${internalUrl}/_internal/license/check`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-kos-internal-secret": process.env.KOS_SYNC_INTERNAL_SECRET ?? "",
        },
        body: JSON.stringify({
          host: requestHost(request),
          createInstance: options.createInstance !== false,
        }),
        signal: AbortSignal.timeout(3_000),
      });
      if (!response.ok) {
        return {
          evaluation: {
            state: "invalid" as const,
            readOnlyReason: null,
            message:
              "Verifikasi lisensi ke layanan inti gagal. Hubungi administrator server.",
            license: null,
            directiveAction: null,
            directiveMessage: null,
            directiveDueDate: null,
          },
          context: {
            text: null,
            directiveText: null,
            instanceCode: "",
            today: "",
          },
        };
      }
      const data = (await response.json()) as {
        evaluation: LicenseEvaluation;
        context: LicenseContext;
      };
      return data;
    } catch {
      return {
        evaluation: {
          state: "invalid" as const,
          readOnlyReason: null,
          message:
            "Layanan verifikasi lisensi tidak dapat dihubungi. Hubungi administrator server.",
          license: null,
          directiveAction: null,
          directiveMessage: null,
          directiveDueDate: null,
        },
        context: {
          text: null,
          directiveText: null,
          instanceCode: "",
          today: "",
        },
      };
    }
  }
  const context = await loadLicenseContext(client, options);
  const evaluation = evaluateWebLicense({
    text: context.text,
    publicKeyHex: options.publicKeyHex ?? PRODUCT_PUBLIC_KEY_HEX,
    instanceCode: context.instanceCode,
    host: requestHost(request),
    buildDate: licenseBuildDate(),
    today: context.today,
    directiveText: context.directiveText,
  });
  return { evaluation, context };
}

/**
 * Alasan lisensi menolak satu permintaan, atau `null` bila boleh lanjut.
 * `permission` kosong berarti tindakan tanpa izin tertentu (login, mengamankan
 * akun sendiri): cukup lisensinya tidak memblokir. Padanan `gate_login` +
 * `enforce_any` di Rust.
 *
 * Selalu `null` pada build yang tidak menegakkan lisensi, tanpa menyentuh
 * database.
 */
export async function licenseRejection(
  client: Client,
  request: Request,
  permission: string | null,
  options: LicenseReadOptions = {},
): Promise<string | null> {
  if (!isLicenseEnforced()) return null;
  const { evaluation } = await resolveWebLicense(client, request, options);
  if (evaluation.state === "active") return null;
  if (evaluation.state !== "read_only") {
    return evaluation.message ?? "Lisensi tidak sah.";
  }
  if (permission !== null && !readOnlyAllows(permission)) {
    return evaluation.message ?? "Lisensi berada dalam mode baca-saja.";
  }
  return null;
}

/**
 * Periksa teks lisensi yang akan dipasang. Hanya lisensi yang AKTIF penuh
 * untuk pemasangan ini yang diterima, supaya tidak ada yang mengunci dirinya
 * keluar dengan memasang lisensi yang tidak mencantumkan servernya. Cermin
 * `check_installable`.
 */
export async function checkInstallableLicense(
  client: Client,
  request: Request,
  text: string,
  options: LicenseReadOptions = {},
) {
  const context = await loadLicenseContext(client, options);
  const evaluation = evaluateWebLicense({
    text: compactLicenseText(text),
    publicKeyHex: options.publicKeyHex ?? PRODUCT_PUBLIC_KEY_HEX,
    instanceCode: context.instanceCode,
    host: requestHost(request),
    buildDate: licenseBuildDate(),
    today: context.today,
  });
  if (evaluation.state !== "active") {
    throw new Error(evaluation.message ?? "Lisensi tidak sah.");
  }
  return evaluation;
}

export async function storeLicense(
  client: Client,
  text: string,
  publicKeyHex = PRODUCT_PUBLIC_KEY_HEX,
) {
  const compact = compactLicenseText(text);
  await client.execute({
    sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
    args: [LICENSE_SETTING_KEY, compact],
  });
  // Pemulihan offline: jika directive tersimpan bukan untuk lisensi baru ini, hapus.
  try {
    const newLic = parseLicense(compact, publicKeyHex);
    const dirRes = await client.execute({
      sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
      args: [LICENSE_DIRECTIVE_SETTING_KEY],
    });
    const rawDir = dirRes.rows[0]?.value
      ? String(dirRes.rows[0].value).trim()
      : "";
    if (rawDir) {
      let shouldClear = false;
      try {
        const parsedDir = parseDirective(rawDir, publicKeyHex);
        if (parsedDir.licenseId !== newLic.id) shouldClear = true;
      } catch {
        shouldClear = true;
      }
      if (shouldClear) {
        await client.execute({
          sql: "DELETE FROM setting_gex_system WHERE key = ?;",
          args: [LICENSE_DIRECTIVE_SETTING_KEY],
        });
      }
    }
  } catch {
    // Abaikan bila storeLicense dipanggil dengan teks non-standar dalam tes.
  }
  invalidateLicenseCache();
}

export async function storeDirective(
  client: Client,
  rawDirective: string,
  expectedLicenseId: string,
  publicKeyHex = PRODUCT_PUBLIC_KEY_HEX,
): Promise<boolean> {
  const incoming = parseDirective(rawDirective, publicKeyHex);
  if (incoming.licenseId !== expectedLicenseId) return false;
  const existingRes = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [LICENSE_DIRECTIVE_SETTING_KEY],
  });
  const rawExisting = existingRes.rows[0]?.value
    ? String(existingRes.rows[0].value).trim()
    : "";
  let current: LicenseDirective | null = null;
  if (rawExisting) {
    try {
      current = parseDirective(rawExisting, publicKeyHex);
    } catch {
      current = null;
    }
  }
  if (!shouldAcceptDirective(incoming, current)) {
    return false;
  }
  await client.execute({
    sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
    args: [LICENSE_DIRECTIVE_SETTING_KEY, compactLicenseText(rawDirective)],
  });
  invalidateLicenseCache();
  return true;
}

let lastWebHeartbeatAttemptMs = 0;

export async function checkLicenseOnlineWeb(
  client: Client,
  request: Request,
  options: LicenseReadOptions & {
    fetchFn?: typeof fetch;
    serverUrl?: string | null;
  } = {},
): Promise<LicenseOnlineCheckResult> {
  const current = await resolveWebLicense(client, request, options);
  const currentStatus = toLicenseStatus(current.evaluation, current.context);
  const serverUrl =
    options.serverUrl !== undefined ? options.serverUrl : licenseServerUrl();
  if (!serverUrl) {
    return {
      status: currentStatus,
      synced: false,
      updatedLicense: false,
      message: "Server pembaruan lisensi tidak dikonfigurasi pada build ini.",
    };
  }
  const license = current.evaluation.license;
  const licenseText = current.context.text
    ? compactLicenseText(current.context.text)
    : "";
  if (!license || !licenseText) {
    return {
      status: currentStatus,
      synced: false,
      updatedLicense: false,
      message:
        "Belum ada lisensi terpasang untuk disinkronkan dengan server lisensi.",
    };
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const licenseHash = createHash("sha256")
    .update(licenseText, "utf8")
    .digest("hex");
  const publicKeyHex = options.publicKeyHex ?? PRODUCT_PUBLIC_KEY_HEX;

  let body: {
    ok?: boolean;
    directive?: string | null;
    latest_license?: string | null;
  };
  try {
    const resp = await fetchImpl(`${serverUrl}/api/v1/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        v: 1,
        produk: LICENSE_PRODUCT,
        license_id: license.id,
        license_hash: licenseHash,
        runtime: "web",
        device_code: current.context.instanceCode,
        website_host: requestHost(request),
        build_date: licenseBuildDate() || null,
        license_state: current.evaluation.state,
        client_date: current.context.today || null,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      return {
        status: currentStatus,
        synced: false,
        updatedLicense: false,
        message: `Server lisensi merespons status ${resp.status}. Status lokal tetap dipakai.`,
      };
    }
    body = (await resp.json()) as typeof body;
  } catch {
    return {
      status: currentStatus,
      synced: false,
      updatedLicense: false,
      message:
        "Server lisensi tidak dapat dijangkau (mode offline). Status lokal tetap dipakai.",
    };
  }

  let updatedLicense = false;
  if (typeof body.directive === "string" && body.directive.trim()) {
    try {
      await storeDirective(client, body.directive, license.id, publicKeyHex);
    } catch {
      // Abaikan directive yang tidak valid.
    }
  }

  if (typeof body.latest_license === "string" && body.latest_license.trim()) {
    try {
      await checkInstallableLicense(
        client,
        request,
        body.latest_license,
        options,
      );
      await storeLicense(client, body.latest_license, publicKeyHex);
      updatedLicense = true;
    } catch {
      // Lisensi baru tidak cocok / belum memenuhi syarat untuk server ini.
    }
  }

  const next = await resolveWebLicense(client, request, options);
  return {
    status: toLicenseStatus(next.evaluation, next.context),
    synced: true,
    updatedLicense,
    message: updatedLicense
      ? "Lisensi baru berhasil diperbarui otomatis dari server."
      : "Status lisensi berhasil disinkronkan dengan server.",
  };
}

export function maybeTriggerWebHeartbeat(client: Client, request: Request) {
  if (!isLicenseEnforced() || !licenseServerUrl()) return;
  const now = Date.now();
  if (now - lastWebHeartbeatAttemptMs < HEARTBEAT_THROTTLE_MS) return;
  lastWebHeartbeatAttemptMs = now;
  void checkLicenseOnlineWeb(client, request).catch(() => {
    // Fail-open: heartbeat latar belakang tidak pernah mengganggu aplikasi.
  });
}
