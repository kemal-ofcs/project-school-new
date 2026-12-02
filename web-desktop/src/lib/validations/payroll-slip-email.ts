/**
 * Aturan murni, konstanta, template pesan, renderer HTML+teks, dan SQL kembar
 * untuk pengiriman slip gaji karyawan ke email masing-masing (schema v80).
 *
 * Kembaran Rust: `src-tauri/src/desktop/payroll_slip_email.rs`.
 * Seluruh konstanta, pesan validasi, SQL, dan hasil render HTML/teks diuji
 * terhadap vektor yang sama di `slip-email.vektor.json` serta pemeriksaan
 * harfiah oleh `payroll-slip-email.test.ts`.
 */

import {
  isValidOperatorEmail,
  normalizeOperatorEmail,
} from "../operators/contact";
import { bacaPajakSnapshot, labelPph } from "./pajak";

export const IZIN_SLIP_EMAIL_KIRIM = "payroll.slip.send";
export const IZIN_SLIP_EMAIL_PENGATURAN = "payroll.config.manage";
export const IZIN_SLIP_EMAIL_LIHAT = "payroll.view";
export const STATUS_RUN_SLIP_EMAIL = "PAID";

export const SLIP_EMAIL_STATUSES = [
  "Menunggu",
  "Terkirim",
  "Gagal",
  "Tanpa Email",
  "Dibatalkan",
] as const;
export type SlipEmailStatus = (typeof SLIP_EMAIL_STATUSES)[number];

export const SLIP_EMAIL_JENIS = ["Otomatis", "Manual"] as const;
export type SlipEmailJenis = (typeof SLIP_EMAIL_JENIS)[number];

export const SLIP_EMAIL_PLACEHOLDERS = [
  "nama",
  "id_karyawan",
  "divisi",
  "periode",
  "instansi",
  "gaji_bersih",
] as const;

export const SLIP_EMAIL_KUNCI_AKTIF = "aktif";
export const SLIP_EMAIL_KUNCI_AKTIF_SEJAK = "aktif_sejak";
export const SLIP_EMAIL_KUNCI_REPLY_TO = "reply_to";
export const SLIP_EMAIL_KUNCI_SUBJEK = "subjek_template";
export const SLIP_EMAIL_KUNCI_PEMBUKA = "pesan_pembuka";
export const SLIP_EMAIL_KUNCI_PENUTUP = "pesan_penutup";

export const SLIP_EMAIL_BATCH = 20;
export const SLIP_EMAIL_BATAS_PERCOBAAN = 3;
export const SLIP_EMAIL_JEDA_MS = 700;
export const SLIP_EMAIL_KLAIM_MENIT = 5;
export const SLIP_EMAIL_JENDELA_HARI = 7;
export const SLIP_EMAIL_RIWAYAT_LIMIT = 500;
export const SLIP_EMAIL_MAKS_SUBJEK = 150;
export const SLIP_EMAIL_MAKS_PESAN = 600;

export const SLIP_EMAIL_SUBJEK_BAWAAN = "Slip Gaji {periode} - {instansi}";
export const SLIP_EMAIL_PEMBUKA_BAWAAN =
  "Halo {nama},\n\nBerikut rincian slip gaji Anda untuk periode {periode}.";
export const SLIP_EMAIL_PENUTUP_BAWAAN =
  "Apabila terdapat pertanyaan terkait rincian slip gaji ini, silakan hubungi Bagian Keuangan / Tata Usaha.\n\nEmail ini bersifat rahasia dan dikirim otomatis untuk penerima yang bersangkutan.";
export const SLIP_EMAIL_INSTANSI_BAWAAN = "Manajemen Sekolah";

export const PESAN_RUN_BELUM_PAID =
  "Slip gaji hanya boleh dikirim untuk batch yang sudah berstatus PAID.";
export const PESAN_RUN_TIDAK_DITEMUKAN = "Batch payroll tidak ditemukan.";
export const PESAN_ITEM_TIDAK_DITEMUKAN =
  "Rincian slip karyawan tidak ditemukan pada batch ini.";
export const PESAN_MASIH_MENUNGGU =
  "Slip untuk karyawan ini masih dalam antrean menunggu dikirim.";
export const PESAN_TANPA_EMAIL =
  "Email karyawan belum diisi atau formatnya tidak valid di data Guru/Karyawan.";
export const PESAN_REPLY_TO_TIDAK_VALID =
  "Format alamat email Reply-To tidak valid.";
export const PESAN_SUBJEK_BARIS_BARU =
  "Subjek email tidak boleh memuat baris baru.";
export const PESAN_KURUNG_TIDAK_TUTUP =
  "Ada tanda { yang tidak ditutup dengan }.";

// SQL kembar (dibandingkan harfiah terhadap `desktop/payroll_slip_email.rs`).
export const SLIP_EMAIL_BACA_SETTING_SQL =
  "SELECT kunci, nilai, COALESCE(diubah_oleh, '') AS diubah_oleh, datetime(updated_at, '+7 hours') AS updated_at FROM app_payroll_slip_setting ORDER BY kunci LIMIT 20;";

export const SLIP_EMAIL_UPSERT_SETTING_SQL =
  "INSERT INTO app_payroll_slip_setting (kunci, nilai, diubah_oleh, updated_at) VALUES (?1, ?2, ?3, datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai, diubah_oleh = excluded.diubah_oleh, updated_at = datetime('now');";

export const SLIP_EMAIL_SET_AKTIF_SEJAK_SQL =
  "INSERT INTO app_payroll_slip_setting (kunci, nilai, diubah_oleh, updated_at) VALUES ('aktif_sejak', datetime('now'), ?1, datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = datetime('now'), diubah_oleh = excluded.diubah_oleh, updated_at = datetime('now');";

export const SLIP_EMAIL_DETEKSI_PAID_SQL =
  "SELECT i.id AS payroll_item_id, i.payroll_run_id, i.id_karyawan, i.nama_karyawan, COALESCE(m.email, '') AS email FROM payroll_runs r JOIN payroll_items i ON i.payroll_run_id = r.id LEFT JOIN master_data m ON m.id_unik = i.id_karyawan WHERE r.status = 'PAID' AND EXISTS (SELECT 1 FROM payroll_audit_logs a WHERE a.payroll_run_id = r.id AND a.action = 'TRANSITION_STATUS' AND a.new_status = 'PAID' AND datetime(a.created_at) >= datetime(?1, '-5 minutes') AND datetime(a.created_at) >= datetime('now', '-7 days')) AND NOT EXISTS (SELECT 1 FROM payroll_slip_email s WHERE s.id_kirim = 'auto:' || i.id) ORDER BY r.period_start ASC, i.nama_karyawan ASC, i.id ASC LIMIT 200;";

export const SLIP_EMAIL_INSERT_ANTREAN_SQL =
  "INSERT OR IGNORE INTO payroll_slip_email (id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, status, last_error, dipicu_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now'), datetime('now'));";

export const SLIP_EMAIL_AMBIL_MENUNGGU_SQL =
  "SELECT id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, attempt_count FROM payroll_slip_email WHERE status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now')) AND NOT EXISTS (SELECT 1 FROM payroll_slip_email g WHERE g.status = 'Menunggu' AND g.klaim_oleh = 'tunda-global' AND g.klaim_sampai >= datetime('now')) ORDER BY created_at ASC, id_kirim ASC LIMIT ?1;";

export const SLIP_EMAIL_KLAIM_SQL =
  "UPDATE payroll_slip_email SET klaim_oleh = ?1, klaim_sampai = datetime('now', '+5 minutes'), updated_at = datetime('now') WHERE id_kirim = ?2 AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));";

export const SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL =
  "UPDATE payroll_slip_email SET klaim_oleh = NULL, klaim_sampai = NULL, updated_at = datetime('now') WHERE status = 'Menunggu' AND klaim_oleh IN ('tunda-global', 'tunda-coba-lagi');";

export const SLIP_EMAIL_TANDAI_TERKIRIM_SQL =
  "UPDATE payroll_slip_email SET status = 'Terkirim', last_error = NULL, sent_at = datetime('now', '+7 hours'), updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_kirim = ?1 AND klaim_oleh = ?2;";

export const SLIP_EMAIL_TANDAI_GAGAL_SQL =
  "UPDATE payroll_slip_email SET status = ?1, attempt_count = attempt_count + 1, last_error = ?2, updated_at = datetime('now'), klaim_oleh = CASE WHEN ?1 = 'Menunggu' THEN 'tunda-coba-lagi' ELSE NULL END, klaim_sampai = CASE WHEN ?1 = 'Menunggu' THEN datetime('now', '+2 minutes') ELSE NULL END WHERE id_kirim = ?3 AND klaim_oleh = ?4;";

export const SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL =
  "UPDATE payroll_slip_email SET last_error = ?1, updated_at = datetime('now'), klaim_oleh = 'tunda-global', klaim_sampai = datetime('now', '+15 minutes') WHERE id_kirim = ?2 AND klaim_oleh = ?3;";

export const SLIP_EMAIL_BATAL_SQL =
  "UPDATE payroll_slip_email SET status = 'Dibatalkan', last_error = ?1, updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_kirim = ?2 AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now') OR klaim_oleh IN ('tunda-global', 'tunda-coba-lagi'));";

export const SLIP_EMAIL_BAHAN_SLIP_SQL =
  "SELECT i.id, i.payroll_run_id, i.id_karyawan, i.nama_karyawan, i.divisi, i.ptkp_status, i.total_regular_hours, i.total_overtime_hours, i.total_overtime_index, i.total_holiday_hours, i.total_holiday_overtime_index, i.total_teaching_jp, i.teaching_salary, i.rate_per_hour, i.basic_salary, i.overtime_salary, i.gross_salary, i.total_allowances, i.total_deductions, i.bpjs_employee_total, i.bpjs_company_total, i.pph21_amount, i.net_salary, i.breakdown_snapshot, r.period_start, r.period_end, r.status AS run_status, r.created_by FROM payroll_items i JOIN payroll_runs r ON r.id = i.payroll_run_id WHERE i.id = ?1 LIMIT 1;";

export const SLIP_EMAIL_KOP_SQL =
  "SELECT company_name, COALESCE(branch_name, '') AS branch_name, COALESCE(address, '') AS address, COALESCE(phone, '') AS phone FROM company_profile WHERE id = 'default_company' LIMIT 1;";

export const SLIP_EMAIL_RIWAYAT_RUN_SQL =
  "SELECT id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, status, attempt_count, COALESCE(last_error, '') AS last_error, COALESCE(dipicu_oleh, '') AS dipicu_oleh, datetime(created_at, '+7 hours') AS dibuat, COALESCE(sent_at, '') AS terkirim FROM payroll_slip_email WHERE payroll_run_id = ?1 ORDER BY datetime(created_at) DESC, id_kirim DESC LIMIT 5000;";

export const SLIP_EMAIL_ITEM_RUN_SQL =
  "SELECT i.id AS payroll_item_id, i.id_karyawan, i.nama_karyawan, COALESCE(m.email, '') AS email FROM payroll_items i LEFT JOIN master_data m ON m.id_unik = i.id_karyawan WHERE i.payroll_run_id = ?1 ORDER BY i.nama_karyawan ASC, i.id ASC LIMIT 1000;";

export const SLIP_EMAIL_RUN_STATUS_SQL =
  "SELECT id, status, period_start, period_end FROM payroll_runs WHERE id = ?1 LIMIT 1;";

export const SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL =
  "SELECT is_active, COALESCE(provider, 'resend') AS provider, COALESCE(sender_email, '') AS sender_email, CASE WHEN TRIM(COALESCE(api_key, '')) <> '' THEN 1 ELSE 0 END AS has_api_key FROM app_mail_config WHERE id = 'default' LIMIT 1;";

export const SLIP_EMAIL_CEK_MENUNGGU_ITEM_SQL =
  "SELECT COUNT(*) AS total FROM payroll_slip_email WHERE payroll_item_id = ?1 AND status = 'Menunggu';";

export const SLIP_EMAIL_AUDIT_MANUAL_SQL =
  "INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at) VALUES (?1, ?2, 'SLIP_EMAIL_ENQUEUE', 'PAID', 'PAID', ?3, ?4, datetime('now'));";

export interface SlipEmailSettings {
  aktif: boolean;
  aktifSejak: string;
  replyTo: string;
  subjekTemplate: string;
  pesanPembuka: string;
  pesanPenutup: string;
  diubahOleh: string;
  diubahPada: string;
  mailSiap: boolean;
  mailProvider: string;
  mailSenderEmail: string;
}

export interface SlipEmailSettingsDraft {
  aktif: boolean;
  replyTo: string;
  subjekTemplate: string;
  pesanPembuka: string;
  pesanPenutup: string;
}

export interface SlipEmailRow {
  idKirim: string;
  payrollRunId: string;
  payrollItemId: string;
  idKaryawan: string;
  namaKaryawan: string;
  emailTujuan: string;
  jenis: SlipEmailJenis;
  status: SlipEmailStatus;
  attemptCount: number;
  lastError: string;
  dipicuOleh: string;
  dibuat: string;
  terkirim: string;
}

export interface SlipEmailItemRingkas {
  payrollItemId: string;
  idKaryawan: string;
  namaKaryawan: string;
  emailSaatIni: string;
  emailValid: boolean;
  terakhir: SlipEmailRow | null;
}

export interface SlipEmailRunStatus {
  runId: string;
  runStatus: string;
  mailSiap: boolean;
  otomatisAktif: boolean;
  ringkasan: {
    totalKaryawan: number;
    terkirim: number;
    menunggu: number;
    gagal: number;
    tanpaEmail: number;
    dibatalkan: number;
    belumDikirim: number;
  };
  items: SlipEmailItemRingkas[];
  riwayat: SlipEmailRow[];
}

export interface SlipEmailEnqueueResult {
  runId: string;
  diantre: number;
  tanpaEmail: number;
  dilewatiMenunggu: number;
  dilewatiSudahTerkirim: number;
}

export interface SlipEmailDrainResult {
  terdeteksi: number;
  terkirim: number;
  gagal: number;
  tanpaEmail: number;
  dihentikanGlobal: boolean;
  pesanHenti: string;
}

export type JenisGalatEmail = "hentikan_batch" | "gagal_permanen" | "coba_lagi";

export type HasilValidasi<T> =
  | { ok: true; nilai: T }
  | { ok: false; galat: string };

export interface BahanSlipEmail {
  runId: string;
  periodStart: string;
  periodEnd: string;
  createdBy: string;
  companyName: string;
  branchName: string;
  address: string;
  phone: string;
  idKaryawan: string;
  namaKaryawan: string;
  divisi: string;
  ptkpStatus: string;
  totalRegularHours: number;
  totalOvertimeHours: number;
  totalOvertimeIndex: number;
  totalHolidayHours: number;
  totalHolidayOvertimeIndex: number;
  totalTeachingJp: number;
  teachingSalary: number;
  basicSalary: number;
  overtimeSalary: number;
  grossSalary: number;
  totalDeductions: number;
  bpjsEmployeeTotal: number;
  pph21Amount: number;
  netSalary: number;
  breakdownSnapshot: string;
  subjekTemplate: string;
  pesanPembuka: string;
  pesanPenutup: string;
}

export interface HasilRenderSlipEmail {
  subject: string;
  text: string;
  html: string;
}

export function idAntreanOtomatis(payrollItemId: string): string {
  return `auto:${payrollItemId.trim()}`;
}

/** Validasi alamat email penerima dari `master_data.email`. */
export function emailPenerimaValid(raw: string): string | null {
  const clean = normalizeOperatorEmail(raw);
  if (!clean || !isValidOperatorEmail(clean)) return null;
  return clean;
}

/** Validasi template teks polos dengan daftar placeholder aman (pola `validateWaTemplate`). */
export function validasiTemplateSlipEmail(
  raw: string,
  maksKarakter: number,
  bolehBarisBaru: boolean,
  label: string,
): HasilValidasi<string> {
  const normalized = raw.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const text = normalized.trim();
  if (!text) return { ok: true, nilai: "" };
  if (!bolehBarisBaru && text.includes("\n")) {
    return { ok: false, galat: PESAN_SUBJEK_BARIS_BARU };
  }
  if ([...text].length > maksKarakter) {
    return {
      ok: false,
      galat: `${label} maksimal ${maksKarakter} karakter.`,
    };
  }
  let rest = text;
  for (;;) {
    const start = rest.indexOf("{");
    if (start < 0) break;
    const after = rest.slice(start + 1);
    const end = after.indexOf("}");
    if (end < 0) return { ok: false, galat: PESAN_KURUNG_TIDAK_TUTUP };
    const name = after.slice(0, end);
    if (!(SLIP_EMAIL_PLACEHOLDERS as readonly string[]).includes(name)) {
      return {
        ok: false,
        galat: `Isian {${name}} tidak dikenal untuk email slip gaji.`,
      };
    }
    rest = after.slice(end + 1);
  }
  return { ok: true, nilai: text };
}

/** Validasi seluruh draft pengaturan email slip gaji sebelum disimpan ke cloud. */
export function validasiPengaturanSlipEmail(
  draft: SlipEmailSettingsDraft,
): HasilValidasi<SlipEmailSettingsDraft> {
  const replyRaw = draft.replyTo.trim();
  let replyTo = "";
  if (replyRaw) {
    const valid = emailPenerimaValid(replyRaw);
    if (!valid) return { ok: false, galat: PESAN_REPLY_TO_TIDAK_VALID };
    replyTo = valid;
  }
  const subjek = validasiTemplateSlipEmail(
    draft.subjekTemplate,
    SLIP_EMAIL_MAKS_SUBJEK,
    false,
    "Subjek email",
  );
  if (!subjek.ok) return subjek;
  const pembuka = validasiTemplateSlipEmail(
    draft.pesanPembuka,
    SLIP_EMAIL_MAKS_PESAN,
    true,
    "Teks pembuka",
  );
  if (!pembuka.ok) return pembuka;
  const penutup = validasiTemplateSlipEmail(
    draft.pesanPenutup,
    SLIP_EMAIL_MAKS_PESAN,
    true,
    "Teks penutup",
  );
  if (!penutup.ok) return penutup;

  return {
    ok: true,
    nilai: {
      aktif: Boolean(draft.aktif),
      replyTo,
      subjekTemplate: subjek.nilai,
      pesanPembuka: pembuka.nilai,
      pesanPenutup: penutup.nilai,
    },
  };
}

/** Pengisian placeholder satu lintasan — nilai yang memuat `{...}` tidak diisi ulang. */
export function renderTemplateSlip(
  template: string,
  vars: Record<string, string>,
): string {
  let out = "";
  let rest = template;
  for (;;) {
    const start = rest.indexOf("{");
    if (start < 0) break;
    out += rest.slice(0, start);
    const after = rest.slice(start + 1);
    const end = after.indexOf("}");
    if (end < 0) return out + rest.slice(start);
    const name = after.slice(0, end);
    out += Object.hasOwn(vars, name) ? vars[name] : `{${name}}`;
    rest = after.slice(end + 1);
  }
  return out + rest;
}

/** Memilih template tersimpan yang valid, atau jatuh ke teks bawaan. */
export function pilihTemplateSlip(
  tersimpan: string,
  bawaan: string,
  maksKarakter: number,
  bolehBarisBaru: boolean,
): string {
  const cek = validasiTemplateSlipEmail(
    tersimpan,
    maksKarakter,
    bolehBarisBaru,
    "Template",
  );
  return cek.ok && cek.nilai ? cek.nilai : bawaan;
}

/** Menghapus karakter kontrol (\r, \n, dsb.) agar header/subjek email satu baris (A2-57). */
export function sanitasiBarisTunggal(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    out += code < 0x20 || code === 0x7f ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Menyensor pola kredensial API key, Bearer token, dan alamat IP dari detail
 * galat sebelum disimpan atau ditampilkan ke pengguna non-Superadmin (A2-64).
 */
export function bersihkanDetailGalatEmail(detail: string): string {
  return detail
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [disensor]")
    .replace(/\bre_[A-Za-z0-9_]{6,}\b/g, "[api-key-disensor]")
    .replace(/\bxkeysib-[A-Za-z0-9-]{6,}\b/gi, "[api-key-disensor]")
    .replace(/\b(api[_-]?key|token)\s*[:=]\s*\S+/gi, "$1=[disensor]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, "[ip-disensor]")
    .trim();
}

/** Klasifikasi galat pengiriman HTTP untuk memutuskan henti batch, gagal permanen, atau coba lagi. */
export function klasifikasiGalatEmail(
  statusCode: number | null,
  detail: string,
): JenisGalatEmail {
  const lower = detail.toLowerCase();
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    statusCode === 429 ||
    lower.includes("nonaktif") ||
    lower.includes("kunci api kosong") ||
    lower.includes("belum dikonfigurasi")
  ) {
    return "hentikan_batch";
  }
  if (statusCode === 400 || statusCode === 422) {
    // A2-58: galat konfigurasi pengirim/domain/akun pada HTTP 400/422 hentikan batch,
    // bukan memvonis seluruh karyawan Gagal permanen.
    if (
      lower.includes("sender") ||
      lower.includes("from") ||
      lower.includes("domain") ||
      lower.includes("not verified") ||
      lower.includes("unverified") ||
      lower.includes("api key") ||
      lower.includes("unauthorized")
    ) {
      return "hentikan_batch";
    }
    return "gagal_permanen";
  }
  return "coba_lagi";
}

/** Menentukan status baris dan jumlah percobaan sesudah kegagalan kirim. */
export function statusSetelahGagalSlip(
  percobaanSebelumnya: number,
  jenisGalat: JenisGalatEmail,
): {
  status: "Menunggu" | "Gagal";
  percobaan: number;
  hentikanBatch: boolean;
} {
  if (jenisGalat === "hentikan_batch") {
    return {
      status: "Menunggu",
      percobaan: percobaanSebelumnya,
      hentikanBatch: true,
    };
  }
  const percobaan = percobaanSebelumnya + 1;
  if (
    jenisGalat === "gagal_permanen" ||
    percobaan >= SLIP_EMAIL_BATAS_PERCOBAAN
  ) {
    return { status: "Gagal", percobaan, hentikanBatch: false };
  }
  return { status: "Menunggu", percobaan, hentikanBatch: false };
}

/** Format Rupiah deterministik (`Rp 1.250.000`, `-Rp 50.000`) identik TS ↔ Rust. */
export function formatRupiahSlip(nominal: number): string {
  const bulat = Math.trunc(nominal);
  const negatif = bulat < 0;
  const digit = String(Math.abs(bulat));
  let hasil = "";
  for (let i = 0; i < digit.length; i++) {
    const sisa = digit.length - i;
    if (i > 0 && sisa % 3 === 0) hasil += ".";
    hasil += digit[i];
  }
  return `${negatif ? "-Rp " : "Rp "}${hasil}`;
}

/** Format jam desimal maks 2 angka tanpa nol berlebih (`160`, `12.5`, `12.75`). */
export function formatJamSlip(nilai: number): string {
  if (!Number.isFinite(nilai)) return "0";
  const bulat = Math.round(nilai * 100);
  if (bulat === 0) return "0";
  const negatif = bulat < 0;
  const abs = Math.abs(bulat);
  const utuh = Math.trunc(abs / 100);
  const pecah = abs % 100;
  const tanda = negatif ? "-" : "";
  if (pecah === 0) return `${tanda}${utuh}`;
  if (pecah % 10 === 0) return `${tanda}${utuh}.${Math.trunc(pecah / 10)}`;
  return `${tanda}${utuh}.${String(pecah).padStart(2, "0")}`;
}

export function escapeHtmlSlip(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function teksKeHtml(value: string): string {
  return escapeHtmlSlip(value).replaceAll("\n", "<br />");
}

interface SnapshotKomponen {
  name: string;
  category: string;
  nominal: number;
}

interface SnapshotBpjs {
  name: string;
  nominal: number;
  is_employee: boolean;
}

interface SnapshotCuti {
  hari: number;
  menit: number;
}

function parseSnapshot(raw: string): {
  allowances: SnapshotKomponen[];
  deductions: SnapshotKomponen[];
  bpjsKaryawan: SnapshotBpjs[];
  cutiDibayar: SnapshotCuti | null;
} {
  try {
    const parsed = JSON.parse(raw || "{}") as Record<string, unknown>;
    const rawComp = Array.isArray(parsed.components) ? parsed.components : [];
    const allowances: SnapshotKomponen[] = [];
    const deductions: SnapshotKomponen[] = [];
    for (const item of rawComp) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const comp: SnapshotKomponen = {
        name: String(obj.name ?? ""),
        category: String(obj.category ?? ""),
        nominal: Math.trunc(Number(obj.nominal ?? 0)) || 0,
      };
      if (comp.category === "ALLOWANCE") allowances.push(comp);
      else if (comp.category === "DEDUCTION") deductions.push(comp);
    }
    const rawBpjs = Array.isArray(parsed.bpjs) ? parsed.bpjs : [];
    const bpjsKaryawan: SnapshotBpjs[] = [];
    for (const item of rawBpjs) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (obj.is_employee === true) {
        bpjsKaryawan.push({
          name: String(obj.name ?? ""),
          nominal: Math.trunc(Number(obj.nominal ?? 0)) || 0,
          is_employee: true,
        });
      }
    }
    let cutiDibayar: SnapshotCuti | null = null;
    if (parsed.cuti_dibayar && typeof parsed.cuti_dibayar === "object") {
      const c = parsed.cuti_dibayar as Record<string, unknown>;
      const hari = Math.trunc(Number(c.hari ?? 0)) || 0;
      const menit = Math.trunc(Number(c.menit ?? 0)) || 0;
      if (hari > 0 || menit > 0) cutiDibayar = { hari, menit };
    }
    return { allowances, deductions, bpjsKaryawan, cutiDibayar };
  } catch {
    return {
      allowances: [],
      deductions: [],
      bpjsKaryawan: [],
      cutiDibayar: null,
    };
  }
}

/**
 * Menyusun subjek, teks polos, dan HTML slip gaji dari angka beku `payroll_items`.
 * Tidak pernah menghitung ulang rumus gaji, PPh 21, atau BPJS.
 */
export function renderSlipEmail(bahan: BahanSlipEmail): HasilRenderSlipEmail {
  const instansi = bahan.companyName.trim() || SLIP_EMAIL_INSTANSI_BAWAAN;
  const cabang = bahan.branchName.trim();
  const alamat = bahan.address.trim();
  const telp = bahan.phone.trim();
  const periode = `${bahan.periodStart} s.d. ${bahan.periodEnd}`;
  const gajiBersih = formatRupiahSlip(bahan.netSalary);
  const totalPotongan =
    Math.trunc(bahan.totalDeductions) +
    Math.trunc(bahan.bpjsEmployeeTotal) +
    Math.trunc(bahan.pph21Amount);

  const vars: Record<string, string> = {
    nama: bahan.namaKaryawan,
    id_karyawan: bahan.idKaryawan,
    divisi: bahan.divisi,
    periode,
    instansi,
    gaji_bersih: gajiBersih,
  };

  const subjekTpl = pilihTemplateSlip(
    bahan.subjekTemplate,
    SLIP_EMAIL_SUBJEK_BAWAAN,
    SLIP_EMAIL_MAKS_SUBJEK,
    false,
  );
  const pembukaTpl = pilihTemplateSlip(
    bahan.pesanPembuka,
    SLIP_EMAIL_PEMBUKA_BAWAAN,
    SLIP_EMAIL_MAKS_PESAN,
    true,
  );
  const penutupTpl = pilihTemplateSlip(
    bahan.pesanPenutup,
    SLIP_EMAIL_PENUTUP_BAWAAN,
    SLIP_EMAIL_MAKS_PESAN,
    true,
  );

  const subject = sanitasiBarisTunggal(renderTemplateSlip(subjekTpl, vars));
  const pembuka = renderTemplateSlip(pembukaTpl, vars);
  const penutup = renderTemplateSlip(penutupTpl, vars);

  const snap = parseSnapshot(bahan.breakdownSnapshot);
  const pajakSnap = bacaPajakSnapshot(bahan.breakdownSnapshot);
  const pphLabel = labelPph(pajakSnap, bahan.pph21Amount, bahan.ptkpStatus);

  const barisPenghasilan: Array<{
    label: string;
    nilai: string;
    catatan?: boolean;
  }> = [
    {
      label: `Gaji Pokok (${formatJamSlip(bahan.totalRegularHours)}j)`,
      nilai: formatRupiahSlip(bahan.basicSalary),
    },
  ];
  if (snap.cutiDibayar) {
    barisPenghasilan.push({
      label: `Cuti dibayar (${snap.cutiDibayar.hari} hari, ${formatJamSlip(snap.cutiDibayar.menit / 60)}j)`,
      nilai: "termasuk gaji pokok",
      catatan: true,
    });
  }
  if (bahan.overtimeSalary > 0) {
    barisPenghasilan.push({
      label: `Upah Lembur (${formatJamSlip(bahan.totalOvertimeIndex)} idx hari kerja + ${formatJamSlip(bahan.totalHolidayOvertimeIndex)} idx hari libur)`,
      nilai: formatRupiahSlip(bahan.overtimeSalary),
    });
  }
  if (bahan.teachingSalary > 0) {
    barisPenghasilan.push({
      label: `Honor Mengajar (${bahan.totalTeachingJp} JP)`,
      nilai: formatRupiahSlip(bahan.teachingSalary),
    });
  }
  for (const a of snap.allowances) {
    barisPenghasilan.push({
      label: a.name,
      nilai: formatRupiahSlip(a.nominal),
    });
  }

  const barisPotongan: Array<{ label: string; nilai: string }> = [];
  for (const b of snap.bpjsKaryawan) {
    barisPotongan.push({ label: b.name, nilai: formatRupiahSlip(b.nominal) });
  }
  if (bahan.pph21Amount !== 0) {
    barisPotongan.push({
      label: pphLabel,
      nilai: formatRupiahSlip(bahan.pph21Amount),
    });
  }
  for (const d of snap.deductions) {
    barisPotongan.push({ label: d.name, nilai: formatRupiahSlip(d.nominal) });
  }

  const jamRingkas = `${formatJamSlip(bahan.totalRegularHours)} Jam (Lembur: ${formatJamSlip(bahan.totalOvertimeHours)} Jam, Hari Libur: ${formatJamSlip(bahan.totalHolidayHours)} Jam)`;
  const kontakBaris = [alamat, telp ? `Telp: ${telp}` : ""]
    .filter(Boolean)
    .join(" | ");

  const textLines: string[] = [
    instansi.toUpperCase(),
    ...(cabang ? [cabang] : []),
    ...(kontakBaris ? [kontakBaris] : []),
    `SLIP GAJI (${bahan.runId})`,
    "",
    pembuka,
    "",
    `Nama: ${bahan.namaKaryawan}`,
    `ID / NIP: ${bahan.idKaryawan}`,
    `Divisi / Unit: ${bahan.divisi}`,
    `Periode: ${periode}`,
    `Status PTKP: ${bahan.ptkpStatus}`,
    `Jam Kerja: ${jamRingkas}`,
    "",
    "A. PENGHASILAN",
    ...barisPenghasilan.map((b) => `- ${b.label}: ${b.nilai}`),
    `Total Penghasilan Kotor: ${formatRupiahSlip(bahan.grossSalary)}`,
    "",
    "B. POTONGAN",
    ...(barisPotongan.length > 0
      ? barisPotongan.map((b) => `- ${b.label}: ${b.nilai}`)
      : ["- Tidak ada potongan."]),
    `Total Potongan: ${formatRupiahSlip(totalPotongan)}`,
    "",
    `GAJI BERSIH DITERIMA (TAKE HOME PAY): ${gajiBersih}`,
    "",
    penutup,
  ];

  const htmlBarisPenghasilan = barisPenghasilan
    .map((b) =>
      b.catatan
        ? `<tr><td style="padding:6px 0 6px 12px;color:#64748b;font-size:12px;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.label)}</td><td style="padding:6px 0;text-align:right;color:#64748b;font-size:12px;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.nilai)}</td></tr>`
        : `<tr><td style="padding:6px 0;color:#334155;font-size:13px;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.label)}</td><td style="padding:6px 0;text-align:right;font-family:Consolas,Menlo,monospace;color:#0f172a;font-size:13px;font-weight:600;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.nilai)}</td></tr>`,
    )
    .join("");

  const htmlBarisPotongan =
    barisPotongan.length > 0
      ? barisPotongan
          .map(
            (b) =>
              `<tr><td style="padding:6px 0;color:#334155;font-size:13px;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.label)}</td><td style="padding:6px 0;text-align:right;font-family:Consolas,Menlo,monospace;color:#be123c;font-size:13px;font-weight:600;border-bottom:1px solid #f1f5f9">${escapeHtmlSlip(b.nilai)}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="2" style="padding:6px 0;color:#94a3b8;font-size:12px;font-style:italic">Tidak ada potongan.</td></tr>';

  const html = [
    '<div style="background:#f1f5f9;padding:24px 12px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden">',
    '<tr><td style="background:#10308a;padding:20px 24px;border-bottom:3px solid #d97706;color:#ffffff">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>',
    `<td style="vertical-align:top"><div style="font-size:18px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase">${escapeHtmlSlip(instansi)}</div>`,
    cabang
      ? `<div style="font-size:12px;color:#dbeafe;margin-top:2px">${escapeHtmlSlip(cabang)}</div>`
      : "",
    kontakBaris
      ? `<div style="font-size:11px;color:#bfdbfe;margin-top:2px">${escapeHtmlSlip(kontakBaris)}</div>`
      : "",
    "</td>",
    `<td style="text-align:right;vertical-align:top"><span style="display:inline-block;padding:4px 10px;background:#fef3c7;color:#92400e;border-radius:6px;font-size:11px;font-weight:800;letter-spacing:0.6px">SLIP GAJI</span><div style="font-size:11px;color:#dbeafe;margin-top:4px;font-family:Consolas,Menlo,monospace">${escapeHtmlSlip(bahan.runId)}</div></td>`,
    "</tr></table></td></tr>",
    '<tr><td style="padding:20px 24px">',
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#334155">${teksKeHtml(pembuka)}</p>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:20px"><tr><td style="padding:12px 16px;font-size:12px;line-height:1.7;color:#334155">',
    `<div><span style="color:#64748b">Nama:</span> <strong style="color:#0f172a">${escapeHtmlSlip(bahan.namaKaryawan)}</strong></div>`,
    `<div><span style="color:#64748b">ID / NIP:</span> <span style="font-family:Consolas,Menlo,monospace">${escapeHtmlSlip(bahan.idKaryawan)}</span></div>`,
    `<div><span style="color:#64748b">Divisi / Unit:</span> ${escapeHtmlSlip(bahan.divisi)}</div>`,
    `<div><span style="color:#64748b">Periode:</span> <strong>${escapeHtmlSlip(periode)}</strong></div>`,
    `<div><span style="color:#64748b">Status PTKP:</span> <strong>${escapeHtmlSlip(bahan.ptkpStatus)}</strong></div>`,
    `<div><span style="color:#64748b">Jam Kerja:</span> <span style="font-family:Consolas,Menlo,monospace">${escapeHtmlSlip(jamRingkas)}</span></div>`,
    "</td></tr></table>",
    '<div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#065f46;border-bottom:2px solid #d1fae5;padding-bottom:4px;margin-bottom:6px">A. Penghasilan</div>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px">',
    htmlBarisPenghasilan,
    `<tr><td style="padding:10px 0 4px;font-size:13px;font-weight:800;color:#0f172a">Total Penghasilan Kotor</td><td style="padding:10px 0 4px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:13px;font-weight:800;color:#047857">${escapeHtmlSlip(formatRupiahSlip(bahan.grossSalary))}</td></tr>`,
    "</table>",
    '<div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#9f1239;border-bottom:2px solid #ffe4e6;padding-bottom:4px;margin-bottom:6px">B. Potongan</div>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px">',
    htmlBarisPotongan,
    `<tr><td style="padding:10px 0 4px;font-size:13px;font-weight:800;color:#0f172a">Total Potongan</td><td style="padding:10px 0 4px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:13px;font-weight:800;color:#be123c">${escapeHtmlSlip(formatRupiahSlip(totalPotongan))}</td></tr>`,
    "</table>",
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:10px;margin-bottom:18px"><tr>',
    '<td style="padding:16px 18px"><div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#94a3b8;letter-spacing:0.4px">Gaji Bersih Diterima (Take Home Pay)</div><div style="font-size:11px;color:#cbd5e1;margin-top:2px">Ditransfer ke rekening terdaftar</div></td>',
    `<td style="padding:16px 18px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:20px;font-weight:800;color:#34d399;white-space:nowrap">${escapeHtmlSlip(gajiBersih)}</td>`,
    "</tr></table>",
    `<p style="margin:0;font-size:12px;line-height:1.6;color:#475569;border-top:1px solid #e2e8f0;padding-top:14px">${teksKeHtml(penutup)}</p>`,
    "</td></tr></table></div>",
  ].join("");

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}

/** Bahan contoh untuk pratinjau langsung penyuntingan teks email di Pengaturan. */
export function bahanContohSlipEmail(
  kop: {
    companyName?: string;
    branchName?: string;
    address?: string;
    phone?: string;
  },
  template: {
    subjekTemplate: string;
    pesanPembuka: string;
    pesanPenutup: string;
  },
): BahanSlipEmail {
  return {
    runId: "PR-CONTOH-202611",
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    createdBy: "bendahara",
    companyName: kop.companyName || SLIP_EMAIL_INSTANSI_BAWAAN,
    branchName: kop.branchName || "Unit Utama",
    address: kop.address || "Jl. Pendidikan No. 1",
    phone: kop.phone || "(021) 555-0100",
    idKaryawan: "PTK-001",
    namaKaryawan: "Siti Aminah, S.Pd.",
    divisi: "Tenaga Pengajar",
    ptkpStatus: "TK/0",
    totalRegularHours: 160,
    totalOvertimeHours: 4,
    totalOvertimeIndex: 6.5,
    totalHolidayHours: 0,
    totalHolidayOvertimeIndex: 0,
    totalTeachingJp: 24,
    teachingSalary: 600_000,
    basicSalary: 3_200_000,
    overtimeSalary: 130_000,
    grossSalary: 4_430_000,
    totalDeductions: 250_000,
    bpjsEmployeeTotal: 120_000,
    pph21Amount: 45_000,
    netSalary: 4_015_000,
    breakdownSnapshot: JSON.stringify({
      components: [
        {
          id: "tunj-1",
          name: "Tunjangan Wali Kelas",
          category: "ALLOWANCE",
          calc_type: "FIXED",
          rate: 500_000,
          nominal: 500_000,
        },
        {
          id: "pot-1",
          name: "Cicilan Kasbon",
          category: "DEDUCTION",
          calc_type: "FIXED",
          rate: 250_000,
          nominal: 250_000,
        },
      ],
      bpjs: [
        {
          code: "JHT_EMP",
          name: "BPJS JHT (Karyawan)",
          rate: 2,
          wage_cap: null,
          nominal: 80_000,
          is_employee: true,
        },
        {
          code: "KES_EMP",
          name: "BPJS Kesehatan (Karyawan)",
          rate: 1,
          wage_cap: null,
          nominal: 40_000,
          is_employee: true,
        },
      ],
      pajak: {
        masa: "2026-11",
        status: "tetap",
        metode: "TER_BULANAN",
        kategori: "TER_A",
        tarif: 100,
        bruto_pajak: 4_430_000,
        bruto_tahun: 48_000_000,
        biaya_jabatan: 0,
        iuran_pensiun: 0,
        ptkp: 54_000_000,
        pkp: 0,
        pph_setahun: 0,
        pph: 45_000,
        tanda: [],
      },
    }),
    subjekTemplate: template.subjekTemplate,
    pesanPembuka: template.pesanPembuka,
    pesanPenutup: template.pesanPenutup,
  };
}
