/**
 * Pengamanan akun jebakan (Canary / Silent Trap) & kejadian keamanan:
 * aturan murni kembar `desktop/keamanan_canary.rs`.
 *
 * Diuji dengan vektor yang sama (`keamanan-canary.vektor.json`) di
 * `keamanan-canary.test.ts` dan modul tes Rust-nya.
 *
 * Invarian keras:
 * - Tidak pernah memuat password yang diketik, kode TOTP, token bot/sesi/DB,
 *   hash password, atau data pribadi siswa/pegawai.
 * - Menggunakan hash FNV-1a 32-bit murni (zero-dep) agar identik 100% di
 *   browser, Node, Bun, dan Rust.
 */

export const MAKS_CANARY_AKTIF = 5;
export const MAKS_CATATAN_CANARY = 120;
export const MAKS_RINGKASAN_KEAMANAN = 300;
export const COOLDOWN_KEAMANAN_DETIK = 900; // 15 menit

export const KEJADIAN_KEAMANAN = [
  "keamanan_canary",
  "keamanan_brute_force",
  "keamanan_login_superadmin",
  "keamanan_ubah_akses",
  "keamanan_perangkat",
  "keamanan_db_lisensi",
] as const;
export type KejadianKeamanan = (typeof KEJADIAN_KEAMANAN)[number];

/** Empat kejadian mendesak yang mencoba kirim instan (timeout 3 detik). */
export const KEJADIAN_KEAMANAN_MENDESAK = [
  "keamanan_canary",
  "keamanan_brute_force",
  "keamanan_login_superadmin",
  "keamanan_db_lisensi",
] as const;

export const TINGKAT_KEAMANAN = ["kritis", "tinggi", "info"] as const;
export type TingkatKeamanan = (typeof TINGKAT_KEAMANAN)[number];

export const JALUR_KEAMANAN = [
  "web_login",
  "web_reset",
  "desktop_login",
  "mobile_login",
  "admin",
  "sync",
] as const;
export type JalurKeamanan = (typeof JALUR_KEAMANAN)[number];

export type EventLogKeamanan =
  | "SECURITY_CANARY"
  | "SECURITY_BRUTEFORCE"
  | "SECURITY_2FA_FAIL";

// SQL konstan kembar (diperiksa tes terhadap `keamanan_canary.rs`).
export const SQL_LIST_CANARY =
  "SELECT username_norm, catatan, aktif, dibuat_oleh, datetime(created_at, '+7 hours') AS dibuat_wib, created_at FROM app_security_canary ORDER BY created_at DESC, username_norm ASC LIMIT 20;";

export const SQL_CEK_CANARY_AKTIF =
  "SELECT username_norm FROM app_security_canary WHERE username_norm = ? AND aktif = 1 LIMIT 1;";

export const SQL_LIST_LOG_KEAMANAN =
  "SELECT id_kejadian, jenis, tingkat, username_target, pelaku, ip_klien, perangkat, jalur, ringkasan, datetime(created_at, '+7 hours') AS waktu_wib, created_at FROM keamanan_log_kejadian ORDER BY created_at DESC, id_kejadian DESC LIMIT 20;";

export const SQL_INSERT_LOG_KEAMANAN =
  "INSERT OR IGNORE INTO keamanan_log_kejadian (id_kejadian, jenis, tingkat, username_target, pelaku, ip_klien, perangkat, jalur, ringkasan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);";

export const LABEL_KEJADIAN_KEAMANAN: Record<KejadianKeamanan, string> = {
  keamanan_canary: "Sentuhan akun jebakan (Canary)",
  keamanan_brute_force: "Brute force / lockout / gagal 2FA berulang",
  keamanan_login_superadmin: "Login Superadmin dari IP atau perangkat baru",
  keamanan_ubah_akses: "Perubahan operator, role, atau izin",
  keamanan_perangkat: "Perangkat baru menunggu atau dicabut",
  keamanan_db_lisensi: "Ekspor/restore database atau perubahan lisensi",
};

/** Cermin `potong_teks`: dihitung per karakter Unicode, bukan byte. */
function potongTeks(teks: string, maks: number): string {
  const karakter = Array.from(teks.trim());
  return karakter.length <= maks
    ? karakter.join("")
    : `${karakter.slice(0, maks - 1).join("")}…`;
}

/** Cermin `bersihkan_satu_baris`: hapus kontrol baris baru agar log JSON tetap 1 baris. */
function bersihkanSatuBaris(teks: string, maks: number): string {
  return potongTeks(teks.replace(/[\r\n]+/g, " "), maks);
}

/** Cermin `normalisasi_username_canary`. */
export function normalisasiUsernameCanary(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Cermin `validasi_username_canary`.
 * Wajib 3-64 karakter ASCII `[a-z0-9._-]` setelah normalisasi.
 */
export function validasiUsernameCanary(raw: string): string {
  const norm = normalisasiUsernameCanary(raw);
  if (norm.length < 3 || norm.length > 64) {
    throw new Error("Username Canary harus 3-64 karakter.");
  }
  if (!/^[a-z0-9._-]+$/.test(norm)) {
    throw new Error(
      "Username Canary hanya boleh berisi huruf kecil, angka, titik, garis bawah, atau tanda minus.",
    );
  }
  return norm;
}

/**
 * Cermin `validasi_catatan_canary`.
 * Opsional, maksimal 120 karakter Unicode.
 */
export function validasiCatatanCanary(raw: string): string {
  const bersih = raw.trim();
  if (Array.from(bersih).length > MAKS_CATATAN_CANARY) {
    throw new Error(`Catatan Canary maksimal ${MAKS_CATATAN_CANARY} karakter.`);
  }
  return bersih;
}

/**
 * Hash FNV-1a 32-bit atas UTF-8 bytes, 8 digit hex lowercase.
 * Cermin `hash_pendek_8` di Rust.
 */
export function hashPendek8(teks: string): string {
  const bytes = new TextEncoder().encode(teks);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Cermin `slot_cooldown_15_menit`. */
export function slotCooldown15Menit(epochDetik: number): number {
  return Math.floor(epochDetik / COOLDOWN_KEAMANAN_DETIK);
}

/** Cermin `id_antrean_keamanan_cooldown`. */
export function idAntreanKeamananCooldown(
  jenis: KejadianKeamanan,
  kunciEntitas: string,
  epochDetik: number,
): string {
  return `sec-${jenis}:${hashPendek8(kunciEntitas)}:${slotCooldown15Menit(epochDetik)}`;
}

/** Cermin `id_antrean_keamanan_tunggal`. */
export function idAntreanKeamananTunggal(
  jenis: KejadianKeamanan,
  idKejadian: string,
): string {
  return `sec-${jenis}:${idKejadian}`;
}

export interface LogKeamananInput {
  event: EventLogKeamanan;
  ip: string;
  jalur: string;
  username: string;
  ts: string;
}

/**
 * Cermin `format_log_keamanan_json`: tepat 1 baris JSON dengan 5 field tetap
 * untuk dibaca CrowdSec. Tidak pernah memuat password, token, atau hash.
 */
export function formatLogKeamananJson(input: LogKeamananInput): string {
  return JSON.stringify({
    event: input.event,
    ip: bersihkanSatuBaris(input.ip, 80),
    jalur: bersihkanSatuBaris(input.jalur, 32),
    username: bersihkanSatuBaris(input.username, 64),
    ts: bersihkanSatuBaris(input.ts, 40),
  });
}

export interface IsiPesanKeamanan {
  jenis: KejadianKeamanan;
  tingkat: TingkatKeamanan;
  usernameTarget?: string;
  pelaku?: string;
  ipKlien?: string;
  perangkat?: string;
  jalur?: string;
  ringkasan: string;
}

/**
 * Cermin `pesan_keamanan`. Teks polos tanpa rahasia.
 */
export function pesanKeamanan(isi: IsiPesanKeamanan): string {
  const ikon =
    isi.tingkat === "kritis" ? "🚨" : isi.tingkat === "tinggi" ? "⚠️" : "🛡️";
  const labelTingkat =
    isi.tingkat === "kritis"
      ? "KRITIS"
      : isi.tingkat === "tinggi"
        ? "TINGGI"
        : "INFO";
  const baris = [
    `${ikon} [${labelTingkat}] ${LABEL_KEJADIAN_KEAMANAN[isi.jenis]}`,
  ];
  const target = (isi.usernameTarget ?? "").trim();
  const pelaku = (isi.pelaku ?? "").trim();
  const ip = (isi.ipKlien ?? "").trim();
  const perangkat = (isi.perangkat ?? "").trim();
  const jalur = (isi.jalur ?? "").trim();
  if (target !== "") baris.push(`Target: ${bersihkanSatuBaris(target, 64)}`);
  if (pelaku !== "") baris.push(`Pelaku: ${bersihkanSatuBaris(pelaku, 64)}`);
  if (ip !== "") baris.push(`IP: ${bersihkanSatuBaris(ip, 80)}`);
  if (perangkat !== "")
    baris.push(`Perangkat: ${bersihkanSatuBaris(perangkat, 80)}`);
  if (jalur !== "") baris.push(`Jalur: ${bersihkanSatuBaris(jalur, 32)}`);
  const ringkasan = bersihkanSatuBaris(isi.ringkasan, MAKS_RINGKASAN_KEAMANAN);
  if (ringkasan !== "") baris.push(`Ringkasan: ${ringkasan}`);
  return baris.join("\n");
}

export function isKejadianKeamananMendesak(jenis: string): boolean {
  return (KEJADIAN_KEAMANAN_MENDESAK as readonly string[]).includes(jenis);
}

export interface CanaryAccountRecord {
  usernameNorm: string;
  catatan: string;
  aktif: boolean;
  dibuatOleh: string;
  dibuatWib: string;
  createdAt: string;
}

export interface KeamananLogRecord {
  idKejadian: string;
  jenis: string;
  tingkat: string;
  usernameTarget: string;
  pelaku: string;
  ipKlien: string;
  perangkat: string;
  jalur: string;
  ringkasan: string;
  waktuWib: string;
  createdAt: string;
}

export interface DeviceSecurityStatus {
  tamperBlocked: boolean;
  tamperReason?: string | null;
  rootDetected: boolean;
  rootIndicators: string[];
}

export interface KeamananPanelData {
  canary: CanaryAccountRecord[];
  logs: KeamananLogRecord[];
  blokirRoot?: boolean;
}
