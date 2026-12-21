// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/payroll_slip_email.rs`.

//! Kirim slip gaji karyawan ke email masing-masing (schema v80, khusus cloud).
//!
//! Seluruh data pengaturan (`app_payroll_slip_setting`) dan antrean/riwayat
//! (`payroll_slip_email`) hidup KHUSUS DI CLOUD agar rincian gaji pribadi tidak
//! pernah mendarat di SQLite terminal scanner offline.
//!
//! Kembaran TS: `src/lib/validations/payroll-slip-email.ts` (aturan + SQL) dan
//! `src/lib/services/payroll-slip-email.ts` (I/O cloud). Vektor bersama:
//! `src/lib/validations/slip-email.vektor.json`.

use std::collections::HashMap;
use std::time::Duration;

use rand_core::{OsRng, RngCore};
use serde_json::{json, Value};

use super::models::CommandError;
use super::turso::{is_valid_operator_email, normalize_operator_email, Statement, TursoClient};

pub const IZIN_SLIP_EMAIL_KIRIM: &str = "payroll.slip.send";
pub const IZIN_SLIP_EMAIL_PENGATURAN: &str = "payroll.config.manage";
pub const IZIN_SLIP_EMAIL_LIHAT: &str = "payroll.view";
pub const STATUS_RUN_SLIP_EMAIL: &str = "PAID";

#[allow(dead_code)] // Konstanta paritas TS (diperiksa payroll-slip-email.test.ts)
pub const SLIP_EMAIL_STATUSES: [&str; 5] =
    ["Menunggu", "Terkirim", "Gagal", "Tanpa Email", "Dibatalkan"];
#[allow(dead_code)]
pub const SLIP_EMAIL_JENIS: [&str; 2] = ["Otomatis", "Manual"];
pub const SLIP_EMAIL_PLACEHOLDERS: [&str; 6] = [
    "nama",
    "id_karyawan",
    "divisi",
    "periode",
    "instansi",
    "gaji_bersih",
];

pub const SLIP_EMAIL_KUNCI_AKTIF: &str = "aktif";
pub const SLIP_EMAIL_KUNCI_AKTIF_SEJAK: &str = "aktif_sejak";
pub const SLIP_EMAIL_KUNCI_REPLY_TO: &str = "reply_to";
pub const SLIP_EMAIL_KUNCI_SUBJEK: &str = "subjek_template";
pub const SLIP_EMAIL_KUNCI_PEMBUKA: &str = "pesan_pembuka";
pub const SLIP_EMAIL_KUNCI_PENUTUP: &str = "pesan_penutup";

pub const SLIP_EMAIL_BATCH: usize = 20;
pub const SLIP_EMAIL_BATAS_PERCOBAAN: i64 = 3;
pub const SLIP_EMAIL_JEDA_MS: u64 = 700;
#[allow(dead_code)]
pub const SLIP_EMAIL_KLAIM_MENIT: i64 = 5;
#[allow(dead_code)]
pub const SLIP_EMAIL_JENDELA_HARI: i64 = 7;
#[allow(dead_code)]
pub const SLIP_EMAIL_RIWAYAT_LIMIT: i64 = 500;
pub const SLIP_EMAIL_MAKS_SUBJEK: usize = 150;
pub const SLIP_EMAIL_MAKS_PESAN: usize = 600;

pub const SLIP_EMAIL_SUBJEK_BAWAAN: &str = "Slip Gaji {periode} - {instansi}";
pub const SLIP_EMAIL_PEMBUKA_BAWAAN: &str =
    "Halo {nama},\n\nBerikut rincian slip gaji Anda untuk periode {periode}.";
pub const SLIP_EMAIL_PENUTUP_BAWAAN: &str = "Apabila terdapat pertanyaan terkait rincian slip gaji ini, silakan hubungi Bagian Keuangan / Tata Usaha.\n\nEmail ini bersifat rahasia dan dikirim otomatis untuk penerima yang bersangkutan.";
pub const SLIP_EMAIL_INSTANSI_BAWAAN: &str = "Manajemen Sekolah";

pub const PESAN_RUN_BELUM_PAID: &str =
    "Slip gaji hanya boleh dikirim untuk batch yang sudah berstatus PAID.";
pub const PESAN_RUN_TIDAK_DITEMUKAN: &str = "Batch payroll tidak ditemukan.";
pub const PESAN_ITEM_TIDAK_DITEMUKAN: &str =
    "Rincian slip karyawan tidak ditemukan pada batch ini.";
pub const PESAN_MASIH_MENUNGGU: &str =
    "Slip untuk karyawan ini masih dalam antrean menunggu dikirim.";
pub const PESAN_TANPA_EMAIL: &str =
    "Email karyawan belum diisi atau formatnya tidak valid di data Guru/Karyawan.";
pub const PESAN_REPLY_TO_TIDAK_VALID: &str = "Format alamat email Reply-To tidak valid.";
pub const PESAN_SUBJEK_BARIS_BARU: &str = "Subjek email tidak boleh memuat baris baru.";
pub const PESAN_KURUNG_TIDAK_TUTUP: &str = "Ada tanda { yang tidak ditutup dengan }.";

// SQL kembar (dibandingkan harfiah oleh `validations/payroll-slip-email.test.ts`).
pub const SLIP_EMAIL_BACA_SETTING_SQL: &str = "SELECT kunci, nilai, COALESCE(diubah_oleh, '') AS diubah_oleh, datetime(updated_at, '+7 hours') AS updated_at FROM app_payroll_slip_setting ORDER BY kunci LIMIT 20;";

pub const SLIP_EMAIL_UPSERT_SETTING_SQL: &str = "INSERT INTO app_payroll_slip_setting (kunci, nilai, diubah_oleh, updated_at) VALUES (?1, ?2, ?3, datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai, diubah_oleh = excluded.diubah_oleh, updated_at = datetime('now');";

pub const SLIP_EMAIL_SET_AKTIF_SEJAK_SQL: &str = "INSERT INTO app_payroll_slip_setting (kunci, nilai, diubah_oleh, updated_at) VALUES ('aktif_sejak', datetime('now'), ?1, datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = datetime('now'), diubah_oleh = excluded.diubah_oleh, updated_at = datetime('now');";

pub const SLIP_EMAIL_DETEKSI_PAID_SQL: &str = "SELECT i.id AS payroll_item_id, i.payroll_run_id, i.id_karyawan, i.nama_karyawan, COALESCE(m.email, '') AS email FROM payroll_runs r JOIN payroll_items i ON i.payroll_run_id = r.id LEFT JOIN master_data m ON m.id_unik = i.id_karyawan WHERE r.status = 'PAID' AND EXISTS (SELECT 1 FROM payroll_audit_logs a WHERE a.payroll_run_id = r.id AND a.action = 'TRANSITION_STATUS' AND a.new_status = 'PAID' AND datetime(a.created_at) >= datetime(?1, '-5 minutes') AND datetime(a.created_at) >= datetime('now', '-7 days')) AND NOT EXISTS (SELECT 1 FROM payroll_slip_email s WHERE s.id_kirim = 'auto:' || i.id) ORDER BY r.period_start ASC, i.nama_karyawan ASC, i.id ASC LIMIT 200;";

pub const SLIP_EMAIL_INSERT_ANTREAN_SQL: &str = "INSERT OR IGNORE INTO payroll_slip_email (id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, status, last_error, dipicu_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now'), datetime('now'));";

pub const SLIP_EMAIL_AMBIL_MENUNGGU_SQL: &str = "SELECT id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, attempt_count FROM payroll_slip_email WHERE status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now')) AND NOT EXISTS (SELECT 1 FROM payroll_slip_email g WHERE g.status = 'Menunggu' AND g.klaim_oleh = 'tunda-global' AND g.klaim_sampai >= datetime('now')) ORDER BY created_at ASC, id_kirim ASC LIMIT ?1;";

pub const SLIP_EMAIL_KLAIM_SQL: &str = "UPDATE payroll_slip_email SET klaim_oleh = ?1, klaim_sampai = datetime('now', '+5 minutes'), updated_at = datetime('now') WHERE id_kirim = ?2 AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));";

pub const SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL: &str = "UPDATE payroll_slip_email SET klaim_oleh = NULL, klaim_sampai = NULL, updated_at = datetime('now') WHERE status = 'Menunggu' AND klaim_oleh IN ('tunda-global', 'tunda-coba-lagi');";

pub const SLIP_EMAIL_TANDAI_TERKIRIM_SQL: &str = "UPDATE payroll_slip_email SET status = 'Terkirim', last_error = NULL, sent_at = datetime('now', '+7 hours'), updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_kirim = ?1 AND klaim_oleh = ?2;";

pub const SLIP_EMAIL_TANDAI_GAGAL_SQL: &str = "UPDATE payroll_slip_email SET status = ?1, attempt_count = attempt_count + 1, last_error = ?2, updated_at = datetime('now'), klaim_oleh = CASE WHEN ?1 = 'Menunggu' THEN 'tunda-coba-lagi' ELSE NULL END, klaim_sampai = CASE WHEN ?1 = 'Menunggu' THEN datetime('now', '+2 minutes') ELSE NULL END WHERE id_kirim = ?3 AND klaim_oleh = ?4;";

pub const SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL: &str = "UPDATE payroll_slip_email SET last_error = ?1, updated_at = datetime('now'), klaim_oleh = 'tunda-global', klaim_sampai = datetime('now', '+15 minutes') WHERE id_kirim = ?2 AND klaim_oleh = ?3;";

pub const SLIP_EMAIL_BATAL_SQL: &str = "UPDATE payroll_slip_email SET status = 'Dibatalkan', last_error = ?1, updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_kirim = ?2 AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now') OR klaim_oleh IN ('tunda-global', 'tunda-coba-lagi'));";

pub const SLIP_EMAIL_BAHAN_SLIP_SQL: &str = "SELECT i.id, i.payroll_run_id, i.id_karyawan, i.nama_karyawan, i.divisi, i.ptkp_status, i.total_regular_hours, i.total_overtime_hours, i.total_overtime_index, i.total_holiday_hours, i.total_holiday_overtime_index, i.total_teaching_jp, i.teaching_salary, i.rate_per_hour, i.basic_salary, i.overtime_salary, i.gross_salary, i.total_allowances, i.total_deductions, i.bpjs_employee_total, i.bpjs_company_total, i.pph21_amount, i.net_salary, i.breakdown_snapshot, r.period_start, r.period_end, r.status AS run_status, r.created_by FROM payroll_items i JOIN payroll_runs r ON r.id = i.payroll_run_id WHERE i.id = ?1 LIMIT 1;";

pub const SLIP_EMAIL_KOP_SQL: &str = "SELECT company_name, COALESCE(branch_name, '') AS branch_name, COALESCE(address, '') AS address, COALESCE(phone, '') AS phone FROM company_profile WHERE id = 'default_company' LIMIT 1;";

pub const SLIP_EMAIL_RIWAYAT_RUN_SQL: &str = "SELECT id_kirim, payroll_run_id, payroll_item_id, id_karyawan, nama_karyawan, email_tujuan, jenis, status, attempt_count, COALESCE(last_error, '') AS last_error, COALESCE(dipicu_oleh, '') AS dipicu_oleh, datetime(created_at, '+7 hours') AS dibuat, COALESCE(sent_at, '') AS terkirim FROM payroll_slip_email WHERE payroll_run_id = ?1 ORDER BY datetime(created_at) DESC, id_kirim DESC LIMIT 5000;";

pub const SLIP_EMAIL_ITEM_RUN_SQL: &str = "SELECT i.id AS payroll_item_id, i.id_karyawan, i.nama_karyawan, COALESCE(m.email, '') AS email FROM payroll_items i LEFT JOIN master_data m ON m.id_unik = i.id_karyawan WHERE i.payroll_run_id = ?1 ORDER BY i.nama_karyawan ASC, i.id ASC LIMIT 1000;";

pub const SLIP_EMAIL_RUN_STATUS_SQL: &str =
    "SELECT id, status, period_start, period_end FROM payroll_runs WHERE id = ?1 LIMIT 1;";

pub const SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL: &str = "SELECT is_active, COALESCE(provider, 'resend') AS provider, COALESCE(sender_email, '') AS sender_email, CASE WHEN TRIM(COALESCE(api_key, '')) <> '' THEN 1 ELSE 0 END AS has_api_key FROM app_mail_config WHERE id = 'default' LIMIT 1;";

#[allow(dead_code)]
pub const SLIP_EMAIL_CEK_MENUNGGU_ITEM_SQL: &str =
    "SELECT COUNT(*) AS total FROM payroll_slip_email WHERE payroll_item_id = ?1 AND status = 'Menunggu';";

pub const SLIP_EMAIL_AUDIT_MANUAL_SQL: &str = "INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at) VALUES (?1, ?2, 'SLIP_EMAIL_ENQUEUE', 'PAID', 'PAID', ?3, ?4, datetime('now'));";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlipEmailSettingsDraft {
    pub aktif: bool,
    pub reply_to: String,
    pub subjek_template: String,
    pub pesan_pembuka: String,
    pub pesan_penutup: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JenisGalatEmail {
    HentikanBatch,
    GagalPermanen,
    CobaLagi,
}

impl JenisGalatEmail {
    #[cfg(test)]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::HentikanBatch => "hentikan_batch",
            Self::GagalPermanen => "gagal_permanen",
            Self::CobaLagi => "coba_lagi",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatusGagalSlip {
    pub status: &'static str,
    pub percobaan: i64,
    pub hentikan_batch: bool,
}

#[derive(Debug, Clone)]
pub struct BahanSlipEmail {
    pub run_id: String,
    pub period_start: String,
    pub period_end: String,
    #[allow(dead_code)]
    pub created_by: String,
    pub company_name: String,
    pub branch_name: String,
    pub address: String,
    pub phone: String,
    pub id_karyawan: String,
    pub nama_karyawan: String,
    pub divisi: String,
    pub ptkp_status: String,
    pub total_regular_hours: f64,
    pub total_overtime_hours: f64,
    pub total_overtime_index: f64,
    pub total_holiday_hours: f64,
    pub total_holiday_overtime_index: f64,
    pub total_teaching_jp: i64,
    pub teaching_salary: i64,
    pub basic_salary: i64,
    pub overtime_salary: i64,
    pub gross_salary: i64,
    pub total_deductions: i64,
    pub bpjs_employee_total: i64,
    pub pph21_amount: i64,
    pub net_salary: i64,
    pub breakdown_snapshot: String,
    pub subjek_template: String,
    pub pesan_pembuka: String,
    pub pesan_penutup: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HasilRenderSlipEmail {
    pub subject: String,
    pub text: String,
    pub html: String,
}

pub fn id_antrean_otomatis(payroll_item_id: &str) -> String {
    format!("auto:{}", payroll_item_id.trim())
}

pub fn email_penerima_valid(raw: &str) -> Option<String> {
    let clean = normalize_operator_email(raw);
    if clean.is_empty() || !is_valid_operator_email(&clean) {
        None
    } else {
        Some(clean)
    }
}

pub fn validasi_template_slip_email(
    raw: &str,
    maks_karakter: usize,
    boleh_baris_baru: bool,
    label: &str,
) -> Result<String, String> {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let text = normalized.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    if !boleh_baris_baru && text.contains('\n') {
        return Err(PESAN_SUBJEK_BARIS_BARU.to_string());
    }
    if text.chars().count() > maks_karakter {
        return Err(format!("{label} maksimal {maks_karakter} karakter."));
    }
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else {
            return Err(PESAN_KURUNG_TIDAK_TUTUP.to_string());
        };
        let name = &after[..end];
        if !SLIP_EMAIL_PLACEHOLDERS.contains(&name) {
            return Err(format!(
                "Isian {{{name}}} tidak dikenal untuk email slip gaji."
            ));
        }
        rest = &after[end + 1..];
    }
    Ok(text.to_string())
}

pub fn validasi_pengaturan_slip_email(
    draft: &SlipEmailSettingsDraft,
) -> Result<SlipEmailSettingsDraft, String> {
    let reply_raw = draft.reply_to.trim();
    let reply_to = if reply_raw.is_empty() {
        String::new()
    } else {
        email_penerima_valid(reply_raw).ok_or_else(|| PESAN_REPLY_TO_TIDAK_VALID.to_string())?
    };
    let subjek_template = validasi_template_slip_email(
        &draft.subjek_template,
        SLIP_EMAIL_MAKS_SUBJEK,
        false,
        "Subjek email",
    )?;
    let pesan_pembuka = validasi_template_slip_email(
        &draft.pesan_pembuka,
        SLIP_EMAIL_MAKS_PESAN,
        true,
        "Teks pembuka",
    )?;
    let pesan_penutup = validasi_template_slip_email(
        &draft.pesan_penutup,
        SLIP_EMAIL_MAKS_PESAN,
        true,
        "Teks penutup",
    )?;
    Ok(SlipEmailSettingsDraft {
        aktif: draft.aktif,
        reply_to,
        subjek_template,
        pesan_pembuka,
        pesan_penutup,
    })
}

pub fn render_template_slip(template: &str, vars: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else {
            out.push_str(&rest[start..]);
            return out;
        };
        let name = &after[..end];
        if let Some((_, val)) = vars.iter().find(|(k, _)| *k == name) {
            out.push_str(val);
        } else {
            out.push('{');
            out.push_str(name);
            out.push('}');
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

pub fn pilih_template_slip(
    tersimpan: &str,
    bawaan: &str,
    maks_karakter: usize,
    boleh_baris_baru: bool,
) -> String {
    match validasi_template_slip_email(tersimpan, maks_karakter, boleh_baris_baru, "Template") {
        Ok(val) if !val.is_empty() => val,
        _ => bawaan.to_string(),
    }
}

/// Menghapus karakter kontrol (\r, \n, dsb.) agar header/subjek email satu baris (A2-57).
pub fn sanitasi_baris_tunggal(value: &str) -> String {
    value
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Menyensor pola kredensial API key, Bearer token, dan alamat IP dari detail galat (A2-64).
pub fn bersihkan_detail_galat_email(detail: &str) -> String {
    let mut out = String::with_capacity(detail.len());
    let mut tokens = detail.split_whitespace().peekable();
    let mut first = true;
    while let Some(tok) = tokens.next() {
        if !first {
            out.push(' ');
        }
        first = false;
        let lower = tok.to_ascii_lowercase();
        if lower == "bearer" && tokens.peek().is_some() {
            let _ = tokens.next();
            out.push_str("Bearer [disensor]");
            continue;
        }
        let bersih_tepi = tok.trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | ';' | ')' | '(' | '}'));
        let lower_tepi = bersih_tepi.to_ascii_lowercase();
        if (bersih_tepi.starts_with("re_") && bersih_tepi.len() >= 9)
            || (lower_tepi.starts_with("xkeysib-") && bersih_tepi.len() >= 14)
        {
            out.push_str("[api-key-disensor]");
            continue;
        }
        if lower_tepi.starts_with("api_key=")
            || lower_tepi.starts_with("api-key=")
            || lower_tepi.starts_with("apikey=")
            || lower_tepi.starts_with("token=")
            || lower_tepi.starts_with("api_key:")
            || lower_tepi.starts_with("api-key:")
        {
            out.push_str("[disensor]");
            continue;
        }
        let host = bersih_tepi.split(':').next().unwrap_or("");
        let octets: Vec<&str> = host.split('.').collect();
        if octets.len() == 4 && octets.iter().all(|o| !o.is_empty() && o.parse::<u8>().is_ok()) {
            out.push_str("[ip-disensor]");
            continue;
        }
        out.push_str(tok);
    }
    out
}

pub fn klasifikasi_galat_email(status_code: Option<u16>, detail: &str) -> JenisGalatEmail {
    let lower = detail.to_lowercase();
    if matches!(status_code, Some(401 | 403 | 429))
        || lower.contains("nonaktif")
        || lower.contains("kunci api kosong")
        || lower.contains("belum dikonfigurasi")
    {
        return JenisGalatEmail::HentikanBatch;
    }
    if matches!(status_code, Some(400 | 422)) {
        // A2-58: galat konfigurasi pengirim/domain/akun pada HTTP 400/422 hentikan batch.
        if lower.contains("sender")
            || lower.contains("from")
            || lower.contains("domain")
            || lower.contains("not verified")
            || lower.contains("unverified")
            || lower.contains("api key")
            || lower.contains("unauthorized")
        {
            return JenisGalatEmail::HentikanBatch;
        }
        return JenisGalatEmail::GagalPermanen;
    }
    JenisGalatEmail::CobaLagi
}

pub fn status_setelah_gagal_slip(
    percobaan_sebelumnya: i64,
    jenis_galat: JenisGalatEmail,
) -> StatusGagalSlip {
    if jenis_galat == JenisGalatEmail::HentikanBatch {
        return StatusGagalSlip {
            status: "Menunggu",
            percobaan: percobaan_sebelumnya,
            hentikan_batch: true,
        };
    }
    let percobaan = percobaan_sebelumnya + 1;
    if jenis_galat == JenisGalatEmail::GagalPermanen || percobaan >= SLIP_EMAIL_BATAS_PERCOBAAN {
        return StatusGagalSlip {
            status: "Gagal",
            percobaan,
            hentikan_batch: false,
        };
    }
    StatusGagalSlip {
        status: "Menunggu",
        percobaan,
        hentikan_batch: false,
    }
}

pub fn format_rupiah_slip(nominal: i64) -> String {
    let negatif = nominal < 0;
    let abs = nominal.unsigned_abs().to_string();
    let mut hasil = String::with_capacity(abs.len() + abs.len() / 3);
    for (i, ch) in abs.chars().enumerate() {
        let sisa = abs.len() - i;
        if i > 0 && sisa % 3 == 0 {
            hasil.push('.');
        }
        hasil.push(ch);
    }
    if negatif {
        format!("-Rp {hasil}")
    } else {
        format!("Rp {hasil}")
    }
}

pub fn format_jam_slip(nilai: f64) -> String {
    if !nilai.is_finite() {
        return "0".to_string();
    }
    let bulat = (nilai * 100.0).round() as i64;
    if bulat == 0 {
        return "0".to_string();
    }
    let negatif = bulat < 0;
    let abs = bulat.unsigned_abs();
    let utuh = abs / 100;
    let pecah = abs % 100;
    let tanda = if negatif { "-" } else { "" };
    if pecah == 0 {
        format!("{tanda}{utuh}")
    } else if pecah % 10 == 0 {
        format!("{tanda}{utuh}.{}", pecah / 10)
    } else {
        format!("{tanda}{utuh}.{pecah:02}")
    }
}

pub fn escape_html_slip(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn teks_ke_html(value: &str) -> String {
    escape_html_slip(value).replace('\n', "<br />")
}

fn format_tarif_basis(basis: i64) -> String {
    let sen = basis % 100;
    if sen == 0 {
        format!("{}%", basis / 100)
    } else if sen % 10 == 0 {
        format!("{},{}%", basis / 100, sen / 10)
    } else {
        format!("{},{sen:02}%", basis / 100)
    }
}

fn label_pph_slip(snapshot_raw: &str, pph: i64, ptkp_status: &str) -> String {
    if pph < 0 {
        return "Pengembalian PPh 21".to_string();
    }
    let parsed: Option<Value> = serde_json::from_str(snapshot_raw).ok();
    let pajak = parsed
        .as_ref()
        .and_then(|v| v.get("pajak"))
        .and_then(Value::as_object)
        .filter(|obj| {
            obj.get("bruto_pajak")
                .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
                .is_some()
        });
    let Some(pajak) = pajak else {
        return format!("PPh 21 (TER {ptkp_status})");
    };
    let metode = pajak.get("metode").and_then(Value::as_str).unwrap_or("");
    let tarif = pajak
        .get("tarif")
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)));
    match metode {
        "PASAL_17_TERAKHIR" => "PPh 21 masa terakhir (Pasal 17)".to_string(),
        "PASAL_17_HARIAN" => "PPh 21 harian (Pasal 17 atas 50%)".to_string(),
        "TER_HARIAN" => format!(
            "PPh 21 TER harian {}",
            format_tarif_basis(tarif.unwrap_or(0))
        ),
        _ => {
            let kat = match pajak.get("kategori").and_then(Value::as_str) {
                Some("TER_A") => Some("TER A"),
                Some("TER_B") => Some("TER B"),
                Some("TER_C") => Some("TER C"),
                _ => None,
            };
            match (kat, tarif) {
                (Some(k), Some(t)) => format!("PPh 21 {k} {}", format_tarif_basis(t)),
                _ => "PPh 21".to_string(),
            }
        }
    }
}

struct SnapshotKomponen {
    name: String,
    nominal: i64,
}

struct ParsedSnapshot {
    allowances: Vec<SnapshotKomponen>,
    deductions: Vec<SnapshotKomponen>,
    bpjs_karyawan: Vec<SnapshotKomponen>,
    cuti_dibayar: Option<(i64, i64)>,
}

fn parse_snapshot(raw: &str) -> ParsedSnapshot {
    let mut out = ParsedSnapshot {
        allowances: Vec::new(),
        deductions: Vec::new(),
        bpjs_karyawan: Vec::new(),
        cuti_dibayar: None,
    };
    let Ok(Value::Object(root)) =
        serde_json::from_str::<Value>(if raw.is_empty() { "{}" } else { raw })
    else {
        return out;
    };
    if let Some(Value::Array(items)) = root.get("components") {
        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            let name = obj
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let category = obj.get("category").and_then(Value::as_str).unwrap_or("");
            let nominal = obj
                .get("nominal")
                .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.trunc() as i64)))
                .unwrap_or(0);
            match category {
                "ALLOWANCE" => out.allowances.push(SnapshotKomponen { name, nominal }),
                "DEDUCTION" => out.deductions.push(SnapshotKomponen { name, nominal }),
                _ => {}
            }
        }
    }
    if let Some(Value::Array(items)) = root.get("bpjs") {
        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            if obj.get("is_employee").and_then(Value::as_bool) == Some(true) {
                let name = obj
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let nominal = obj
                    .get("nominal")
                    .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.trunc() as i64)))
                    .unwrap_or(0);
                out.bpjs_karyawan.push(SnapshotKomponen { name, nominal });
            }
        }
    }
    if let Some(Value::Object(cuti)) = root.get("cuti_dibayar") {
        let hari = cuti
            .get("hari")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.trunc() as i64)))
            .unwrap_or(0);
        let menit = cuti
            .get("menit")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.trunc() as i64)))
            .unwrap_or(0);
        if hari > 0 || menit > 0 {
            out.cuti_dibayar = Some((hari, menit));
        }
    }
    out
}

pub fn render_slip_email(bahan: &BahanSlipEmail) -> HasilRenderSlipEmail {
    let instansi = if bahan.company_name.trim().is_empty() {
        SLIP_EMAIL_INSTANSI_BAWAAN.to_string()
    } else {
        bahan.company_name.trim().to_string()
    };
    let cabang = bahan.branch_name.trim().to_string();
    let alamat = bahan.address.trim().to_string();
    let telp = bahan.phone.trim().to_string();
    let periode = format!("{} s.d. {}", bahan.period_start, bahan.period_end);
    let gaji_bersih = format_rupiah_slip(bahan.net_salary);
    let total_potongan = bahan.total_deductions + bahan.bpjs_employee_total + bahan.pph21_amount;

    let vars = [
        ("nama", bahan.nama_karyawan.as_str()),
        ("id_karyawan", bahan.id_karyawan.as_str()),
        ("divisi", bahan.divisi.as_str()),
        ("periode", periode.as_str()),
        ("instansi", instansi.as_str()),
        ("gaji_bersih", gaji_bersih.as_str()),
    ];

    let subjek_tpl = pilih_template_slip(
        &bahan.subjek_template,
        SLIP_EMAIL_SUBJEK_BAWAAN,
        SLIP_EMAIL_MAKS_SUBJEK,
        false,
    );
    let pembuka_tpl = pilih_template_slip(
        &bahan.pesan_pembuka,
        SLIP_EMAIL_PEMBUKA_BAWAAN,
        SLIP_EMAIL_MAKS_PESAN,
        true,
    );
    let penutup_tpl = pilih_template_slip(
        &bahan.pesan_penutup,
        SLIP_EMAIL_PENUTUP_BAWAAN,
        SLIP_EMAIL_MAKS_PESAN,
        true,
    );

    let subject = sanitasi_baris_tunggal(&render_template_slip(&subjek_tpl, &vars));
    let pembuka = render_template_slip(&pembuka_tpl, &vars);
    let penutup = render_template_slip(&penutup_tpl, &vars);

    let snap = parse_snapshot(&bahan.breakdown_snapshot);
    let pph_label = label_pph_slip(
        &bahan.breakdown_snapshot,
        bahan.pph21_amount,
        &bahan.ptkp_status,
    );

    let mut baris_penghasilan: Vec<(String, String, bool)> = vec![(
        format!(
            "Gaji Pokok ({}j)",
            format_jam_slip(bahan.total_regular_hours)
        ),
        format_rupiah_slip(bahan.basic_salary),
        false,
    )];
    if let Some((hari, menit)) = snap.cuti_dibayar {
        baris_penghasilan.push((
            format!(
                "Cuti dibayar ({hari} hari, {}j)",
                format_jam_slip(menit as f64 / 60.0)
            ),
            "termasuk gaji pokok".to_string(),
            true,
        ));
    }
    if bahan.overtime_salary > 0 {
        baris_penghasilan.push((
            format!(
                "Upah Lembur ({} idx hari kerja + {} idx hari libur)",
                format_jam_slip(bahan.total_overtime_index),
                format_jam_slip(bahan.total_holiday_overtime_index)
            ),
            format_rupiah_slip(bahan.overtime_salary),
            false,
        ));
    }
    if bahan.teaching_salary > 0 {
        baris_penghasilan.push((
            format!("Honor Mengajar ({} JP)", bahan.total_teaching_jp),
            format_rupiah_slip(bahan.teaching_salary),
            false,
        ));
    }
    for a in &snap.allowances {
        baris_penghasilan.push((a.name.clone(), format_rupiah_slip(a.nominal), false));
    }

    let mut baris_potongan: Vec<(String, String)> = Vec::new();
    for b in &snap.bpjs_karyawan {
        baris_potongan.push((b.name.clone(), format_rupiah_slip(b.nominal)));
    }
    if bahan.pph21_amount != 0 {
        baris_potongan.push((pph_label, format_rupiah_slip(bahan.pph21_amount)));
    }
    for d in &snap.deductions {
        baris_potongan.push((d.name.clone(), format_rupiah_slip(d.nominal)));
    }

    let jam_ringkas = format!(
        "{} Jam (Lembur: {} Jam, Hari Libur: {} Jam)",
        format_jam_slip(bahan.total_regular_hours),
        format_jam_slip(bahan.total_overtime_hours),
        format_jam_slip(bahan.total_holiday_hours)
    );
    let mut kontak_parts: Vec<String> = Vec::new();
    if !alamat.is_empty() {
        kontak_parts.push(alamat);
    }
    if !telp.is_empty() {
        kontak_parts.push(format!("Telp: {telp}"));
    }
    let kontak_baris = kontak_parts.join(" | ");

    let mut text_lines: Vec<String> = vec![instansi.to_uppercase()];
    if !cabang.is_empty() {
        text_lines.push(cabang.clone());
    }
    if !kontak_baris.is_empty() {
        text_lines.push(kontak_baris.clone());
    }
    text_lines.push(format!("SLIP GAJI ({})", bahan.run_id));
    text_lines.push(String::new());
    text_lines.push(pembuka.clone());
    text_lines.push(String::new());
    text_lines.push(format!("Nama: {}", bahan.nama_karyawan));
    text_lines.push(format!("ID / NIP: {}", bahan.id_karyawan));
    text_lines.push(format!("Divisi / Unit: {}", bahan.divisi));
    text_lines.push(format!("Periode: {periode}"));
    text_lines.push(format!("Status PTKP: {}", bahan.ptkp_status));
    text_lines.push(format!("Jam Kerja: {jam_ringkas}"));
    text_lines.push(String::new());
    text_lines.push("A. PENGHASILAN".to_string());
    for (label, nilai, _) in &baris_penghasilan {
        text_lines.push(format!("- {label}: {nilai}"));
    }
    text_lines.push(format!(
        "Total Penghasilan Kotor: {}",
        format_rupiah_slip(bahan.gross_salary)
    ));
    text_lines.push(String::new());
    text_lines.push("B. POTONGAN".to_string());
    if baris_potongan.is_empty() {
        text_lines.push("- Tidak ada potongan.".to_string());
    } else {
        for (label, nilai) in &baris_potongan {
            text_lines.push(format!("- {label}: {nilai}"));
        }
    }
    text_lines.push(format!(
        "Total Potongan: {}",
        format_rupiah_slip(total_potongan)
    ));
    text_lines.push(String::new());
    text_lines.push(format!(
        "GAJI BERSIH DITERIMA (TAKE HOME PAY): {gaji_bersih}"
    ));
    text_lines.push(String::new());
    text_lines.push(penutup.clone());

    let mut html_baris_penghasilan = String::new();
    for (label, nilai, catatan) in &baris_penghasilan {
        if *catatan {
            html_baris_penghasilan.push_str(&format!(
                "<tr><td style=\"padding:6px 0 6px 12px;color:#64748b;font-size:12px;border-bottom:1px solid #f1f5f9\">{}</td><td style=\"padding:6px 0;text-align:right;color:#64748b;font-size:12px;border-bottom:1px solid #f1f5f9\">{}</td></tr>",
                escape_html_slip(label),
                escape_html_slip(nilai)
            ));
        } else {
            html_baris_penghasilan.push_str(&format!(
                "<tr><td style=\"padding:6px 0;color:#334155;font-size:13px;border-bottom:1px solid #f1f5f9\">{}</td><td style=\"padding:6px 0;text-align:right;font-family:Consolas,Menlo,monospace;color:#0f172a;font-size:13px;font-weight:600;border-bottom:1px solid #f1f5f9\">{}</td></tr>",
                escape_html_slip(label),
                escape_html_slip(nilai)
            ));
        }
    }

    let html_baris_potongan = if baris_potongan.is_empty() {
        "<tr><td colspan=\"2\" style=\"padding:6px 0;color:#94a3b8;font-size:12px;font-style:italic\">Tidak ada potongan.</td></tr>".to_string()
    } else {
        let mut s = String::new();
        for (label, nilai) in &baris_potongan {
            s.push_str(&format!(
                "<tr><td style=\"padding:6px 0;color:#334155;font-size:13px;border-bottom:1px solid #f1f5f9\">{}</td><td style=\"padding:6px 0;text-align:right;font-family:Consolas,Menlo,monospace;color:#be123c;font-size:13px;font-weight:600;border-bottom:1px solid #f1f5f9\">{}</td></tr>",
                escape_html_slip(label),
                escape_html_slip(nilai)
            ));
        }
        s
    };

    let cabang_html = if cabang.is_empty() {
        String::new()
    } else {
        format!(
            "<div style=\"font-size:12px;color:#dbeafe;margin-top:2px\">{}</div>",
            escape_html_slip(&cabang)
        )
    };
    let kontak_html = if kontak_baris.is_empty() {
        String::new()
    } else {
        format!(
            "<div style=\"font-size:11px;color:#bfdbfe;margin-top:2px\">{}</div>",
            escape_html_slip(&kontak_baris)
        )
    };

    let html = format!(
        "<div style=\"background:#f1f5f9;padding:24px 12px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a\">\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden\">\
<tr><td style=\"background:#10308a;padding:20px 24px;border-bottom:3px solid #d97706;color:#ffffff\">\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\"><tr>\
<td style=\"vertical-align:top\"><div style=\"font-size:18px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase\">{instansi_h}</div>{cabang_html}{kontak_html}</td>\
<td style=\"text-align:right;vertical-align:top\"><span style=\"display:inline-block;padding:4px 10px;background:#fef3c7;color:#92400e;border-radius:6px;font-size:11px;font-weight:800;letter-spacing:0.6px\">SLIP GAJI</span><div style=\"font-size:11px;color:#dbeafe;margin-top:4px;font-family:Consolas,Menlo,monospace\">{run_h}</div></td>\
</tr></table></td></tr>\
<tr><td style=\"padding:20px 24px\">\
<p style=\"margin:0 0 16px;font-size:13px;line-height:1.6;color:#334155\">{pembuka_h}</p>\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:20px\"><tr><td style=\"padding:12px 16px;font-size:12px;line-height:1.7;color:#334155\">\
<div><span style=\"color:#64748b\">Nama:</span> <strong style=\"color:#0f172a\">{nama_h}</strong></div>\
<div><span style=\"color:#64748b\">ID / NIP:</span> <span style=\"font-family:Consolas,Menlo,monospace\">{id_h}</span></div>\
<div><span style=\"color:#64748b\">Divisi / Unit:</span> {divisi_h}</div>\
<div><span style=\"color:#64748b\">Periode:</span> <strong>{periode_h}</strong></div>\
<div><span style=\"color:#64748b\">Status PTKP:</span> <strong>{ptkp_h}</strong></div>\
<div><span style=\"color:#64748b\">Jam Kerja:</span> <span style=\"font-family:Consolas,Menlo,monospace\">{jam_h}</span></div>\
</td></tr></table>\
<div style=\"font-size:12px;font-weight:800;text-transform:uppercase;color:#065f46;border-bottom:2px solid #d1fae5;padding-bottom:4px;margin-bottom:6px\">A. Penghasilan</div>\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin-bottom:18px\">{html_baris_penghasilan}\
<tr><td style=\"padding:10px 0 4px;font-size:13px;font-weight:800;color:#0f172a\">Total Penghasilan Kotor</td><td style=\"padding:10px 0 4px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:13px;font-weight:800;color:#047857\">{gross_h}</td></tr>\
</table>\
<div style=\"font-size:12px;font-weight:800;text-transform:uppercase;color:#9f1239;border-bottom:2px solid #ffe4e6;padding-bottom:4px;margin-bottom:6px\">B. Potongan</div>\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin-bottom:20px\">{html_baris_potongan}\
<tr><td style=\"padding:10px 0 4px;font-size:13px;font-weight:800;color:#0f172a\">Total Potongan</td><td style=\"padding:10px 0 4px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:13px;font-weight:800;color:#be123c\">{potongan_h}</td></tr>\
</table>\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#0f172a;border-radius:10px;margin-bottom:18px\"><tr>\
<td style=\"padding:16px 18px\"><div style=\"font-size:11px;font-weight:700;text-transform:uppercase;color:#94a3b8;letter-spacing:0.4px\">Gaji Bersih Diterima (Take Home Pay)</div><div style=\"font-size:11px;color:#cbd5e1;margin-top:2px\">Ditransfer ke rekening terdaftar</div></td>\
<td style=\"padding:16px 18px;text-align:right;font-family:Consolas,Menlo,monospace;font-size:20px;font-weight:800;color:#34d399;white-space:nowrap\">{net_h}</td>\
</tr></table>\
<p style=\"margin:0;font-size:12px;line-height:1.6;color:#475569;border-top:1px solid #e2e8f0;padding-top:14px\">{penutup_h}</p>\
</td></tr></table></div>",
        instansi_h = escape_html_slip(&instansi),
        run_h = escape_html_slip(&bahan.run_id),
        pembuka_h = teks_ke_html(&pembuka),
        nama_h = escape_html_slip(&bahan.nama_karyawan),
        id_h = escape_html_slip(&bahan.id_karyawan),
        divisi_h = escape_html_slip(&bahan.divisi),
        periode_h = escape_html_slip(&periode),
        ptkp_h = escape_html_slip(&bahan.ptkp_status),
        jam_h = escape_html_slip(&jam_ringkas),
        gross_h = escape_html_slip(&format_rupiah_slip(bahan.gross_salary)),
        potongan_h = escape_html_slip(&format_rupiah_slip(total_potongan)),
        net_h = escape_html_slip(&gaji_bersih),
        penutup_h = teks_ke_html(&penutup),
    );

    HasilRenderSlipEmail {
        subject,
        text: text_lines.join("\n"),
        html,
    }
}

// Layanan cloud via `TursoClient` (kembaran `services/payroll-slip-email.ts`)

fn teks_val(row: &HashMap<String, Value>, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn i64_val(row: &HashMap<String, Value>, key: &str) -> i64 {
    match row.get(key) {
        Some(Value::Number(n)) => n
            .as_i64()
            .or_else(|| n.as_f64().map(|f| f as i64))
            .unwrap_or(0),
        Some(Value::String(s)) => s.parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

fn f64_val(row: &HashMap<String, Value>, key: &str) -> f64 {
    match row.get(key) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn id_acak(awalan: &str) -> String {
    let mut bytes = [0u8; 10];
    OsRng.fill_bytes(&mut bytes);
    format!("{awalan}-{}", hex::encode(bytes))
}

struct SettingMentah {
    aktif: bool,
    aktif_sejak: String,
    reply_to: String,
    subjek_template: String,
    pesan_pembuka: String,
    pesan_penutup: String,
    diubah_oleh: String,
    diubah_pada: String,
}

async fn baca_setting_mentah(turso: &TursoClient) -> Result<SettingMentah, CommandError> {
    let rows = turso
        .query_one(SLIP_EMAIL_BACA_SETTING_SQL, vec![])
        .await?
        .to_objects();
    let mut map: HashMap<String, String> = HashMap::new();
    let mut diubah_oleh = String::new();
    let mut diubah_pada = String::new();
    for row in rows {
        let kunci = teks_val(&row, "kunci");
        let nilai = teks_val(&row, "nilai");
        let oleh = teks_val(&row, "diubah_oleh");
        let pada = teks_val(&row, "updated_at");
        if pada >= diubah_pada && !pada.is_empty() {
            diubah_pada = pada;
            diubah_oleh = oleh;
        }
        map.insert(kunci, nilai);
    }
    Ok(SettingMentah {
        aktif: map
            .get(SLIP_EMAIL_KUNCI_AKTIF)
            .map(|s| s == "1")
            .unwrap_or(false),
        aktif_sejak: map
            .get(SLIP_EMAIL_KUNCI_AKTIF_SEJAK)
            .cloned()
            .unwrap_or_default(),
        reply_to: map
            .get(SLIP_EMAIL_KUNCI_REPLY_TO)
            .cloned()
            .unwrap_or_default(),
        subjek_template: map
            .get(SLIP_EMAIL_KUNCI_SUBJEK)
            .cloned()
            .unwrap_or_default(),
        pesan_pembuka: map
            .get(SLIP_EMAIL_KUNCI_PEMBUKA)
            .cloned()
            .unwrap_or_default(),
        pesan_penutup: map
            .get(SLIP_EMAIL_KUNCI_PENUTUP)
            .cloned()
            .unwrap_or_default(),
        diubah_oleh,
        diubah_pada,
    })
}

async fn baca_mail_ringkas(turso: &TursoClient) -> Result<(bool, String, String), CommandError> {
    let row = turso
        .query_one(SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL, vec![])
        .await?
        .to_objects()
        .into_iter()
        .next();
    let Some(row) = row else {
        return Ok((false, "resend".to_string(), String::new()));
    };
    let is_active = i64_val(&row, "is_active") == 1;
    let has_api_key = i64_val(&row, "has_api_key") == 1;
    let sender_email = teks_val(&row, "sender_email");
    let provider = teks_val(&row, "provider");
    let mail_siap = is_active && has_api_key && !sender_email.trim().is_empty();
    Ok((
        mail_siap,
        if provider.is_empty() {
            "resend".to_string()
        } else {
            provider
        },
        sender_email,
    ))
}

pub async fn get_settings(turso: &TursoClient) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let s = baca_setting_mentah(turso).await?;
    let (mail_siap, mail_provider, mail_sender_email) = baca_mail_ringkas(turso).await?;
    Ok(json!({
        "aktif": s.aktif,
        "aktifSejak": s.aktif_sejak,
        "replyTo": s.reply_to,
        "subjekTemplate": s.subjek_template,
        "pesanPembuka": s.pesan_pembuka,
        "pesanPenutup": s.pesan_penutup,
        "diubahOleh": s.diubah_oleh,
        "diubahPada": s.diubah_pada,
        "mailSiap": mail_siap,
        "mailProvider": mail_provider,
        "mailSenderEmail": mail_sender_email,
    }))
}

pub async fn save_settings(
    turso: &TursoClient,
    draft_val: &Value,
    actor: &str,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let obj = draft_val
        .as_object()
        .ok_or_else(|| CommandError::new("VALIDATION_ERROR", "Draft pengaturan tidak valid."))?;
    let raw = SlipEmailSettingsDraft {
        aktif: obj.get("aktif").and_then(Value::as_bool).unwrap_or(false),
        reply_to: obj
            .get("replyTo")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        subjek_template: obj
            .get("subjekTemplate")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        pesan_pembuka: obj
            .get("pesanPembuka")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        pesan_penutup: obj
            .get("pesanPenutup")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
    };
    let clean = validasi_pengaturan_slip_email(&raw)
        .map_err(|msg| CommandError::new("VALIDATION_ERROR", msg))?;
    let lama = baca_setting_mentah(turso).await?;
    let mut statements = vec![
        Statement::new(
            SLIP_EMAIL_UPSERT_SETTING_SQL,
            vec![
                json!(SLIP_EMAIL_KUNCI_AKTIF),
                json!(if clean.aktif { "1" } else { "0" }),
                json!(actor),
            ],
        ),
        Statement::new(
            SLIP_EMAIL_UPSERT_SETTING_SQL,
            vec![
                json!(SLIP_EMAIL_KUNCI_REPLY_TO),
                json!(clean.reply_to),
                json!(actor),
            ],
        ),
        Statement::new(
            SLIP_EMAIL_UPSERT_SETTING_SQL,
            vec![
                json!(SLIP_EMAIL_KUNCI_SUBJEK),
                json!(clean.subjek_template),
                json!(actor),
            ],
        ),
        Statement::new(
            SLIP_EMAIL_UPSERT_SETTING_SQL,
            vec![
                json!(SLIP_EMAIL_KUNCI_PEMBUKA),
                json!(clean.pesan_pembuka),
                json!(actor),
            ],
        ),
        Statement::new(
            SLIP_EMAIL_UPSERT_SETTING_SQL,
            vec![
                json!(SLIP_EMAIL_KUNCI_PENUTUP),
                json!(clean.pesan_penutup),
                json!(actor),
            ],
        ),
    ];
    // Catat ulang `aktif_sejak` setiap kali sakelar berpindah dari MATI ke AKTIF
    // (atau belum pernah punya penanda) agar batch PAID historis tidak terkirim otomatis.
    if clean.aktif && (!lama.aktif || lama.aktif_sejak.trim().is_empty()) {
        statements.push(Statement::new(
            SLIP_EMAIL_SET_AKTIF_SEJAK_SQL,
            vec![json!(actor)],
        ));
    }
    turso.execute_atomic(statements).await?;
    get_settings(turso).await
}

fn map_riwayat_row(row: &HashMap<String, Value>) -> Value {
    json!({
        "idKirim": teks_val(row, "id_kirim"),
        "payrollRunId": teks_val(row, "payroll_run_id"),
        "payrollItemId": teks_val(row, "payroll_item_id"),
        "idKaryawan": teks_val(row, "id_karyawan"),
        "namaKaryawan": teks_val(row, "nama_karyawan"),
        "emailTujuan": teks_val(row, "email_tujuan"),
        "jenis": teks_val(row, "jenis"),
        "status": teks_val(row, "status"),
        "attemptCount": i64_val(row, "attempt_count"),
        "lastError": bersihkan_detail_galat_email(&teks_val(row, "last_error")),
        "dipicuOleh": teks_val(row, "dipicu_oleh"),
        "dibuat": teks_val(row, "dibuat"),
        "terkirim": teks_val(row, "terkirim"),
    })
}

pub async fn get_run_status(turso: &TursoClient, run_id: &str) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let clean_run = run_id.trim();
    let run_row = turso
        .query_one(SLIP_EMAIL_RUN_STATUS_SQL, vec![json!(clean_run)])
        .await?
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| CommandError::new("NOT_FOUND", PESAN_RUN_TIDAK_DITEMUKAN))?;
    let run_status = teks_val(&run_row, "status");
    let setting = baca_setting_mentah(turso).await?;
    let (mail_siap, _, _) = baca_mail_ringkas(turso).await?;
    let item_rows = turso
        .query_one(SLIP_EMAIL_ITEM_RUN_SQL, vec![json!(clean_run)])
        .await?
        .to_objects();
    let riwayat_rows = turso
        .query_one(SLIP_EMAIL_RIWAYAT_RUN_SQL, vec![json!(clean_run)])
        .await?
        .to_objects();
    let riwayat_json: Vec<Value> = riwayat_rows.iter().map(map_riwayat_row).collect();
    let mut terakhir_per_item: HashMap<String, Value> = HashMap::new();
    for entry in &riwayat_json {
        let item_id = entry
            .get("payrollItemId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        terakhir_per_item
            .entry(item_id)
            .or_insert_with(|| entry.clone());
    }

    let mut terkirim = 0i64;
    let mut menunggu = 0i64;
    let mut gagal = 0i64;
    let mut tanpa_email = 0i64;
    let mut dibatalkan = 0i64;
    let mut belum_dikirim = 0i64;
    let mut items_out: Vec<Value> = Vec::with_capacity(item_rows.len());

    for row in &item_rows {
        let item_id = teks_val(row, "payroll_item_id");
        let email_raw = teks_val(row, "email");
        let email_valid = email_penerima_valid(&email_raw);
        let terakhir = terakhir_per_item.get(&item_id).cloned();
        match terakhir
            .as_ref()
            .and_then(|v| v.get("status"))
            .and_then(Value::as_str)
        {
            Some("Terkirim") => terkirim += 1,
            Some("Menunggu") => menunggu += 1,
            Some("Gagal") => gagal += 1,
            Some("Tanpa Email") => tanpa_email += 1,
            Some("Dibatalkan") => dibatalkan += 1,
            _ => {
                if email_valid.is_none() {
                    tanpa_email += 1;
                } else {
                    belum_dikirim += 1;
                }
            }
        }
        items_out.push(json!({
            "payrollItemId": item_id,
            "idKaryawan": teks_val(row, "id_karyawan"),
            "namaKaryawan": teks_val(row, "nama_karyawan"),
            "emailSaatIni": email_valid.as_deref().unwrap_or(email_raw.trim()),
            "emailValid": email_valid.is_some(),
            "terakhir": terakhir,
        }));
    }

    Ok(json!({
        "runId": clean_run,
        "runStatus": run_status,
        "mailSiap": mail_siap,
        "otomatisAktif": setting.aktif,
        "ringkasan": {
            "totalKaryawan": item_rows.len(),
            "terkirim": terkirim,
            "menunggu": menunggu,
            "gagal": gagal,
            "tanpaEmail": tanpa_email,
            "dibatalkan": dibatalkan,
            "belumDikirim": belum_dikirim,
        },
        "items": items_out,
        "riwayat": riwayat_json,
    }))
}

pub async fn enqueue_manual(
    turso: &TursoClient,
    run_id: &str,
    payroll_item_id: Option<&str>,
    hanya_belum_terkirim: bool,
    actor: &str,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let clean_run = run_id.trim();
    let run_row = turso
        .query_one(SLIP_EMAIL_RUN_STATUS_SQL, vec![json!(clean_run)])
        .await?
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| CommandError::new("NOT_FOUND", PESAN_RUN_TIDAK_DITEMUKAN))?;
    if teks_val(&run_row, "status") != STATUS_RUN_SLIP_EMAIL {
        return Err(CommandError::new("VALIDATION_ERROR", PESAN_RUN_BELUM_PAID));
    }

    let item_rows = turso
        .query_one(SLIP_EMAIL_ITEM_RUN_SQL, vec![json!(clean_run)])
        .await?
        .to_objects();
    let target_item = payroll_item_id.map(str::trim).filter(|s| !s.is_empty());
    let sasaran: Vec<&HashMap<String, Value>> = if let Some(tid) = target_item {
        let found: Vec<_> = item_rows
            .iter()
            .filter(|r| teks_val(r, "payroll_item_id") == tid)
            .collect();
        if found.is_empty() {
            return Err(CommandError::new("NOT_FOUND", PESAN_ITEM_TIDAK_DITEMUKAN));
        }
        found
    } else {
        item_rows.iter().collect()
    };

    let riwayat_rows = turso
        .query_one(SLIP_EMAIL_RIWAYAT_RUN_SQL, vec![json!(clean_run)])
        .await?
        .to_objects();
    let mut sudah_terkirim: HashMap<String, bool> = HashMap::new();
    let mut sedang_menunggu: HashMap<String, bool> = HashMap::new();
    for r in &riwayat_rows {
        let iid = teks_val(r, "payroll_item_id");
        let st = teks_val(r, "status");
        if st == "Terkirim" {
            sudah_terkirim.insert(iid.clone(), true);
        }
        if st == "Menunggu" {
            sedang_menunggu.insert(iid, true);
        }
    }

    let mut diantre = 0i64;
    let mut tanpa_email = 0i64;
    let mut dilewati_menunggu = 0i64;
    let mut dilewati_sudah_terkirim = 0i64;
    let mut statements: Vec<Statement> = Vec::new();

    for row in sasaran {
        let item_id = teks_val(row, "payroll_item_id");
        if sedang_menunggu.get(&item_id).copied().unwrap_or(false) {
            if target_item.is_some() {
                return Err(CommandError::new("VALIDATION_ERROR", PESAN_MASIH_MENUNGGU));
            }
            dilewati_menunggu += 1;
            continue;
        }
        if target_item.is_none()
            && hanya_belum_terkirim
            && sudah_terkirim.get(&item_id).copied().unwrap_or(false)
        {
            dilewati_sudah_terkirim += 1;
            continue;
        }
        let id_karyawan = teks_val(row, "id_karyawan");
        let nama = teks_val(row, "nama_karyawan");
        let email_valid = email_penerima_valid(&teks_val(row, "email"));
        let id_kirim = id_acak("man");
        if let Some(email) = email_valid {
            statements.push(Statement::new(
                SLIP_EMAIL_INSERT_ANTREAN_SQL,
                vec![
                    json!(id_kirim),
                    json!(clean_run),
                    json!(item_id),
                    json!(id_karyawan),
                    json!(nama),
                    json!(email),
                    json!("Manual"),
                    json!("Menunggu"),
                    Value::Null,
                    json!(actor),
                ],
            ));
            diantre += 1;
        } else {
            statements.push(Statement::new(
                SLIP_EMAIL_INSERT_ANTREAN_SQL,
                vec![
                    json!(id_kirim),
                    json!(clean_run),
                    json!(item_id),
                    json!(id_karyawan),
                    json!(nama),
                    json!(""),
                    json!("Manual"),
                    json!("Tanpa Email"),
                    json!(PESAN_TANPA_EMAIL),
                    json!(actor),
                ],
            ));
            tanpa_email += 1;
        }
    }

    if !statements.is_empty() {
        let catatan = if let Some(tid) = target_item {
            format!("Antre kirim manual slip {tid} (siap: {diantre}, tanpa email: {tanpa_email}).")
        } else {
            format!("Antre kirim manual batch (siap: {diantre}, tanpa email: {tanpa_email}, dilewati: {}).", dilewati_sudah_terkirim + dilewati_menunggu)
        };
        statements.push(Statement::new(
            SLIP_EMAIL_AUDIT_MANUAL_SQL,
            vec![
                json!(id_acak("aud-slip")),
                json!(clean_run),
                json!(actor),
                json!(catatan),
            ],
        ));
        turso.execute_atomic(statements).await?;
    }

    Ok(json!({
        "runId": clean_run,
        "diantre": diantre,
        "tanpaEmail": tanpa_email,
        "dilewatiMenunggu": dilewati_menunggu,
        "dilewatiSudahTerkirim": dilewati_sudah_terkirim,
    }))
}

pub async fn cancel_queued(
    turso: &TursoClient,
    id_kirim: &str,
    actor: &str,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let clean_id = id_kirim.trim();
    if clean_id.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "ID pengiriman wajib diisi.",
        ));
    }
    let alasan = format!("Dibatalkan oleh {actor}");
    let affected = turso
        .query_one(SLIP_EMAIL_BATAL_SQL, vec![json!(alasan), json!(clean_id)])
        .await?
        .rows_affected;
    if affected == 0 {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Baris antrean tidak ditemukan, sedang dikirim, atau sudah selesai.",
        ));
    }
    Ok(json!({ "idKirim": clean_id, "dibatalkan": true }))
}

async fn baca_kop(turso: &TursoClient) -> Result<(String, String, String, String), CommandError> {
    let row = turso
        .query_one(SLIP_EMAIL_KOP_SQL, vec![])
        .await?
        .to_objects()
        .into_iter()
        .next();
    let Some(row) = row else {
        return Ok((
            SLIP_EMAIL_INSTANSI_BAWAAN.to_string(),
            String::new(),
            String::new(),
            String::new(),
        ));
    };
    Ok((
        teks_val(&row, "company_name"),
        teks_val(&row, "branch_name"),
        teks_val(&row, "address"),
        teks_val(&row, "phone"),
    ))
}

/// Mendeteksi batch PAID baru (bila sakelar otomatis aktif) lalu menguras maks
/// `SLIP_EMAIL_BATCH` (20) baris `Menunggu` dengan klaim atomik dan jeda aman.
pub async fn drain_queue(
    turso: &TursoClient,
    manual_trigger: bool,
    actor: &str,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let setting = baca_setting_mentah(turso).await?;
    let mut terdeteksi = 0i64;
    let mut tanpa_email = 0i64;

    if setting.aktif && !setting.aktif_sejak.trim().is_empty() {
        let kandidat = turso
            .query_one(
                SLIP_EMAIL_DETEKSI_PAID_SQL,
                vec![json!(setting.aktif_sejak)],
            )
            .await?
            .to_objects();
        let mut stmts: Vec<Statement> = Vec::new();
        for row in &kandidat {
            let item_id = teks_val(row, "payroll_item_id");
            let run_id = teks_val(row, "payroll_run_id");
            let id_karyawan = teks_val(row, "id_karyawan");
            let nama = teks_val(row, "nama_karyawan");
            let id_kirim = id_antrean_otomatis(&item_id);
            if let Some(email) = email_penerima_valid(&teks_val(row, "email")) {
                stmts.push(Statement::new(
                    SLIP_EMAIL_INSERT_ANTREAN_SQL,
                    vec![
                        json!(id_kirim),
                        json!(run_id),
                        json!(item_id),
                        json!(id_karyawan),
                        json!(nama),
                        json!(email),
                        json!("Otomatis"),
                        json!("Menunggu"),
                        Value::Null,
                        json!("otomatis"),
                    ],
                ));
                terdeteksi += 1;
            } else {
                stmts.push(Statement::new(
                    SLIP_EMAIL_INSERT_ANTREAN_SQL,
                    vec![
                        json!(id_kirim),
                        json!(run_id),
                        json!(item_id),
                        json!(id_karyawan),
                        json!(nama),
                        json!(""),
                        json!("Otomatis"),
                        json!("Tanpa Email"),
                        json!(PESAN_TANPA_EMAIL),
                        json!("otomatis"),
                    ],
                ));
                tanpa_email += 1;
            }
        }
        if !stmts.is_empty() {
            turso.execute_atomic(stmts).await?;
        }
    }

    if manual_trigger {
        turso
            .query_one(SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL, vec![])
            .await?;
    }

    let pending = turso
        .query_one(
            SLIP_EMAIL_AMBIL_MENUNGGU_SQL,
            vec![json!(SLIP_EMAIL_BATCH as i64)],
        )
        .await?
        .to_objects();
    if pending.is_empty() {
        return Ok(json!({
            "terdeteksi": terdeteksi,
            "terkirim": 0,
            "gagal": 0,
            "tanpaEmail": tanpa_email,
            "dihentikanGlobal": false,
            "pesanHenti": "",
        }));
    }

    let kop = baca_kop(turso).await?;
    let pengirim_id = format!("rust:{actor}:{}", id_acak("k"));
    let mut terkirim = 0i64;
    let mut gagal = 0i64;
    let mut dihentikan_global = false;
    let mut pesan_henti = String::new();
    let mut sudah_kirim_di_siklus = 0usize;

    for row in &pending {
        let id_kirim = teks_val(row, "id_kirim");
        let item_id = teks_val(row, "payroll_item_id");
        let email_tujuan = teks_val(row, "email_tujuan");
        let attempt_prev = i64_val(row, "attempt_count");

        let claimed = turso
            .query_one(
                SLIP_EMAIL_KLAIM_SQL,
                vec![json!(pengirim_id), json!(id_kirim)],
            )
            .await?
            .rows_affected;
        if claimed == 0 {
            continue;
        }

        let bahan_row = turso
            .query_one(SLIP_EMAIL_BAHAN_SLIP_SQL, vec![json!(item_id)])
            .await?
            .to_objects()
            .into_iter()
            .next();
        let Some(bahan_row) = bahan_row else {
            turso
                .query_one(
                    SLIP_EMAIL_TANDAI_GAGAL_SQL,
                    vec![
                        json!("Gagal"),
                        json!(PESAN_ITEM_TIDAK_DITEMUKAN),
                        json!(id_kirim),
                        json!(pengirim_id),
                    ],
                )
                .await?;
            gagal += 1;
            continue;
        };
        if teks_val(&bahan_row, "run_status") != STATUS_RUN_SLIP_EMAIL {
            turso
                .query_one(
                    SLIP_EMAIL_TANDAI_GAGAL_SQL,
                    vec![
                        json!("Gagal"),
                        json!(PESAN_RUN_BELUM_PAID),
                        json!(id_kirim),
                        json!(pengirim_id),
                    ],
                )
                .await?;
            gagal += 1;
            continue;
        }

        let bahan = BahanSlipEmail {
            run_id: teks_val(&bahan_row, "payroll_run_id"),
            period_start: teks_val(&bahan_row, "period_start"),
            period_end: teks_val(&bahan_row, "period_end"),
            created_by: teks_val(&bahan_row, "created_by"),
            company_name: kop.0.clone(),
            branch_name: kop.1.clone(),
            address: kop.2.clone(),
            phone: kop.3.clone(),
            id_karyawan: teks_val(&bahan_row, "id_karyawan"),
            nama_karyawan: teks_val(&bahan_row, "nama_karyawan"),
            divisi: teks_val(&bahan_row, "divisi"),
            ptkp_status: teks_val(&bahan_row, "ptkp_status"),
            total_regular_hours: f64_val(&bahan_row, "total_regular_hours"),
            total_overtime_hours: f64_val(&bahan_row, "total_overtime_hours"),
            total_overtime_index: f64_val(&bahan_row, "total_overtime_index"),
            total_holiday_hours: f64_val(&bahan_row, "total_holiday_hours"),
            total_holiday_overtime_index: f64_val(&bahan_row, "total_holiday_overtime_index"),
            total_teaching_jp: i64_val(&bahan_row, "total_teaching_jp"),
            teaching_salary: i64_val(&bahan_row, "teaching_salary"),
            basic_salary: i64_val(&bahan_row, "basic_salary"),
            overtime_salary: i64_val(&bahan_row, "overtime_salary"),
            gross_salary: i64_val(&bahan_row, "gross_salary"),
            total_deductions: i64_val(&bahan_row, "total_deductions"),
            bpjs_employee_total: i64_val(&bahan_row, "bpjs_employee_total"),
            pph21_amount: i64_val(&bahan_row, "pph21_amount"),
            net_salary: i64_val(&bahan_row, "net_salary"),
            breakdown_snapshot: teks_val(&bahan_row, "breakdown_snapshot"),
            subjek_template: setting.subjek_template.clone(),
            pesan_pembuka: setting.pesan_pembuka.clone(),
            pesan_penutup: setting.pesan_penutup.clone(),
        };

        if sudah_kirim_di_siklus > 0 {
            tokio::time::sleep(Duration::from_millis(SLIP_EMAIL_JEDA_MS)).await;
        }
        sudah_kirim_di_siklus += 1;

        let rendered = render_slip_email(&bahan);
        let reply = if setting.reply_to.trim().is_empty() {
            None
        } else {
            Some(setting.reply_to.as_str())
        };

        match turso
            .deliver_mail_rich(
                &email_tujuan,
                &rendered.subject,
                &rendered.text,
                Some(&rendered.html),
                reply,
                Some(&id_kirim),
            )
            .await
        {
            Ok(()) => {
                turso
                    .query_one(
                        SLIP_EMAIL_TANDAI_TERKIRIM_SQL,
                        vec![json!(id_kirim), json!(pengirim_id)],
                    )
                    .await?;
                terkirim += 1;
            }
            Err(err) => {
                let detail_mentah = if err.detail.is_empty() {
                    err.message.clone()
                } else {
                    err.detail.clone()
                };
                let detail = bersihkan_detail_galat_email(&detail_mentah);
                let jenis = klasifikasi_galat_email(err.status_code, &detail);
                let next = status_setelah_gagal_slip(attempt_prev, jenis);
                let ringkas: String = detail.chars().take(500).collect();
                if next.hentikan_batch {
                    turso
                        .query_one(
                            SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL,
                            vec![json!(ringkas), json!(id_kirim), json!(pengirim_id)],
                        )
                        .await?;
                    dihentikan_global = true;
                    pesan_henti = detail;
                    break;
                }
                turso
                    .query_one(
                        SLIP_EMAIL_TANDAI_GAGAL_SQL,
                        vec![
                            json!(next.status),
                            json!(ringkas),
                            json!(id_kirim),
                            json!(pengirim_id),
                        ],
                    )
                    .await?;
                // A2-49: hanya hitung gagal bila status akhir benar-benar 'Gagal'.
                if next.status == "Gagal" {
                    gagal += 1;
                }
            }
        }
    }

    Ok(json!({
        "terdeteksi": terdeteksi,
        "terkirim": terkirim,
        "gagal": gagal,
        "tanpaEmail": tanpa_email,
        "dihentikanGlobal": dihentikan_global,
        "pesanHenti": pesan_henti,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::Client;
    use url::Url;

    const VEKTOR_RAW: &str = include_str!("../../../src/lib/validations/slip-email.vektor.json");

    #[test]
    fn vektor_aturan_kembar_ts_dan_rust() {
        let vektor: Value = serde_json::from_str(VEKTOR_RAW).expect("parse vektor");

        for kasus in vektor["pengaturan"].as_array().expect("pengaturan") {
            let nama = kasus["nama"].as_str().unwrap_or("");
            let d = &kasus["draft"];
            let draft = SlipEmailSettingsDraft {
                aktif: d["aktif"].as_bool().unwrap_or(false),
                reply_to: d["replyTo"].as_str().unwrap_or("").to_string(),
                subjek_template: d["subjekTemplate"].as_str().unwrap_or("").to_string(),
                pesan_pembuka: d["pesanPembuka"].as_str().unwrap_or("").to_string(),
                pesan_penutup: d["pesanPenutup"].as_str().unwrap_or("").to_string(),
            };
            let res = validasi_pengaturan_slip_email(&draft);
            if let Some(galat) = kasus.get("galat").and_then(Value::as_str) {
                assert_eq!(res.unwrap_err(), galat, "{nama}");
            } else {
                let ok = res.expect(nama);
                let h = &kasus["hasil"];
                assert_eq!(ok.aktif, h["aktif"].as_bool().unwrap(), "{nama}");
                assert_eq!(ok.reply_to, h["replyTo"].as_str().unwrap(), "{nama}");
                assert_eq!(
                    ok.subjek_template,
                    h["subjekTemplate"].as_str().unwrap(),
                    "{nama}"
                );
                assert_eq!(
                    ok.pesan_pembuka,
                    h["pesanPembuka"].as_str().unwrap(),
                    "{nama}"
                );
                assert_eq!(
                    ok.pesan_penutup,
                    h["pesanPenutup"].as_str().unwrap(),
                    "{nama}"
                );
            }
        }

        for kasus in vektor["galat"].as_array().expect("galat") {
            let nama = kasus["nama"].as_str().unwrap_or("");
            let code = kasus["statusCode"].as_u64().map(|v| v as u16);
            let detail = kasus["detail"].as_str().unwrap_or("");
            let prev = kasus["percobaanSebelumnya"].as_i64().unwrap_or(0);
            let jenis = klasifikasi_galat_email(code, detail);
            assert_eq!(jenis.as_str(), kasus["jenis"].as_str().unwrap(), "{nama}");
            let st = status_setelah_gagal_slip(prev, jenis);
            assert_eq!(st.status, kasus["status"].as_str().unwrap(), "{nama}");
            assert_eq!(st.percobaan, kasus["percobaan"].as_i64().unwrap(), "{nama}");
            assert_eq!(
                st.hentikan_batch,
                kasus["hentikanBatch"].as_bool().unwrap(),
                "{nama}"
            );
        }

        for pasangan in vektor["rupiah"].as_array().expect("rupiah") {
            let n = pasangan[0].as_i64().unwrap();
            let harapan = pasangan[1].as_str().unwrap();
            assert_eq!(format_rupiah_slip(n), harapan);
        }

        for pasangan in vektor["jam"].as_array().expect("jam") {
            let n = pasangan[0].as_f64().unwrap();
            let harapan = pasangan[1].as_str().unwrap();
            assert_eq!(format_jam_slip(n), harapan);
        }

        let r = &vektor["render"];
        let b = &r["bahan"];
        let bahan = BahanSlipEmail {
            run_id: b["runId"].as_str().unwrap().to_string(),
            period_start: b["periodStart"].as_str().unwrap().to_string(),
            period_end: b["periodEnd"].as_str().unwrap().to_string(),
            created_by: b["createdBy"].as_str().unwrap().to_string(),
            company_name: b["companyName"].as_str().unwrap().to_string(),
            branch_name: b["branchName"].as_str().unwrap().to_string(),
            address: b["address"].as_str().unwrap().to_string(),
            phone: b["phone"].as_str().unwrap().to_string(),
            id_karyawan: b["idKaryawan"].as_str().unwrap().to_string(),
            nama_karyawan: b["namaKaryawan"].as_str().unwrap().to_string(),
            divisi: b["divisi"].as_str().unwrap().to_string(),
            ptkp_status: b["ptkpStatus"].as_str().unwrap().to_string(),
            total_regular_hours: b["totalRegularHours"].as_f64().unwrap(),
            total_overtime_hours: b["totalOvertimeHours"].as_f64().unwrap(),
            total_overtime_index: b["totalOvertimeIndex"].as_f64().unwrap(),
            total_holiday_hours: b["totalHolidayHours"].as_f64().unwrap(),
            total_holiday_overtime_index: b["totalHolidayOvertimeIndex"].as_f64().unwrap(),
            total_teaching_jp: b["totalTeachingJp"].as_i64().unwrap(),
            teaching_salary: b["teachingSalary"].as_i64().unwrap(),
            basic_salary: b["basicSalary"].as_i64().unwrap(),
            overtime_salary: b["overtimeSalary"].as_i64().unwrap(),
            gross_salary: b["grossSalary"].as_i64().unwrap(),
            total_deductions: b["totalDeductions"].as_i64().unwrap(),
            bpjs_employee_total: b["bpjsEmployeeTotal"].as_i64().unwrap(),
            pph21_amount: b["pph21Amount"].as_i64().unwrap(),
            net_salary: b["netSalary"].as_i64().unwrap(),
            breakdown_snapshot: b["breakdownSnapshot"].as_str().unwrap().to_string(),
            subjek_template: b["subjekTemplate"].as_str().unwrap().to_string(),
            pesan_pembuka: b["pesanPembuka"].as_str().unwrap().to_string(),
            pesan_penutup: b["pesanPenutup"].as_str().unwrap().to_string(),
        };
        let rendered = render_slip_email(&bahan);
        assert_eq!(rendered.subject, r["subjekHarapan"].as_str().unwrap());
        for frag in r["teksHarusMemuat"].as_array().unwrap() {
            let s = frag.as_str().unwrap();
            assert!(rendered.text.contains(s), "teks harus memuat: {s}");
        }
        for frag in r["teksTidakBolehMemuat"].as_array().unwrap() {
            let s = frag.as_str().unwrap();
            assert!(!rendered.text.contains(s), "teks tidak boleh memuat: {s}");
        }
        for frag in r["htmlHarusMemuat"].as_array().unwrap() {
            let s = frag.as_str().unwrap();
            assert!(rendered.html.contains(s), "html harus memuat: {s}");
        }
        for frag in r["htmlTidakBolehMemuat"].as_array().unwrap() {
            let s = frag.as_str().unwrap();
            assert!(!rendered.html.contains(s), "html tidak boleh memuat: {s}");
        }
    }

    #[test]
    fn alur_cloud_local_file_menolak_non_paid_dan_menjaga_aktif_sejak() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .expect("runtime uji");
        runtime.block_on(async {
            let dir = tempfile::tempdir().expect("dir");
            let hub = dir.path().join("sppg-hub.db");
            let client = TursoClient::local_file(
                Url::parse("https://slip-email.sppg.invalid").expect("url"),
                &hub,
                Client::new(),
            );
            client.ensure_schema().await.expect("schema");

            let conn = crate::mobile::sql_backend::open_local_hub(&hub).expect("hub");
            conn.execute_batch(
                "INSERT INTO master_data (id_unik, nama, divisi, id_shift, email) VALUES
                    ('E1', 'Siti', 'Guru', 1, 'siti@sekolah.id'),
                    ('E2', 'Budi', 'TU', 1, '');
                 INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status, total_gross_payout, total_net_payout, total_employees, created_by) VALUES
                    ('RUN-DRAFT', 'k1', '2026-11-01', '2026-11-30', 'DRAFT', 1000, 1000, 1, 'bendahara'),
                    ('RUN-OLD', 'k2', '2026-10-01', '2026-10-31', 'PAID', 2000, 2000, 2, 'bendahara'),
                    ('RUN-NEW', 'k3', '2026-11-01', '2026-11-30', 'PAID', 2000, 2000, 2, 'bendahara');
                 INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi, ptkp_status, total_regular_hours, total_overtime_hours, total_overtime_index, rate_per_hour, basic_salary, overtime_salary, gross_salary, net_salary, breakdown_snapshot) VALUES
                    ('I-D1', 'RUN-DRAFT', 'E1', 'Siti', 'Guru', 'TK/0', 10, 0, 0, 100, 1000, 0, 1000, 1000, '{}'),
                    ('I-O1', 'RUN-OLD', 'E1', 'Siti', 'Guru', 'TK/0', 10, 0, 0, 100, 1000, 0, 1000, 1000, '{}'),
                    ('I-N1', 'RUN-NEW', 'E1', 'Siti', 'Guru', 'TK/0', 10, 0, 0, 100, 1000, 0, 1000, 1000, '{}'),
                    ('I-N2', 'RUN-NEW', 'E2', 'Budi', 'TU', 'TK/0', 10, 0, 0, 100, 1000, 0, 1000, 1000, '{}');
                 INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at) VALUES
                    ('A-OLD', 'RUN-OLD', 'TRANSITION_STATUS', 'APPROVED', 'PAID', 'bendahara', '', datetime('now', '-2 days'));",
            )
            .expect("seed");

            // Non-PAID ditolak.
            let err = enqueue_manual(&client, "RUN-DRAFT", None, true, "admin").await.unwrap_err();
            assert_eq!(err.message, PESAN_RUN_BELUM_PAID);

            // Sakelar mati -> drain tidak mendeteksi run PAID mana pun.
            let d0 = drain_queue(&client, false, "admin").await.expect("drain mati");
            assert_eq!(d0["terdeteksi"], 0);

            // Aktifkan sakelar -> mencatat aktif_sejak sekarang.
            let saved = save_settings(
                &client,
                &json!({
                    "aktif": true,
                    "replyTo": "bendahara@sekolah.id",
                    "subjekTemplate": "Slip {periode}",
                    "pesanPembuka": "Halo {nama}",
                    "pesanPenutup": "Terima kasih",
                }),
                "superadmin",
            )
            .await
            .expect("save settings");
            assert_eq!(saved["aktif"], true);

            // Audit PAID baru sesudah aktif_sejak.
            conn.execute(
                "INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at) VALUES ('A-NEW', 'RUN-NEW', 'TRANSITION_STATUS', 'APPROVED', 'PAID', 'bendahara', '', datetime('now', '+1 second'));",
                [],
            )
            .expect("audit baru");

            // Drain mendeteksi RUN-NEW saja (E1 Menunggu, E2 Tanpa Email), lalu berhenti
            // secara global karena app_mail_config masih nonaktif (tanpa membakar retry).
            let d1 = drain_queue(&client, false, "admin").await.expect("drain aktif");
            assert_eq!(d1["terdeteksi"], 1);
            assert_eq!(d1["tanpaEmail"], 1);
            assert_eq!(d1["dihentikanGlobal"], true);

            // RUN-OLD tidak tersentuh otomatis.
            let old_status = get_run_status(&client, "RUN-OLD").await.expect("status old");
            assert_eq!(old_status["riwayat"].as_array().unwrap().len(), 0);

            // RUN-NEW punya 1 Menunggu (I-N1) dan 1 Tanpa Email (I-N2); I-N1 bisa dibatalkan.
            let new_status = get_run_status(&client, "RUN-NEW").await.expect("status new");
            assert_eq!(new_status["ringkasan"]["menunggu"], 1);
            assert_eq!(new_status["ringkasan"]["tanpaEmail"], 1);

            let batal = cancel_queued(&client, "auto:I-N1", "admin").await.expect("batal");
            assert_eq!(batal["dibatalkan"], true);

            // Kirim manual pada RUN-OLD berhasil masuk antrean.
            let enq = enqueue_manual(&client, "RUN-OLD", None, true, "admin").await.expect("manual");
            assert_eq!(enq["diantre"], 1);
        });
    }
}
