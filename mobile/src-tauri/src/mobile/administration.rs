// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/administration.rs`.

use rusqlite::{params, OptionalExtension, Transaction};
use serde_json::{json, Value};

use super::{config::MobileState, models::CommandError, storage, sync};

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

fn normalize_date(raw: &str) -> String {
    let raw = raw.trim();
    if raw.len() == 10 {
        let parts: Vec<&str> = raw.split('/').collect();
        if parts.len() == 3 && parts[0].len() == 2 && parts[1].len() == 2 && parts[2].len() == 4 {
            return format!("{}-{}-{}", parts[2], parts[1], parts[0]);
        }
        let parts_dash: Vec<&str> = raw.split('-').collect();
        if parts_dash.len() == 3
            && parts_dash[0].len() == 2
            && parts_dash[1].len() == 2
            && parts_dash[2].len() == 4
        {
            return format!("{}-{}-{}", parts_dash[2], parts_dash[1], parts_dash[0]);
        }
    }
    raw.to_owned()
}

fn clean_time(raw: &str) -> String {
    let s = raw.trim();
    if let Some((date_part, time_part)) = s.split_once(' ') {
        if date_part.chars().count() == 10 && time_part.chars().count() >= 5 {
            return time_part.to_string();
        }
    }
    s.to_string()
}

fn extract_calendar_date_from_timestamp(ts: &str) -> Option<&str> {
    let trimmed = ts.trim();
    let (date_part, rest) = trimmed.split_once(' ').or_else(|| trimmed.split_once('T'))?;
    if rest.chars().count() >= 5 && super::time_policy::is_calendar_date(date_part) {
        Some(date_part)
    } else {
        None
    }
}

fn validate_strict_clock_time(raw: &str) -> bool {
    let parts: Vec<&str> = raw.trim().split(':').collect();
    if parts.len() != 2 && parts.len() != 3 {
        return false;
    }
    if parts[0].len() != 2 || parts[1].len() != 2 || (parts.len() == 3 && parts[2].len() != 2) {
        return false;
    }
    if !parts
        .iter()
        .all(|p| p.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    let Ok(hour) = parts[0].parse::<u8>() else {
        return false;
    };
    let Ok(min) = parts[1].parse::<u8>() else {
        return false;
    };
    let sec = if parts.len() == 3 {
        let Ok(s) = parts[2].parse::<u8>() else {
            return false;
        };
        s
    } else {
        0
    };
    hour <= 23 && min <= 59 && sec <= 59
}

#[derive(Clone, Copy)]
pub struct ActorContext<'a> {
    pub kode_operator: &'a str,
    pub is_superadmin: bool,
    pub id_karyawan: Option<&'a str>,
}

impl<'a> ActorContext<'a> {
    pub fn from_operator(operator: &'a super::models::OperatorUser) -> Self {
        Self {
            kode_operator: &operator.kode_operator,
            is_superadmin: operator.is_superadmin,
            id_karyawan: operator.id_karyawan.as_deref(),
        }
    }
}

fn reject_self_attendance_mutation(
    actor: ActorContext<'_>,
    target_employee_id: &str,
) -> Result<(), CommandError> {
    if actor.is_superadmin {
        return Ok(());
    }
    let own_id = actor.id_karyawan.map(str::trim).unwrap_or("");
    let target = target_employee_id.trim();
    if !own_id.is_empty() && !target.is_empty() && own_id == target {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Anda tidak diizinkan mengubah, mengoreksi, atau mengimpor data absensi milik akun Anda sendiri.",
        ));
    }
    Ok(())
}

fn parse_time_min(raw: &str) -> Option<i64> {
    let clean = if raw.contains(' ') {
        raw.split(' ').nth(1).unwrap_or(raw)
    } else if raw.contains('T') {
        raw.split('T').nth(1).unwrap_or(raw)
    } else {
        raw
    };
    let parts: Vec<&str> = clean.split(':').collect();
    if parts.len() < 2 {
        return None;
    }
    let h = parts[0].parse::<i64>().ok()?;
    let m = parts[1].parse::<i64>().ok()?;
    Some(h * 60 + m)
}

// Aturan masukan halaman Operasional, kembar `src/lib/validations/operational.ts`
// dengan vektor tes yang sama (`validasi_operasional_vektor_kembar`).
const JENIS_KOREKSI: &[&str] = &[
    "Sakit",
    "Izin",
    "Dispen",
    "Alfa",
    "Lupa Absen Masuk",
    "Lupa Absen Pulang",
    "Kendala Sistem - Jam Masuk",
    "Kendala Sistem - Jam Pulang",
    "Terlambat",
];
const STATUS_KEHADIRAN_IMPORT: &[&str] = &["Hadir", "Sakit", "Izin", "Dispen", "Alfa"];
const STATUS_ABSEN_IMPORT: &[&str] = &[
    "Lengkap",
    "Belum Pulang",
    "Perlu Verifikasi",
    "Tidak Hadir",
    "Tepat Waktu",
    "Terlambat",
    "Datang Lebih Awal",
];

/// `HH:MM`, atau `HH:MM:SS` bila `dengan_detik`.
fn jam_sah(value: &str, dengan_detik: bool) -> bool {
    let bytes = value.as_bytes();
    let bagian_sah = |i: usize, batas: u8| {
        bytes[i].is_ascii_digit()
            && bytes[i + 1].is_ascii_digit()
            && (bytes[i] - b'0') * 10 + (bytes[i + 1] - b'0') <= batas
    };
    match bytes.len() {
        5 => bytes[2] == b':' && bagian_sah(0, 23) && bagian_sah(3, 59),
        8 if dengan_detik => {
            bytes[2] == b':'
                && bytes[5] == b':'
                && bagian_sah(0, 23)
                && bagian_sah(3, 59)
                && bagian_sah(6, 59)
        }
        _ => false,
    }
}

fn koreksi_butuh_jam(jenis: &str) -> bool {
    !matches!(jenis, "Sakit" | "Izin" | "Dispen" | "Alfa")
}

/// `jenis_scan` log yang ditulis sebuah koreksi.
fn jenis_scan_koreksi(jenis: &str) -> &str {
    match jenis {
        "Lupa Absen Masuk" | "Kendala Sistem - Jam Masuk" | "Terlambat" => "Masuk",
        "Lupa Absen Pulang" | "Kendala Sistem - Jam Pulang" => "Pulang",
        _ => jenis,
    }
}

fn pesan_masa_depan(tanggal: &str) -> String {
    format!("Tanggal {tanggal} belum terjadi; absensi berjam hanya boleh untuk hari ini atau sebelumnya.")
}

fn validasi_koreksi(
    tanggal: &str,
    id_karyawan: &str,
    jenis: &str,
    jam: &str,
    hari_ini: &str,
) -> Result<(), String> {
    if !super::inventory::is_valid_date(tanggal)
        || id_karyawan.is_empty()
        || !JENIS_KOREKSI.contains(&jenis)
    {
        return Err("Data Koreksi Admin tidak valid.".to_owned());
    }
    if !koreksi_butuh_jam(jenis) {
        return Ok(());
    }
    if jam.is_empty() {
        return Err(format!(
            "Jenis koreksi '{jenis}' wajib menyertakan jam koreksi (HH:mm)."
        ));
    }
    if !jam_sah(jam, false) {
        return Err("Jam koreksi harus berformat HH:mm.".to_owned());
    }
    if tanggal > hari_ini {
        return Err(pesan_masa_depan(tanggal));
    }
    Ok(())
}

/// Baris bukan Hadir tidak divalidasi jamnya: jamnya dibuang saat disimpan
/// supaya hari Sakit/Alfa tidak menghasilkan `jam_kerja` yang ikut digaji.
///
/// Jam masuk hari ini yang belum lewat ditolak: shift malam yang diimpor pagi
/// hari dengan tanggal pagi itu membuat sesi terbuka yang tidak pernah cocok
/// dengan scan pulang. `jam_sekarang` berformat HH:mm WIB. Kembar
/// `validasiBarisImport`.
#[allow(clippy::too_many_arguments)]
fn validasi_baris_import(
    tanggal: &str,
    id_unik: &str,
    jam_masuk: &str,
    jam_pulang: &str,
    status_kehadiran: &str,
    status_absen: &str,
    hari_ini: &str,
    jam_sekarang: &str,
) -> Result<(), String> {
    if !super::inventory::is_valid_date(tanggal) || id_unik.is_empty() {
        return Err("Tanggal atau ID tidak valid.".to_owned());
    }
    let status = if status_kehadiran.is_empty() {
        "Hadir"
    } else {
        status_kehadiran
    };
    if !STATUS_KEHADIRAN_IMPORT.contains(&status) {
        return Err(format!("Status kehadiran '{status}' tidak dikenal."));
    }
    if !status_absen.is_empty() && !STATUS_ABSEN_IMPORT.contains(&status_absen) {
        return Err(format!("Status absen '{status_absen}' tidak dikenal."));
    }
    if status != "Hadir" {
        return Ok(());
    }
    if (jam_masuk.is_empty() && jam_pulang.is_empty())
        || (!jam_masuk.is_empty() && !jam_sah(jam_masuk, true))
        || (!jam_pulang.is_empty() && !jam_sah(jam_pulang, true))
    {
        return Err("Jam masuk/pulang tidak valid.".to_owned());
    }
    if tanggal > hari_ini {
        return Err(pesan_masa_depan(tanggal));
    }
    // `jam_sah` sudah menjamin ASCII HH:mm[:ss], jadi `get(..5)` aman.
    let masuk = jam_masuk.get(..5).unwrap_or("");
    if tanggal == hari_ini && masuk > jam_sekarang {
        return Err(format!(
            "Jam masuk {masuk} pada {tanggal} belum terjadi. Untuk shift malam, isi tanggal hari shift dimulai."
        ));
    }
    Ok(())
}

fn hari_ini_wib() -> String {
    super::time_policy::wib_date_from_epoch(storage::now_epoch_seconds())
}

fn jam_sekarang_wib() -> String {
    let detik = (storage::now_epoch_seconds() + 7 * 3600).rem_euclid(86_400);
    format!("{:02}:{:02}", detik / 3600, detik % 3600 / 60)
}

/// Log koreksi mode pengganti merujuk ID backup, bukan ID koreksi, sehingga
/// tidak ikut terhapus oleh `id_referensi`. Kembar `SQL_HAPUS_LOG_KOREKSI_PENGGANTI`
/// di `services/correction.ts`; cloud memakainya saat menerapkan correction/delete.
pub(crate) const SQL_HAPUS_LOG_KOREKSI_PENGGANTI: &str = r#"
  DELETE FROM log_scan
  WHERE sumber_data = 'Koreksi Admin' AND id_karyawan = ?1 AND tanggal_kerja = ?2
    AND jenis_scan = ?3
    AND COALESCE(id_referensi, '') IN (
      SELECT id_backup FROM backup_karyawan
      WHERE id_karyawan_pengganti = ?1 AND tanggal_tugas = ?2
    );"#;

/// Log milik SATU baris import (kembar `SQL_HAPUS_LOG_IMPORT` di
/// `services/history-mutation.ts`). Dulu semua log import orang itu pada
/// tanggal itu ikut dihapus. Log mode pengganti merujuk ID backup dan log
/// import lama berreferensi kosong; keduanya dicocokkan lewat jamnya.
pub(crate) const SQL_HAPUS_LOG_IMPORT: &str = r#"
  DELETE FROM log_scan
  WHERE id_referensi = ?1
     OR (sumber_data IN ('Import Offline', 'Import Manual')
         AND id_karyawan = ?2 AND tanggal_kerja = ?3
         AND (COALESCE(id_referensi, '') = ''
              OR id_referensi IN (
                SELECT id_backup FROM backup_karyawan
                WHERE id_karyawan_pengganti = ?2 AND tanggal_tugas = ?3))
         AND ((jenis_scan = 'Masuk' AND ?4 <> '' AND substr(jam_scan, 1, 5) = substr(?4, 1, 5))
           OR (jenis_scan = 'Pulang' AND ?5 <> '' AND substr(jam_scan, 1, 5) = substr(?5, 1, 5))));"#;

/// Penugasan aktif yang bentrok dengan penugasan baru, kembar
/// `SQL_BENTROK_BACKUP` di `services/backup.ts`.
const SQL_BENTROK_BACKUP: &str = r#"
  SELECT id_backup, id_karyawan_asal FROM backup_karyawan
  WHERE tanggal_tugas = ?1 AND status_tugas = 'Aktif'
    AND (id_karyawan_asal = ?2 OR id_karyawan_asal = ?3 OR id_karyawan_pengganti = ?3)
  ORDER BY (id_karyawan_asal = ?2) DESC, (id_karyawan_asal = ?3) DESC
  LIMIT 1;"#;

/// Aturan jam kerja shift `(jam_masuk, jam_pulang, jam_kerja_normal,
/// istirahat, offset_istirahat)` untuk perhitungan ulang jalur admin.
type ShiftClockRules = (String, String, i64, i64, i64);

fn load_shift_clock_rules(transaction: &Transaction<'_>, id_shift: i64) -> ShiftClockRules {
    transaction
        .query_row(
            "SELECT jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, COALESCE(offset_istirahat_mulai, 240) FROM tbl_shift WHERE id_shift = ? LIMIT 1;",
            params![id_shift],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .unwrap_or_else(|_| ("07:00".to_owned(), "15:00".to_owned(), 480, 60, 240))
}

/// Menghitung ulang metrik absensi dari jam masuk dan durasi hadir dengan
/// rumus yang sama dengan scanner (`time_policy::recalculate_from_clock`).
fn recalc_with_shift_rules(
    rules: &ShiftClockRules,
    check_in_minute: Option<i64>,
    duration_minutes: Option<i64>,
    special_checkout: Option<&str>,
) -> super::time_policy::ClockRecalc {
    let mut clock_rules = super::time_policy::ClockRules {
        start: &rules.0,
        end: &rules.1,
        normal_work_minutes: rules.2,
        min_work_minutes: None,
        break_minutes: rules.3,
        break_offset_minutes: rules.4,
    };
    clock_rules.min_work_minutes =
        super::time_policy::apply_special_checkout_to_clock_rules(&clock_rules, special_checkout);
    super::time_policy::recalculate_from_clock(check_in_minute, duration_minutes, &clock_rules)
}

/// Durasi hadir dari dua jam "HH:mm"; jam pulang yang lebih kecil dianggap
/// melewati tengah malam.
fn clock_duration(check_in_minute: Option<i64>, check_out_minute: Option<i64>) -> Option<i64> {
    match (check_in_minute, check_out_minute) {
        (Some(check_in), Some(check_out)) if check_out < check_in => {
            Some(check_out + 1440 - check_in)
        }
        (Some(check_in), Some(check_out)) => Some(check_out - check_in),
        _ => None,
    }
}

fn format_date_time_str(date_str: &str, time_str: &str) -> String {
    let clean_time = if time_str.contains(' ') {
        time_str.split(' ').nth(1).unwrap_or(time_str)
    } else if time_str.contains('T') {
        time_str.split('T').nth(1).unwrap_or(time_str)
    } else {
        time_str
    };
    if clean_time.is_empty() {
        return String::new();
    }
    let parts: Vec<&str> = clean_time.split(':').collect();
    if parts.len() < 2 {
        return String::new();
    }
    let h = parts[0].parse::<i64>().unwrap_or(0);
    let m = parts[1].parse::<i64>().unwrap_or(0);
    let s = if parts.len() >= 3 {
        parts[2].parse::<i64>().unwrap_or(0)
    } else {
        0
    };
    format!("{date_str} {h:02}:{m:02}:{s:02}")
}

fn time_matches_shift_window(
    time_str: &str,
    jam_masuk: &str,
    jam_pulang: &str,
    is_check_in: bool,
    awal_absen: i64,
    batas_masuk: i64,
    toleransi: i64,
    batas_pulang: i64,
    special_checkout: Option<&str>,
) -> bool {
    let parse_min = |v: &str| -> i64 {
        let clean = if v.contains(' ') {
            v.split(' ').nth(1).unwrap_or(v)
        } else if v.contains('T') {
            v.split('T').nth(1).unwrap_or(v)
        } else {
            v
        };
        clean
            .split(':')
            .filter_map(|p| p.parse::<i64>().ok())
            .take(2)
            .enumerate()
            .map(|(idx, val)| if idx == 0 { val * 60 } else { val })
            .sum()
    };
    if time_str.is_empty() {
        return false;
    }
    let user_min = parse_min(time_str);
    if is_check_in {
        let shift_in = parse_min(jam_masuk);
        let mut diff = user_min - shift_in;
        if diff < -720 {
            diff += 1440;
        }
        if diff > 720 {
            diff -= 1440;
        }
        super::time_policy::is_within_entry_window(diff, awal_absen, batas_masuk, toleransi)
    } else {
        let shift_in = parse_min(jam_masuk);
        let shift_out = parse_min(jam_pulang);
        let eff_out = special_checkout
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(parse_min)
            .filter(|&eff| shift_out > shift_in && eff > shift_in && eff < shift_out)
            .unwrap_or(shift_out);
        let mut diff_start = user_min - eff_out;
        if diff_start < -720 {
            diff_start += 1440;
        }
        if diff_start > 720 {
            diff_start -= 1440;
        }
        let mut diff_end = user_min - shift_out;
        if diff_end < -720 {
            diff_end += 1440;
        }
        if diff_end > 720 {
            diff_end -= 1440;
        }
        diff_start >= -120 && diff_end <= batas_pulang
    }
}

fn revision(transaction: &Transaction<'_>, domain: &str, key: &str) -> Option<i64> {
    transaction
        .query_row(
            "SELECT server_revision FROM desktop_entity_revision WHERE domain = ? AND entity_key = ?;",
            params![domain, key],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten()
}

/// Asal log scan yang baru saja dihapus.
#[derive(Clone, Copy)]
enum LogRemoval<'a> {
    /// Koreksi admin dihapus: barisnya kembali `Hadir` bersumber `Scanner`
    /// dari log yang tersisa.
    Correction,
    /// Import offline/manual dihapus.
    Import,
    /// Satu log scan dihapus. Jam jenis lain yang tidak ikut dihapus
    /// dipertahankan meskipun lognya tidak ada di perangkat ini.
    ScanLog {
        kind: &'a str,
        of_correction: bool,
    },
}

/// Bangun ulang absensi `(id_karyawan, tanggal)` dari log scan yang tersisa.
///
/// Hanya baris bertanggal PERSIS `tanggal`: pulang shift malam sudah dicatat
/// pada tanggal kerja mulai shift (`decision.work_date`). Dulu query-nya ikut
/// mencocokkan `date(?, '-1 day')`, sehingga menghapus log hari ini yang tidak
/// punya baris absensi — misalnya "Scan Ditolak" — menghapus absensi KEMARIN,
/// lalu mendorong penghapusan itu ke cloud.
///
/// Setiap baris yang dihapus atau diubah didaftarkan ke outbox dengan `?`:
/// commit tanpa event membuat lokal dan cloud menyimpang tanpa pesan apa pun.
fn rebuild_attendance_from_logs(
    transaction: &Transaction<'_>,
    client_id: &str,
    id_karyawan: &str,
    tanggal: &str,
    now: &str,
    removal: LogRemoval<'_>,
) -> Result<(), CommandError> {
    type SessionRow = (String, i64, Option<String>, Option<String>, i64, i64, String);
    let sessions: Vec<SessionRow> = {
        let mut statement = transaction
            .prepare(
                "SELECT id_sesi, id_shift, jam_masuk, jam_pulang, COALESCE(menit_terlambat, 0), COALESCE(menit_datang_awal, 0), COALESCE(sumber, '') FROM absensi_harian WHERE id_karyawan = ? AND tanggal = ? ORDER BY id_sesi LIMIT 20;",
            )
            .map_err(|_| CommandError::internal())?;
        let rows = statement
            .query_map(params![id_karyawan, tanggal], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            })
            .map_err(|_| CommandError::internal())?;
        let collected: Vec<SessionRow> = rows
            .collect::<Result<_, _>>()
            .map_err(|_| CommandError::internal())?;
        collected
    };
    if sessions.is_empty() {
        return Ok(());
    }

    // Menghapus log scan atau import tidak boleh membatalkan keputusan admin;
    // admin menyunting baris itu sendiri lewat riwayat. Menghapus koreksinya
    // sendiri (atau log milik koreksi itu) tetap membangun ulang barisnya.
    let protect_admin = match removal {
        LogRemoval::Correction => false,
        LogRemoval::Import => true,
        LogRemoval::ScanLog { of_correction, .. } => !of_correction,
    };
    if protect_admin && sessions.iter().any(|session| session.6 == "Koreksi Admin") {
        return Ok(());
    }

    let in_log: Option<(String, String, String)> = transaction
        .query_row(
            "SELECT COALESCE(timestamp_scan, ''), jam_scan, COALESCE(sumber_data, '') FROM log_scan WHERE id_karyawan = ? AND tanggal_kerja = ? AND jenis_scan = 'Masuk' AND status_proses <> 'Ditolak' ORDER BY timestamp_scan ASC, jam_scan ASC LIMIT 1;",
            params![id_karyawan, tanggal],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let out_log: Option<(String, String, String)> = transaction
        .query_row(
            "SELECT COALESCE(timestamp_scan, ''), jam_scan, COALESCE(sumber_data, '') FROM log_scan WHERE id_karyawan = ? AND tanggal_kerja = ? AND jenis_scan = 'Pulang' AND status_proses <> 'Ditolak' ORDER BY timestamp_scan DESC, jam_scan DESC LIMIT 1;",
            params![id_karyawan, tanggal],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let delete_session = |id_sesi: &str| -> Result<(), CommandError> {
        transaction
            .execute(
                "DELETE FROM absensi_harian WHERE id_sesi = ?;",
                params![id_sesi],
            )
            .map_err(|_| CommandError::internal())?;
        sync::enqueue(
            transaction,
            client_id,
            "attendance",
            "delete",
            id_sesi,
            &json!({ "id_sesi": id_sesi }),
            revision(transaction, "attendance", id_sesi),
        )?;
        Ok(())
    };

    let scan_log_kind = match removal {
        LogRemoval::ScanLog { kind, .. } => Some(kind),
        _ => None,
    };

    if sessions.len() > 1 {
        // ponytail: log_scan tidak menyimpan id_sesi, jadi log tidak bisa
        // dipetakan ke sesinya. Hanya bila tak satu pun scan tersisa seluruh
        // sesi tanggal itu ikut dihapus; selebihnya admin menyuntingnya lewat
        // riwayat. Tambahkan id_sesi ke log_scan bila ini perlu otomatis.
        if in_log.is_none() && out_log.is_none() && scan_log_kind.is_none() {
            for session in &sessions {
                delete_session(session.0.as_str())?;
            }
        }
        return Ok(());
    }

    let (id_sesi, id_shift, existing_in, existing_out, existing_late, existing_early, _) =
        &sessions[0];
    // Jenis yang TIDAK dihapus dipertahankan dari barisnya bila lognya tidak
    // ada di sini — misalnya pulang yang discan terminal lain.
    let keeps = |kind: &str| scan_log_kind.is_some_and(|deleted| deleted != kind);

    let in_val = match in_log {
        Some((ts, time, source)) => {
            let log_date = if !matches!(
                source.as_str(),
                "Import Offline" | "Import Manual" | "Koreksi Admin"
            ) {
                extract_calendar_date_from_timestamp(&ts).unwrap_or(tanggal)
            } else {
                tanggal
            };
            format_date_time_str(log_date, &time)
        }
        None if keeps("Masuk") => existing_in.clone().unwrap_or_default(),
        None => String::new(),
    };
    let rules = load_shift_clock_rules(transaction, *id_shift);
    let out_val = match out_log {
        Some((ts, time, source)) => {
            let explicit_date = if !matches!(
                source.as_str(),
                "Import Offline" | "Import Manual" | "Koreksi Admin"
            ) {
                extract_calendar_date_from_timestamp(&ts)
            } else {
                None
            };
            let out_date: String = if let Some(d) = explicit_date {
                d.to_owned()
            } else {
                let in_minute = parse_time_min(&in_val);
                let out_minute = parse_time_min(&time);
                let shift_in_min = parse_time_min(&rules.0);
                let overnight_shift = matches!(
                    (shift_in_min, parse_time_min(&rules.1)),
                    (Some(start), Some(end)) if end < start
                );
                let crosses_midnight = match (in_minute, out_minute) {
                    (Some(check_in), Some(check_out)) => check_out < check_in,
                    (None, Some(check_out)) => {
                        overnight_shift && shift_in_min.is_some_and(|start| check_out < start)
                    }
                    _ => false,
                };
                if crosses_midnight {
                    transaction
                        .query_row("SELECT date(?, '+1 day');", [tanggal], |r| r.get(0))
                        .map_err(|_| CommandError::internal())?
                } else {
                    tanggal.to_owned()
                }
            };
            format_date_time_str(&out_date, &time)
        }
        None if keeps("Pulang") => existing_out.clone().unwrap_or_default(),
        None => String::new(),
    };

    if in_val.is_empty() && out_val.is_empty() {
        return delete_session(id_sesi.as_str());
    }

    let in_m = parse_time_min(&in_val);
    let daftar_hk_rebuild = super::hari_khusus::baca_daftar_hari_khusus(transaction);
    let adalah_siswa_rebuild = super::hari_khusus::cek_personil_siswa(transaction, id_karyawan);
    let jam_pulang_khusus_rebuild = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
        tanggal,
        adalah_siswa_rebuild,
        &daftar_hk_rebuild,
    );
    let recalc = recalc_with_shift_rules(
        &rules,
        in_m,
        clock_duration(in_m, parse_time_min(&out_val)),
        jam_pulang_khusus_rebuild.as_deref(),
    );
    // Log Pulang yang dihapus tidak mengubah kapan karyawannya masuk, jadi
    // terlambat/datang awal yang sudah tercatat dipertahankan.
    let keep_entry = scan_log_kind == Some("Pulang") && !in_val.is_empty();
    let (late, early) = if keep_entry {
        (*existing_late, *existing_early)
    } else {
        (recalc.late_minutes, recalc.early_minutes)
    };
    let status_absen = if !in_val.is_empty() && !out_val.is_empty() {
        "Lengkap"
    } else if !in_val.is_empty() {
        "Belum Pulang"
    } else {
        "Perlu Verifikasi"
    };
    let sql = if matches!(removal, LogRemoval::Correction) {
        // Koreksinya sudah tidak ada, jadi barisnya tidak boleh terus
        // dilindungi sebagai `Koreksi Admin`. Cerminan `lib/attendance/rebuild-from-logs.ts`.
        "UPDATE absensi_harian SET jam_masuk = ?, jam_pulang = ?, status_kehadiran = 'Hadir', sumber = 'Scanner', status_absen = ?, update_terakhir = ?, menit_terlambat = ?, menit_datang_awal = ?, jam_kerja = ?, lembur = ?, jam_kerja_kurang = ? WHERE id_sesi = ?;"
    } else {
        "UPDATE absensi_harian SET jam_masuk = ?, jam_pulang = ?, status_absen = ?, update_terakhir = ?, menit_terlambat = ?, menit_datang_awal = ?, jam_kerja = ?, lembur = ?, jam_kerja_kurang = ? WHERE id_sesi = ?;"
    };
    transaction
        .execute(
            sql,
            params![
                in_val,
                out_val,
                status_absen,
                now,
                late,
                early,
                recalc.work_minutes,
                recalc.overtime_minutes,
                recalc.shortage_minutes,
                id_sesi
            ],
        )
        .map_err(|_| CommandError::internal())?;

    let att_val = attendance_json(transaction, id_sesi)?;
    sync::enqueue(
        transaction,
        client_id,
        "attendance",
        "update",
        id_sesi,
        &att_val,
        revision(transaction, "attendance", id_sesi),
    )?;
    Ok(())
}

fn rows_as_json(connection: &rusqlite::Connection, sql: &str) -> Result<Value, CommandError> {
    rows_as_json_dengan(connection, sql, [])
}

/// `rows_as_json` dengan nilai lewat placeholder, bukan dirangkai ke SQL (T-59).
fn rows_as_json_dengan<P: rusqlite::Params>(
    connection: &rusqlite::Connection,
    sql: &str,
    nilai: P,
) -> Result<Value, CommandError> {
    let mut statement = connection
        .prepare(sql)
        .map_err(|_| CommandError::internal())?;
    let rows = statement
        .query_map(nilai, |row| row.get::<_, String>(0))
        .map_err(|_| CommandError::internal())?;
    let values = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| CommandError::internal())?
        .into_iter()
        .map(|value| serde_json::from_str(&value).unwrap_or(Value::Null))
        .collect();
    Ok(Value::Array(values))
}

#[cfg(test)]
mod rows_as_json_dengan_tests {
    #[test]
    fn nilai_berkutip_tidak_mengubah_kueri() {
        let c = rusqlite::Connection::open_in_memory().expect("db");
        c.execute_batch(
            "CREATE TABLE t (tanggal TEXT, nama TEXT);
             INSERT INTO t VALUES ('2026-11-01', 'Budi'), ('2026-11-02', 'Ani');",
        )
        .expect("isi");
        let sql = "SELECT json_object('nama', nama) FROM t WHERE tanggal BETWEEN ?1 AND ?2 AND (?3 = '' OR nama LIKE '%' || ?3 || '%');";
        let semua = super::rows_as_json_dengan(&c, sql, rusqlite::params!["2026-11-01", "2026-11-02", ""]).expect("kueri");
        assert_eq!(semua.as_array().map(Vec::len), Some(2));
        let suntik = super::rows_as_json_dengan(&c, sql, rusqlite::params!["2026-11-01' OR '1'='1", "2026-11-02", "x' OR '1'='1"]).expect("kueri");
        assert_eq!(suntik.as_array().map(Vec::len), Some(0));
    }
}

pub fn list_corrections(state: &MobileState, filter: &Value) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let date = text(filter, "tanggal").trim();
    let employee = text(filter, "id_karyawan").trim();
    rows_as_json_dengan(
        &connection,
        r#"
      SELECT json_object(
        'id_koreksi', id_koreksi, 'id_referensi', id_referensi,
        'tanggal', tanggal, 'id_karyawan', id_karyawan, 'nama', nama,
        'divisi', divisi, 'jenis_koreksi', jenis_koreksi,
        'jam_koreksi', COALESCE(jam_koreksi, ''),
        'keterangan_admin', COALESCE(keterangan_admin, ''),
        'status_proses', status_proses, 'timestamp', timestamp,
        'kode_operator', kode_operator
      ) FROM koreksi_admin
      WHERE (?1 = '' OR tanggal = ?1)
        AND (?2 = '' OR id_karyawan = ?2)
      ORDER BY id_koreksi DESC
      LIMIT 500;
      "#,
        params![date, employee],
    )
}

/// Import berhasil sebelumnya yang isinya sama persis. Kembar dengan
/// `SQL_IMPORT_KEMBAR` di `src/lib/services/offline-import.ts`.
pub(crate) const SQL_IMPORT_KEMBAR: &str = "SELECT event_key FROM import_offline
  WHERE tanggal = ? AND id_unik = ? AND COALESCE(jam_masuk, '') = ?
    AND COALESCE(jam_pulang, '') = ? AND COALESCE(status_kehadiran, '') = ?
    AND status_proses = 'Sudah Diproses'
  ORDER BY id_import DESC LIMIT 1;";

pub fn list_imports(state: &MobileState, filter: &Value) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let date = text(filter, "tanggal").trim();
    let employee = text(filter, "id_karyawan").trim();
    let search = text(filter, "search").trim();
    let search_like = format!("%{search}%");
    rows_as_json_dengan(
        &connection,
        r#"
      SELECT json_object(
        'id_import', id_import, 'event_key', event_key,
        'timestamp_input', timestamp_input, 'tanggal', tanggal,
        'id_unik', id_unik, 'nama', COALESCE(nama, ''),
        'divisi', COALESCE(divisi, ''),
        'jam_masuk', COALESCE(jam_masuk, ''),
        'jam_pulang', COALESCE(jam_pulang, ''),
        'status_kehadiran', COALESCE(status_kehadiran, ''),
        'status_absen', COALESCE(status_absen, ''),
        'keterangan', COALESCE(keterangan, ''),
        'status_proses', status_proses,
        'diproses_pada', COALESCE(diproses_pada, ''),
        'pesan_error', COALESCE(pesan_error, ''),
        'kode_operator', COALESCE(kode_operator, '')
      ) FROM import_offline
      WHERE (?1 = '' OR tanggal = ?1)
        AND (?2 = '' OR id_unik = ?2)
        AND (?3 = '' OR id_unik LIKE ?4 OR nama LIKE ?4)
      ORDER BY id_import DESC
      LIMIT 500;
      "#,
        params![date, employee, search, search_like],
    )
}

fn attendance_json(transaction: &Transaction<'_>, session_id: &str) -> Result<Value, CommandError> {
    let value: String = transaction
        .query_row(
            r#"
      SELECT json_object(
        'tanggal', tanggal, 'id_karyawan', id_karyawan, 'nama', nama,
        'kelas_divisi', kelas_divisi, 'jam_masuk', COALESCE(jam_masuk, ''),
        'jam_pulang', COALESCE(jam_pulang, ''), 'status_kehadiran', status_kehadiran,
        'status_absen', status_absen, 'keterangan', COALESCE(keterangan, ''),
        'sumber', sumber, 'update_terakhir', update_terakhir,
        'menit_terlambat', menit_terlambat, 'menit_datang_awal', menit_datang_awal,
        'jam_kerja', jam_kerja, 'lembur', lembur, 'jam_kerja_kurang', jam_kerja_kurang,
        'id_shift', id_shift, 'bulan', bulan, 'tahun', tahun, 'id_sesi', id_sesi,
        'mode_tugas', mode_tugas, 'id_backup', COALESCE(id_backup, ''),
        'id_karyawan_asal', COALESCE(id_karyawan_asal, ''),
        'tanggal_tugas', COALESCE(tanggal_tugas, '')
      ) FROM absensi_harian WHERE id_sesi = ?;
      "#,
            [session_id],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    serde_json::from_str(&value).map_err(|_| CommandError::internal())
}

pub fn create_correction(
    state: &MobileState,
    draft: &Value,
    operator: &str,
) -> Result<Value, CommandError> {
    create_correction_as(
        state,
        draft,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn create_correction_as(
    state: &MobileState,
    draft: &Value,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let date_raw = text(draft, "tanggal");
    let date = normalize_date(&date_raw);
    let employee_key = text(draft, "id_karyawan");
    let correction_type = text(draft, "jenis_koreksi");
    let correction_time = text(draft, "jam_koreksi");
    validasi_koreksi(&date, employee_key, correction_type, correction_time, &hari_ini_wib())
        .map_err(|pesan| CommandError::new("OPERATIONAL_VALIDATION_FAILED", pesan))?;
    // Gateway mengirim angka; dulu hanya string yang terbaca, sehingga pilihan
    // shift di formulir tidak pernah sampai ke sini.
    let explicit_shift = draft
        .get("id_shift")
        .and_then(|value| {
            value
                .as_i64()
                .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
        })
        .filter(|id| *id > 0);
    let client_id = sync::ensure_client_id(state)?;
    let event_id = sync::new_event_id(&client_id, "correction", "create");
    let reference = format!(
        "KOR-{}-{}",
        date.replace('-', ""),
        event_id.get(4..16).unwrap_or(&event_id).to_uppercase()
    );
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;
    let employee = transaction
        .query_row(
            "SELECT id_unik, nama, divisi, id_shift FROM master_data WHERE id_unik = ? OR kode_karyawan = ? LIMIT 1;",
            params![employee_key, employee_key],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?, row.get::<_, i64>(3)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?
        .ok_or_else(|| CommandError::new("OPERATIONAL_NOT_FOUND", "Personil tidak ditemukan."))?;
    let (employee_id, name, division, normal_shift) = employee;
    reject_self_attendance_mutation(actor, &employee_id)?;

    if let Some(id) = explicit_shift {
        let ada: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM tbl_shift WHERE id_shift = ?);",
                [id],
                |row| row.get(0),
            )
            .map_err(|_| CommandError::internal())?;
        if !ada {
            return Err(CommandError::new(
                "OPERATIONAL_VALIDATION_FAILED",
                format!("Shift #{id} tidak ditemukan."),
            ));
        }
    }

    let backup: Option<(String, String, String, i64)> = transaction
        .query_row(
            "SELECT id_backup, id_karyawan_asal, id_karyawan_pengganti, id_shift_backup FROM backup_karyawan WHERE tanggal_tugas = ? AND status_tugas = 'Aktif' AND (id_karyawan_asal = ? OR id_karyawan_pengganti = ?) LIMIT 1;",
            params![date, employee_id, employee_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    if backup.as_ref().is_some_and(|b| b.1 == employee_id) {
        return Err(CommandError::new(
            "OPERATIONAL_CONFLICT",
            "Koreksi ditolak: Personil sedang digantikan oleh personil lain.",
        ));
    }

    let (mode, backup_id, original_id, shift_id, session_id) = if let Some(b) = backup {
        let backup_shift_id = b.3;
        let explicit_mode = text(draft, "mode_tugas");

        let (m, b_id, o_id, s_id) = if explicit_mode == "PENGGANTI"
            || explicit_shift == Some(backup_shift_id)
        {
            ("PENGGANTI".to_owned(), b.0, b.1, backup_shift_id)
        } else if explicit_mode == "NORMAL" || explicit_shift.is_some() {
            (
                "NORMAL".to_owned(),
                String::new(),
                String::new(),
                explicit_shift.unwrap_or(normal_shift),
            )
        } else {
            let backup_shift_cfg: Option<(String, String, i64, i64, i64, i64)> = transaction
                .query_row(
                    "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
                    [backup_shift_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                ).optional().unwrap_or(None);
            let normal_shift_cfg: Option<(String, String, i64, i64, i64, i64)> = transaction
                .query_row(
                    "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
                    [normal_shift],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                ).optional().unwrap_or(None);

            let is_in = matches!(
                correction_type,
                "Lupa Absen Masuk" | "Kendala Sistem - Jam Masuk" | "Terlambat"
            );
            let daftar_hk_kor = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
            let adalah_siswa_kor =
                super::hari_khusus::cek_personil_siswa(&transaction, &employee_id);
            let jpk_kor = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
                &date,
                adalah_siswa_kor,
                &daftar_hk_kor,
            );

            let matches_backup = backup_shift_cfg
                .as_ref()
                .map(|s| {
                    time_matches_shift_window(
                        correction_time,
                        &s.0,
                        &s.1,
                        is_in,
                        s.2,
                        s.3,
                        s.4,
                        s.5,
                        jpk_kor.as_deref(),
                    )
                })
                .unwrap_or(false);

            let matches_normal = normal_shift_cfg
                .as_ref()
                .map(|s| {
                    time_matches_shift_window(
                        correction_time,
                        &s.0,
                        &s.1,
                        is_in,
                        s.2,
                        s.3,
                        s.4,
                        s.5,
                        jpk_kor.as_deref(),
                    )
                })
                .unwrap_or(false);

            if matches_backup && !matches_normal {
                ("PENGGANTI".to_owned(), b.0, b.1, backup_shift_id)
            } else {
                (
                    "NORMAL".to_owned(),
                    String::new(),
                    String::new(),
                    normal_shift,
                )
            }
        };
        let s_id_str = if m == "PENGGANTI" {
            format!("{b_id}-PENGGANTI-{employee_id}")
        } else {
            format!("NORMAL-{}-{employee_id}-{s_id}", date.replace('-', ""))
        };
        (m, b_id, o_id, s_id, s_id_str)
    } else {
        let s_id = explicit_shift.unwrap_or(normal_shift);
        (
            "NORMAL".to_owned(),
            String::new(),
            String::new(),
            s_id,
            format!("NORMAL-{}-{employee_id}-{s_id}", date.replace('-', "")),
        )
    };

    let session_exists: bool = transaction
        .query_row(
            "SELECT 1 FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
            [&session_id],
            |_| Ok(true),
        )
        .optional()
        .unwrap_or(None)
        .unwrap_or(false);

    let is_checkout = matches!(
        correction_type,
        "Lupa Absen Pulang" | "Kendala Sistem - Jam Pulang"
    );

    let (mode, backup_id, original_id, mut shift_id, mut session_id, date) = if !session_exists {
        let unclosed: Option<(String, String, i64, String, String, String)> = transaction
            .query_row(
                "SELECT id_sesi, mode_tugas, id_shift, COALESCE(id_backup, ''), COALESCE(id_karyawan_asal, ''), tanggal FROM absensi_harian WHERE id_karyawan = ? AND tanggal = ? AND ((jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '')) OR ((jam_masuk IS NULL OR jam_masuk = '') AND jam_pulang != '')) LIMIT 1;",
                params![employee_id, &date],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()
            .map_err(|_| CommandError::internal())?;
        if let Some(u) = unclosed {
            (u.1, u.3, u.4, explicit_shift.unwrap_or(u.2), u.0, u.5)
        } else if is_checkout {
            let prev_date: String = transaction
                .query_row("SELECT date(?, '-1 day');", [&date], |row| row.get(0))
                .unwrap_or_else(|_| date.clone());
            let unclosed_yesterday: Option<(String, String, i64, String, String, String)> = transaction
                .query_row(
                    "SELECT id_sesi, mode_tugas, id_shift, COALESCE(id_backup, ''), COALESCE(id_karyawan_asal, ''), tanggal FROM absensi_harian WHERE id_karyawan = ? AND tanggal = ? AND jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '') LIMIT 1;",
                    params![employee_id, &prev_date],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;
            if let Some(uy) = unclosed_yesterday {
                (uy.1, uy.3, uy.4, explicit_shift.unwrap_or(uy.2), uy.0, uy.5)
            } else {
                (mode, backup_id, original_id, shift_id, session_id, date)
            }
        } else {
            (mode, backup_id, original_id, shift_id, session_id, date)
        }
    } else {
        (mode, backup_id, original_id, shift_id, session_id, date)
    };

    let to_minutes = |value: &str| {
        let clean = if value.contains(' ') {
            value.split(' ').nth(1).unwrap_or(value)
        } else if value.contains('T') {
            value.split('T').nth(1).unwrap_or(value)
        } else {
            value
        };
        clean
            .split(':')
            .filter_map(|part| part.parse::<i64>().ok())
            .take(2)
            .enumerate()
            .map(|(index, value)| if index == 0 { value * 60 } else { value })
            .sum::<i64>()
    };

    let is_in_check = matches!(
        correction_type,
        "Lupa Absen Masuk" | "Kendala Sistem - Jam Masuk" | "Terlambat"
    );
    let is_out_check = matches!(
        correction_type,
        "Lupa Absen Pulang" | "Kendala Sistem - Jam Pulang"
    );

    // (jam_masuk, jam_pulang, normal, istirahat, toleransi, batas_masuk,
    //  awal_absen, batas_pulang, offset_istirahat)
    let mut shift_config: (String, String, i64, i64, i64, i64, i64, i64, i64) = transaction
        .query_row(
            "SELECT jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, toleransi_masuk_menit, batas_masuk_menit, awal_absen_menit, batas_pulang_menit, offset_istirahat_mulai FROM tbl_shift WHERE id_shift = ?;",
            [shift_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get::<_, Option<i64>>(6)?.unwrap_or(120), row.get::<_, Option<i64>>(7)?.unwrap_or(240), row.get::<_, Option<i64>>(8)?.unwrap_or(240))),
        )
        .map_err(|_| CommandError::new("OPERATIONAL_NOT_FOUND", format!("Konfigurasi shift #{shift_id} tidak ditemukan.")))?;

    // Smart Shift Detection dijalankan SEBELUM INSERT absensi_harian supaya
    // id_shift dan id_sesi memakai shift hasil deteksi.
    let shift_awal_fleksibel =
        super::time_policy::is_flexible_shift(&shift_config.0, &shift_config.1, shift_config.2);
    if explicit_shift.is_none()
        && mode != "PENGGANTI"
        && (is_in_check || is_out_check)
        && !correction_time.is_empty()
        && !shift_awal_fleksibel
    {
        let user_time = to_minutes(correction_time);
        let daftar_hk_kor2 = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
        let adalah_siswa_kor2 =
            super::hari_khusus::cek_personil_siswa(&transaction, &employee_id);
        let jpk_kor2 = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
            &date,
            adalah_siswa_kor2,
            &daftar_hk_kor2,
        );
        let fits_current = if is_in_check {
            let shift_in = to_minutes(&shift_config.0);
            let mut diff = user_time - shift_in;
            if diff < -720 {
                diff += 1440;
            }
            if diff > 720 {
                diff -= 1440;
            }
            super::time_policy::is_within_correction_entry_range(
                diff,
                shift_config.6,
                shift_config.5,
                shift_config.4,
                &shift_config.0,
                &shift_config.1,
            )
        } else {
            let shift_in = to_minutes(&shift_config.0);
            let shift_out = to_minutes(&shift_config.1);
            let eff_out = jpk_kor2
                .as_deref()
                .map(to_minutes)
                .filter(|&eff| shift_out > shift_in && eff > shift_in && eff < shift_out)
                .unwrap_or(shift_out);
            let mut diff_start = user_time - eff_out;
            if diff_start < -720 {
                diff_start += 1440;
            }
            if diff_start > 720 {
                diff_start -= 1440;
            }
            let mut diff_end = user_time - shift_out;
            if diff_end < -720 {
                diff_end += 1440;
            }
            if diff_end > 720 {
                diff_end -= 1440;
            }
            diff_start >= -120 && diff_end <= shift_config.7
        };

        if !fits_current {
            let mut stmt = transaction
                .prepare("SELECT id_shift, jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, toleransi_masuk_menit, batas_masuk_menit, awal_absen_menit, batas_pulang_menit, offset_istirahat_mulai FROM tbl_shift ORDER BY id_shift ASC;")
                .map_err(|_| CommandError::internal())?;
            let shifts = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, i64>(4)?,
                        r.get::<_, i64>(5)?,
                        r.get::<_, i64>(6)?,
                        r.get::<_, Option<i64>>(7)?.unwrap_or(120),
                        r.get::<_, Option<i64>>(8)?.unwrap_or(240),
                        r.get::<_, Option<i64>>(9)?.unwrap_or(240),
                    ))
                })
                .map_err(|_| CommandError::internal())?;

            for s_res in shifts {
                if let Ok(s) = s_res {
                    if super::time_policy::is_flexible_shift(&s.1, &s.2, s.3) {
                        continue;
                    }
                    let s_in = to_minutes(&s.1);
                    let s_out = to_minutes(&s.2);
                    let fits = if is_in_check {
                        let mut diff = user_time - s_in;
                        if diff < -720 {
                            diff += 1440;
                        }
                        if diff > 720 {
                            diff -= 1440;
                        }
                        super::time_policy::is_within_correction_entry_range(
                            diff, s.7, s.6, s.5, &s.1, &s.2,
                        )
                    } else {
                        let mut diff = user_time - s_out;
                        if diff < -720 {
                            diff += 1440;
                        }
                        if diff > 720 {
                            diff -= 1440;
                        }
                        diff >= -120 && diff <= s.8
                    };
                    if fits {
                        shift_id = s.0;
                        shift_config = (s.1, s.2, s.3, s.4, s.5, s.6, s.7, s.8, s.9);
                        session_id = format!("NORMAL-{}-{employee_id}-{shift_id}", date.replace('-', ""));
                        break;
                    }
                }
            }
        }
    }

    let previous_update: Option<String> = transaction
        .query_row(
            "SELECT update_terakhir FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
            [&session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let (now, year, month): (String, i64, i64) = transaction.query_row(
        "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours'), CAST(substr(?,1,4) AS INTEGER), CAST(substr(?,6,2) AS INTEGER);",
        params![&date, &date], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    ).map_err(|_| CommandError::internal())?;
    let months = [
        "Januari",
        "Februari",
        "Maret",
        "April",
        "Mei",
        "Juni",
        "Juli",
        "Agustus",
        "September",
        "Oktober",
        "November",
        "Desember",
    ];
    let month_name = months
        .get(month.saturating_sub(1) as usize)
        .unwrap_or(&"Januari");
    transaction
        .execute(
            r#"
      INSERT INTO absensi_harian (
        id_absensi, tanggal, id_karyawan, nama, kelas_divisi, jam_masuk,
        jam_pulang, status_kehadiran, status_absen, keterangan, sumber,
        update_terakhir, id_shift, bulan, tahun, id_sesi, mode_tugas,
        id_backup, id_karyawan_asal, tanggal_tugas
      ) VALUES (?, ?, ?, ?, ?, '', '', '', '', '-', 'Koreksi Admin', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_sesi) DO NOTHING;
      "#,
            params![
                sync::new_local_id(),
                &date,
                employee_id,
                name,
                division,
                now,
                shift_id,
                month_name,
                year,
                session_id,
                mode,
                backup_id,
                original_id,
                if mode == "PENGGANTI" { &date } else { "" }
            ],
        )
        .map_err(|_| CommandError::internal())?;
    let note = if text(draft, "keterangan_admin").is_empty() {
        correction_type
    } else {
        text(draft, "keterangan_admin")
    };
    let mut late = 0_i64;
    let mut early = 0_i64;
    let scan_kind;

    let clean_time = |value: &str| -> String {
        if value.contains(' ') {
            value.split(' ').nth(1).unwrap_or(value).to_owned()
        } else if value.contains('T') {
            value.split('T').nth(1).unwrap_or(value).to_owned()
        } else {
            value.to_owned()
        }
    };

    // shift_config bisa berganti akibat Smart Shift Detection di atas, jadi
    // status fleksibel dihitung ulang dari shift yang benar-benar dipakai.
    let shift_fleksibel =
        super::time_policy::is_flexible_shift(&shift_config.0, &shift_config.1, shift_config.2);

    if matches!(correction_type, "Sakit" | "Izin" | "Dispen" | "Alfa") {
        scan_kind = correction_type;
        transaction.execute(
            "UPDATE absensi_harian SET jam_masuk = '', jam_pulang = '', status_kehadiran = ?, status_absen = 'Tidak Hadir', keterangan = ?, sumber = 'Koreksi Admin', update_terakhir = ?, menit_terlambat = 0, menit_datang_awal = 0, jam_kerja = 0, lembur = 0, jam_kerja_kurang = 0 WHERE id_sesi = ?;",
            params![correction_type, note, now, session_id],
        ).map_err(|_| CommandError::internal())?;
    } else {
        if is_in_check && !shift_fleksibel {
            let user_in = to_minutes(correction_time);
            let shift_in = to_minutes(&shift_config.0);
            let mut diff = user_in - shift_in;
            if diff < -720 {
                diff += 1440;
            }
            if diff > 720 {
                diff -= 1440;
            }
            if !super::time_policy::is_within_correction_entry_range(
                diff,
                shift_config.6,
                shift_config.5,
                shift_config.4,
                &shift_config.0,
                &shift_config.1,
            ) {
                return Err(CommandError::new(
                    "OPERATIONAL_VALIDATION_FAILED",
                    format!(
                        "Jam masuk ({correction_time}) di luar rentang jadwal Shift {shift_id} (Jam Masuk: {}).",
                        shift_config.0
                    ),
                ));
            }
        } else if is_out_check && !shift_fleksibel {
            let user_out = to_minutes(correction_time);
            let shift_out = to_minutes(&shift_config.1);
            let mut diff = user_out - shift_out;
            if diff < -720 {
                diff += 1440;
            }
            if diff > 720 {
                diff -= 1440;
            }
            if diff < -120 || diff > shift_config.7 {
                return Err(CommandError::new(
                    "OPERATIONAL_VALIDATION_FAILED",
                    format!(
                        "Jam pulang ({correction_time}) di luar rentang jadwal Shift {shift_id} (Jam Pulang: {}).",
                        shift_config.1
                    ),
                ));
            }
        }

        let (current_in, current_out, current_late, current_early): (String, String, i64, i64) = transaction
            .query_row(
                "SELECT COALESCE(jam_masuk, ''), COALESCE(jam_pulang, ''), COALESCE(menit_terlambat, 0), COALESCE(menit_datang_awal, 0) FROM absensi_harian WHERE id_sesi = ?;",
                [&session_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap_or_default();

        let shift_start_min = to_minutes(&shift_config.0);
        let shift_end_min = to_minutes(&shift_config.1);
        let is_overnight_shift = shift_end_min < shift_start_min;

        let next_date: String = transaction
            .query_row("SELECT date(?, '+1 day');", [&date], |row| row.get(0))
            .unwrap_or_else(|_| date.clone());

        let check_in = if matches!(
            correction_type,
            "Lupa Absen Masuk" | "Kendala Sistem - Jam Masuk" | "Terlambat"
        ) {
            scan_kind = "Masuk";
            if correction_time.len() == 5 {
                format!("{date} {correction_time}:00")
            } else {
                format!("{date} {correction_time}")
            }
        } else {
            scan_kind = "Pulang";
            current_in.clone()
        };

        let check_out = if matches!(
            correction_type,
            "Lupa Absen Pulang" | "Kendala Sistem - Jam Pulang"
        ) {
            let out_time_min = to_minutes(correction_time);
            let in_time_min = if !check_in.is_empty() {
                Some(to_minutes(&clean_time(&check_in)))
            } else {
                None
            };
            let is_cross_day = match in_time_min {
                Some(in_min) => out_time_min < in_min,
                None => is_overnight_shift && out_time_min < shift_start_min,
            };
            let target_date = if is_cross_day { &next_date } else { &date };
            if correction_time.len() == 5 {
                format!("{target_date} {correction_time}:00")
            } else {
                format!("{target_date} {correction_time}")
            }
        } else if !current_out.is_empty() {
            let out_time_min = to_minutes(&clean_time(&current_out));
            let in_time_min = if !check_in.is_empty() {
                Some(to_minutes(&clean_time(&check_in)))
            } else {
                None
            };
            let is_cross_day = match in_time_min {
                Some(in_min) => out_time_min < in_min,
                None => is_overnight_shift && out_time_min < shift_start_min,
            };
            let target_date = if is_cross_day { &next_date } else { &date };
            let raw_time = clean_time(&current_out);
            format!("{target_date} {raw_time}")
        } else {
            String::new()
        };

        let has_check_in = !check_in.is_empty();
        let has_check_out = !check_out.is_empty();

        let mut duration = None;
        if has_check_in && has_check_out {
            let in_min = to_minutes(&clean_time(&check_in));
            let out_min = to_minutes(&clean_time(&check_out));
            let total_presence = if out_min < in_min || is_overnight_shift {
                if out_min < in_min {
                    (out_min + 1440) - in_min
                } else if check_out.starts_with(&next_date)
                    && check_in.starts_with(&date)
                    && next_date != date
                {
                    (out_min + 1440) - in_min
                } else {
                    out_min - in_min
                }
            } else {
                (out_min - in_min).max(0)
            };
            duration = Some(total_presence.max(0));
        }

        let daftar_hk_kor3 = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
        let adalah_siswa_kor3 =
            super::hari_khusus::cek_personil_siswa(&transaction, &employee_id);
        let jpk_kor3 = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
            &date,
            adalah_siswa_kor3,
            &daftar_hk_kor3,
        );
        let mut kor_clock_rules = super::time_policy::ClockRules {
            start: &shift_config.0,
            end: &shift_config.1,
            normal_work_minutes: shift_config.2,
            min_work_minutes: None,
            break_minutes: shift_config.3,
            break_offset_minutes: shift_config.8,
        };
        kor_clock_rules.min_work_minutes =
            super::time_policy::apply_special_checkout_to_clock_rules(
                &kor_clock_rules,
                jpk_kor3.as_deref(),
            );
        let recalc = super::time_policy::recalculate_from_clock(
            has_check_in.then(|| to_minutes(&clean_time(&check_in))),
            duration,
            &kor_clock_rules,
        );
        if scan_kind == "Pulang" {
            // Koreksi jam pulang tidak mengubah kapan karyawannya masuk.
            late = if has_check_in { current_late } else { 0 };
            early = if has_check_in { current_early } else { 0 };
        } else {
            late = recalc.late_minutes;
            early = recalc.early_minutes;
        }
        let worked = recalc.work_minutes;
        let overtime = recalc.overtime_minutes;
        let shortage = recalc.shortage_minutes;

        let record_status = if has_check_in && has_check_out {
            "Lengkap"
        } else if has_check_in {
            "Belum Pulang"
        } else {
            "Perlu Verifikasi"
        };

        transaction.execute(
            "UPDATE absensi_harian SET jam_masuk = ?, jam_pulang = ?, status_kehadiran = 'Hadir', status_absen = ?, keterangan = ?, sumber = 'Koreksi Admin', update_terakhir = ?, menit_terlambat = ?, menit_datang_awal = ?, jam_kerja = ?, lembur = ?, jam_kerja_kurang = ? WHERE id_sesi = ?;",
            params![check_in, check_out, record_status, note, now, late, early, worked, overtime, shortage, session_id],
        ).map_err(|_| CommandError::internal())?;
    }

    let correction_id = sync::new_local_id();
    transaction.execute(
        "INSERT INTO koreksi_admin (id_koreksi, id_referensi, tanggal, id_karyawan, nama, divisi, jenis_koreksi, jam_koreksi, keterangan_admin, status_proses, timestamp, kode_operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sudah Diproses', ?, ?);",
        params![correction_id, reference, &date, employee_id, name, division, correction_type, correction_time, note, now, operator],
    ).map_err(|_| CommandError::internal())?;
    let log_late = if scan_kind == "Masuk" { late } else { 0 };
    let log_early = if scan_kind == "Masuk" { early } else { 0 };
    let log_jam_scan = if correction_time.is_empty() {
        "00:00:00".to_owned()
    } else if correction_time.len() == 5 {
        format!("{correction_time}:00")
    } else {
        correction_time.to_owned()
    };
    let log = json!({
        "timestamp_scan": now, "tanggal_kerja": &date,
        "jam_scan": &log_jam_scan,
        "id_karyawan": employee_id, "nama": name, "divisi": division,
        "jenis_scan": scan_kind, "status_proses": "Berhasil",
        "sumber_data": "Koreksi Admin", "catatan_sistem": format!("Koreksi Admin - {correction_type}"),
        "keterangan": note, "menit_terlambat": log_late, "menit_datang_awal": log_early,
        "id_referensi": if mode == "PENGGANTI" { &backup_id } else { &reference }, "kode_operator": operator,
    });
    transaction.execute(
        "DELETE FROM log_scan WHERE tanggal_kerja = ? AND id_karyawan = ? AND jenis_scan = ? AND sumber_data = 'Koreksi Admin' AND COALESCE(id_referensi, '') = ?;",
        params![&date, employee_id, &scan_kind, if mode == "PENGGANTI" { &backup_id } else { &reference }],
    ).map_err(|_| CommandError::internal())?;
    let local_log_id = sync::new_local_id();
    transaction.execute(
        "INSERT INTO log_scan (id_log, timestamp_scan, tanggal_kerja, jam_scan, id_karyawan, nama, divisi, jenis_scan, status_proses, sumber_data, catatan_sistem, keterangan, menit_terlambat, menit_datang_awal, id_referensi, kode_operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Berhasil', 'Koreksi Admin', ?, ?, ?, ?, ?, ?);",
        params![local_log_id, text(&log, "timestamp_scan"), &date, text(&log, "jam_scan"), employee_id, name, division, scan_kind, text(&log, "catatan_sistem"), note, log_late, log_early, if mode == "PENGGANTI" { &backup_id } else { &reference }, operator],
    ).map_err(|_| CommandError::internal())?;

    let attendance = attendance_json(&transaction, &session_id)?;
    let correction = json!({
        "id_referensi": reference, "tanggal": &date, "id_karyawan": employee_id,
        "nama": name, "divisi": division, "jenis_koreksi": correction_type,
        "jam_koreksi": correction_time, "keterangan_admin": note,
        "status_proses": "Sudah Diproses", "timestamp": now, "kode_operator": operator,
    });

    sync::enqueue(
        &transaction,
        &client_id,
        "correction",
        "create",
        &reference,
        &json!({ "correction": correction, "attendance": attendance, "attendanceBaseUpdatedAt": previous_update, "log": log }),
        None,
    )?;

    // Beri tahu wali bila yang dikoreksi adalah seorang siswa.
    //
    // Sebuah koreksi berarti kehadiran hari itu tidak tercatat sebagaimana
    // mestinya, dan itulah yang perlu diketahui wali — bukan sekadar hasil
    // akhirnya. Guru dan pegawai tidak tersentuh: `queue_wali_notification_tx`
    // hanya meloloskan personil yang siswa.
    //
    // `status_kehadiran` ikut ke dalam kunci deduplikasi supaya koreksi ulang
    // dengan hasil yang SAMA tidak mengirim dua kali, sementara koreksi yang
    // MENGUBAH hasilnya tetap mengirim lagi. Tanpa itu, wali yang terlanjur
    // diberi tahu "Hadir" tidak akan pernah tahu saat admin memperbaikinya.
    let status_akhir = text(&attendance, "status_kehadiran");
    let _ = super::wa_notification::queue_wali_notification_tx(
        &transaction,
        &client_id,
        "koreksi_admin",
        &employee_id,
        &format!("koreksi_admin:{session_id}:{status_akhir}"),
        |wali| {
            wali.isian(vec![
                ("tanggal", date.to_string()),
                (
                    "status",
                    if status_akhir.is_empty() { "-" } else { status_akhir }.to_string(),
                ),
                (
                    "keterangan",
                    if note.is_empty() { correction_type } else { note }.to_string(),
                ),
            ])
        },
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(
        json!({ "sukses": true, "pesan": format!("Koreksi admin '{correction_type}' untuk {name} ({employee_id}) berhasil diproses."), "id_referensi": reference }),
    )
}

pub fn list_backups(state: &MobileState, filter: &Value) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let date = text(filter, "tanggal").trim();
    let status = text(filter, "status_tugas").trim();
    rows_as_json_dengan(
        &connection,
        r#"
      SELECT json_object(
        'id_backup', id_backup, 'tanggal_tugas', tanggal_tugas,
        'id_karyawan_asal', id_karyawan_asal, 'nama_karyawan_asal', nama_karyawan_asal,
        'divisi_asal', divisi_asal, 'id_shift_asal', id_shift_asal,
        'id_karyawan_pengganti', id_karyawan_pengganti,
        'nama_karyawan_pengganti', nama_karyawan_pengganti,
        'divisi_pengganti', divisi_pengganti,
        'id_shift_normal_pengganti', id_shift_normal_pengganti,
        'id_shift_backup', id_shift_backup, 'alasan_backup', COALESCE(alasan_backup, ''),
        'status_tugas', status_tugas, 'kode_operator', kode_operator,
        'waktu_input', waktu_input, 'catatan', COALESCE(catatan, ''),
        'waktu_dibatalkan', COALESCE(waktu_dibatalkan, ''),
        'operator_pembatalan', COALESCE(operator_pembatalan, '')
      ) FROM backup_karyawan WHERE (?1 = '' OR tanggal_tugas = ?1)
        AND (?2 = '' OR status_tugas = ?2) ORDER BY waktu_input DESC
      LIMIT 500;
    "#,
        params![date, status],
    )
}

/// Selaraskan `master_data.status_backup` dengan penugasan backup yang aktif.
///
/// Kolom ini dibaca filter "Karyawan Utama / Backup" di layar Karyawan, tetapi
/// sebelumnya tidak pernah ditulis sama sekali — sehingga filternya tidak
/// pernah cocok dan tampak mati di Desktop maupun Mobile.
fn selaraskan_status_backup(
    transaction: &Transaction<'_>,
    client_id: &str,
    employee_id: &str,
) -> Result<(), CommandError> {
    let changed = transaction
        .execute(
            r#"
        UPDATE master_data
        SET status_backup = CASE
            WHEN EXISTS(
                SELECT 1 FROM backup_karyawan
                WHERE id_karyawan_pengganti = ?1
                  AND status_tugas = 'Aktif'
                  AND tanggal_tugas >= date('now', '+7 hours')
            ) THEN 'BACKUP' ELSE 'NORMAL' END
        WHERE id_unik = ?1
          AND COALESCE(status_backup, 'NORMAL') <> CASE
            WHEN EXISTS(
                SELECT 1 FROM backup_karyawan
                WHERE id_karyawan_pengganti = ?1
                  AND status_tugas = 'Aktif'
                  AND tanggal_tugas >= date('now', '+7 hours')
            ) THEN 'BACKUP' ELSE 'NORMAL' END;
        "#,
            params![employee_id],
        )
        .map_err(|_| CommandError::internal())?;
    if changed == 0 {
        return Ok(());
    }
    sync::enqueue_employee_snapshot(transaction, client_id, employee_id)
}

pub fn create_backup(
    state: &MobileState,
    draft: &Value,
    operator: &str,
) -> Result<Value, CommandError> {
    let date_raw = text(draft, "tanggal_tugas");
    let date = normalize_date(&date_raw);
    let original_key = text(draft, "id_karyawan_asal");
    let replacement_key = text(draft, "id_karyawan_pengganti");
    let backup_shift = draft
        .get("id_shift_backup")
        .and_then(Value::as_i64)
        .unwrap_or_default();
    if !super::inventory::is_valid_date(&date)
        || original_key.is_empty()
        || replacement_key.is_empty()
        || backup_shift == 0
    {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Data penugasan backup tidak valid.",
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let event_id = sync::new_event_id(&client_id, "backup", "create");
    let id = format!(
        "BCK-{}-{}",
        date.replace('-', ""),
        event_id.get(4..14).unwrap_or(&event_id).to_uppercase()
    );
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;
    let employee = |key: &str| -> Result<(String, String, String, i64), CommandError> {
        transaction.query_row(
            "SELECT id_unik, nama, divisi, id_shift FROM master_data WHERE (id_unik = ? OR kode_karyawan = ?) AND status_aktif = 'Aktif' LIMIT 1;",
            params![key, key], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        ).optional().map_err(|_| CommandError::internal())?.ok_or_else(|| CommandError::new("OPERATIONAL_NOT_FOUND", "Personil tidak ditemukan atau nonaktif."))
    };
    let original = employee(original_key)?;
    let replacement = employee(replacement_key)?;
    if original.0 == replacement.0 {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Personil asal dan pengganti tidak boleh sama.",
        ));
    }
    let shift_ada: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM tbl_shift WHERE id_shift = ?);",
            [backup_shift],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    if !shift_ada {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Gagal: Shift backup tidak ditemukan.",
        ));
    }
    // Cermin `SQL_BENTROK_BACKUP` di services/backup.ts, pesan dan urutannya sama.
    let bentrok: Option<(String, String)> = transaction
        .query_row(
            SQL_BENTROK_BACKUP,
            params![date, original.0, replacement.0],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    if let Some((id_bentrok, asal_bentrok)) = bentrok {
        let pesan = if asal_bentrok == original.0 {
            format!(
                "Gagal: Sudah ada penugasan backup aktif untuk '{}' pada tanggal {date}. (ID: {id_bentrok})",
                original.1
            )
        } else if asal_bentrok == replacement.0 {
            format!(
                "Gagal: Personil pengganti '{}' sendiri sedang digantikan pada tanggal {date}. (ID: {id_bentrok})",
                replacement.1
            )
        } else {
            format!(
                "Gagal: '{}' sudah menjadi pengganti di penugasan lain pada tanggal {date}. (ID: {id_bentrok})",
                replacement.1
            )
        };
        return Err(CommandError::new("OPERATIONAL_CONFLICT", pesan));
    }
    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    let reason = if text(draft, "alasan_backup").is_empty() {
        "Penggantian Shift"
    } else {
        text(draft, "alasan_backup")
    };
    let backup = json!({
        "id_backup": id, "tanggal_tugas": date,
        "id_karyawan_asal": original.0, "nama_karyawan_asal": original.1,
        "divisi_asal": original.2, "id_shift_asal": original.3,
        "id_karyawan_pengganti": replacement.0, "nama_karyawan_pengganti": replacement.1,
        "divisi_pengganti": replacement.2, "id_shift_normal_pengganti": replacement.3,
        "id_shift_backup": backup_shift, "alasan_backup": reason, "status_tugas": "Aktif",
        "kode_operator": operator, "waktu_input": now, "catatan": text(draft, "catatan"),
        "waktu_dibatalkan": "", "operator_pembatalan": "",
    });
    transaction.execute(
        "INSERT INTO backup_karyawan (id_backup, tanggal_tugas, id_karyawan_asal, nama_karyawan_asal, divisi_asal, id_shift_asal, id_karyawan_pengganti, nama_karyawan_pengganti, divisi_pengganti, id_shift_normal_pengganti, id_shift_backup, alasan_backup, status_tugas, kode_operator, waktu_input, catatan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', ?, ?, ?);",
        params![id, date, original.0, original.1, original.2, original.3, replacement.0, replacement.1, replacement.2, replacement.3, backup_shift, reason, operator, now, text(draft, "catatan")],
    ).map_err(|_| CommandError::new("OPERATIONAL_CONFLICT", "Penugasan backup tidak dapat disimpan."))?;
    sync::enqueue(
        &transaction,
        &client_id,
        "backup",
        "create",
        &id,
        &json!({ "backup": backup }),
        None,
    )?;
    selaraskan_status_backup(&transaction, &client_id, &replacement.0)?;
    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(
        json!({ "sukses": true, "pesan": format!("Penugasan backup {} menggantikan {} berhasil dibuat.", replacement.1, original.1), "id_backup": id }),
    )
}

pub fn cancel_backup(
    state: &MobileState,
    id: &str,
    operator: &str,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;
    let current_revision = revision(&transaction, "backup", id);
    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    // Pengganti dibaca SEBELUM dibatalkan, karena setelahnya baris tidak lagi
    // berstatus Aktif dan tidak bisa ditemukan lewat filter yang sama.
    let pengganti: Option<String> = transaction
        .query_row(
            "SELECT id_karyawan_pengganti FROM backup_karyawan WHERE id_backup = ? AND status_tugas = 'Aktif' LIMIT 1;",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let changed = transaction.execute(
        "UPDATE backup_karyawan SET status_tugas = 'Dibatalkan', waktu_dibatalkan = ?, operator_pembatalan = ? WHERE id_backup = ? AND status_tugas = 'Aktif';",
        params![now, operator, id],
    ).map_err(|_| CommandError::internal())?;
    if changed == 0 {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Penugasan backup aktif tidak ditemukan.",
        ));
    }
    sync::enqueue(
        &transaction,
        &client_id,
        "backup",
        "cancel",
        id,
        &json!({ "id_backup": id, "waktu_dibatalkan": now, "operator_pembatalan": operator }),
        current_revision,
    )?;
    if let Some(pengganti) = pengganti.as_deref() {
        selaraskan_status_backup(&transaction, &client_id, pengganti)?;
    }
    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": format!("Penugasan backup '{id}' berhasil dibatalkan.") }))
}

pub fn delete_backup(
    state: &MobileState,
    id: &str,
    _operator: &str,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;
    let current_revision = revision(&transaction, "backup", id);

    // Pembatalan menyimpan jejak; hapus permanen hanya untuk penugasan yang
    // belum pernah dipakai, supaya `absensi_harian.id_backup` tidak menggantung.
    let dipakai: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM absensi_harian WHERE id_backup = ?);",
            params![id],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    if dipakai {
        return Err(CommandError::new(
            "OPERATIONAL_BACKUP_IN_USE",
            "Penugasan backup sudah dipakai absensi. Batalkan penugasannya, jangan dihapus.",
        ));
    }

    let pengganti: Option<String> = transaction
        .query_row(
            "SELECT id_karyawan_pengganti FROM backup_karyawan WHERE id_backup = ? LIMIT 1;",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let changed = transaction
        .execute("DELETE FROM backup_karyawan WHERE id_backup = ?;", params![id])
        .map_err(|_| CommandError::internal())?;
    if changed == 0 {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Penugasan backup tidak ditemukan.",
        ));
    }
    sync::enqueue(
        &transaction,
        &client_id,
        "backup",
        "delete",
        id,
        &json!({ "id_backup": id }),
        current_revision,
    )?;
    if let Some(pengganti) = pengganti.as_deref() {
        selaraskan_status_backup(&transaction, &client_id, pengganti)?;
    }
    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": format!("Penugasan backup '{id}' berhasil dihapus.") }))
}

pub fn import_offline(
    state: &MobileState,
    rows: &[Value],
    operator: &str,
) -> Result<Value, CommandError> {
    import_offline_as(
        state,
        rows,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn import_offline_as(
    state: &MobileState,
    rows: &[Value],
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    if rows.is_empty() || rows.len() > 500 {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Import harus berisi 1 sampai 500 baris.",
        ));
    }
    if !actor.is_superadmin {
        if let Some(own_id) = actor.id_karyawan.map(str::trim).filter(|s| !s.is_empty()) {
            let conn = storage::database(&state.data_dir)?;
            for row in rows {
                let emp_key = text(row, "id_unik");
                if emp_key.is_empty() {
                    continue;
                }
                if emp_key == own_id {
                    reject_self_attendance_mutation(actor, own_id)?;
                }
                let matched: Option<String> = conn
                    .query_row(
                        "SELECT id_unik FROM master_data WHERE (id_unik = ? OR kode_karyawan = ?) LIMIT 1;",
                        params![emp_key, emp_key],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|_| CommandError::internal())?;
                if let Some(resolved_id) = matched {
                    reject_self_attendance_mutation(actor, &resolved_id)?;
                }
            }
        }
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut results = Vec::new();
    // Lihat `MAX_WALI_NOTIFICATIONS_PER_IMPORT`: importnya berjalan penuh,
    // notifikasinya yang dibatasi.
    let mut notif_diantre: usize = 0;
    let mut notif_dibatasi = false;
    let hari_ini = hari_ini_wib();
    let jam_sekarang = jam_sekarang_wib();
    for row in rows {
        let date_raw = text(row, "tanggal");
        let date = normalize_date(&date_raw);
        let employee_key = text(row, "id_unik");
        let hadir = matches!(text(row, "status_kehadiran"), "" | "Hadir");
        // Hari bukan Hadir tidak punya jam: jam yang terbawa dari formulir
        // dulu tersimpan sebagai `jam_kerja` dan ikut digaji.
        let check_in_time = if hadir { text(row, "jam_masuk") } else { "" };
        let check_out_time = if hadir { text(row, "jam_pulang") } else { "" };
        let event_id = sync::new_event_id(&client_id, "offline-import", "row");
        let event_key = format!("IMP-{}", event_id.get(4..20).unwrap_or(&event_id).to_uppercase());
        let mut connection = storage::database(&state.data_dir)?;
        let transaction = connection
            .transaction()
            .map_err(|_| CommandError::internal())?;
        let process = (|| -> Result<Value, CommandError> {
            validasi_baris_import(
                &date,
                employee_key,
                text(row, "jam_masuk"),
                text(row, "jam_pulang"),
                text(row, "status_kehadiran"),
                text(row, "status_absen"),
                &hari_ini,
                &jam_sekarang,
            )
            .map_err(|pesan| CommandError::new("OPERATIONAL_VALIDATION_FAILED", pesan))?;
            let employee = transaction
                .query_row(
                    "SELECT id_unik, nama, divisi, id_shift FROM master_data WHERE (id_unik = ? OR kode_karyawan = ?) AND status_aktif = 'Aktif' LIMIT 1;",
                    params![employee_key, employee_key],
                    |result| Ok((result.get::<_, String>(0)?, result.get::<_, String>(1)?, result.get::<_, String>(2)?, result.get::<_, i64>(3)?)),
                )
                .optional()
                .map_err(|_| CommandError::internal())?
                .ok_or_else(|| CommandError::new("OPERATIONAL_NOT_FOUND", "Personil tidak ditemukan atau nonaktif."))?;
            let (id, default_name, default_division, normal_shift) = employee;
            let name = if text(row, "nama").is_empty() {
                default_name
            } else {
                text(row, "nama").to_owned()
            };
            let division = if text(row, "divisi").is_empty() {
                default_division
            } else {
                text(row, "divisi").to_owned()
            };
            let backup: Option<(String, String, String, i64)> = transaction
                .query_row(
                    "SELECT id_backup, id_karyawan_asal, id_karyawan_pengganti, id_shift_backup FROM backup_karyawan WHERE tanggal_tugas = ? AND status_tugas = 'Aktif' AND (id_karyawan_asal = ? OR id_karyawan_pengganti = ?) LIMIT 1;",
                    params![&date, id, id],
                    |result| Ok((result.get::<_, String>(0)?, result.get::<_, String>(1)?, result.get::<_, String>(2)?, result.get::<_, i64>(3)?)),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;

            if backup.as_ref().is_some_and(|value| value.1 == id) {
                return Err(CommandError::new(
                    "OPERATIONAL_CONFLICT",
                    "Import ditolak karena karyawan sedang digantikan.",
                ));
            }

            let (mode, backup_id, original_id, shift_id, session_id) = if let Some(b) = backup {
                let backup_shift_id = b.3;
                let explicit_shift = text(row, "id_shift").parse::<i64>().ok();
                let explicit_mode = text(row, "mode_tugas");

                let (m, b_id, o_id, s_id) = if explicit_mode == "PENGGANTI"
                    || explicit_shift == Some(backup_shift_id)
                {
                    ("PENGGANTI".to_owned(), b.0, b.1, backup_shift_id)
                } else if explicit_mode == "NORMAL" || explicit_shift == Some(normal_shift) {
                    (
                        "NORMAL".to_owned(),
                        String::new(),
                        String::new(),
                        normal_shift,
                    )
                } else {
                    let backup_shift_cfg: Option<(String, String, i64, i64, i64, i64)> = transaction
                        .query_row(
                            "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
                            [backup_shift_id],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                        ).optional().unwrap_or(None);
                    let normal_shift_cfg: Option<(String, String, i64, i64, i64, i64)> = transaction
                        .query_row(
                            "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
                            [normal_shift],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                        ).optional().unwrap_or(None);

                    let check_time = if !check_in_time.is_empty() {
                        &check_in_time
                    } else {
                        &check_out_time
                    };
                    let is_in = !check_in_time.is_empty();
                    let daftar_hk_imp = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
                    let adalah_siswa_imp = super::hari_khusus::cek_personil_siswa(&transaction, &id);
                    let jpk_imp = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
                        &date,
                        adalah_siswa_imp,
                        &daftar_hk_imp,
                    );

                    let matches_backup = backup_shift_cfg
                        .as_ref()
                        .map(|s| {
                            time_matches_shift_window(
                                check_time,
                                &s.0,
                                &s.1,
                                is_in,
                                s.2,
                                s.3,
                                s.4,
                                s.5,
                                jpk_imp.as_deref(),
                            )
                        })
                        .unwrap_or(false);

                    let matches_normal = normal_shift_cfg
                        .as_ref()
                        .map(|s| {
                            time_matches_shift_window(
                                check_time,
                                &s.0,
                                &s.1,
                                is_in,
                                s.2,
                                s.3,
                                s.4,
                                s.5,
                                jpk_imp.as_deref(),
                            )
                        })
                        .unwrap_or(false);

                    if matches_backup && !matches_normal {
                        ("PENGGANTI".to_owned(), b.0, b.1, backup_shift_id)
                    } else {
                        (
                            "NORMAL".to_owned(),
                            String::new(),
                            String::new(),
                            normal_shift,
                        )
                    }
                };
                let s_id_str = if m == "PENGGANTI" {
                    format!("{b_id}-PENGGANTI-{id}")
                } else {
                    format!("NORMAL-{}-{id}-{s_id}", date.replace('-', ""))
                };
                (m, b_id, o_id, s_id, s_id_str)
            } else {
                (
                    "NORMAL".to_owned(),
                    String::new(),
                    String::new(),
                    normal_shift,
                    format!("NORMAL-{}-{id}-{normal_shift}", date.replace('-', "")),
                )
            };

            let existing_row: Option<(String, String, i64, String, String, Option<String>, Option<String>)> = transaction
                .query_row(
                    "SELECT id_sesi, mode_tugas, id_shift, COALESCE(id_backup, ''), COALESCE(id_karyawan_asal, ''), jam_masuk, jam_pulang FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
                    [&session_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;

            let is_checkout_only = check_in_time.is_empty() && !check_out_time.is_empty();
            let (mode, backup_id, original_id, shift_id, session_id, existing_row, date) =
                if existing_row.is_none()
                    && (is_checkout_only
                        || (!check_in_time.is_empty() && check_out_time.is_empty()))
                {
                    let unclosed: Option<(String, String, i64, String, String, Option<String>, Option<String>, String)> = transaction
                    .query_row(
                        "SELECT id_sesi, mode_tugas, id_shift, COALESCE(id_backup, ''), COALESCE(id_karyawan_asal, ''), jam_masuk, jam_pulang, tanggal FROM absensi_harian WHERE id_karyawan = ? AND tanggal = ? AND ((jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '')) OR ((jam_masuk IS NULL OR jam_masuk = '') AND jam_pulang != '')) LIMIT 1;",
                        params![id, &date],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
                    )
                    .optional()
                    .map_err(|_| CommandError::internal())?;
                    if let Some(ref u) = unclosed {
                        (
                            u.1.clone(),
                            u.3.clone(),
                            u.4.clone(),
                            u.2,
                            u.0.clone(),
                            Some((
                                u.0.clone(),
                                u.1.clone(),
                                u.2,
                                u.3.clone(),
                                u.4.clone(),
                                u.5.clone(),
                                u.6.clone(),
                            )),
                            u.7.clone(),
                        )
                    } else if is_checkout_only {
                        let prev_date: String = transaction
                            .query_row("SELECT date(?, '-1 day');", [&date], |row| row.get(0))
                            .unwrap_or_else(|_| date.clone());
                        let unclosed_yesterday: Option<(String, String, i64, String, String, Option<String>, Option<String>, String)> = transaction
                        .query_row(
                            "SELECT id_sesi, mode_tugas, id_shift, COALESCE(id_backup, ''), COALESCE(id_karyawan_asal, ''), jam_masuk, jam_pulang, tanggal FROM absensi_harian WHERE id_karyawan = ? AND tanggal = ? AND jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '') LIMIT 1;",
                            params![id, &prev_date],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
                        )
                        .optional()
                        .map_err(|_| CommandError::internal())?;
                        if let Some(ref uy) = unclosed_yesterday {
                            (
                                uy.1.clone(),
                                uy.3.clone(),
                                uy.4.clone(),
                                uy.2,
                                uy.0.clone(),
                                Some((
                                    uy.0.clone(),
                                    uy.1.clone(),
                                    uy.2,
                                    uy.3.clone(),
                                    uy.4.clone(),
                                    uy.5.clone(),
                                    uy.6.clone(),
                                )),
                                uy.7.clone(),
                            )
                        } else {
                            (
                                mode,
                                backup_id,
                                original_id,
                                shift_id,
                                session_id,
                                None,
                                date,
                            )
                        }
                    } else {
                        (
                            mode,
                            backup_id,
                            original_id,
                            shift_id,
                            session_id,
                            None,
                            date,
                        )
                    }
                } else {
                    (
                        mode,
                        backup_id,
                        original_id,
                        shift_id,
                        session_id,
                        existing_row,
                        date,
                    )
                };

            let previous = transaction
                .query_row(
                    "SELECT update_terakhir, sumber FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
                    [&session_id],
                    |result| Ok((result.get::<_, String>(0)?, result.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;
            if previous
                .as_ref()
                .is_some_and(|value| value.1 == "Koreksi Admin")
            {
                return Err(CommandError::new(
                    "OPERATIONAL_CONFLICT",
                    "Data sudah dikoreksi admin; import tidak boleh menimpa.",
                ));
            }
            let now: String = transaction
                .query_row(
                    "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
                    [],
                    |result| result.get(0),
                )
                .map_err(|_| CommandError::internal())?;

            let existing_in = existing_row
                .as_ref()
                .and_then(|r| r.5.clone())
                .unwrap_or_default();
            let existing_out = existing_row
                .as_ref()
                .and_then(|r| r.6.clone())
                .unwrap_or_default();

            let check_in = if !hadir {
                String::new()
            } else if check_in_time.is_empty() {
                existing_in.clone()
            } else {
                format!(
                    "{date} {}",
                    if check_in_time.len() == 5 {
                        format!("{check_in_time}:00")
                    } else {
                        check_in_time.to_owned()
                    }
                )
            };

            // (jam_masuk, jam_pulang, normal, istirahat, toleransi, awal_absen,
            //  batas_masuk, batas_pulang, offset_istirahat)
            let shift: (String, String, i64, i64, i64, i64, i64, i64, i64) = transaction
                .query_row(
                    "SELECT jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, toleransi_masuk_menit, awal_absen_menit, batas_masuk_menit, batas_pulang_menit, offset_istirahat_mulai FROM tbl_shift WHERE id_shift = ?;",
                    [shift_id],
                    |result| Ok((result.get(0)?, result.get(1)?, result.get(2)?, result.get(3)?, result.get(4)?, result.get(5)?, result.get(6)?, result.get(7)?, result.get::<_, Option<i64>>(8)?.unwrap_or(240))),
                )
                .map_err(|_| {
                    CommandError::new(
                        "OPERATIONAL_NOT_FOUND",
                        format!("Konfigurasi shift #{shift_id} tidak ditemukan."),
                    )
                })?;

            let to_min = |val: &str| -> i64 {
                val.split(':')
                    .filter_map(|p| p.parse::<i64>().ok())
                    .take(2)
                    .enumerate()
                    .map(|(idx, v)| if idx == 0 { v * 60 } else { v })
                    .sum()
            };

            let shift_in_min = to_min(&shift.0);
            let is_overnight_shift = to_min(&shift.1) < shift_in_min;
            let effective_in_clock = if !check_in_time.is_empty() {
                check_in_time.to_owned()
            } else {
                clean_time(&existing_in)
            };
            let is_cross_day = if !check_out_time.is_empty() {
                let out_min = to_min(check_out_time);
                if !effective_in_clock.is_empty() {
                    out_min < to_min(&effective_in_clock)
                } else {
                    is_overnight_shift && out_min < shift_in_min
                }
            } else {
                false
            };
            let out_date: String = if is_cross_day {
                transaction
                    .query_row("SELECT date(?, '+1 day');", [&date], |result| result.get(0))
                    .map_err(|_| CommandError::internal())?
            } else {
                date.clone()
            };

            let check_out = if !hadir {
                String::new()
            } else if check_out_time.is_empty() {
                existing_out
            } else {
                format!(
                    "{out_date} {}",
                    if check_out_time.len() == 5 {
                        format!("{check_out_time}:00")
                    } else {
                        check_out_time.to_owned()
                    }
                )
            };

            let attendance_status = if text(row, "status_kehadiran").is_empty() {
                "Hadir"
            } else {
                text(row, "status_kehadiran")
            };

            // Shift fleksibel tidak punya rentang jadwal: seluruh batasnya bernilai
            // 0, sehingga rumus di bawah menolak setiap jam selain jam masuk
            // shift itu sendiri.
            let shift_fleksibel_import =
                super::time_policy::is_flexible_shift(&shift.0, &shift.1, shift.2);

            if attendance_status == "Hadir" && !shift_fleksibel_import {
                if !check_in_time.is_empty() {
                    let user_in = to_min(&check_in_time);
                    let shift_in = to_min(&shift.0);
                    let mut diff = user_in - shift_in;
                    if diff < -720 {
                        diff += 1440;
                    }
                    if diff > 720 {
                        diff -= 1440;
                    }
                    if !super::time_policy::is_within_entry_window(diff, shift.5, shift.6, shift.4) {
                        return Err(CommandError::new(
                            "OPERATIONAL_VALIDATION_FAILED",
                            format!(
                                "Jam masuk ({check_in_time}) di luar rentang jadwal Shift {shift_id} (Jam Masuk: {}).",
                                shift.0
                            ),
                        ));
                    }
                }
                let daftar_hk_imp2 = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
                let adalah_siswa_imp2 = super::hari_khusus::cek_personil_siswa(&transaction, &id);
                let jpk_imp2 = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
                    &date,
                    adalah_siswa_imp2,
                    &daftar_hk_imp2,
                );
                if !check_out_time.is_empty() {
                    let user_out = to_min(&check_out_time);
                    let shift_in = to_min(&shift.0);
                    let shift_out = to_min(&shift.1);
                    let eff_out = jpk_imp2
                        .as_deref()
                        .map(to_min)
                        .filter(|&eff| shift_out > shift_in && eff > shift_in && eff < shift_out)
                        .unwrap_or(shift_out);
                    let mut diff_start = user_out - eff_out;
                    if diff_start < -720 {
                        diff_start += 1440;
                    }
                    if diff_start > 720 {
                        diff_start -= 1440;
                    }
                    let mut diff_end = user_out - shift_out;
                    if diff_end < -720 {
                        diff_end += 1440;
                    }
                    if diff_end > 720 {
                        diff_end -= 1440;
                    }
                    if diff_start < -120 || diff_end > shift.7 {
                        return Err(CommandError::new(
                            "OPERATIONAL_VALIDATION_FAILED",
                            format!(
                                "Jam pulang ({check_out_time}) di luar rentang jadwal Shift {shift_id} (Jam Pulang: {}).",
                                shift.1
                            ),
                        ));
                    }
                }
            }

            let duration: Option<i64> = if !check_in.is_empty() && !check_out.is_empty() {
                Some(
                    transaction
                        .query_row(
                            "SELECT MAX(0, CAST((julianday(?) - julianday(?)) * 1440 AS INTEGER));",
                            params![check_out, check_in],
                            |result| result.get(0),
                        )
                        .unwrap_or_default(),
                )
            } else {
                None
            };
            let daftar_hk_imp_recalc = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
            let adalah_siswa_imp_recalc =
                super::hari_khusus::cek_personil_siswa(&transaction, &id);
            let jpk_imp_recalc = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
                &date,
                adalah_siswa_imp_recalc,
                &daftar_hk_imp_recalc,
            );
            let mut imp_clock_rules = super::time_policy::ClockRules {
                start: &shift.0,
                end: &shift.1,
                normal_work_minutes: shift.2,
                min_work_minutes: None,
                break_minutes: shift.3,
                break_offset_minutes: shift.8,
            };
            imp_clock_rules.min_work_minutes =
                super::time_policy::apply_special_checkout_to_clock_rules(
                    &imp_clock_rules,
                    jpk_imp_recalc.as_deref(),
                );
            // Terlambat/datang awal diukur dari Jam Masuk, jam kerja dimulai
            // dari Jam Masuk — rumus yang sama dengan scanner. Shift fleksibel
            // tidak punya jam masuk efektif, sehingga keduanya 0 di sana.
            let recalc = super::time_policy::recalculate_from_clock(
                (!check_in.is_empty()).then(|| to_min(&clean_time(&check_in))),
                duration,
                &imp_clock_rules,
            );
            let (late, early, worked) =
                (recalc.late_minutes, recalc.early_minutes, recalc.work_minutes);
            let record_status = if !hadir {
                "Tidak Hadir"
            } else if !text(row, "status_absen").is_empty() {
                text(row, "status_absen")
            } else if !check_in.is_empty() && !check_out.is_empty() {
                "Lengkap"
            } else if !check_in.is_empty() {
                "Belum Pulang"
            } else {
                "Perlu Verifikasi"
            };
            // Import ulang baris yang sama (mis. perangkat lain sudah mengimpornya
            // dan hasilnya sudah tertarik) memakai ulang event lamanya, sehingga
            // log scan dan riwayat import tertimpa, tidak dobel.
            let event_lama: Option<String> = transaction
                .query_row(
                    SQL_IMPORT_KEMBAR,
                    params![&date, id, check_in_time, check_out_time, attendance_status],
                    |result| result.get(0),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;
            let event_key = event_lama.clone().unwrap_or_else(|| event_key.clone());
            let (year, month): (i64, i64) = transaction
                .query_row(
                    "SELECT CAST(substr(?,1,4) AS INTEGER), CAST(substr(?,6,2) AS INTEGER);",
                    params![&date, &date],
                    |result| Ok((result.get(0)?, result.get(1)?)),
                )
                .map_err(|_| CommandError::internal())?;
            let months = [
                "Januari",
                "Februari",
                "Maret",
                "April",
                "Mei",
                "Juni",
                "Juli",
                "Agustus",
                "September",
                "Oktober",
                "November",
                "Desember",
            ];
            transaction.execute(
                "INSERT INTO absensi_harian (id_absensi, tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen, keterangan, sumber, update_terakhir, menit_terlambat, menit_datang_awal, jam_kerja, lembur, jam_kerja_kurang, id_shift, bulan, tahun, id_sesi, mode_tugas, id_backup, id_karyawan_asal, tanggal_tugas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Import Offline', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id_sesi) DO UPDATE SET jam_masuk = CASE WHEN excluded.status_kehadiran <> 'Hadir' THEN '' WHEN excluded.jam_masuk != '' THEN excluded.jam_masuk ELSE absensi_harian.jam_masuk END, jam_pulang = CASE WHEN excluded.status_kehadiran <> 'Hadir' THEN '' WHEN excluded.jam_pulang != '' THEN excluded.jam_pulang ELSE absensi_harian.jam_pulang END, status_kehadiran = excluded.status_kehadiran, status_absen = excluded.status_absen, keterangan = excluded.keterangan, sumber = 'Import Offline', update_terakhir = excluded.update_terakhir, menit_terlambat = excluded.menit_terlambat, menit_datang_awal = excluded.menit_datang_awal, jam_kerja = excluded.jam_kerja, lembur = excluded.lembur, jam_kerja_kurang = excluded.jam_kerja_kurang;",
                params![sync::new_local_id(), &date, id, name, division, check_in, check_out, attendance_status, record_status, text(row, "keterangan"), now, late, early, worked, recalc.overtime_minutes, recalc.shortage_minutes, shift_id, months.get(month.saturating_sub(1) as usize).unwrap_or(&"Januari"), year, session_id, mode, backup_id, original_id, if mode == "PENGGANTI" { &date } else { "" }],
            ).map_err(|_| CommandError::internal())?;
            let attendance = attendance_json(&transaction, &session_id)?;
            let mut logs = Vec::new();
            for (kind, value) in [("Masuk", check_in.as_str()), ("Pulang", check_out.as_str())] {
                if value.is_empty() {
                    continue;
                }
                let log_late = if kind == "Masuk" { late } else { 0 };
                let log_early = if kind == "Masuk" { early } else { 0 };
                // `timestamp_scan` adalah kapan barisnya DIBUAT, bukan jam
                // kerja yang diimpor. Jam kerjanya tetap tersimpan di
                // `jam_scan` + `tanggal_kerja`. Tanpa ini, import yang
                // dikerjakan hari ini untuk tanggal lampau tampil seolah-olah
                // dibuat pada tanggal lampau itu.
                let log_timestamp = now.clone();
                let log_time = clean_time(value);
                let log = json!({ "timestamp_scan": log_timestamp, "tanggal_kerja": &date, "jam_scan": log_time, "id_karyawan": id, "nama": name, "divisi": division, "jenis_scan": kind, "status_proses": "Berhasil", "sumber_data": "Import Offline", "catatan_sistem": if backup_id.is_empty() { "Import Offline".to_owned() } else { format!("Import Offline sebagai karyawan pengganti. ID Backup: {backup_id}") }, "keterangan": text(row, "keterangan"), "menit_terlambat": log_late, "menit_datang_awal": log_early, "id_referensi": if backup_id.is_empty() { &event_key } else { &backup_id }, "kode_operator": operator });
                transaction.execute("DELETE FROM log_scan WHERE tanggal_kerja = ? AND id_karyawan = ? AND jenis_scan = ? AND sumber_data IN ('Import Offline', 'Import Manual') AND (COALESCE(id_referensi, '') = ? OR COALESCE(id_referensi, '') = ?);", params![&date, id, kind, &backup_id, &event_key]).map_err(|_| CommandError::internal())?;
                transaction.execute("INSERT INTO log_scan (id_log, timestamp_scan, tanggal_kerja, jam_scan, id_karyawan, nama, divisi, jenis_scan, status_proses, sumber_data, catatan_sistem, keterangan, menit_terlambat, menit_datang_awal, id_referensi, kode_operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Berhasil', 'Import Offline', ?, ?, ?, ?, ?, ?);", params![sync::new_local_id(), log_timestamp, &date, log_time, id, name, division, kind, text(&log, "catatan_sistem"), text(row, "keterangan"), log_late, log_early, if backup_id.is_empty() { &event_key } else { &backup_id }, operator]).map_err(|_| CommandError::internal())?;
                logs.push(log);
            }
            let import = json!({ "event_key": event_key, "timestamp_input": now, "tanggal": &date, "id_unik": id, "nama": name, "divisi": division, "jam_masuk": check_in_time, "jam_pulang": check_out_time, "status_kehadiran": attendance_status, "status_absen": record_status, "keterangan": text(row, "keterangan"), "status_proses": "Sudah Diproses", "diproses_pada": now, "pesan_error": "", "kode_operator": operator });
            transaction.execute("INSERT INTO import_offline (id_import, event_key, timestamp_input, tanggal, id_unik, nama, divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen, keterangan, status_proses, diproses_pada, pesan_error, kode_operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sudah Diproses', ?, '', ?) ON CONFLICT(event_key) DO UPDATE SET timestamp_input = excluded.timestamp_input, nama = excluded.nama, divisi = excluded.divisi, status_absen = excluded.status_absen, keterangan = excluded.keterangan, diproses_pada = excluded.diproses_pada, kode_operator = excluded.kode_operator;", params![sync::new_local_id(), event_key, now, &date, id, name, division, check_in_time, check_out_time, attendance_status, record_status, text(row, "keterangan"), now, operator]).map_err(|_| CommandError::internal())?;

            sync::enqueue(
                &transaction,
                &client_id,
                "offline-import",
                "row",
                &event_key,
                &json!({ "import": import, "attendance": attendance, "attendanceBaseUpdatedAt": previous.map(|value| value.0), "logs": logs }),
                None,
            )?;
            // Beri tahu wali bila baris ini milik seorang siswa.
            //
            // Sebuah baris import berarti kehadiran hari itu tidak terekam
            // lewat pemindai dan harus dimasukkan tangan — dan itulah yang perlu
            // diketahui wali. Guru dan pegawai tidak tersentuh.
            if notif_diantre < super::wa_notification::MAX_WALI_NOTIFICATIONS_PER_IMPORT {
                let terkirim = super::wa_notification::queue_wali_notification_tx(
                    &transaction,
                    &client_id,
                    "import_manual",
                    &id,
                    &format!("import_manual:{id}:{date}:{attendance_status}"),
                    |wali| {
                        let catatan = text(row, "keterangan");
                        wali.isian(vec![
                            ("tanggal", date.to_string()),
                            ("status", attendance_status.to_string()),
                            (
                                "keterangan",
                                if catatan.is_empty() { "Import manual" } else { catatan }.to_string(),
                            ),
                        ])
                    },
                )?;
                if terkirim {
                    notif_diantre += 1;
                }
            } else {
                notif_dibatasi = true;
            }

            Ok(
                json!({ "sukses": true, "pesan": if event_lama.is_some() { format!("Import {id} sudah pernah diimpor; data lamanya diperbarui.") } else { format!("Import {id} berhasil diproses.") }, "eventKey": event_key }),
            )
        })();
        match process {
            Ok(result) => {
                transaction.commit().map_err(|_| CommandError::internal())?;
                results.push(result);
            }
            Err(error) => {
                let _ = transaction.rollback();
                results.push(json!({ "sukses": false, "pesan": error.message }));
            }
        }
    }
    let success = results
        .iter()
        .filter(|value| value.get("sukses").and_then(Value::as_bool) == Some(true))
        .count();
    let catatan_notif = if notif_dibatasi {
        format!(
            " Notifikasi wali: {notif_diantre} diantrekan; sisanya dilewati karena melebihi batas {} per satu aksi import.",
            super::wa_notification::MAX_WALI_NOTIFICATIONS_PER_IMPORT
        )
    } else if notif_diantre > 0 {
        format!(" Notifikasi wali: {notif_diantre} diantrekan.")
    } else {
        String::new()
    };
    Ok(json!({
        "sukses": success > 0,
        "berhasil": success,
        "gagal": results.len() - success,
        "notifikasiDiantre": notif_diantre,
        "notifikasiDibatasi": notif_dibatasi,
        "catatanNotifikasi": catatan_notif,
        "results": results,
    }))
}

/// Cermin persis `REKAP_PER_TANGGAL_SQL` di `src/lib/services/report.ts`: satu
/// orang dihitung SEKALI per tanggal walau multi-sesi, hadir = scan gerbang yang
/// bukan Alfa ATAU status Hadir/Terlambat, terlambat bila salah satu sesi
/// terlambat, dan Hadir > Sakit/Izin > Alfa. Fixture tesnya sama dengan
/// `report.test.ts`; mengubah satu sisi tanpa sisi lain membuat Web dan Desktop
/// menampilkan angka berbeda untuk hari yang sama.
const SQL_PREDIKAT_SISWA_M: &str = "(LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = m.id_unik))";
const SQL_PREDIKAT_GURU_M: &str = "(NOT (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = m.id_unik)) AND (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = m.id_unik)))";
const SQL_PREDIKAT_KARYAWAN_M: &str = "(NOT (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = m.id_unik)) AND NOT (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = m.id_unik)))";

const SQL_CASE_LABEL_PERSONIL_M: &str = "CASE WHEN (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = m.id_unik)) THEN 'Peserta Didik' WHEN (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = m.id_unik)) THEN 'Guru' ELSE 'Karyawan' END";

fn parse_kelompok_filter(filter: &Value) -> Result<&'static str, CommandError> {
    match filter.get("kelompok") {
        None | Some(Value::Null) => Ok("SEMUA"),
        Some(Value::String(s)) => match s.trim() {
            "" | "SEMUA" => Ok("SEMUA"),
            "PESERTA_DIDIK" => Ok("PESERTA_DIDIK"),
            "GURU" => Ok("GURU"),
            "KARYAWAN" => Ok("KARYAWAN"),
            _ => Err(CommandError::new(
                "OPERATIONAL_VALIDATION_FAILED",
                "Kelompok personil tidak valid.",
            )),
        },
        Some(_) => Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Kelompok personil tidak valid.",
        )),
    }
}

fn sql_filter_kelompok_m(kelompok: &str) -> &'static str {
    match kelompok {
        "PESERTA_DIDIK" => SQL_PREDIKAT_SISWA_M,
        "GURU" => SQL_PREDIKAT_GURU_M,
        "KARYAWAN" => SQL_PREDIKAT_KARYAWAN_M,
        _ => "1=1",
    }
}

fn sql_filter_kelompok_id(id_expr: &str, kelompok: &str) -> String {
    let is_siswa = format!("(LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = {id_expr}))");
    let is_guru = format!("(NOT {is_siswa} AND (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = {id_expr})))");
    match kelompok {
        "PESERTA_DIDIK" => is_siswa,
        "GURU" => is_guru,
        "KARYAWAN" => format!("(NOT {is_siswa} AND NOT {is_guru})"),
        _ => "1=1".to_owned(),
    }
}

fn build_rekap_per_tanggal_sql(kelompok: &str) -> String {
    let join_and_where = if kelompok == "SEMUA" {
        "WHERE tanggal BETWEEN ? AND ?".to_owned()
    } else {
        format!(
            "LEFT JOIN master_data m ON m.id_unik = absensi_harian.id_karyawan
             WHERE absensi_harian.tanggal BETWEEN ? AND ? AND {}",
            sql_filter_kelompok_id("absensi_harian.id_karyawan", kelompok)
        )
    };
    format!(
        r#"
  SELECT tanggal,
    SUM(CASE WHEN hadir = 1 AND telat = 0 THEN 1 ELSE 0 END) AS tepat_waktu,
    SUM(CASE WHEN hadir = 1 AND telat > 0 THEN 1 ELSE 0 END) AS terlambat,
    SUM(CASE WHEN hadir = 0 AND sakit_izin = 1 THEN 1 ELSE 0 END) AS sakit_izin,
    SUM(CASE WHEN hadir = 0 AND sakit_izin = 0 AND alfa = 1 THEN 1 ELSE 0 END) AS alfa
  FROM (
    SELECT id_karyawan, tanggal,
      MAX(CASE
        WHEN (COALESCE(TRIM(jam_masuk), '') <> ''
              AND COALESCE(status_kehadiran, '') <> 'Alfa')
          OR status_kehadiran IN ('Hadir', 'Terlambat')
        THEN 1 ELSE 0 END) AS hadir,
      MAX(COALESCE(menit_terlambat, 0)) AS telat,
      MAX(CASE WHEN status_kehadiran IN ('Sakit', 'Izin', 'Dispen', 'Dispensasi')
        THEN 1 ELSE 0 END) AS sakit_izin,
      MAX(CASE WHEN status_kehadiran = 'Alfa' THEN 1 ELSE 0 END) AS alfa
    FROM absensi_harian
    {join_and_where}
    GROUP BY id_karyawan, tanggal
  )
  GROUP BY tanggal
  ORDER BY tanggal;
"#
    )
}

fn rekap_per_tanggal(
    connection: &rusqlite::Connection,
    mulai: &str,
    selesai: &str,
) -> Result<Vec<Value>, CommandError> {
    rekap_per_tanggal_kelompok(connection, mulai, selesai, "SEMUA")
}

fn rekap_per_tanggal_kelompok(
    connection: &rusqlite::Connection,
    mulai: &str,
    selesai: &str,
    kelompok: &str,
) -> Result<Vec<Value>, CommandError> {
    let sql = build_rekap_per_tanggal_sql(kelompok);
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| CommandError::internal())?;
    let rows = statement
        .query_map(params![mulai, selesai], |row| {
            Ok(json!({
                "tanggal": row.get::<_, String>(0)?,
                "tepat_waktu": row.get::<_, i64>(1)?,
                "terlambat": row.get::<_, i64>(2)?,
                "sakit_izin": row.get::<_, i64>(3)?,
                "alfa": row.get::<_, i64>(4)?,
            }))
        })
        .map_err(|_| CommandError::internal())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| CommandError::internal())
}

/// Cermin `MAKS_HARI_LAPORAN` di `validations/laporan-kehadiran.ts`.
pub const MAKS_HARI_LAPORAN: i64 = 92;

/// Cermin `validateRentangLaporan`; pesannya sama kata demi kata.
pub fn validate_rentang_laporan(mulai: &str, selesai: &str) -> Result<(), String> {
    if !super::hari_kerja::tanggal_valid(mulai) || !super::hari_kerja::tanggal_valid(selesai) {
        return Err("Tanggal laporan tidak valid.".to_owned());
    }
    let selisih = super::time_policy::days_between(mulai, selesai)?;
    if selisih < 0 {
        return Err("Tanggal selesai tidak boleh sebelum tanggal mulai.".to_owned());
    }
    if selisih >= MAKS_HARI_LAPORAN {
        return Err(format!(
            "Rentang laporan paling panjang {MAKS_HARI_LAPORAN} hari."
        ));
    }
    Ok(())
}

/// Cermin persis `LAPORAN_KEHADIRAN_SQL` di `src/lib/services/report.ts`
/// (alasannya ditulis di sana), urutan: personil, hari, libur, whitelist.
/// Fixture tesnya sama dengan `report.test.ts`.
const LAPORAN_KEHADIRAN_SQL: [(&str, &str); 4] = [
    (
        "personil",
        r#"
    SELECT json_object(
      'id', m.id_unik, 'kode', COALESCE(m.kode_karyawan, ''), 'nama', m.nama,
      'jenis', CASE
        WHEN LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa'
          OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa'
          OR EXISTS (SELECT 1 FROM siswa_data s WHERE s.id_siswa = m.id_unik)
          THEN 'Peserta Didik'
        WHEN LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru'
          OR EXISTS (SELECT 1 FROM guru_data g WHERE g.id_guru = m.id_unik)
          THEN 'Guru'
        ELSE 'Karyawan' END,
      'divisi', COALESCE(m.divisi, ''),
      'aktif', CASE WHEN m.status_aktif = 'Aktif' THEN 1 ELSE 0 END,
      'hari_kerja', sh.hari_kerja, 'kode_shift', sh.kode_shift,
      'id_unit_siswa', (SELECT u.id_unit FROM akademik_unit u
        WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
        ORDER BY u.id_unit LIMIT 1))
    FROM master_data m LEFT JOIN tbl_shift sh ON sh.id_shift = m.id_shift
    WHERE m.status_aktif = 'Aktif'
      OR EXISTS (SELECT 1 FROM absensi_harian a WHERE a.id_karyawan = m.id_unik
        AND a.tanggal BETWEEN ?1 AND ?2)
    ORDER BY m.nama;
"#,
    ),
    (
        "hari",
        r#"
    SELECT json_object(
      'id', id_karyawan, 'tanggal', tanggal,
      'hadir', MAX(CASE
        WHEN (COALESCE(TRIM(jam_masuk), '') <> ''
              AND COALESCE(status_kehadiran, '') <> 'Alfa')
          OR status_kehadiran IN ('Hadir', 'Terlambat')
        THEN 1 ELSE 0 END),
      'telat', MAX(COALESCE(menit_terlambat, 0)),
      'menit', SUM(COALESCE(menit_terlambat, 0)),
      'sakit', MAX(CASE WHEN status_kehadiran = 'Sakit' THEN 1 ELSE 0 END),
      'izin', MAX(CASE WHEN status_kehadiran = 'Izin' THEN 1 ELSE 0 END),
      'dispensasi', MAX(CASE WHEN status_kehadiran IN ('Dispen', 'Dispensasi')
        THEN 1 ELSE 0 END),
      'alfa', MAX(CASE WHEN status_kehadiran = 'Alfa' THEN 1 ELSE 0 END))
    FROM absensi_harian
    WHERE tanggal BETWEEN ?1 AND ?2
    GROUP BY id_karyawan, tanggal
    ORDER BY id_karyawan, tanggal;
"#,
    ),
    (
        "libur",
        r#"
    SELECT json_object('tanggal', tanggal, 'nama', nama_libur)
    FROM tbl_hari_libur
    WHERE status_aktif = 1 AND tanggal BETWEEN ?1 AND ?2
    ORDER BY tanggal;
"#,
    ),
    (
        "whitelist",
        r#"
    SELECT json_object('id', id, 'scope_type', scope_type,
      'scope_value', scope_value, 'tanggal_libur', tanggal_libur,
      'keterangan', keterangan, 'status_aktif', status_aktif)
    FROM hari_libur_whitelist
    WHERE status_aktif = 1 AND (COALESCE(TRIM(tanggal_libur), '') = ''
      OR tanggal_libur BETWEEN ?1 AND ?2)
    ORDER BY id;
"#,
    ),
];

/// Data mentah laporan kehadiran; cermin `getLaporanKehadiran`.
fn laporan_kehadiran(
    connection: &rusqlite::Connection,
    mulai: &str,
    selesai: &str,
) -> Result<Value, CommandError> {
    validate_rentang_laporan(mulai, selesai)
        .map_err(|pesan| CommandError::new("OPERATIONAL_VALIDATION_FAILED", pesan))?;
    let (hari_ini, hari_sekolah): (String, Option<String>) = connection
        .query_row(
            "SELECT date('now', '+7 hours') AS hari_ini, (SELECT value FROM setting_gex_system WHERE key = ?) AS hari_sekolah;",
            [super::nilai_akhir::KUNCI_HARI_SEKOLAH],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| CommandError::internal())?;
    let mut hasil = json!({
        "mulai": mulai,
        "selesai": selesai,
        "hari_ini": hari_ini,
        "hari_sekolah": hari_sekolah,
    });
    for (kunci, sql) in LAPORAN_KEHADIRAN_SQL {
        let mut statement = connection
            .prepare(sql)
            .map_err(|_| CommandError::internal())?;
        let baris = statement
            .query_map(params![mulai, selesai], |row| row.get::<_, String>(0))
            .map_err(|_| CommandError::internal())?
            .map(|teks| teks.map(|teks| serde_json::from_str(&teks).unwrap_or(Value::Null)))
            .collect::<Result<Vec<Value>, _>>()
            .map_err(|_| CommandError::internal())?;
        hasil[kunci] = Value::Array(baris);
    }
    // Pengajuan cuti/izin/sakit/dinas luar yang berlaku (HRIS v69); kodenya
    // disusun `susunLaporanKehadiran`. SQL kembar `report.ts`.
    let mut statement = connection
        .prepare(super::hr_pengajuan::LAPORAN_PENGAJUAN_SQL)
        .map_err(|_| CommandError::internal())?;
    let pengajuan = statement
        .query_map(params![mulai, selesai], |row| row.get::<_, String>(0))
        .map_err(|_| CommandError::internal())?
        .map(|teks| teks.map(|teks| serde_json::from_str(&teks).unwrap_or(Value::Null)))
        .collect::<Result<Vec<Value>, _>>()
        .map_err(|_| CommandError::internal())?;
    hasil["pengajuan"] = Value::Array(pengajuan);
    Ok(hasil)
}

/// Senin-Minggu pekan berjalan (WIB). `weekday 0` maju ke Minggu terdekat (hari
/// ini bila sudah Minggu), lalu mundur 6 hari ke Senin. Cermin `getTrenMingguan`.
fn tren_mingguan(
    connection: &rusqlite::Connection,
    kelompok: &str,
) -> Result<Value, CommandError> {
    let (mulai, selesai, hari_ini): (String, String, String) = connection
        .query_row(
            "SELECT date('now', '+7 hours', 'weekday 0', '-6 days'), date('now', '+7 hours', 'weekday 0'), date('now', '+7 hours');",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|_| CommandError::internal())?;
    Ok(json!({
        "mulai": mulai,
        "hari_ini": hari_ini,
        "hari": rekap_per_tanggal_kelompok(connection, &mulai, &selesai, kelompok)?,
    }))
}

/// Kartu KPI dasbor. Hitungannya memakai `rekap_per_tanggal_kelompok` yang sama dengan
/// tren mingguan, sehingga kartu, donat, dan batang hari ini tidak berselisih.
fn dashboard_metrics(
    state: &MobileState,
    connection: &rusqlite::Connection,
    kelompok: &str,
) -> Result<Value, CommandError> {
    let total_sql = format!(
        "SELECT (SELECT COUNT(*) FROM master_data m WHERE m.status_aktif = 'Aktif' AND {}), date('now', '+7 hours');",
        sql_filter_kelompok_m(kelompok)
    );
    let (total, hari_ini): (i64, String) = connection
        .query_row(&total_sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|_| CommandError::internal())?;
    let rekap = rekap_per_tanggal_kelompok(connection, &hari_ini, &hari_ini, kelompok)?;
    let angka = |key: &str| {
        rekap
            .first()
            .and_then(|row| row.get(key))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    let terlambat = angka("terlambat");
    let hadir = angka("tepat_waktu") + terlambat;
    let audit = super::operational::get_attendance_audit_for_group(
        state,
        Some(hari_ini.clone()),
        Some(kelompok),
    )?;
    let ringkas = |key: &str| audit["ringkasan"][key].as_i64().unwrap_or(0);
    let wajib = ringkas("wajibAbsen");
    let belum = ringkas("belumScanMasuk") + ringkas("menungguJamAbsen");
    let libur = (ringkas("totalKaryawanAktif") - wajib - ringkas("shiftTidakValid")).max(0);
    let persentase = if wajib > 0 {
        (((hadir as f64) * 100.0 / (wajib as f64)).round() as i64).min(100)
    } else {
        0
    };
    Ok(json!({
        "totalKaryawan": total,
        "hadirHariIni": hadir,
        "terlambatHariIni": terlambat,
        "sakitIzinHariIni": angka("sakit_izin"),
        "alfaHariIni": angka("alfa"),
        "persentaseKehadiran": persentase,
        "wajibAbsenHariIni": wajib,
        "belumAbsenHariIni": belum,
        "liburHariIni": libur,
    }))
}

pub fn dashboard_data(
    state: &MobileState,
    kind: &str,
    filter: &Value,
) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    if kind == "metrics" {
        let kelompok = parse_kelompok_filter(filter)?;
        return dashboard_metrics(state, &connection, kelompok);
    }
    if kind == "weekly-trend" {
        let kelompok = parse_kelompok_filter(filter)?;
        return tren_mingguan(&connection, kelompok);
    }
    if kind == "attendance-report" {
        return laporan_kehadiran(
            &connection,
            text(filter, "tanggal_mulai"),
            text(filter, "tanggal_selesai"),
        );
    }
    // Rentang tanggal filter; satu tanggal = rentang satu hari, sehingga kedua
    // kueri di bawah selalu memakai `BETWEEN ?1 AND ?2`.
    let rentang_tanggal = || -> Result<(String, String), CommandError> {
        let mulai = text(filter, "tanggal_mulai");
        let selesai = text(filter, "tanggal_selesai");
        if !mulai.is_empty() && !selesai.is_empty() {
            return Ok((mulai.to_owned(), selesai.to_owned()));
        }
        let tanggal = if text(filter, "tanggal").is_empty() {
            connection
                .query_row("SELECT date('now','+7 hours');", [], |row| {
                    row.get::<_, String>(0)
                })
                .map_err(|_| CommandError::internal())?
        } else {
            text(filter, "tanggal").to_owned()
        };
        Ok((tanggal.clone(), tanggal))
    };
    if kind == "scan-history" {
        let (mulai, selesai) = rentang_tanggal()?;
        let search = text(filter, "search");
        let limit = filter
            .get("limit")
            .and_then(Value::as_i64)
            .unwrap_or(200)
            .clamp(1, 500);
        let offset = filter
            .get("offset")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0);
        return rows_as_json_dengan(
            &connection,
            &format!(
                r#"
          SELECT json_object(
            'id_log', id_log,
            'timestamp_scan', timestamp_scan,
            'tanggal_kerja', tanggal_kerja,
            'jam_scan', jam_scan,
            'id_karyawan', id_karyawan,
            'nama', nama,
            'divisi', divisi,
            'jenis_scan', jenis_scan,
            'status_proses', status_proses,
            'sumber_data', sumber_data,
            'catatan_sistem', COALESCE(catatan_sistem,''),
            'keterangan', COALESCE(keterangan,''),
            'menit_terlambat', COALESCE(menit_terlambat, 0),
            'menit_datang_awal', COALESCE(menit_datang_awal, 0),
            'id_referensi', COALESCE(id_referensi,''),
            'kode_operator', COALESCE(kode_operator,'')
          )
          FROM log_scan WHERE tanggal_kerja BETWEEN ?1 AND ?2
            AND (?3 = '' OR nama LIKE '%' || ?3 || '%' OR id_karyawan LIKE '%' || ?3 || '%'
              OR divisi LIKE '%' || ?3 || '%' OR id_referensi LIKE '%' || ?3 || '%' OR kode_operator LIKE '%' || ?3 || '%')
          ORDER BY timestamp_scan DESC, id_log DESC LIMIT {limit} OFFSET {offset};
        "#
            ),
            params![mulai, selesai, search],
        );
    }
    if kind == "daily" {
        let (mulai, selesai) = rentang_tanggal()?;
        let kelompok = parse_kelompok_filter(filter)?;
        let kelompok_clause = if kelompok == "SEMUA" {
            String::new()
        } else {
            format!(" AND {}", sql_filter_kelompok_id("a.id_karyawan", kelompok))
        };
        let limit = filter
            .get("limit")
            .and_then(Value::as_i64)
            .unwrap_or(2000)
            .clamp(1, 2000);
        let offset = filter
            .get("offset")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .max(0);
        return rows_as_json_dengan(
            &connection,
            &format!(
                r#"
          SELECT json_object(
            'id_absensi', a.id_absensi,
            'tanggal', a.tanggal,
            'id_karyawan', a.id_karyawan,
            'nama', a.nama,
            'kelas_divisi', a.kelas_divisi,
            'jenis_personil', {SQL_CASE_LABEL_PERSONIL_M},
            'jam_masuk', COALESCE(a.jam_masuk,''),
            'jam_pulang', COALESCE(a.jam_pulang,''),
            'status_kehadiran', a.status_kehadiran,
            'status_absen', a.status_absen,
            'keterangan', COALESCE(a.keterangan,''),
            'sumber', a.sumber,
            'update_terakhir', COALESCE(a.update_terakhir,''),
            'menit_terlambat', a.menit_terlambat,
            'menit_datang_awal', COALESCE(a.menit_datang_awal, 0),
            'jam_kerja', a.jam_kerja,
            'lembur', a.lembur,
            'jam_kerja_kurang', COALESCE(a.jam_kerja_kurang, 0),
            'id_shift', a.id_shift,
            'bulan', COALESCE(a.bulan,''),
            'tahun', a.tahun,
            'id_sesi', COALESCE(a.id_sesi,''),
            'mode_tugas', COALESCE(a.mode_tugas,'NORMAL'),
            'id_backup', COALESCE(a.id_backup,''),
            'id_karyawan_asal', COALESCE(a.id_karyawan_asal,''),
            'tanggal_tugas', COALESCE(a.tanggal_tugas,''),
            'kode_karyawan', COALESCE(m.kode_karyawan,''),
            'nama_shift', COALESCE(s.nama_shift,''),
            'kode_shift', COALESCE(s.kode_shift, a.id_shift)
          )
          FROM absensi_harian a LEFT JOIN master_data m ON a.id_karyawan = m.id_unik
          LEFT JOIN tbl_shift s ON a.id_shift = s.id_shift WHERE a.tanggal BETWEEN ?1 AND ?2
          AND (?3 = '' OR a.kelas_divisi = ?3){kelompok_clause} ORDER BY a.update_terakhir DESC, a.tanggal DESC, a.nama
          LIMIT {limit} OFFSET {offset};
        "#
            ),
            params![mulai, selesai, text(filter, "divisi")],
        );
    }

    if kind == "monthly" {
        let month = text(filter, "bulan").trim();
        let division = text(filter, "divisi").trim();
        let kelompok = parse_kelompok_filter(filter)?;
        let kelompok_clause = if kelompok == "SEMUA" {
            String::new()
        } else {
            format!(" AND {}", sql_filter_kelompok_id("a.id_karyawan", kelompok))
        };
        let year = filter
            .get("tahun")
            .and_then(Value::as_i64)
            .unwrap_or_else(|| {
                connection
                    .query_row(
                        "SELECT CAST(strftime('%Y','now','+7 hours') AS INTEGER);",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap_or_default()
            });
        return rows_as_json_dengan(
            &connection,
            &format!(
                r#"
          SELECT json_object(
            'idKaryawan', id_karyawan,
            'nama', MAX(nama),
            'divisi', MAX(divisi),
            'jenisPersonil', MAX(jenis_personil),
            'totalHadir', SUM(CASE WHEN status_harian = 'Hadir' THEN 1 ELSE 0 END),
            'totalTerlambat', SUM(menit_terlambat),
            'frekuensiTelat', SUM(CASE WHEN menit_terlambat > 0 THEN 1 ELSE 0 END),
            'totalSakit', SUM(CASE WHEN status_harian = 'Sakit' THEN 1 ELSE 0 END),
            'totalIzin', SUM(CASE WHEN status_harian = 'Izin' THEN 1 ELSE 0 END),
            'totalDispen', SUM(CASE WHEN status_harian = 'Dispen' THEN 1 ELSE 0 END),
            'totalAlfa', SUM(CASE WHEN status_harian = 'Alfa' THEN 1 ELSE 0 END),
            'totalJamKerja', ROUND(SUM(jam_kerja) / 60.0, 1),
            'totalLembur', ROUND(SUM(lembur) / 60.0, 1)
          )
          FROM (
            SELECT
              a.id_karyawan,
              a.tanggal,
              MAX(a.nama) AS nama,
              MAX(a.kelas_divisi) AS divisi,
              MAX({SQL_CASE_LABEL_PERSONIL_M}) AS jenis_personil,
              CASE
                WHEN MAX(CASE WHEN a.status_kehadiran IN ('Hadir', 'Terlambat') THEN 1 ELSE 0 END) = 1 THEN 'Hadir'
                WHEN MAX(CASE WHEN a.status_kehadiran = 'Sakit' THEN 1 ELSE 0 END) = 1 THEN 'Sakit'
                WHEN MAX(CASE WHEN a.status_kehadiran = 'Izin' THEN 1 ELSE 0 END) = 1 THEN 'Izin'
                WHEN MAX(CASE WHEN a.status_kehadiran IN ('Dispen', 'Dispensasi') THEN 1 ELSE 0 END) = 1 THEN 'Dispen'
                WHEN MAX(CASE WHEN a.status_kehadiran = 'Alfa' THEN 1 ELSE 0 END) = 1 THEN 'Alfa'
                ELSE ''
              END AS status_harian,
              MAX(COALESCE(a.menit_terlambat, 0)) AS menit_terlambat,
              SUM(COALESCE(a.jam_kerja, 0)) AS jam_kerja,
              SUM(COALESCE(a.lembur, 0)) AS lembur
            FROM absensi_harian a
            LEFT JOIN master_data m ON m.id_unik = a.id_karyawan
            WHERE a.bulan = CASE
                WHEN ?1 <> '' THEN ?1
                ELSE CASE strftime('%m','now','+7 hours')
                  WHEN '01' THEN 'Januari' WHEN '02' THEN 'Februari' WHEN '03' THEN 'Maret'
                  WHEN '04' THEN 'April' WHEN '05' THEN 'Mei' WHEN '06' THEN 'Juni'
                  WHEN '07' THEN 'Juli' WHEN '08' THEN 'Agustus' WHEN '09' THEN 'September'
                  WHEN '10' THEN 'Oktober' WHEN '11' THEN 'November' ELSE 'Desember' END
              END
              AND a.tahun = ?2
              AND (?3 = '' OR a.kelas_divisi = ?3){kelompok_clause}
            GROUP BY a.id_karyawan, a.tanggal
          ) daily
          GROUP BY id_karyawan
          ORDER BY nama;
        "#
            ),
            params![month, year, division],
        );
    }
    if kind == "top" {
        let limit = filter
            .get("limit")
            .and_then(Value::as_i64)
            .unwrap_or(5)
            .clamp(1, 50);
        let kelompok = parse_kelompok_filter(filter)?;
        let sort_by = match filter.get("sort_by") {
            None | Some(Value::Null) => "disiplin",
            Some(Value::String(s)) => match s.trim() {
                "" | "disiplin" => "disiplin",
                "jam_kerja" => "jam_kerja",
                _ => {
                    return Err(CommandError::new(
                        "OPERATIONAL_VALIDATION_FAILED",
                        "Urutan peringkat tidak valid.",
                    ))
                }
            },
            Some(_) => {
                return Err(CommandError::new(
                    "OPERATIONAL_VALIDATION_FAILED",
                    "Urutan peringkat tidak valid.",
                ))
            }
        };
        let mulai = text(filter, "tanggal_mulai").trim();
        let selesai = text(filter, "tanggal_selesai").trim();
        if mulai.is_empty() != selesai.is_empty() {
            return Err(CommandError::new(
                "OPERATIONAL_VALIDATION_FAILED",
                "Tanggal mulai dan tanggal selesai wajib diisi bersama.",
            ));
        }
        let mut conditions = vec!["a.status_kehadiran IN ('Hadir', 'Terlambat')".to_owned()];
        if !mulai.is_empty() && !selesai.is_empty() {
            if !super::hari_kerja::tanggal_valid(mulai) || !super::hari_kerja::tanggal_valid(selesai) {
                return Err(CommandError::new(
                    "OPERATIONAL_VALIDATION_FAILED",
                    "Tanggal peringkat tidak valid.",
                ));
            }
            if mulai > selesai {
                return Err(CommandError::new(
                    "OPERATIONAL_VALIDATION_FAILED",
                    "Tanggal selesai tidak boleh sebelum tanggal mulai.",
                ));
            }
            conditions.push("a.tanggal BETWEEN ?2 AND ?3".to_owned());
        }
        if kelompok != "SEMUA" {
            conditions.push(sql_filter_kelompok_id("a.id_karyawan", kelompok));
        }
        let order_by = if sort_by == "jam_kerja" {
            "ROUND(SUM(jam_kerja) / 60.0, 1) DESC, COUNT(*) DESC, SUM(menit_terlambat) ASC"
        } else {
            "COUNT(*) DESC, SUM(menit_terlambat) ASC"
        };
        let sql = format!(
            r#"
          SELECT json_object(
            'id_karyawan', id_karyawan,
            'nama', MAX(nama),
            'divisi', MAX(divisi),
            'jenis_personil', MAX(jenis_personil),
            'total_kehadiran', COUNT(*),
            'total_telat', SUM(menit_terlambat),
            'total_jam_kerja', ROUND(SUM(jam_kerja) / 60.0, 1)
          )
          FROM (
            SELECT
              a.id_karyawan,
              a.tanggal,
              MAX(a.nama) AS nama,
              MAX(a.kelas_divisi) AS divisi,
              MAX({SQL_CASE_LABEL_PERSONIL_M}) AS jenis_personil,
              MAX(COALESCE(a.menit_terlambat, 0)) AS menit_terlambat,
              SUM(COALESCE(a.jam_kerja, 0)) AS jam_kerja
            FROM absensi_harian a
            LEFT JOIN master_data m ON m.id_unik = a.id_karyawan
            WHERE {}
            GROUP BY a.id_karyawan, a.tanggal
          ) daily
          GROUP BY id_karyawan
          ORDER BY {order_by}
          LIMIT ?1;
        "#,
            conditions.join(" AND ")
        );
        if !mulai.is_empty() && !selesai.is_empty() {
            return rows_as_json_dengan(&connection, &sql, params![limit, mulai, selesai]);
        }
        return rows_as_json_dengan(&connection, &sql, params![limit]);
    }
    Err(CommandError::new(
        "OPERATIONAL_VALIDATION_FAILED",
        "Jenis data dashboard tidak dikenali.",
    ))
}

pub fn delete_correction(
    state: &MobileState,
    id_referensi: &str,
    operator: &str,
) -> Result<Value, CommandError> {
    delete_correction_as(
        state,
        id_referensi,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn delete_correction_as(
    state: &MobileState,
    id_referensi: &str,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;

    let row: Option<(String, String, String, String)> = transaction
        .query_row(
            "SELECT id_karyawan, tanggal, nama, jenis_koreksi FROM koreksi_admin WHERE id_referensi = ? LIMIT 1;",
            params![id_referensi],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((id_karyawan, tanggal, nama, jenis_koreksi)) = row else {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Data koreksi admin tidak ditemukan.",
        ));
    };
    reject_self_attendance_mutation(actor, &id_karyawan)?;

    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |r| r.get(0),
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "DELETE FROM koreksi_admin WHERE id_referensi = ?;",
            params![id_referensi],
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "DELETE FROM log_scan WHERE id_referensi = ?;",
            params![id_referensi],
        )
        .map_err(|_| CommandError::internal())?;
    let jenis_scan = jenis_scan_koreksi(&jenis_koreksi).to_owned();
    transaction
        .execute(
            SQL_HAPUS_LOG_KOREKSI_PENGGANTI,
            params![id_karyawan, tanggal, jenis_scan],
        )
        .map_err(|_| CommandError::internal())?;

    rebuild_attendance_from_logs(
        &transaction,
        &client_id,
        &id_karyawan,
        &tanggal,
        &now,
        LogRemoval::Correction,
    )?;

    transaction
        .execute(
            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Koreksi', ?, ?, ?, ?, ?, 'Berhasil');",
            params![now, tanggal, id_karyawan, nama, id_referensi, format!("Koreksi dihapus oleh Operator {operator}.")],
        )
        .map_err(|_| CommandError::internal())?;

    let current_revision = revision(&transaction, "correction", id_referensi);
    sync::enqueue(
        &transaction,
        &client_id,
        "correction",
        "delete",
        id_referensi,
        // `log_koreksi` membuat cloud ikut menghapus log mode pengganti.
        &json!({
            "id_referensi": id_referensi,
            "log_koreksi": { "id_karyawan": id_karyawan, "tanggal_kerja": tanggal, "jenis_scan": jenis_scan },
        }),
        current_revision,
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(
        json!({ "sukses": true, "pesan": format!("Koreksi admin '{id_referensi}' berhasil dihapus.") }),
    )
}

pub fn update_attendance(
    state: &MobileState,
    id_sesi: &str,
    patch: &Value,
    operator: &str,
) -> Result<Value, CommandError> {
    update_attendance_as(
        state,
        id_sesi,
        patch,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn update_attendance_as(
    state: &MobileState,
    id_sesi: &str,
    patch: &Value,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;

    let current: Option<(
        String,
        String,
        String,
        i64,
        String,
        String,
        String,
        String,
        String,
    )> = transaction
        .query_row(
            "SELECT id_karyawan, tanggal, nama, id_shift, COALESCE(jam_masuk, ''), COALESCE(jam_pulang, ''), COALESCE(status_kehadiran, 'Hadir'), COALESCE(status_absen, ''), COALESCE(keterangan, '') FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
            params![id_sesi],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((
        id_karyawan,
        tanggal,
        nama,
        id_shift,
        cur_masuk,
        cur_pulang,
        cur_status,
        _cur_absen,
        cur_ket,
    )) = current
    else {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Data absensi harian tidak ditemukan.",
        ));
    };
    reject_self_attendance_mutation(actor, &id_karyawan)?;

    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |r| r.get(0),
        )
        .map_err(|_| CommandError::internal())?;

    let next_date: String = transaction
        .query_row("SELECT date(?, '+1 day');", params![&tanggal], |r| r.get(0))
        .unwrap_or_else(|_| tanggal.clone());

    let shift_rules = load_shift_clock_rules(&transaction, id_shift);
    let shift_in_min = parse_time_min(&shift_rules.0).unwrap_or(420);
    let shift_out_min = parse_time_min(&shift_rules.1).unwrap_or(900);
    let is_overnight = shift_out_min < shift_in_min;

    let patch_masuk = text(patch, "jam_masuk").trim();
    let patch_pulang = text(patch, "jam_pulang").trim();
    let patch_status = text(patch, "status_kehadiran").trim();
    let patch_absen = text(patch, "status_absen").trim();
    let patch_ket = text(patch, "keterangan");

    if !patch_masuk.is_empty() && !validate_strict_clock_time(patch_masuk) {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Format jam masuk harus HH:mm atau HH:mm:ss yang valid (00:00–23:59).",
        ));
    }
    if !patch_pulang.is_empty() && !validate_strict_clock_time(patch_pulang) {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Format jam pulang harus HH:mm atau HH:mm:ss yang valid (00:00–23:59).",
        ));
    }
    if !patch_status.is_empty()
        && !matches!(
            patch_status,
            "Hadir" | "Terlambat" | "Sakit" | "Izin" | "Dispen" | "Alfa"
        )
    {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Status kehadiran tidak valid.",
        ));
    }
    if !patch_absen.is_empty()
        && !matches!(
            patch_absen,
            "Lengkap" | "Belum Pulang" | "Perlu Verifikasi" | "Tidak Hadir"
        )
    {
        return Err(CommandError::new(
            "OPERATIONAL_VALIDATION_FAILED",
            "Status absen tidak valid.",
        ));
    }

    let status_kehadiran = if !patch_status.is_empty() {
        patch_status.to_owned()
    } else {
        cur_status
    };
    let keterangan = if patch.get("keterangan").is_some() {
        patch_ket.to_owned()
    } else {
        cur_ket
    };

    let mut check_in_val = if patch.get("jam_masuk").is_some() {
        if patch_masuk.is_empty() {
            String::new()
        } else {
            format_date_time_str(&tanggal, patch_masuk)
        }
    } else if !cur_masuk.is_empty() {
        format_date_time_str(&tanggal, &cur_masuk)
    } else {
        String::new()
    };

    let in_min = parse_time_min(&check_in_val);

    let mut check_out_val = if patch.get("jam_pulang").is_some() {
        if patch_pulang.is_empty() {
            String::new()
        } else {
            let out_min = parse_time_min(patch_pulang).unwrap_or(0);
            let is_cross = match in_min {
                Some(in_m) => out_min < in_m,
                None => is_overnight && out_min < shift_in_min,
            };
            let target_out_date = if is_cross { &next_date } else { &tanggal };
            format_date_time_str(target_out_date, patch_pulang)
        }
    } else if !cur_pulang.is_empty() {
        let out_min = parse_time_min(&cur_pulang).unwrap_or(0);
        let is_cross = match in_min {
            Some(in_m) => out_min < in_m,
            None => is_overnight && out_min < shift_in_min,
        };
        let target_out_date = if is_cross { &next_date } else { &tanggal };
        format_date_time_str(target_out_date, &cur_pulang)
    } else {
        String::new()
    };

    let mut calculated_late = 0_i64;
    let mut calculated_early = 0_i64;
    let mut calculated_work = 0_i64;
    let mut calculated_overtime = 0_i64;
    let mut calculated_shortage = 0_i64;

    if matches!(
        status_kehadiran.as_str(),
        "Sakit" | "Izin" | "Dispen" | "Alfa"
    ) {
        check_in_val = String::new();
        check_out_val = String::new();
    } else {
        let in_m = parse_time_min(&check_in_val);
        let out_m = parse_time_min(&check_out_val);

        let mut duration = clock_duration(in_m, out_m);
        if let Some(value) = duration.as_mut() {
            if check_out_val.starts_with(&next_date)
                && check_in_val.starts_with(&tanggal)
                && next_date != tanggal
                && out_m >= in_m
            {
                *value += 1440;
            }
        }
        let daftar_hk_upd = super::hari_khusus::baca_daftar_hari_khusus(&transaction);
        let adalah_siswa_upd = super::hari_khusus::cek_personil_siswa(&transaction, &id_karyawan);
        let jpk_upd = super::hari_khusus::cari_jam_pulang_khusus_tanggal(
            &tanggal,
            adalah_siswa_upd,
            &daftar_hk_upd,
        );
        let recalc = recalc_with_shift_rules(&shift_rules, in_m, duration, jpk_upd.as_deref());
        calculated_late = recalc.late_minutes;
        calculated_early = recalc.early_minutes;
        calculated_work = recalc.work_minutes;
        calculated_overtime = recalc.overtime_minutes;
        calculated_shortage = recalc.shortage_minutes;
    }

    let status_absen = if !patch_absen.is_empty() {
        patch_absen.to_owned()
    } else if matches!(
        status_kehadiran.as_str(),
        "Sakit" | "Izin" | "Dispen" | "Alfa"
    ) {
        "Tidak Hadir".to_owned()
    } else if !check_in_val.is_empty() && !check_out_val.is_empty() {
        "Lengkap".to_owned()
    } else if !check_in_val.is_empty() {
        "Belum Pulang".to_owned()
    } else {
        "Perlu Verifikasi".to_owned()
    };

    transaction
        .execute(
            r#"
            UPDATE absensi_harian SET
              jam_masuk = ?,
              jam_pulang = ?,
              status_kehadiran = ?,
              status_absen = ?,
              keterangan = ?,
              sumber = 'Koreksi Admin',
              update_terakhir = ?,
              menit_terlambat = ?,
              menit_datang_awal = ?,
              jam_kerja = ?,
              lembur = ?,
              jam_kerja_kurang = ?
            WHERE id_sesi = ?;
            "#,
            params![
                check_in_val,
                check_out_val,
                status_kehadiran,
                status_absen,
                keterangan,
                now,
                calculated_late,
                calculated_early,
                calculated_work,
                calculated_overtime,
                calculated_shortage,
                id_sesi
            ],
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Edit Absensi', ?, ?, ?, ?, ?, 'Berhasil');",
            params![now, tanggal, id_karyawan, nama, id_sesi, format!("Diedit oleh Operator {operator}. Jam Masuk: '{check_in_val}', Jam Pulang: '{check_out_val}', Status: '{status_kehadiran}/{status_absen}'.")],
        )
        .map_err(|_| CommandError::internal())?;

    let current_revision = revision(&transaction, "attendance", id_sesi);
    let att_payload = attendance_json(&transaction, id_sesi).unwrap_or_else(|_| {
        json!({
            "id_sesi": id_sesi,
            "jam_masuk": check_in_val,
            "jam_pulang": check_out_val,
            "status_kehadiran": status_kehadiran,
            "status_absen": status_absen,
            "keterangan": keterangan,
        })
    });
    sync::enqueue(
        &transaction,
        &client_id,
        "attendance",
        "update",
        id_sesi,
        &att_payload,
        current_revision,
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": "Data absensi harian berhasil diperbarui." }))
}

pub fn delete_attendance(
    state: &MobileState,
    id_sesi: &str,
    operator: &str,
) -> Result<Value, CommandError> {
    delete_attendance_as(
        state,
        id_sesi,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn delete_attendance_as(
    state: &MobileState,
    id_sesi: &str,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;

    let current: Option<(String, String, String)> = transaction
        .query_row(
            "SELECT id_karyawan, tanggal, nama FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
            params![id_sesi],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((id_karyawan, tanggal, nama)) = current else {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Data absensi harian tidak ditemukan.",
        ));
    };
    reject_self_attendance_mutation(actor, &id_karyawan)?;

    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |r| r.get(0),
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "DELETE FROM absensi_harian WHERE id_sesi = ?;",
            params![id_sesi],
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Absensi', ?, ?, ?, ?, ?, 'Berhasil');",
            params![now, tanggal, id_karyawan, nama, id_sesi, format!("Dihapus oleh Operator {operator}.")],
        )
        .map_err(|_| CommandError::internal())?;

    let current_revision = revision(&transaction, "attendance", id_sesi);
    sync::enqueue(
        &transaction,
        &client_id,
        "attendance",
        "delete",
        id_sesi,
        &json!({ "id_sesi": id_sesi }),
        current_revision,
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": "Data absensi harian berhasil dihapus." }))
}

pub fn delete_log_scan(
    state: &MobileState,
    id_log: i64,
    operator: &str,
) -> Result<Value, CommandError> {
    delete_log_scan_as(
        state,
        id_log,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn delete_log_scan_as(
    state: &MobileState,
    id_log: i64,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;

    let current: Option<(String, String, String, String, String, String)> = transaction
        .query_row(
            "SELECT id_karyawan, tanggal_kerja, nama, jenis_scan, COALESCE(id_referensi, ''), COALESCE(status_proses, '') FROM log_scan WHERE id_log = ? LIMIT 1;",
            params![id_log],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((id_karyawan, tanggal, nama, jenis_scan_deleted, referensi, status_proses)) = current else {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Log scan tidak ditemukan.",
        ));
    };
    reject_self_attendance_mutation(actor, &id_karyawan)?;

    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |r| r.get(0),
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute("DELETE FROM log_scan WHERE id_log = ?;", params![id_log])
        .map_err(|_| CommandError::internal())?;

    // Log yang ditolak tidak pernah membentuk absensi, jadi menghapusnya tidak
    // boleh menyentuh absensi_harian sama sekali.
    if matches!(jenis_scan_deleted.as_str(), "Masuk" | "Pulang") && status_proses != "Ditolak" {
        rebuild_attendance_from_logs(
            &transaction,
            &client_id,
            &id_karyawan,
            &tanggal,
            &now,
            LogRemoval::ScanLog {
                kind: &jenis_scan_deleted,
                of_correction: referensi.starts_with("KOR-"),
            },
        )?;
    }

    // Riwayat asal ikut terhapus begitu tidak ada lagi log yang merujuknya.
    // Selama masih ada log lain dengan referensi sama — misalnya satu import
    // yang membuat baris Masuk DAN Pulang — riwayatnya dipertahankan supaya
    // log yang tersisa tidak menggantung tanpa asal-usul.
    //
    // Prefiks id_referensi membedakan sumbernya: `KOR-` koreksi admin,
    // `IMP-` import manual. ID penugasan backup tidak berawalan keduanya,
    // jadi penugasan backup tidak pernah ikut terhapus.
    if !referensi.is_empty() {
        let masih_dirujuk: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM log_scan WHERE COALESCE(id_referensi, '') = ?;",
                params![&referensi],
                |r| r.get(0),
            )
            .unwrap_or(0);

        if masih_dirujuk == 0 {
            if referensi.starts_with("KOR-") {
                let terhapus = transaction
                    .execute(
                        "DELETE FROM koreksi_admin WHERE id_referensi = ?;",
                        params![&referensi],
                    )
                    .unwrap_or(0);
                if terhapus > 0 {
                    let rev = revision(&transaction, "correction", &referensi);
                    sync::enqueue(
                        &transaction,
                        &client_id,
                        "correction",
                        "delete",
                        &referensi,
                        &json!({ "id_referensi": &referensi }),
                        rev,
                    )?;
                    transaction
                        .execute(
                            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Koreksi Admin', ?, ?, ?, ?, ?, 'Berhasil');",
                            params![now, tanggal, id_karyawan, nama, &referensi, format!("Ikut terhapus bersama log scan terakhir yang merujuknya (Operator {operator}).")],
                        )
                        .map_err(|_| CommandError::internal())?;
                }
            } else if referensi.starts_with("IMP-") {
                let terhapus = transaction
                    .execute(
                        "DELETE FROM import_offline WHERE event_key = ?;",
                        params![&referensi],
                    )
                    .unwrap_or(0);
                if terhapus > 0 {
                    let rev = revision(&transaction, "offline-import", &referensi);
                    sync::enqueue(
                        &transaction,
                        &client_id,
                        "offline-import",
                        "delete",
                        &referensi,
                        &json!({ "event_key": &referensi }),
                        rev,
                    )?;
                    transaction
                        .execute(
                            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Import Manual', ?, ?, ?, ?, ?, 'Berhasil');",
                            params![now, tanggal, id_karyawan, nama, &referensi, format!("Ikut terhapus bersama log scan terakhir yang merujuknya (Operator {operator}).")],
                        )
                        .map_err(|_| CommandError::internal())?;
                }
            }
        }
    }

    transaction
        .execute(
            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Log Scan', ?, ?, ?, ?, ?, 'Berhasil');",
            params![now, tanggal, id_karyawan, nama, id_log.to_string(), format!("Dihapus oleh Operator {operator}.")],
        )
        .map_err(|_| CommandError::internal())?;

    let current_revision = revision(&transaction, "log-scan", &id_log.to_string());
    sync::enqueue(
        &transaction,
        &client_id,
        "log-scan",
        "delete",
        &id_log.to_string(),
        &json!({ "id_log": id_log }),
        current_revision,
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": "Log scan berhasil dihapus." }))
}

pub fn delete_import_offline(
    state: &MobileState,
    event_key: &str,
    operator: &str,
) -> Result<Value, CommandError> {
    delete_import_offline_as(
        state,
        event_key,
        ActorContext {
            kode_operator: operator,
            is_superadmin: true,
            id_karyawan: None,
        },
    )
}

pub fn delete_import_offline_as(
    state: &MobileState,
    event_key: &str,
    actor: ActorContext<'_>,
) -> Result<Value, CommandError> {
    let operator = actor.kode_operator;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|_| CommandError::internal())?;

    type ImportRow = (String, String, String, String, String, String);
    let current: Option<ImportRow> = transaction
        .query_row(
            "SELECT id_unik, tanggal, COALESCE(nama, ''), COALESCE(jam_masuk, ''), COALESCE(jam_pulang, ''), COALESCE(status_proses, '') FROM import_offline WHERE event_key = ? LIMIT 1;",
            params![event_key],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((id_unik, tanggal, nama, jam_masuk, jam_pulang, status_proses)) = current else {
        return Err(CommandError::new(
            "OPERATIONAL_NOT_FOUND",
            "Data import offline tidak ditemukan.",
        ));
    };
    reject_self_attendance_mutation(actor, &id_unik)?;

    let now: String = transaction
        .query_row(
            "SELECT strftime('%Y-%m-%d %H:%M:%S','now','+7 hours');",
            [],
            |r| r.get(0),
        )
        .map_err(|_| CommandError::internal())?;

    transaction
        .execute(
            "DELETE FROM import_offline WHERE event_key = ?;",
            params![event_key],
        )
        .map_err(|_| CommandError::internal())?;

    // Baris "Gagal" (tertarik dari Web) tidak pernah menulis absensi maupun log.
    let pernah_diterapkan = status_proses != "Gagal";
    if pernah_diterapkan {
        transaction
            .execute(
                SQL_HAPUS_LOG_IMPORT,
                params![event_key, id_unik, tanggal, jam_masuk, jam_pulang],
            )
            .map_err(|_| CommandError::internal())?;

        rebuild_attendance_from_logs(
            &transaction,
            &client_id,
            &id_unik,
            &tanggal,
            &now,
            LogRemoval::Import,
        )?;
    }

    transaction
        .execute(
            "INSERT INTO audit_absensi (waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status) VALUES (?, 'Hapus Import Offline', ?, ?, ?, ?, ?, 'Berhasil');",
            params![now, tanggal, id_unik, nama, event_key, format!("Dihapus oleh Operator {operator}.")],
        )
        .map_err(|_| CommandError::internal())?;

    let current_revision = revision(&transaction, "offline-import", event_key);
    sync::enqueue(
        &transaction,
        &client_id,
        "offline-import",
        "delete",
        event_key,
        // `log_import` membuat cloud menghapus log mode pengganti dan log lama
        // berreferensi kosong milik baris ini saja.
        &json!({
            "event_key": event_key,
            "log_import": pernah_diterapkan.then(|| json!({
                "id_karyawan": id_unik, "tanggal_kerja": tanggal,
                "jam_masuk": jam_masuk, "jam_pulang": jam_pulang,
            })),
        }),
        current_revision,
    )?;

    transaction.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "pesan": "Data import offline berhasil dihapus." }))
}

#[cfg(test)]
mod tests {
    use std::sync::{Mutex, RwLock};

    use reqwest::Client;
    use serde_json::json;
    use tempfile::tempdir;

    use super::{
        create_backup, create_correction, dashboard_data, delete_backup, delete_log_scan,
        import_offline, laporan_kehadiran, rekap_per_tanggal, storage, validate_rentang_laporan,
        MobileState,
    };

    /// IDENTIK dengan `FIXTURE_REKAP_PER_TANGGAL` di
    /// `src/lib/services/report.test.ts`, begitu juga angka yang diharapkan.
    /// Senin: A dua sesi tepat waktu (sekali), B terlambat, C Sakit,
    /// D Dispensasi, E Alfa. Selasa: A sesi kedua terlambat, F Dispen, G Alfa
    /// sistem + scan Hadir, H Koreksi Admin "Hadir" tanpa jam. Minggu 4 Oktober
    /// di luar rentang.
    const FIXTURE_REKAP_PER_TANGGAL: &str = r#"
INSERT INTO absensi_harian (
  tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
  status_kehadiran, status_absen, sumber, update_terakhir,
  menit_terlambat, id_shift, bulan, tahun, id_sesi
) VALUES
  ('2026-10-04', 'A', 'A', 'X', '07:00', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-04 07:00:00', 0, 1, 'Oktober', 2026, 'a-04'),
  ('2026-10-05', 'A', 'A', 'X', '07:00', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-05 07:00:00', 0, 1, 'Oktober', 2026, 'a-05-1'),
  ('2026-10-05', 'A', 'A', 'X', '', '15:00', 'Hadir', 'Pulang', 'Scanner', '2026-10-05 15:00:00', 0, 1, 'Oktober', 2026, 'a-05-2'),
  ('2026-10-05', 'B', 'B', 'X', '07:20', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-05 07:20:00', 20, 1, 'Oktober', 2026, 'b-05'),
  ('2026-10-05', 'C', 'C', 'X', '', '', 'Sakit', 'Izin', 'Koreksi Admin', '2026-10-05 08:00:00', 0, 1, 'Oktober', 2026, 'c-05'),
  ('2026-10-05', 'D', 'D', 'X', '', '', 'Dispensasi', 'Izin', 'Koreksi Admin', '2026-10-05 08:00:00', 0, 1, 'Oktober', 2026, 'd-05'),
  ('2026-10-05', 'E', 'E', 'X', '', '', 'Alfa', 'Alfa', 'Generate Sistem', '2026-10-05 23:00:00', 0, 1, 'Oktober', 2026, 'e-05'),
  ('2026-10-06', 'A', 'A', 'X', '07:00', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-06 07:00:00', 0, 1, 'Oktober', 2026, 'a-06-1'),
  ('2026-10-06', 'A', 'A', 'X', '13:10', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-06 13:10:00', 10, 1, 'Oktober', 2026, 'a-06-2'),
  ('2026-10-06', 'F', 'F', 'X', '', '', 'Dispen', 'Izin', 'Koreksi Admin', '2026-10-06 08:00:00', 0, 1, 'Oktober', 2026, 'f-06'),
  ('2026-10-06', 'G', 'G', 'X', '', '', 'Alfa', 'Alfa', 'Generate Sistem', '2026-10-06 23:00:00', 0, 1, 'Oktober', 2026, 'g-06-1'),
  ('2026-10-06', 'G', 'G', 'X', '06:55', '', 'Hadir', 'Masuk', 'Scanner', '2026-10-06 06:55:00', 0, 1, 'Oktober', 2026, 'g-06-2'),
  ('2026-10-06', 'H', 'H', 'X', '', '', 'Hadir', 'Masuk', 'Koreksi Admin', '2026-10-06 09:00:00', 0, 1, 'Oktober', 2026, 'h-06');
"#;

    #[test]
    fn rekap_per_tanggal_menghitung_satu_orang_sekali_per_hari() {
        let directory = tempdir().expect("temporary directory");
        storage::initialize(directory.path()).expect("local schema");
        let connection = storage::database(directory.path()).expect("local database");
        connection
            .execute_batch(FIXTURE_REKAP_PER_TANGGAL)
            .expect("fixture rekap");

        let hasil = rekap_per_tanggal(&connection, "2026-10-05", "2026-10-11")
            .expect("rekap per tanggal");
        assert_eq!(
            hasil,
            vec![
                json!({"tanggal": "2026-10-05", "tepat_waktu": 1, "terlambat": 1, "sakit_izin": 2, "alfa": 1}),
                json!({"tanggal": "2026-10-06", "tepat_waktu": 2, "terlambat": 1, "sakit_izin": 1, "alfa": 0}),
            ]
        );
    }

    /// IDENTIK dengan `FIXTURE_LAPORAN_KEHADIRAN` di `report.test.ts`, dipasang
    /// di atas `FIXTURE_REKAP_PER_TANGGAL`. A aktif (Guru), B nonaktif tetapi
    /// punya catatan di rentang, Z nonaktif tanpa catatan. Libur 8 Oktober
    /// nonaktif; whitelist bertanggal 1 November di luar rentang.
    const FIXTURE_LAPORAN_KEHADIRAN: &str = r#"
INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif, jenis_personil) VALUES
  ('A', 'K-A', 'Ani', 'X', 1, 'Aktif', 'Guru'),
  ('B', 'K-B', 'Budi', 'X', 1, 'Nonaktif', 'Pegawai'),
  ('Z', 'K-Z', 'Zaki', 'X', 1, 'Nonaktif', 'Pegawai');
INSERT INTO tbl_hari_libur (tanggal, nama_libur, status_aktif) VALUES
  ('2026-10-07', 'Libur Uji', 1),
  ('2026-10-08', 'Libur Nonaktif', 0);
INSERT INTO hari_libur_whitelist (id, scope_type, scope_value, tanggal_libur, keterangan, status_aktif) VALUES
  ('w-semua', 'DIVISI', 'X', NULL, NULL, 1),
  ('w-luar', 'SHIFT', '1', '2026-11-01', NULL, 1);
"#;

    #[test]
    fn rentang_laporan_dibatasi_92_hari() {
        // Vektor sama dengan `laporan-kehadiran.test.ts`.
        assert_eq!(validate_rentang_laporan("2026-10-01", "2026-10-01"), Ok(()));
        assert_eq!(validate_rentang_laporan("2026-10-01", "2026-12-31"), Ok(()));
        assert_eq!(
            validate_rentang_laporan("2026-10-01", "2027-01-01"),
            Err("Rentang laporan paling panjang 92 hari.".to_owned())
        );
        assert_eq!(
            validate_rentang_laporan("2026-10-02", "2026-10-01"),
            Err("Tanggal selesai tidak boleh sebelum tanggal mulai.".to_owned())
        );
        assert_eq!(
            validate_rentang_laporan("2026-02-30", "2026-03-01"),
            Err("Tanggal laporan tidak valid.".to_owned())
        );
    }

    #[test]
    fn laporan_kehadiran_menggabung_sesi_dan_menyaring_personil() {
        let directory = tempdir().expect("temporary directory");
        storage::initialize(directory.path()).expect("local schema");
        let connection = storage::database(directory.path()).expect("local database");
        connection
            .execute_batch(FIXTURE_REKAP_PER_TANGGAL)
            .expect("fixture rekap");
        connection
            .execute_batch(FIXTURE_LAPORAN_KEHADIRAN)
            .expect("fixture laporan");

        let hasil = laporan_kehadiran(&connection, "2026-10-05", "2026-10-08")
            .expect("laporan kehadiran");
        let personil: Vec<_> = hasil["personil"]
            .as_array()
            .expect("personil")
            .iter()
            .map(|p| json!([p["id"], p["jenis"], p["aktif"]]))
            .collect();
        assert_eq!(
            personil,
            vec![json!(["A", "Guru", 1]), json!(["B", "Karyawan", 0])]
        );
        let hari = |id: &str, tanggal: &str, nilai: [i64; 6]| {
            json!({"id": id, "tanggal": tanggal, "hadir": nilai[0], "telat": nilai[1], "menit": nilai[1],
                "sakit": nilai[2], "izin": nilai[3], "dispensasi": nilai[4], "alfa": nilai[5]})
        };
        assert_eq!(
            hasil["hari"],
            json!([
                hari("A", "2026-10-05", [1, 0, 0, 0, 0, 0]),
                hari("A", "2026-10-06", [1, 10, 0, 0, 0, 0]),
                hari("B", "2026-10-05", [1, 20, 0, 0, 0, 0]),
                hari("C", "2026-10-05", [0, 0, 1, 0, 0, 0]),
                hari("D", "2026-10-05", [0, 0, 0, 0, 1, 0]),
                hari("E", "2026-10-05", [0, 0, 0, 0, 0, 1]),
                hari("F", "2026-10-06", [0, 0, 0, 0, 1, 0]),
                hari("G", "2026-10-06", [1, 0, 0, 0, 0, 1]),
                hari("H", "2026-10-06", [1, 0, 0, 0, 0, 0]),
            ])
        );
        assert_eq!(
            hasil["libur"],
            json!([{"tanggal": "2026-10-07", "nama": "Libur Uji"}])
        );
        let whitelist: Vec<_> = hasil["whitelist"]
            .as_array()
            .expect("whitelist")
            .iter()
            .map(|w| w["id"].clone())
            .collect();
        assert_eq!(whitelist, vec![json!("w-semua")]);
        assert_eq!(hasil["pengajuan"], json!([]));
    }

    #[test]
    fn filter_kelompok_personil_rekap_harian_dan_top_leaderboard() {
        use super::rekap_per_tanggal_kelompok;
        let (_dir, state) = fixture();
        let connection = storage::database(&state.data_dir).expect("local database");
        connection
            .execute_batch(FIXTURE_REKAP_PER_TANGGAL)
            .expect("fixture rekap");
        connection
            .execute_batch(FIXTURE_LAPORAN_KEHADIRAN)
            .expect("fixture laporan");

        let rekap_guru =
            rekap_per_tanggal_kelompok(&connection, "2026-10-05", "2026-10-06", "GURU")
                .expect("rekap guru");
        assert_eq!(
            rekap_guru,
            vec![
                json!({
                    "tanggal": "2026-10-05",
                    "tepat_waktu": 1,
                    "terlambat": 0,
                    "sakit_izin": 0,
                    "alfa": 0,
                }),
                json!({
                    "tanggal": "2026-10-06",
                    "tepat_waktu": 0,
                    "terlambat": 1,
                    "sakit_izin": 0,
                    "alfa": 0,
                }),
            ]
        );
        let rekap_siswa =
            rekap_per_tanggal_kelompok(&connection, "2026-10-05", "2026-10-06", "PESERTA_DIDIK")
                .expect("rekap siswa");
        assert!(rekap_siswa.is_empty());

        let top_guru = dashboard_data(
            &state,
            "top",
            &json!({
                "limit": 5,
                "kelompok": "GURU",
                "tanggal_mulai": "2026-10-05",
                "tanggal_selesai": "2026-10-06",
            }),
        )
        .expect("top guru");
        let top_arr = top_guru.as_array().expect("top array");
        assert_eq!(top_arr.len(), 1);
        assert_eq!(top_arr[0]["id_karyawan"], "A");
        assert_eq!(top_arr[0]["jenis_personil"], "Guru");
        assert_eq!(top_arr[0]["total_jam_kerja"], 0.0);

        let daily_guru = dashboard_data(
            &state,
            "daily",
            &json!({
                "tanggal_mulai": "2026-10-05",
                "tanggal_selesai": "2026-10-06",
                "kelompok": "GURU",
            }),
        )
        .expect("daily guru");
        let daily_arr = daily_guru.as_array().expect("daily array");
        assert!(!daily_arr.is_empty());
        assert!(daily_arr.iter().all(|r| r["jenis_personil"] == "Guru"));

        let err = dashboard_data(&state, "top", &json!({ "kelompok": "GURU_PTK" }));
        assert!(err.is_err());
    }

    /// Ekspresi Senin pekan berjalan yang dipakai `tren_mingguan` dan
    /// `getTrenMingguan`: hari Senin dan Minggu adalah tepi yang paling mudah
    /// meleset satu pekan.
    #[test]
    fn senin_pekan_berjalan_dari_hari_apa_pun() {
        let connection = rusqlite::Connection::open_in_memory().expect("memory db");
        for (hari, senin) in [
            ("2026-10-05", "2026-10-05"),
            ("2026-10-09", "2026-10-05"),
            ("2026-10-11", "2026-10-05"),
            ("2026-10-12", "2026-10-12"),
        ] {
            let dihitung: String = connection
                .query_row(
                    "SELECT date(?, 'weekday 0', '-6 days');",
                    [hari],
                    |row| row.get(0),
                )
                .expect("tanggal");
            assert_eq!(dihitung, senin, "Senin untuk {hari}");
        }
    }

    fn fixture() -> (tempfile::TempDir, MobileState) {
        let directory = tempdir().expect("temporary directory");
        storage::initialize(directory.path()).expect("local schema");
        let connection = storage::database(directory.path()).expect("local database");
        connection
            .execute_batch(
                r#"
        INSERT INTO tbl_shift (
          id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang,
          jam_kerja_normal_menit, istirahat_menit, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit
        ) VALUES 
          (1, 1, 'Shift Pagi', '07:00', '15:00', 420, 60, 120, 60, 15, 240),
          (2, 2, 'Shift Siang', '15:00', '23:00', 420, 60, 120, 60, 15, 240);
        INSERT INTO master_data (
          id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif
        ) VALUES 
          ('K001', 'K001', 'Karyawan Test', 'Dapur', 1, 'Aktif'),
          ('K002', 'K002', 'Karyawan Pengganti', 'Dapur', 1, 'Aktif');
        INSERT INTO absensi_harian (
          tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
          status_kehadiran, status_absen, keterangan, sumber, update_terakhir,
          menit_terlambat, menit_datang_awal, jam_kerja, lembur,
          jam_kerja_kurang, id_shift, bulan, tahun, id_sesi, mode_tugas,
          id_backup, id_karyawan_asal, tanggal_tugas
        ) VALUES (
          '2026-08-12', 'K001', 'Karyawan Test', 'Dapur',
          '2026-08-12 07:00:00', '2026-08-12 16:00:00', 'Hadir', 'Lengkap',
          'Pulang Lembur', 'Scanner', '2026-08-12 16:00:00', 0, 0,
          420, 60, 0, 1, 'Agustus', 2026, 'NORMAL-20260812-K001-1',
          'NORMAL', '', '', '2026-08-12'
        );
        INSERT INTO log_scan (
          timestamp_scan, tanggal_kerja, jam_scan, id_karyawan, nama, divisi,
          jenis_scan, status_proses, sumber_data, catatan_sistem, keterangan,
          menit_terlambat, menit_datang_awal, id_referensi, kode_operator
        ) VALUES (
          '2026-08-13 00:30:00', '2026-08-12', '00:30:00', 'K001',
          'Karyawan Test', 'Dapur', 'Pulang', 'Berhasil', 'Scanner',
          'Pulang shift malam', 'Pulang Lembur', 0, 0, '', 'SPD001'
        );
        "#,
            )
            .expect("dashboard seed");
        let state = MobileState {
            server_origin: RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: directory.path().to_path_buf(),
            http: Client::new(),
            turso_config: RwLock::new(None),
            session: Mutex::new(None),
            vault_lock: Mutex::new(()),
        };
        (directory, state)
    }

    #[test]
    fn dashboard_reads_status_minutes_and_work_date_without_reinterpreting_them() {
        let (_directory, state) = fixture();
        let daily = dashboard_data(&state, "daily", &json!({"tanggal": "2026-08-12"}))
            .expect("daily report");
        let daily_row = daily
            .as_array()
            .and_then(|rows| rows.first())
            .expect("daily row");
        assert_eq!(daily_row["status_absen"], "Lengkap");
        assert_eq!(daily_row["jam_kerja"], 420);
        assert_eq!(daily_row["lembur"], 60);

        let monthly = dashboard_data(
            &state,
            "monthly",
            &json!({"bulan": "Agustus", "tahun": 2026}),
        )
        .expect("monthly report");
        let monthly_row = monthly
            .as_array()
            .and_then(|rows| rows.first())
            .expect("monthly row");
        assert_eq!(monthly_row["totalJamKerja"], 7.0);
        assert_eq!(monthly_row["totalLembur"], 1.0);

        let history = dashboard_data(&state, "scan-history", &json!({"tanggal": "2026-08-12"}))
            .expect("scan history");
        let history_row = history
            .as_array()
            .and_then(|rows| rows.first())
            .expect("history row");
        assert_eq!(history_row["tanggal_kerja"], "2026-08-12");
        assert_eq!(history_row["timestamp_scan"], "2026-08-13 00:30:00");
    }

    #[test]
    fn create_backup_and_correction_workflow_in_rust() {
        let (_directory, state) = fixture();

        // 1. Buat Penugasan Backup
        let backup_draft = json!({
            "tanggal_tugas": "15/08/2026",
            "id_karyawan_asal": "K001",
            "id_karyawan_pengganti": "K002",
            "id_shift_backup": 2,
            "alasan_backup": "Sakit",
            "kode_operator": "SPD001",
        });
        let backup_res = create_backup(&state, &backup_draft, "SPD001").expect("create backup");
        assert!(
            backup_res["sukses"].as_bool().unwrap_or(false),
            "backup harus sukses"
        );
        let id_backup = backup_res["id_backup"]
            .as_str()
            .expect("id_backup harus ada")
            .to_owned();

        // 2. Buat Koreksi Admin Entri Manual untuk Karyawan Pengganti (Shift 2)
        // Jam 15:30 seharusnya masuk ke window Shift 2 (15:00-23:00) bukan Shift 1 (07:00-15:00)
        let correction_draft = json!({
            "tanggal": "15/08/2026",
            "id_karyawan": "K002",
            "jenis_koreksi": "Terlambat",
            "jam_koreksi": "15:30",
            "keterangan_admin": "Koreksi manual hadir shift 2",
            "kode_operator": "SPD001",
            "id_shift": 2,
            "mode_tugas": "PENGGANTI",
        });
        let corr_res =
            create_correction(&state, &correction_draft, "SPD001").expect("create correction");
        assert!(
            corr_res["sukses"].as_bool().unwrap_or(false),
            "koreksi harus sukses"
        );

        // Verifikasi ke DB: absensi_harian harus mode PENGGANTI dengan shift 2
        let connection = storage::database(&state.data_dir).expect("db");
        let (mode, shift): (String, i64) = connection
            .query_row(
                "SELECT mode_tugas, id_shift FROM absensi_harian WHERE id_karyawan = 'K002' AND tanggal = '2026-08-15' LIMIT 1;",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("absensi harus ada setelah koreksi");
        assert_eq!(
            mode, "PENGGANTI",
            "mode_tugas harus PENGGANTI karena backup aktif"
        );
        assert_eq!(shift, 2, "id_shift harus 2 (shift backup)");
        assert_eq!(id_backup.is_empty(), false, "id_backup tidak boleh kosong");
    }

    #[test]
    fn import_offline_persists_separate_rows_for_normal_and_backup_shifts() {
        let (_directory, state) = fixture();

        // 1. Buat penugasan backup
        let backup_draft = json!({
            "tanggal_tugas": "2026-08-15",
            "id_karyawan_asal": "K001",
            "id_karyawan_pengganti": "K002",
            "id_shift_backup": 2,
            "kode_operator": "SPD001",
        });
        create_backup(&state, &backup_draft, "SPD001").expect("create backup");

        // 2. Import offline 2 baris (Shift 1 & Shift 2) pada tanggal yang sama
        let rows = vec![
            json!({
                "tanggal": "15/08/2026",
                "id_unik": "K002",
                "jam_masuk": "07:00",
                "jam_pulang": "15:00",
                "status_kehadiran": "Hadir",
            }),
            json!({
                "tanggal": "15/08/2026",
                "id_unik": "K002",
                "jam_masuk": "15:00",
                "jam_pulang": "23:00",
                "status_kehadiran": "Hadir",
            }),
        ];
        let import_res = import_offline(&state, &rows, "SPD001").expect("import offline");
        assert_eq!(import_res["berhasil"], 2);
        assert_eq!(import_res["gagal"], 0);
    }

    #[test]
    fn import_ulang_baris_sama_memakai_ulang_event_tanpa_dobel() {
        let (_directory, state) = fixture();
        let rows = vec![json!({
            "tanggal": "14/08/2026",
            "id_unik": "K001",
            "jam_masuk": "07:00",
            "jam_pulang": "15:00",
            "status_kehadiran": "Hadir",
        })];
        let pertama = import_offline(&state, &rows, "SPD001").expect("import pertama");
        let kedua = import_offline(&state, &rows, "SPD001").expect("import kedua");
        assert_eq!(pertama["berhasil"], 1, "{pertama}");
        assert_eq!(kedua["berhasil"], 1, "{kedua}");
        assert_eq!(pertama["results"][0]["eventKey"], kedua["results"][0]["eventKey"]);

        let connection = storage::database(&state.data_dir).expect("local database");
        let hitung = |sql: &str| -> i64 { connection.query_row(sql, [], |row| row.get(0)).expect(sql) };
        assert_eq!(
            hitung("SELECT COUNT(*) FROM import_offline WHERE id_unik = 'K001' AND tanggal = '2026-08-14';"),
            1
        );
        assert_eq!(
            hitung("SELECT COUNT(*) FROM log_scan WHERE id_karyawan = 'K001' AND tanggal_kerja = '2026-08-14';"),
            2,
            "satu Masuk dan satu Pulang"
        );
    }

    #[test]
    fn status_backup_dipelihara_saat_backup_dibuat_dan_dibatalkan() {
        let (_directory, state) = fixture();

        let res = create_backup(
            &state,
            &json!({
                "tanggal_tugas": "2099-08-15",
                "id_karyawan_asal": "K001",
                "id_karyawan_pengganti": "K002",
                "id_shift_backup": 2,
                "kode_operator": "SPD001",
            }),
            "SPD001",
        )
        .expect("create backup");
        let id_backup = res["id_backup"].as_str().expect("id_backup").to_owned();

        let baca = |state: &MobileState, id: &str| -> String {
            let connection = storage::database(&state.data_dir).expect("local database");
            connection
                .query_row(
                    "SELECT COALESCE(status_backup, 'NORMAL') FROM master_data WHERE id_unik = ?;",
                    [id],
                    |row| row.get(0),
                )
                .expect("status backup")
        };

        // Pengganti ditandai BACKUP; karyawan asal tetap NORMAL.
        assert_eq!(baca(&state, "K002"), "BACKUP");
        assert_eq!(baca(&state, "K001"), "NORMAL");

        // master_data ikut disinkronkan, jadi perubahannya wajib punya outbox.
        {
            let connection = storage::database(&state.data_dir).expect("local database");
            let jumlah: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'employee' AND operation = 'update' AND entity_key = 'K002';",
                    [],
                    |row| row.get(0),
                )
                .expect("outbox employee");
            assert_eq!(jumlah, 1);
        }

        super::cancel_backup(&state, &id_backup, "SPD001").expect("cancel backup");
        assert_eq!(baca(&state, "K002"), "NORMAL");
    }

    #[test]
    fn import_menghitung_telat_dari_jam_masuk() {
        let (_directory, state) = fixture();
        {
            // Shift malam 22:00 dengan batas tepat waktu 60 menit dan toleransi
            // terlambat 60 menit: tepat waktu 21:00–22:00, terlambat sejak
            // 22:00 dan masih diterima sampai 23:00.
            let connection = storage::database(&state.data_dir).expect("local database");
            connection
                .execute_batch(
                    r#"
        INSERT INTO tbl_shift (
          id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang,
          jam_kerja_normal_menit, istirahat_menit, awal_absen_menit,
          batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit,
          buffer_shift_malam_menit
        ) VALUES (5, 5, 'Shift Malam', '22:00', '06:00', 420, 60, 120, 60, 60, 240, 120);
        UPDATE master_data SET id_shift = 5 WHERE id_unik = 'K001';
        "#,
                )
                .expect("seed shift malam");
        }

        // Lewat dari jam masuk + toleransi: import ditolak seperti scanner.
        let ditolak = vec![json!({
            "tanggal": "20/08/2026",
            "id_unik": "K001",
            "jam_masuk": "23:01",
            "status_kehadiran": "Hadir",
        })];
        let hasil = import_offline(&state, &ditolak, "SPD001").expect("import offline");
        assert_eq!(hasil["gagal"], 1, "import seharusnya ditolak: {hasil}");

        let rows = vec![json!({
            "tanggal": "20/08/2026",
            "id_unik": "K001",
            "jam_masuk": "22:10",
            "status_kehadiran": "Hadir",
        })];
        let hasil = import_offline(&state, &rows, "SPD001").expect("import offline");
        assert_eq!(hasil["gagal"], 0, "import ditolak: {hasil}");

        let connection = storage::database(&state.data_dir).expect("local database");
        let telat: i64 = connection
            .query_row(
                "SELECT menit_terlambat FROM absensi_harian WHERE id_karyawan = 'K001' AND tanggal = '2026-08-20';",
                [],
                |row| row.get(0),
            )
            .expect("baris absensi");
        // 22:10 - 22:00 = 10 menit, diukur dari jam masuk.
        assert_eq!(telat, 10);
    }

    #[test]
    fn import_di_jendela_tepat_waktu_tidak_telat() {
        let (_directory, state) = fixture();
        {
            let connection = storage::database(&state.data_dir).expect("local database");
            connection
                .execute_batch(
                    r#"
        INSERT INTO tbl_shift (
          id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang,
          jam_kerja_normal_menit, istirahat_menit, awal_absen_menit,
          batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit,
          buffer_shift_malam_menit
        ) VALUES (5, 5, 'Shift Malam', '22:00', '06:00', 420, 60, 120, 60, 60, 240, 120);
        UPDATE master_data SET id_shift = 5 WHERE id_unik = 'K001';
        "#,
                )
                .expect("seed shift malam");
        }

        // Di jendela Tepat Waktu (21:00–22:00): 0 menit terlambat, dan menit
        // sebelum jam masuk tercatat sebagai datang awal.
        let rows = vec![json!({
            "tanggal": "20/08/2026",
            "id_unik": "K001",
            "jam_masuk": "21:30",
            "status_kehadiran": "Hadir",
        })];
        let hasil = import_offline(&state, &rows, "SPD001").expect("import offline");
        assert_eq!(hasil["gagal"], 0, "import ditolak: {hasil}");

        let connection = storage::database(&state.data_dir).expect("local database");
        let (telat, awal): (i64, i64) = connection
            .query_row(
                "SELECT menit_terlambat, menit_datang_awal FROM absensi_harian WHERE id_karyawan = 'K001' AND tanggal = '2026-08-20';",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("baris absensi");
        assert_eq!((telat, awal), (0, 30));
    }

    #[test]
    fn test_shift_multi_session_crud() {
        let (_directory, state) = fixture();

        // 1. Update Shift 2 dengan izinkan_multi_sesi = 1
        let shift2_draft = json!({
            "kode_shift": 2,
            "nama_shift": "Shift 2 Siang",
            "jam_masuk": "15:00",
            "jam_pulang": "23:00",
            "awal_absen_menit": 120,
            "batas_masuk_menit": 60,
            "toleransi_masuk_menit": 15,
            "jam_kerja_normal_menit": 480,
            "istirahat_menit": 60,
            "batas_pulang_menit": 240,
            "offset_istirahat_mulai": 240,
            "offset_generate_alfa": 180,
            "buffer_shift_malam_menit": 120,
            "izinkan_multi_sesi": 1,
        });
        super::super::operational::update_shift(&state, 2, &shift2_draft).expect("update shift 2");

        // 2. List shifts dan verifikasi izinkan_multi_sesi bernilai 1
        let shifts = super::super::operational::list_shifts(&state).expect("list shifts");
        let shift2 = shifts
            .as_array()
            .and_then(|arr| arr.iter().find(|s| s["id_shift"] == 2))
            .expect("shift 2 must exist");
        assert_eq!(
            shift2["izinkan_multi_sesi"], 1,
            "izinkan_multi_sesi must be 1"
        );
    }

    #[test]
    fn test_holiday_crud_and_alfa_settings() {
        let (_directory, state) = fixture();

        // 1. Create holiday
        let create_res = super::super::operational::create_holiday(
            &state,
            &json!({
                "tanggal": "2026-08-17",
                "nama_libur": "Hari Kemerdekaan RI",
                "jenis_libur": "Libur Nasional",
                "keterangan": "HUT RI ke-81",
                "status_aktif": 1,
            }),
        )
        .expect("create holiday");
        let id_libur = create_res["id_libur"].as_i64().expect("id_libur");

        // 2. List holidays
        let list = super::super::operational::list_holidays(&state).expect("list holidays");
        let list_arr = list.as_array().expect("array");
        assert_eq!(list_arr.len(), 1);
        assert_eq!(list_arr[0]["nama_libur"], "Hari Kemerdekaan RI");

        // 3. Update holiday
        super::super::operational::update_holiday(
            &state,
            id_libur,
            &json!({
                "tanggal": "2026-08-17",
                "nama_libur": "Hari Kemerdekaan RI",
                "jenis_libur": "Libur Nasional",
                "keterangan": "Updated",
                "status_aktif": 0,
            }),
        )
        .expect("update holiday");

        let list_after_update =
            super::super::operational::list_holidays(&state).expect("list holidays");
        assert_eq!(list_after_update.as_array().unwrap()[0]["status_aktif"], 0);

        // 4. Alfa settings
        let s1 = super::super::operational::get_alfa_settings(&state).expect("get alfa");
        assert_eq!(s1["enabled"], true);

        super::super::operational::save_alfa_settings(&state, false).expect("save alfa false");
        let s2 = super::super::operational::get_alfa_settings(&state).expect("get alfa");
        assert_eq!(s2["enabled"], false);

        // 5. Delete holiday
        super::super::operational::delete_holiday(&state, id_libur).expect("delete holiday");
        let list_empty = super::super::operational::list_holidays(&state).expect("list holidays");
        assert_eq!(list_empty.as_array().unwrap().len(), 0);
    }

    #[test]
    fn test_scanner_holiday_rejection() {
        let (_directory, state) = fixture();

        // Add employee
        let emp_res = super::super::operational::create_employee(
            &state,
            &json!({
                "id_unik": "EMP_LIBUR_01",
                "kode_karyawan": "KW_LIBUR",
                "nama": "Karyawan Libur",
                "divisi": "Produksi",
                "id_shift": 1,
            }),
        )
        .expect("create employee");
        let token = emp_res["token_absensi"].as_str().unwrap();

        // Create active holiday on 2026-08-17
        let _ = super::super::operational::create_holiday(
            &state,
            &json!({
                "tanggal": "2026-08-17",
                "nama_libur": "HUT RI",
                "jenis_libur": "Libur Nasional",
                "status_aktif": 1,
            }),
        )
        .expect("create holiday");

        // Submit scan on holiday
        let moment = super::super::time_policy::LocalMoment {
            timestamp: "2026-08-17 07:00:00".to_owned(),
            date: "2026-08-17".to_owned(),
            time: "07:00:00".to_owned(),
        };
        let scan_res = super::super::scanner::submit_at(
            &state,
            &json!({
                "qrContent": format!("EMP_LIBUR_01|{token}"),
            }),
            "OP001",
            moment,
        )
        .expect("scanner submit");

        assert_eq!(scan_res["status"], "Ditolak");
        assert!(scan_res["pesan"]
            .as_str()
            .unwrap()
            .contains("Hari Libur (HUT RI - Libur Nasional)"));
    }

    /// Seed satu log scan dan kembalikan `id_log`-nya.
    fn seed_log(
        state: &MobileState,
        id_karyawan: &str,
        tanggal_kerja: &str,
        timestamp: &str,
        jenis: &str,
        status: &str,
    ) -> i64 {
        let connection = storage::database(&state.data_dir).expect("db");
        let jam = timestamp.chars().skip(11).collect::<String>();
        connection
            .execute(
                "INSERT INTO log_scan (timestamp_scan, tanggal_kerja, jam_scan, id_karyawan, nama, divisi, jenis_scan, status_proses, sumber_data, id_referensi, kode_operator) VALUES (?, ?, ?, ?, 'Uji', 'Dapur', ?, ?, 'Scanner', '', 'SPD001');",
                rusqlite::params![timestamp, tanggal_kerja, jam, id_karyawan, jenis, status],
            )
            .expect("seed log");
        connection.last_insert_rowid()
    }

    fn attendance_events(state: &MobileState) -> Vec<(String, String)> {
        let connection = storage::database(&state.data_dir).expect("db");
        let mut statement = connection
            .prepare(
                "SELECT operation, entity_key FROM desktop_sync_outbox WHERE domain = 'attendance' ORDER BY created_at, event_id;",
            )
            .expect("outbox query");
        let rows = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .expect("outbox rows");
        rows.collect::<Result<_, _>>().expect("outbox events")
    }

    /// Log "Scan Ditolak" tidak pernah membentuk absensi. Dulu menghapusnya
    /// ikut mencocokkan `tanggal = date(?, '-1 day')` dan menghapus absensi
    /// KEMARIN beserta event `attendance/delete` ke cloud.
    #[test]
    fn hapus_log_ditolak_tidak_menyentuh_absensi_kemarin() {
        let (_directory, state) = fixture();
        let id_log = seed_log(
            &state,
            "K001",
            "2026-08-13",
            "2026-08-13 07:05:00",
            "Scan Ditolak",
            "Ditolak",
        );

        delete_log_scan(&state, id_log, "SPD001").expect("hapus log ditolak");

        let connection = storage::database(&state.data_dir).expect("db");
        let masih_ada: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM absensi_harian WHERE id_sesi = 'NORMAL-20260812-K001-1';",
                [],
                |row| row.get(0),
            )
            .expect("hitung absensi");
        assert_eq!(masih_ada, 1, "absensi kemarin tidak boleh ikut terhapus");
        assert!(attendance_events(&state).is_empty());
    }

    /// Menghapus log scanner biasa tidak boleh menimpa baris Koreksi Admin.
    #[test]
    fn hapus_log_scanner_tidak_menimpa_koreksi_admin() {
        let (_directory, state) = fixture();
        storage::database(&state.data_dir)
            .expect("db")
            .execute(
                "UPDATE absensi_harian SET sumber = 'Koreksi Admin' WHERE id_sesi = 'NORMAL-20260812-K001-1';",
                [],
            )
            .expect("tandai koreksi");
        let id_log = seed_log(
            &state,
            "K001",
            "2026-08-12",
            "2026-08-12 07:00:00",
            "Masuk",
            "Berhasil",
        );

        delete_log_scan(&state, id_log, "SPD001").expect("hapus log masuk");

        let jam_masuk: String = storage::database(&state.data_dir)
            .expect("db")
            .query_row(
                "SELECT jam_masuk FROM absensi_harian WHERE id_sesi = 'NORMAL-20260812-K001-1';",
                [],
                |row| row.get(0),
            )
            .expect("baris koreksi");
        assert_eq!(jam_masuk, "2026-08-12 07:00:00");
        assert!(attendance_events(&state).is_empty());
    }

    /// Pulang shift malam jatuh pada hari berikutnya. Dulu jam pulang yang
    /// dibangun ulang memakai tanggal mulai shift.
    #[test]
    fn hapus_log_pulang_shift_malam_memakai_tanggal_berikutnya() {
        let (_directory, state) = fixture();
        storage::database(&state.data_dir)
            .expect("db")
            .execute_batch(
                r#"
        INSERT INTO tbl_shift (
          id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang,
          jam_kerja_normal_menit, istirahat_menit, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit
        ) VALUES (3, 3, 'Shift Malam', '22:00', '06:00', 420, 60, 120, 60, 15, 240);
        INSERT INTO absensi_harian (
          tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
          status_kehadiran, status_absen, sumber, update_terakhir, id_shift,
          bulan, tahun, id_sesi, mode_tugas
        ) VALUES (
          '2026-08-20', 'K002', 'Karyawan Pengganti', 'Dapur',
          '2026-08-20 22:00:00', '2026-08-21 06:00:00', 'Hadir', 'Lengkap',
          'Scanner', '2026-08-21 06:00:00', 3, 'Agustus', 2026,
          'NORMAL-20260820-K002-1', 'NORMAL'
        );
        "#,
            )
            .expect("seed shift malam");
        seed_log(&state, "K002", "2026-08-20", "2026-08-20 22:00:00", "Masuk", "Berhasil");
        seed_log(&state, "K002", "2026-08-20", "2026-08-21 05:50:00", "Pulang", "Berhasil");
        let terakhir = seed_log(
            &state,
            "K002",
            "2026-08-20",
            "2026-08-21 06:00:00",
            "Pulang",
            "Berhasil",
        );

        delete_log_scan(&state, terakhir, "SPD001").expect("hapus pulang terakhir");

        let (masuk, pulang): (String, String) = storage::database(&state.data_dir)
            .expect("db")
            .query_row(
                "SELECT jam_masuk, jam_pulang FROM absensi_harian WHERE id_sesi = 'NORMAL-20260820-K002-1';",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("baris shift malam");
        assert_eq!(masuk, "2026-08-20 22:00:00");
        assert_eq!(pulang, "2026-08-21 05:50:00");
        assert_eq!(
            attendance_events(&state),
            vec![("update".to_owned(), "NORMAL-20260820-K002-1".to_owned())]
        );
    }

    /// Log terakhir yang dihapus menghapus barisnya dan mendaftarkan tepat
    /// satu event delete untuk sesi itu, tanpa menyentuh hari lain.
    #[test]
    fn hapus_satu_satunya_log_menghapus_baris_dengan_event_delete() {
        let (_directory, state) = fixture();
        storage::database(&state.data_dir)
            .expect("db")
            .execute_batch(
                r#"
        INSERT INTO absensi_harian (
          tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
          status_kehadiran, status_absen, sumber, update_terakhir, id_shift,
          bulan, tahun, id_sesi, mode_tugas
        ) VALUES (
          '2026-08-13', 'K001', 'Karyawan Test', 'Dapur',
          '2026-08-13 07:00:00', '', 'Hadir', 'Belum Pulang',
          'Scanner', '2026-08-13 07:00:00', 1, 'Agustus', 2026,
          'NORMAL-20260813-K001-1', 'NORMAL'
        );
        "#,
            )
            .expect("seed absensi");
        let id_log = seed_log(&state, "K001", "2026-08-13", "2026-08-13 07:00:00", "Masuk", "Berhasil");

        delete_log_scan(&state, id_log, "SPD001").expect("hapus log masuk");

        let connection = storage::database(&state.data_dir).expect("db");
        let tersisa: Vec<String> = connection
            .prepare("SELECT id_sesi FROM absensi_harian WHERE id_karyawan = 'K001' ORDER BY tanggal;")
            .expect("query")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<Result<_, _>>()
            .expect("ids");
        assert_eq!(tersisa, vec!["NORMAL-20260812-K001-1".to_owned()]);
        assert_eq!(
            attendance_events(&state),
            vec![("delete".to_owned(), "NORMAL-20260813-K001-1".to_owned())]
        );
    }

    /// Penugasan backup yang sudah dipakai absensi tidak boleh dihapus permanen;
    /// membatalkannya menyimpan jejak, menghapusnya membuat `id_backup` menggantung.
    #[test]
    fn hapus_backup_ditolak_bila_sudah_dipakai_absensi() {
        let (_directory, state) = fixture();
        let backup = create_backup(
            &state,
            &json!({
                "tanggal_tugas": "2026-08-16",
                "id_karyawan_asal": "K001",
                "id_karyawan_pengganti": "K002",
                "id_shift_backup": 2,
                "kode_operator": "SPD001",
            }),
            "SPD001",
        )
        .expect("create backup");
        let id_backup = backup["id_backup"].as_str().expect("id_backup").to_owned();
        storage::database(&state.data_dir)
            .expect("db")
            .execute(
                "INSERT INTO absensi_harian (tanggal, id_karyawan, nama, kelas_divisi, status_kehadiran, status_absen, sumber, update_terakhir, id_shift, bulan, tahun, id_sesi, mode_tugas, id_backup) VALUES ('2026-08-16', 'K002', 'Karyawan Pengganti', 'Dapur', 'Hadir', 'Belum Pulang', 'Scanner', '2026-08-16 15:00:00', 2, 'Agustus', 2026, 'PENGGANTI-20260816-K002-2', 'PENGGANTI', ?);",
                [&id_backup],
            )
            .expect("absensi pengganti");

        let error = delete_backup(&state, &id_backup, "SPD001").expect_err("harus ditolak");
        assert_eq!(error.code, "OPERATIONAL_BACKUP_IN_USE");

        storage::database(&state.data_dir)
            .expect("db")
            .execute("DELETE FROM absensi_harian WHERE id_backup = ?;", [&id_backup])
            .expect("lepas absensi");
        delete_backup(&state, &id_backup, "SPD001").expect("backup tanpa absensi boleh dihapus");
    }

    /// Vektor yang sama dengan `src/lib/validations/operational.test.ts`.
    #[test]
    fn validasi_operasional_vektor_kembar() {
        const HARI_INI: &str = "2026-10-23";
        const JAM_SEKARANG: &str = "06:30";
        let masa_depan = "Tanggal 2026-10-24 belum terjadi; absensi berjam hanya boleh untuk hari ini atau sebelumnya.";
        let koreksi = |tanggal: &str, jenis: &str, jam: &str| {
            super::validasi_koreksi(tanggal, "K001", jenis, jam, HARI_INI).err()
        };
        assert_eq!(koreksi("2026-10-20", "Lupa Absen Masuk", "07:10"), None);
        assert_eq!(
            koreksi("2026-02-30", "Lupa Absen Masuk", "07:10").as_deref(),
            Some("Data Koreksi Admin tidak valid.")
        );
        assert_eq!(
            koreksi("2026-10-20", "Cuti", "07:10").as_deref(),
            Some("Data Koreksi Admin tidak valid.")
        );
        assert_eq!(
            koreksi("2026-10-20", "Lupa Absen Masuk", "").as_deref(),
            Some("Jenis koreksi 'Lupa Absen Masuk' wajib menyertakan jam koreksi (HH:mm).")
        );
        for jam in ["99:99", "7:10"] {
            assert_eq!(
                koreksi("2026-10-20", "Lupa Absen Masuk", jam).as_deref(),
                Some("Jam koreksi harus berformat HH:mm.")
            );
        }
        assert_eq!(
            koreksi("2026-10-24", "Lupa Absen Masuk", "07:10").as_deref(),
            Some(masa_depan)
        );
        assert_eq!(koreksi("2026-10-24", "Sakit", ""), None);

        let baris = |tanggal: &str, id: &str, masuk: &str, pulang: &str, status: &str, absen: &str| {
            super::validasi_baris_import(tanggal, id, masuk, pulang, status, absen, HARI_INI, JAM_SEKARANG).err()
        };
        assert_eq!(baris("2026-10-20", "K001", "07:00", "15:00:00", "Hadir", ""), None);
        assert_eq!(
            baris("2026-10-20", "", "07:00", "15:00:00", "Hadir", "").as_deref(),
            Some("Tanggal atau ID tidak valid.")
        );
        assert_eq!(
            baris("2026-10-20", "K001", "07:00", "15:00:00", "hadir", "").as_deref(),
            Some("Status kehadiran 'hadir' tidak dikenal.")
        );
        assert_eq!(
            baris("2026-10-20", "K001", "07:00", "15:00:00", "Hadir", "Cuti").as_deref(),
            Some("Status absen 'Cuti' tidak dikenal.")
        );
        for masuk in ["", "07:0é"] {
            let pulang = if masuk.is_empty() { "" } else { "15:00:00" };
            assert_eq!(
                baris("2026-10-20", "K001", masuk, pulang, "Hadir", "").as_deref(),
                Some("Jam masuk/pulang tidak valid.")
            );
        }
        assert_eq!(
            baris("2026-10-24", "K001", "07:00", "15:00:00", "Hadir", "").as_deref(),
            Some(masa_depan)
        );
        assert_eq!(baris("2026-10-20", "K001", "garbage", "", "Sakit", ""), None);
        assert_eq!(baris("2026-10-24", "K001", "07:00", "15:00:00", "Izin", ""), None);
        // Shift malam diimpor pagi hari dengan tanggal pagi itu.
        assert_eq!(
            baris(HARI_INI, "K001", "22:00", "", "Hadir", "").as_deref(),
            Some("Jam masuk 22:00 pada 2026-10-23 belum terjadi. Untuk shift malam, isi tanggal hari shift dimulai.")
        );
        assert_eq!(baris(HARI_INI, "K001", "06:30:00", "", "Hadir", ""), None);
        assert_eq!(baris(HARI_INI, "K001", "", "23:00", "Hadir", ""), None);
    }

    #[test]
    fn import_bukan_hadir_tanpa_jam_dan_tanggal_mendatang_ditolak() {
        let (_directory, state) = fixture();
        let hasil = import_offline(
            &state,
            &[
                json!({ "tanggal": "2026-08-20", "id_unik": "K001", "jam_masuk": "07:00", "jam_pulang": "15:00", "status_kehadiran": "Sakit", "status_absen": "Lengkap" }),
                json!({ "tanggal": "2099-01-01", "id_unik": "K002", "jam_masuk": "07:00", "status_kehadiran": "Hadir" }),
            ],
            "SPD001",
        )
        .expect("import offline");
        assert_eq!(hasil["berhasil"], 1, "{hasil}");
        assert!(hasil["results"][1]["pesan"]
            .as_str()
            .unwrap_or("")
            .contains("belum terjadi"));

        let connection = storage::database(&state.data_dir).expect("db");
        let (masuk, pulang, kerja, absen): (String, String, i64, String) = connection
            .query_row(
                "SELECT jam_masuk, jam_pulang, jam_kerja, status_absen FROM absensi_harian WHERE id_karyawan = 'K001' AND tanggal = '2026-08-20';",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("baris absensi");
        assert_eq!((masuk.as_str(), pulang.as_str(), kerja, absen.as_str()), ("", "", 0, "Tidak Hadir"));
        let log: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM log_scan WHERE id_karyawan = 'K001' AND tanggal_kerja = '2026-08-20';",
                [],
                |row| row.get(0),
            )
            .expect("log");
        assert_eq!(log, 0);
    }

    #[test]
    fn hapus_import_hanya_menghapus_log_barisnya_sendiri() {
        let (_directory, state) = fixture();
        let masuk = import_offline(
            &state,
            &[json!({ "tanggal": "2026-08-21", "id_unik": "K001", "jam_masuk": "07:00" })],
            "SPD001",
        )
        .expect("import masuk");
        let pulang = import_offline(
            &state,
            &[json!({ "tanggal": "2026-08-21", "id_unik": "K001", "jam_pulang": "15:00" })],
            "SPD001",
        )
        .expect("import pulang");
        assert_eq!((masuk["berhasil"].clone(), pulang["berhasil"].clone()), (json!(1), json!(1)));
        {
            // Baris "Gagal" hasil tarikan dari Web.
            let connection = storage::database(&state.data_dir).expect("db");
            connection
                .execute_batch(
                    "INSERT INTO import_offline (id_import, event_key, timestamp_input, tanggal, id_unik, nama, divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen, keterangan, status_proses, diproses_pada, pesan_error, kode_operator) VALUES (90001, 'IMP-GAGAL', '2026-08-21 08:00:00', '2026-08-21', 'K001', 'Karyawan Test', 'Dapur', '99:99', '', 'Hadir', '', '', 'Gagal', '2026-08-21 08:00:00', 'Jam masuk/pulang tidak valid.', 'SPD001');",
                )
                .expect("seed gagal");
        }
        let jam = |state: &MobileState| -> (String, String) {
            let connection = storage::database(&state.data_dir).expect("db");
            connection
                .query_row(
                    "SELECT COALESCE(jam_masuk, ''), COALESCE(jam_pulang, '') FROM absensi_harian WHERE id_karyawan = 'K001' AND tanggal = '2026-08-21';",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .expect("absensi")
        };
        super::delete_import_offline(&state, "IMP-GAGAL", "SPD001").expect("hapus gagal");
        let (m, p) = jam(&state);
        assert!(m.contains("07:00") && p.contains("15:00"), "{m} / {p}");

        let event_pulang = pulang["results"][0]["eventKey"].as_str().expect("event").to_owned();
        super::delete_import_offline(&state, &event_pulang, "SPD001").expect("hapus pulang");
        let (m, p) = jam(&state);
        assert!(m.contains("07:00"), "jam masuk import lain harus bertahan: {m}");
        assert_eq!(p, "");
    }

    #[test]
    fn hapus_koreksi_pengganti_membatalkan_efeknya_dan_dikirim_ke_cloud() {
        let (_directory, state) = fixture();
        create_backup(
            &state,
            &json!({ "tanggal_tugas": "2026-08-15", "id_karyawan_asal": "K001", "id_karyawan_pengganti": "K002", "id_shift_backup": 2 }),
            "SPD001",
        )
        .expect("backup");
        let koreksi = create_correction(
            &state,
            &json!({ "tanggal": "2026-08-15", "id_karyawan": "K002", "jenis_koreksi": "Lupa Absen Masuk", "jam_koreksi": "15:00" }),
            "SPD001",
        )
        .expect("koreksi");
        let reference = koreksi["id_referensi"].as_str().expect("referensi").to_owned();
        super::delete_correction(&state, &reference, "SPD001").expect("hapus koreksi");

        let connection = storage::database(&state.data_dir).expect("db");
        let (absensi, log): (i64, i64) = connection
            .query_row(
                "SELECT (SELECT COUNT(*) FROM absensi_harian WHERE id_karyawan = 'K002' AND tanggal = '2026-08-15'), (SELECT COUNT(*) FROM log_scan WHERE id_karyawan = 'K002' AND tanggal_kerja = '2026-08-15');",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("hitung");
        assert_eq!((absensi, log), (0, 0));
        let payload: String = connection
            .query_row(
                "SELECT payload_json FROM desktop_sync_outbox WHERE domain = 'correction' AND operation = 'delete' AND entity_key = ?;",
                [&reference],
                |row| row.get(0),
            )
            .expect("outbox hapus koreksi");
        assert!(payload.contains("\"jenis_scan\":\"Masuk\""), "{payload}");
    }

    #[test]
    fn shift_pilihan_admin_dipakai_dan_shift_tidak_ada_ditolak() {
        let (_directory, state) = fixture();
        create_correction(
            &state,
            &json!({ "tanggal": "2026-08-16", "id_karyawan": "K001", "jenis_koreksi": "Lupa Absen Masuk", "jam_koreksi": "15:10", "id_shift": 2 }),
            "SPD001",
        )
        .expect("koreksi shift 2");
        let connection = storage::database(&state.data_dir).expect("db");
        let id_sesi: String = connection
            .query_row(
                "SELECT id_sesi FROM absensi_harian WHERE id_karyawan = 'K001' AND tanggal = '2026-08-16';",
                [],
                |row| row.get(0),
            )
            .expect("sesi");
        assert_eq!(id_sesi, "NORMAL-20260816-K001-2");

        let galat = create_correction(
            &state,
            &json!({ "tanggal": "2026-08-16", "id_karyawan": "K001", "jenis_koreksi": "Lupa Absen Masuk", "jam_koreksi": "07:10", "id_shift": 77 }),
            "SPD001",
        )
        .expect_err("shift 77 tidak ada");
        assert_eq!(galat.message, "Shift #77 tidak ditemukan.");
    }

    #[test]
    fn backup_bentrok_dan_shift_tidak_ada_ditolak() {
        let (_directory, state) = fixture();
        {
            let connection = storage::database(&state.data_dir).expect("db");
            connection
                .execute_batch(
                    "INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif) VALUES ('K003', 'K003', 'Karyawan Ketiga', 'Dapur', 1, 'Aktif');",
                )
                .expect("seed K003");
        }
        let buat = |asal: &str, pengganti: &str, shift: i64| {
            create_backup(
                &state,
                &json!({ "tanggal_tugas": "2026-08-25", "id_karyawan_asal": asal, "id_karyawan_pengganti": pengganti, "id_shift_backup": shift }),
                "SPD001",
            )
        };
        assert_eq!(
            buat("K001", "K002", 77).expect_err("shift tidak ada").message,
            "Gagal: Shift backup tidak ditemukan."
        );
        buat("K001", "K002", 2).expect("backup pertama");
        assert!(buat("K001", "K003", 2)
            .expect_err("asal sudah digantikan")
            .message
            .contains("Sudah ada penugasan backup aktif"));
        assert!(buat("K003", "K002", 2)
            .expect_err("pengganti dobel")
            .message
            .contains("sudah menjadi pengganti"));
        assert!(buat("K003", "K001", 2)
            .expect_err("pengganti sedang digantikan")
            .message
            .contains("sendiri sedang digantikan"));
    }

    #[test]
    fn decision_b_update_attendance_sets_koreksi_admin_and_clears_keterangan() {
        let (_directory, state) = fixture();
        {
            let connection = storage::database(&state.data_dir).expect("db");
            connection
                .execute(
                    "INSERT INTO absensi_harian (
                        tanggal, id_karyawan, nama, kelas_divisi, jam_masuk,
                        status_kehadiran, status_absen, keterangan, sumber, update_terakhir,
                        id_shift, bulan, tahun, id_sesi, mode_tugas
                    ) VALUES (
                        '2026-08-27', 'K001', 'Karyawan Test', 'Dapur', '07:05:00',
                        'Hadir', 'Tepat Waktu', 'lama', 'Scanner', '2026-08-27 07:05:00',
                        1, 'Agustus', 2026, 'NORMAL-20260827-DECISION-B', 'NORMAL'
                    );",
                    [],
                )
                .expect("seed attendance row");
        }
        super::update_attendance(
            &state,
            "NORMAL-20260827-DECISION-B",
            &json!({
                "status_kehadiran": "Izin",
                "status_absen": "Tidak Hadir",
                "keterangan": ""
            }),
            "SPD001",
        )
        .expect("update attendance");

        let connection = storage::database(&state.data_dir).expect("db");
        let (sumber, keterangan): (String, String) = connection
            .query_row(
                "SELECT sumber, COALESCE(keterangan, '') FROM absensi_harian WHERE id_sesi = 'NORMAL-20260827-DECISION-B';",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("query row");
        assert_eq!(sumber, "Koreksi Admin");
        assert_eq!(keterangan, "");
    }

    #[test]
    fn decision_f_status_backup_only_for_today_or_future_assignment() {
        let (_directory, state) = fixture();
        create_backup(
            &state,
            &json!({
                "tanggal_tugas": "2020-01-15",
                "id_karyawan_asal": "K001",
                "id_karyawan_pengganti": "K002",
                "id_shift_backup": 2
            }),
            "SPD001",
        )
        .expect("create past backup");

        let connection = storage::database(&state.data_dir).expect("db");
        let status: String = connection
            .query_row(
                "SELECT status_backup FROM master_data WHERE id_unik = 'K002';",
                [],
                |row| row.get(0),
            )
            .expect("status backup");
        assert_eq!(status, "NORMAL");
    }
}
