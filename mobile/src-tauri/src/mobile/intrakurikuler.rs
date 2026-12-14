// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/intrakurikuler.rs`.

//! Penilaian intrakurikuler (Fase 1D, FR-12..FR-14):
//! ceklis formatif per TP, workspace nilai akhir + deskripsi capaian
//! otomatis/manual per kelas × mapel × semester.
//!
//! Cerminan aturan murni ada di `src/lib/validations/intrakurikuler.ts`
//! dan layanan Web di `src/lib/services/intrakurikuler.ts`.

use std::collections::{HashMap, HashSet};

use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::class_attendance::PESAN_GURU_BELUM_TERTAUT;
use super::grades::{
    id_guru_cakupan_baca, semua_guru, semester_terkunci,
    KUNCI_NILAI_TERKUNCI, NILAI_CAKUPAN_SQL, PESAN_NILAI_DI_LUAR_TUGAS,
    PESAN_NILAI_TERKUNCI, WALI_KELAS_CAKUPAN_SQL,
};
use super::nilai_akhir::{
    hitung_nilai_akhir, hitung_nilai_akhir_kurikulum_nasional, parse_kktp_intervals,
    predikat_kktp, rata_jenis, KktpInterval, KurikulumBobot, SkorPenilaian, JENIS_EFEKTIF_SQL,
};
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

pub const PERAN_KURIKULUM: [&str; 4] = ["sumatif_lm", "sts", "sas", "lainnya"];
pub const STATUS_FORMATIF: [&str; 2] = ["tercapai", "perlu_bimbingan"];
pub const STATUS_VERIFIKASI_DESKRIPSI: [&str; 2] = ["draft", "siap_verifikasi"];
pub const BATAS_SIMPAN_FORMATIF: usize = 500;
pub const BATAS_SIMPAN_DESKRIPSI: usize = 200;

fn invalid(message: impl Into<String>) -> CommandError {
    CommandError::new("VALIDATION_ERROR", message.into())
}

fn db_error(err: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", err.to_string())
}

pub fn id_tautan_penilaian_tp(id_penilaian: &str, id_tp: &str) -> String {
    format!("ptp-{}__{}", id_penilaian.trim(), id_tp.trim())
}

pub fn id_formatif_tp(
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
    id_tp: &str,
    id_siswa: &str,
) -> String {
    format!(
        "fmt-{}|{}|{}|{}|{}|{}",
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_rombel.trim(),
        id_mapel.trim(),
        id_tp.trim(),
        id_siswa.trim()
    )
}

pub fn id_deskripsi_mapel(
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
    id_siswa: &str,
) -> String {
    format!(
        "dsk-{}|{}|{}|{}|{}",
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_rombel.trim(),
        id_mapel.trim(),
        id_siswa.trim()
    )
}

pub fn turunkan_peran_kurikulum(peran: Option<&str>, id_jenis: Option<&str>) -> &'static str {
    if let Some(p) = peran.map(str::trim) {
        if let Some(found) = PERAN_KURIKULUM.iter().copied().find(|k| *k == p) {
            return found;
        }
    }
    match id_jenis.map(str::trim).unwrap_or("") {
        "jns-uh" => "sumatif_lm",
        "jns-uts" => "sts",
        "jns-uas" => "sas",
        _ => "lainnya",
    }
}

pub fn validate_peran_kurikulum(raw: Option<&str>) -> Result<Option<String>, String> {
    let clean = raw.unwrap_or("").trim();
    if clean.is_empty() {
        return Ok(None);
    }
    if !PERAN_KURIKULUM.contains(&clean) {
        return Err("Peran kurikulum penilaian tidak valid.".to_owned());
    }
    Ok(Some(clean.to_owned()))
}

pub fn validate_status_formatif(raw: Option<&str>) -> Result<Option<String>, String> {
    let clean = raw.unwrap_or("").trim();
    if clean.is_empty() {
        return Ok(None);
    }
    if !STATUS_FORMATIF.contains(&clean) {
        return Err("Status formatif harus tercapai, perlu_bimbingan, atau kosong.".to_owned());
    }
    Ok(Some(clean.to_owned()))
}

pub fn validate_status_verifikasi(raw: Option<&str>) -> Result<String, String> {
    let clean = raw.unwrap_or("").trim();
    if clean.is_empty() {
        return Ok("draft".to_owned());
    }
    if !STATUS_VERIFIKASI_DESKRIPSI.contains(&clean) {
        return Err("Status verifikasi deskripsi tidak valid.".to_owned());
    }
    Ok(clean.to_owned())
}

pub fn potong_unicode(teks: &str, maks: usize) -> String {
    let bersih = teks.trim();
    if maks == 0 {
        return String::new();
    }
    let count = bersih.chars().count();
    if count <= maks {
        return bersih.to_owned();
    }
    if maks == 1 {
        return "…".to_owned();
    }
    let prefix: String = bersih.chars().take(maks - 1).collect();
    format!("{}…", prefix.trim_end())
}

#[derive(Debug, Clone)]
pub struct SkorTpCapaian {
    pub kode_tp: String,
    pub rumusan: String,
    pub urutan: i64,
    pub skor: f64,
}

#[derive(Debug, Clone)]
pub struct FormatifTpCapaian {
    pub kode_tp: String,
    pub rumusan: String,
    pub urutan: i64,
    pub status: String,
}

fn bersih_rumusan(s: &str) -> String {
    s.trim().trim_end_matches('.').trim().to_owned()
}

fn gabung_rumusan(items: &[String]) -> String {
    match items.len() {
        0 => String::new(),
        1 => items[0].clone(),
        _ => format!("{} dan {}", items[0], items[1]),
    }
}

pub fn rakit_deskripsi_capaian(
    tp_scores: &[SkorTpCapaian],
    formatif: &[FormatifTpCapaian],
    kktp_ambang: f64,
    kktp_intervals: &[KktpInterval],
    maks_karakter: usize,
) -> (String, String) {
    let batas_sangat_baik = kktp_intervals.get(3).map(|i| i.min as f64).unwrap_or(89.0);
    let batas_baik = kktp_intervals.get(2).map(|i| i.min as f64).unwrap_or(76.0);
    let batas_cukup = kktp_intervals.get(1).map(|i| i.min as f64).unwrap_or(61.0);

    if !tp_scores.is_empty() {
        let mut desc = tp_scores.to_vec();
        desc.sort_by(|a, b| {
            b.skor
                .partial_cmp(&a.skor)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.urutan.cmp(&b.urutan))
                .then(a.kode_tp.cmp(&b.kode_tp))
        });
        let di_atas: Vec<SkorTpCapaian> = desc
            .iter()
            .filter(|item| item.skor >= kktp_ambang)
            .cloned()
            .collect();
        let kandidat_atas: Vec<SkorTpCapaian> = if di_atas.is_empty() {
            desc.iter().take(1).cloned().collect()
        } else {
            di_atas.into_iter().take(2).collect()
        };
        let top_skor = kandidat_atas.first().map(|x| x.skor).unwrap_or(0.0);
        let awalan = if top_skor >= batas_sangat_baik {
            "Menunjukkan penguasaan sangat baik dalam "
        } else if top_skor >= batas_baik {
            "Menunjukkan penguasaan baik dalam "
        } else if top_skor >= batas_cukup {
            "Menunjukkan penguasaan cukup baik dalam "
        } else {
            "Mulai memahami "
        };
        let rumusan_atas: Vec<String> = kandidat_atas
            .iter()
            .map(|x| bersih_rumusan(&x.rumusan))
            .collect();
        let deskripsi_tertinggi = potong_unicode(
            &format!("{awalan}{}.", gabung_rumusan(&rumusan_atas)),
            maks_karakter,
        );

        let mut asc = tp_scores.to_vec();
        asc.sort_by(|a, b| {
            a.skor
                .partial_cmp(&b.skor)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.urutan.cmp(&b.urutan))
                .then(a.kode_tp.cmp(&b.kode_tp))
        });
        let kode_atas: HashSet<String> =
            kandidat_atas.iter().map(|x| x.kode_tp.clone()).collect();
        let di_bawah: Vec<SkorTpCapaian> = asc
            .iter()
            .filter(|item| {
                item.skor < kktp_ambang
                    && (tp_scores.len() <= 1 || !kode_atas.contains(&item.kode_tp))
            })
            .take(2)
            .cloned()
            .collect();

        let deskripsi_terendah = if !di_bawah.is_empty() {
            let rumusan_bawah: Vec<String> = di_bawah
                .iter()
                .map(|x| bersih_rumusan(&x.rumusan))
                .collect();
            potong_unicode(
                &format!("Perlu bimbingan dalam {}.", gabung_rumusan(&rumusan_bawah)),
                maks_karakter,
            )
        } else if let Some(paling_rendah) = asc.first() {
            if paling_rendah.skor >= batas_sangat_baik {
                potong_unicode(
                    &format!(
                        "Dapat terus mengembangkan dan memperkaya penguasaan dalam {}.",
                        bersih_rumusan(&paling_rendah.rumusan)
                    ),
                    maks_karakter,
                )
            } else {
                potong_unicode(
                    &format!(
                        "Perlu penguatan dalam {}.",
                        bersih_rumusan(&paling_rendah.rumusan)
                    ),
                    maks_karakter,
                )
            }
        } else {
            String::new()
        };

        return (deskripsi_tertinggi, deskripsi_terendah);
    }

    if !formatif.is_empty() {
        let mut urut = formatif.to_vec();
        urut.sort_by(|a, b| a.urutan.cmp(&b.urutan).then(a.kode_tp.cmp(&b.kode_tp)));
        let tercapai: Vec<String> = urut
            .iter()
            .filter(|x| x.status == "tercapai")
            .take(2)
            .map(|x| bersih_rumusan(&x.rumusan))
            .collect();
        let perlu: Vec<String> = urut
            .iter()
            .filter(|x| x.status == "perlu_bimbingan")
            .take(2)
            .map(|x| bersih_rumusan(&x.rumusan))
            .collect();
        let deskripsi_tertinggi = if tercapai.is_empty() {
            String::new()
        } else {
            potong_unicode(
                &format!(
                    "Menunjukkan penguasaan baik dalam {}.",
                    gabung_rumusan(&tercapai)
                ),
                maks_karakter,
            )
        };
        let deskripsi_terendah = if !perlu.is_empty() {
            potong_unicode(
                &format!("Perlu bimbingan dalam {}.", gabung_rumusan(&perlu)),
                maks_karakter,
            )
        } else if let Some(first_tercapai) = tercapai.first() {
            potong_unicode(
                &format!("Dapat terus mengembangkan penguasaan dalam {first_tercapai}."),
                maks_karakter,
            )
        } else {
            String::new()
        };
        return (deskripsi_tertinggi, deskripsi_terendah);
    }

    (String::new(), String::new())
}

fn cakupkan_baca_kelas(
    conn: &rusqlite::Connection,
    operator: &OperatorUser,
    id_rombel: &str,
    id_mapel: &str,
) -> Result<(), CommandError> {
    let Some(id_guru_opt) = id_guru_cakupan_baca(operator) else {
        return Ok(());
    };
    let Some(id_guru) = id_guru_opt else {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            PESAN_GURU_BELUM_TERTAUT,
        ));
    };
    let boleh_mapel: bool = conn
        .query_row(
            NILAI_CAKUPAN_SQL,
            params![id_guru, id_mapel.trim(), id_rombel.trim()],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if boleh_mapel {
        return Ok(());
    }
    let boleh_wali: bool = conn
        .query_row(
            WALI_KELAS_CAKUPAN_SQL,
            params![id_rombel.trim(), id_guru],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if boleh_wali {
        return Ok(());
    }
    Err(CommandError::new(
        "VALIDATION_ERROR",
        PESAN_NILAI_DI_LUAR_TUGAS,
    ))
}

fn cakupkan_tulis_kelas_dan_kunci(
    conn: &rusqlite::Connection,
    operator: &OperatorUser,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
) -> Result<String, CommandError> {
    if !semua_guru(operator) {
        let kunci_raw: Option<String> = conn
            .query_row(
                "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
                params![KUNCI_NILAI_TERKUNCI],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_error)?;
        if semester_terkunci(kunci_raw.as_deref(), id_tahun_ajaran, semester) {
            return Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_TERKUNCI));
        }
        let id_guru = operator.id_karyawan.as_deref().unwrap_or("").trim();
        if id_guru.is_empty() {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                PESAN_GURU_BELUM_TERTAUT,
            ));
        }
        let boleh: bool = conn
            .query_row(
                NILAI_CAKUPAN_SQL,
                params![id_guru, id_mapel.trim(), id_rombel.trim()],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if !boleh {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                PESAN_NILAI_DI_LUAR_TUGAS,
            ));
        }
        return Ok(id_guru.to_owned());
    }
    Ok(operator
        .id_karyawan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&operator.username)
        .to_owned())
}

fn load_rombel_meta(
    conn: &rusqlite::Connection,
    id_rombel: &str,
) -> Result<(Option<String>, String, Option<String>), CommandError> {
    conn.query_row(
        "SELECT id_unit, nama_rombel, fase FROM akademik_rombel WHERE id_rombel = ? LIMIT 1;",
        params![id_rombel.trim()],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )
    .optional()
    .map_err(db_error)?
    .ok_or_else(|| CommandError::new("NOT_FOUND", "Rombel tidak ditemukan."))
}

fn load_tp_kelas(
    conn: &rusqlite::Connection,
    id_tahun_ajaran: &str,
    semester: &str,
    id_unit: Option<&str>,
    fase: Option<&str>,
    id_mapel: &str,
) -> Result<Vec<Value>, CommandError> {
    let mut stmt = conn
        .prepare(
            "SELECT id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                    id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                    created_at, updated_at
             FROM master_tp
             WHERE id_tahun_ajaran = ?1
               AND semester = ?2
               AND id_mapel = ?3
               AND is_aktif = 1
               AND (?4 IS NULL OR id_unit IS NULL OR id_unit = ?4)
               AND (?5 IS NULL OR fase IS NULL OR fase = ?5)
             ORDER BY urutan ASC, kode_tp ASC, id_tp ASC
             LIMIT 300;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(
            params![id_tahun_ajaran, semester, id_mapel, id_unit, fase],
            |row| {
                Ok(json!({
                    "id_tp": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "semester": row.get::<_, String>(2)?,
                    "id_unit": row.get::<_, Option<String>>(3)?,
                    "fase": row.get::<_, Option<String>>(4)?,
                    "tingkat": row.get::<_, Option<i64>>(5)?,
                    "id_mapel": row.get::<_, String>(6)?,
                    "kode_tp": row.get::<_, String>(7)?,
                    "rumusan": row.get::<_, String>(8)?,
                    "urutan": row.get::<_, i64>(9)?,
                    "is_aktif": row.get::<_, i64>(10)?,
                    "created_by": row.get::<_, Option<String>>(11)?,
                    "created_at": row.get::<_, String>(12)?,
                    "updated_at": row.get::<_, String>(13)?,
                }))
            },
        )
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    Ok(rows)
}

pub fn list_formative(
    state: &MobileState,
    operator: &OperatorUser,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
) -> Result<Value, CommandError> {
    if !matches!(semester.trim(), "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    let conn = storage::database(&state.data_dir)?;
    cakupkan_baca_kelas(&conn, operator, id_rombel, id_mapel)?;
    let (id_unit, _, fase) = load_rombel_meta(&conn, id_rombel)?;

    let mut stmt_siswa = conn
        .prepare(
            "SELECT id_siswa, nama_lengkap, COALESCE(nis, '') AS nis
             FROM siswa_data
             WHERE id_rombel = ?1 AND status = 'Aktif'
             ORDER BY nama_lengkap ASC
             LIMIT 200;",
        )
        .map_err(db_error)?;
    let siswa: Vec<Value> = stmt_siswa
        .query_map(params![id_rombel.trim()], |row| {
            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nama_lengkap": row.get::<_, String>(1)?,
                "nis": row.get::<_, String>(2)?,
            }))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    let tp = load_tp_kelas(
        &conn,
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_unit.as_deref(),
        fase.as_deref(),
        id_mapel.trim(),
    )?;

    let mut stmt_fmt = conn
        .prepare(
            "SELECT id_formatif, id_tahun_ajaran, semester, id_rombel, id_mapel,
                    id_tp, id_siswa, id_guru, status, catatan, created_at, updated_at
             FROM nilai_formatif_tp
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
             LIMIT 2000;",
        )
        .map_err(db_error)?;
    let items: Vec<Value> = stmt_fmt
        .query_map(
            params![
                id_tahun_ajaran.trim(),
                semester.trim(),
                id_rombel.trim(),
                id_mapel.trim()
            ],
            |row| {
                Ok(json!({
                    "id_formatif": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "semester": row.get::<_, String>(2)?,
                    "id_rombel": row.get::<_, String>(3)?,
                    "id_mapel": row.get::<_, String>(4)?,
                    "id_tp": row.get::<_, String>(5)?,
                    "id_siswa": row.get::<_, String>(6)?,
                    "id_guru": row.get::<_, String>(7)?,
                    "status": row.get::<_, Option<String>>(8)?,
                    "catatan": row.get::<_, Option<String>>(9)?,
                    "created_at": row.get::<_, String>(10)?,
                    "updated_at": row.get::<_, String>(11)?,
                }))
            },
        )
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    Ok(json!({ "siswa": siswa, "tp": tp, "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct FormatifItemDraft {
    id_tp: String,
    id_siswa: String,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    catatan: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SimpanFormatifBatchDraft {
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
    id_mapel: String,
    items: Vec<FormatifItemDraft>,
}

pub fn save_formative(
    state: &MobileState,
    operator: &OperatorUser,
    draft: Value,
) -> Result<Value, CommandError> {
    let parsed: SimpanFormatifBatchDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data ceklis formatif tidak valid."))?;
    if !matches!(parsed.semester.trim(), "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    if parsed.items.len() > BATAS_SIMPAN_FORMATIF {
        return Err(invalid("Maksimal 500 entri formatif dalam satu simpan."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let id_guru = cakupkan_tulis_kelas_dan_kunci(
        &conn,
        operator,
        parsed.id_tahun_ajaran.trim(),
        parsed.semester.trim(),
        parsed.id_rombel.trim(),
        parsed.id_mapel.trim(),
    )?;

    let tx = conn.transaction().map_err(db_error)?;
    let mut tersimpan = 0i64;
    for item in parsed.items {
        let id_tp = item.id_tp.trim();
        let id_siswa = item.id_siswa.trim();
        if id_tp.is_empty() || id_siswa.is_empty() {
            return Err(invalid("TP dan siswa wajib valid."));
        }
        let status = validate_status_formatif(item.status.as_deref()).map_err(invalid)?;
        let catatan = item
            .catatan
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        if let Some(ref c) = catatan {
            if c.chars().count() > 500 {
                return Err(invalid("Catatan formatif maksimal 500 karakter."));
            }
        }
        let id_formatif = id_formatif_tp(
            &parsed.id_tahun_ajaran,
            &parsed.semester,
            &parsed.id_rombel,
            &parsed.id_mapel,
            id_tp,
            id_siswa,
        );
        if status.is_none() && catatan.is_none() {
            tx.execute(
                "DELETE FROM nilai_formatif_tp WHERE id_formatif = ?1;",
                params![id_formatif],
            )
            .map_err(db_error)?;
            sync::enqueue(
                &tx,
                &client_id,
                "grade-formative",
                "delete",
                &id_formatif,
                &json!({ "id_formatif": id_formatif }),
                None,
            )?;
        } else {
            tx.execute(
                "INSERT INTO nilai_formatif_tp (
                    id_formatif, id_tahun_ajaran, semester, id_rombel, id_mapel,
                    id_tp, id_siswa, id_guru, status, catatan, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                 ON CONFLICT(id_formatif) DO UPDATE SET
                    id_guru = excluded.id_guru,
                    status = excluded.status,
                    catatan = excluded.catatan,
                    updated_at = datetime('now');",
                params![
                    id_formatif,
                    parsed.id_tahun_ajaran.trim(),
                    parsed.semester.trim(),
                    parsed.id_rombel.trim(),
                    parsed.id_mapel.trim(),
                    id_tp,
                    id_siswa,
                    id_guru,
                    status,
                    catatan,
                ],
            )
            .map_err(db_error)?;
            let (created_at, updated_at): (String, String) = tx
                .query_row(
                    "SELECT created_at, updated_at FROM nilai_formatif_tp WHERE id_formatif = ?;",
                    params![id_formatif],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(db_error)?;
            sync::enqueue(
                &tx,
                &client_id,
                "grade-formative",
                "save",
                &id_formatif,
                &json!({
                    "id_formatif": id_formatif,
                    "id_tahun_ajaran": parsed.id_tahun_ajaran.trim(),
                    "semester": parsed.semester.trim(),
                    "id_rombel": parsed.id_rombel.trim(),
                    "id_mapel": parsed.id_mapel.trim(),
                    "id_tp": id_tp,
                    "id_siswa": id_siswa,
                    "id_guru": id_guru,
                    "status": status,
                    "catatan": catatan,
                    "created_at": created_at,
                    "updated_at": updated_at,
                }),
                None,
            )?;
        }
        tersimpan += 1;
    }

    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "tersimpan": tersimpan }))
}

fn load_unit_config_or_default(
    conn: &rusqlite::Connection,
    id_unit: Option<&str>,
) -> Result<Value, CommandError> {
    let unit_str = id_unit.unwrap_or("").trim();
    if !unit_str.is_empty() {
        let row: Option<Value> = conn
            .query_row(
                "SELECT id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
                        bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
                        kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
                        tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
                        tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
                        tampil_qr_verifikasi, created_at, updated_at
                 FROM penilaian_config
                 WHERE id_unit = ?1
                 ORDER BY updated_at DESC, id_config ASC
                 LIMIT 1;",
                params![unit_str],
                |row| {
                    let raw_json: String = row.get(10)?;
                    let intervals = parse_kktp_intervals(Some(&raw_json));
                    Ok(json!({
                        "id_config": row.get::<_, String>(0)?,
                        "id_unit": row.get::<_, String>(1)?,
                        "mode_hitung": row.get::<_, String>(2)?,
                        "kurikulum_mode_agregasi": row.get::<_, String>(3)?,
                        "bobot_lm": row.get::<_, i64>(4)?,
                        "bobot_sts": row.get::<_, i64>(5)?,
                        "bobot_sas": row.get::<_, i64>(6)?,
                        "bobot_kehadiran": row.get::<_, i64>(7)?,
                        "sertakan_sts": row.get::<_, i64>(8)?,
                        "kktp_ambang": row.get::<_, i64>(9)?,
                        "kktp_interval_json": raw_json,
                        "kktp_intervals": intervals,
                        "maks_karakter_deskripsi": row.get::<_, i64>(11)?,
                        "tampil_fisik_sd": row.get::<_, i64>(12)?,
                        "izinkan_siswa_lihat_rapor": row.get::<_, i64>(13)?,
                        "tempat_terbit": row.get::<_, Option<String>>(14)?.unwrap_or_default(),
                        "tanggal_rapor_sts": row.get::<_, Option<String>>(15)?.unwrap_or_default(),
                        "tanggal_rapor_akhir": row.get::<_, Option<String>>(16)?.unwrap_or_default(),
                        "nama_kepsek": row.get::<_, Option<String>>(17)?.unwrap_or_default(),
                        "nip_kepsek": row.get::<_, Option<String>>(18)?.unwrap_or_default(),
                        "tampil_qr_verifikasi": row.get::<_, i64>(19)?,
                        "created_at": row.get::<_, String>(20)?,
                        "updated_at": row.get::<_, String>(21)?,
                    }))
                },
            )
            .optional()
            .map_err(db_error)?;
        if let Some(cfg) = row {
            return Ok(cfg);
        }
    }
    let intervals = super::nilai_akhir::default_kktp_intervals();
    Ok(json!({
        "id_config": super::nilai_akhir::id_config_unit(unit_str),
        "id_unit": unit_str,
        "mode_hitung": "bobot_internal",
        "kurikulum_mode_agregasi": "rata_murni",
        "bobot_lm": 60,
        "bobot_sts": 15,
        "bobot_sas": 25,
        "bobot_kehadiran": 0,
        "sertakan_sts": 1,
        "kktp_ambang": 75,
        "kktp_interval_json": serde_json::to_string(&intervals).unwrap_or_default(),
        "kktp_intervals": intervals,
        "maks_karakter_deskripsi": 300,
        "tampil_fisik_sd": 0,
        "izinkan_siswa_lihat_rapor": 0,
        "tempat_terbit": "",
        "tanggal_rapor_sts": "",
        "tanggal_rapor_akhir": "",
        "nama_kepsek": "",
        "nip_kepsek": "",
        "tampil_qr_verifikasi": 1,
        "created_at": "",
        "updated_at": "",
    }))
}

pub fn class_workspace(
    state: &MobileState,
    operator: &OperatorUser,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
) -> Result<Value, CommandError> {
    if !matches!(semester.trim(), "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    let conn = storage::database(&state.data_dir)?;
    cakupkan_baca_kelas(&conn, operator, id_rombel, id_mapel)?;
    let (id_unit, nama_rombel, fase) = load_rombel_meta(&conn, id_rombel)?;
    let config = load_unit_config_or_default(&conn, id_unit.as_deref())?;
    let intervals = parse_kktp_intervals(config["kktp_interval_json"].as_str());
    let mode_hitung = config["mode_hitung"].as_str().unwrap_or("bobot_internal");
    let mode_agregasi = config["kurikulum_mode_agregasi"]
        .as_str()
        .unwrap_or("rata_murni");
    let sertakan_sts = config["sertakan_sts"].as_i64().unwrap_or(1) == 1;
    let bobot_kurikulum = KurikulumBobot {
        lm: config["bobot_lm"].as_f64().unwrap_or(60.0),
        sts: config["bobot_sts"].as_f64().unwrap_or(15.0),
        sas: config["bobot_sas"].as_f64().unwrap_or(25.0),
        kehadiran: 0.0,
    };
    let kktp_ambang = config["kktp_ambang"].as_f64().unwrap_or(75.0);
    let maks_karakter = config["maks_karakter_deskripsi"].as_i64().unwrap_or(300) as usize;

    let tp = load_tp_kelas(
        &conn,
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_unit.as_deref(),
        fase.as_deref(),
        id_mapel.trim(),
    )?;
    let mut tp_meta: HashMap<String, (String, String, i64)> = HashMap::new();
    for t in &tp {
        if let (Some(id), Some(kode), Some(rum)) = (
            t["id_tp"].as_str(),
            t["kode_tp"].as_str(),
            t["rumusan"].as_str(),
        ) {
            tp_meta.insert(
                id.to_owned(),
                (
                    kode.to_owned(),
                    rum.to_owned(),
                    t["urutan"].as_i64().unwrap_or(0),
                ),
            );
        }
    }

    // Penilaian sumatif kelas × mapel × semester.
    let mut stmt_pnl = conn
        .prepare(&format!(
            "SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
                    p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
                    p.bobot, p.kkm, p.nilai_maks, p.catatan, p.created_at, p.updated_at,
                    COALESCE(m.nama_mapel, '') AS nama_mapel,
                    COALESCE(r.nama_rombel, '') AS nama_rombel,
                    {JENIS_EFEKTIF_SQL} AS id_jenis,
                    COALESCE(j.nama, p.jenis) AS nama_jenis,
                    p.peran_kurikulum
             FROM nilai_penilaian p
             LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
             LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
             LEFT JOIN nilai_jenis j ON j.id_jenis = {JENIS_EFEKTIF_SQL}
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
             ORDER BY p.tanggal ASC, p.created_at ASC
             LIMIT 300;"
        ))
        .map_err(db_error)?;
    let mut penilaian: Vec<Value> = stmt_pnl
        .query_map(
            params![
                id_tahun_ajaran.trim(),
                semester.trim(),
                id_rombel.trim(),
                id_mapel.trim()
            ],
            |row| {
                let id_jenis = row.get::<_, Option<String>>(17)?;
                let peran_raw = row.get::<_, Option<String>>(19)?;
                let peran_efektif =
                    turunkan_peran_kurikulum(peran_raw.as_deref(), id_jenis.as_deref());
                Ok(json!({
                    "id_penilaian": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "semester": row.get::<_, String>(2)?,
                    "id_rombel": row.get::<_, String>(3)?,
                    "id_mapel": row.get::<_, String>(4)?,
                    "id_guru": row.get::<_, String>(5)?,
                    "jenis": row.get::<_, String>(6)?,
                    "nama_penilaian": row.get::<_, String>(7)?,
                    "tanggal": row.get::<_, String>(8)?,
                    "bobot": row.get::<_, i64>(9)?,
                    "kkm": row.get::<_, i64>(10)?,
                    "nilai_maks": row.get::<_, i64>(11)?,
                    "catatan": row.get::<_, Option<String>>(12)?,
                    "created_at": row.get::<_, String>(13)?,
                    "updated_at": row.get::<_, String>(14)?,
                    "nama_mapel": row.get::<_, String>(15)?,
                    "nama_rombel": row.get::<_, String>(16)?,
                    "jumlah_siswa": 0,
                    "jumlah_dinilai": 0,
                    "rata_rata": Value::Null,
                    "id_jenis": id_jenis,
                    "nama_jenis": row.get::<_, String>(18)?,
                    "peran_kurikulum": peran_efektif,
                    "tp_ids": Vec::<String>::new(),
                }))
            },
        )
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    // Tautan TP per penilaian + skor siswa per penilaian.
    let mut tp_links: HashMap<String, Vec<String>> = HashMap::new();
    let mut skor_map: HashMap<(String, String), f64> = HashMap::new();
    if !penilaian.is_empty() {
        let pnl_ids: Vec<String> = penilaian
            .iter()
            .filter_map(|p| p["id_penilaian"].as_str().map(str::to_owned))
            .collect();
        let placeholders = vec!["?"; pnl_ids.len()].join(", ");
        let sql_tp = format!(
            "SELECT id_penilaian, id_tp FROM nilai_penilaian_tp WHERE id_penilaian IN ({placeholders});"
        );
        let mut stmt_tp = conn.prepare(&sql_tp).map_err(db_error)?;
        let rows_tp = stmt_tp
            .query_map(
                rusqlite::params_from_iter(pnl_ids.iter().map(|s| s.as_str())),
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .map_err(db_error)?;
        for item in rows_tp.flatten() {
            tp_links.entry(item.0).or_default().push(item.1);
        }

        let sql_skor = format!(
            "SELECT id_penilaian, id_siswa, skor FROM nilai_siswa WHERE id_penilaian IN ({placeholders}) AND skor IS NOT NULL;"
        );
        let mut stmt_skor = conn.prepare(&sql_skor).map_err(db_error)?;
        let rows_skor = stmt_skor
            .query_map(
                rusqlite::params_from_iter(pnl_ids.iter().map(|s| s.as_str())),
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, f64>(2)?,
                    ))
                },
            )
            .map_err(db_error)?;
        for (id_p, id_s, skor) in rows_skor.flatten() {
            skor_map.insert((id_p, id_s), skor);
        }
    }
    for p in &mut penilaian {
        if let Some(id_p) = p["id_penilaian"].as_str().map(str::to_owned) {
            p["tp_ids"] = json!(tp_links.get(&id_p).cloned().unwrap_or_default());
        }
    }

    // Bobot jenis internal bila mode == bobot_internal.
    let mut stmt_jns = conn
        .prepare("SELECT id_jenis, bobot FROM nilai_jenis WHERE is_aktif = 1;")
        .map_err(db_error)?;
    let jenis_aktif: Vec<(String, f64)> = stmt_jns
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    // Formatif per siswa.
    let mut formatif_per_siswa: HashMap<String, Vec<FormatifTpCapaian>> = HashMap::new();
    let mut stmt_fmt = conn
        .prepare(
            "SELECT id_siswa, id_tp, status FROM nilai_formatif_tp
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
               AND status IS NOT NULL;",
        )
        .map_err(db_error)?;
    let rows_fmt = stmt_fmt
        .query_map(
            params![
                id_tahun_ajaran.trim(),
                semester.trim(),
                id_rombel.trim(),
                id_mapel.trim()
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .map_err(db_error)?;
    for (id_s, id_tp, status) in rows_fmt.flatten() {
        if let Some((kode, rumusan, urutan)) = tp_meta.get(&id_tp) {
            formatif_per_siswa
                .entry(id_s)
                .or_default()
                .push(FormatifTpCapaian {
                    kode_tp: kode.clone(),
                    rumusan: rumusan.clone(),
                    urutan: *urutan,
                    status,
                });
        }
    }

    // Deskripsi tersimpan.
    let mut deskripsi_map: HashMap<String, Value> = HashMap::new();
    let mut stmt_dsk = conn
        .prepare(
            "SELECT id_deskripsi, id_tahun_ajaran, semester, id_rombel, id_mapel, id_siswa,
                    deskripsi_tertinggi, deskripsi_terendah, is_manual_tertinggi,
                    is_manual_terendah, status_verifikasi, updated_by, created_at, updated_at
             FROM nilai_deskripsi_mapel
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4;",
        )
        .map_err(db_error)?;
    let rows_dsk = stmt_dsk
        .query_map(
            params![
                id_tahun_ajaran.trim(),
                semester.trim(),
                id_rombel.trim(),
                id_mapel.trim()
            ],
            |row| {
                let id_siswa = row.get::<_, String>(5)?;
                Ok((
                    id_siswa.clone(),
                    json!({
                        "id_deskripsi": row.get::<_, String>(0)?,
                        "id_tahun_ajaran": row.get::<_, String>(1)?,
                        "semester": row.get::<_, String>(2)?,
                        "id_rombel": row.get::<_, String>(3)?,
                        "id_mapel": row.get::<_, String>(4)?,
                        "id_siswa": id_siswa,
                        "deskripsi_tertinggi": row.get::<_, Option<String>>(6)?,
                        "deskripsi_terendah": row.get::<_, Option<String>>(7)?,
                        "is_manual_tertinggi": row.get::<_, i64>(8)?,
                        "is_manual_terendah": row.get::<_, i64>(9)?,
                        "status_verifikasi": row.get::<_, String>(10)?,
                        "updated_by": row.get::<_, Option<String>>(11)?,
                        "created_at": row.get::<_, String>(12)?,
                        "updated_at": row.get::<_, String>(13)?,
                    }),
                ))
            },
        )
        .map_err(db_error)?;
    for (id_s, val) in rows_dsk.flatten() {
        deskripsi_map.insert(id_s, val);
    }

    // Roster siswa & hitung nilai akhir + deskripsi per siswa.
    let mut stmt_siswa = conn
        .prepare(
            "SELECT id_siswa, nama_lengkap, COALESCE(nis, '') AS nis
             FROM siswa_data
             WHERE id_rombel = ?1 AND status = 'Aktif'
             ORDER BY nama_lengkap ASC
             LIMIT 200;",
        )
        .map_err(db_error)?;
    let siswa_rows: Vec<(String, String, String)> = stmt_siswa
        .query_map(params![id_rombel.trim()], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    let mut siswa_out = Vec::with_capacity(siswa_rows.len());
    for (id_siswa, nama_lengkap, nis) in siswa_rows {
        let mut skor_penilaian = serde_json::Map::new();
        let mut skor_lm: Vec<f64> = Vec::new();
        let mut skor_sts_list: Vec<f64> = Vec::new();
        let mut skor_sas_list: Vec<f64> = Vec::new();
        let mut per_tp: HashMap<String, Vec<f64>> = HashMap::new();

        for p in &penilaian {
            let id_p = p["id_penilaian"].as_str().unwrap_or("");
            let nilai_maks = p["nilai_maks"].as_f64().unwrap_or(100.0).max(1.0);
            let skor = skor_map.get(&(id_p.to_owned(), id_siswa.clone())).copied();
            skor_penilaian.insert(id_p.to_owned(), json!(skor));
            if let Some(s) = skor {
                let skala100 = (s * 100.0) / nilai_maks;
                match p["peran_kurikulum"].as_str().unwrap_or("lainnya") {
                    "sumatif_lm" => skor_lm.push(skala100),
                    "sts" => skor_sts_list.push(skala100),
                    "sas" => skor_sas_list.push(skala100),
                    _ => {}
                }
                if let Some(tids) = p["tp_ids"].as_array() {
                    for tid in tids.iter().filter_map(Value::as_str) {
                        per_tp.entry(tid.to_owned()).or_default().push(skala100);
                    }
                }
            }
        }

        let nilai_akhir = if mode_hitung == "kurikulum_nasional" {
            let sts = if skor_sts_list.is_empty() {
                None
            } else {
                Some(skor_sts_list.iter().sum::<f64>() / (skor_sts_list.len() as f64))
            };
            let sas = if skor_sas_list.is_empty() {
                None
            } else {
                Some(skor_sas_list.iter().sum::<f64>() / (skor_sas_list.len() as f64))
            };
            hitung_nilai_akhir_kurikulum_nasional(
                mode_agregasi,
                sertakan_sts,
                bobot_kurikulum,
                &skor_lm,
                sts,
                sas,
                None,
            )
        } else {
            let komponen: Vec<(f64, Option<f64>)> = jenis_aktif
                .iter()
                .map(|(id_j, bobot)| {
                    let items: Vec<SkorPenilaian> = penilaian
                        .iter()
                        .filter(|p| p["id_jenis"].as_str() == Some(id_j.as_str()))
                        .map(|p| {
                            let id_p = p["id_penilaian"].as_str().unwrap_or("");
                            let skor = skor_map.get(&(id_p.to_owned(), id_siswa.clone())).copied();
                            SkorPenilaian {
                                skor,
                                bobot: p["bobot"].as_f64().unwrap_or(1.0),
                                nilai_maks: p["nilai_maks"].as_f64().unwrap_or(100.0),
                            }
                        })
                        .collect();
                    (*bobot, rata_jenis(&items))
                })
                .collect();
            hitung_nilai_akhir(&komponen).0
        };

        let predikat = nilai_akhir
            .map(|n| predikat_kktp(n, &intervals))
            .unwrap_or_default();

        let tp_scores: Vec<SkorTpCapaian> = per_tp
            .into_iter()
            .filter_map(|(id_tp, arr)| {
                let (kode, rumusan, urutan) = tp_meta.get(&id_tp)?;
                let rata = arr.iter().sum::<f64>() / (arr.len() as f64);
                Some(SkorTpCapaian {
                    kode_tp: kode.clone(),
                    rumusan: rumusan.clone(),
                    urutan: *urutan,
                    skor: rata,
                })
            })
            .collect();
        let fmt_siswa = formatif_per_siswa
            .get(&id_siswa)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let (auto_tertinggi, auto_terendah) = rakit_deskripsi_capaian(
            &tp_scores,
            fmt_siswa,
            kktp_ambang,
            &intervals,
            maks_karakter,
        );

        siswa_out.push(json!({
            "id_siswa": id_siswa,
            "nama_lengkap": nama_lengkap,
            "nis": nis,
            "nilai_akhir": nilai_akhir,
            "predikat": predikat,
            "skor_penilaian": Value::Object(skor_penilaian),
            "auto_tertinggi": auto_tertinggi,
            "auto_terendah": auto_terendah,
            "deskripsi": deskripsi_map.get(&id_siswa).cloned().unwrap_or(Value::Null),
        }));
    }

    Ok(json!({
        "id_unit": id_unit,
        "nama_rombel": nama_rombel,
        "fase": fase,
        "config": config,
        "penilaian": penilaian,
        "tp": tp,
        "siswa": siswa_out,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DeskripsiItemDraft {
    id_siswa: String,
    #[serde(default)]
    deskripsi_tertinggi: Option<String>,
    #[serde(default)]
    deskripsi_terendah: Option<String>,
    #[serde(default)]
    is_manual_tertinggi: Option<Value>,
    #[serde(default)]
    is_manual_terendah: Option<Value>,
    #[serde(default)]
    status_verifikasi: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SimpanDeskripsiBatchDraft {
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
    id_mapel: String,
    items: Vec<DeskripsiItemDraft>,
}

fn flag_bool_or_int(val: Option<&Value>) -> i64 {
    match val {
        Some(Value::Bool(true)) => 1,
        Some(v) if v.as_i64() == Some(1) => 1,
        _ => 0,
    }
}

pub fn save_description(
    state: &MobileState,
    operator: &OperatorUser,
    draft: Value,
) -> Result<Value, CommandError> {
    let parsed: SimpanDeskripsiBatchDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data deskripsi capaian tidak valid."))?;
    if !matches!(parsed.semester.trim(), "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    if parsed.items.len() > BATAS_SIMPAN_DESKRIPSI {
        return Err(invalid("Maksimal 200 entri deskripsi dalam satu simpan."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    cakupkan_tulis_kelas_dan_kunci(
        &conn,
        operator,
        parsed.id_tahun_ajaran.trim(),
        parsed.semester.trim(),
        parsed.id_rombel.trim(),
        parsed.id_mapel.trim(),
    )?;
    let (id_unit, _, _) = load_rombel_meta(&conn, &parsed.id_rombel)?;
    let cfg = load_unit_config_or_default(&conn, id_unit.as_deref())?;
    let maks_karakter = cfg["maks_karakter_deskripsi"].as_i64().unwrap_or(300) as usize;

    let tx = conn.transaction().map_err(db_error)?;
    let mut tersimpan = 0i64;
    for item in parsed.items {
        let id_siswa = item.id_siswa.trim();
        if id_siswa.is_empty() {
            return Err(invalid("ID siswa wajib diisi."));
        }
        let d_tinggi = item
            .deskripsi_tertinggi
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let d_rendah = item
            .deskripsi_terendah
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        if let Some(ref d) = d_tinggi {
            if d.chars().count() > maks_karakter {
                return Err(invalid(format!(
                    "Deskripsi capaian melebihi batas unit ({maks_karakter} karakter)."
                )));
            }
        }
        if let Some(ref d) = d_rendah {
            if d.chars().count() > maks_karakter {
                return Err(invalid(format!(
                    "Deskripsi capaian melebihi batas unit ({maks_karakter} karakter)."
                )));
            }
        }
        let status_verifikasi =
            validate_status_verifikasi(item.status_verifikasi.as_deref()).map_err(invalid)?;
        let is_manual_tinggi = flag_bool_or_int(item.is_manual_tertinggi.as_ref());
        let is_manual_rendah = flag_bool_or_int(item.is_manual_terendah.as_ref());
        let id_deskripsi = id_deskripsi_mapel(
            &parsed.id_tahun_ajaran,
            &parsed.semester,
            &parsed.id_rombel,
            &parsed.id_mapel,
            id_siswa,
        );
        tx.execute(
            "INSERT INTO nilai_deskripsi_mapel (
                id_deskripsi, id_tahun_ajaran, semester, id_rombel, id_mapel, id_siswa,
                deskripsi_tertinggi, deskripsi_terendah, is_manual_tertinggi,
                is_manual_terendah, status_verifikasi, updated_by, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
             ON CONFLICT(id_deskripsi) DO UPDATE SET
                deskripsi_tertinggi = excluded.deskripsi_tertinggi,
                deskripsi_terendah = excluded.deskripsi_terendah,
                is_manual_tertinggi = excluded.is_manual_tertinggi,
                is_manual_terendah = excluded.is_manual_terendah,
                status_verifikasi = excluded.status_verifikasi,
                updated_by = excluded.updated_by,
                updated_at = datetime('now');",
            params![
                id_deskripsi,
                parsed.id_tahun_ajaran.trim(),
                parsed.semester.trim(),
                parsed.id_rombel.trim(),
                parsed.id_mapel.trim(),
                id_siswa,
                d_tinggi,
                d_rendah,
                is_manual_tinggi,
                is_manual_rendah,
                status_verifikasi,
                operator.username,
            ],
        )
        .map_err(db_error)?;
        let (created_at, updated_at): (String, String) = tx
            .query_row(
                "SELECT created_at, updated_at FROM nilai_deskripsi_mapel WHERE id_deskripsi = ?;",
                params![id_deskripsi],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "grade-description",
            "save",
            &id_deskripsi,
            &json!({
                "id_deskripsi": id_deskripsi,
                "id_tahun_ajaran": parsed.id_tahun_ajaran.trim(),
                "semester": parsed.semester.trim(),
                "id_rombel": parsed.id_rombel.trim(),
                "id_mapel": parsed.id_mapel.trim(),
                "id_siswa": id_siswa,
                "deskripsi_tertinggi": d_tinggi,
                "deskripsi_terendah": d_rendah,
                "is_manual_tertinggi": is_manual_tinggi,
                "is_manual_terendah": is_manual_rendah,
                "status_verifikasi": status_verifikasi,
                "updated_by": operator.username,
                "created_at": created_at,
                "updated_at": updated_at,
            }),
            None,
        )?;
        tersimpan += 1;
    }

    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "tersimpan": tersimpan }))
}

// ── Penerapan event di cloud ─────────────────────────────────────────────────

fn payload_text(row: &Value, key: &str) -> Option<String> {
    row.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

pub const CLOUD_UPSERT_TP_LINK_SQL: &str = "INSERT INTO nilai_penilaian_tp (
        id_tautan, id_penilaian, id_tp, created_at
    ) VALUES (?, ?, ?, COALESCE(?, datetime('now')))
    ON CONFLICT(id_tautan) DO UPDATE SET
        id_penilaian = excluded.id_penilaian,
        id_tp = excluded.id_tp;";

pub fn cloud_tp_link_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id_tautan = payload_text(row, "id_tautan").unwrap_or_else(|| entity_key.trim().to_owned());
    let id_penilaian = payload_text(row, "id_penilaian")?;
    let id_tp = payload_text(row, "id_tp")?;
    if id_tautan.is_empty() {
        return None;
    }
    Some(vec![
        json!(id_tautan),
        json!(id_penilaian),
        json!(id_tp),
        json!(payload_text(row, "created_at")),
    ])
}

pub const CLOUD_UPSERT_FORMATIVE_SQL: &str = "INSERT INTO nilai_formatif_tp (
        id_formatif, id_tahun_ajaran, semester, id_rombel, id_mapel,
        id_tp, id_siswa, id_guru, status, catatan, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
    ON CONFLICT(id_formatif) DO UPDATE SET
        id_guru = excluded.id_guru,
        status = excluded.status,
        catatan = excluded.catatan,
        updated_at = excluded.updated_at;";

pub fn cloud_formative_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id_formatif =
        payload_text(row, "id_formatif").unwrap_or_else(|| entity_key.trim().to_owned());
    let id_tahun_ajaran = payload_text(row, "id_tahun_ajaran")?;
    let semester = payload_text(row, "semester")?;
    if id_formatif.is_empty() || (semester != "Ganjil" && semester != "Genap") {
        return None;
    }
    let id_rombel = payload_text(row, "id_rombel")?;
    let id_mapel = payload_text(row, "id_mapel")?;
    let id_tp = payload_text(row, "id_tp")?;
    let id_siswa = payload_text(row, "id_siswa")?;
    let id_guru = payload_text(row, "id_guru")?;
    let status = payload_text(row, "status");
    if let Some(ref s) = status {
        if !STATUS_FORMATIF.contains(&s.as_str()) {
            return None;
        }
    }
    Some(vec![
        json!(id_formatif),
        json!(id_tahun_ajaran),
        json!(semester),
        json!(id_rombel),
        json!(id_mapel),
        json!(id_tp),
        json!(id_siswa),
        json!(id_guru),
        json!(status),
        json!(payload_text(row, "catatan")),
        json!(payload_text(row, "created_at")),
        json!(payload_text(row, "updated_at")),
    ])
}

pub const CLOUD_UPSERT_DESCRIPTION_SQL: &str = "INSERT INTO nilai_deskripsi_mapel (
        id_deskripsi, id_tahun_ajaran, semester, id_rombel, id_mapel, id_siswa,
        deskripsi_tertinggi, deskripsi_terendah, is_manual_tertinggi,
        is_manual_terendah, status_verifikasi, updated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
    ON CONFLICT(id_deskripsi) DO UPDATE SET
        deskripsi_tertinggi = excluded.deskripsi_tertinggi,
        deskripsi_terendah = excluded.deskripsi_terendah,
        is_manual_tertinggi = excluded.is_manual_tertinggi,
        is_manual_terendah = excluded.is_manual_terendah,
        status_verifikasi = excluded.status_verifikasi,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;";

pub fn cloud_description_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id_deskripsi =
        payload_text(row, "id_deskripsi").unwrap_or_else(|| entity_key.trim().to_owned());
    let id_tahun_ajaran = payload_text(row, "id_tahun_ajaran")?;
    let semester = payload_text(row, "semester")?;
    if id_deskripsi.is_empty() || (semester != "Ganjil" && semester != "Genap") {
        return None;
    }
    let id_rombel = payload_text(row, "id_rombel")?;
    let id_mapel = payload_text(row, "id_mapel")?;
    let id_siswa = payload_text(row, "id_siswa")?;
    let status_verifikasi = payload_text(row, "status_verifikasi").unwrap_or_else(|| "draft".to_owned());
    if !STATUS_VERIFIKASI_DESKRIPSI.contains(&status_verifikasi.as_str()) {
        return None;
    }
    Some(vec![
        json!(id_deskripsi),
        json!(id_tahun_ajaran),
        json!(semester),
        json!(id_rombel),
        json!(id_mapel),
        json!(id_siswa),
        json!(payload_text(row, "deskripsi_tertinggi")),
        json!(payload_text(row, "deskripsi_terendah")),
        json!(if row.get("is_manual_tertinggi").and_then(Value::as_i64) == Some(1) {
            1
        } else {
            0
        }),
        json!(if row.get("is_manual_terendah").and_then(Value::as_i64) == Some(1) {
            1
        } else {
            0
        }),
        json!(status_verifikasi),
        json!(payload_text(row, "updated_by")),
        json!(payload_text(row, "created_at")),
        json!(payload_text(row, "updated_at")),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mobile::nilai_akhir::default_kktp_intervals;

    fn state_uji() -> (tempfile::TempDir, MobileState) {
        let dir = tempfile::tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("skema lokal");
        let state = MobileState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        (dir, state)
    }

    fn operator_guru(id_guru: &str) -> OperatorUser {
        OperatorUser {
            id: 2,
            kode_operator: "GRU1".to_owned(),
            nama_operator: "Guru Satu".to_owned(),
            username: "guru1".to_owned(),
            role: "GURU".to_owned(),
            role_id: 2,
            role_key: "GURU".to_owned(),
            is_superadmin: false,
            permissions: vec!["grades.view".to_owned(), "grades.manage".to_owned()],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: Some(id_guru.to_owned()),
            login_at: None,
        }
    }

    // Vektor kembar `src/lib/validations/intrakurikuler.test.ts`.
    #[test]
    fn engine_deskripsi_dan_peran_kurikulum_kembar() {
        assert_eq!(id_tautan_penilaian_tp(" p1 ", " tp1 "), "ptp-p1__tp1");
        assert_eq!(
            id_formatif_tp("ta1", "Ganjil", "r1", "mtk", "tp1", "s1"),
            "fmt-ta1|Ganjil|r1|mtk|tp1|s1"
        );
        assert_eq!(
            id_deskripsi_mapel("ta1", "Ganjil", "r1", "mtk", "s1"),
            "dsk-ta1|Ganjil|r1|mtk|s1"
        );
        assert_eq!(turunkan_peran_kurikulum(None, Some("jns-uh")), "sumatif_lm");
        assert_eq!(turunkan_peran_kurikulum(None, Some("jns-uts")), "sts");
        assert_eq!(turunkan_peran_kurikulum(None, Some("jns-uas")), "sas");
        assert_eq!(turunkan_peran_kurikulum(None, Some("jns-tugas")), "lainnya");
        assert_eq!(turunkan_peran_kurikulum(Some("sts"), Some("jns-uh")), "sts");

        assert_eq!(
            validate_peran_kurikulum(Some("asal")).unwrap_err(),
            "Peran kurikulum penilaian tidak valid."
        );
        assert_eq!(
            validate_status_formatif(Some("lulus")).unwrap_err(),
            "Status formatif harus tercapai, perlu_bimbingan, atau kosong."
        );
        assert_eq!(validate_status_verifikasi(Some("")).unwrap(), "draft");
        assert_eq!(
            validate_status_verifikasi(Some("beku")).unwrap_err(),
            "Status verifikasi deskripsi tidak valid."
        );

        assert_eq!(potong_unicode("Halo dunia", 10), "Halo dunia");
        assert_eq!(potong_unicode("Halo dunia", 5), "Halo…");
        assert_eq!(potong_unicode("😀😁😂😃", 3), "😀😁…");

        let def = default_kktp_intervals();
        let campuran = rakit_deskripsi_capaian(
            &[
                SkorTpCapaian {
                    kode_tp: "TP-01".to_owned(),
                    rumusan: "menyelesaikan persamaan linear.".to_owned(),
                    urutan: 1,
                    skor: 92.0,
                },
                SkorTpCapaian {
                    kode_tp: "TP-02".to_owned(),
                    rumusan: "menggambar grafik fungsi".to_owned(),
                    urutan: 2,
                    skor: 65.0,
                },
            ],
            &[],
            75.0,
            &def,
            300,
        );
        assert_eq!(
            campuran,
            (
                "Menunjukkan penguasaan sangat baik dalam menyelesaikan persamaan linear.".to_owned(),
                "Perlu bimbingan dalam menggambar grafik fungsi.".to_owned()
            )
        );

        let semua_baik = rakit_deskripsi_capaian(
            &[
                SkorTpCapaian {
                    kode_tp: "TP-01".to_owned(),
                    rumusan: "aljabar dasar".to_owned(),
                    urutan: 1,
                    skor: 95.0,
                },
                SkorTpCapaian {
                    kode_tp: "TP-02".to_owned(),
                    rumusan: "geometri ruang".to_owned(),
                    urutan: 2,
                    skor: 90.0,
                },
            ],
            &[],
            75.0,
            &def,
            300,
        );
        assert_eq!(
            semua_baik,
            (
                "Menunjukkan penguasaan sangat baik dalam aljabar dasar dan geometri ruang.".to_owned(),
                "Dapat terus mengembangkan dan memperkaya penguasaan dalam geometri ruang.".to_owned()
            )
        );

        let fallback_fmt = rakit_deskripsi_capaian(
            &[],
            &[
                FormatifTpCapaian {
                    kode_tp: "TP-01".to_owned(),
                    rumusan: "membaca grafik".to_owned(),
                    urutan: 1,
                    status: "tercapai".to_owned(),
                },
                FormatifTpCapaian {
                    kode_tp: "TP-02".to_owned(),
                    rumusan: "menyusun tabel".to_owned(),
                    urutan: 2,
                    status: "perlu_bimbingan".to_owned(),
                },
            ],
            75.0,
            &def,
            300,
        );
        assert_eq!(
            fallback_fmt,
            (
                "Menunjukkan penguasaan baik dalam membaca grafik.".to_owned(),
                "Perlu bimbingan dalam menyusun tabel.".to_owned()
            )
        );
    }

    #[test]
    fn formatif_sumatif_workspace_dan_deskripsi_outbox() {
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            "INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
               VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-13', '2026-12-20', 1, 'x', 'x');
             INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, created_at, updated_at) VALUES ('u1', 'SMP', 'SMP', 'x', 'x');
             INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, id_unit, tingkat, fase, nama_rombel) VALUES ('r7', 'ta1', 'u1', 7, 'D', 'VII A');
             INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika');
             INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
               VALUES ('g1', 'G1', 'Guru Satu', 'Guru', 1, 'GURU', 'Aktif'),
                      ('s1', 'S1', 'Ani', 'Siswa', 1, 'Siswa', 'Aktif');
             INSERT INTO siswa_data (id_siswa, nama_lengkap, nis, id_rombel, angkatan, status, created_at, updated_at)
               VALUES ('s1', 'Ani', '1001', 'r7', 2026, 'Aktif', 'x', 'x');
             INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
               VALUES ('pgm1', 'ta1', 'r7', 'mtk', 'g1');
             INSERT INTO penilaian_config (
               id_config, id_unit, mode_hitung, kurikulum_mode_agregasi, bobot_lm, bobot_sts,
               bobot_sas, bobot_kehadiran, sertakan_sts, kktp_ambang, kktp_interval_json,
               maks_karakter_deskripsi, created_at, updated_at
             ) VALUES (
               'cfg-u1', 'u1', 'kurikulum_nasional', 'bobot_rasio', 60, 15, 25, 0, 1, 75,
               '[{\"min\":0,\"max\":60,\"label\":\"Perlu Bimbingan\"},{\"min\":61,\"max\":75,\"label\":\"Cukup\"},{\"min\":76,\"max\":88,\"label\":\"Baik\"},{\"min\":89,\"max\":100,\"label\":\"Sangat Baik\"}]',
               200, 'x', 'x'
             );
             INSERT INTO master_tp (id_tp, id_tahun_ajaran, semester, id_unit, fase, id_mapel, kode_tp, rumusan, urutan, is_aktif, created_at, updated_at) VALUES
               ('tp1', 'ta1', 'Ganjil', 'u1', 'D', 'mtk', 'TP-01', 'menyelesaikan persamaan linear', 1, 1, 'x', 'x'),
               ('tp2', 'ta1', 'Ganjil', 'u1', 'D', 'mtk', 'TP-02', 'menggambar grafik fungsi', 2, 1, 'x', 'x');",
        )
        .expect("seed");
        drop(conn);

        let guru = operator_guru("g1");

        let p1 = super::super::grades::save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7",
                "id_mapel": "mtk",
                "id_guru": "g1",
                "id_jenis": "jns-uh",
                "peran_kurikulum": "sumatif_lm",
                "tp_ids": ["tp1"],
                "nama_penilaian": "LM 1",
                "tanggal": "2026-08-01",
                "bobot": 50,
                "nilai_maks": 100
            }),
        )
        .expect("save p1");
        let id_p1 = p1["id_penilaian"].as_str().expect("id_p1").to_owned();

        let p2 = super::super::grades::save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7",
                "id_mapel": "mtk",
                "id_guru": "g1",
                "id_jenis": "jns-uas",
                "peran_kurikulum": "sas",
                "tp_ids": ["tp2"],
                "nama_penilaian": "SAS",
                "tanggal": "2026-12-01",
                "bobot": 100,
                "nilai_maks": 100
            }),
        )
        .expect("save p2");
        let id_p2 = p2["id_penilaian"].as_str().expect("id_p2").to_owned();

        super::super::grades::save_scores(
            &state,
            &json!({ "id_penilaian": id_p1, "items": [{ "id_siswa": "s1", "skor": 90 }] }),
        )
        .expect("skor p1");
        super::super::grades::save_scores(
            &state,
            &json!({ "id_penilaian": id_p2, "items": [{ "id_siswa": "s1", "skor": 65 }] }),
        )
        .expect("skor p2");

        save_formative(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7",
                "id_mapel": "mtk",
                "items": [{ "id_tp": "tp1", "id_siswa": "s1", "status": "tercapai", "catatan": "Mandiri" }]
            }),
        )
        .expect("save formative");

        let ws = class_workspace(&state, &guru, "ta1", "Ganjil", "r7", "mtk").expect("workspace");
        let ani = &ws["siswa"][0];
        // Kurikulum Nasional bobot_rasio tanpa STS: (90*60 + 65*25) / 85 = 82.64 -> 83
        assert_eq!(ani["nilai_akhir"], json!(83));
        assert_eq!(ani["predikat"], json!("Baik"));
        assert_eq!(
            ani["auto_tertinggi"],
            json!("Menunjukkan penguasaan sangat baik dalam menyelesaikan persamaan linear.")
        );
        assert_eq!(
            ani["auto_terendah"],
            json!("Perlu bimbingan dalam menggambar grafik fungsi.")
        );

        let gagal_panjang = save_description(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7",
                "id_mapel": "mtk",
                "items": [{
                    "id_siswa": "s1",
                    "deskripsi_tertinggi": "a".repeat(201),
                    "is_manual_tertinggi": true,
                    "status_verifikasi": "draft"
                }]
            }),
        )
        .expect_err("melebihi maks karakter unit");
        assert_eq!(
            gagal_panjang.message,
            "Deskripsi capaian melebihi batas unit (200 karakter)."
        );

        save_description(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7",
                "id_mapel": "mtk",
                "items": [{
                    "id_siswa": "s1",
                    "deskripsi_tertinggi": "Sangat menguasai aljabar.",
                    "deskripsi_terendah": "Perlu latihan grafik.",
                    "is_manual_tertinggi": true,
                    "is_manual_terendah": false,
                    "status_verifikasi": "siap_verifikasi"
                }]
            }),
        )
        .expect("simpan deskripsi");

        let conn = storage::database(&state.data_dir).expect("db");
        let outbox_fmt: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'grade-formative' AND operation = 'save';",
                [],
                |r| r.get(0),
            )
            .expect("fmt");
        let outbox_link: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'grade-tp-link' AND operation = 'save';",
                [],
                |r| r.get(0),
            )
            .expect("link");
        let outbox_dsk: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'grade-description' AND operation = 'save';",
                [],
                |r| r.get(0),
            )
            .expect("dsk");
        assert_eq!((outbox_fmt, outbox_link, outbox_dsk), (1, 2, 1));
    }
}
