// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/academic_transition.rs`.

//! Transisi Tahun Ajaran, Kenaikan Kelas & Arsip Riwayat Peserta Didik.
//!
//! Kembaran TypeScript:
//! - Aturan murni: `src/lib/validations/academic-transition.ts`
//! - Vektor bersama: `src/lib/validations/academic-transition.vektor.json`
//! - Service web: `src/lib/services/academic/transition.ts`
//!
//! Eksekusi mutasi massal (`preview`, `clone`, `execute`, `rollback`) berjalan
//! **cloud-only** lewat `TursoClient` (atau `sppg-hub.db` saat mode `local_file`)
//! agar tidak memicu konflik outbox antar perangkat. Pembacaan riwayat kelas dan
//! daftar batch membaca SQLite lokal sehingga tetap bekerja offline di Desktop & Mobile.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::hris_cloud::luring;
use super::models::{CommandError, OperatorUser};
use super::turso::{match_totp_step, verify_password, Statement, TursoClient};

const TOTP_WINDOW_ONLINE: i64 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransitionMode {
    LanjutSemester,
    GantiTahun,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransitionStudentAction {
    NaikKelas,
    TetapSemester,
    TinggalKelas,
    Lulus,
    Pindah,
    Keluar,
    DropOut,
    LewatiArsip,
}

impl TransitionStudentAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::NaikKelas => "naik_kelas",
            Self::TetapSemester => "tetap_semester",
            Self::TinggalKelas => "tinggal_kelas",
            Self::Lulus => "lulus",
            Self::Pindah => "pindah",
            Self::Keluar => "keluar",
            Self::DropOut => "drop_out",
            Self::LewatiArsip => "lewati_arsip",
        }
    }

    pub fn is_active(&self) -> bool {
        matches!(
            self,
            Self::NaikKelas | Self::TetapSemester | Self::TinggalKelas
        )
    }

    pub fn is_inactive(&self) -> bool {
        matches!(
            self,
            Self::Lulus | Self::Pindah | Self::Keluar | Self::DropOut
        )
    }

    pub fn revokes_portal(&self) -> bool {
        matches!(self, Self::Pindah | Self::Keluar | Self::DropOut)
    }

    pub fn student_status(&self) -> Option<&'static str> {
        match self {
            Self::NaikKelas | Self::TetapSemester | Self::TinggalKelas => Some("Aktif"),
            Self::Lulus => Some("Lulus"),
            Self::Pindah => Some("Pindah"),
            Self::Keluar => Some("Keluar"),
            Self::DropOut => Some("Drop Out"),
            Self::LewatiArsip => None,
        }
    }

    pub fn riwayat_status(&self) -> Option<&'static str> {
        match self {
            Self::NaikKelas => Some("Naik Kelas"),
            Self::TetapSemester => Some("Aktif"),
            Self::TinggalKelas => Some("Tinggal Kelas"),
            Self::Lulus => Some("Lulus"),
            Self::Pindah => Some("Pindah"),
            Self::Keluar => Some("Keluar"),
            Self::DropOut => Some("Drop Out"),
            Self::LewatiArsip => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RombelRingkas {
    pub id_rombel: String,
    pub id_tahun_ajaran: String,
    pub tingkat: i64,
    pub nama_rombel: String,
    #[serde(default)]
    pub id_jurusan: Option<String>,
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub kapasitas: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HasilTingkatBerikutnya {
    pub aksi_default: TransitionStudentAction,
    pub tingkat_tujuan: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RingkasanBatch {
    pub naik_kelas: usize,
    pub tetap_semester: usize,
    pub tinggal_kelas: usize,
    pub lulus: usize,
    pub pindah: usize,
    pub keluar: usize,
    pub drop_out: usize,
    pub lewati_arsip: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransitionItemInput {
    pub id_siswa: String,
    pub aksi: TransitionStudentAction,
    #[serde(default)]
    pub id_rombel_tujuan: Option<String>,
    #[serde(default)]
    pub alasan: Option<String>,
    #[serde(default)]
    pub tanggal_efektif: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CloneStructureInput {
    pub id_tahun_asal: String,
    pub id_tahun_tujuan: String,
    pub mode: TransitionMode,
    #[serde(default = "default_true")]
    pub salin_wali_kelas: bool,
    #[serde(default)]
    pub salin_guru_mapel: bool,
    #[serde(default)]
    pub salin_jadwal: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExecuteTransitionInput {
    pub id_batch: String,
    pub mode: TransitionMode,
    pub id_tahun_asal: String,
    pub id_tahun_tujuan: String,
    pub items: Vec<TransitionItemInput>,
    pub konfirmasi_frasa: String,
    #[serde(default)]
    pub ack_preflight_warnings: bool,
    pub reauth_password: String,
    #[serde(default)]
    pub reauth_totp: Option<String>,
    #[serde(default)]
    pub aktifkan_tahun_tujuan: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RollbackTransitionInput {
    pub id_batch: String,
    pub alasan_batal: String,
    pub konfirmasi_frasa: String,
    pub reauth_password: String,
    #[serde(default)]
    pub reauth_totp: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SnapshotRiwayatAsal {
    id_riwayat: String,
    exists: bool,
    id_rombel: String,
    nama_rombel_snapshot: String,
    tingkat: i64,
    status_akhir: String,
    tanggal_mulai: Option<String>,
    tanggal_selesai: Option<String>,
    alasan: Option<String>,
    id_batch_transisi: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SnapshotSiswaBefore {
    id_siswa: String,
    id_rombel: String,
    status: String,
    master_divisi: String,
    master_status_aktif: String,
    master_tanggal_selesai_aktif: Option<String>,
    active_keringanan_ids: Vec<String>,
    riwayat_asal: SnapshotRiwayatAsal,
}

// ── Aturan murni (kembar TypeScript `validations/academic-transition.ts`) ──

pub fn deteksi_mode_transisi(
    asal_nama: &str,
    asal_semester: &str,
    tujuan_nama: &str,
    tujuan_semester: &str,
) -> TransitionMode {
    if asal_nama.trim().to_uppercase() == tujuan_nama.trim().to_uppercase()
        && asal_semester.trim().to_lowercase() == "ganjil"
        && tujuan_semester.trim().to_lowercase() == "genap"
    {
        TransitionMode::LanjutSemester
    } else {
        TransitionMode::GantiTahun
    }
}

pub fn urutkan_tingkat_unit(daftar_tingkat: &[i64], jenjang_unit: Option<&str>) -> Vec<i64> {
    let mut set = BTreeSet::new();
    for &t in daftar_tingkat {
        if t >= 0 {
            set.insert(t);
        }
    }
    if !set.is_empty() {
        return set.into_iter().collect();
    }
    match jenjang_unit.unwrap_or("").trim().to_uppercase().as_str() {
        "PAUD" => vec![0, 1],
        "SD" => vec![1, 2, 3, 4, 5, 6],
        "SMP" => vec![7, 8, 9],
        "SMA" | "SMK" => vec![10, 11, 12],
        "UMUM" => vec![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        _ => vec![10, 11, 12],
    }
}

pub fn baca_tingkat_dari_keterangan_unit(
    keterangan: Option<&str>,
    jenjang_unit: Option<&str>,
) -> Vec<i64> {
    let mut tingkat = Vec::new();
    if let Some(raw) = keterangan {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if let Ok(parsed) = serde_json::from_str::<Value>(trimmed) {
                let arr = parsed
                    .get("daftar_tingkat")
                    .and_then(Value::as_array)
                    .or_else(|| parsed.get("tingkat").and_then(Value::as_array));
                if let Some(items) = arr {
                    for item in items {
                        let val = item
                            .get("tingkat")
                            .or_else(|| item.get("value"))
                            .or_else(|| item.get("level"))
                            .and_then(Value::as_i64);
                        if let Some(t) = val {
                            if t >= 0 {
                                tingkat.push(t);
                            }
                        }
                    }
                }
            }
        }
    }
    urutkan_tingkat_unit(&tingkat, jenjang_unit)
}

pub fn tentukan_tingkat_berikutnya(
    tingkat_sekarang: i64,
    daftar_tingkat_unit: &[i64],
    jenjang_unit: Option<&str>,
    mode: TransitionMode,
) -> HasilTingkatBerikutnya {
    if mode == TransitionMode::LanjutSemester {
        return HasilTingkatBerikutnya {
            aksi_default: TransitionStudentAction::TetapSemester,
            tingkat_tujuan: Some(tingkat_sekarang),
        };
    }

    let urutan = urutkan_tingkat_unit(daftar_tingkat_unit, jenjang_unit);
    if let Some(idx) = urutan.iter().position(|&t| t == tingkat_sekarang) {
        if idx + 1 >= urutan.len() {
            return HasilTingkatBerikutnya {
                aksi_default: TransitionStudentAction::Lulus,
                tingkat_tujuan: None,
            };
        }
        return HasilTingkatBerikutnya {
            aksi_default: TransitionStudentAction::NaikKelas,
            tingkat_tujuan: Some(urutan[idx + 1]),
        };
    }

    if let Some(&next) = urutan.iter().find(|&&t| t > tingkat_sekarang) {
        return HasilTingkatBerikutnya {
            aksi_default: TransitionStudentAction::NaikKelas,
            tingkat_tujuan: Some(next),
        };
    }

    HasilTingkatBerikutnya {
        aksi_default: TransitionStudentAction::Lulus,
        tingkat_tujuan: None,
    }
}

fn norm_spaces_upper(s: &str) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_uppercase()
}

pub fn ekstrak_akhiran_rombel(nama_rombel: &str) -> String {
    let normalized = norm_spaces_upper(nama_rombel);
    let prefixes = [
        "XIII", "XII", "XI", "IX", "VIII", "VII", "VI", "IV", "III", "II", "X", "V", "I",
    ];
    for p in prefixes {
        if let Some(rest) = normalized.strip_prefix(p) {
            let trimmed = rest.trim();
            if !trimmed.is_empty() {
                return trimmed.to_owned();
            }
        }
    }
    let digit_len = normalized
        .chars()
        .take(2)
        .take_while(|c| c.is_ascii_digit())
        .count();
    if digit_len > 0 {
        let rest: String = normalized.chars().skip(digit_len).collect();
        let trimmed = rest.trim();
        if !trimmed.is_empty() {
            return trimmed.to_owned();
        }
    }
    normalized
}

pub fn cocokkan_rombel_tujuan(
    rombel_asal: &RombelRingkas,
    tingkat_tujuan: Option<i64>,
    daftar_rombel_tujuan: &[RombelRingkas],
) -> Option<String> {
    let target_tingkat = tingkat_tujuan?;
    let asal_unit = rombel_asal.id_unit.as_deref().unwrap_or("").trim();
    let asal_jurusan = rombel_asal.id_jurusan.as_deref().unwrap_or("").trim();
    let asal_akhiran = ekstrak_akhiran_rombel(&rombel_asal.nama_rombel);
    let asal_nama_norm = norm_spaces_upper(&rombel_asal.nama_rombel);

    let kandidat: Vec<&RombelRingkas> = daftar_rombel_tujuan
        .iter()
        .filter(|r| r.tingkat == target_tingkat)
        .collect();
    if kandidat.is_empty() {
        return None;
    }

    if let Some(found) = kandidat.iter().find(|r| {
        r.id_unit.as_deref().unwrap_or("").trim() == asal_unit
            && r.id_jurusan.as_deref().unwrap_or("").trim() == asal_jurusan
            && norm_spaces_upper(&r.nama_rombel) == asal_nama_norm
    }) {
        return Some(found.id_rombel.clone());
    }

    if let Some(found) = kandidat.iter().find(|r| {
        r.id_unit.as_deref().unwrap_or("").trim() == asal_unit
            && r.id_jurusan.as_deref().unwrap_or("").trim() == asal_jurusan
            && ekstrak_akhiran_rombel(&r.nama_rombel) == asal_akhiran
    }) {
        return Some(found.id_rombel.clone());
    }

    if let Some(found) = kandidat.iter().find(|r| {
        r.id_jurusan.as_deref().unwrap_or("").trim() == asal_jurusan
            && ekstrak_akhiran_rombel(&r.nama_rombel) == asal_akhiran
    }) {
        return Some(found.id_rombel.clone());
    }

    let same_group: Vec<&&RombelRingkas> = kandidat
        .iter()
        .filter(|r| {
            r.id_unit.as_deref().unwrap_or("").trim() == asal_unit
                && r.id_jurusan.as_deref().unwrap_or("").trim() == asal_jurusan
        })
        .collect();
    if same_group.len() == 1 {
        return Some(same_group[0].id_rombel.clone());
    }

    if kandidat.len() == 1 {
        return Some(kandidat[0].id_rombel.clone());
    }

    None
}

pub fn bangun_frasa_konfirmasi(_mode: TransitionMode, nama_tahun_tujuan: &str) -> String {
    format!("TRANSISI {}", nama_tahun_tujuan.trim().to_uppercase())
}

pub fn bangun_frasa_batal(id_batch: &str) -> String {
    let prefix: String = id_batch.trim().chars().take(8).collect();
    format!("BATAL {}", prefix.to_uppercase())
}

pub fn validasi_batch_transisi(
    mode: TransitionMode,
    id_tahun_asal: &str,
    id_tahun_tujuan: &str,
    items: &[TransitionItemInput],
    konfirmasi_frasa: &str,
    ack_preflight_warnings: bool,
    nama_tahun_tujuan: &str,
    rombel_tujuan_ids: &HashSet<String>,
    preflight_warning_count: usize,
) -> Result<(), (&'static str, String)> {
    if id_tahun_asal.trim() == id_tahun_tujuan.trim() {
        return Err((
            "SAME_ACADEMIC_YEAR",
            "Tahun ajaran asal dan tujuan tidak boleh sama.".into(),
        ));
    }

    let frasa_wajib = bangun_frasa_konfirmasi(mode, nama_tahun_tujuan);
    if konfirmasi_frasa.trim().to_uppercase() != frasa_wajib {
        return Err((
            "CONFIRMATION_MISMATCH",
            format!("Frasa konfirmasi tidak cocok. Ketik persis: {frasa_wajib}"),
        ));
    }

    if preflight_warning_count > 0 && !ack_preflight_warnings {
        return Err((
            "PREFLIGHT_ACK_REQUIRED",
            "Masih ada peringatan pre-flight. Centang pengakuan sadar risiko sebelum melanjutkan."
                .into(),
        ));
    }

    let mut seen = HashSet::new();
    for item in items {
        if !seen.insert(item.id_siswa.as_str()) {
            return Err((
                "DUPLICATE_STUDENT",
                format!(
                    "Siswa {} muncul lebih dari satu kali dalam batch.",
                    item.id_siswa
                ),
            ));
        }

        if item.aksi.is_active() {
            let target = item.id_rombel_tujuan.as_deref().unwrap_or("").trim();
            if target.is_empty() {
                return Err((
                    "TARGET_ROMBEL_REQUIRED",
                    format!("Rombel tujuan wajib dipilih untuk siswa {}.", item.id_siswa),
                ));
            }
            if !rombel_tujuan_ids.contains(target) {
                return Err((
                    "INVALID_TARGET_ROMBEL",
                    format!("Rombel tujuan {target} bukan bagian dari tahun ajaran tujuan."),
                ));
            }
        }
    }

    Ok(())
}

pub fn hitung_ringkasan_batch(items: &[TransitionItemInput]) -> RingkasanBatch {
    let mut r = RingkasanBatch {
        total: items.len(),
        ..Default::default()
    };
    for item in items {
        match item.aksi {
            TransitionStudentAction::NaikKelas => r.naik_kelas += 1,
            TransitionStudentAction::TetapSemester => r.tetap_semester += 1,
            TransitionStudentAction::TinggalKelas => r.tinggal_kelas += 1,
            TransitionStudentAction::Lulus => r.lulus += 1,
            TransitionStudentAction::Pindah => r.pindah += 1,
            TransitionStudentAction::Keluar => r.keluar += 1,
            TransitionStudentAction::DropOut => r.drop_out += 1,
            TransitionStudentAction::LewatiArsip => r.lewati_arsip += 1,
        }
    }
    r
}

fn new_id(prefix: &str) -> String {
    super::hris::new_id(&format!("{prefix}_"))
}

fn val_str(v: &HashMap<String, Value>, key: &str) -> String {
    v.get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned()
}

fn val_opt_str(v: &HashMap<String, Value>, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .filter(|s| !s.is_empty())
}

fn val_i64(v: &HashMap<String, Value>, key: &str) -> i64 {
    v.get(key).and_then(Value::as_i64).unwrap_or(0)
}

async fn verify_reauth(
    turso: &TursoClient,
    operator: &OperatorUser,
    password: &str,
    totp_code: Option<&str>,
) -> Result<(), CommandError> {
    let res = turso
        .query_one(
            r#"SELECT id, password_hash, COALESCE(totp_enabled, 0) AS totp_enabled,
                      COALESCE(totp_secret, '') AS totp_secret, totp_last_step
               FROM master_operator WHERE id = ?1 LIMIT 1;"#,
            vec![json!(operator.id)],
        )
        .await
        .map_err(luring)?;
    let rows = res.to_objects();
    let Some(row) = rows.first() else {
        return Err(CommandError::new("UNAUTHORIZED", "Akun operator tidak ditemukan."));
    };
    let stored_hash = val_str(row, "password_hash");
    if password.is_empty() || !verify_password(password, &stored_hash) {
        return Err(CommandError::new(
            "REAUTH_FAILED",
            "Password verifikasi ulang tidak cocok.",
        ));
    }

    if val_i64(row, "totp_enabled") == 1 {
        let code = totp_code.unwrap_or("").trim();
        if code.is_empty() {
            return Err(CommandError::new(
                "TOTP_REQUIRED",
                "Kode 2FA (TOTP) wajib diisi karena verifikasi dua langkah aktif pada akun Anda.",
            ));
        }
        let secret = val_str(row, "totp_secret");
        let now_sec = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let Some(step) = match_totp_step(&secret, code, now_sec, TOTP_WINDOW_ONLINE) else {
            return Err(CommandError::new(
                "TOTP_INVALID",
                "Kode 2FA (TOTP) tidak valid atau sudah kedaluwarsa.",
            ));
        };
        if let Some(last_step) = row.get("totp_last_step").and_then(Value::as_i64) {
            if step <= last_step {
                return Err(CommandError::new(
                    "TOTP_REUSED",
                    "Kode 2FA sudah pernah digunakan. Tunggu kode berikutnya.",
                ));
            }
        }
        turso
            .query_one(
                "UPDATE master_operator SET totp_last_step = ?1 WHERE id = ?2;",
                vec![json!(step), json!(operator.id)],
            )
            .await
            .map_err(luring)?;
    }

    Ok(())
}

// ── Cloud-only Operations ──

pub async fn preview_transition(
    turso: &TursoClient,
    id_tahun_asal: &str,
    id_tahun_tujuan: &str,
    requested_mode: Option<TransitionMode>,
) -> Result<Value, CommandError> {
    if id_tahun_asal.trim() == id_tahun_tujuan.trim() {
        return Err(CommandError::new(
            "SAME_ACADEMIC_YEAR",
            "Tahun ajaran asal dan tujuan tidak boleh sama.",
        ));
    }

    let ta_rows = turso
        .query_one(
            r#"SELECT id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif
               FROM akademik_tahun_ajaran WHERE id_tahun_ajaran IN (?1, ?2);"#,
            vec![json!(id_tahun_asal), json!(id_tahun_tujuan)],
        )
        .await
        .map_err(luring)?
        .to_objects();

    let tahun_asal = ta_rows
        .iter()
        .find(|r| val_str(r, "id_tahun_ajaran") == id_tahun_asal)
        .cloned()
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Tahun ajaran asal tidak ditemukan."))?;
    let tahun_tujuan = ta_rows
        .iter()
        .find(|r| val_str(r, "id_tahun_ajaran") == id_tahun_tujuan)
        .cloned()
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Tahun ajaran tujuan tidak ditemukan."))?;

    let mode = requested_mode.unwrap_or_else(|| {
        deteksi_mode_transisi(
            &val_str(&tahun_asal, "nama_tahun"),
            &val_str(&tahun_asal, "semester"),
            &val_str(&tahun_tujuan, "nama_tahun"),
            &val_str(&tahun_tujuan, "semester"),
        )
    });

    let unit_rows = turso
        .query_one(
            "SELECT id_unit, jenjang, keterangan FROM akademik_unit ORDER BY urutan ASC, nama_unit ASC\n-- batas: daftar unit sekolah\n;",
            vec![],
        )
        .await
        .map_err(luring)?
        .to_objects();
    let mut unit_map: HashMap<String, (Option<String>, Option<String>)> = HashMap::new();
    for u in unit_rows {
        unit_map.insert(
            val_str(&u, "id_unit"),
            (val_opt_str(&u, "jenjang"), val_opt_str(&u, "keterangan")),
        );
    }

    let rombel_rows = turso
        .query_one(
            r#"SELECT id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel, kapasitas, id_unit
               FROM akademik_rombel WHERE id_tahun_ajaran IN (?1, ?2) ORDER BY tingkat ASC, nama_rombel ASC;"#,
            vec![json!(id_tahun_asal), json!(id_tahun_tujuan)],
        )
        .await
        .map_err(luring)?
        .to_objects();

    let mut rombel_asal = Vec::new();
    let mut rombel_tujuan = Vec::new();
    let mut rombel_tujuan_map: HashMap<String, RombelRingkas> = HashMap::new();
    for r in rombel_rows {
        let item = RombelRingkas {
            id_rombel: val_str(&r, "id_rombel"),
            id_tahun_ajaran: val_str(&r, "id_tahun_ajaran"),
            tingkat: val_i64(&r, "tingkat"),
            nama_rombel: val_str(&r, "nama_rombel"),
            id_jurusan: val_opt_str(&r, "id_jurusan"),
            id_unit: val_opt_str(&r, "id_unit"),
            kapasitas: Some(r.get("kapasitas").and_then(Value::as_i64).unwrap_or(36)),
        };
        if item.id_tahun_ajaran == id_tahun_asal {
            rombel_asal.push(item);
        } else {
            rombel_tujuan_map.insert(item.id_rombel.clone(), item.clone());
            rombel_tujuan.push(item);
        }
    }

    let siswa_rows = turso
        .query_one(
            r#"SELECT s.id_siswa, COALESCE(s.nis, '') AS nis, COALESCE(s.nisn, '') AS nisn,
                      s.nama_lengkap, s.status AS status_saat_ini,
                      r.id_rombel, r.nama_rombel, r.tingkat, r.id_jurusan, r.id_unit
               FROM siswa_data s
               JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
               WHERE r.id_tahun_ajaran = ?1
               ORDER BY r.tingkat ASC, r.nama_rombel ASC, s.nama_lengkap ASC;"#,
            vec![json!(id_tahun_asal)],
        )
        .await
        .map_err(luring)?
        .to_objects();

    let tunggakan_rows = turso
        .query_one(
            r#"SELECT t.id_siswa, COUNT(*) AS jumlah_tunggakan,
                      SUM(t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS total_tunggakan
               FROM keu_tagihan t
               LEFT JOIN keu_tagihan_batal b ON b.id_tagihan = t.id_tagihan
               LEFT JOIN (
                 SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
                 FROM keu_pembayaran_alokasi a
                 LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = a.id_pembayaran
                 WHERE pb.id_pembayaran IS NULL
                 GROUP BY a.id_tagihan
               ) d ON d.id_tagihan = t.id_tagihan
               WHERE b.id_tagihan IS NULL
                 AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
               GROUP BY t.id_siswa
               -- batas: agregasi per siswa
               ;"#,
            vec![],
        )
        .await
        .map_err(luring)?
        .to_objects();
    let mut tunggakan_map: HashMap<String, (i64, i64)> = HashMap::new();
    for t in tunggakan_rows {
        tunggakan_map.insert(
            val_str(&t, "id_siswa"),
            (val_i64(&t, "jumlah_tunggakan"), val_i64(&t, "total_tunggakan")),
        );
    }

    let rapor_rows = turso
        .query_one(
            r#"SELECT DISTINCT id_rombel FROM rapor_snapshot
               WHERE id_tahun_ajaran = ?1 AND status IN ('Dibekukan', 'Dipublikasikan');"#,
            vec![json!(id_tahun_asal)],
        )
        .await
        .map_err(luring)?
        .to_objects();
    let rapor_beku: HashSet<String> = rapor_rows
        .into_iter()
        .map(|r| val_str(&r, "id_rombel"))
        .collect();

    let mut target_counts: HashMap<String, i64> = HashMap::new();
    let mut tunggakan_count = 0usize;
    let mut rapor_belum_beku_count = 0usize;
    let mut summary_items = Vec::new();
    let mut items = Vec::new();

    for row in siswa_rows {
        let id_siswa = val_str(&row, "id_siswa");
        let status_saat_ini = val_str(&row, "status_saat_ini");
        let id_rombel_asal = val_str(&row, "id_rombel");
        let nama_rombel_asal = val_str(&row, "nama_rombel");
        let tingkat_asal = val_i64(&row, "tingkat");
        let id_unit = val_opt_str(&row, "id_unit");
        let id_jurusan = val_opt_str(&row, "id_jurusan");

        let (jenjang, ket) = id_unit
            .as_deref()
            .and_then(|u| unit_map.get(u))
            .cloned()
            .unwrap_or((None, None));
        let daftar_tingkat = baca_tingkat_dari_keterangan_unit(ket.as_deref(), jenjang.as_deref());

        let (aksi_default, id_rombel_tujuan) = if status_saat_ini != "Aktif" {
            (TransitionStudentAction::LewatiArsip, None)
        } else {
            let next = tentukan_tingkat_berikutnya(
                tingkat_asal,
                &daftar_tingkat,
                jenjang.as_deref(),
                mode,
            );
            let target = cocokkan_rombel_tujuan(
                &RombelRingkas {
                    id_rombel: id_rombel_asal.clone(),
                    id_tahun_ajaran: id_tahun_asal.to_owned(),
                    tingkat: tingkat_asal,
                    nama_rombel: nama_rombel_asal.clone(),
                    id_jurusan,
                    id_unit,
                    kapasitas: None,
                },
                next.tingkat_tujuan,
                &rombel_tujuan,
            );
            (next.aksi_default, target)
        };

        if let Some(ref tid) = id_rombel_tujuan {
            *target_counts.entry(tid.clone()).or_insert(0) += 1;
        }

        let (jumlah_tunggakan, total_tunggakan) =
            tunggakan_map.get(&id_siswa).copied().unwrap_or((0, 0));
        let sudah_beku = rapor_beku.contains(&id_rombel_asal);
        if status_saat_ini == "Aktif" {
            if total_tunggakan > 0 {
                tunggakan_count += 1;
            }
            if !sudah_beku {
                rapor_belum_beku_count += 1;
            }
        }

        let nama_rombel_tujuan = id_rombel_tujuan
            .as_deref()
            .and_then(|tid| rombel_tujuan_map.get(tid))
            .map(|r| r.nama_rombel.clone());

        summary_items.push(TransitionItemInput {
            id_siswa: id_siswa.clone(),
            aksi: aksi_default,
            id_rombel_tujuan: id_rombel_tujuan.clone(),
            alasan: None,
            tanggal_efektif: None,
        });

        items.push(json!({
            "id_siswa": id_siswa,
            "nis": val_str(&row, "nis"),
            "nisn": val_str(&row, "nisn"),
            "nama_lengkap": val_str(&row, "nama_lengkap"),
            "id_rombel_asal": id_rombel_asal,
            "nama_rombel_asal": nama_rombel_asal,
            "tingkat_asal": tingkat_asal,
            "status_saat_ini": status_saat_ini,
            "aksi_default": aksi_default.as_str(),
            "id_rombel_tujuan_default": id_rombel_tujuan,
            "nama_rombel_tujuan_default": nama_rombel_tujuan,
            "jumlah_tunggakan": jumlah_tunggakan,
            "total_tunggakan": total_tunggakan,
            "rapor_beku": sudah_beku,
        }));
    }

    let mut kapasitas_lebih = Vec::new();
    for (tid, proyeksi) in target_counts {
        if let Some(r) = rombel_tujuan_map.get(&tid) {
            let cap = r.kapasitas.unwrap_or(36);
            if proyeksi > cap {
                kapasitas_lebih.push(json!({
                    "id_rombel": tid,
                    "nama_rombel": r.nama_rombel,
                    "proyeksi": proyeksi,
                    "kapasitas": cap,
                }));
            }
        }
    }

    let ringkasan = hitung_ringkasan_batch(&summary_items);
    let total_warnings = tunggakan_count + rapor_belum_beku_count + kapasitas_lebih.len();
    let frasa = bangun_frasa_konfirmasi(mode, &val_str(&tahun_tujuan, "nama_tahun"));

    Ok(json!({
        "sukses": true,
        "mode": mode,
        "tahun_asal": tahun_asal,
        "tahun_tujuan": tahun_tujuan,
        "rombel_asal": rombel_asal,
        "rombel_tujuan": rombel_tujuan,
        "items": items,
        "preflight": {
            "tunggakan_count": tunggakan_count,
            "rapor_belum_beku_count": rapor_belum_beku_count,
            "kapasitas_lebih_rombel": kapasitas_lebih,
            "total_warnings": total_warnings,
        },
        "ringkasan": ringkasan,
        "frasa_konfirmasi": frasa,
    }))
}

pub async fn clone_structure(
    turso: &TursoClient,
    input: &CloneStructureInput,
) -> Result<Value, CommandError> {
    if input.id_tahun_asal.trim() == input.id_tahun_tujuan.trim() {
        return Err(CommandError::new(
            "SAME_ACADEMIC_YEAR",
            "Tahun ajaran asal dan tujuan tidak boleh sama.",
        ));
    }

    let asal_rows = turso
        .query_one(
            r#"SELECT id_rombel, tingkat, id_jurusan, nama_rombel, id_wali_kelas,
                      kapasitas, ruang_kelas, id_unit, fase
               FROM akademik_rombel WHERE id_tahun_ajaran = ?1 AND is_aktif = 1
               ORDER BY tingkat ASC, nama_rombel ASC;"#,
            vec![json!(input.id_tahun_asal)],
        )
        .await
        .map_err(luring)?
        .to_objects();

    let tujuan_rows = turso
        .query_one(
            r#"SELECT id_rombel, tingkat, id_unit, nama_rombel
               FROM akademik_rombel WHERE id_tahun_ajaran = ?1;"#,
            vec![json!(input.id_tahun_tujuan)],
        )
        .await
        .map_err(luring)?
        .to_objects();

    let mut existing_by_key: HashMap<String, String> = HashMap::new();
    for r in tujuan_rows {
        let key = format!(
            "{}|{}|{}",
            val_i64(&r, "tingkat"),
            val_str(&r, "id_unit").trim(),
            val_str(&r, "nama_rombel").trim().to_uppercase()
        );
        existing_by_key.insert(key, val_str(&r, "id_rombel"));
    }

    let mut rombel_map: HashMap<String, String> = HashMap::new();
    let mut statements = Vec::new();
    let mut rombel_dibuat = 0usize;
    let mut rombel_dilewati = 0usize;

    for row in asal_rows {
        let old_id = val_str(&row, "id_rombel");
        let tingkat = val_i64(&row, "tingkat");
        let id_unit = val_str(&row, "id_unit");
        let nama = val_str(&row, "nama_rombel");
        let key = format!(
            "{}|{}|{}",
            tingkat,
            id_unit.trim(),
            nama.trim().to_uppercase()
        );
        if let Some(existing_id) = existing_by_key.get(&key) {
            rombel_map.insert(old_id, existing_id.clone());
            rombel_dilewati += 1;
            continue;
        }
        let new_id_val = new_id("rmb");
        rombel_map.insert(old_id, new_id_val.clone());
        existing_by_key.insert(key, new_id_val.clone());
        rombel_dibuat += 1;
        statements.push(Statement::new(
            r#"INSERT INTO akademik_rombel (
                  id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel,
                  id_wali_kelas, kapasitas, ruang_kelas, is_aktif, id_unit, fase
               ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10);"#,
            vec![
                json!(new_id_val),
                json!(input.id_tahun_tujuan),
                json!(tingkat),
                row.get("id_jurusan").cloned().unwrap_or(Value::Null),
                json!(nama.trim()),
                if input.salin_wali_kelas {
                    row.get("id_wali_kelas").cloned().unwrap_or(Value::Null)
                } else {
                    Value::Null
                },
                json!(row.get("kapasitas").and_then(Value::as_i64).unwrap_or(36)),
                row.get("ruang_kelas").cloned().unwrap_or(Value::Null),
                if id_unit.trim().is_empty() {
                    Value::Null
                } else {
                    json!(id_unit.trim())
                },
                row.get("fase").cloned().unwrap_or(Value::Null),
            ],
        ));
    }

    let mut penugasan_disalin = 0usize;
    if input.salin_guru_mapel && !rombel_map.is_empty() {
        let old_assign = turso
            .query_one(
                "SELECT id_rombel, id_mapel, id_guru FROM akademik_guru_mapel WHERE id_tahun_ajaran = ?1;",
                vec![json!(input.id_tahun_asal)],
            )
            .await
            .map_err(luring)?
            .to_objects();
        let existing_assign = turso
            .query_one(
                "SELECT id_rombel, id_mapel, id_guru FROM akademik_guru_mapel WHERE id_tahun_ajaran = ?1;",
                vec![json!(input.id_tahun_tujuan)],
            )
            .await
            .map_err(luring)?
            .to_objects();
        let mut set: HashSet<String> = existing_assign
            .into_iter()
            .map(|r| {
                format!(
                    "{}|{}|{}",
                    val_str(&r, "id_rombel"),
                    val_str(&r, "id_mapel"),
                    val_str(&r, "id_guru")
                )
            })
            .collect();
        for r in old_assign {
            let Some(new_rombel) = rombel_map.get(&val_str(&r, "id_rombel")) else {
                continue;
            };
            let id_mapel = val_str(&r, "id_mapel");
            let id_guru = val_str(&r, "id_guru");
            let key = format!("{new_rombel}|{id_mapel}|{id_guru}");
            if set.insert(key) {
                penugasan_disalin += 1;
                statements.push(Statement::new(
                    r#"INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
                       VALUES (?1, ?2, ?3, ?4, ?5);"#,
                    vec![
                        json!(new_id("gmp")),
                        json!(input.id_tahun_tujuan),
                        json!(new_rombel),
                        json!(id_mapel),
                        json!(id_guru),
                    ],
                ));
            }
        }
    }

    let mut jadwal_disalin = 0usize;
    if input.salin_jadwal && !rombel_map.is_empty() {
        let old_sched = turso
            .query_one(
                r#"SELECT id_rombel, id_mapel, id_guru, hari, jam_ke
                   FROM jadwal_mengajar WHERE id_tahun_ajaran = ?1 AND is_aktif = 1;"#,
                vec![json!(input.id_tahun_asal)],
            )
            .await
            .map_err(luring)?
            .to_objects();
        let existing_sched = turso
            .query_one(
                "SELECT id_rombel, hari, jam_ke FROM jadwal_mengajar WHERE id_tahun_ajaran = ?1;",
                vec![json!(input.id_tahun_tujuan)],
            )
            .await
            .map_err(luring)?
            .to_objects();
        let mut set: HashSet<String> = existing_sched
            .into_iter()
            .map(|r| {
                format!(
                    "{}|{}|{}",
                    val_str(&r, "id_rombel"),
                    val_str(&r, "hari"),
                    val_str(&r, "jam_ke")
                )
            })
            .collect();
        for r in old_sched {
            let Some(new_rombel) = rombel_map.get(&val_str(&r, "id_rombel")) else {
                continue;
            };
            let hari = val_i64(&r, "hari");
            let jam_ke = val_str(&r, "jam_ke");
            let key = format!("{new_rombel}|{hari}|{jam_ke}");
            if set.insert(key) {
                jadwal_disalin += 1;
                statements.push(Statement::new(
                    r#"INSERT INTO jadwal_mengajar (
                          id_jadwal, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                          hari, jam_ke, is_aktif, created_at, updated_at
                       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now'), datetime('now'));"#,
                    vec![
                        json!(new_id("jdw")),
                        json!(input.id_tahun_tujuan),
                        json!(new_rombel),
                        json!(val_str(&r, "id_mapel")),
                        json!(val_str(&r, "id_guru")),
                        json!(hari),
                        json!(jam_ke),
                    ],
                ));
            }
        }
    }

    if !statements.is_empty() {
        turso.execute_atomic(statements).await.map_err(luring)?;
    }

    Ok(json!({
        "sukses": true,
        "rombel_dibuat": rombel_dibuat,
        "rombel_dilewati": rombel_dilewati,
        "penugasan_disalin": penugasan_disalin,
        "jadwal_disalin": jadwal_disalin,
    }))
}

pub async fn execute_transition(
    turso: &TursoClient,
    operator: &OperatorUser,
    input: &ExecuteTransitionInput,
) -> Result<Value, CommandError> {
    if input.id_batch.trim().len() < 8 {
        return Err(CommandError::new("VALIDATION_ERROR", "ID batch tidak valid."));
    }

    // Idempotency check
    let existing = turso
        .query_one(
            "SELECT id_batch, ringkasan_json, status FROM akademik_transisi_batch WHERE id_batch = ?1 LIMIT 1;",
            vec![json!(input.id_batch)],
        )
        .await
        .map_err(luring)?
        .to_objects();
    if let Some(row) = existing.first() {
        let ringkasan: Value =
            serde_json::from_str(&val_str(row, "ringkasan_json")).unwrap_or(json!({}));
        return Ok(json!({
            "sukses": true,
            "idempotent": true,
            "id_batch": val_str(row, "id_batch"),
            "status": val_str(row, "status"),
            "ringkasan": ringkasan,
        }));
    }

    verify_reauth(
        turso,
        operator,
        &input.reauth_password,
        input.reauth_totp.as_deref(),
    )
    .await?;

    let preview = preview_transition(
        turso,
        &input.id_tahun_asal,
        &input.id_tahun_tujuan,
        Some(input.mode),
    )
    .await?;
    let nama_tahun_tujuan = preview
        .get("tahun_tujuan")
        .and_then(|v| v.get("nama_tahun"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let tanggal_mulai_asal = preview
        .get("tahun_asal")
        .and_then(|v| v.get("tanggal_mulai"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    let tanggal_mulai_tujuan = preview
        .get("tahun_tujuan")
        .and_then(|v| v.get("tanggal_mulai"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();

    let mut rombel_tujuan_map: HashMap<String, (String, i64)> = HashMap::new();
    let mut rombel_tujuan_ids = HashSet::new();
    if let Some(arr) = preview.get("rombel_tujuan").and_then(Value::as_array) {
        for r in arr {
            let rid = r
                .get("id_rombel")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let nama = r
                .get("nama_rombel")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let tingkat = r.get("tingkat").and_then(Value::as_i64).unwrap_or(0);
            rombel_tujuan_ids.insert(rid.clone());
            rombel_tujuan_map.insert(rid, (nama, tingkat));
        }
    }
    let warning_count = preview
        .get("preflight")
        .and_then(|v| v.get("total_warnings"))
        .and_then(Value::as_u64)
        .unwrap_or(0) as usize;

    validasi_batch_transisi(
        input.mode,
        &input.id_tahun_asal,
        &input.id_tahun_tujuan,
        &input.items,
        &input.konfirmasi_frasa,
        input.ack_preflight_warnings,
        nama_tahun_tujuan,
        &rombel_tujuan_ids,
        warning_count,
    )
    .map_err(|(code, msg)| CommandError::new(code, msg))?;

    let affected_ids: Vec<String> = input
        .items
        .iter()
        .filter(|i| i.aksi != TransitionStudentAction::LewatiArsip)
        .map(|i| i.id_siswa.clone())
        .collect();

    let mut snapshots: Vec<SnapshotSiswaBefore> = Vec::new();
    if !affected_ids.is_empty() {
        let ph = (1..=affected_ids.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(", ");
        let args: Vec<Value> = affected_ids.iter().map(|id| json!(id)).collect();

        let siswa_rows = turso
            .query_one(
                &format!(
                    "SELECT s.id_siswa, s.id_rombel, s.status, r.nama_rombel, r.tingkat, \
                            COALESCE(m.divisi, '') AS master_divisi, \
                            COALESCE(m.status_aktif, 'Aktif') AS master_status_aktif, \
                            m.tanggal_selesai_aktif AS master_tanggal_selesai_aktif \
                     FROM siswa_data s \
                     JOIN akademik_rombel r ON r.id_rombel = s.id_rombel \
                     LEFT JOIN master_data m ON m.id_unik = s.id_siswa \
                     WHERE s.id_siswa IN ({ph});"
                ),
                args.clone(),
            )
            .await
            .map_err(luring)?
            .to_objects();

        let mut riwayat_args = vec![json!(input.id_tahun_asal)];
        riwayat_args.extend(args.clone());
        let riwayat_ph = (2..=affected_ids.len() + 1)
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(", ");
        let riwayat_rows = turso
            .query_one(
                &format!(
                    "SELECT id_riwayat, id_siswa, id_rombel, nama_rombel_snapshot, tingkat, \
                            status_akhir, tanggal_mulai, tanggal_selesai, alasan, id_batch_transisi \
                     FROM siswa_riwayat_rombel \
                     WHERE id_tahun_ajaran = ?1 AND id_siswa IN ({riwayat_ph});"
                ),
                riwayat_args,
            )
            .await
            .map_err(luring)?
            .to_objects();
        let mut riwayat_map: HashMap<String, HashMap<String, Value>> = HashMap::new();
        for r in riwayat_rows {
            riwayat_map.insert(val_str(&r, "id_siswa"), r);
        }

        let keringanan_rows = turso
            .query_one(
                &format!(
                    "SELECT id_keringanan, id_siswa FROM keu_keringanan \
                     WHERE is_aktif = 1 AND id_siswa IN ({ph});"
                ),
                args,
            )
            .await
            .map_err(luring)?
            .to_objects();
        let mut keringanan_map: HashMap<String, Vec<String>> = HashMap::new();
        for k in keringanan_rows {
            keringanan_map
                .entry(val_str(&k, "id_siswa"))
                .or_default()
                .push(val_str(&k, "id_keringanan"));
        }

        for row in siswa_rows {
            let sid = val_str(&row, "id_siswa");
            let riwayat_asal = if let Some(rw) = riwayat_map.get(&sid) {
                SnapshotRiwayatAsal {
                    id_riwayat: val_str(rw, "id_riwayat"),
                    exists: true,
                    id_rombel: val_str(rw, "id_rombel"),
                    nama_rombel_snapshot: val_str(rw, "nama_rombel_snapshot"),
                    tingkat: val_i64(rw, "tingkat"),
                    status_akhir: val_str(rw, "status_akhir"),
                    tanggal_mulai: val_opt_str(rw, "tanggal_mulai"),
                    tanggal_selesai: val_opt_str(rw, "tanggal_selesai"),
                    alasan: val_opt_str(rw, "alasan"),
                    id_batch_transisi: val_opt_str(rw, "id_batch_transisi"),
                }
            } else {
                SnapshotRiwayatAsal {
                    id_riwayat: format!("rwy_{}_{}", input.id_tahun_asal, sid),
                    exists: false,
                    id_rombel: val_str(&row, "id_rombel"),
                    nama_rombel_snapshot: val_str(&row, "nama_rombel"),
                    tingkat: val_i64(&row, "tingkat"),
                    status_akhir: val_str(&row, "status"),
                    tanggal_mulai: tanggal_mulai_asal.clone(),
                    tanggal_selesai: None,
                    alasan: None,
                    id_batch_transisi: None,
                }
            };

            snapshots.push(SnapshotSiswaBefore {
                id_siswa: sid.clone(),
                id_rombel: val_str(&row, "id_rombel"),
                status: val_str(&row, "status"),
                master_divisi: val_str(&row, "master_divisi"),
                master_status_aktif: val_str(&row, "master_status_aktif"),
                master_tanggal_selesai_aktif: val_opt_str(&row, "master_tanggal_selesai_aktif"),
                active_keringanan_ids: keringanan_map.remove(&sid).unwrap_or_default(),
                riwayat_asal,
            });
        }
    }

    let snap_map: HashMap<&str, &SnapshotSiswaBefore> = snapshots
        .iter()
        .map(|s| (s.id_siswa.as_str(), s))
        .collect();

    let mut statements = Vec::new();
    for item in &input.items {
        if item.aksi == TransitionStudentAction::LewatiArsip {
            continue;
        }
        let Some(snap) = snap_map.get(item.id_siswa.as_str()) else {
            continue;
        };
        let Some(status_riwayat_asal) = item.aksi.riwayat_status() else {
            continue;
        };
        let alasan_val = if item.aksi == TransitionStudentAction::TetapSemester {
            Some("Lanjut semester".to_owned())
        } else {
            item.alasan
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        };
        let tgl_selesai = item
            .tanggal_efektif
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);

        statements.push(Statement::new(
            r#"INSERT INTO siswa_riwayat_rombel (
                  id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
                  nama_rombel_snapshot, tingkat, status_akhir,
                  tanggal_mulai, tanggal_selesai, alasan, id_batch_transisi,
                  created_at, updated_at
               ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, COALESCE(?9, date('now', '+7 hours')), ?10, ?11, datetime('now'), datetime('now'))
               ON CONFLICT(id_riwayat) DO UPDATE SET
                  status_akhir = excluded.status_akhir,
                  tanggal_selesai = excluded.tanggal_selesai,
                  alasan = excluded.alasan,
                  id_batch_transisi = excluded.id_batch_transisi,
                  updated_at = datetime('now');"#,
            vec![
                json!(snap.riwayat_asal.id_riwayat),
                json!(item.id_siswa),
                json!(input.id_tahun_asal),
                json!(snap.riwayat_asal.id_rombel),
                json!(snap.riwayat_asal.nama_rombel_snapshot),
                json!(snap.riwayat_asal.tingkat),
                json!(status_riwayat_asal),
                json!(snap.riwayat_asal.tanggal_mulai),
                json!(tgl_selesai),
                json!(alasan_val),
                json!(input.id_batch),
            ],
        ));

        if item.aksi.is_active() {
            let target_id = item.id_rombel_tujuan.as_deref().unwrap_or("");
            let Some((target_nama, target_tingkat)) = rombel_tujuan_map.get(target_id) else {
                continue;
            };
            statements.push(Statement::new(
                r#"INSERT INTO siswa_riwayat_rombel (
                      id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
                      nama_rombel_snapshot, tingkat, status_akhir,
                      tanggal_mulai, id_batch_transisi, created_at, updated_at
                   ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'Aktif', COALESCE(NULLIF(?7, ''), date('now', '+7 hours')), ?8, datetime('now'), datetime('now'))
                   ON CONFLICT(id_riwayat) DO UPDATE SET
                      id_rombel = excluded.id_rombel,
                      nama_rombel_snapshot = excluded.nama_rombel_snapshot,
                      tingkat = excluded.tingkat,
                      status_akhir = 'Aktif',
                      tanggal_selesai = NULL,
                      id_batch_transisi = excluded.id_batch_transisi,
                      updated_at = datetime('now');"#,
                vec![
                    json!(format!("rwy_{}_{}", input.id_tahun_tujuan, item.id_siswa)),
                    json!(item.id_siswa),
                    json!(input.id_tahun_tujuan),
                    json!(target_id),
                    json!(target_nama),
                    json!(target_tingkat),
                    json!(tanggal_mulai_tujuan),
                    json!(input.id_batch),
                ],
            ));
            statements.push(Statement::new(
                "UPDATE siswa_data SET id_rombel = ?1, status = 'Aktif', updated_at = datetime('now') WHERE id_siswa = ?2;",
                vec![json!(target_id), json!(item.id_siswa)],
            ));
            statements.push(Statement::new(
                "UPDATE master_data SET divisi = ?1, status_aktif = 'Aktif', tanggal_selesai_aktif = NULL WHERE id_unik = ?2;",
                vec![json!(target_nama), json!(item.id_siswa)],
            ));
        } else if item.aksi.is_inactive() {
            if let Some(status_baru) = item.aksi.student_status() {
                statements.push(Statement::new(
                    "UPDATE siswa_data SET status = ?1, updated_at = datetime('now') WHERE id_siswa = ?2;",
                    vec![json!(status_baru), json!(item.id_siswa)],
                ));
            }
            statements.push(Statement::new(
                "UPDATE master_data SET status_aktif = 'Nonaktif', tanggal_selesai_aktif = COALESCE(?1, date('now', '+7 hours')) WHERE id_unik = ?2;",
                vec![json!(tgl_selesai), json!(item.id_siswa)],
            ));
            statements.push(Statement::new(
                r#"UPDATE keu_keringanan SET is_aktif = 0,
                   periode_selesai = COALESCE(periode_selesai, substr(COALESCE(?1, date('now', '+7 hours')), 1, 7)),
                   updated_at = datetime('now') WHERE id_siswa = ?2 AND is_aktif = 1;"#,
                vec![json!(tgl_selesai), json!(item.id_siswa)],
            ));

            if item.aksi.revokes_portal() {
                statements.push(Statement::new(
                    "UPDATE siswa_portal_session SET revoked_at = datetime('now'), revoked_reason = 'status_nonaktif' WHERE id_siswa = ?1 AND revoked_at IS NULL;",
                    vec![json!(item.id_siswa)],
                ));
                statements.push(Statement::new(
                    "UPDATE wali_session SET revoked_at = datetime('now'), revoked_reason = 'status_nonaktif' WHERE id_siswa = ?1 AND revoked_at IS NULL;",
                    vec![json!(item.id_siswa)],
                ));
                statements.push(Statement::new(
                    "UPDATE wali_otp SET status = 'Dibatalkan' WHERE subjek_id = ?1 AND status = 'Menunggu';",
                    vec![json!(item.id_siswa)],
                ));
            }
        }
    }

    if input.aktifkan_tahun_tujuan {
        statements.push(Statement::new(
            "UPDATE akademik_tahun_ajaran SET is_aktif = 1, updated_at = datetime('now') WHERE id_tahun_ajaran = ?1;",
            vec![json!(input.id_tahun_tujuan)],
        ));
        statements.push(Statement::new(
            "UPDATE akademik_tahun_ajaran SET is_aktif = 0 WHERE id_tahun_ajaran <> ?1 AND is_aktif = 1;",
            vec![json!(input.id_tahun_tujuan)],
        ));
    }

    let ringkasan = hitung_ringkasan_batch(&input.items);
    let ringkasan_json = serde_json::to_string(&ringkasan).unwrap_or_else(|_| "{}".into());
    let snap_json = serde_json::to_string(&snapshots).unwrap_or_else(|_| "[]".into());
    let actor_label = if operator.nama_operator.trim().is_empty() {
        operator.username.as_str()
    } else {
        operator.nama_operator.as_str()
    };

    statements.push(Statement::new(
        r#"INSERT INTO akademik_transisi_batch (
              id_batch, mode, id_tahun_asal, id_tahun_tujuan,
              ringkasan_json, detail_snapshot_json, status,
              dieksekusi_oleh, created_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'Selesai', ?7, datetime('now'));"#,
        vec![
            json!(input.id_batch),
            json!(match input.mode {
                TransitionMode::LanjutSemester => "lanjut_semester",
                TransitionMode::GantiTahun => "ganti_tahun",
            }),
            json!(input.id_tahun_asal),
            json!(input.id_tahun_tujuan),
            json!(ringkasan_json),
            json!(snap_json),
            json!(actor_label),
        ],
    ));
    statements.push(Statement::new(
        r#"INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
           VALUES ('akademik_transisi_batch', ?1, 'UPDATE', ?2, datetime('now'));"#,
        vec![
            json!(input.id_batch),
            json!(serde_json::to_string(&json!({
                "mode": input.mode,
                "id_tahun_asal": input.id_tahun_asal,
                "id_tahun_tujuan": input.id_tahun_tujuan,
                "dieksekusi_oleh": actor_label,
                "ringkasan": ringkasan,
            }))
            .unwrap_or_else(|_| "{}".into())),
        ],
    ));

    turso.execute_atomic(statements).await.map_err(luring)?;

    Ok(json!({
        "sukses": true,
        "idempotent": false,
        "id_batch": input.id_batch,
        "status": "Selesai",
        "ringkasan": ringkasan,
    }))
}

pub async fn rollback_transition(
    turso: &TursoClient,
    operator: &OperatorUser,
    input: &RollbackTransitionInput,
) -> Result<Value, CommandError> {
    let frasa_wajib = bangun_frasa_batal(&input.id_batch);
    if input.konfirmasi_frasa.trim().to_uppercase() != frasa_wajib {
        return Err(CommandError::new(
            "CONFIRMATION_MISMATCH",
            format!("Frasa konfirmasi batal tidak cocok. Ketik persis: {frasa_wajib}"),
        ));
    }

    verify_reauth(
        turso,
        operator,
        &input.reauth_password,
        input.reauth_totp.as_deref(),
    )
    .await?;

    let rows = turso
        .query_one(
            r#"SELECT id_batch, id_tahun_asal, id_tahun_tujuan, status, created_at, detail_snapshot_json
               FROM akademik_transisi_batch WHERE id_batch = ?1 LIMIT 1;"#,
            vec![json!(input.id_batch)],
        )
        .await
        .map_err(luring)?
        .to_objects();
    let Some(batch) = rows.first() else {
        return Err(CommandError::new("NOT_FOUND", "Batch transisi tidak ditemukan."));
    };
    if val_str(batch, "status") != "Selesai" {
        return Err(CommandError::new("CONFLICT", "Batch transisi ini sudah dibatalkan."));
    }

    let id_tahun_asal = val_str(batch, "id_tahun_asal");
    let id_tahun_tujuan = val_str(batch, "id_tahun_tujuan");
    let created_at = val_str(batch, "created_at");
    let snapshots: Vec<SnapshotSiswaBefore> =
        serde_json::from_str(&val_str(batch, "detail_snapshot_json")).unwrap_or_default();

    let count_sql = |sql: &str, args: Vec<Value>| {
        let t = turso;
        let q = sql.to_owned();
        async move {
            let res = t.query_one(&q, args).await.map_err(luring)?;
            Ok::<i64, CommandError>(
                res.to_objects()
                    .first()
                    .map(|r| val_i64(r, "n"))
                    .unwrap_or(0),
            )
        }
    };

    let mut blockers = Vec::new();
    if count_sql(
        "SELECT COUNT(*) AS n FROM presensi_mapel WHERE id_tahun_ajaran = ?1 AND created_at >= ?2;",
        vec![json!(id_tahun_tujuan), json!(created_at)],
    )
    .await?
        > 0
    {
        blockers.push("presensi kelas");
    }
    if count_sql(
        "SELECT COUNT(*) AS n FROM nilai_penilaian WHERE id_tahun_ajaran = ?1 AND created_at >= ?2;",
        vec![json!(id_tahun_tujuan), json!(created_at)],
    )
    .await?
        > 0
    {
        blockers.push("penilaian");
    }
    if count_sql(
        "SELECT COUNT(*) AS n FROM rapor_snapshot WHERE id_tahun_ajaran = ?1;",
        vec![json!(id_tahun_tujuan)],
    )
    .await?
        > 0
    {
        blockers.push("rapor");
    }
    if count_sql(
        "SELECT COUNT(*) AS n FROM leger_kehadiran WHERE id_tahun_ajaran = ?1;",
        vec![json!(id_tahun_tujuan)],
    )
    .await?
        > 0
    {
        blockers.push("leger kehadiran");
    }
    if count_sql(
        "SELECT COUNT(*) AS n FROM keu_tagihan WHERE created_at > ?1;",
        vec![json!(created_at)],
    )
    .await?
        > 0
    {
        blockers.push("tagihan baru");
    }

    if !blockers.is_empty() {
        return Err(CommandError::new(
            "ROLLBACK_BLOCKED",
            format!(
                "Transisi tidak dapat dibatalkan karena sudah ada data baru: {}.",
                blockers.join(", ")
            ),
        ));
    }

    let mut statements = vec![Statement::new(
        "DELETE FROM siswa_riwayat_rombel WHERE id_tahun_ajaran = ?1 AND id_batch_transisi = ?2;",
        vec![json!(id_tahun_tujuan), json!(input.id_batch)],
    )];

    for snap in &snapshots {
        statements.push(Statement::new(
            "UPDATE siswa_data SET id_rombel = ?1, status = ?2, updated_at = datetime('now') WHERE id_siswa = ?3;",
            vec![json!(snap.id_rombel), json!(snap.status), json!(snap.id_siswa)],
        ));
        statements.push(Statement::new(
            "UPDATE master_data SET divisi = ?1, status_aktif = ?2, tanggal_selesai_aktif = ?3 WHERE id_unik = ?4;",
            vec![
                json!(snap.master_divisi),
                json!(snap.master_status_aktif),
                json!(snap.master_tanggal_selesai_aktif),
                json!(snap.id_siswa),
            ],
        ));
        if !snap.active_keringanan_ids.is_empty() {
            let ph = (1..=snap.active_keringanan_ids.len())
                .map(|i| format!("?{i}"))
                .collect::<Vec<_>>()
                .join(", ");
            let args: Vec<Value> = snap
                .active_keringanan_ids
                .iter()
                .map(|id| json!(id))
                .collect();
            statements.push(Statement::new(
                &format!("UPDATE keu_keringanan SET is_aktif = 1, updated_at = datetime('now') WHERE id_keringanan IN ({ph});"),
                args,
            ));
        }
        if snap.riwayat_asal.exists {
            statements.push(Statement::new(
                r#"UPDATE siswa_riwayat_rombel
                   SET id_rombel = ?1, nama_rombel_snapshot = ?2, tingkat = ?3,
                       status_akhir = ?4, tanggal_mulai = ?5, tanggal_selesai = ?6,
                       alasan = ?7, id_batch_transisi = ?8, updated_at = datetime('now')
                   WHERE id_riwayat = ?9;"#,
                vec![
                    json!(snap.riwayat_asal.id_rombel),
                    json!(snap.riwayat_asal.nama_rombel_snapshot),
                    json!(snap.riwayat_asal.tingkat),
                    json!(snap.riwayat_asal.status_akhir),
                    json!(snap.riwayat_asal.tanggal_mulai),
                    json!(snap.riwayat_asal.tanggal_selesai),
                    json!(snap.riwayat_asal.alasan),
                    json!(snap.riwayat_asal.id_batch_transisi),
                    json!(snap.riwayat_asal.id_riwayat),
                ],
            ));
        } else {
            statements.push(Statement::new(
                "DELETE FROM siswa_riwayat_rombel WHERE id_riwayat = ?1 AND id_batch_transisi = ?2;",
                vec![json!(snap.riwayat_asal.id_riwayat), json!(input.id_batch)],
            ));
        }
    }

    let actor_label = if operator.nama_operator.trim().is_empty() {
        operator.username.as_str()
    } else {
        operator.nama_operator.as_str()
    };

    statements.push(Statement::new(
        r#"UPDATE akademik_transisi_batch
           SET status = 'Dibatalkan', dibatalkan_oleh = ?1, dibatalkan_at = datetime('now'), alasan_batal = ?2
           WHERE id_batch = ?3;"#,
        vec![json!(actor_label), json!(input.alasan_batal.trim()), json!(input.id_batch)],
    ));
    statements.push(Statement::new(
        r#"INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
           VALUES ('akademik_transisi_batch', ?1, 'DELETE', ?2, datetime('now'));"#,
        vec![
            json!(input.id_batch),
            json!(serde_json::to_string(&json!({
                "id_tahun_asal": id_tahun_asal,
                "id_tahun_tujuan": id_tahun_tujuan,
                "dibatalkan_oleh": actor_label,
                "alasan_batal": input.alasan_batal.trim(),
            }))
            .unwrap_or_else(|_| "{}".into())),
        ],
    ));

    turso.execute_atomic(statements).await.map_err(luring)?;

    Ok(json!({
        "sukses": true,
        "id_batch": input.id_batch,
        "status": "Dibatalkan",
    }))
}

// ── Pembacaan SQLite Lokal (offline-friendly di Desktop & Mobile) ──

pub fn get_transition_batches_local(conn: &Connection, limit: i64) -> Result<Value, CommandError> {
    let safe_limit = limit.clamp(1, 200);
    let mut stmt = conn
        .prepare(
            r#"SELECT b.id_batch, b.mode, b.id_tahun_asal, b.id_tahun_tujuan,
                      b.ringkasan_json, b.status, b.dieksekusi_oleh, b.created_at,
                      b.dibatalkan_oleh, b.dibatalkan_at, b.alasan_batal,
                      ta.nama_tahun AS nama_tahun_asal, ta.semester AS semester_asal,
                      tt.nama_tahun AS nama_tahun_tujuan, tt.semester AS semester_tujuan
               FROM akademik_transisi_batch b
               LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = b.id_tahun_asal
               LEFT JOIN akademik_tahun_ajaran tt ON tt.id_tahun_ajaran = b.id_tahun_tujuan
               ORDER BY b.created_at DESC, b.id_batch DESC
               LIMIT ?1;"#,
        )
        .map_err(|_| CommandError::internal())?;
    let rows = stmt
        .query_map(params![safe_limit], |row| {
            let ringkasan_str: String = row.get(4)?;
            let ringkasan: Value =
                serde_json::from_str(&ringkasan_str).unwrap_or_else(|_| json!({}));
            Ok(json!({
                "id_batch": row.get::<_, String>(0)?,
                "mode": row.get::<_, String>(1)?,
                "id_tahun_asal": row.get::<_, String>(2)?,
                "id_tahun_tujuan": row.get::<_, String>(3)?,
                "ringkasan_json": ringkasan_str,
                "ringkasan": ringkasan,
                "status": row.get::<_, String>(5)?,
                "dieksekusi_oleh": row.get::<_, String>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "dibatalkan_oleh": row.get::<_, Option<String>>(8)?,
                "dibatalkan_at": row.get::<_, Option<String>>(9)?,
                "alasan_batal": row.get::<_, Option<String>>(10)?,
                "nama_tahun_asal": row.get::<_, Option<String>>(11)?,
                "semester_asal": row.get::<_, Option<String>>(12)?,
                "nama_tahun_tujuan": row.get::<_, Option<String>>(13)?,
                "semester_tujuan": row.get::<_, Option<String>>(14)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();
    Ok(json!(rows))
}

pub fn get_student_class_history_local(
    conn: &Connection,
    id_siswa: &str,
) -> Result<Value, CommandError> {
    let clean = id_siswa.trim();
    if clean.is_empty() {
        return Ok(json!([]));
    }
    let mut stmt = conn
        .prepare(
            r#"SELECT rw.id_riwayat, rw.id_siswa, rw.id_tahun_ajaran, rw.id_rombel,
                      rw.nama_rombel_snapshot, rw.tingkat, rw.status_akhir,
                      rw.tanggal_mulai, rw.tanggal_selesai, rw.alasan,
                      rw.id_batch_transisi, rw.created_at, rw.updated_at,
                      ta.nama_tahun, ta.semester, ta.is_aktif AS tahun_aktif
               FROM siswa_riwayat_rombel rw
               LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = rw.id_tahun_ajaran
               WHERE rw.id_siswa = ?1
               ORDER BY COALESCE(ta.tanggal_mulai, rw.tanggal_mulai, rw.created_at) DESC, rw.id_riwayat DESC
               LIMIT 50;"#,
        )
        .map_err(|_| CommandError::internal())?;
    let rows = stmt
        .query_map(params![clean], |row| {
            Ok(json!({
                "id_riwayat": row.get::<_, String>(0)?,
                "id_siswa": row.get::<_, String>(1)?,
                "id_tahun_ajaran": row.get::<_, String>(2)?,
                "id_rombel": row.get::<_, String>(3)?,
                "nama_rombel_snapshot": row.get::<_, String>(4)?,
                "tingkat": row.get::<_, i64>(5)?,
                "status_akhir": row.get::<_, String>(6)?,
                "tanggal_mulai": row.get::<_, Option<String>>(7)?,
                "tanggal_selesai": row.get::<_, Option<String>>(8)?,
                "alasan": row.get::<_, Option<String>>(9)?,
                "id_batch_transisi": row.get::<_, Option<String>>(10)?,
                "created_at": row.get::<_, String>(11)?,
                "updated_at": row.get::<_, String>(12)?,
                "nama_tahun": row.get::<_, Option<String>>(13)?,
                "semester": row.get::<_, Option<String>>(14)?,
                "tahun_aktif": row.get::<_, Option<i64>>(15)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();
    Ok(json!(rows))
}

#[cfg(test)]
mod tests {
    use super::*;

    const VEKTOR_JSON: &str =
        include_str!("../../../src/lib/validations/academic-transition.vektor.json");

    #[test]
    fn vektor_kembar_deteksi_mode_dan_tingkat() {
        let vektor: Value = serde_json::from_str(VEKTOR_JSON).expect("parse vektor JSON");

        for case in vektor["deteksi_mode"].as_array().expect("deteksi_mode") {
            let mode = deteksi_mode_transisi(
                case["asal"]["nama_tahun"].as_str().unwrap(),
                case["asal"]["semester"].as_str().unwrap(),
                case["tujuan"]["nama_tahun"].as_str().unwrap(),
                case["tujuan"]["semester"].as_str().unwrap(),
            );
            let expected = match case["expected"].as_str().unwrap() {
                "lanjut_semester" => TransitionMode::LanjutSemester,
                _ => TransitionMode::GantiTahun,
            };
            assert_eq!(mode, expected, "case {}", case["nama"]);
        }

        for case in vektor["tingkat_berikutnya"]
            .as_array()
            .expect("tingkat_berikutnya")
        {
            let daftar: Vec<i64> = case["daftar_tingkat"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_i64().unwrap())
                .collect();
            let mode = match case["mode"].as_str().unwrap() {
                "lanjut_semester" => TransitionMode::LanjutSemester,
                _ => TransitionMode::GantiTahun,
            };
            let hasil = tentukan_tingkat_berikutnya(
                case["tingkat"].as_i64().unwrap(),
                &daftar,
                case["jenjang"].as_str(),
                mode,
            );
            assert_eq!(
                hasil.aksi_default.as_str(),
                case["expected_aksi"].as_str().unwrap(),
                "aksi case {}",
                case["nama"]
            );
            assert_eq!(
                hasil.tingkat_tujuan,
                case["expected_tingkat"].as_i64(),
                "tingkat case {}",
                case["nama"]
            );
        }
    }

    #[test]
    fn vektor_kembar_cocokkan_rombel_dan_validasi() {
        let vektor: Value = serde_json::from_str(VEKTOR_JSON).expect("parse vektor JSON");

        for case in vektor["cocokkan_rombel"]
            .as_array()
            .expect("cocokkan_rombel")
        {
            let asal: RombelRingkas = serde_json::from_value(case["asal"].clone()).unwrap();
            let tujuan: Vec<RombelRingkas> =
                serde_json::from_value(case["tujuan"].clone()).unwrap();
            let hasil = cocokkan_rombel_tujuan(&asal, case["tingkat_tujuan"].as_i64(), &tujuan);
            assert_eq!(
                hasil.as_deref(),
                case["expected_id"].as_str(),
                "rombel case {}",
                case["nama"]
            );
        }

        for case in vektor["validasi_batch"].as_array().expect("validasi_batch") {
            let input = &case["input"];
            let mode = match input["mode"].as_str().unwrap() {
                "lanjut_semester" => TransitionMode::LanjutSemester,
                _ => TransitionMode::GantiTahun,
            };
            let items: Vec<TransitionItemInput> =
                serde_json::from_value(input["items"].clone()).unwrap();
            let rombel_ids: HashSet<String> = case["rombel_tujuan_ids"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect();
            let res = validasi_batch_transisi(
                mode,
                input["id_tahun_asal"].as_str().unwrap(),
                input["id_tahun_tujuan"].as_str().unwrap(),
                &items,
                input["konfirmasi_frasa"].as_str().unwrap(),
                input["ack_preflight_warnings"].as_bool().unwrap_or(false),
                case["nama_tahun_tujuan"].as_str().unwrap(),
                &rombel_ids,
                case["preflight_warning_count"].as_u64().unwrap() as usize,
            );
            assert_eq!(res.is_ok(), case["expected_ok"].as_bool().unwrap(), "case {}", case["nama"]);
            if let Err((kode, _)) = res {
                assert_eq!(kode, case["expected_kode"].as_str().unwrap(), "kode case {}", case["nama"]);
            }
        }

        let frasa = &vektor["frasa"];
        assert_eq!(
            bangun_frasa_konfirmasi(TransitionMode::GantiTahun, frasa["nama_tahun"].as_str().unwrap()),
            frasa["expected_konfirmasi"].as_str().unwrap()
        );
        assert_eq!(
            bangun_frasa_batal(frasa["id_batch"].as_str().unwrap()),
            frasa["expected_batal"].as_str().unwrap()
        );
    }
}
