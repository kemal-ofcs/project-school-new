// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/nilai_akhir.rs`.

//! Nilai akhir (Fase N2a): jenis penilaian dinamis berbobot, bobot
//! kehadiran, Hari Sekolah per unit, rekap nilai akhir, dan kehadiran siswa
//! yang dipakai bersama oleh rekap dan leger kehadiran.
//!
//! `nilai_jenis` tersinkron (rute `grade-type/save|delete`). Bobot kehadiran
//! dan Hari Sekolah adalah setting tersinkron `setting_gex_system`. Aturan
//! murni dicerminkan `src/lib/validations/nilai-akhir.ts` dan diuji dengan
//! vektor yang sama; pesan galatnya pun wajib identik. Urutan operasi pecahan
//! dijaga sama dengan TS supaya hasil `f64` identik bit per bit.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{config::MobileState, models::CommandError, storage, sync};

pub const KUNCI_BOBOT_KEHADIRAN: &str = "nilai_bobot_kehadiran";
pub const KUNCI_HARI_SEKOLAH: &str = "hari_sekolah";
pub const JENIS_WARISAN_BUATAN: &str = "Tugas";
pub const MAKS_NAMA_JENIS: usize = 40;

/// Ekspresi id jenis efektif penilaian `p`: kolom `id_jenis`, atau turunan
/// dari nama jenis lama. Cermin `JENIS_EFEKTIF_SQL` di `services/nilai-akhir.ts`.
pub const JENIS_EFEKTIF_SQL: &str = "COALESCE(NULLIF(TRIM(p.id_jenis), ''), CASE p.jenis
    WHEN 'Tugas' THEN 'jns-tugas'
    WHEN 'Ulangan Harian' THEN 'jns-uh'
    WHEN 'Praktik' THEN 'jns-praktik'
    WHEN 'UTS' THEN 'jns-uts'
    WHEN 'UAS' THEN 'jns-uas' END)";

#[derive(Debug, Clone, Deserialize)]
pub struct JenisBawaan {
    pub id_jenis: String,
    pub nama: String,
    pub urutan: i64,
}

/// Lima jenis lama berid tetap, dari berkas JSON yang SAMA dengan TS.
pub fn jenis_bawaan() -> &'static [JenisBawaan] {
    static JENIS: OnceLock<Vec<JenisBawaan>> = OnceLock::new();
    JENIS.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../src/lib/validations/jenis-nilai-bawaan.json"
        ))
        .expect("jenis-nilai-bawaan.json tidak valid")
    })
}

pub const SEED_JENIS_SQL: &str = "INSERT OR IGNORE INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif, created_at, updated_at) VALUES (?, ?, 0, ?, 1, datetime('now'), datetime('now'));";

/// Menanam jenis bawaan ke SQLite lokal. Tidak masuk outbox: cloud menanam
/// seed yang sama, dan `INSERT OR IGNORE` tidak menimpa bobot yang sudah diatur.
/// Sekali per perangkat: lupakan kursor tarikan `nilai_jenis`.
///
/// Sampai perbaikan ini, sumber snapshot `nilai_jenis` memakai kunci payload
/// milik `nilai_penilaian`, sehingga jenis penilaian buatan sekolah tidak
/// pernah sampai ke perangkat lain, padahal penghitung perubahannya sudah
/// terbaca dan tabelnya dianggap mutakhir. Menghapus kursornya membuat tarikan
/// berikutnya mengambil seluruh tabel. Penandanya baris `pulih:nilai_jenis`
/// di `desktop_sync_cursor`, jadi tidak berulang di setiap pembukaan aplikasi.
pub fn pulihkan_tarikan_jenis(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "DELETE FROM desktop_sync_table_cursor
           WHERE table_name = 'nilai_jenis'
             AND NOT EXISTS (SELECT 1 FROM desktop_sync_cursor WHERE domain = 'pulih:nilai_jenis');
         INSERT OR IGNORE INTO desktop_sync_cursor (domain, last_revision, updated_at)
           VALUES ('pulih:nilai_jenis', 1, unixepoch());",
    )
}

pub fn seed_jenis_bawaan(connection: &Connection) -> rusqlite::Result<()> {
    let mut statement = connection.prepare(SEED_JENIS_SQL)?;
    for jenis in jenis_bawaan() {
        statement.execute(params![jenis.id_jenis, jenis.nama, jenis.urutan])?;
    }
    Ok(())
}

// Aturan murni

fn panjang(value: &str) -> usize {
    value.chars().count()
}

pub fn is_jenis_bawaan(id_jenis: &str) -> bool {
    jenis_bawaan().iter().any(|item| item.id_jenis == id_jenis)
}

/// Cermin `idJenisEfektif`.
pub fn id_jenis_efektif(id_jenis: Option<&str>, jenis: &str) -> Option<String> {
    if let Some(id) = id_jenis.map(str::trim).filter(|id| !id.is_empty()) {
        return Some(id.to_owned());
    }
    jenis_bawaan()
        .iter()
        .find(|item| item.nama == jenis)
        .map(|item| item.id_jenis.clone())
}

/// Cermin `jenisWarisan`.
pub fn jenis_warisan(id_jenis: &str) -> String {
    jenis_bawaan()
        .iter()
        .find(|item| item.id_jenis == id_jenis)
        .map(|item| item.nama.clone())
        .unwrap_or_else(|| JENIS_WARISAN_BUATAN.to_owned())
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct JenisNilaiDraft {
    #[serde(default)]
    pub id_jenis: Option<String>,
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub urutan: Value,
    #[serde(default = "bawaan_aktif")]
    pub is_aktif: bool,
}

fn bawaan_aktif() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JenisNilaiValid {
    pub nama: String,
    pub urutan: i64,
    pub is_aktif: bool,
}

/// Cermin `validateJenisNilai`.
pub fn validate_jenis_nilai(draft: &JenisNilaiDraft) -> Result<JenisNilaiValid, String> {
    let nama = draft.nama.trim();
    if nama.is_empty() {
        return Err("Nama jenis wajib diisi.".into());
    }
    if panjang(nama) > MAKS_NAMA_JENIS {
        return Err("Nama jenis maksimal 40 karakter.".into());
    }
    let urutan = match &draft.urutan {
        Value::Null => Some(0),
        value => value.as_i64().filter(|u| (0..=999).contains(u)),
    };
    let Some(urutan) = urutan else {
        return Err("Urutan harus bilangan 0 sampai 999.".into());
    };
    Ok(JenisNilaiValid {
        nama: nama.to_owned(),
        urutan,
        is_aktif: draft.is_aktif,
    })
}

#[derive(Debug, Clone)]
pub struct BobotJenis {
    pub id_jenis: String,
    pub bobot: Value,
    pub is_aktif: bool,
}

fn bobot_sah(value: &Value) -> Option<i64> {
    value.as_i64().filter(|b| (0..=100).contains(b))
}

/// Cermin `validateBobotNilai`.
pub fn validate_bobot_nilai(bobot_kehadiran: &Value, jenis: &[BobotJenis]) -> Result<i64, String> {
    let kehadiran = bobot_sah(bobot_kehadiran);
    let bobot: Vec<Option<i64>> = jenis.iter().map(|item| bobot_sah(&item.bobot)).collect();
    let (Some(kehadiran), true) = (kehadiran, bobot.iter().all(Option::is_some)) else {
        return Err("Bobot harus bilangan bulat 0 sampai 100.".into());
    };
    if jenis
        .iter()
        .zip(&bobot)
        .any(|(item, b)| !item.is_aktif && b.unwrap_or(0) > 0)
    {
        return Err("Jenis nonaktif tidak boleh berbobot.".into());
    }
    let total = kehadiran + bobot.iter().map(|b| b.unwrap_or(0)).sum::<i64>();
    if total != 100 {
        return Err(format!("Total bobot harus 100%, sekarang {total}%."));
    }
    Ok(total)
}

/// 1 = Senin s.d. 7 = Minggu, sama dengan Jadwal Mengajar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HariSekolah {
    pub bawaan: Vec<i64>,
    pub unit: Vec<(String, Vec<i64>)>,
}

impl HariSekolah {
    pub fn bawaan_sekolah() -> Self {
        HariSekolah {
            bawaan: vec![1, 2, 3, 4, 5],
            unit: Vec::new(),
        }
    }

    pub fn to_json(&self) -> Value {
        let mut unit = serde_json::Map::new();
        for (id, hari) in &self.unit {
            unit.insert(id.clone(), json!(hari));
        }
        json!({ "bawaan": self.bawaan, "unit": unit })
    }
}

/// Cermin `validateDaftarHari`: hasilnya terurut naik.
pub fn validate_daftar_hari(daftar: &Value) -> Result<Vec<i64>, String> {
    let Some(items) = daftar.as_array().filter(|items| !items.is_empty()) else {
        return Err("Pilih minimal satu hari sekolah.".into());
    };
    let mut hari = Vec::with_capacity(items.len());
    for item in items {
        match item.as_i64().filter(|h| (1..=7).contains(h)) {
            Some(h) if item.is_i64() || item.is_u64() => hari.push(h),
            _ => return Err("Hari sekolah harus angka 1 (Senin) sampai 7 (Minggu).".into()),
        }
    }
    if hari.iter().collect::<HashSet<_>>().len() != hari.len() {
        return Err("Hari sekolah tidak boleh ganda.".into());
    }
    hari.sort_unstable();
    Ok(hari)
}

/// Cermin `validateHariSekolah`.
pub fn validate_hari_sekolah(nilai: &Value) -> Result<HariSekolah, String> {
    let bentuk_salah = || "Data hari sekolah tidak valid.".to_string();
    let objek = nilai.as_object().ok_or_else(bentuk_salah)?;
    if objek.keys().any(|k| k != "bawaan" && k != "unit") {
        return Err(bentuk_salah());
    }
    let bawaan = validate_daftar_hari(objek.get("bawaan").unwrap_or(&Value::Null))?;
    let mut unit = Vec::new();
    match objek.get("unit") {
        None | Some(Value::Null) => {}
        Some(Value::Object(peta)) => {
            for (id, daftar) in peta {
                if id.trim().is_empty() {
                    return Err(bentuk_salah());
                }
                unit.push((id.clone(), validate_daftar_hari(daftar)?));
            }
        }
        Some(_) => return Err(bentuk_salah()),
    }
    Ok(HariSekolah { bawaan, unit })
}

/// Cermin `parseHariSekolah`.
pub fn parse_hari_sekolah(tersimpan: Option<&str>) -> HariSekolah {
    tersimpan
        .and_then(|teks| serde_json::from_str::<Value>(teks).ok())
        .and_then(|nilai| validate_hari_sekolah(&nilai).ok())
        .unwrap_or_else(HariSekolah::bawaan_sekolah)
}

pub fn hari_sekolah_untuk<'a>(konfigurasi: &'a HariSekolah, id_unit: Option<&str>) -> &'a [i64] {
    id_unit
        .and_then(|id| konfigurasi.unit.iter().find(|(kunci, _)| kunci == id))
        .map(|(_, hari)| hari.as_slice())
        .unwrap_or(&konfigurasi.bawaan)
}

#[derive(Debug, Clone)]
pub struct BarisTahunAjaran {
    pub nama_tahun: String,
    pub semester: String,
    pub tanggal_mulai: String,
    pub tanggal_selesai: String,
}

/// Cermin `rentangSemester` (keputusan B).
pub fn rentang_semester(
    pilihan: &BarisTahunAjaran,
    saudara: Option<(&str, &str)>,
    diminta: &str,
) -> Result<(String, String), String> {
    if pilihan.semester == diminta {
        return Ok((
            pilihan.tanggal_mulai.clone(),
            pilihan.tanggal_selesai.clone(),
        ));
    }
    if let Some((mulai, selesai)) = saudara {
        return Ok((mulai.to_owned(), selesai.to_owned()));
    }
    let nama = pilihan.nama_tahun.trim();
    let tahun: String = if nama.chars().take(4).all(|c| c.is_ascii_digit()) && panjang(nama) >= 4 {
        nama.chars().take(4).collect()
    } else {
        pilihan.tanggal_mulai.chars().take(4).collect()
    };
    let galat = || {
        format!(
            "Rentang tanggal semester {diminta} tidak bisa ditentukan. Buat baris tahun ajaran untuk semester {diminta}."
        )
    };
    let awal: i64 = tahun.parse().map_err(|_| galat())?;
    let (a, b) = if diminta == "Ganjil" {
        (format!("{awal}-07-01"), format!("{awal}-12-31"))
    } else {
        (format!("{}-01-01", awal + 1), format!("{}-06-30", awal + 1))
    };
    let mulai = if pilihan.tanggal_mulai > a {
        pilihan.tanggal_mulai.clone()
    } else {
        a
    };
    let selesai = if pilihan.tanggal_selesai < b {
        pilihan.tanggal_selesai.clone()
    } else {
        b
    };
    if mulai > selesai {
        return Err(galat());
    }
    Ok((mulai, selesai))
}

/// Cermin `hadirDiGerbang`.
pub fn hadir_di_gerbang(hadir_gerbang: i64, status: &str) -> bool {
    hadir_gerbang == 1 || status == "Hadir" || status == "Terlambat"
}

/// Cermin `klasifikasiHari` (PRD 4.3).
pub fn klasifikasi_hari(gerbang: bool, alfa_mapel: bool, status: &str) -> &'static str {
    if gerbang {
        return if alfa_mapel { "Bolos" } else { "Hadir" };
    }
    match status {
        "Dispen" | "Dispensasi" => "Dispensasi",
        "Izin" => "Izin",
        "Sakit" => "Sakit",
        _ => "Alfa",
    }
}

/// Cermin `persenKehadiran`.
pub fn persen_kehadiran(masuk: i64, hari_efektif: i64, keluar: i64) -> Option<f64> {
    let pembagi = hari_efektif - keluar;
    (pembagi > 0).then(|| (masuk as f64 * 100.0) / pembagi as f64)
}

/// Cermin `bulatAkhir`.
pub fn bulat_akhir(nilai: f64) -> i64 {
    (nilai + 0.5 + 1e-9).floor() as i64
}

#[derive(Debug, Clone)]
pub struct SkorPenilaian {
    pub skor: Option<f64>,
    pub nilai_maks: f64,
    pub bobot: f64,
}

pub const MAKS_KUOTA_BOBOT_JENIS: i64 = 100;

/// Hitung sisa kuota bobot (%) untuk satu jenis penilaian pada mapel dan
/// rombel tertentu. Cermin `hitungSisaBobotJenis` di `validations/nilai-akhir.ts`.
pub fn hitung_sisa_bobot_jenis(terpakai_lain: i64) -> i64 {
    (MAKS_KUOTA_BOBOT_JENIS - terpakai_lain.max(0)).max(0)
}

/// Validasi bobot (%) penilaian terhadap kuota 100% per jenis (data warisan >100% boleh diturunkan).
/// Cermin `validateBobotPenilaian` di `validations/nilai-akhir.ts`.
pub fn validate_bobot_penilaian(
    bobot: i64,
    terpakai_lain: i64,
    bobot_lama: Option<i64>,
) -> Result<i64, String> {
    if !(1..=MAKS_KUOTA_BOBOT_JENIS).contains(&bobot) {
        return Err("Bobot penilaian harus bilangan bulat 1% sampai 100%.".into());
    }
    let total = terpakai_lain + bobot;
    let memperkecil_warisan = bobot_lama.is_some_and(|lama| bobot <= lama);
    if total > MAKS_KUOTA_BOBOT_JENIS && !memperkecil_warisan {
        let sisa = hitung_sisa_bobot_jenis(terpakai_lain);
        return Err(if sisa == 0 {
            "Kuota bobot untuk jenis penilaian ini sudah penuh (100%). Kurangi atau ubah bobot penilaian lain lebih dulu.".into()
        } else {
            format!(
                "Total bobot melebihi 100% (terpakai {terpakai_lain}%, sisa {sisa}%). Kurangi bobot menjadi maksimal {sisa}%."
            )
        });
    }
    Ok(bobot)
}

/// Cermin `rataJenis`: jumlah kontribusi persen tiap penilaian dalam satu
/// jenis, `SUM((skor * bobot) / nilai_maks)`. Skor kosong = 0.
pub fn rata_jenis(items: &[SkorPenilaian]) -> Option<f64> {
    if items.is_empty() {
        return None;
    }
    let mut jumlah = 0.0;
    for item in items {
        jumlah += (item.skor.unwrap_or(0.0) * item.bobot) / item.nilai_maks;
    }
    Some(jumlah)
}

/// Cermin `hitungNilaiAkhir`: `(nilai akhir, bobot efektif per komponen)`.
pub fn hitung_nilai_akhir(komponen: &[(f64, Option<f64>)]) -> (Option<i64>, Vec<Option<f64>>) {
    let mut total = 0.0;
    for (bobot, nilai) in komponen {
        if nilai.is_some() {
            total += bobot;
        }
    }
    if total <= 0.0 {
        return (None, komponen.iter().map(|_| None).collect());
    }
    let mut jumlah = 0.0;
    for (bobot, nilai) in komponen {
        if let Some(nilai) = nilai {
            jumlah += nilai * bobot;
        }
    }
    (
        Some(bulat_akhir(jumlah / total)),
        komponen
            .iter()
            .map(|(bobot, nilai)| nilai.map(|_| (bobot * 100.0) / total))
            .collect(),
    )
}

// I/O lokal

fn invalid(message: impl Into<String>) -> CommandError {
    CommandError::new("VALIDATION_ERROR", message)
}

fn db_error(_: rusqlite::Error) -> CommandError {
    CommandError::internal()
}

fn new_id(prefix: &str) -> String {
    let mut bytes = [0u8; 16];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    format!("{prefix}{}", hex::encode(bytes))
}

fn query_json(
    connection: &Connection,
    sql: &str,
    args: &[&dyn rusqlite::ToSql],
) -> Result<Vec<Value>, CommandError> {
    let mut statement = connection.prepare(sql).map_err(db_error)?;
    let names: Vec<String> = statement
        .column_names()
        .map(str::to_owned)
        .collect();
    let rows = statement
        .query_map(args, |row| {
            let mut map = serde_json::Map::new();
            for (idx, name) in names.iter().enumerate() {
                let value = match row.get_ref(idx)? {
                    rusqlite::types::ValueRef::Null => Value::Null,
                    rusqlite::types::ValueRef::Integer(v) => json!(v),
                    rusqlite::types::ValueRef::Real(v) => json!(v),
                    rusqlite::types::ValueRef::Text(v) => json!(String::from_utf8_lossy(v)),
                    rusqlite::types::ValueRef::Blob(_) => Value::Null,
                };
                map.insert(name.clone(), value);
            }
            Ok(Value::Object(map))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    Ok(rows)
}

fn setting(connection: &Connection, key: &str) -> Result<Option<String>, CommandError> {
    connection
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?;",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)
}

fn bobot_kehadiran(connection: &Connection) -> Result<i64, CommandError> {
    Ok(setting(connection, KUNCI_BOBOT_KEHADIRAN)?
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|v| (0..=100).contains(v))
        .unwrap_or(0))
}

pub(crate) fn tulis_setting(
    transaction: &rusqlite::Transaction<'_>,
    client_id: &str,
    key: &str,
    value: &str,
) -> Result<(), CommandError> {
    transaction
        .execute(
            "INSERT INTO setting_gex_system (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![key, value],
        )
        .map_err(db_error)?;
    // Hanya nilai terakhir yang perlu sampai ke cloud (pola template WhatsApp).
    transaction
        .execute(
            "DELETE FROM desktop_sync_outbox WHERE domain = 'setting' AND entity_key = ?1 AND status IN ('pending', 'failed', 'conflict');",
            params![key],
        )
        .map_err(db_error)?;
    sync::enqueue(
        transaction,
        client_id,
        "setting",
        "update",
        key,
        &json!({ "key": key, "value": value }),
        None,
    )?;
    Ok(())
}

const JENIS_SQL: &str = "SELECT id_jenis, nama, bobot, urutan, is_aktif, created_at, updated_at FROM nilai_jenis WHERE id_jenis = ?;";

fn semua_jenis(connection: &Connection) -> Result<Vec<Value>, CommandError> {
    query_json(
        connection,
        "SELECT id_jenis, nama, bobot, urutan, is_aktif FROM nilai_jenis
         ORDER BY urutan, nama, id_jenis LIMIT 200;",
        &[],
    )
}

/// Jenis, bobot, Hari Sekolah, dan daftar unit untuk tab Pengaturan Nilai.
pub fn config(state: &MobileState) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let dipakai: HashMap<String, i64> = query_json(
        &connection,
        &format!(
            "SELECT {JENIS_EFEKTIF_SQL} AS id_jenis, COUNT(*) AS jumlah
             FROM nilai_penilaian p GROUP BY 1
             -- batas: agregat per jenis, satu baris per jenis
             ;"
        ),
        &[],
    )?
    .into_iter()
    .filter_map(|row| {
        Some((
            row["id_jenis"].as_str()?.to_owned(),
            row["jumlah"].as_i64()?,
        ))
    })
    .collect();
    let jenis: Vec<Value> = semua_jenis(&connection)?
        .into_iter()
        .map(|mut row| {
            let id = row["id_jenis"].as_str().unwrap_or("").to_owned();
            row["bawaan"] = json!(is_jenis_bawaan(&id));
            row["dipakai"] = json!(dipakai.get(&id).copied().unwrap_or(0));
            row
        })
        .collect();
    let kehadiran = bobot_kehadiran(&connection)?;
    let total: i64 = kehadiran
        + jenis
            .iter()
            .filter(|row| row["is_aktif"].as_i64() == Some(1))
            .map(|row| row["bobot"].as_i64().unwrap_or(0))
            .sum::<i64>();
    let unit = query_json(
        &connection,
        "SELECT id_unit, nama_unit, jenjang FROM akademik_unit ORDER BY nama_unit, id_unit LIMIT 100;",
        &[],
    )?;
    let unit_configs_raw = query_json(
        &connection,
        "SELECT id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
                bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
                kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
                tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
                tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
                tampil_qr_verifikasi, created_at, updated_at
         FROM penilaian_config
         ORDER BY updated_at DESC, id_config ASC
         LIMIT 100;",
        &[],
    )?;
    let mut seen_units = HashSet::new();
    let mut unit_configs = Vec::new();
    for mut row in unit_configs_raw {
        let Some(id_unit) = row.get("id_unit").and_then(Value::as_str).map(str::to_owned) else {
            continue;
        };
        if !seen_units.insert(id_unit) {
            continue;
        }
        let intervals = parse_kktp_intervals(row.get("kktp_interval_json").and_then(Value::as_str));
        row["kktp_intervals"] = json!(intervals);
        unit_configs.push(row);
    }
    let tahun_ajaran = query_json(&connection, TAHUN_AJARAN_KUNCI_SQL, &[])?;
    Ok(json!({
        "jenis": jenis,
        "bobot_kehadiran": kehadiran,
        "total_bobot": total,
        "hari_sekolah": parse_hari_sekolah(setting(&connection, KUNCI_HARI_SEKOLAH)?.as_deref()).to_json(),
        "unit": unit,
        "unit_configs": unit_configs,
        "rapor_npsn": setting(&connection, "rapor_npsn")?.unwrap_or_default().trim().to_owned(),
        "kunci_nilai": super::grades::daftar_kunci(
            setting(&connection, super::grades::KUNCI_NILAI_TERKUNCI)?.as_deref()
        ),
        "tahun_ajaran": tahun_ajaran,
    }))
}

pub fn save_type(state: &MobileState, draft: Value) -> Result<Value, CommandError> {
    let draft: JenisNilaiDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data jenis penilaian tidak valid."))?;
    let valid = validate_jenis_nilai(&draft).map_err(invalid)?;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    let id = draft
        .id_jenis
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("jns-"));
    let kembar: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM nilai_jenis WHERE LOWER(TRIM(nama)) = LOWER(?) AND id_jenis <> ?);",
            params![valid.nama, id],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if kembar {
        return Err(invalid("Nama jenis sudah dipakai."));
    }
    let bobot_lama: Option<i64> = transaction
        .query_row(
            "SELECT bobot FROM nilai_jenis WHERE id_jenis = ?;",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?;
    if !valid.is_aktif && bobot_lama.unwrap_or(0) > 0 {
        return Err(invalid(
            "Jenis yang masih berbobot tidak bisa dinonaktifkan. Pindahkan bobotnya ke jenis lain dulu.",
        ));
    }
    transaction
        .execute(
            "INSERT INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif, created_at, updated_at)
             VALUES (?, ?, 0, ?, ?, datetime('now'), datetime('now'))
             ON CONFLICT(id_jenis) DO UPDATE SET
                nama = excluded.nama,
                urutan = excluded.urutan,
                is_aktif = excluded.is_aktif,
                updated_at = excluded.updated_at;",
            params![id, valid.nama, valid.urutan, valid.is_aktif as i64],
        )
        .map_err(db_error)?;
    let payload = query_json(&transaction, JENIS_SQL, &[&id])?
        .into_iter()
        .next()
        .ok_or_else(CommandError::internal)?;
    sync::enqueue(
        &transaction,
        &client_id,
        "grade-type",
        "save",
        &id,
        &payload,
        None,
    )?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_jenis": id }))
}

pub fn delete_type(state: &MobileState, id_jenis: &str) -> Result<Value, CommandError> {
    if is_jenis_bawaan(id_jenis) {
        return Err(invalid(
            "Jenis bawaan tidak bisa dihapus; nonaktifkan saja.",
        ));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    let bobot: i64 = transaction
        .query_row(
            "SELECT bobot FROM nilai_jenis WHERE id_jenis = ?;",
            params![id_jenis],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?
        .ok_or_else(|| invalid("Jenis tidak ditemukan."))?;
    let dipakai: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM nilai_penilaian WHERE id_jenis = ?);",
            params![id_jenis],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if dipakai {
        return Err(invalid(
            "Jenis ini sudah dipakai penilaian; nonaktifkan saja.",
        ));
    }
    if bobot > 0 {
        return Err(invalid("Jenis yang masih berbobot tidak bisa dihapus."));
    }
    transaction
        .execute(
            "DELETE FROM nilai_jenis WHERE id_jenis = ?;",
            params![id_jenis],
        )
        .map_err(db_error)?;
    sync::enqueue(
        &transaction,
        &client_id,
        "grade-type",
        "delete",
        id_jenis,
        &json!({ "id_jenis": id_jenis }),
        None,
    )?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

/// Menyimpan seluruh bobot sekaligus: bobot satu jenis tidak bisa diubah
/// sendirian tanpa melanggar total 100%.
pub fn save_weights(
    state: &MobileState,
    bobot_kehadiran: Value,
    items: Vec<Value>,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    let ada = semua_jenis(&transaction)?;
    let mut baru: HashMap<String, Value> = HashMap::new();
    for item in &items {
        let id = item["id_jenis"].as_str().unwrap_or("").trim().to_owned();
        if !ada
            .iter()
            .any(|row| row["id_jenis"].as_str() == Some(id.as_str()))
        {
            return Err(invalid("Jenis tidak ditemukan."));
        }
        baru.insert(id, item.get("bobot").cloned().unwrap_or(Value::Null));
    }
    let daftar: Vec<BobotJenis> = ada
        .iter()
        .map(|row| {
            let id = row["id_jenis"].as_str().unwrap_or("").to_owned();
            BobotJenis {
                bobot: baru
                    .get(&id)
                    .cloned()
                    .unwrap_or_else(|| row["bobot"].clone()),
                is_aktif: row["is_aktif"].as_i64() == Some(1),
                id_jenis: id,
            }
        })
        .collect();
    validate_bobot_nilai(&bobot_kehadiran, &daftar).map_err(invalid)?;
    for (row, item) in ada.iter().zip(&daftar) {
        let bobot = item.bobot.as_i64().unwrap_or(0);
        if row["bobot"].as_i64() == Some(bobot) {
            continue;
        }
        transaction
            .execute(
                "UPDATE nilai_jenis SET bobot = ?, updated_at = datetime('now') WHERE id_jenis = ?;",
                params![bobot, item.id_jenis],
            )
            .map_err(db_error)?;
        let payload = query_json(&transaction, JENIS_SQL, &[&item.id_jenis])?
            .into_iter()
            .next()
            .ok_or_else(CommandError::internal)?;
        sync::enqueue(
            &transaction,
            &client_id,
            "grade-type",
            "save",
            &item.id_jenis,
            &payload,
            None,
        )?;
    }
    let kehadiran = bobot_kehadiran.as_i64().unwrap_or(0).to_string();
    tulis_setting(&transaction, &client_id, KUNCI_BOBOT_KEHADIRAN, &kehadiran)?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

pub fn save_school_days(state: &MobileState, nilai: Value) -> Result<Value, CommandError> {
    let valid = validate_hari_sekolah(&nilai).map_err(invalid)?;
    let teks = valid.to_json().to_string();
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    tulis_setting(&transaction, &client_id, KUNCI_HARI_SEKOLAH, &teks)?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "hari_sekolah": valid.to_json() }))
}

/// Tahun ajaran yang ditawarkan di kartu Kunci Nilai. Kembar
/// `TAHUN_AJARAN_KUNCI_SQL` di `services/nilai-akhir.ts`.
const TAHUN_AJARAN_KUNCI_SQL: &str = "SELECT id_tahun_ajaran, nama_tahun FROM akademik_tahun_ajaran ORDER BY tanggal_mulai DESC, id_tahun_ajaran LIMIT 40;";

/// Kunci atau buka nilai satu tahun ajaran + semester (T-40).
pub fn set_lock(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    terkunci: bool,
) -> Result<Value, CommandError> {
    let semester = semester.trim();
    if !matches!(semester, "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    let ada: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?);",
            params![id_tahun_ajaran.trim()],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !ada {
        return Err(CommandError::new("NOT_FOUND", "Tahun ajaran tidak ditemukan."));
    }
    let daftar = super::grades::atur_kunci(
        setting(&transaction, super::grades::KUNCI_NILAI_TERKUNCI)?.as_deref(),
        id_tahun_ajaran,
        semester,
        terkunci,
    );
    tulis_setting(
        &transaction,
        &client_id,
        super::grades::KUNCI_NILAI_TERKUNCI,
        &json!(daftar).to_string(),
    )?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "kunci_nilai": daftar }))
}

/// Rentang tanggal semester untuk satu baris tahun ajaran (keputusan B).
pub fn rentang_untuk(
    connection: &Connection,
    id_tahun_ajaran: &str,
    semester: &str,
) -> Result<(String, String), CommandError> {
    let pilihan = connection
        .query_row(
            "SELECT nama_tahun, semester, tanggal_mulai, tanggal_selesai FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?;",
            params![id_tahun_ajaran],
            |row| {
                Ok(BarisTahunAjaran {
                    nama_tahun: row.get(0)?,
                    semester: row.get(1)?,
                    tanggal_mulai: row.get(2)?,
                    tanggal_selesai: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(db_error)?
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Tahun ajaran tidak ditemukan."))?;
    let saudara: Option<(String, String)> = connection
        .query_row(
            "SELECT tanggal_mulai, tanggal_selesai FROM akademik_tahun_ajaran
             WHERE nama_tahun = ? AND semester = ? AND id_tahun_ajaran <> ?
             ORDER BY tanggal_mulai LIMIT 1;",
            params![pilihan.nama_tahun, semester, id_tahun_ajaran],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    rentang_semester(
        &pilihan,
        saudara.as_ref().map(|(a, b)| (a.as_str(), b.as_str())),
        semester,
    )
    .map_err(invalid)
}

#[derive(Debug, Clone, Default)]
pub struct Kehadiran {
    pub hari_efektif: i64,
    pub hadir: i64,
    pub dispensasi: i64,
    pub izin: i64,
    pub sakit: i64,
    pub alfa: i64,
    pub bolos: i64,
    pub catatan_bolos: Vec<(String, Vec<String>)>,
}

impl Kehadiran {
    pub fn persen(&self) -> Option<f64> {
        persen_kehadiran(
            self.hadir + self.dispensasi,
            self.hari_efektif,
            self.izin + self.sakit,
        )
    }
}

/// Siswa aktif (seluruh sekolah atau satu rombel) beserta id unitnya.
/// `master_data.unit` menyimpan NAMA unit, dicocokkan tanpa peduli huruf.
pub fn siswa_berunit(
    connection: &Connection,
    id_rombel: Option<&str>,
) -> Result<Vec<Value>, CommandError> {
    query_json(
        connection,
        "SELECT s.id_siswa, s.nis, s.nisn, s.nama_lengkap, s.id_rombel, r.nama_rombel,
                (SELECT u.id_unit FROM akademik_unit u
                  WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
                  ORDER BY u.id_unit LIMIT 1) AS id_unit
         FROM siswa_data s
         JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
         LEFT JOIN master_data m ON m.id_unik = s.id_siswa
         WHERE s.status = 'Aktif' AND (?1 IS NULL OR s.id_rombel = ?1)
         ORDER BY s.nama_lengkap ASC, s.id_siswa
         LIMIT 3000;",
        &[&id_rombel],
    )
}

/// Hari dalam rentang: `(tanggal, hari 1-7, libur)`. Dihasilkan SQLite
/// supaya Rust dan TS memakai kalender yang sama tanpa pustaka tanggal.
pub fn hari_dalam_rentang(
    connection: &Connection,
    mulai: &str,
    selesai: &str,
) -> Result<Vec<(String, i64, bool)>, CommandError> {
    Ok(query_json(
        connection,
        "WITH RECURSIVE hari(t) AS (
            SELECT ?1
            UNION ALL
            SELECT date(t, '+1 day') FROM hari WHERE t < ?2 AND t < date(?1, '+400 days')
         )
         SELECT h.t AS tanggal, CAST(strftime('%w', h.t) AS INTEGER) AS w,
                EXISTS(SELECT 1 FROM tbl_hari_libur l WHERE l.tanggal = h.t AND l.status_aktif = 1) AS libur
         FROM hari h;",
        &[&mulai, &selesai],
    )?
    .into_iter()
    .filter_map(|row| {
        let w = row["w"].as_i64()?;
        Some((
            row["tanggal"].as_str()?.to_owned(),
            if w == 0 { 7 } else { w },
            row["libur"].as_i64() == Some(1),
        ))
    })
    .collect())
}

/// Kehadiran per siswa dalam rentang (PRD 4.3), dipakai rekap nilai akhir
/// dan leger kehadiran sehingga keduanya tidak pernah berbeda.
pub fn kehadiran_siswa(
    connection: &Connection,
    mulai: &str,
    selesai: &str,
    id_rombel: Option<&str>,
    siswa: &[Value],
) -> Result<HashMap<String, Kehadiran>, CommandError> {
    let hari = hari_dalam_rentang(connection, mulai, selesai)?;
    let konfigurasi = parse_hari_sekolah(setting(connection, KUNCI_HARI_SEKOLAH)?.as_deref());
    let mut gerbang: HashMap<(String, String), (i64, String)> = HashMap::new();
    for row in query_json(
        connection,
        "SELECT a.id_karyawan, a.tanggal,
                MAX(CASE WHEN COALESCE(TRIM(a.jam_masuk), '') <> ''
                          AND COALESCE(a.status_kehadiran, '') <> 'Alfa'
                         THEN 1 ELSE 0 END) AS hadir_gerbang,
                MAX(COALESCE(a.status_kehadiran, '')) AS status
         FROM absensi_harian a
         JOIN siswa_data s ON s.id_siswa = a.id_karyawan
         WHERE a.tanggal >= ?1 AND a.tanggal <= ?2 AND (?3 IS NULL OR s.id_rombel = ?3)
         GROUP BY a.id_karyawan, a.tanggal
         LIMIT 250000;",
        &[&mulai, &selesai, &id_rombel],
    )? {
        gerbang.insert(
            (
                row["id_karyawan"].as_str().unwrap_or("").to_owned(),
                row["tanggal"].as_str().unwrap_or("").to_owned(),
            ),
            (
                row["hadir_gerbang"].as_i64().unwrap_or(0),
                row["status"].as_str().unwrap_or("").to_owned(),
            ),
        );
    }
    // Alfa di presensi mapel; digabung dengan scan gerbang inilah predikat
    // `BOLOS_DI_SEKOLAH` di `class_attendance.rs`.
    let mut alfa: HashMap<(String, String), Vec<String>> = HashMap::new();
    for row in query_json(
        connection,
        "SELECT d.id_siswa, p.tanggal, COALESCE(m.nama_mapel, p.id_mapel) AS mapel
         FROM presensi_mapel_detail d
         JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
         JOIN siswa_data s ON s.id_siswa = d.id_siswa
         LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
         WHERE d.status = 'Alfa' AND p.tanggal >= ?1 AND p.tanggal <= ?2
           AND (?3 IS NULL OR s.id_rombel = ?3)
         ORDER BY p.tanggal, CAST(p.jam_ke AS INTEGER), p.jam_ke, d.id_detail
         LIMIT 50000;",
        &[&mulai, &selesai, &id_rombel],
    )? {
        let daftar = alfa
            .entry((
                row["id_siswa"].as_str().unwrap_or("").to_owned(),
                row["tanggal"].as_str().unwrap_or("").to_owned(),
            ))
            .or_default();
        let mapel = row["mapel"].as_str().unwrap_or("").to_owned();
        if !daftar.contains(&mapel) {
            daftar.push(mapel);
        }
    }
    let mut hasil = HashMap::new();
    for item in siswa {
        let id = item["id_siswa"].as_str().unwrap_or("").to_owned();
        let sekolah = hari_sekolah_untuk(&konfigurasi, item["id_unit"].as_str());
        let mut k = Kehadiran::default();
        for (tanggal, w, libur) in &hari {
            if *libur || !sekolah.contains(w) {
                continue;
            }
            k.hari_efektif += 1;
            let kunci = (id.clone(), tanggal.clone());
            let (hadir_gerbang, status) = gerbang
                .get(&kunci)
                .map(|(h, s)| (*h, s.as_str()))
                .unwrap_or((0, ""));
            let mapel_alfa = alfa.get(&kunci);
            match klasifikasi_hari(
                hadir_di_gerbang(hadir_gerbang, status),
                mapel_alfa.is_some(),
                status,
            ) {
                "Hadir" => k.hadir += 1,
                "Dispensasi" => k.dispensasi += 1,
                "Izin" => k.izin += 1,
                "Sakit" => k.sakit += 1,
                "Bolos" => {
                    k.bolos += 1;
                    k.catatan_bolos
                        .push((tanggal.clone(), mapel_alfa.cloned().unwrap_or_default()));
                }
                _ => k.alfa += 1,
            }
        }
        hasil.insert(id, k);
    }
    Ok(hasil)
}

/// Hari efektif dengan Hari Sekolah bawaan (siswa tanpa unit).
pub fn hari_efektif_bawaan(
    connection: &Connection,
    mulai: &str,
    selesai: &str,
) -> Result<i64, CommandError> {
    let konfigurasi = parse_hari_sekolah(setting(connection, KUNCI_HARI_SEKOLAH)?.as_deref());
    Ok(hari_dalam_rentang(connection, mulai, selesai)?
        .iter()
        .filter(|(_, w, libur)| !libur && konfigurasi.bawaan.contains(w))
        .count() as i64)
}

fn dua_desimal(nilai: Option<f64>) -> Value {
    json!(nilai.map(|n| (n * 100.0 + 0.5).floor() / 100.0))
}

/// Rekap nilai akhir satu rombel × mapel × semester (PRD 4.4/4.5). Dihitung
/// saat diminta, tanpa pembekuan (keputusan H).
pub fn recap(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_mapel: &str,
) -> Result<Value, CommandError> {
    if semester != "Ganjil" && semester != "Genap" {
        return Err(invalid(format!(
            "Semester '{semester}' tidak dikenal. Gunakan Ganjil atau Genap."
        )));
    }
    if id_rombel.trim().is_empty() || id_mapel.trim().is_empty() {
        return Err(invalid("Rombel dan mata pelajaran wajib dipilih."));
    }
    let connection = storage::database(&state.data_dir)?;
    let kehadiran_bobot = bobot_kehadiran(&connection)?;
    let jenis: Vec<Value> = semua_jenis(&connection)?
        .into_iter()
        .filter(|row| row["is_aktif"].as_i64() == Some(1))
        .collect();
    let total: i64 = kehadiran_bobot
        + jenis
            .iter()
            .map(|row| row["bobot"].as_i64().unwrap_or(0))
            .sum::<i64>();
    if total != 100 {
        return Err(invalid(
            "Total bobot penilaian dan kehadiran belum 100%. Atur di tab Pengaturan Nilai.",
        ));
    }
    let (mulai, selesai) = rentang_untuk(&connection, id_tahun_ajaran, semester)?;
    let nama_mapel: String = connection
        .query_row(
            "SELECT nama_mapel FROM akademik_mapel WHERE id_mapel = ?;",
            params![id_mapel],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?
        .unwrap_or_else(|| id_mapel.to_owned());
    let penilaian = query_json(
        &connection,
        &format!(
            "SELECT p.id_penilaian, {JENIS_EFEKTIF_SQL} AS id_jenis, p.bobot, p.nilai_maks
             FROM nilai_penilaian p
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
             ORDER BY p.tanggal, p.id_penilaian
             LIMIT 500;"
        ),
        &[&id_tahun_ajaran, &semester, &id_rombel, &id_mapel],
    )?;
    let mut skor: HashMap<(String, String), Option<f64>> = HashMap::new();
    for row in query_json(
        &connection,
        "SELECT n.id_penilaian, n.id_siswa, n.skor
         FROM nilai_siswa n
         JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
         WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
         LIMIT 100000;",
        &[&id_tahun_ajaran, &semester, &id_rombel, &id_mapel],
    )? {
        skor.insert(
            (
                row["id_penilaian"].as_str().unwrap_or("").to_owned(),
                row["id_siswa"].as_str().unwrap_or("").to_owned(),
            ),
            row["skor"].as_f64(),
        );
    }
    let siswa = siswa_berunit(&connection, Some(id_rombel))?;
    let kehadiran = kehadiran_siswa(&connection, &mulai, &selesai, Some(id_rombel), &siswa)?;

    let jumlah_penilaian = |id: &str| {
        penilaian
            .iter()
            .filter(|p| p["id_jenis"].as_str() == Some(id))
            .count()
    };
    let total_bobot_penilaian = |id: &str| -> i64 {
        penilaian
            .iter()
            .filter(|p| p["id_jenis"].as_str() == Some(id))
            .map(|p| p["bobot"].as_i64().unwrap_or(1).max(1))
            .sum()
    };
    let catatan: Vec<String> = jenis
        .iter()
        .filter(|row| {
            row["bobot"].as_i64().unwrap_or(0) > 0
                && jumlah_penilaian(row["id_jenis"].as_str().unwrap_or("")) == 0
        })
        .map(|row| {
            format!(
                "{nama_mapel}: belum ada penilaian {}",
                row["nama"].as_str().unwrap_or("")
            )
        })
        .collect();

    let mut nilai_kosong = 0usize;
    let mut baris = Vec::new();
    for item in &siswa {
        let id_siswa = item["id_siswa"].as_str().unwrap_or("").to_owned();
        let mut kosong = 0usize;
        let mut komponen: Vec<(f64, Option<f64>)> = Vec::new();
        let mut rata_per_jenis = Vec::new();
        for row in &jenis {
            let id_jenis = row["id_jenis"].as_str().unwrap_or("");
            let items: Vec<SkorPenilaian> = penilaian
                .iter()
                .filter(|p| p["id_jenis"].as_str() == Some(id_jenis))
                .map(|p| {
                    let nilai = skor
                        .get(&(
                            p["id_penilaian"].as_str().unwrap_or("").to_owned(),
                            id_siswa.clone(),
                        ))
                        .copied()
                        .flatten();
                    if nilai.is_none() {
                        kosong += 1;
                    }
                    SkorPenilaian {
                        skor: nilai,
                        nilai_maks: p["nilai_maks"].as_f64().unwrap_or(100.0).max(1.0),
                        bobot: p["bobot"].as_f64().unwrap_or(1.0).max(1.0),
                    }
                })
                .collect();
            let rata = rata_jenis(&items);
            rata_per_jenis.push((id_jenis.to_owned(), rata));
            komponen.push((row["bobot"].as_f64().unwrap_or(0.0), rata));
        }
        let k = kehadiran.get(&id_siswa).cloned().unwrap_or_default();
        let persen = k.persen();
        komponen.push((kehadiran_bobot as f64, persen));
        let (nilai_akhir, efektif) = hitung_nilai_akhir(&komponen);
        nilai_kosong += kosong;
        let komponen_json: Vec<Value> = rata_per_jenis
            .iter()
            .zip(&efektif)
            .map(|((id_jenis, rata), bobot)| {
                json!({
                    "id_jenis": id_jenis,
                    "rata": dua_desimal(*rata),
                    "bobot_efektif": dua_desimal(*bobot),
                    "nilai_berbobot": dua_desimal(rata.zip(*bobot).map(|(r, b)| r * b / 100.0)),
                })
            })
            .collect();
        let bobot_hadir = *efektif.last().unwrap_or(&None);
        baris.push(json!({
            "id_siswa": id_siswa,
            "nama_lengkap": item["nama_lengkap"],
            "nis": item["nis"].as_str().unwrap_or(""),
            "komponen": komponen_json,
            "kehadiran": {
                "hari_efektif": k.hari_efektif,
                "masuk": k.hadir + k.dispensasi,
                "izin_sakit": k.izin + k.sakit,
                "tidak_masuk": k.alfa + k.bolos,
                "persen": dua_desimal(persen),
                "bobot_efektif": dua_desimal(bobot_hadir),
                "nilai_berbobot": dua_desimal(persen.zip(bobot_hadir).map(|(p, b)| p * b / 100.0)),
                "bolos": k.catatan_bolos.iter().map(|(tanggal, mapel)| json!({ "tanggal": tanggal, "mapel": mapel })).collect::<Vec<_>>(),
            },
            "nilai_akhir": nilai_akhir,
            "kosong": kosong,
        }));
    }
    let dicetak: String = connection
        .query_row("SELECT datetime('now', '+7 hours');", [], |row| row.get(0))
        .map_err(db_error)?;
    Ok(json!({
        "nama_mapel": nama_mapel,
        "rentang": { "mulai": mulai, "selesai": selesai },
        "bobot_kehadiran": kehadiran_bobot,
        "jenis": jenis.iter().map(|row| json!({
            "id_jenis": row["id_jenis"],
            "nama": row["nama"],
            "bobot": row["bobot"],
            "jumlah_penilaian": jumlah_penilaian(row["id_jenis"].as_str().unwrap_or("")),
            "total_bobot_penilaian": total_bobot_penilaian(row["id_jenis"].as_str().unwrap_or("")),
        })).collect::<Vec<_>>(),
        "catatan": catatan,
        "nilai_kosong": nilai_kosong,
        "siswa": baris,
        "dicetak": dicetak,
    }))
}

// Ekspor e-Rapor (Fase N3)

/// Bahan ekspor e-Rapor satu rombel × semester untuk SEMUA mapel yang punya
/// penilaian. Rata per jenis dan nilai akhir diambil dari `recap` (rumus N2,
/// keputusan E1), sehingga angka di berkas sama dengan layar Rekap Nilai;
/// baris berkasnya sendiri disusun di klien (`validations/erapor.ts`).
/// Cermin `erapor` di `services/nilai-akhir.ts`.
pub fn erapor(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
) -> Result<Value, CommandError> {
    if semester != "Ganjil" && semester != "Genap" {
        return Err(invalid(format!(
            "Semester '{semester}' tidak dikenal. Gunakan Ganjil atau Genap."
        )));
    }
    if id_rombel.trim().is_empty() {
        return Err(invalid("Rombel wajib dipilih."));
    }
    let connection = storage::database(&state.data_dir)?;
    let tahun_ajaran: String = connection
        .query_row(
            "SELECT nama_tahun FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?;",
            params![id_tahun_ajaran],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?
        .unwrap_or_else(|| id_tahun_ajaran.to_owned());
    let (nama_rombel, tingkat, fase, id_unit, nama_unit, jenjang): (
        String,
        i64,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = connection
        .query_row(
            "SELECT r.nama_rombel, r.tingkat, r.fase, r.id_unit, u.nama_unit, u.jenjang
             FROM akademik_rombel r
             LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
             WHERE r.id_rombel = ?;",
            params![id_rombel],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .optional()
        .map_err(db_error)?
        .ok_or_else(|| invalid("Rombel tidak ditemukan."))?;
    let (maks_karakter_deskripsi, kktp_ambang): (i64, i64) = if let Some(ref unit_id) = id_unit {
        connection
            .query_row(
                "SELECT maks_karakter_deskripsi, kktp_ambang FROM penilaian_config WHERE id_unit = ?1 LIMIT 1;",
                params![unit_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(db_error)?
            .unwrap_or((300, 75))
    } else {
        (300, 75)
    };
    let mapel = query_json(
        &connection,
        "SELECT m.id_mapel, COALESCE(m.kode_mapel, '') AS kode_mapel,
                COALESCE(m.kode_mapel_dapodik, '') AS kode_mapel_dapodik,
                COALESCE(m.nama_mapel_dapodik, '') AS nama_mapel_dapodik,
                COALESCE(m.kelompok, 'Wajib') AS kelompok,
                COALESCE(m.urutan_cetak_rapor, 0) AS urutan_cetak_rapor,
                COALESCE(m.nama_mapel, p.id_mapel) AS nama_mapel
         FROM (SELECT DISTINCT id_mapel FROM nilai_penilaian
               WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3) p
         LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
         ORDER BY COALESCE(m.urutan_cetak_rapor, 0) ASC, COALESCE(m.kode_mapel, ''), COALESCE(m.nama_mapel, p.id_mapel), p.id_mapel
         LIMIT 100;",
        &[&id_tahun_ajaran, &semester, &id_rombel],
    )?;
    let mut daftar = Vec::with_capacity(mapel.len());
    for item in mapel {
        let id_mapel = item["id_mapel"].as_str().unwrap_or("").to_owned();
        let args: [&dyn rusqlite::ToSql; 4] = [&id_tahun_ajaran, &semester, &id_rombel, &id_mapel];
        // Guru pengampu: nama + gelar, semua guru yang memberi penilaian.
        let guru: Vec<String> = query_json(
            &connection,
            "SELECT DISTINCT TRIM(COALESCE(m.nama, p.id_guru)
                    || CASE WHEN TRIM(COALESCE(g.gelar, '')) <> '' THEN ', ' || TRIM(g.gelar) ELSE '' END) AS nama
             FROM nilai_penilaian p
             LEFT JOIN master_data m ON m.id_unik = p.id_guru
             LEFT JOIN guru_data g ON g.id_guru = p.id_guru
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
             ORDER BY 1
             LIMIT 10;",
            &args,
        )?
        .into_iter()
        .filter_map(|row| row["nama"].as_str().map(str::to_owned))
        .collect();
        let penilaian = query_json(
            &connection,
            &format!(
                "SELECT p.id_penilaian, {JENIS_EFEKTIF_SQL} AS id_jenis, p.nama_penilaian, p.tanggal,
                        p.nilai_maks, p.kkm
                 FROM nilai_penilaian p
                 WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
                 ORDER BY p.tanggal, p.id_penilaian
                 LIMIT 500;"
            ),
            &args,
        )?;
        let skor = query_json(
            &connection,
            "SELECT n.id_penilaian, n.id_siswa, n.skor
             FROM nilai_siswa n
             JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
               AND n.skor IS NOT NULL
             LIMIT 100000;",
            &args,
        )?;
        let rekap = recap(state, id_tahun_ajaran, semester, id_rombel, &id_mapel)?;
        let ringkas: Vec<Value> = rekap["siswa"]
            .as_array()
            .map(|baris| {
                baris
                    .iter()
                    .map(|b| {
                        let rata: serde_json::Map<String, Value> = b["komponen"]
                            .as_array()
                            .map(|komponen| {
                                komponen
                                    .iter()
                                    .map(|k| (k["id_jenis"].as_str().unwrap_or("").to_owned(), k["rata"].clone()))
                                    .collect()
                            })
                            .unwrap_or_default();
                        json!({ "id_siswa": b["id_siswa"], "nilai_akhir": b["nilai_akhir"], "rata": rata })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let des_rows = query_json(
            &connection,
            "SELECT id_siswa, COALESCE(deskripsi_tertinggi, '') AS deskripsi_tertinggi,
                    COALESCE(deskripsi_terendah, '') AS deskripsi_terendah
             FROM nilai_deskripsi_mapel
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
             LIMIT 500;",
            &args,
        )?;
        let mut des_map: std::collections::HashMap<String, (String, String)> =
            std::collections::HashMap::new();
        for d in des_rows {
            if let Some(id_s) = d["id_siswa"].as_str() {
                des_map.insert(
                    id_s.to_owned(),
                    (
                        d["deskripsi_tertinggi"].as_str().unwrap_or("").to_owned(),
                        d["deskripsi_terendah"].as_str().unwrap_or("").to_owned(),
                    ),
                );
            }
        }
        let tp_rows = query_json(
            &connection,
            "SELECT ns.id_siswa, mt.kode_tp, mt.urutan,
                    AVG((ns.skor * 100.0) / CASE WHEN np.nilai_maks > 0 THEN np.nilai_maks ELSE 100 END) AS skor_tp
             FROM nilai_siswa ns
             JOIN nilai_penilaian np ON np.id_penilaian = ns.id_penilaian
             JOIN nilai_penilaian_tp npt ON npt.id_penilaian = np.id_penilaian
             JOIN master_tp mt ON mt.id_tp = npt.id_tp
             WHERE np.id_tahun_ajaran = ?1 AND np.semester = ?2 AND np.id_rombel = ?3 AND np.id_mapel = ?4
               AND ns.skor IS NOT NULL
             GROUP BY ns.id_siswa, mt.id_tp
             LIMIT 10000;",
            &args,
        )?;
        let mut tp_map: std::collections::HashMap<String, Vec<(String, i64, f64)>> =
            std::collections::HashMap::new();
        for t in tp_rows {
            if let Some(id_s) = t["id_siswa"].as_str() {
                tp_map.entry(id_s.to_owned()).or_default().push((
                    t["kode_tp"].as_str().unwrap_or("").to_owned(),
                    t["urutan"].as_i64().unwrap_or(0),
                    t["skor_tp"].as_f64().unwrap_or(0.0),
                ));
            }
        }
        let deskripsi_list: Vec<Value> = rekap["siswa"]
            .as_array()
            .map(|baris| {
                baris
                    .iter()
                    .map(|b| {
                        let id_s = b["id_siswa"].as_str().unwrap_or("");
                        let mut tps = tp_map.get(id_s).cloned().unwrap_or_default();
                        tps.sort_by(|a, b| {
                            b.2.partial_cmp(&a.2)
                                .unwrap_or(std::cmp::Ordering::Equal)
                                .then_with(|| a.1.cmp(&b.1))
                                .then_with(|| a.0.cmp(&b.0))
                        });
                        let kode_max = tps.first().map(|x| x.0.clone()).unwrap_or_default();
                        tps.sort_by(|a, b| {
                            a.2.partial_cmp(&b.2)
                                .unwrap_or(std::cmp::Ordering::Equal)
                                .then_with(|| a.1.cmp(&b.1))
                                .then_with(|| a.0.cmp(&b.0))
                        });
                        let kode_min = if tps.len() > 1 {
                            tps.iter()
                                .find(|x| x.0 != kode_max)
                                .map(|x| x.0.clone())
                                .unwrap_or_default()
                        } else {
                            String::new()
                        };
                        let (dt, dr) = des_map.get(id_s).cloned().unwrap_or_default();
                        json!({
                            "id_siswa": id_s,
                            "deskripsi_tertinggi": dt,
                            "deskripsi_terendah": dr,
                            "kode_tp_max": kode_max,
                            "kode_tp_min": kode_min,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        daftar.push(json!({
            "id_mapel": id_mapel,
            "kode_mapel": item["kode_mapel"],
            "kode_mapel_dapodik": item["kode_mapel_dapodik"],
            "nama_mapel_dapodik": item["nama_mapel_dapodik"],
            "kelompok": item["kelompok"],
            "urutan_cetak_rapor": item["urutan_cetak_rapor"],
            "nama_mapel": item["nama_mapel"],
            "guru": guru.join("; "),
            "penilaian": penilaian,
            "skor": skor,
            "rekap": ringkas,
            "deskripsi": deskripsi_list,
        }));
    }
    let siswa: Vec<Value> = siswa_berunit(&connection, Some(id_rombel))?
        .into_iter()
        .map(|s| {
            json!({
                "id_siswa": s["id_siswa"],
                "nama": s["nama_lengkap"],
                "nis": s["nis"].as_str().unwrap_or(""),
                "nisn": s["nisn"].as_str().unwrap_or(""),
            })
        })
        .collect();
    let jenis: Vec<Value> = semua_jenis(&connection)?
        .into_iter()
        .map(|row| json!({ "id_jenis": row["id_jenis"], "nama": row["nama"], "is_aktif": row["is_aktif"] }))
        .collect();
    let dicetak: String = connection
        .query_row("SELECT datetime('now', '+7 hours');", [], |row| row.get(0))
        .map_err(db_error)?;
    Ok(json!({
        "tahun_ajaran": tahun_ajaran,
        "semester": semester,
        "rombel": nama_rombel,
        "tingkat": tingkat,
        "fase": fase,
        "id_unit": id_unit,
        "nama_unit": nama_unit,
        "jenjang": jenjang,
        "maks_karakter_deskripsi": maks_karakter_deskripsi,
        "kktp_ambang": kktp_ambang,
        "dicetak": dicetak,
        "jenis": jenis,
        "siswa": siswa,
        "mapel": daftar,
    }))
}

// Penerapan event di cloud

pub const CLOUD_UPSERT_GRADE_TYPE_SQL: &str = "INSERT INTO nilai_jenis (
        id_jenis, nama, bobot, urutan, is_aktif, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
    ON CONFLICT(id_jenis) DO UPDATE SET
        nama = excluded.nama,
        bobot = excluded.bobot,
        urutan = excluded.urutan,
        is_aktif = excluded.is_aktif,
        updated_at = excluded.updated_at;";

fn payload_text(row: &Value, key: &str) -> Option<String> {
    row.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

pub fn cloud_grade_type_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = payload_text(row, "id_jenis").unwrap_or_else(|| entity_key.trim().to_owned());
    let bobot = row
        .get("bobot")
        .and_then(Value::as_i64)
        .filter(|b| (0..=100).contains(b))?;
    if id.is_empty() {
        return None;
    }
    Some(vec![
        json!(id),
        json!(payload_text(row, "nama")?),
        json!(bobot),
        json!(row.get("urutan").and_then(Value::as_i64).unwrap_or(0)),
        json!(if row.get("is_aktif").and_then(Value::as_i64) == Some(0) {
            0
        } else {
            1
        }),
        json!(payload_text(row, "created_at")),
        json!(payload_text(row, "updated_at")),
    ])
}

// ── Konfigurasi Penilaian Per Unit (Fase 1B, FR-04..FR-07) ───────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct KktpInterval {
    pub min: i64,
    pub max: i64,
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PenilaianConfigDraft {
    pub id_unit: String,
    pub mode_hitung: String,
    pub kurikulum_mode_agregasi: String,
    pub bobot_lm: i64,
    pub bobot_sts: i64,
    pub bobot_sas: i64,
    pub bobot_kehadiran: i64,
    pub sertakan_sts: Value,
    pub kktp_ambang: i64,
    pub kktp_intervals: Vec<KktpInterval>,
    pub maks_karakter_deskripsi: i64,
    #[serde(default)]
    pub tampil_fisik_sd: Option<Value>,
    #[serde(default)]
    pub izinkan_siswa_lihat_rapor: Option<Value>,
    #[serde(default)]
    pub tempat_terbit: Option<String>,
    #[serde(default)]
    pub tanggal_rapor_sts: Option<String>,
    #[serde(default)]
    pub tanggal_rapor_akhir: Option<String>,
    #[serde(default)]
    pub nama_kepsek: Option<String>,
    #[serde(default)]
    pub nip_kepsek: Option<String>,
    #[serde(default)]
    pub tampil_qr_verifikasi: Option<Value>,
    #[serde(default)]
    pub rapor_npsn: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidPenilaianConfig {
    pub id_unit: String,
    pub mode_hitung: String,
    pub kurikulum_mode_agregasi: String,
    pub bobot_lm: i64,
    pub bobot_sts: i64,
    pub bobot_sas: i64,
    pub bobot_kehadiran: i64,
    pub sertakan_sts: i64,
    pub kktp_ambang: i64,
    pub kktp_interval_json: String,
    pub kktp_intervals: Vec<KktpInterval>,
    pub maks_karakter_deskripsi: i64,
    pub tampil_fisik_sd: i64,
    pub izinkan_siswa_lihat_rapor: i64,
    pub tempat_terbit: String,
    pub tanggal_rapor_sts: String,
    pub tanggal_rapor_akhir: String,
    pub nama_kepsek: String,
    pub nip_kepsek: String,
    pub tampil_qr_verifikasi: i64,
    pub rapor_npsn: Option<String>,
}

#[derive(Debug, Clone, Copy)]
pub struct KurikulumBobot {
    pub lm: f64,
    pub sts: f64,
    pub sas: f64,
    pub kehadiran: f64,
}

pub fn id_config_unit(id_unit: &str) -> String {
    format!("cfg-{}", id_unit.trim())
}

pub fn default_kktp_intervals() -> Vec<KktpInterval> {
    vec![
        KktpInterval {
            min: 0,
            max: 60,
            label: "Perlu Bimbingan".to_owned(),
        },
        KktpInterval {
            min: 61,
            max: 75,
            label: "Cukup".to_owned(),
        },
        KktpInterval {
            min: 76,
            max: 88,
            label: "Baik".to_owned(),
        },
        KktpInterval {
            min: 89,
            max: 100,
            label: "Sangat Baik".to_owned(),
        },
    ]
}

fn is_tanggal_kalender_valid(value: &str) -> bool {
    let clean = value.trim();
    let bytes = clean.as_bytes();
    if !clean.is_ascii() || bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    let Ok(year) = clean[0..4].parse::<i32>() else {
        return false;
    };
    let Ok(month) = clean[5..7].parse::<u32>() else {
        return false;
    };
    let Ok(day) = clean[8..10].parse::<u32>() else {
        return false;
    };
    if !(1..=12).contains(&month) || day < 1 {
        return false;
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap {
                29
            } else {
                28
            }
        }
        _ => return false,
    };
    day <= max_day
}

pub fn validate_kktp_intervals(intervals: &[KktpInterval]) -> Result<Vec<KktpInterval>, String> {
    if intervals.len() != 4 {
        return Err("Interval KKTP harus terdiri dari tepat 4 rentang.".to_owned());
    }
    let mut normalized = Vec::with_capacity(4);
    for item in intervals {
        if item.min < 0 || item.max > 100 || item.min > item.max {
            return Err(
                "Rentang nilai interval KKTP harus bilangan bulat 0 sampai 100 dengan batas bawah <= batas atas."
                    .to_owned(),
            );
        }
        let label = item.label.trim().to_owned();
        if label.is_empty() || label.chars().count() > 40 {
            return Err("Label interval KKTP wajib diisi (maksimal 40 karakter).".to_owned());
        }
        normalized.push(KktpInterval {
            min: item.min,
            max: item.max,
            label,
        });
    }
    if normalized[0].min != 0 || normalized[3].max != 100 {
        return Err(
            "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100."
                .to_owned(),
        );
    }
    for idx in 1..normalized.len() {
        if normalized[idx].min != normalized[idx - 1].max + 1 {
            return Err(
                "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100."
                    .to_owned(),
            );
        }
    }
    Ok(normalized)
}

pub fn parse_kktp_intervals(raw: Option<&str>) -> Vec<KktpInterval> {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return default_kktp_intervals();
    };
    let Ok(parsed) = serde_json::from_str::<Vec<KktpInterval>>(text) else {
        return default_kktp_intervals();
    };
    validate_kktp_intervals(&parsed).unwrap_or_else(|_| default_kktp_intervals())
}

pub fn predikat_kktp(nilai: i64, intervals: &[KktpInterval]) -> String {
    let fallback = default_kktp_intervals();
    let list = if intervals.is_empty() {
        &fallback
    } else {
        intervals
    };
    let Some(first) = list.first() else {
        return String::new();
    };
    let Some(last) = list.last() else {
        return String::new();
    };
    if nilai < first.min {
        return first.label.clone();
    }
    if nilai > last.max {
        return last.label.clone();
    }
    list.iter()
        .find(|item| nilai >= item.min && nilai <= item.max)
        .map(|item| item.label.clone())
        .unwrap_or_else(|| last.label.clone())
}

fn parse_flag_value(value: Option<&Value>, fallback: i64) -> Result<i64, String> {
    let Some(v) = value else {
        return Ok(fallback);
    };
    if let Some(b) = v.as_bool() {
        return Ok(if b { 1 } else { 0 });
    }
    if let Some(n) = v.as_i64() {
        if n == 0 || n == 1 {
            return Ok(n);
        }
    }
    Err("Nilai opsi sakelar tidak valid.".to_owned())
}

pub fn validate_penilaian_config_draft(
    draft: &PenilaianConfigDraft,
) -> Result<ValidPenilaianConfig, String> {
    let id_unit = draft.id_unit.trim().to_owned();
    if id_unit.is_empty() || id_unit.chars().count() > 120 {
        return Err("Unit wajib dipilih.".to_owned());
    }
    if draft.mode_hitung != "kurikulum_nasional" && draft.mode_hitung != "bobot_internal" {
        return Err("Mode perhitungan nilai tidak valid.".to_owned());
    }
    if draft.kurikulum_mode_agregasi != "rata_murni"
        && draft.kurikulum_mode_agregasi != "bobot_rasio"
    {
        return Err("Mode agregasi Kurikulum Nasional tidak valid.".to_owned());
    }
    let sertakan_sts = parse_flag_value(Some(&draft.sertakan_sts), 1)?;
    let tampil_fisik_sd = parse_flag_value(draft.tampil_fisik_sd.as_ref(), 0)?;
    let izinkan_siswa_lihat_rapor =
        parse_flag_value(draft.izinkan_siswa_lihat_rapor.as_ref(), 0)?;
    let tampil_qr_verifikasi = parse_flag_value(draft.tampil_qr_verifikasi.as_ref(), 1)?;

    let valid_bobot = |b: i64| (0..=100).contains(&b);
    if !valid_bobot(draft.bobot_lm)
        || !valid_bobot(draft.bobot_sts)
        || !valid_bobot(draft.bobot_sas)
        || !valid_bobot(draft.bobot_kehadiran)
    {
        return Err("Bobot komponen harus bilangan bulat antara 0 sampai 100.".to_owned());
    }

    if draft.mode_hitung == "kurikulum_nasional"
        && draft.kurikulum_mode_agregasi == "bobot_rasio"
    {
        let bobot_sts_efektif = if sertakan_sts == 1 {
            draft.bobot_sts
        } else {
            0
        };
        let total = draft.bobot_lm + bobot_sts_efektif + draft.bobot_sas + draft.bobot_kehadiran;
        if total != 100 {
            return Err(format!(
                "Total rasio bobot Kurikulum Nasional harus 100%, sekarang {total}%."
            ));
        }
    }

    if !valid_bobot(draft.kktp_ambang) {
        return Err("Ambang KKTP harus bilangan bulat antara 0 sampai 100.".to_owned());
    }

    let intervals = validate_kktp_intervals(&draft.kktp_intervals)?;
    let kktp_interval_json = serde_json::to_string(&intervals)
        .map_err(|_| "Data interval KKTP tidak valid.".to_owned())?;

    if !(150..=500).contains(&draft.maks_karakter_deskripsi) {
        return Err(
            "Batas karakter deskripsi harus antara 150 sampai 500 karakter.".to_owned(),
        );
    }

    let tempat_terbit = draft
        .tempat_terbit
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_owned();
    if tempat_terbit.chars().count() > 80 {
        return Err("Tempat terbit rapor maksimal 80 karakter.".to_owned());
    }

    let tanggal_rapor_sts = draft
        .tanggal_rapor_sts
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_owned();
    if !tanggal_rapor_sts.is_empty() && !is_tanggal_kalender_valid(&tanggal_rapor_sts) {
        return Err("Format tanggal rapor harus YYYY-MM-DD yang valid.".to_owned());
    }

    let tanggal_rapor_akhir = draft
        .tanggal_rapor_akhir
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_owned();
    if !tanggal_rapor_akhir.is_empty() && !is_tanggal_kalender_valid(&tanggal_rapor_akhir) {
        return Err("Format tanggal rapor harus YYYY-MM-DD yang valid.".to_owned());
    }

    let nama_kepsek = draft.nama_kepsek.as_deref().unwrap_or("").trim().to_owned();
    if nama_kepsek.chars().count() > 120 {
        return Err("Nama kepala sekolah maksimal 120 karakter.".to_owned());
    }

    let nip_kepsek = draft.nip_kepsek.as_deref().unwrap_or("").trim().to_owned();
    if nip_kepsek.chars().count() > 60 {
        return Err("NIP/NIY kepala sekolah maksimal 60 karakter.".to_owned());
    }

    let rapor_npsn = if let Some(ref raw) = draft.rapor_npsn {
        let trimmed = raw.trim().to_owned();
        if trimmed.chars().count() > 20 {
            return Err("NPSN sekolah maksimal 20 karakter.".to_owned());
        }
        Some(trimmed)
    } else {
        None
    };

    Ok(ValidPenilaianConfig {
        id_unit,
        mode_hitung: draft.mode_hitung.clone(),
        kurikulum_mode_agregasi: draft.kurikulum_mode_agregasi.clone(),
        bobot_lm: draft.bobot_lm,
        bobot_sts: draft.bobot_sts,
        bobot_sas: draft.bobot_sas,
        bobot_kehadiran: draft.bobot_kehadiran,
        sertakan_sts,
        kktp_ambang: draft.kktp_ambang,
        kktp_interval_json,
        kktp_intervals: intervals,
        maks_karakter_deskripsi: draft.maks_karakter_deskripsi,
        tampil_fisik_sd,
        izinkan_siswa_lihat_rapor,
        tempat_terbit,
        tanggal_rapor_sts,
        tanggal_rapor_akhir,
        nama_kepsek,
        nip_kepsek,
        tampil_qr_verifikasi,
        rapor_npsn,
    })
}

pub fn hitung_nilai_akhir_kurikulum_nasional(
    mode_agregasi: &str,
    sertakan_sts: bool,
    bobot: KurikulumBobot,
    skor_sumatif_lm: &[f64],
    skor_sts: Option<f64>,
    skor_sas: Option<f64>,
    persen_kehadiran: Option<f64>,
) -> Option<i64> {
    if mode_agregasi == "rata_murni" {
        let mut kumpul: Vec<f64> = skor_sumatif_lm.to_vec();
        if sertakan_sts {
            if let Some(sts) = skor_sts {
                kumpul.push(sts);
            }
        }
        if let Some(sas) = skor_sas {
            kumpul.push(sas);
        }
        if kumpul.is_empty() {
            return None;
        }
        let jumlah: f64 = kumpul.iter().sum();
        return Some(bulat_akhir(jumlah / (kumpul.len() as f64)));
    }

    let rata_lm = if skor_sumatif_lm.is_empty() {
        None
    } else {
        Some(skor_sumatif_lm.iter().sum::<f64>() / (skor_sumatif_lm.len() as f64))
    };
    let komponen = vec![
        (bobot.lm, rata_lm),
        (
            if sertakan_sts { bobot.sts } else { 0.0 },
            if sertakan_sts { skor_sts } else { None },
        ),
        (bobot.sas, skor_sas),
        (bobot.kehadiran, persen_kehadiran),
    ];
    hitung_nilai_akhir(&komponen).0
}

pub fn save_unit_config(state: &MobileState, draft: Value) -> Result<Value, CommandError> {
    let parsed: PenilaianConfigDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data konfigurasi unit tidak valid."))?;
    let valid = validate_penilaian_config_draft(&parsed).map_err(invalid)?;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection.transaction().map_err(db_error)?;
    let unit_ada: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_unit WHERE id_unit = ?);",
            params![valid.id_unit],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !unit_ada {
        return Err(invalid("Unit tidak ditemukan."));
    }
    let id_config = id_config_unit(&valid.id_unit);
    transaction
        .execute(
            "INSERT INTO penilaian_config (
                id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
                bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
                kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
                tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
                tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
                tampil_qr_verifikasi, created_at, updated_at
             ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                datetime('now'), datetime('now')
             )
             ON CONFLICT(id_config) DO UPDATE SET
                id_unit = excluded.id_unit,
                mode_hitung = excluded.mode_hitung,
                kurikulum_mode_agregasi = excluded.kurikulum_mode_agregasi,
                bobot_lm = excluded.bobot_lm,
                bobot_sts = excluded.bobot_sts,
                bobot_sas = excluded.bobot_sas,
                bobot_kehadiran = excluded.bobot_kehadiran,
                sertakan_sts = excluded.sertakan_sts,
                kktp_ambang = excluded.kktp_ambang,
                kktp_interval_json = excluded.kktp_interval_json,
                maks_karakter_deskripsi = excluded.maks_karakter_deskripsi,
                tampil_fisik_sd = excluded.tampil_fisik_sd,
                izinkan_siswa_lihat_rapor = excluded.izinkan_siswa_lihat_rapor,
                tempat_terbit = excluded.tempat_terbit,
                tanggal_rapor_sts = excluded.tanggal_rapor_sts,
                tanggal_rapor_akhir = excluded.tanggal_rapor_akhir,
                nama_kepsek = excluded.nama_kepsek,
                nip_kepsek = excluded.nip_kepsek,
                tampil_qr_verifikasi = excluded.tampil_qr_verifikasi,
                updated_at = datetime('now');",
            params![
                id_config,
                valid.id_unit,
                valid.mode_hitung,
                valid.kurikulum_mode_agregasi,
                valid.bobot_lm,
                valid.bobot_sts,
                valid.bobot_sas,
                valid.bobot_kehadiran,
                valid.sertakan_sts,
                valid.kktp_ambang,
                valid.kktp_interval_json,
                valid.maks_karakter_deskripsi,
                valid.tampil_fisik_sd,
                valid.izinkan_siswa_lihat_rapor,
                valid.tempat_terbit,
                valid.tanggal_rapor_sts,
                valid.tanggal_rapor_akhir,
                valid.nama_kepsek,
                valid.nip_kepsek,
                valid.tampil_qr_verifikasi,
            ],
        )
        .map_err(db_error)?;
    let (created_at, updated_at): (String, String) = transaction
        .query_row(
            "SELECT created_at, updated_at FROM penilaian_config WHERE id_config = ?;",
            params![id_config],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(db_error)?;
    if let Some(ref npsn) = valid.rapor_npsn {
        tulis_setting(&transaction, &client_id, "rapor_npsn", npsn)?;
    }
    let row_json = json!({
        "id_config": id_config,
        "id_unit": valid.id_unit,
        "mode_hitung": valid.mode_hitung,
        "kurikulum_mode_agregasi": valid.kurikulum_mode_agregasi,
        "bobot_lm": valid.bobot_lm,
        "bobot_sts": valid.bobot_sts,
        "bobot_sas": valid.bobot_sas,
        "bobot_kehadiran": valid.bobot_kehadiran,
        "sertakan_sts": valid.sertakan_sts,
        "kktp_ambang": valid.kktp_ambang,
        "kktp_interval_json": valid.kktp_interval_json,
        "kktp_intervals": valid.kktp_intervals,
        "maks_karakter_deskripsi": valid.maks_karakter_deskripsi,
        "tampil_fisik_sd": valid.tampil_fisik_sd,
        "izinkan_siswa_lihat_rapor": valid.izinkan_siswa_lihat_rapor,
        "tempat_terbit": valid.tempat_terbit,
        "tanggal_rapor_sts": valid.tanggal_rapor_sts,
        "tanggal_rapor_akhir": valid.tanggal_rapor_akhir,
        "nama_kepsek": valid.nama_kepsek,
        "nip_kepsek": valid.nip_kepsek,
        "tampil_qr_verifikasi": valid.tampil_qr_verifikasi,
        "created_at": created_at,
        "updated_at": updated_at,
    });
    sync::enqueue(
        &transaction,
        &client_id,
        "grade-config",
        "save",
        &id_config,
        &row_json,
        None,
    )?;
    transaction.commit().map_err(db_error)?;
    Ok(json!({
        "sukses": true,
        "id_config": id_config,
        "config": row_json,
    }))
}

pub const CLOUD_UPSERT_PENILAIAN_CONFIG_SQL: &str = "INSERT INTO penilaian_config (
        id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
        bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
        kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
        tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
        tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
        tampil_qr_verifikasi, created_at, updated_at
    ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        COALESCE(?, datetime('now')), COALESCE(?, datetime('now'))
    )
    ON CONFLICT(id_config) DO UPDATE SET
        id_unit = excluded.id_unit,
        mode_hitung = excluded.mode_hitung,
        kurikulum_mode_agregasi = excluded.kurikulum_mode_agregasi,
        bobot_lm = excluded.bobot_lm,
        bobot_sts = excluded.bobot_sts,
        bobot_sas = excluded.bobot_sas,
        bobot_kehadiran = excluded.bobot_kehadiran,
        sertakan_sts = excluded.sertakan_sts,
        kktp_ambang = excluded.kktp_ambang,
        kktp_interval_json = excluded.kktp_interval_json,
        maks_karakter_deskripsi = excluded.maks_karakter_deskripsi,
        tampil_fisik_sd = excluded.tampil_fisik_sd,
        izinkan_siswa_lihat_rapor = excluded.izinkan_siswa_lihat_rapor,
        tempat_terbit = excluded.tempat_terbit,
        tanggal_rapor_sts = excluded.tanggal_rapor_sts,
        tanggal_rapor_akhir = excluded.tanggal_rapor_akhir,
        nama_kepsek = excluded.nama_kepsek,
        nip_kepsek = excluded.nip_kepsek,
        tampil_qr_verifikasi = excluded.tampil_qr_verifikasi,
        updated_at = excluded.updated_at;";

pub fn cloud_penilaian_config_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id_config = payload_text(row, "id_config").unwrap_or_else(|| entity_key.trim().to_owned());
    let id_unit = payload_text(row, "id_unit")?;
    if id_config.is_empty() {
        return None;
    }
    let mode_hitung = payload_text(row, "mode_hitung")?;
    if mode_hitung != "kurikulum_nasional" && mode_hitung != "bobot_internal" {
        return None;
    }
    let kurikulum_mode_agregasi = payload_text(row, "kurikulum_mode_agregasi")?;
    if kurikulum_mode_agregasi != "rata_murni" && kurikulum_mode_agregasi != "bobot_rasio" {
        return None;
    }
    let bobot_lm = row.get("bobot_lm").and_then(Value::as_i64).filter(|b| (0..=100).contains(b))?;
    let bobot_sts = row.get("bobot_sts").and_then(Value::as_i64).filter(|b| (0..=100).contains(b))?;
    let bobot_sas = row.get("bobot_sas").and_then(Value::as_i64).filter(|b| (0..=100).contains(b))?;
    let bobot_kehadiran = row
        .get("bobot_kehadiran")
        .and_then(Value::as_i64)
        .filter(|b| (0..=100).contains(b))?;
    let kktp_ambang = row
        .get("kktp_ambang")
        .and_then(Value::as_i64)
        .filter(|b| (0..=100).contains(b))?;
    let maks_karakter_deskripsi = row
        .get("maks_karakter_deskripsi")
        .and_then(Value::as_i64)
        .filter(|m| (150..=500).contains(m))?;
    let flag = |key: &str, default_val: i64| -> i64 {
        match row.get(key) {
            Some(Value::Bool(true)) | Some(Value::Number(_)) if row.get(key).and_then(Value::as_i64) == Some(1) => 1,
            Some(Value::Bool(true)) => 1,
            Some(Value::Bool(false)) => 0,
            Some(v) if v.as_i64() == Some(0) => 0,
            _ => default_val,
        }
    };
    let intervals = parse_kktp_intervals(row.get("kktp_interval_json").and_then(Value::as_str));
    let kktp_interval_json = serde_json::to_string(&intervals).ok()?;
    let teks_opsional = |key: &str| -> String {
        row.get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
            .to_owned()
    };
    Some(vec![
        json!(id_config),
        json!(id_unit),
        json!(mode_hitung),
        json!(kurikulum_mode_agregasi),
        json!(bobot_lm),
        json!(bobot_sts),
        json!(bobot_sas),
        json!(bobot_kehadiran),
        json!(flag("sertakan_sts", 1)),
        json!(kktp_ambang),
        json!(kktp_interval_json),
        json!(maks_karakter_deskripsi),
        json!(flag("tampil_fisik_sd", 0)),
        json!(flag("izinkan_siswa_lihat_rapor", 0)),
        json!(teks_opsional("tempat_terbit")),
        json!(teks_opsional("tanggal_rapor_sts")),
        json!(teks_opsional("tanggal_rapor_akhir")),
        json!(teks_opsional("nama_kepsek")),
        json!(teks_opsional("nip_kepsek")),
        json!(flag("tampil_qr_verifikasi", 1)),
        json!(payload_text(row, "created_at")),
        json!(payload_text(row, "updated_at")),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    // Vektor kembar `src/lib/validations/nilai-akhir.test.ts`.

    #[test]
    fn jenis_dan_bobot() {
        assert_eq!(
            id_jenis_efektif(None, "Ulangan Harian").as_deref(),
            Some("jns-uh")
        );
        assert_eq!(
            id_jenis_efektif(Some(" "), "UAS").as_deref(),
            Some("jns-uas")
        );
        assert_eq!(
            id_jenis_efektif(Some("jns-abc"), "Tugas").as_deref(),
            Some("jns-abc")
        );
        assert_eq!(id_jenis_efektif(None, "Kuis"), None);
        assert_eq!(jenis_warisan("jns-uts"), "UTS");
        assert_eq!(jenis_warisan("jns-abc"), "Tugas");

        let draft = |v: Value| -> JenisNilaiDraft { serde_json::from_value(v).expect("draft") };
        assert_eq!(
            validate_jenis_nilai(&draft(json!({ "nama": " Proyek ", "urutan": 6 }))),
            Ok(JenisNilaiValid {
                nama: "Proyek".into(),
                urutan: 6,
                is_aktif: true
            })
        );
        let galat = |v: Value| validate_jenis_nilai(&draft(v)).err();
        assert_eq!(
            galat(json!({ "nama": " " })).as_deref(),
            Some("Nama jenis wajib diisi.")
        );
        assert_eq!(
            galat(json!({ "nama": "a".repeat(41) })).as_deref(),
            Some("Nama jenis maksimal 40 karakter.")
        );
        assert_eq!(
            galat(json!({ "nama": "X", "urutan": 1000 })).as_deref(),
            Some("Urutan harus bilangan 0 sampai 999.")
        );

        let j = |bobot: Value, is_aktif: bool| BobotJenis {
            id_jenis: "j".into(),
            bobot,
            is_aktif,
        };
        assert_eq!(
            validate_bobot_nilai(
                &json!(10),
                &[j(json!(30), true), j(json!(60), true), j(json!(0), false)]
            ),
            Ok(100)
        );
        assert_eq!(
            validate_bobot_nilai(&json!(10), &[j(json!(30), true), j(json!(50), true)]),
            Err("Total bobot harus 100%, sekarang 90%.".into())
        );
        assert_eq!(
            validate_bobot_nilai(&json!(0), &[j(json!(90), true), j(json!(10), false)]),
            Err("Jenis nonaktif tidak boleh berbobot.".into())
        );
        assert_eq!(
            validate_bobot_nilai(&json!(0), &[j(json!(100.5), true)]),
            Err("Bobot harus bilangan bulat 0 sampai 100.".into())
        );
        assert_eq!(
            validate_bobot_nilai(&json!(-1), &[j(json!(101), true)]),
            Err("Bobot harus bilangan bulat 0 sampai 100.".into())
        );
    }

    #[test]
    fn hari_sekolah() {
        assert_eq!(validate_daftar_hari(&json!([5, 1, 3])), Ok(vec![1, 3, 5]));
        assert_eq!(
            validate_daftar_hari(&json!([])),
            Err("Pilih minimal satu hari sekolah.".into())
        );
        assert_eq!(
            validate_daftar_hari(&json!([0, 1])),
            Err("Hari sekolah harus angka 1 (Senin) sampai 7 (Minggu).".into())
        );
        assert_eq!(
            validate_daftar_hari(&json!([1, 1])),
            Err("Hari sekolah tidak boleh ganda.".into())
        );
        assert_eq!(
            validate_hari_sekolah(&json!({ "bawaan": [1, 2, 3, 4, 5], "unit": { "u1": [6, 1] } })),
            Ok(HariSekolah {
                bawaan: vec![1, 2, 3, 4, 5],
                unit: vec![("u1".into(), vec![1, 6])]
            })
        );
        assert_eq!(
            validate_hari_sekolah(&json!({ "bawaan": [1], "lain": 1 })),
            Err("Data hari sekolah tidak valid.".into())
        );
        assert_eq!(
            validate_hari_sekolah(&json!({ "bawaan": [1], "unit": { "u1": [] } })),
            Err("Pilih minimal satu hari sekolah.".into())
        );
        assert_eq!(parse_hari_sekolah(None).bawaan, vec![1, 2, 3, 4, 5]);
        assert_eq!(
            parse_hari_sekolah(Some("bukan json")).bawaan,
            vec![1, 2, 3, 4, 5]
        );
        let cfg = parse_hari_sekolah(Some(
            r#"{"bawaan":[1,2,3,4,5],"unit":{"u1":[1,2,3,4,5,6]}}"#,
        ));
        assert_eq!(hari_sekolah_untuk(&cfg, Some("u1")), [1, 2, 3, 4, 5, 6]);
        assert_eq!(hari_sekolah_untuk(&cfg, Some("u2")), [1, 2, 3, 4, 5]);
        assert_eq!(hari_sekolah_untuk(&cfg, None), [1, 2, 3, 4, 5]);
    }

    #[test]
    fn rentang_semester_tiga_jalan() {
        let ganjil = BarisTahunAjaran {
            nama_tahun: "2026/2027".into(),
            semester: "Ganjil".into(),
            tanggal_mulai: "2026-07-13".into(),
            tanggal_selesai: "2027-06-20".into(),
        };
        assert_eq!(
            rentang_semester(&ganjil, None, "Ganjil"),
            Ok(("2026-07-13".into(), "2027-06-20".into()))
        );
        assert_eq!(
            rentang_semester(&ganjil, Some(("2027-01-04", "2027-06-19")), "Genap"),
            Ok(("2027-01-04".into(), "2027-06-19".into()))
        );
        assert_eq!(
            rentang_semester(&ganjil, None, "Genap"),
            Ok(("2027-01-01".into(), "2027-06-20".into()))
        );
        let genap = BarisTahunAjaran {
            semester: "Genap".into(),
            tanggal_mulai: "2027-01-04".into(),
            tanggal_selesai: "2027-06-30".into(),
            ..ganjil.clone()
        };
        assert_eq!(
            rentang_semester(&genap, None, "Ganjil"),
            Err("Rentang tanggal semester Ganjil tidak bisa ditentukan. Buat baris tahun ajaran untuk semester Ganjil.".into())
        );
    }

    #[test]
    fn kehadiran_dan_nilai() {
        assert!(hadir_di_gerbang(1, ""));
        assert!(hadir_di_gerbang(0, "Terlambat"));
        assert!(!hadir_di_gerbang(0, "Izin"));
        assert_eq!(klasifikasi_hari(true, false, "Hadir"), "Hadir");
        assert_eq!(klasifikasi_hari(true, true, "Hadir"), "Bolos");
        assert_eq!(klasifikasi_hari(true, false, "Izin"), "Hadir");
        assert_eq!(klasifikasi_hari(false, false, "Dispensasi"), "Dispensasi");
        assert_eq!(klasifikasi_hari(false, false, "Sakit"), "Sakit");
        assert_eq!(klasifikasi_hari(false, true, "Izin"), "Izin");
        assert_eq!(klasifikasi_hari(false, false, ""), "Alfa");
        assert_eq!(persen_kehadiran(18, 22, 2), Some(90.0));
        assert_eq!(persen_kehadiran(0, 5, 5), None);

        let s = |skor: Option<f64>, nilai_maks: f64, bobot: f64| SkorPenilaian {
            skor,
            nilai_maks,
            bobot,
        };
        assert_eq!(
            rata_jenis(&[
                s(Some(100.0), 100.0, 50.0),
                s(Some(100.0), 100.0, 15.0),
            ]),
            Some(65.0)
        );
        assert_eq!(
            rata_jenis(&[
                s(Some(80.0), 100.0, 40.0),
                s(None, 100.0, 20.0),
                s(Some(40.0), 50.0, 40.0),
            ]),
            Some(64.0)
        );
        assert_eq!(rata_jenis(&[]), None);
        assert_eq!(hitung_sisa_bobot_jenis(0), 100);
        assert_eq!(hitung_sisa_bobot_jenis(20), 80);
        assert_eq!(hitung_sisa_bobot_jenis(120), 0);
        assert_eq!(validate_bobot_penilaian(20, 0, None), Ok(20));
        assert_eq!(validate_bobot_penilaian(80, 20, None), Ok(80));
        assert_eq!(
            validate_bobot_penilaian(0, 0, None),
            Err("Bobot penilaian harus bilangan bulat 1% sampai 100%.".to_owned())
        );
        assert_eq!(
            validate_bobot_penilaian(30, 80, None),
            Err("Total bobot melebihi 100% (terpakai 80%, sisa 20%). Kurangi bobot menjadi maksimal 20%.".to_owned())
        );
        assert_eq!(
            validate_bobot_penilaian(10, 100, None),
            Err("Kuota bobot untuk jenis penilaian ini sudah penuh (100%). Kurangi atau ubah bobot penilaian lain lebih dulu.".to_owned())
        );
        assert_eq!(validate_bobot_penilaian(40, 80, Some(60)), Ok(40));
        assert_eq!(
            validate_bobot_penilaian(70, 80, Some(60)),
            Err("Total bobot melebihi 100% (terpakai 80%, sisa 20%). Kurangi bobot menjadi maksimal 20%.".to_owned())
        );
        assert_eq!(
            hitung_nilai_akhir(&[
                (30.0, Some(65.0)),
                (20.0, None),
                (40.0, Some(90.0)),
                (10.0, Some(80.0))
            ]),
            (Some(79), vec![Some(37.5), None, Some(50.0), Some(12.5)])
        );
        assert_eq!(
            hitung_nilai_akhir(&[(50.0, Some(75.0)), (50.0, Some(80.0))]).0,
            Some(78)
        );
        assert_eq!(hitung_nilai_akhir(&[(0.0, Some(50.0))]).0, None);
        assert_eq!(hitung_nilai_akhir(&[(60.0, None)]).1, vec![None]);
        assert_eq!(bulat_akhir(77.49999999999), 78);
        assert_eq!(bulat_akhir(77.4), 77);
    }

    // ── I/O terhadap skema asli `storage::initialize` ──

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

    /// Skenario kembar `services/nilai-akhir.test.ts`. SQL seed-nya sama persis.
    pub(crate) const SEED_SKENARIO: &str = "
        INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
          VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-13', '2026-07-19', 1, 'x', 'x');
        INSERT INTO tbl_hari_libur (tanggal, nama_libur, status_aktif) VALUES ('2026-07-15', 'Libur uji', 1);
        INSERT INTO akademik_unit (id_unit, nama_unit, created_at, updated_at) VALUES ('u1', 'SMP', 'x', 'x');
        INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel) VALUES ('r7', 'ta1', 7, 'VII A');
        INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika'), ('ipa', 'IPA', 'IPA');
        INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif, unit) VALUES
          ('S1', 'S1', 'Ani', 'Siswa', 1, 'Siswa', 'Aktif', 'smp '),
          ('S2', 'S2', 'Budi', 'Siswa', 1, 'Siswa', 'Aktif', NULL);
        INSERT INTO siswa_data (id_siswa, nama_lengkap, id_rombel, angkatan, status, created_at, updated_at) VALUES
          ('S1', 'Ani', 'r7', 2026, 'Aktif', 'x', 'x'),
          ('S2', 'Budi', 'r7', 2026, 'Aktif', 'x', 'x');
        INSERT INTO absensi_harian (tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, status_kehadiran, status_absen, sumber, update_terakhir, id_shift, bulan, tahun, id_sesi) VALUES
          ('2026-07-13', 'S1', 'Ani', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's1-13'),
          ('2026-07-14', 'S1', 'Ani', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's1-14'),
          ('2026-07-16', 'S1', 'Ani', 'VII A', NULL, 'Sakit', 'Masuk', 'Koreksi Admin', 'x', 1, '07', 2026, 's1-16'),
          ('2026-07-17', 'S1', 'Ani', 'VII A', NULL, 'Dispensasi', 'Masuk', 'Koreksi Admin', 'x', 1, '07', 2026, 's1-17'),
          ('2026-07-13', 'S2', 'Budi', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's2-13'),
          ('2026-07-14', 'S2', 'Budi', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's2-14'),
          ('2026-07-16', 'S2', 'Budi', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's2-16'),
          ('2026-07-17', 'S2', 'Budi', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's2-17'),
          ('2026-07-18', 'S2', 'Budi', 'VII A', '07:00', 'Hadir', 'Masuk', 'Scanner', 'x', 1, '07', 2026, 's2-18');
        INSERT INTO presensi_mapel (id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke, created_at, updated_at)
          VALUES ('pm1', 'ta1', 'r7', 'ipa', 'g', '2026-07-14', '3', 'x', 'x');
        INSERT INTO presensi_mapel_detail (id_detail, id_presensi_mapel, id_siswa, status, created_at, updated_at) VALUES
          ('d1', 'pm1', 'S1', 'Alfa', 'x', 'x'),
          ('d2', 'pm1', 'S2', 'Hadir', 'x', 'x');
        INSERT INTO nilai_penilaian (id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru, jenis, id_jenis, nama_penilaian, tanggal, bobot, nilai_maks, created_at, updated_at) VALUES
          ('p1', 'ta1', 'Ganjil', 'r7', 'mtk', 'g', 'Tugas', NULL, 'Tugas 1', '2026-07-13', 40, 100, 'x', 'x'),
          ('p2', 'ta1', 'Ganjil', 'r7', 'mtk', 'g', 'Tugas', 'jns-tugas', 'Tugas 2', '2026-07-14', 60, 50, 'x', 'x'),
          ('p3', 'ta1', 'Ganjil', 'r7', 'mtk', 'g', 'UTS', NULL, 'UTS', '2026-07-16', 100, 100, 'x', 'x');
        INSERT INTO nilai_siswa (id_nilai, id_penilaian, id_siswa, skor, created_at, updated_at) VALUES
          ('n1', 'p1', 'S1', 80, 'x', 'x'),
          ('n2', 'p2', 'S1', 40, 'x', 'x'),
          ('n3', 'p3', 'S1', 70, 'x', 'x'),
          ('n4', 'p2', 'S2', 50, 'x', 'x'),
          ('n5', 'p3', 'S2', 90, 'x', 'x');
    ";

    #[test]
    fn pengaturan_dan_rekap_nilai_akhir() {
        let (_dir, state) = state_uji();
        let connection = storage::database(&state.data_dir).expect("db");
        connection.execute_batch(SEED_SKENARIO).expect("seed");

        let awal = config(&state).expect("config");
        assert_eq!(awal["jenis"].as_array().expect("jenis").len(), 5);
        assert_eq!(awal["total_bobot"], json!(0));
        let tugas = awal["jenis"]
            .as_array()
            .expect("jenis")
            .iter()
            .find(|j| j["id_jenis"] == "jns-tugas")
            .cloned()
            .expect("tugas");
        assert_eq!(tugas["dipakai"], json!(2));
        assert_eq!(
            recap(&state, "ta1", "Ganjil", "r7", "mtk")
                .expect_err("bobot belum 100")
                .message,
            "Total bobot penilaian dan kehadiran belum 100%. Atur di tab Pengaturan Nilai."
        );

        assert_eq!(
            save_weights(
                &state,
                json!(20),
                vec![json!({ "id_jenis": "jns-tugas", "bobot": 30 })]
            )
            .expect_err("total 50")
            .message,
            "Total bobot harus 100%, sekarang 50%."
        );
        save_weights(
            &state,
            json!(20),
            vec![
                json!({ "id_jenis": "jns-tugas", "bobot": 30 }),
                json!({ "id_jenis": "jns-uts", "bobot": 30 }),
                json!({ "id_jenis": "jns-uas", "bobot": 20 }),
            ],
        )
        .expect("bobot");
        save_school_days(
            &state,
            json!({ "bawaan": [1, 2, 3, 4, 5], "unit": { "u1": [1, 2, 3, 4, 5, 6] } }),
        )
        .expect("hari sekolah");

        assert_eq!(
            save_type(&state, json!({ "id_jenis": "jns-uts", "nama": "UTS", "urutan": 4, "is_aktif": false }))
                .expect_err("berbobot").message,
            "Jenis yang masih berbobot tidak bisa dinonaktifkan. Pindahkan bobotnya ke jenis lain dulu."
        );
        assert_eq!(
            save_type(&state, json!({ "nama": "uts" }))
                .expect_err("kembar")
                .message,
            "Nama jenis sudah dipakai."
        );
        let proyek = save_type(&state, json!({ "nama": "Proyek", "urutan": 6 })).expect("proyek")
            ["id_jenis"]
            .as_str()
            .expect("id")
            .to_owned();
        assert_eq!(
            delete_type(&state, "jns-uh").expect_err("bawaan").message,
            "Jenis bawaan tidak bisa dihapus; nonaktifkan saja."
        );
        delete_type(&state, &proyek).expect("hapus proyek");

        let hasil = recap(&state, "ta1", "Ganjil", "r7", "mtk").expect("rekap");
        assert_eq!(
            hasil["catatan"],
            json!(["Matematika: belum ada penilaian UAS"])
        );
        assert_eq!(hasil["nilai_kosong"], json!(1));
        let baris = |id: &str| {
            hasil["siswa"]
                .as_array()
                .expect("siswa")
                .iter()
                .find(|s| s["id_siswa"] == id)
                .cloned()
                .expect("siswa")
        };
        let ani = baris("S1");
        assert_eq!(ani["kehadiran"]["hari_efektif"], json!(5));
        assert_eq!(ani["kehadiran"]["masuk"], json!(2));
        assert_eq!(ani["kehadiran"]["izin_sakit"], json!(1));
        assert_eq!(ani["kehadiran"]["persen"], json!(50.0));
        assert_eq!(
            ani["kehadiran"]["bolos"],
            json!([{ "tanggal": "2026-07-14", "mapel": ["IPA"] }])
        );
        assert_eq!(ani["nilai_akhir"], json!(69));
        let budi = baris("S2");
        assert_eq!(budi["kehadiran"]["hari_efektif"], json!(4));
        assert_eq!(budi["kehadiran"]["persen"], json!(100.0));
        assert_eq!(budi["nilai_akhir"], json!(81));
        assert_eq!(budi["kosong"], json!(1));
        let tugas_rekap = hasil["jenis"]
            .as_array()
            .expect("jenis")
            .iter()
            .find(|j| j["id_jenis"] == "jns-tugas")
            .expect("tugas");
        assert_eq!(tugas_rekap["total_bobot_penilaian"], json!(100));

        // Leger kehadiran memakai pengklasifikasi yang sama (keputusan E).
        let leger = super::super::attendance_ledger::get_ledger_preview(
            &state,
            "ta1",
            "Ganjil",
            Some("r7"),
        )
        .expect("leger");
        assert_eq!(leger["total_hari_efektif"], json!(4));
        let murid = |id: &str| {
            leger["students"]
                .as_array()
                .expect("students")
                .iter()
                .find(|s| s["id_siswa"] == id)
                .cloned()
                .expect("murid")
        };
        let ani = murid("S1");
        assert_eq!(
            (
                ani["total_hari_efektif"].clone(),
                ani["hadir"].clone(),
                ani["sakit"].clone(),
                ani["alfa"].clone(),
                ani["dispensasi"].clone(),
                ani["persen_kehadiran"].clone()
            ),
            (
                json!(5),
                json!(1),
                json!(1),
                json!(2),
                json!(1),
                json!(50.0)
            )
        );
        assert_eq!(murid("S2")["persen_kehadiran"], json!(100.0));
    }

    #[test]
    fn kursor_jenis_dilupakan_sekali_saja() {
        let dir = tempfile::tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("skema lokal");
        let connection = storage::database(dir.path()).expect("db");
        let ada = |c: &rusqlite::Connection| -> i64 {
            c.query_row(
                "SELECT COUNT(*) FROM desktop_sync_table_cursor WHERE table_name = 'nilai_jenis';",
                [],
                |row| row.get(0),
            )
            .expect("kursor")
        };
        let tulis = |c: &rusqlite::Connection| {
            c.execute(
                "INSERT OR REPLACE INTO desktop_sync_table_cursor (table_name, remote_revision, updated_at)
                 VALUES ('nilai_jenis', 7, unixepoch());",
                [],
            )
            .expect("tulis kursor");
        };
        // `initialize` sudah menjalankan pemulihan; kursor baru tidak disentuh lagi.
        tulis(&connection);
        pulihkan_tarikan_jenis(&connection).expect("pemulihan kedua");
        assert_eq!(ada(&connection), 1);
        // Perangkat lama tanpa penanda: kursornya dilupakan.
        connection
            .execute("DELETE FROM desktop_sync_cursor WHERE domain = 'pulih:nilai_jenis';", [])
            .expect("hapus penanda");
        pulihkan_tarikan_jenis(&connection).expect("pemulihan pertama");
        assert_eq!(ada(&connection), 0);
    }

    #[test]
    fn bahan_erapor_dari_rekap_n2() {
        let (_dir, state) = state_uji();
        let connection = storage::database(&state.data_dir).expect("db");
        connection.execute_batch(SEED_SKENARIO).expect("seed");
        connection
            .execute_batch(
                "UPDATE siswa_data SET nis = '1001', nisn = '0012345678' WHERE id_siswa = 'S1';
                 INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
                   VALUES ('g', 'G1', 'Budi Santoso', 'Guru', 1, 'GURU', 'Aktif');
                 INSERT INTO guru_data (id_guru, gelar, created_at, updated_at) VALUES ('g', 'S.Kom.', 'x', 'x');",
            )
            .expect("data tambahan");
        save_weights(
            &state,
            json!(0),
            vec![
                json!({ "id_jenis": "jns-tugas", "bobot": 50 }),
                json!({ "id_jenis": "jns-uts", "bobot": 50 }),
            ],
        )
        .expect("bobot");

        let data = erapor(&state, "ta1", "Ganjil", "r7").expect("erapor");
        assert_eq!(data["tahun_ajaran"], json!("2026/2027"));
        assert_eq!((data["rombel"].clone(), data["tingkat"].clone()), (json!("VII A"), json!(7)));
        let mapel = data["mapel"].as_array().expect("mapel");
        assert_eq!(mapel.len(), 1, "hanya mapel yang punya penilaian");
        assert_eq!(mapel[0]["kode_mapel"], json!("MTK"));
        assert_eq!(mapel[0]["guru"], json!("Budi Santoso, S.Kom."));
        assert_eq!(mapel[0]["penilaian"].as_array().expect("penilaian").len(), 3);
        assert_eq!(mapel[0]["skor"].as_array().expect("skor").len(), 5);
        let rekap = |id: &str| {
            mapel[0]["rekap"]
                .as_array()
                .expect("rekap")
                .iter()
                .find(|b| b["id_siswa"] == id)
                .cloned()
                .expect("siswa")
        };
        assert_eq!(rekap("S1")["nilai_akhir"], json!(75));
        assert_eq!(rekap("S1")["rata"]["jns-tugas"], json!(80.0));
        assert_eq!(rekap("S2")["nilai_akhir"], json!(75));
        let siswa = data["siswa"].as_array().expect("siswa");
        assert_eq!(siswa[0]["nisn"], json!("0012345678"));
        assert_eq!(siswa[1]["nisn"], json!(""));
        assert_eq!(
            erapor(&state, "ta1", "Ganjil", "tidak-ada").expect_err("rombel").message,
            "Rombel tidak ditemukan."
        );
    }

    #[test]
    fn konfigurasi_unit_dan_hitung_kurikulum_nasional_kembar() {
        let def = default_kktp_intervals();
        assert!(validate_kktp_intervals(&def).is_ok());
        assert!(validate_kktp_intervals(&[
            KktpInterval {
                min: 0,
                max: 59,
                label: "Perlu Bimbingan".to_owned()
            },
            KktpInterval {
                min: 60,
                max: 74,
                label: "Cukup".to_owned()
            },
            KktpInterval {
                min: 75,
                max: 89,
                label: "Baik".to_owned()
            },
            KktpInterval {
                min: 90,
                max: 100,
                label: "Sangat Baik".to_owned()
            },
        ])
        .is_ok());
        assert_eq!(
            validate_kktp_intervals(&[
                KktpInterval {
                    min: 0,
                    max: 50,
                    label: "Kurang".to_owned()
                },
                KktpInterval {
                    min: 51,
                    max: 100,
                    label: "Baik".to_owned()
                },
            ])
            .unwrap_err(),
            "Interval KKTP harus terdiri dari tepat 4 rentang."
        );
        assert_eq!(
            validate_kktp_intervals(&[
                KktpInterval {
                    min: 0,
                    max: 60,
                    label: "A".to_owned()
                },
                KktpInterval {
                    min: 62,
                    max: 75,
                    label: "B".to_owned()
                },
                KktpInterval {
                    min: 76,
                    max: 88,
                    label: "C".to_owned()
                },
                KktpInterval {
                    min: 89,
                    max: 100,
                    label: "D".to_owned()
                },
            ])
            .unwrap_err(),
            "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100."
        );
        assert_eq!(
            validate_kktp_intervals(&[
                KktpInterval {
                    min: 0,
                    max: 60,
                    label: "😀".repeat(41)
                },
                KktpInterval {
                    min: 61,
                    max: 75,
                    label: "B".to_owned()
                },
                KktpInterval {
                    min: 76,
                    max: 88,
                    label: "C".to_owned()
                },
                KktpInterval {
                    min: 89,
                    max: 100,
                    label: "D".to_owned()
                },
            ])
            .unwrap_err(),
            "Label interval KKTP wajib diisi (maksimal 40 karakter)."
        );
        assert_eq!(parse_kktp_intervals(Some("bukan json")), def);
        assert_eq!(predikat_kktp(0, &def), "Perlu Bimbingan");
        assert_eq!(predikat_kktp(60, &def), "Perlu Bimbingan");
        assert_eq!(predikat_kktp(61, &def), "Cukup");
        assert_eq!(predikat_kktp(75, &def), "Cukup");
        assert_eq!(predikat_kktp(76, &def), "Baik");
        assert_eq!(predikat_kktp(88, &def), "Baik");
        assert_eq!(predikat_kktp(89, &def), "Sangat Baik");
        assert_eq!(predikat_kktp(100, &def), "Sangat Baik");
        assert_eq!(predikat_kktp(-5, &def), "Perlu Bimbingan");
        assert_eq!(predikat_kktp(105, &def), "Sangat Baik");

        assert_eq!(id_config_unit(" u1 "), "cfg-u1");

        let rata_murni: PenilaianConfigDraft = serde_json::from_value(json!({
            "id_unit": "u1",
            "mode_hitung": "kurikulum_nasional",
            "kurikulum_mode_agregasi": "rata_murni",
            "bobot_lm": 60,
            "bobot_sts": 15,
            "bobot_sas": 25,
            "bobot_kehadiran": 0,
            "sertakan_sts": true,
            "kktp_ambang": 75,
            "kktp_intervals": def,
            "maks_karakter_deskripsi": 300,
            "tempat_terbit": " Bandung ",
            "tanggal_rapor_sts": "2024-02-29",
            "tanggal_rapor_akhir": "2026-12-19",
            "nama_kepsek": "Dr. Siti Aminah",
            "nip_kepsek": "198001012005012001"
        }))
        .expect("draft");
        let ok = validate_penilaian_config_draft(&rata_murni).expect("valid");
        assert_eq!(ok.izinkan_siswa_lihat_rapor, 0);
        assert_eq!(ok.tampil_qr_verifikasi, 1);
        assert_eq!(ok.tempat_terbit, "Bandung");

        let tanpa_sts: PenilaianConfigDraft = serde_json::from_value(json!({
            "id_unit": "u1",
            "mode_hitung": "kurikulum_nasional",
            "kurikulum_mode_agregasi": "bobot_rasio",
            "bobot_lm": 60,
            "bobot_sts": 15,
            "bobot_sas": 40,
            "bobot_kehadiran": 0,
            "sertakan_sts": false,
            "kktp_ambang": 75,
            "kktp_intervals": def,
            "maks_karakter_deskripsi": 300
        }))
        .expect("draft");
        assert!(validate_penilaian_config_draft(&tanpa_sts).is_ok());

        let salah_total: PenilaianConfigDraft = serde_json::from_value(json!({
            "id_unit": "u1",
            "mode_hitung": "kurikulum_nasional",
            "kurikulum_mode_agregasi": "bobot_rasio",
            "bobot_lm": 50,
            "bobot_sts": 15,
            "bobot_sas": 25,
            "bobot_kehadiran": 0,
            "sertakan_sts": true,
            "kktp_ambang": 75,
            "kktp_intervals": def,
            "maks_karakter_deskripsi": 300
        }))
        .expect("draft");
        assert_eq!(
            validate_penilaian_config_draft(&salah_total).unwrap_err(),
            "Total rasio bobot Kurikulum Nasional harus 100%, sekarang 90%."
        );

        let bobot = KurikulumBobot {
            lm: 60.0,
            sts: 15.0,
            sas: 25.0,
            kehadiran: 0.0,
        };
        assert_eq!(
            hitung_nilai_akhir_kurikulum_nasional("rata_murni", true, bobot, &[], None, None, None),
            None
        );
        assert_eq!(
            hitung_nilai_akhir_kurikulum_nasional(
                "rata_murni",
                false,
                bobot,
                &[80.0],
                Some(50.0),
                Some(81.0),
                Some(100.0)
            ),
            Some(81)
        );
        assert_eq!(
            hitung_nilai_akhir_kurikulum_nasional(
                "bobot_rasio",
                true,
                bobot,
                &[80.0, 90.0],
                Some(70.0),
                Some(90.0),
                None
            ),
            Some(84)
        );
        assert_eq!(
            hitung_nilai_akhir_kurikulum_nasional(
                "bobot_rasio",
                true,
                bobot,
                &[80.0],
                None,
                Some(97.0),
                None
            ),
            Some(85)
        );
    }

    #[test]
    fn simpan_konfigurasi_unit_dan_outbox() {
        let (_dir, state) = state_uji();
        let connection = storage::database(&state.data_dir).expect("db");
        connection.execute_batch(SEED_SKENARIO).expect("seed");
        connection
            .execute("UPDATE akademik_unit SET jenjang = 'SMP' WHERE id_unit = 'u1';", [])
            .expect("jenjang");

        let gagal_unit = save_unit_config(
            &state,
            json!({
                "id_unit": "tidak-ada",
                "mode_hitung": "bobot_internal",
                "kurikulum_mode_agregasi": "rata_murni",
                "bobot_lm": 60,
                "bobot_sts": 15,
                "bobot_sas": 25,
                "bobot_kehadiran": 0,
                "sertakan_sts": true,
                "kktp_ambang": 75,
                "kktp_intervals": default_kktp_intervals(),
                "maks_karakter_deskripsi": 300
            }),
        )
        .expect_err("unit tidak ada");
        assert_eq!(gagal_unit.message, "Unit tidak ditemukan.");

        let saved = save_unit_config(
            &state,
            json!({
                "id_unit": "u1",
                "mode_hitung": "kurikulum_nasional",
                "kurikulum_mode_agregasi": "bobot_rasio",
                "bobot_lm": 60,
                "bobot_sts": 15,
                "bobot_sas": 25,
                "bobot_kehadiran": 0,
                "sertakan_sts": true,
                "kktp_ambang": 78,
                "kktp_intervals": default_kktp_intervals(),
                "maks_karakter_deskripsi": 350,
                "tempat_terbit": "Bandung",
                "tanggal_rapor_sts": "2026-10-10",
                "tanggal_rapor_akhir": "2026-12-19",
                "nama_kepsek": "Dr. Siti Aminah",
                "nip_kepsek": "198001012005012001",
                "izinkan_siswa_lihat_rapor": false,
                "tampil_qr_verifikasi": true
            }),
        )
        .expect("simpan");
        assert_eq!(saved["id_config"], json!("cfg-u1"));

        let cfg = config(&state).expect("config");
        assert_eq!(cfg["unit"][0]["jenjang"], json!("SMP"));
        assert_eq!(cfg["unit_configs"][0]["kktp_ambang"], json!(78));
        assert_eq!(cfg["unit_configs"][0]["tempat_terbit"], json!("Bandung"));

        let outbox_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox
                 WHERE domain = 'grade-config' AND operation = 'save' AND entity_key = 'cfg-u1';",
                [],
                |row| row.get(0),
            )
            .expect("outbox");
        assert_eq!(outbox_count, 1);

        assert!(cloud_penilaian_config_values(&saved["config"], "cfg-u1").is_some());
        let mut invalid_payload = saved["config"].clone();
        invalid_payload["mode_hitung"] = json!("asal");
        assert!(cloud_penilaian_config_values(&invalid_payload, "cfg-u1").is_none());
    }
}
