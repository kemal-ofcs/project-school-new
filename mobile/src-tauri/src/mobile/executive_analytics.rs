// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/executive_analytics.rs`.

use std::collections::{BTreeMap, HashMap};

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::{
    config::MobileState,
    inventory::{default_reason_code_for_mutation, INVENTORY_REASON_CODES, NILAI_MUTASI_SQL},
    models::{CommandError, OperatorUser},
    storage, sync,
};

const TARGET_KEY: &str = "analytics_target_kehadiran_persen";
const DEFAULT_TARGET_PERSEN: i64 = 90;

const DATE_RANGES: &[&str] = &[
    "HARI_INI",
    "7_HARI",
    "30_HARI",
    "BULAN_INI",
    "6_BULAN",
    "SEMESTER",
    "CUSTOM",
];
const FINANCE_MODES: &[&str] = &["ARUS_KAS_RIIL", "LABA_RUGI_AKRUAL"];
const PERSONNEL_GROUPS: &[&str] = &["SEMUA", "PESERTA_DIDIK", "GURU", "KARYAWAN"];

fn label_personnel_group(code: &str) -> &'static str {
    match code {
        "PESERTA_DIDIK" => "Peserta Didik",
        "GURU" => "Guru",
        "KARYAWAN" => "Karyawan",
        _ => "Semua",
    }
}

fn klasifikasi_personil(
    jenis_personil: &str,
    jabatan_status: &str,
    ada_siswa: bool,
    ada_guru: bool,
) -> &'static str {
    if jenis_personil.trim().eq_ignore_ascii_case("siswa")
        || jabatan_status.trim().eq_ignore_ascii_case("siswa")
        || ada_siswa
    {
        return "PESERTA_DIDIK";
    }
    if jenis_personil.trim().eq_ignore_ascii_case("guru") || ada_guru {
        return "GURU";
    }
    "KARYAWAN"
}
const TABS: &[&str] = &["ringkasan", "kehadiran", "keuangan", "inventaris"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AnalyticsScope {
    All,
    Unit {
        unit_id: String,
        unit_nama: String,
    },
    Homeroom {
        rombel_ids: Vec<String>,
    },
    Empty,
}

impl AnalyticsScope {
    pub fn to_json(&self) -> Value {
        match self {
            Self::All => json!({
                "mode": "ALL",
                "unit_id": null,
                "unit_nama": null,
                "rombel_ids": []
            }),
            Self::Unit { unit_id, unit_nama } => json!({
                "mode": "UNIT",
                "unit_id": unit_id,
                "unit_nama": unit_nama,
                "rombel_ids": []
            }),
            Self::Homeroom { rombel_ids } => json!({
                "mode": "HOMEROOM",
                "unit_id": null,
                "unit_nama": null,
                "rombel_ids": rombel_ids
            }),
            Self::Empty => json!({
                "mode": "EMPTY",
                "unit_id": null,
                "unit_nama": null,
                "rombel_ids": []
            }),
        }
    }
}

fn has_perm(operator: &OperatorUser, key: &str) -> bool {
    operator.is_superadmin || operator.permissions.iter().any(|p| p == key)
}

fn db_error(error: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", error.to_string())
}

fn forbidden(message: &str) -> CommandError {
    CommandError::new("FORBIDDEN", message)
}

fn validation(message: &str) -> CommandError {
    CommandError::new("VALIDATION_ERROR", message)
}

/// Menghasilkan persentase kehadiran dalam integer basis points (0..10000).
/// Pembulatan half-up integer identik dengan `hitungPersenKehadiranBasisPoin` di TS.
pub fn hitung_persen_kehadiran_basis_poin(hadir: i64, total: i64) -> i64 {
    if total <= 0 || hadir <= 0 {
        return 0;
    }
    if hadir >= total {
        return 10000;
    }
    let h = i128::from(hadir);
    let t = i128::from(total);
    ((h * 10000 + t / 2) / t) as i64
}

fn parse_ymd_days(ymd: &str) -> Option<i64> {
    let trimmed = ymd.trim();
    let parts: Vec<&str> = trimmed.split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let y: i64 = parts[0].parse().ok()?;
    let m: i64 = parts[1].parse().ok()?;
    let d: i64 = parts[2].parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Howard Hinnant civil-from-days inverse (no float, no chrono dependency needed)
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = y_adj.div_euclid(400);
    let yoe = y_adj - era * 400;
    let m_adj = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * m_adj + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

/// Klasifikasi umur tunggakan SPP berdasarkan selisih hari jatuh tempo vs hari ini WIB.
pub fn klasifikasi_aging_hari(jatuh_tempo_ymd: &str, hari_ini_wib_ymd: &str) -> &'static str {
    let (Some(due), Some(today)) = (
        parse_ymd_days(jatuh_tempo_ymd),
        parse_ymd_days(hari_ini_wib_ymd),
    ) else {
        return "LANCAR";
    };
    let diff = today - due;
    if diff <= 0 {
        "LANCAR"
    } else if diff <= 30 {
        "HARI_1_30"
    } else if diff <= 60 {
        "HARI_31_60"
    } else {
        "LEBIH_60"
    }
}

/// Mutasi bersih akun sesuai saldo normal ISAK 35 dalam integer Rupiah.
pub fn hitung_net_movement_akun(saldo_normal: &str, debit: i64, kredit: i64) -> i64 {
    if saldo_normal == "Debit" {
        debit.saturating_sub(kredit)
    } else {
        kredit.saturating_sub(debit)
    }
}

/// Deteksi anomali berbasis aritmetika integer penuh (tanpa float).
pub fn deteksi_anomali_moving_average(
    nilai_historis: &[i64],
    nilai_saat_ini: i64,
) -> (&'static str, i64, i64) {
    let n = nilai_historis.len() as i128;
    let current = i128::from(nilai_saat_ini.max(0));
    if n < 3 {
        return ("NORMAL", 100, current as i64);
    }
    let sum: i128 = nilai_historis
        .iter()
        .map(|v| i128::from((*v).max(0)))
        .sum();
    if sum <= 0 {
        return ("NORMAL", 100, 0);
    }
    let rata_rata = ((sum + n / 2) / n) as i64;
    let rasio_persen = ((current * 100 * n + sum / 2) / sum) as i64;
    if current * 10 * n > sum * 15 {
        ("LONJAKAN", rasio_persen, rata_rata)
    } else if current * 10 * n < sum * 4 {
        ("ANJLOK", rasio_persen, rata_rata)
    } else {
        ("NORMAL", rasio_persen, rata_rata)
    }
}

/// Normalisasi `reason_code` historis identik dengan TS.
pub fn normalisasi_reason_code(
    reason_code: Option<&str>,
    alasan_mutasi: Option<&str>,
    penerima_nama: Option<&str>,
) -> &'static str {
    if let Some(raw) = reason_code.map(str::trim).filter(|s| !s.is_empty()) {
        if raw != "OPERASIONAL_RUTIN" {
            if let Some(found) = INVENTORY_REASON_CODES.iter().copied().find(|c| *c == raw) {
                return found;
            }
        }
    }
    if penerima_nama
        .unwrap_or("")
        .to_ascii_lowercase()
        .contains("uks")
    {
        return "LONJAKAN_UKS";
    }
    match alasan_mutasi.unwrap_or("").trim() {
        "Kedaluwarsa" => return "GANTI_KEDALUWARSA",
        "Rusak/Afkir" => return "GANTI_RUSAK_SERVIS",
        "Selisih Opname" | "Opname" => return "SELISIH_OPNAME",
        _ => {}
    }
    default_reason_code_for_mutation("", reason_code)
}

fn format_satu_desimal_id(nilai: i64, penyebut: i64) -> String {
    let negatif = nilai < 0;
    let abs = i128::from(nilai).unsigned_abs();
    let p = u128::try_from(penyebut).unwrap_or(1);
    let scaled = (abs * 10 + p / 2) / p;
    let bulat = scaled / 10;
    let desimal = scaled % 10;
    let tanda = if negatif { "-" } else { "" };
    if desimal == 0 {
        format!("{tanda}{bulat}")
    } else {
        format!("{tanda}{bulat},{desimal}")
    }
}

pub fn format_nominal_kompak_id(rupiah: i64) -> String {
    let abs = i128::from(rupiah).unsigned_abs();
    if abs >= 1_000_000_000 {
        format!("{} M", format_satu_desimal_id(rupiah, 1_000_000_000))
    } else if abs >= 1_000_000 {
        format!("{} jt", format_satu_desimal_id(rupiah, 1_000_000))
    } else if abs >= 1_000 {
        format!("{} rb", format_satu_desimal_id(rupiah, 1_000))
    } else {
        rupiah.to_string()
    }
}

fn format_bp_persen(bp: i64) -> String {
    let c = bp.clamp(0, 10000);
    format!("{},{}%", c / 100, (c % 100) / 10)
}

/// Resolusi scope analitik murni dari sesi operator (ANTI-IDOR: tidak pernah
/// mempercayai `unit_id` atau `rombel_id` dari payload client tanpa validasi).
pub fn resolve_analytics_scope(
    conn: &Connection,
    operator: &OperatorUser,
    requested_unit_id: Option<&str>,
    requested_rombel_id: Option<&str>,
) -> Result<AnalyticsScope, CommandError> {
    if has_perm(operator, "analytics.scope.all") {
        return Ok(AnalyticsScope::All);
    }

    let id_karyawan = operator
        .id_karyawan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let Some(id_kar) = id_karyawan else {
        if requested_unit_id.is_some() || requested_rombel_id.is_some() {
            return Err(forbidden(
                "Akun ini belum tertaut ke unit atau rombel binaan.",
            ));
        }
        return Ok(AnalyticsScope::Empty);
    };

    // 1. Cek unit dari `master_data.unit` (kepala sekolah / pejabat unit).
    let unit_opt: Option<String> = conn
        .query_row(
            "SELECT NULLIF(TRIM(COALESCE(unit, '')), '') FROM master_data WHERE id_unik = ? LIMIT 1;",
            params![id_kar],
            |row| row.get(0),
        )
        .ok()
        .flatten();

    if let Some(unit_raw) = unit_opt {
        let resolved_unit: (String, String) = conn
            .query_row(
                "SELECT id_unit, nama_unit FROM akademik_unit
                 WHERE id_unit = ? OR LOWER(nama_unit) = LOWER(?) LIMIT 1;",
                params![unit_raw, unit_raw],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap_or_else(|_| (unit_raw.clone(), unit_raw.clone()));

        if let Some(req_unit) = requested_unit_id.map(str::trim).filter(|s| !s.is_empty()) {
            if req_unit != resolved_unit.0 && !req_unit.eq_ignore_ascii_case(&resolved_unit.1) {
                return Err(forbidden(
                    "Anda tidak memiliki akses ke unit sekolah lain.",
                ));
            }
        }
        if let Some(req_rombel) = requested_rombel_id.map(str::trim).filter(|s| !s.is_empty()) {
            let milik_unit: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM akademik_rombel
                     WHERE id_rombel = ? AND (id_unit = ? OR LOWER(COALESCE(id_unit, '')) = LOWER(?));",
                    params![req_rombel, resolved_unit.0, resolved_unit.1],
                    |row| row.get(0),
                )
                .unwrap_or(0);
            if milik_unit == 0 {
                return Err(forbidden("Rombel berada di luar unit sekolah Anda."));
            }
        }
        return Ok(AnalyticsScope::Unit {
            unit_id: resolved_unit.0,
            unit_nama: resolved_unit.1,
        });
    }

    // 2. Fallback: cek apakah operator adalah Wali Kelas.
    let mut stmt = conn
        .prepare("SELECT id_rombel FROM akademik_rombel WHERE id_wali_kelas = ? AND is_aktif = 1 LIMIT 50;")
        .map_err(db_error)?;
    let rombel_ids: Vec<String> = stmt
        .query_map(params![id_kar], |row| row.get(0))
        .map_err(db_error)?
        .filter_map(Result::ok)
        .collect();

    if !rombel_ids.is_empty() {
        if let Some(req_unit) = requested_unit_id.map(str::trim).filter(|s| !s.is_empty()) {
            if !req_unit.is_empty() {
                return Err(forbidden(
                    "Wali kelas hanya dapat melihat rombel binaannya sendiri.",
                ));
            }
        }
        if let Some(req_rombel) = requested_rombel_id.map(str::trim).filter(|s| !s.is_empty()) {
            if !rombel_ids.iter().any(|id| id == req_rombel) {
                return Err(forbidden(
                    "Anda tidak memiliki akses ke rombel lain.",
                ));
            }
        }
        return Ok(AnalyticsScope::Homeroom { rombel_ids });
    }

    if requested_unit_id.is_some() || requested_rombel_id.is_some() {
        return Err(forbidden("Akses di luar cakupan ditolak."));
    }
    Ok(AnalyticsScope::Empty)
}

fn date_window(
    conn: &Connection,
    date_range: &str,
    custom_start: Option<&str>,
    custom_end: Option<&str>,
) -> Result<(String, String, bool), CommandError> {
    if date_range == "CUSTOM" {
        let s = custom_start
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| validation("Tanggal mulai wajib diisi untuk rentang kustom."))?;
        let e = custom_end
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| validation("Tanggal akhir wajib diisi untuk rentang kustom."))?;
        let s_day = parse_ymd_days(s)
            .ok_or_else(|| validation("Format tanggal mulai tidak valid (YYYY-MM-DD)."))?;
        let e_day = parse_ymd_days(e)
            .ok_or_else(|| validation("Format tanggal akhir tidak valid (YYYY-MM-DD)."))?;
        if s_day > e_day {
            return Err(validation("Tanggal mulai tidak boleh melebihi tanggal akhir."));
        }
        let span = e_day - s_day;
        if span > 366 {
            return Err(validation("Rentang tanggal maksimal 366 hari."));
        }
        return Ok((s.to_string(), e.to_string(), span > 31));
    }
    let today: String = conn
        .query_row("SELECT date('now', '+7 hours');", [], |r| r.get(0))
        .unwrap_or_else(|_| "2026-01-01".to_string());
    let (start_sql, needs_long) = match date_range {
        "HARI_INI" => ("SELECT date('now', '+7 hours');", false),
        "7_HARI" => ("SELECT date('now', '+7 hours', '-6 days');", false),
        "BULAN_INI" => ("SELECT date('now', '+7 hours', 'start of month');", false),
        "6_BULAN" => ("SELECT date('now', '+7 hours', '-180 days');", true),
        "SEMESTER" => ("SELECT date('now', '+7 hours', '-180 days');", true),
        _ => ("SELECT date('now', '+7 hours', '-29 days');", false),
    };
    let start: String = conn
        .query_row(start_sql, [], |r| r.get(0))
        .unwrap_or_else(|_| today.clone());
    Ok((start, today, needs_long))
}

fn now_wib(conn: &Connection) -> String {
    conn.query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .unwrap_or_else(|_| "2026-01-01 00:00:00".to_string())
}

fn load_target_persen(conn: &Connection, override_val: Option<i64>) -> i64 {
    if let Some(v) = override_val {
        if (50..=100).contains(&v) {
            return v;
        }
    }
    conn.query_row(
        "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
        params![TARGET_KEY],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| s.trim().parse::<i64>().ok())
    .filter(|v| (50..=100).contains(v))
    .unwrap_or(DEFAULT_TARGET_PERSEN)
}

fn write_audit_and_outbox(
    conn: &mut Connection,
    client_id: &str,
    operator: &OperatorUser,
    action: &str,
    domain: &str,
    target_id: Option<&str>,
    filter_json: &str,
) -> Result<(), CommandError> {
    let id_log = super::inventory::new_hex_id("alog-");
    let timestamp_wib = now_wib(conn);
    let tx = conn.transaction().map_err(db_error)?;
    tx.execute(
        "INSERT INTO analitik_audit_log (
            id_log, operator_id, operator_nama, role_key, action, domain,
            target_id, filter_json, timestamp_wib
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);",
        params![
            id_log,
            operator.id.to_string(),
            operator.nama_operator,
            operator.role_key,
            action,
            domain,
            target_id,
            filter_json,
            timestamp_wib,
        ],
    )
    .map_err(db_error)?;
    let payload = json!({
        "id_log": id_log,
        "operator_id": operator.id.to_string(),
        "operator_nama": operator.nama_operator,
        "role_key": operator.role_key,
        "action": action,
        "domain": domain,
        "target_id": target_id,
        "filter_json": filter_json,
        "timestamp_wib": timestamp_wib,
    });
    sync::enqueue(
        &tx,
        client_id,
        "analytics-audit",
        "log",
        &id_log,
        &payload,
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(())
}

fn read_units(conn: &Connection, scope: &AnalyticsScope) -> Vec<Value> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT id_unit, nama_unit FROM akademik_unit
         WHERE status_aktif = 1 ORDER BY urutan, nama_unit LIMIT 100;",
    ) else {
        return Vec::new();
    };
    let rows: Vec<(String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .ok()
        .map(|it| it.filter_map(Result::ok).collect())
        .unwrap_or_default();
    rows.into_iter()
        .filter(|(id, nama)| match scope {
            AnalyticsScope::All => true,
            AnalyticsScope::Unit { unit_id, unit_nama } => {
                id == unit_id || nama.eq_ignore_ascii_case(unit_nama)
            }
            AnalyticsScope::Homeroom { .. } | AnalyticsScope::Empty => false,
        })
        .map(|(id, nama)| json!({ "id_unit": id, "nama_unit": nama }))
        .collect()
}

fn build_attendance_local(
    conn: &Connection,
    start: &str,
    end: &str,
    personnel_group: &str,
    target_persen: i64,
    scope: &AnalyticsScope,
    requested_unit: Option<&str>,
    requested_rombel: Option<&str>,
) -> (Value, i64, Vec<i64>, Vec<Value>) {
    let mut daily_map: BTreeMap<String, (i64, i64, i64, i64, i64)> = BTreeMap::new();
    let mut unit_map: BTreeMap<String, (String, i64, i64, i64, i64, i64)> = BTreeMap::new();
    let mut rombel_map: BTreeMap<String, (String, String, i64, i64, i64, i64, i64)> = BTreeMap::new();
    let mut person_map: HashMap<String, (String, String, String, i64, i64, i64, i64, i64, i64)> =
        HashMap::new();

    if matches!(scope, AnalyticsScope::Empty) {
        return (
            json!({
                "target_persen": target_persen,
                "daily": [],
                "by_unit": [],
                "by_rombel": [],
                "individuals": []
            }),
            0,
            vec![],
            vec![],
        );
    }

    let filter_unit: Option<String> = match scope {
        AnalyticsScope::Unit { unit_id, .. } => Some(unit_id.clone()),
        AnalyticsScope::All => requested_unit
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        AnalyticsScope::Homeroom { .. } | AnalyticsScope::Empty => None,
    };
    let rombel_filter_set: Option<Vec<String>> = match scope {
        AnalyticsScope::Homeroom { rombel_ids } => Some(rombel_ids.clone()),
        _ => requested_rombel
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|r| vec![r.to_owned()]),
    };

    if let Ok(mut stmt) = conn.prepare(
        "SELECT
            g.tanggal,
            g.id_karyawan,
            COALESCE(m.nama, g.id_karyawan) AS nama,
            COALESCE(m.jenis_personil, '') AS jenis_personil,
            COALESCE(m.jabatan_status, '') AS jabatan_status,
            CASE WHEN s.id_siswa IS NOT NULL THEN 1 ELSE 0 END AS ada_siswa,
            CASE WHEN gd.id_guru IS NOT NULL THEN 1 ELSE 0 END AS ada_guru,
            COALESCE(NULLIF(TRIM(m.unit), ''), 'Umum') AS unit_label,
            COALESCE(s.id_rombel, '') AS id_rombel,
            COALESCE(r.nama_rombel, COALESCE(NULLIF(TRIM(m.divisi), ''), 'Umum')) AS grup_label,
            COALESCE(r.id_unit, '') AS rombel_unit,
            g.hadir_gerbang,
            g.status_kehadiran,
            g.menit_terlambat
         FROM (
            SELECT
                id_karyawan,
                tanggal,
                MAX(CASE
                    WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
                      OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
                    THEN 1 ELSE 0
                END) AS hadir_gerbang,
                CASE
                    WHEN MAX(CASE
                        WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
                          OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
                        THEN 1 ELSE 0
                    END) = 1 THEN 'Hadir'
                    WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Sakit' THEN 1 ELSE 0 END) = 1 THEN 'Sakit'
                    WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Izin' THEN 1 ELSE 0 END) = 1 THEN 'Izin'
                    WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') IN ('Dispen', 'Dispensasi') THEN 1 ELSE 0 END) = 1 THEN 'Dispen'
                    WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Alfa' THEN 1 ELSE 0 END) = 1 THEN 'Alfa'
                    ELSE ''
                END AS status_kehadiran,
                MAX(COALESCE(menit_terlambat, 0)) AS menit_terlambat
            FROM absensi_harian
            WHERE tanggal BETWEEN ? AND ?
            GROUP BY id_karyawan, tanggal
         ) g
         LEFT JOIN master_data m ON m.id_unik = g.id_karyawan
         LEFT JOIN siswa_data s ON s.id_siswa = g.id_karyawan
         LEFT JOIN guru_data gd ON gd.id_guru = g.id_karyawan
         LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
         LIMIT 5000;",
    ) {
        if let Ok(rows) = stmt.query_map(params![start, end], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, i64>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, String>(8)?,
                row.get::<_, String>(9)?,
                row.get::<_, String>(10)?,
                row.get::<_, i64>(11)?,
                row.get::<_, String>(12)?,
                row.get::<_, i64>(13)?,
            ))
        }) {
            for item in rows.filter_map(Result::ok) {
                let (
                    tgl,
                    id_kar,
                    nama,
                    jenis_p,
                    jabatan,
                    ada_siswa_int,
                    ada_guru_int,
                    unit_lbl,
                    id_rombel,
                    grup_lbl,
                    rombel_unit,
                    hadir,
                    status,
                    menit_telat,
                ) = item;
                let kategori = klasifikasi_personil(
                    &jenis_p,
                    &jabatan,
                    ada_siswa_int == 1,
                    ada_guru_int == 1,
                );
                if personnel_group != "SEMUA" && kategori != personnel_group {
                    continue;
                }
                if let Some(ref fu) = filter_unit {
                    let match_unit = unit_lbl.eq_ignore_ascii_case(fu)
                        || rombel_unit.eq_ignore_ascii_case(fu)
                        || matches!(scope, AnalyticsScope::Unit { unit_nama, .. } if unit_lbl.eq_ignore_ascii_case(unit_nama));
                    if !match_unit {
                        continue;
                    }
                }
                if let Some(ref rset) = rombel_filter_set {
                    if !rset.iter().any(|r| r == &id_rombel) {
                        continue;
                    }
                }

                let telat = i64::from(menit_telat > 0);
                let izin = i64::from(matches!(status.as_str(), "Izin" | "Sakit" | "Dispen"));
                let alfa = i64::from(status == "Alfa");

                let d_entry = daily_map.entry(tgl).or_insert((0, 0, 0, 0, 0));
                d_entry.0 += hadir;
                d_entry.1 += 1;
                d_entry.2 += telat;
                d_entry.3 += izin;
                d_entry.4 += alfa;

                let u_key = unit_lbl.clone();
                let u_entry = unit_map.entry(u_key.clone()).or_insert((u_key, 0, 0, 0, 0, 0));
                u_entry.1 += hadir;
                u_entry.2 += 1;
                u_entry.3 += telat;
                u_entry.4 += izin;
                u_entry.5 += alfa;

                let r_key = if !id_rombel.is_empty() {
                    id_rombel.clone()
                } else {
                    grup_lbl.clone()
                };
                let r_entry = rombel_map
                    .entry(r_key)
                    .or_insert((grup_lbl.clone(), unit_lbl.clone(), 0, 0, 0, 0, 0));
                r_entry.2 += hadir;
                r_entry.3 += 1;
                r_entry.4 += telat;
                r_entry.5 += izin;
                r_entry.6 += alfa;

                let p_entry = person_map.entry(id_kar).or_insert((
                    nama,
                    kategori.to_string(),
                    grup_lbl,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                ));
                p_entry.3 += hadir;
                p_entry.4 += telat;
                p_entry.5 += izin;
                p_entry.6 += alfa;
                p_entry.7 += 1;
                p_entry.8 += menit_telat;
            }
        }
    }

    let target_bp = target_persen * 100;
    let mut daily_json = Vec::new();
    let mut spark = Vec::new();
    let mut total_hadir = 0i64;
    let mut total_rows = 0i64;

    for (tgl, (hadir, total, telat, _izin, alfa)) in &daily_map {
        let bp = hitung_persen_kehadiran_basis_poin(*hadir, *total);
        total_hadir += *hadir;
        total_rows += *total;
        spark.push(bp);
        let lbl = if tgl.len() >= 10 {
            tgl[5..10].to_string()
        } else {
            tgl.clone()
        };
        daily_json.push(json!({
            "label": lbl,
            "date_key": tgl,
            "primary": bp,
            "secondary": telat,
            "tertiary": alfa,
            "anomaly": bp < target_bp,
            "anomaly_note": if bp < target_bp { Some(format!("Di bawah target {target_persen}%")) } else { None }
        }));
    }

    let overall_bp = hitung_persen_kehadiran_basis_poin(total_hadir, total_rows);

    let by_unit: Vec<Value> = unit_map
        .into_iter()
        .map(|(id, (label, hadir, total, telat, izin, alfa))| {
            let bp = hitung_persen_kehadiran_basis_poin(hadir, total);
            json!({
                "id": id,
                "label": label,
                "sublabel": null,
                "hadir": hadir,
                "total": total,
                "telat": telat,
                "izin": izin,
                "alfa": alfa,
                "persen_bp": bp,
                "below_target": bp < target_bp
            })
        })
        .collect();

    let mut alerts = Vec::new();
    let by_rombel: Vec<Value> = rombel_map
        .into_iter()
        .map(|(id, (label, sublabel, hadir, total, telat, izin, alfa))| {
            let bp = hitung_persen_kehadiran_basis_poin(hadir, total);
            let below = bp < target_bp && total >= 3;
            if below && alerts.len() < 2 {
                alerts.push(json!({
                    "id": format!("att-{id}"),
                    "domain": "kehadiran",
                    "severity": if bp < (target_bp - 1000) { "critical" } else { "warning" },
                    "title": format!("Kehadiran {label} di bawah target"),
                    "summary": format!("Capaian {} vs target {}% ({alfa} alfa, {telat} telat).", format_bp_persen(bp), target_persen),
                    "target_id": id,
                    "link_href": "/dasbor-kehadiran"
                }));
            }
            json!({
                "id": id,
                "label": label,
                "sublabel": sublabel,
                "hadir": hadir,
                "total": total,
                "telat": telat,
                "izin": izin,
                "alfa": alfa,
                "persen_bp": bp,
                "below_target": bp < target_bp
            })
        })
        .collect();

    let mut individuals: Vec<(i64, Value)> = person_map
        .into_iter()
        .map(|(id_unik, (nama, jenis, grup, hadir, telat, izin, alfa, total, sum_menit))| {
            let bp = hitung_persen_kehadiran_basis_poin(hadir, total);
            let avg_telat = if telat > 0 { sum_menit / telat } else { 0 };
            (
                alfa * 10000 + (10000 - bp),
                json!({
                    "id_unik": id_unik,
                    "nama": nama,
                    "jenis_personil": jenis,
                    "grup_label": grup,
                    "hadir": hadir,
                    "telat": telat,
                    "izin": izin,
                    "alfa": alfa,
                    "persen_bp": bp,
                    "rata_menit_telat": avg_telat
                }),
            )
        })
        .collect();
    individuals.sort_by(|a, b| b.0.cmp(&a.0));
    individuals.truncate(50);

    let series = json!({
        "target_persen": target_persen,
        "daily": daily_json,
        "by_unit": by_unit,
        "by_rombel": by_rombel,
        "individuals": individuals.into_iter().map(|(_, v)| v).collect::<Vec<_>>()
    });
    (series, overall_bp, spark, alerts)
}

fn build_finance_local(
    conn: &Connection,
    start: &str,
    end: &str,
    today: &str,
    mode: &str,
    scope: &AnalyticsScope,
    requested_unit: Option<&str>,
) -> (Value, i64, i64, Vec<i64>, Vec<Value>) {
    let journal_restricted = !matches!(scope, AnalyticsScope::All);
    let mut total_masuk = 0i64;
    let mut total_keluar = 0i64;
    let mut titipan_terpisah = 0i64;
    let mut daily_cf: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    let mut expense_map: BTreeMap<&'static str, i64> = BTreeMap::new();

    let period_locked: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM keu_tutup_buku WHERE status = 'Aktif' AND sampai_tanggal >= ? LIMIT 1;",
            params![end],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;

    if !journal_restricted {
        // Pisahkan pembayaran Titipan Wali (bukan kas masuk baru).
        titipan_terpisah = conn
            .query_row(
                "SELECT COALESCE(SUM(a.nominal), 0)
                 FROM keu_pembayaran p
                 JOIN keu_pembayaran_alokasi a ON a.id_pembayaran = p.id_pembayaran
                 LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
                 WHERE p.tanggal BETWEEN ? AND ? AND pb.id_pembayaran IS NULL AND p.metode = 'Titipan'
                 -- batas: agregat satu baris
                 ;",
                params![start, end],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let sql = if mode == "LABA_RUGI_AKRUAL" {
            "SELECT
                j.tanggal,
                a.kelompok,
                a.saldo_normal,
                j.sumber,
                COALESCE(SUM(b.debit), 0) AS debit,
                COALESCE(SUM(b.kredit), 0) AS kredit
             FROM keu_jurnal j
             JOIN keu_jurnal_baris b ON b.id_jurnal = j.id_jurnal
             JOIN keu_akun a ON a.id_akun = b.id_akun
             WHERE j.tanggal BETWEEN ? AND ?
               AND j.id_jurnal_batal IS NULL
               AND NOT EXISTS (SELECT 1 FROM keu_jurnal r WHERE r.id_jurnal_batal = j.id_jurnal)
               AND a.kelompok IN ('Pendapatan', 'Beban')
             GROUP BY j.tanggal, a.kelompok, a.saldo_normal, j.sumber
             ORDER BY j.tanggal
             LIMIT 5000;"
        } else {
            "SELECT
                j.tanggal,
                a.kelompok,
                a.saldo_normal,
                j.sumber,
                COALESCE(SUM(b.debit), 0) AS debit,
                COALESCE(SUM(b.kredit), 0) AS kredit
             FROM keu_jurnal j
             JOIN keu_jurnal_baris b ON b.id_jurnal = j.id_jurnal
             JOIN keu_akun a ON a.id_akun = b.id_akun
             WHERE j.tanggal BETWEEN ? AND ?
               AND j.id_jurnal_batal IS NULL
               AND NOT EXISTS (SELECT 1 FROM keu_jurnal r WHERE r.id_jurnal_batal = j.id_jurnal)
               AND (a.kode LIKE '1-11%' OR a.kode LIKE '1-12%' OR a.id_akun IN ('akun-kas', 'akun-bank'))
             GROUP BY j.tanggal, a.kelompok, a.saldo_normal, j.sumber
             ORDER BY j.tanggal
             LIMIT 5000;"
        };

        if let Ok(mut stmt) = conn.prepare(sql) {
            if let Ok(rows) = stmt.query_map(params![start, end], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            }) {
                for (tgl, kelompok, saldo_normal, sumber, debit, kredit) in
                    rows.filter_map(Result::ok)
                {
                    let entry = daily_cf.entry(tgl).or_insert((0, 0));
                    if mode == "LABA_RUGI_AKRUAL" {
                        let net = hitung_net_movement_akun(&saldo_normal, debit, kredit);
                        if kelompok == "Pendapatan" {
                            total_masuk += net.max(0);
                            entry.0 += net.max(0);
                        } else if kelompok == "Beban" {
                            let beban = net.max(0);
                            total_keluar += beban;
                            entry.1 += beban;
                            let cat = match sumber.as_str() {
                                "Payroll" => "Penggajian & BPJS",
                                "Inventaris" | "Cicilan" => "Inventaris & Pemeliharaan",
                                "Reimburse" => "Reimburse & Operasional",
                                _ => "Lainnya",
                            };
                            *expense_map.entry(cat).or_insert(0) += beban;
                        }
                    } else {
                        total_masuk += debit;
                        total_keluar += kredit;
                        entry.0 += debit;
                        entry.1 += kredit;
                        if kredit > 0 {
                            let cat = match sumber.as_str() {
                                "Payroll" => "Penggajian & BPJS",
                                "Inventaris" | "Cicilan" => "Inventaris & Pemeliharaan",
                                "Reimburse" => "Reimburse & Operasional",
                                "Kasbon" => "Kasbon & Pinjaman",
                                _ => "Lainnya",
                            };
                            *expense_map.entry(cat).or_insert(0) += kredit;
                        }
                    }
                }
            }
        }
    }

    let cashflow_daily: Vec<Value> = daily_cf
        .iter()
        .map(|(tgl, (masuk, keluar))| {
            let lbl = if tgl.len() >= 10 {
                tgl[5..10].to_string()
            } else {
                tgl.clone()
            };
            json!({
                "label": lbl,
                "date_key": tgl,
                "primary": masuk,
                "secondary": keluar,
                "tertiary": masuk - keluar,
                "anomaly": (*masuk - *keluar) < 0,
                "anomaly_note": if (*masuk - *keluar) < 0 { Some("Defisit harian") } else { None }
            })
        })
        .collect();
    let spark: Vec<i64> = daily_cf.values().map(|(m, k)| m - k).collect();

    let expense_breakdown: Vec<Value> = expense_map
        .into_iter()
        .filter(|(_, v)| *v > 0)
        .map(|(label, value)| {
            json!({
                "key": label.to_lowercase().replace(' ', "_"),
                "label": label,
                "value": value,
                "count": 0,
                "tone": if label.contains("Inventaris") { "telat" } else { "keluar" }
            })
        })
        .collect();

    // Aging & Kolektibilitas Tunggakan SPP (terisolasi unit via siswa_data -> akademik_rombel.id_unit)
    let unit_filter: Option<String> = match scope {
        AnalyticsScope::Unit { unit_id, .. } => Some(unit_id.clone()),
        AnalyticsScope::All => requested_unit
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        AnalyticsScope::Homeroom { .. } | AnalyticsScope::Empty => None,
    };
    let mut aging_totals: HashMap<&'static str, (i64, i64)> = HashMap::new();
    let mut spp_total_piutang = 0i64;

    if let Ok(mut stmt) = conn.prepare(
        "SELECT
            t.jatuh_tempo,
            (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS sisa,
            COALESCE(r.id_unit, '') AS id_unit,
            COALESCE(s.id_rombel, '') AS id_rombel
         FROM keu_tagihan t
         LEFT JOIN keu_tagihan_batal tb ON tb.id_tagihan = t.id_tagihan
         LEFT JOIN (
            SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
            FROM keu_pembayaran_alokasi a
            JOIN keu_pembayaran p ON p.id_pembayaran = a.id_pembayaran
            LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
            WHERE a.id_tagihan IS NOT NULL AND pb.id_pembayaran IS NULL
            GROUP BY a.id_tagihan
         ) d ON d.id_tagihan = t.id_tagihan
         LEFT JOIN siswa_data s ON s.id_siswa = t.id_siswa
         LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
         WHERE tb.id_tagihan IS NULL
           AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
         LIMIT 5000;",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        }) {
            for (jatuh_tempo, sisa, r_unit, id_rombel) in rows.filter_map(Result::ok) {
                if let Some(ref fu) = unit_filter {
                    let match_u = r_unit.eq_ignore_ascii_case(fu)
                        || matches!(scope, AnalyticsScope::Unit { unit_nama, .. } if r_unit.eq_ignore_ascii_case(unit_nama));
                    if !match_u {
                        continue;
                    }
                }
                if let AnalyticsScope::Homeroom { rombel_ids } = scope {
                    if !rombel_ids.iter().any(|rid| rid == &id_rombel) {
                        continue;
                    }
                }
                if matches!(scope, AnalyticsScope::Empty) {
                    continue;
                }
                let bucket = klasifikasi_aging_hari(&jatuh_tempo, today);
                let entry = aging_totals.entry(bucket).or_insert((0, 0));
                entry.0 += sisa;
                entry.1 += 1;
                spp_total_piutang += sisa;
            }
        }
    }

    let bucket_meta = [
        ("LANCAR", "Lancar", "tepat"),
        ("HARI_1_30", "1–30 Hari", "telat"),
        ("HARI_31_60", "31–60 Hari", "keluar"),
        ("LEBIH_60", ">60 Hari", "alfa"),
    ];
    let spp_aging: Vec<Value> = bucket_meta
        .iter()
        .map(|(k, lbl, tone)| {
            let (val, cnt) = aging_totals.get(k).copied().unwrap_or((0, 0));
            json!({ "key": k, "label": lbl, "value": val, "count": cnt, "tone": tone })
        })
        .collect();

    let mut alerts = Vec::new();
    let (over60, over60_cnt) = aging_totals.get("LEBIH_60").copied().unwrap_or((0, 0));
    if over60 > 0 {
        alerts.push(json!({
            "id": "fin-spp-60",
            "domain": "keuangan",
            "severity": "critical",
            "title": format!("{over60_cnt} tagihan SPP menunggak >60 hari"),
            "summary": format!("Total piutang >60 hari sebesar Rp {}.", format_nominal_kompak_id(over60)),
            "target_id": "LEBIH_60",
            "link_href": "/tagihan"
        }));
    }

    let surplus = total_masuk - total_keluar;
    let series = json!({
        "mode": mode,
        "period_locked": period_locked,
        "journal_restricted": journal_restricted,
        "titipan_terpisah": titipan_terpisah,
        "total_masuk": total_masuk,
        "total_keluar": total_keluar,
        "surplus_defisit": surplus,
        "cashflow_daily": cashflow_daily,
        "expense_breakdown": expense_breakdown,
        "spp_aging": spp_aging,
        "spp_total_piutang": spp_total_piutang
    });
    (series, surplus, spp_total_piutang, spark, alerts)
}

fn build_inventory_local(
    conn: &Connection,
    start: &str,
    end: &str,
) -> (Value, i64, i64, Vec<i64>, Vec<Value>) {
    let mut daily_map: BTreeMap<String, (i64, i64, i64)> = BTreeMap::new();
    let mut reason_map: HashMap<&'static str, (i64, i64)> = HashMap::new();
    let mut barang_series: HashMap<String, (String, String, bool, BTreeMap<String, i64>, &'static str)> =
        HashMap::new();
    let mut total_biaya = 0i64;
    let mut opname_selisih_count = 0i64;

    let sql = format!(
        "SELECT
            m.tanggal,
            m.jenis,
            m.alasan,
            m.reason_code,
            m.penerima_nama,
            m.id_barang,
            COALESCE(b.kode_barang, m.id_barang) AS kode_barang,
            COALESCE(b.nama_barang, m.id_barang) AS nama_barang,
            COALESCE(b.satuan, 'pcs') AS satuan,
            COALESCE(b.desimal, 0) AS desimal,
            m.jumlah,
            {NILAI_MUTASI_SQL} AS nilai
         FROM inventory_mutasi m
         LEFT JOIN inventory_barang b ON b.id_barang = m.id_barang
         WHERE m.tanggal BETWEEN ? AND ?
           AND m.id_mutasi NOT LIKE 'batal-%'
           AND NOT EXISTS (SELECT 1 FROM inventory_mutasi x WHERE x.id_mutasi = 'batal-' || m.id_mutasi)
         ORDER BY m.tanggal
         LIMIT 5000;"
    );

    if let Ok(mut stmt) = conn.prepare(&sql) {
        if let Ok(rows) = stmt.query_map(params![start, end], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, i64>(9)?,
                r.get::<_, i64>(10)?,
                r.get::<_, i64>(11)?,
            ))
        }) {
            for (tgl, jenis, alasan, reason_raw, penerima, id_barang, kode, nama, _satuan, desimal, jumlah, nilai) in
                rows.filter_map(Result::ok)
            {
                let norm_reason =
                    normalisasi_reason_code(reason_raw.as_deref(), Some(&alasan), penerima.as_deref());
                if alasan == "Selisih Opname" {
                    opname_selisih_count += 1;
                }
                let d_entry = daily_map.entry(tgl.clone()).or_insert((0, 0, 0));
                if jenis == "Masuk" {
                    d_entry.0 += jumlah;
                    d_entry.2 += nilai;
                    total_biaya += nilai;
                } else if jenis == "Keluar" {
                    d_entry.1 += jumlah;
                    let month_key = if tgl.len() >= 7 {
                        tgl[0..7].to_string()
                    } else {
                        tgl.clone()
                    };
                    let b_entry = barang_series.entry(id_barang).or_insert((
                        kode,
                        nama,
                        desimal == 1,
                        BTreeMap::new(),
                        norm_reason,
                    ));
                    *b_entry.3.entry(month_key).or_insert(0) += jumlah;
                }
                let r_entry = reason_map.entry(norm_reason).or_insert((0, 0));
                r_entry.0 += if nilai > 0 { nilai } else { jumlah };
                r_entry.1 += 1;
            }
        }
    }

    let servis_biaya_total: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(biaya), 0) FROM inventory_servis
             WHERE tanggal_mulai BETWEEN ? AND ? AND dibatalkan_pada IS NULL
             -- batas: agregat satu baris
             ;",
            params![start, end],
            |r| r.get(0),
        )
        .unwrap_or(0);
    total_biaya += servis_biaya_total;

    let uks_visits_total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM uks_kunjungan WHERE tanggal BETWEEN ? AND ?
             -- batas: agregat satu baris
             ;",
            params![start, end],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let low_stock_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM (
                SELECT b.id_barang
                FROM inventory_barang b
                LEFT JOIN (
                    SELECT id_barang, SUM(saldo) AS total_saldo FROM inventory_saldo GROUP BY id_barang
                ) s ON s.id_barang = b.id_barang
                WHERE b.status_aktif = 1 AND b.dihapus_pada IS NULL AND b.stok_minimum > 0
                  AND COALESCE(s.total_saldo, 0) <= b.stok_minimum
             ) -- batas: agregat satu baris
             ;",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let mut anomalies_detail = Vec::new();
    let mut alerts = Vec::new();
    for (id_barang, (kode, nama, desimal, monthly, reason_code)) in barang_series {
        let vals: Vec<i64> = monthly.values().copied().collect();
        if vals.len() < 4 {
            continue;
        }
        let current = *vals.last().unwrap_or(&0);
        let hist = &vals[..vals.len() - 1];
        let (status, rasio, rata) = deteksi_anomali_moving_average(hist, current);
        if status != "NORMAL" {
            if alerts.len() < 2 {
                alerts.push(json!({
                    "id": format!("inv-{id_barang}"),
                    "domain": "inventaris",
                    "severity": if status == "LONJAKAN" { "warning" } else { "info" },
                    "title": format!("Anomali pemakaian {nama} ({rasio}%)"),
                    "summary": format!("Pemakaian periode terakhir {current} vs rata-rata {rata} ({reason_code})."),
                    "target_id": id_barang,
                    "link_href": "/inventaris"
                }));
            }
            anomalies_detail.push(json!({
                "id_barang": id_barang,
                "kode_barang": kode,
                "nama_barang": nama,
                "satuan": "unit",
                "desimal": desimal,
                "rata_rata": rata,
                "nilai_saat_ini": current,
                "rasio_persen": rasio,
                "status": status,
                "reason_code": reason_code
            }));
        }
    }
    if low_stock_count > 0 && alerts.len() < 3 {
        alerts.push(json!({
            "id": "inv-low-stock",
            "domain": "inventaris",
            "severity": "warning",
            "title": format!("{low_stock_count} barang di bawah stok minimum"),
            "summary": "Perlu tinjauan pengajuan pembelian ulang.",
            "target_id": null,
            "link_href": "/inventaris"
        }));
    }

    let daily: Vec<Value> = daily_map
        .iter()
        .map(|(tgl, (masuk, keluar, biaya))| {
            let lbl = if tgl.len() >= 10 {
                tgl[5..10].to_string()
            } else {
                tgl.clone()
            };
            json!({
                "label": lbl,
                "date_key": tgl,
                "primary": masuk + keluar,
                "secondary": biaya,
                "tertiary": keluar,
                "anomaly": false,
                "anomaly_note": null
            })
        })
        .collect();
    let spark: Vec<i64> = daily_map.values().map(|(_, _, biaya)| *biaya).collect();

    let reason_labels = |code: &str| -> &'static str {
        match code {
            "AWAL_SEMESTER_UJIAN" => "Awal Semester / Ujian",
            "GANTI_RUSAK_SERVIS" => "Ganti Rusak / Servis",
            "GANTI_KEDALUWARSA" => "Ganti Kedaluwarsa",
            "LONJAKAN_UKS" => "Lonjakan UKS",
            "SELISIH_OPNAME" => "Selisih Opname",
            "LAINNYA" => "Lainnya",
            _ => "Operasional Rutin",
        }
    };
    let reason_breakdown: Vec<Value> = reason_map
        .into_iter()
        .map(|(code, (val, cnt))| {
            json!({
                "key": code,
                "label": reason_labels(code),
                "value": val,
                "count": cnt,
                "tone": if code == "LONJAKAN_UKS" { "anomaly" } else if code == "SELISIH_OPNAME" { "alfa" } else { "masuk" }
            })
        })
        .collect();

    let series = json!({
        "daily": daily,
        "reason_breakdown": reason_breakdown,
        "anomalies_detail": anomalies_detail,
        "uks_visits_total": uks_visits_total,
        "opname_selisih_count": opname_selisih_count,
        "servis_biaya_total": servis_biaya_total,
        "low_stock_count": low_stock_count
    });
    (series, total_biaya, low_stock_count, spark, alerts)
}

pub async fn get_executive_analytics(
    state: &MobileState,
    operator: &OperatorUser,
    filter: Value,
) -> Result<Value, CommandError> {
    let date_range = filter
        .get("dateRange")
        .and_then(Value::as_str)
        .filter(|v| DATE_RANGES.contains(v))
        .unwrap_or("30_HARI")
        .to_string();
    let custom_start = filter
        .get("startDate")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let custom_end = filter
        .get("endDate")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let finance_mode = filter
        .get("financeMode")
        .and_then(Value::as_str)
        .filter(|v| FINANCE_MODES.contains(v))
        .unwrap_or("ARUS_KAS_RIIL")
        .to_string();
    let personnel_group = match filter.get("personnelGroup") {
        None | Some(Value::Null) => "SEMUA".to_string(),
        Some(Value::String(s)) => {
            let clean = s.trim();
            if clean.is_empty() {
                "SEMUA".to_string()
            } else if PERSONNEL_GROUPS.contains(&clean) {
                clean.to_string()
            } else {
                return Err(validation("Kelompok personil tidak valid."));
            }
        }
        Some(_) => return Err(validation("Kelompok personil tidak valid.")),
    };
    let req_unit = filter
        .get("unitId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let req_rombel = filter
        .get("rombelId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let target_override = filter.get("targetKehadiranPersen").and_then(Value::as_i64);

    let data_dir = state.data_dir.clone();
    let op = operator.clone();

    let (mut result, needs_long_cloud) = tokio::task::spawn_blocking(move || {
        let conn = storage::database(&data_dir)?;
        let scope = resolve_analytics_scope(
            &conn,
            &op,
            req_unit.as_deref(),
            req_rombel.as_deref(),
        )?;
        let (start, today, needs_long) = date_window(
            &conn,
            &date_range,
            custom_start.as_deref(),
            custom_end.as_deref(),
        )?;
        let target_persen = load_target_persen(&conn, target_override);
        let pending_sync: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE status IN ('pending', 'failed', 'conflict');",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let generated_at = now_wib(&conn);
        let units = read_units(&conn, &scope);

        let can_att = has_perm(&op, "analytics.attendance.view");
        let can_fin = has_perm(&op, "analytics.finance.view");
        let can_inv = has_perm(&op, "analytics.inventory.view");
        let mut restricted_sections: Vec<String> = Vec::new();
        let mut all_alerts: Vec<Value> = Vec::new();
        let mut kpis: Vec<Value> = Vec::new();

        let attendance = if can_att {
            let (s, bp, spark, alerts) = build_attendance_local(
                &conn,
                &start,
                &today,
                &personnel_group,
                target_persen,
                &scope,
                req_unit.as_deref(),
                req_rombel.as_deref(),
            );
            all_alerts.extend(alerts);
            kpis.push(json!({
                "id": "kpi-attendance",
                "label": "Kehadiran",
                "value_text": format_bp_persen(bp),
                "raw_value": bp,
                "kind": "percent_bp",
                "delta_text": if personnel_group == "SEMUA" {
                    format!("Target {target_persen}%")
                } else {
                    format!("Target {target_persen}% • {}", label_personnel_group(&personnel_group))
                },
                "trend": if bp >= target_persen * 100 { "up" } else { "down" },
                "sparkline": spark,
                "domain": "kehadiran",
                "sensitive": false,
                "restricted": false
            }));
            Some(s)
        } else {
            restricted_sections.push("kehadiran".to_string());
            kpis.push(json!({
                "id": "kpi-attendance",
                "label": "Kehadiran",
                "value_text": "Terkunci",
                "raw_value": 0,
                "kind": "percent_bp",
                "delta_text": null,
                "trend": "flat",
                "sparkline": [],
                "domain": "kehadiran",
                "sensitive": false,
                "restricted": true
            }));
            None
        };

        let finance = if can_fin {
            let (s, surplus, spp_piutang, spark, alerts) = build_finance_local(
                &conn,
                &start,
                &today,
                &today,
                &finance_mode,
                &scope,
                req_unit.as_deref(),
            );
            if s.get("journal_restricted").and_then(Value::as_bool).unwrap_or(false) {
                restricted_sections.push("keuangan_jurnal".to_string());
            }
            all_alerts.extend(alerts);
            kpis.push(json!({
                "id": "kpi-cashflow",
                "label": if finance_mode == "LABA_RUGI_AKRUAL" { "Surplus Akrual" } else { "Arus Kas Bersih" },
                "value_text": format!("Rp {}", format_nominal_kompak_id(surplus)),
                "raw_value": surplus,
                "kind": "currency",
                "delta_text": null,
                "trend": if surplus >= 0 { "up" } else { "down" },
                "sparkline": spark,
                "domain": "keuangan",
                "sensitive": true,
                "restricted": !matches!(scope, AnalyticsScope::All)
            }));
            kpis.push(json!({
                "id": "kpi-spp",
                "label": "Tunggakan SPP",
                "value_text": format!("Rp {}", format_nominal_kompak_id(spp_piutang)),
                "raw_value": spp_piutang,
                "kind": "currency",
                "delta_text": null,
                "trend": if spp_piutang > 0 { "down" } else { "flat" },
                "sparkline": [],
                "domain": "keuangan",
                "sensitive": true,
                "restricted": false
            }));
            Some(s)
        } else {
            restricted_sections.push("keuangan".to_string());
            kpis.push(json!({
                "id": "kpi-cashflow",
                "label": "Arus Kas Bersih",
                "value_text": "Terkunci",
                "raw_value": 0,
                "kind": "currency",
                "delta_text": null,
                "trend": "flat",
                "sparkline": [],
                "domain": "keuangan",
                "sensitive": true,
                "restricted": true
            }));
            kpis.push(json!({
                "id": "kpi-spp",
                "label": "Tunggakan SPP",
                "value_text": "Terkunci",
                "raw_value": 0,
                "kind": "currency",
                "delta_text": null,
                "trend": "flat",
                "sparkline": [],
                "domain": "keuangan",
                "sensitive": true,
                "restricted": true
            }));
            None
        };

        let inventory = if can_inv {
            let (s, total_biaya, low_stock, spark, alerts) =
                build_inventory_local(&conn, &start, &today);
            all_alerts.extend(alerts);
            kpis.push(json!({
                "id": "kpi-inventory",
                "label": "Belanja & Stok Kritis",
                "value_text": format!("Rp {}", format_nominal_kompak_id(total_biaya)),
                "raw_value": total_biaya,
                "kind": "currency",
                "delta_text": format!("{low_stock} stok kritis"),
                "trend": if low_stock > 0 { "down" } else { "flat" },
                "sparkline": spark,
                "domain": "inventaris",
                "sensitive": true,
                "restricted": false
            }));
            Some(s)
        } else {
            restricted_sections.push("inventaris".to_string());
            kpis.push(json!({
                "id": "kpi-inventory",
                "label": "Belanja & Stok Kritis",
                "value_text": "Terkunci",
                "raw_value": 0,
                "kind": "currency",
                "delta_text": null,
                "trend": "flat",
                "sparkline": [],
                "domain": "inventaris",
                "sensitive": true,
                "restricted": true
            }));
            None
        };

        all_alerts.truncate(5);

        Ok::<(Value, bool), CommandError>((
            json!({
                "meta": {
                    "generated_at_wib": generated_at,
                    "period_start": start,
                    "period_end": today,
                    "data_freshness": if pending_sync > 0 { "STALE" } else { "LOCAL_OFFLINE" },
                    "pending_outbound_sync": pending_sync,
                    "attendance_window_capped_31d": needs_long,
                    "scope_applied": scope.to_json(),
                    "restricted_sections": restricted_sections
                },
                "kpis": kpis,
                "series": {
                    "units": units,
                    "attendance": attendance,
                    "finance": finance,
                    "inventory": inventory
                },
                "anomalies": all_alerts
            }),
            needs_long,
        ))
    })
    .await
    .map_err(|_| CommandError::internal())??;

    // Jika rentang > 31 hari dan koneksi cloud tersedia, coba baca jumlah UKS
    // dari cloud untuk menandai freshness LIVE.
    if let Ok(turso) = state.get_turso_client() {
        if let Ok(res) = turso
            .query_one("SELECT COUNT(*) AS cnt FROM uks_kunjungan LIMIT 1;", vec![])
            .await
        {
            if let Some(meta) = result.get_mut("meta").and_then(Value::as_object_mut) {
                let pending = meta
                    .get("pending_outbound_sync")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                if pending == 0 {
                    meta.insert("data_freshness".into(), json!("LIVE"));
                }
                if needs_long_cloud {
                    // Tetap transparan bila absensi_harian lokal dibatasi 31 hari.
                    meta.insert("attendance_window_capped_31d".into(), json!(true));
                }
            }
            if let Some(cnt) = res
                .to_objects()
                .into_iter()
                .next()
                .and_then(|o| o.get("cnt").and_then(Value::as_i64))
            {
                if let Some(inv) = result
                    .get_mut("series")
                    .and_then(|s| s.get_mut("inventory"))
                    .and_then(Value::as_object_mut)
                {
                    inv.insert("uks_visits_total".into(), json!(cnt));
                }
            }
        }
    }

    Ok(result)
}

pub fn get_executive_drilldown(
    state: &MobileState,
    operator: &OperatorUser,
    request: Value,
) -> Result<Value, CommandError> {
    let domain = request
        .get("domain")
        .and_then(Value::as_str)
        .filter(|d| matches!(*d, "kehadiran" | "keuangan" | "inventaris"))
        .ok_or_else(|| validation("Domain drill-down tidak valid."))?;
    let target_id = request
        .get("targetId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| validation("Target drill-down wajib diisi."))?;
    let date_range = request
        .get("dateRange")
        .and_then(Value::as_str)
        .filter(|v| DATE_RANGES.contains(v))
        .unwrap_or("30_HARI");
    let custom_start = request.get("startDate").and_then(Value::as_str);
    let custom_end = request.get("endDate").and_then(Value::as_str);
    let req_unit = request.get("unitId").and_then(Value::as_str);
    let req_rombel = request.get("rombelId").and_then(Value::as_str);

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let scope = resolve_analytics_scope(&conn, operator, req_unit, req_rombel)?;
    let (start, today, _) = date_window(&conn, date_range, custom_start, custom_end)?;

    let action = match domain {
        "kehadiran" => "DRILLDOWN_ATTENDANCE",
        "keuangan" => "DRILLDOWN_FINANCE",
        _ => "DRILLDOWN_INVENTORY",
    };
    let filter_json = serde_json::to_string(&request).unwrap_or_else(|_| "{}".to_string());
    write_audit_and_outbox(
        &mut conn,
        &client_id,
        operator,
        action,
        domain,
        Some(target_id),
        &filter_json,
    )?;

    match domain {
        "kehadiran" => {
            if matches!(scope, AnalyticsScope::Empty) {
                return Err(forbidden("Tidak ada akses rincian individu."));
            }
            let (nama, jenis): (String, String) = conn
                .query_row(
                    "SELECT COALESCE(nama, id_unik), COALESCE(jenis_personil, 'Pegawai')
                     FROM master_data WHERE id_unik = ? LIMIT 1;",
                    params![target_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .unwrap_or_else(|_| (target_id.to_string(), "Pegawai".to_string()));
            let is_siswa = jenis.eq_ignore_ascii_case("siswa");
            let mut stmt = conn
                .prepare(
                    "SELECT tanggal, COALESCE(status_kehadiran, 'Kosong'), MAX(COALESCE(menit_terlambat, 0))
                     FROM absensi_harian
                     WHERE id_karyawan = ? AND tanggal BETWEEN ? AND ?
                     GROUP BY tanggal
                     ORDER BY tanggal DESC
                     LIMIT 62;",
                )
                .map_err(db_error)?;
            let heatmap: Vec<Value> = stmt
                .query_map(params![target_id, start, today], |r| {
                    let tgl: String = r.get(0)?;
                    let status: String = r.get(1)?;
                    let menit: i64 = r.get(2)?;
                    Ok(json!({
                        "tanggal": tgl,
                        "status": match status.as_str() {
                            "Hadir" => if menit > 0 { "Terlambat" } else { "Hadir" },
                            "Terlambat" => "Terlambat",
                            "Izin" | "Dispen" | "Dispensasi" => "Izin",
                            "Sakit" => "Sakit",
                            "Alfa" => "Alfa",
                            _ => "Kosong"
                        },
                        "menit_terlambat": menit
                    }))
                })
                .map_err(db_error)?
                .filter_map(Result::ok)
                .collect();
            Ok(json!({
                "domain": "kehadiran",
                "title": nama,
                "subtitle": format!("Pola kehadiran harian ({start} s.d. {today})"),
                "link_href": if is_siswa { "/bimbingan-konseling" } else { "/kepegawaian" },
                "link_label": if is_siswa { "Buka Bimbingan Konseling" } else { "Buka Kepegawaian" },
                "heatmap": heatmap,
                "finance_rows": [],
                "inventory_rows": []
            }))
        }
        "keuangan" => {
            let mut stmt = conn
                .prepare(
                    "SELECT
                        t.id_tagihan,
                        t.nama_siswa,
                        COALESCE(r.nama_rombel, '-') AS rombel_nama,
                        t.jatuh_tempo,
                        (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS sisa
                     FROM keu_tagihan t
                     LEFT JOIN keu_tagihan_batal tb ON tb.id_tagihan = t.id_tagihan
                     LEFT JOIN (
                        SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
                        FROM keu_pembayaran_alokasi a
                        JOIN keu_pembayaran p ON p.id_pembayaran = a.id_pembayaran
                        LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
                        WHERE a.id_tagihan IS NOT NULL AND pb.id_pembayaran IS NULL
                        GROUP BY a.id_tagihan
                     ) d ON d.id_tagihan = t.id_tagihan
                     LEFT JOIN siswa_data s ON s.id_siswa = t.id_siswa
                     LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
                     WHERE tb.id_tagihan IS NULL
                       AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
                     ORDER BY t.jatuh_tempo ASC
                     LIMIT 100;",
                )
                .map_err(db_error)?;
            let finance_rows: Vec<Value> = stmt
                .query_map([], |r| {
                    let due: String = r.get(3)?;
                    let bucket = klasifikasi_aging_hari(&due, &today);
                    Ok((
                        bucket,
                        json!({
                            "id_tagihan": r.get::<_, String>(0)?,
                            "nama_siswa": r.get::<_, String>(1)?,
                            "rombel_nama": r.get::<_, String>(2)?,
                            "jatuh_tempo": due,
                            "sisa_tagihan": r.get::<_, i64>(4)?,
                            "bucket": bucket
                        }),
                    ))
                })
                .map_err(db_error)?
                .filter_map(Result::ok)
                .filter(|(b, _)| target_id == "ALL" || *b == target_id)
                .map(|(_, v)| v)
                .collect();
            Ok(json!({
                "domain": "keuangan",
                "title": format!("Rincian Tunggakan SPP ({target_id})"),
                "subtitle": format!("Per {today} WIB (maks 100 baris)"),
                "link_href": "/tagihan",
                "link_label": "Buka Halaman Tagihan",
                "heatmap": [],
                "finance_rows": finance_rows,
                "inventory_rows": []
            }))
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT
                        p.id_pengajuan,
                        p.nomor,
                        p.tanggal,
                        p.keperluan,
                        COALESCE(p.reason_code, 'OPERASIONAL_RUTIN'),
                        CASE
                            WHEN p.dibatalkan_pada IS NOT NULL THEN 'Dibatalkan'
                            WHEN p.ditolak_pada IS NOT NULL THEN 'Ditolak'
                            WHEN p.disetujui_pada IS NOT NULL THEN 'Disetujui'
                            ELSE 'Menunggu'
                        END AS status,
                        p.disetujui_oleh,
                        COALESCE((
                            SELECT SUM(CASE WHEN b.desimal = 1 THEN (b.jumlah * b.harga_satuan + 50) / 100 ELSE b.jumlah * b.harga_satuan END)
                            FROM inventory_pengajuan_baris b WHERE b.id_pengajuan = p.id_pengajuan
                        ), 0) AS total_est
                     FROM inventory_pengajuan p
                     WHERE p.tanggal BETWEEN ? AND ?
                     ORDER BY p.tanggal DESC
                     LIMIT 100;",
                )
                .map_err(db_error)?;
            let inventory_rows: Vec<Value> = stmt
                .query_map(params![start, today], |r| {
                    Ok(json!({
                        "id_pengajuan": r.get::<_, String>(0)?,
                        "nomor": r.get::<_, String>(1)?,
                        "tanggal": r.get::<_, String>(2)?,
                        "keperluan": r.get::<_, String>(3)?,
                        "reason_code": r.get::<_, String>(4)?,
                        "status": r.get::<_, String>(5)?,
                        "disetujui_oleh": r.get::<_, Option<String>>(6)?,
                        "total_estimasi": r.get::<_, i64>(7)?
                    }))
                })
                .map_err(db_error)?
                .filter_map(Result::ok)
                .collect();
            Ok(json!({
                "domain": "inventaris",
                "title": "Rincian Pengajuan & Persetujuan Inventaris",
                "subtitle": format!("Periode {start} s.d. {today}"),
                "link_href": "/inventaris",
                "link_label": "Buka Halaman Inventaris",
                "heatmap": [],
                "finance_rows": [],
                "inventory_rows": inventory_rows
            }))
        }
    }
}

pub fn log_analytics_export(
    state: &MobileState,
    operator: &OperatorUser,
    request: Value,
) -> Result<Value, CommandError> {
    let action = request
        .get("action")
        .and_then(Value::as_str)
        .filter(|a| matches!(*a, "EXPORT_PDF" | "EXPORT_XLSX"))
        .ok_or_else(|| validation("Aksi ekspor tidak valid."))?;
    let domain = request
        .get("domain")
        .and_then(Value::as_str)
        .filter(|d| TABS.contains(d))
        .unwrap_or("ringkasan");
    let target_id = request.get("targetId").and_then(Value::as_str);
    let filter_json = request
        .get("filterJson")
        .and_then(Value::as_str)
        .unwrap_or("{}");

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    write_audit_and_outbox(
        &mut conn,
        &client_id,
        operator,
        action,
        domain,
        target_id,
        filter_json,
    )?;
    Ok(json!({ "sukses": true }))
}

pub fn save_analytics_target(
    state: &MobileState,
    target_persen: i64,
) -> Result<Value, CommandError> {
    if !(50..=100).contains(&target_persen) {
        return Err(validation("Target kehadiran harus antara 50% sampai 100%."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let val_str = target_persen.to_string();
    let tx = conn.transaction().map_err(db_error)?;
    tx.execute(
        "INSERT INTO setting_gex_system (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
        params![TARGET_KEY, val_str],
    )
    .map_err(db_error)?;
    let payload = json!({ "key": TARGET_KEY, "value": val_str });
    sync::enqueue(&tx, &client_id, "setting", "update", TARGET_KEY, &payload, None)?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "target_persen": target_persen }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn test_operator(is_superadmin: bool, permissions: Vec<&str>, id_karyawan: Option<&str>) -> OperatorUser {
        OperatorUser {
            id: 1,
            kode_operator: "OP001".into(),
            nama_operator: "Tester".into(),
            username: "tester".into(),
            role: "Admin".into(),
            role_id: 1,
            role_key: "admin".into(),
            is_superadmin,
            permissions: permissions.into_iter().map(str::to_owned).collect(),
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: id_karyawan.map(str::to_owned),
            login_at: None,
        }
    }

    #[test]
    fn shared_vectors_match_100_percent() {
        let raw = include_str!("../../../src/lib/validations/executive-analytics.vektor.json");
        let vektor: Value = serde_json::from_str(raw).expect("parse vektor json");

        for v in vektor["kehadiran_basis_poin"].as_array().unwrap() {
            assert_eq!(
                hitung_persen_kehadiran_basis_poin(
                    v["hadir"].as_i64().unwrap(),
                    v["total"].as_i64().unwrap(),
                ),
                v["harapan"].as_i64().unwrap()
            );
        }
        for v in vektor["aging_spp"].as_array().unwrap() {
            assert_eq!(
                klasifikasi_aging_hari(
                    v["jatuh_tempo"].as_str().unwrap(),
                    v["hari_ini"].as_str().unwrap(),
                ),
                v["harapan"].as_str().unwrap()
            );
        }
        for v in vektor["net_movement_akun"].as_array().unwrap() {
            assert_eq!(
                hitung_net_movement_akun(
                    v["saldo_normal"].as_str().unwrap(),
                    v["debit"].as_i64().unwrap(),
                    v["kredit"].as_i64().unwrap(),
                ),
                v["harapan"].as_i64().unwrap()
            );
        }
        for v in vektor["moving_average_anomali"].as_array().unwrap() {
            let hist: Vec<i64> = v["historis"]
                .as_array()
                .unwrap()
                .iter()
                .map(|x| x.as_i64().unwrap())
                .collect();
            let (status, rasio, rata) =
                deteksi_anomali_moving_average(&hist, v["saat_ini"].as_i64().unwrap());
            assert_eq!(status, v["status"].as_str().unwrap());
            assert_eq!(rasio, v["rasio_persen"].as_i64().unwrap());
            assert_eq!(rata, v["rata_rata"].as_i64().unwrap());
        }
        for v in vektor["normalisasi_reason_code"].as_array().unwrap() {
            assert_eq!(
                normalisasi_reason_code(
                    v["reason_code"].as_str(),
                    v["alasan"].as_str(),
                    v["penerima"].as_str(),
                ),
                v["harapan"].as_str().unwrap()
            );
        }
        for v in vektor["format_nominal_kompak"].as_array().unwrap() {
            assert_eq!(
                format_nominal_kompak_id(v["rupiah"].as_i64().unwrap()),
                v["harapan"].as_str().unwrap()
            );
        }
    }

    #[test]
    fn scope_isolation_anti_idor() {
        let dir = tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("init");
        let conn = storage::database(dir.path()).expect("db");

        conn.execute(
            "INSERT INTO akademik_unit (id_unit, nama_unit, urutan, status_aktif) VALUES ('u-smp', 'SMP', 1, 1), ('u-sma', 'SMA', 2, 1);",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO master_data (id_unik, nama, divisi, id_shift, unit) VALUES ('emp-ks', 'Kepsek SMP', 'Pimpinan', 1, 'u-smp'), ('emp-wk', 'Wali 7A', 'Guru', 1, NULL);",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas, id_unit, is_aktif)
             VALUES ('r-7a', 'ta-1', 7, '7A', 'emp-wk', 'u-smp', 1), ('r-8a', 'ta-1', 8, '8A', 'other', 'u-sma', 1);",
            [],
        )
        .unwrap();

        let superadmin = test_operator(true, vec![], None);
        assert_eq!(
            resolve_analytics_scope(&conn, &superadmin, Some("u-sma"), None).unwrap(),
            AnalyticsScope::All
        );

        let kepsek = test_operator(false, vec!["analytics.dashboard.view"], Some("emp-ks"));
        assert!(matches!(
            resolve_analytics_scope(&conn, &kepsek, Some("u-smp"), None).unwrap(),
            AnalyticsScope::Unit { .. }
        ));
        assert!(resolve_analytics_scope(&conn, &kepsek, Some("u-sma"), None).is_err());

        let wali = test_operator(false, vec!["analytics.dashboard.view"], Some("emp-wk"));
        assert!(matches!(
            resolve_analytics_scope(&conn, &wali, None, Some("r-7a")).unwrap(),
            AnalyticsScope::Homeroom { .. }
        ));
        assert!(resolve_analytics_scope(&conn, &wali, None, Some("r-8a")).is_err());
    }

    #[test]
    fn sql_queries_prepare_and_audit_log_is_atomic() {
        let dir = tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("init");
        let mut conn = storage::database(dir.path()).expect("db");
        let op = test_operator(true, vec![], None);

        // Execute all local query builders against real SQLite schema
        let _ = build_attendance_local(&conn, "2026-11-01", "2026-12-20", "SEMUA", 90, &AnalyticsScope::All, None, None);
        let _ = build_finance_local(&conn, "2026-11-01", "2026-12-20", "2026-12-20", "ARUS_KAS_RIIL", &AnalyticsScope::All, None);
        let _ = build_finance_local(&conn, "2026-11-01", "2026-12-20", "2026-12-20", "LABA_RUGI_AKRUAL", &AnalyticsScope::All, None);
        let _ = build_inventory_local(&conn, "2026-11-01", "2026-12-20");

        write_audit_and_outbox(&mut conn, "cid-1", &op, "EXPORT_PDF", "ringkasan", None, "{}").unwrap();
        let audit_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM analitik_audit_log;", [], |r| r.get(0))
            .unwrap();
        let outbox_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'analytics-audit' AND operation = 'log';",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(audit_count, 1);
        assert_eq!(outbox_count, 1);
    }

    #[test]
    fn custom_date_window_validation() {
        let dir = tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("init");
        let conn = storage::database(dir.path()).expect("db");

        let (s, e, long) =
            date_window(&conn, "CUSTOM", Some("2026-11-01"), Some("2026-11-15")).unwrap();
        assert_eq!(s, "2026-11-01");
        assert_eq!(e, "2026-11-15");
        assert!(!long);

        let (_, _, long_span) =
            date_window(&conn, "CUSTOM", Some("2026-09-01"), Some("2026-12-20")).unwrap();
        assert!(long_span);

        assert!(date_window(&conn, "CUSTOM", Some("2026-12-20"), Some("2026-12-01")).is_err());
        assert!(date_window(&conn, "CUSTOM", Some("2024-01-01"), Some("2026-01-01")).is_err());
    }

    #[test]
    fn personnel_group_splits_three_categories_without_overlap() {
        let dir = tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("init");
        let conn = storage::database(dir.path()).expect("db");
        conn.execute_batch(
            r#"
            INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, jabatan_status, jenis_personil, id_shift, status_aktif)
            VALUES
              ('s1', 'S1', 'Siswa Satu', '8A', NULL, 'Siswa', 1, 'Aktif'),
              ('g1', 'G1', 'Guru Satu', 'Kurikulum', 'Guru Mapel', 'Guru', 1, 'Aktif'),
              ('k1', 'K1', 'Karyawan Satu', 'TU', 'Staf TU', 'Pegawai', 1, 'Aktif');
            INSERT INTO absensi_harian (
              tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
              status_kehadiran, status_absen, sumber, update_terakhir,
              menit_terlambat, id_shift, bulan, tahun, id_sesi
            ) VALUES
              ('2026-12-10', 's1', 'Siswa Satu', '8A', '07:00', '14:00', 'Hadir', 'Masuk', 'Scanner', '2026-12-10 07:00:00', 0, 1, 'Desember', 2026, 'es1'),
              ('2026-12-10', 'g1', 'Guru Satu', 'Kurikulum', '07:00', '15:00', 'Hadir', 'Masuk', 'Scanner', '2026-12-10 07:00:00', 0, 1, 'Desember', 2026, 'eg1'),
              ('2026-12-10', 'k1', 'Karyawan Satu', 'TU', '07:00', '16:00', 'Hadir', 'Masuk', 'Scanner', '2026-12-10 07:00:00', 0, 1, 'Desember', 2026, 'ek1');
            "#,
        )
        .expect("seed");

        let (all, _, _, _) = build_attendance_local(&conn, "2026-12-01", "2026-12-20", "SEMUA", 90, &AnalyticsScope::All, None, None);
        assert_eq!(all["individuals"].as_array().unwrap().len(), 3);

        let (siswa, _, _, _) = build_attendance_local(&conn, "2026-12-01", "2026-12-20", "PESERTA_DIDIK", 90, &AnalyticsScope::All, None, None);
        assert_eq!(siswa["individuals"].as_array().unwrap().len(), 1);
        assert_eq!(siswa["individuals"][0]["jenis_personil"], "PESERTA_DIDIK");

        let (guru, _, _, _) = build_attendance_local(&conn, "2026-12-01", "2026-12-20", "GURU", 90, &AnalyticsScope::All, None, None);
        assert_eq!(guru["individuals"].as_array().unwrap().len(), 1);
        assert_eq!(guru["individuals"][0]["jenis_personil"], "GURU");

        let (kar, _, _, _) = build_attendance_local(&conn, "2026-12-01", "2026-12-20", "KARYAWAN", 90, &AnalyticsScope::All, None, None);
        assert_eq!(kar["individuals"].as_array().unwrap().len(), 1);
        assert_eq!(kar["individuals"][0]["jenis_personil"], "KARYAWAN");

        assert_eq!(klasifikasi_personil("Guru", "", true, false), "PESERTA_DIDIK");
        assert_eq!(klasifikasi_personil("", "", false, true), "GURU");
        assert_eq!(klasifikasi_personil("Pegawai", "TU", false, false), "KARYAWAN");
    }
}
