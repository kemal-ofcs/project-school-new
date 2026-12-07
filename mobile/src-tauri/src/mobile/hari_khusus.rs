// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/hari_khusus.rs`.

//! Aturan murni & penyimpanan Hari Khusus (Mode Ujian & Jam Pulang Cepat) serta
//! sakelar Kunci Jadwal KBM.
//!
//! Cerminan 1:1 dari `web-desktop/src/lib/validations/hari-khusus.ts`.
//! Kedua sisi diuji dengan vektor kembar `hari-khusus.vektor.json`.

use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::config::MobileState;
use super::hr_kinerja::{self, RentangTanpaKbm};
use super::hris;
use super::models::CommandError;
use super::storage;
use super::sync;
use super::time_policy;

fn db_error(err: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", format!("Kesalahan database lokal: {err}"))
}

pub const KUNCI_HARI_KHUSUS: &str = "kalender_hari_khusus";
pub const KUNCI_KBM_KUNCI_JADWAL: &str = "kbm_kunci_jadwal";
pub const MAKS_HARI_KHUSUS: usize = 50;
pub const MAKS_HARI_PER_RENTANG: i64 = 60;
pub const MAKS_NAMA_HARI_KHUSUS: usize = 80;
pub const MAKS_JAM_KE_HARI_KHUSUS: i64 = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HariKhususItem {
    pub id: String,
    pub nama: String,
    pub tanggal_mulai: String,
    pub tanggal_selesai: String,
    pub mode_kbm: String,
    pub maks_jam_ke: Option<i64>,
    pub jam_pulang_khusus: Option<String>,
    pub target_pulang: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HasilModeUjian {
    pub aktif: bool,
    pub nama: Option<String>,
    pub maks_jam_ke: Option<i64>,
}

fn jam_hhmm_valid(raw: &str) -> bool {
    let Some((j, m)) = raw.split_once(':') else {
        return false;
    };
    if j.len() != 2 || m.len() != 2 {
        return false;
    }
    let Ok(jam) = j.parse::<u8>() else {
        return false;
    };
    let Ok(menit) = m.parse::<u8>() else {
        return false;
    };
    jam <= 23 && menit <= 59
}

/// Validasi ketat daftar hari khusus. Cermin `validasiDaftarHariKhusus` di `hari-khusus.ts`.
pub fn validasi_daftar_hari_khusus(raw: &Value) -> Result<Vec<HariKhususItem>, String> {
    let Some(arr) = raw.as_array() else {
        return Err("Daftar hari khusus harus berupa array.".into());
    };
    if arr.len() > MAKS_HARI_KHUSUS {
        return Err(format!(
            "Daftar hari khusus paling banyak {MAKS_HARI_KHUSUS} rentang."
        ));
    }

    let mut hasil: Vec<HariKhususItem> = Vec::with_capacity(arr.len());
    let mut id_terpakai: HashSet<String> = HashSet::new();

    for (idx, item) in arr.iter().enumerate() {
        let Some(obj) = item.as_object() else {
            return Err(format!(
                "Item hari khusus ke-{} harus berupa objek.",
                idx + 1
            ));
        };

        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if id.is_empty() || id.chars().count() > MAKS_NAMA_HARI_KHUSUS {
            return Err(format!(
                "ID hari khusus ke-{} wajib diisi (maks {MAKS_NAMA_HARI_KHUSUS} karakter).",
                idx + 1
            ));
        }
        if !id_terpakai.insert(id.clone()) {
            return Err(format!("ID hari khusus \"{id}\" duplikat."));
        }

        let nama = obj
            .get("nama")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if nama.is_empty() || nama.chars().count() > MAKS_NAMA_HARI_KHUSUS {
            return Err(format!(
                "Nama hari khusus ke-{} wajib diisi (1-{MAKS_NAMA_HARI_KHUSUS} karakter).",
                idx + 1
            ));
        }

        let tanggal_mulai = obj
            .get("tanggal_mulai")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let tanggal_selesai = obj
            .get("tanggal_selesai")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();

        if !time_policy::is_calendar_date(&tanggal_mulai)
            || !time_policy::is_calendar_date(&tanggal_selesai)
        {
            return Err(format!(
                "Tanggal pada \"{nama}\" harus berformat YYYY-MM-DD yang valid."
            ));
        }
        let selisih = time_policy::days_between(&tanggal_mulai, &tanggal_selesai)?;
        if selisih < 0 {
            return Err(format!(
                "Tanggal selesai pada \"{nama}\" tidak boleh lebih awal dari tanggal mulai."
            ));
        }
        if selisih + 1 > MAKS_HARI_PER_RENTANG {
            return Err(format!(
                "Rentang \"{nama}\" paling lama {MAKS_HARI_PER_RENTANG} hari."
            ));
        }

        let mode_kbm = obj
            .get("mode_kbm")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        if mode_kbm != "ujian" && mode_kbm != "reguler" {
            return Err(format!(
                "Mode KBM pada \"{nama}\" tidak dikenal (wajib \"ujian\" atau \"reguler\")."
            ));
        }

        let target_pulang = obj
            .get("target_pulang")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        if target_pulang != "semua" && target_pulang != "siswa" && target_pulang != "pegawai" {
            return Err(format!(
                "Target pulang pada \"{nama}\" tidak dikenal (wajib \"semua\", \"siswa\", atau \"pegawai\")."
            ));
        }

        let maks_jam_ke = match obj.get("maks_jam_ke") {
            None | Some(Value::Null) => None,
            Some(v) => {
                let Some(n) = v.as_i64() else {
                    return Err(format!(
                        "Batas maksimal jam ke pada \"{nama}\" harus bilangan bulat 1-{MAKS_JAM_KE_HARI_KHUSUS}."
                    ));
                };
                if v.as_f64().is_some_and(|f| f.fract() != 0.0)
                    || !(1..=MAKS_JAM_KE_HARI_KHUSUS).contains(&n)
                {
                    return Err(format!(
                        "Batas maksimal jam ke pada \"{nama}\" harus bilangan bulat 1-{MAKS_JAM_KE_HARI_KHUSUS}."
                    ));
                }
                Some(n)
            }
        };

        let jam_pulang_khusus = match obj.get("jam_pulang_khusus") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => {
                let trimmed = s.trim();
                if trimmed.is_empty() {
                    None
                } else if !jam_hhmm_valid(trimmed) {
                    return Err(format!(
                        "Jam pulang khusus pada \"{nama}\" harus berformat HH:MM (00:00-23:59)."
                    ));
                } else {
                    Some(trimmed.to_string())
                }
            }
            Some(_) => {
                return Err(format!(
                    "Jam pulang khusus pada \"{nama}\" harus berupa teks HH:MM."
                ));
            }
        };

        if mode_kbm == "reguler" && jam_pulang_khusus.is_none() {
            return Err(format!(
                "Hari khusus \"{nama}\" tidak memiliki efek (mode reguler tanpa jam pulang khusus)."
            ));
        }

        hasil.push(HariKhususItem {
            id,
            nama,
            tanggal_mulai,
            tanggal_selesai,
            mode_kbm: mode_kbm.to_string(),
            maks_jam_ke: if mode_kbm == "ujian" {
                maks_jam_ke
            } else {
                None
            },
            jam_pulang_khusus,
            target_pulang: target_pulang.to_string(),
        });
    }

    for i in 0..hasil.len() {
        for j in (i + 1)..hasil.len() {
            let a = &hasil[i];
            let b = &hasil[j];
            let tumpang_tindih =
                a.tanggal_mulai <= b.tanggal_selesai && b.tanggal_mulai <= a.tanggal_selesai;
            if tumpang_tindih && a.mode_kbm != b.mode_kbm {
                return Err(format!(
                    "Rentang \"{}\" ({}) bertabrakan tanggal dengan \"{}\" ({}).",
                    a.nama, a.mode_kbm, b.nama, b.mode_kbm
                ));
            }
        }
    }

    Ok(hasil)
}

/// Parse aman JSON `kalender_hari_khusus` dari `setting_gex_system`.
pub fn parse_daftar_hari_khusus(raw: Option<&str>) -> Vec<HariKhususItem> {
    let Some(teks) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let Ok(parsed) = serde_json::from_str::<Value>(teks) else {
        return Vec::new();
    };
    validasi_daftar_hari_khusus(&parsed).unwrap_or_default()
}

/// Parse aman nilai `kbm_kunci_jadwal`. Bawaan MATI (`false`).
pub fn parse_kbm_kunci_jadwal(raw: Option<&str>) -> bool {
    raw.map(str::trim) == Some("1")
}

/// Cari apakah `tanggal` masuk masa ujian (`mode_kbm == "ujian"` atau
/// `hr_kinerja_tanpa_kbm` lama).
pub fn cari_mode_ujian_tanggal(
    tanggal: &str,
    daftar_hari_khusus: &[HariKhususItem],
    tanpa_kbm_lama: &[RentangTanpaKbm],
) -> HasilModeUjian {
    let tgl = tanggal.trim();
    let cocok: Vec<&HariKhususItem> = daftar_hari_khusus
        .iter()
        .filter(|item| {
            item.mode_kbm == "ujian"
                && item.tanggal_mulai.as_str() <= tgl
                && tgl <= item.tanggal_selesai.as_str()
        })
        .collect();

    if !cocok.is_empty() {
        let mut maks_jam_ke: Option<i64> = None;
        for item in &cocok {
            if let Some(m) = item.maks_jam_ke {
                maks_jam_ke = Some(match maks_jam_ke {
                    Some(prev) => prev.min(m),
                    None => m,
                });
            }
        }
        return HasilModeUjian {
            aktif: true,
            nama: Some(cocok[0].nama.clone()),
            maks_jam_ke,
        };
    }

    if let Some(lama) = tanpa_kbm_lama
        .iter()
        .find(|r| r.mulai.as_str() <= tgl && tgl <= r.selesai.as_str())
    {
        let nama = if lama.nama.trim().is_empty() {
            "Tanpa KBM".to_string()
        } else {
            lama.nama.clone()
        };
        return HasilModeUjian {
            aktif: true,
            nama: Some(nama),
            maks_jam_ke: None,
        };
    }

    HasilModeUjian {
        aktif: false,
        nama: None,
        maks_jam_ke: None,
    }
}

/// Cari jam pulang khusus paling awal pada `tanggal` yang berlaku untuk personil.
pub fn cari_jam_pulang_khusus_tanggal(
    tanggal: &str,
    adalah_siswa: bool,
    daftar_hari_khusus: &[HariKhususItem],
) -> Option<String> {
    let tgl = tanggal.trim();
    let mut paling_awal: Option<String> = None;
    for item in daftar_hari_khusus {
        if item.tanggal_mulai.as_str() > tgl || tgl > item.tanggal_selesai.as_str() {
            continue;
        }
        let Some(ref jam) = item.jam_pulang_khusus else {
            continue;
        };
        let cocok_target = item.target_pulang == "semua"
            || (adalah_siswa && item.target_pulang == "siswa")
            || (!adalah_siswa && item.target_pulang == "pegawai");
        if !cocok_target {
            continue;
        }
        if paling_awal
            .as_ref()
            .is_none_or(|prev| jam.as_str() < prev.as_str())
        {
            paling_awal = Some(jam.clone());
        }
    }
    paling_awal
}

/// Gabungkan `hr_kinerja_tanpa_kbm` lama dengan rentang `mode_kbm == "ujian"`
/// dari `kalender_hari_khusus` untuk perhitungan penilaian kinerja HR.
pub fn gabung_tanpa_kbm_dengan_hari_khusus(
    tanpa_kbm_lama: &[RentangTanpaKbm],
    daftar_hari_khusus: &[HariKhususItem],
) -> Vec<RentangTanpaKbm> {
    let mut gabung = tanpa_kbm_lama.to_vec();
    for item in daftar_hari_khusus {
        if item.mode_kbm == "ujian" {
            gabung.push(RentangTanpaKbm {
                mulai: item.tanggal_mulai.clone(),
                selesai: item.tanggal_selesai.clone(),
                nama: item.nama.clone(),
            });
        }
    }
    gabung
}

fn baca_setting_nilai(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn baca_daftar_hari_khusus(conn: &Connection) -> Vec<HariKhususItem> {
    let raw = baca_setting_nilai(conn, KUNCI_HARI_KHUSUS);
    parse_daftar_hari_khusus(raw.as_deref())
}

pub fn baca_kbm_kunci_jadwal(conn: &Connection) -> bool {
    let raw = baca_setting_nilai(conn, KUNCI_KBM_KUNCI_JADWAL);
    parse_kbm_kunci_jadwal(raw.as_deref())
}

pub fn baca_tanpa_kbm_lama(conn: &Connection) -> Vec<RentangTanpaKbm> {
    let raw = baca_setting_nilai(conn, hr_kinerja::KUNCI_TANPA_KBM);
    hr_kinerja::parse_tanpa_kbm(raw.as_deref())
}

/// Predikat kanonik penentuan personil siswa di DB lokal.
pub fn cek_personil_siswa(conn: &Connection, id_personil: &str) -> bool {
    conn.query_row(
        "SELECT EXISTS(
           SELECT 1 FROM master_data m
           WHERE m.id_unik = ?1
             AND (
               LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa'
               OR EXISTS (SELECT 1 FROM siswa_data s WHERE s.id_siswa = m.id_unik)
             )
         );",
        params![id_personil],
        |row| row.get::<_, i64>(0),
    )
    .unwrap_or(0)
        == 1
}

pub fn get_special_days(state: &MobileState) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let items = baca_daftar_hari_khusus(&connection);
    Ok(json!({ "items": items }))
}

pub fn save_special_days(state: &MobileState, items: Value) -> Result<Value, CommandError> {
    let valid = validasi_daftar_hari_khusus(&items)
        .map_err(|msg| CommandError::new("VALIDATION_ERROR", msg))?;
    let serialized = serde_json::to_string(&valid).map_err(|_| CommandError::internal())?;
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let tx = connection.transaction().map_err(db_error)?;
    hris::tulis_setting(&tx, &client_id, KUNCI_HARI_KHUSUS, &serialized)?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "items": valid }))
}

pub fn save_kbm_schedule_lock(state: &MobileState, aktif: bool) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let tx = connection.transaction().map_err(db_error)?;
    hris::tulis_setting(
        &tx,
        &client_id,
        KUNCI_KBM_KUNCI_JADWAL,
        if aktif { "1" } else { "0" },
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "kunciJadwalAktif": aktif }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vektor_json() -> Value {
        serde_json::from_str(include_str!(
            "../../../src/lib/validations/hari-khusus.vektor.json"
        ))
        .expect("vektor hari-khusus valid")
    }

    #[test]
    fn vektor_kembar_hari_khusus() {
        let v = vektor_json();
        let sukses = validasi_daftar_hari_khusus(&v["validasi_sukses"]).expect("validasi sukses");
        assert_eq!(sukses.len(), 2);

        for kasus in v["validasi_gagal"].as_array().expect("validasi_gagal") {
            let nama = kasus["nama"].as_str().unwrap_or("");
            let res = validasi_daftar_hari_khusus(&kasus["items"]);
            assert!(res.is_err(), "seharusnya ditolak: {nama}");
        }

        for kasus in v["mode_ujian_kasus"].as_array().expect("mode_ujian_kasus") {
            let nama = kasus["nama"].as_str().unwrap_or("");
            let tanggal = kasus["tanggal"].as_str().unwrap_or("");
            let daftar: Vec<HariKhususItem> =
                serde_json::from_value(kasus["daftar"].clone()).expect("daftar");
            let lama: Vec<RentangTanpaKbm> =
                serde_json::from_value(kasus["tanpa_kbm_lama"].clone()).expect("tanpa_kbm_lama");
            let expected: HasilModeUjian =
                serde_json::from_value(kasus["hasil"].clone()).expect("hasil");
            let actual = cari_mode_ujian_tanggal(tanggal, &daftar, &lama);
            assert_eq!(actual, expected, "gagal mode ujian: {nama}");
        }

        for kasus in v["jam_pulang_kasus"].as_array().expect("jam_pulang_kasus") {
            let nama = kasus["nama"].as_str().unwrap_or("");
            let tanggal = kasus["tanggal"].as_str().unwrap_or("");
            let daftar: Vec<HariKhususItem> =
                serde_json::from_value(kasus["daftar"].clone()).expect("daftar");
            let exp_siswa = kasus["hasil_siswa"].as_str().map(str::to_string);
            let exp_pegawai = kasus["hasil_pegawai"].as_str().map(str::to_string);
            assert_eq!(
                cari_jam_pulang_khusus_tanggal(tanggal, true, &daftar),
                exp_siswa,
                "gagal pulang siswa: {nama}"
            );
            assert_eq!(
                cari_jam_pulang_khusus_tanggal(tanggal, false, &daftar),
                exp_pegawai,
                "gagal pulang pegawai: {nama}"
            );
        }
    }

    #[test]
    fn parse_aman_dan_gabung_tanpa_kbm() {
        assert!(parse_daftar_hari_khusus(None).is_empty());
        assert!(parse_daftar_hari_khusus(Some("{rusak}")).is_empty());
        assert!(!parse_kbm_kunci_jadwal(None));
        assert!(!parse_kbm_kunci_jadwal(Some("0")));
        assert!(parse_kbm_kunci_jadwal(Some("1")));

        let v = vektor_json();
        let daftar = validasi_daftar_hari_khusus(&v["validasi_sukses"]).expect("daftar");
        let lama = vec![RentangTanpaKbm {
            mulai: "2026-11-01".into(),
            selesai: "2026-11-02".into(),
            nama: "Lama".into(),
        }];
        let gabung = gabung_tanpa_kbm_dengan_hari_khusus(&lama, &daftar);
        assert_eq!(gabung.len(), 2);
        assert_eq!(gabung[1].nama, "PAS Ganjil");
    }
}
