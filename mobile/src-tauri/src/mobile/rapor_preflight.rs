// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/rapor_preflight.rs`.

//! Engine Pra-Validasi (Pre-flight Check) Rapor & Ekspor e-Rapor (Fase 3A, FR-25),
//! cermin `src/lib/validations/rapor-preflight.ts`.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PreflightMode {
    Pembekuan,
    Ekspor,
}

#[derive(Debug, Clone, Serialize)]
pub struct PreflightItem {
    pub kode: String,
    pub pesan: String,
    pub jumlah: usize,
    pub detail: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct HasilPreflightRapor {
    pub lolos: bool,
    pub errors: Vec<PreflightItem>,
    pub warnings: Vec<PreflightItem>,
}

pub struct PreflightSiswa {
    pub id_siswa: String,
    pub nama_lengkap: String,
    pub nisn: Option<String>,
}

pub struct PreflightNilaiSiswa {
    pub id_mapel: String,
    pub id_siswa: String,
    pub nilai_akhir: Option<f64>,
}

pub struct PreflightDeskripsi {
    pub id_mapel: String,
    pub id_siswa: String,
    pub deskripsi_tertinggi: Option<String>,
    pub deskripsi_terendah: Option<String>,
}

pub struct PreflightRaporInput {
    pub mode: PreflightMode,
    pub jenjang: Option<String>,
    pub semester: String,
    pub maks_karakter_deskripsi: usize,
    pub siswa: Vec<PreflightSiswa>,
    pub mapel_wajib_ids: Vec<String>,
    pub nilai_siswa: Vec<PreflightNilaiSiswa>,
    pub deskripsi: Vec<PreflightDeskripsi>,
    pub leger_kehadiran_tersedia: bool,
    pub keputusan_siswa_ids: Vec<String>,
    pub ekskul_siswa_ids: Vec<String>,
    pub catatan_wali_terisi_ids: Vec<String>,
    pub total_tp_aktif: usize,
    pub total_tp_formatif_terisi: usize,
    pub mapel_tanpa_sts_sas: Vec<String>,
    pub nama_tahun: Option<String>,
    pub mapel_belum_mapping_dapodik: Vec<String>,
}

fn is_nisn_valid(raw: Option<&str>) -> bool {
    let bersih = raw.unwrap_or("").trim();
    bersih.chars().count() == 10 && bersih.chars().all(|c| c.is_ascii_digit())
}

/// Cermin `validasiPreflightRapor` di `src/lib/validations/rapor-preflight.ts`.
pub fn validasi_preflight_rapor(input: &PreflightRaporInput) -> HasilPreflightRapor {
    let mut errors: Vec<PreflightItem> = Vec::new();
    let mut warnings: Vec<PreflightItem> = Vec::new();

    let jenjang_bersih = input.jenjang.as_deref().unwrap_or("").trim();
    if jenjang_bersih.is_empty() {
        errors.push(PreflightItem {
            kode: "JENJANG_BELUM_DIATUR".to_owned(),
            pesan: "Jenjang unit pendidikan belum diatur. Lengkapi jenjang unit di menu Akademik.".to_owned(),
            jumlah: 1,
            detail: vec![],
        });
    }

    let nisn_invalid: Vec<&PreflightSiswa> = input
        .siswa
        .iter()
        .filter(|s| !is_nisn_valid(s.nisn.as_deref()))
        .collect();
    if !nisn_invalid.is_empty() {
        errors.push(PreflightItem {
            kode: "NISN_TIDAK_VALID".to_owned(),
            pesan: format!(
                "{} siswa memiliki NISN kosong atau bukan 10 digit angka.",
                nisn_invalid.len()
            ),
            jumlah: nisn_invalid.len(),
            detail: nisn_invalid
                .iter()
                .take(10)
                .map(|s| s.nama_lengkap.clone())
                .collect(),
        });
    }

    let nilai_luar_rentang: Vec<&PreflightNilaiSiswa> = input
        .nilai_siswa
        .iter()
        .filter(|n| {
            n.nilai_akhir
                .map(|v| !v.is_finite() || v < 0.0 || v > 100.0)
                .unwrap_or(false)
        })
        .collect();
    if !nilai_luar_rentang.is_empty() {
        errors.push(PreflightItem {
            kode: "NILAI_DI_LUAR_RENTANG".to_owned(),
            pesan: format!(
                "{} nilai akhir berada di luar rentang 0-100.",
                nilai_luar_rentang.len()
            ),
            jumlah: nilai_luar_rentang.len(),
            detail: nilai_luar_rentang
                .iter()
                .take(10)
                .map(|n| format!("{}:{}", n.id_mapel, n.id_siswa))
                .collect(),
        });
    }

    let mut nilai_terisi_set: HashSet<(&str, &str)> = HashSet::new();
    for n in &input.nilai_siswa {
        if n.nilai_akhir.is_some() {
            nilai_terisi_set.insert((n.id_mapel.as_str(), n.id_siswa.as_str()));
        }
    }
    let mut mapel_wajib_kosong: Vec<String> = Vec::new();
    for id_mapel in &input.mapel_wajib_ids {
        for s in &input.siswa {
            if !nilai_terisi_set.contains(&(id_mapel.as_str(), s.id_siswa.as_str())) {
                mapel_wajib_kosong.push(format!("{id_mapel}:{}", s.nama_lengkap));
            }
        }
    }
    if !mapel_wajib_kosong.is_empty() {
        errors.push(PreflightItem {
            kode: "NILAI_MAPEL_WAJIB_KOSONG".to_owned(),
            pesan: format!(
                "{} pasangan siswa dan mapel wajib belum memiliki nilai akhir.",
                mapel_wajib_kosong.len()
            ),
            jumlah: mapel_wajib_kosong.len(),
            detail: mapel_wajib_kosong.into_iter().take(10).collect(),
        });
    }

    let batas_karakter = input.maks_karakter_deskripsi.max(1);
    let mut deskripsi_panjang: Vec<String> = Vec::new();
    for d in &input.deskripsi {
        let p1 = d
            .deskripsi_tertinggi
            .as_deref()
            .unwrap_or("")
            .chars()
            .count();
        let p2 = d
            .deskripsi_terendah
            .as_deref()
            .unwrap_or("")
            .chars()
            .count();
        if p1 > batas_karakter || p2 > batas_karakter {
            deskripsi_panjang.push(format!("{}:{}", d.id_mapel, d.id_siswa));
        }
    }
    if !deskripsi_panjang.is_empty() {
        errors.push(PreflightItem {
            kode: "DESKRIPSI_MELEBIHI_BATAS".to_owned(),
            pesan: format!(
                "{} deskripsi capaian melebihi batas {} karakter.",
                deskripsi_panjang.len(),
                batas_karakter
            ),
            jumlah: deskripsi_panjang.len(),
            detail: deskripsi_panjang.into_iter().take(10).collect(),
        });
    }

    if input.mode == PreflightMode::Pembekuan && !input.leger_kehadiran_tersedia {
        errors.push(PreflightItem {
            kode: "LEGER_KEHADIRAN_BELUM_BEKU".to_owned(),
            pesan: "Leger Kehadiran beku belum tersedia. Bekukan kehadiran di /leger-kehadiran terlebih dahulu.".to_owned(),
            jumlah: 1,
            detail: vec![],
        });
    }

    if input.mode == PreflightMode::Pembekuan && input.semester == "Genap" {
        let kep_set: HashSet<&str> = input
            .keputusan_siswa_ids
            .iter()
            .map(String::as_str)
            .collect();
        let belum_keputusan: Vec<&PreflightSiswa> = input
            .siswa
            .iter()
            .filter(|s| !kep_set.contains(s.id_siswa.as_str()))
            .collect();
        if !belum_keputusan.is_empty() {
            errors.push(PreflightItem {
                kode: "KEPUTUSAN_GENAP_KOSONG".to_owned(),
                pesan: format!(
                    "{} siswa belum memiliki keputusan kenaikan kelas/kelulusan semester Genap.",
                    belum_keputusan.len()
                ),
                jumlah: belum_keputusan.len(),
                detail: belum_keputusan
                    .iter()
                    .take(10)
                    .map(|s| s.nama_lengkap.clone())
                    .collect(),
            });
        }
    }

    // Peringatan
    let ekskul_set: HashSet<&str> = input.ekskul_siswa_ids.iter().map(String::as_str).collect();
    let tanpa_ekskul: Vec<&PreflightSiswa> = input
        .siswa
        .iter()
        .filter(|s| !ekskul_set.contains(s.id_siswa.as_str()))
        .collect();
    if !tanpa_ekskul.is_empty() {
        warnings.push(PreflightItem {
            kode: "EKSKUL_KOSONG".to_owned(),
            pesan: format!(
                "{} siswa belum memiliki nilai ekstrakurikuler.",
                tanpa_ekskul.len()
            ),
            jumlah: tanpa_ekskul.len(),
            detail: tanpa_ekskul
                .iter()
                .take(10)
                .map(|s| s.nama_lengkap.clone())
                .collect(),
        });
    }

    let catatan_set: HashSet<&str> = input
        .catatan_wali_terisi_ids
        .iter()
        .map(String::as_str)
        .collect();
    let tanpa_catatan: Vec<&PreflightSiswa> = input
        .siswa
        .iter()
        .filter(|s| !catatan_set.contains(s.id_siswa.as_str()))
        .collect();
    if !tanpa_catatan.is_empty() {
        warnings.push(PreflightItem {
            kode: "CATATAN_WALI_KOSONG".to_owned(),
            pesan: format!(
                "{} siswa belum memiliki catatan wali kelas.",
                tanpa_catatan.len()
            ),
            jumlah: tanpa_catatan.len(),
            detail: tanpa_catatan
                .iter()
                .take(10)
                .map(|s| s.nama_lengkap.clone())
                .collect(),
        });
    }

    if input.total_tp_aktif > 0 && input.total_tp_formatif_terisi < input.total_tp_aktif {
        let kurang = input.total_tp_aktif - input.total_tp_formatif_terisi;
        warnings.push(PreflightItem {
            kode: "FORMATIF_TP_BELUM_DINILAI".to_owned(),
            pesan: format!("{kurang} TP aktif belum memiliki ceklis penilaian formatif."),
            jumlah: kurang,
            detail: vec![],
        });
    }

    if !input.mapel_tanpa_sts_sas.is_empty() {
        warnings.push(PreflightItem {
            kode: "MAPEL_TANPA_STS_SAS".to_owned(),
            pesan: format!(
                "{} mata pelajaran belum memiliki komponen STS atau SAS.",
                input.mapel_tanpa_sts_sas.len()
            ),
            jumlah: input.mapel_tanpa_sts_sas.len(),
            detail: input.mapel_tanpa_sts_sas.iter().take(10).cloned().collect(),
        });
    }

    if !input.mapel_belum_mapping_dapodik.is_empty() {
        warnings.push(PreflightItem {
            kode: "MAPEL_BELUM_MAPPING_DAPODIK".to_owned(),
            pesan: format!(
                "{} mata pelajaran belum memiliki kode atau nama baku Dapodik.",
                input.mapel_belum_mapping_dapodik.len()
            ),
            jumlah: input.mapel_belum_mapping_dapodik.len(),
            detail: input
                .mapel_belum_mapping_dapodik
                .iter()
                .take(10)
                .cloned()
                .collect(),
        });
    }

    if let Some(ref nama_tahun) = input.nama_tahun {
        let chars: Vec<char> = nama_tahun.trim().chars().collect();
        let has_year4 = chars
            .windows(4)
            .any(|w| w.iter().all(|c| c.is_ascii_digit()));
        if !has_year4 {
            warnings.push(PreflightItem {
                kode: "SEMESTER_ID_TIDAK_TERDETEKSI".to_owned(),
                pesan: "Format tahun ajaran belum memuat 4 digit tahun awal sehingga Semester ID Dapodik tidak dapat diturunkan.".to_owned(),
                jumlah: 1,
                detail: vec![nama_tahun.clone()],
            });
        }
    }

    HasilPreflightRapor {
        lolos: errors.is_empty(),
        errors,
        warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_input() -> PreflightRaporInput {
        PreflightRaporInput {
            mode: PreflightMode::Pembekuan,
            jenjang: Some("SD".to_owned()),
            semester: "Ganjil".to_owned(),
            nama_tahun: Some("2026/2027".to_owned()),
            mapel_belum_mapping_dapodik: vec![],
            maks_karakter_deskripsi: 300,
            siswa: vec![
                PreflightSiswa {
                    id_siswa: "s1".to_owned(),
                    nama_lengkap: "Ani".to_owned(),
                    nisn: Some("0123456789".to_owned()),
                },
                PreflightSiswa {
                    id_siswa: "s2".to_owned(),
                    nama_lengkap: "Budi".to_owned(),
                    nisn: Some("9876543210".to_owned()),
                },
            ],
            mapel_wajib_ids: vec!["m1".to_owned()],
            nilai_siswa: vec![
                PreflightNilaiSiswa {
                    id_mapel: "m1".to_owned(),
                    id_siswa: "s1".to_owned(),
                    nilai_akhir: Some(85.0),
                },
                PreflightNilaiSiswa {
                    id_mapel: "m1".to_owned(),
                    id_siswa: "s2".to_owned(),
                    nilai_akhir: Some(90.0),
                },
            ],
            deskripsi: vec![PreflightDeskripsi {
                id_mapel: "m1".to_owned(),
                id_siswa: "s1".to_owned(),
                deskripsi_tertinggi: Some("Menguasai operasi hitung.".to_owned()),
                deskripsi_terendah: Some("Perlu penguatan pecahan.".to_owned()),
            }],
            leger_kehadiran_tersedia: true,
            keputusan_siswa_ids: vec![],
            ekskul_siswa_ids: vec!["s1".to_owned(), "s2".to_owned()],
            catatan_wali_terisi_ids: vec!["s1".to_owned(), "s2".to_owned()],
            total_tp_aktif: 2,
            total_tp_formatif_terisi: 2,
            mapel_tanpa_sts_sas: vec![],
        }
    }

    #[test]
    fn vektor_kembar_preflight_rapor() {
        // Vektor 1: lolos bersih
        let r1 = validasi_preflight_rapor(&base_input());
        assert!(r1.lolos);
        assert!(r1.errors.is_empty());
        assert!(r1.warnings.is_empty());

        // Vektor 2: jenjang belum diatur
        let mut i2 = base_input();
        i2.jenjang = Some("  ".to_owned());
        let r2 = validasi_preflight_rapor(&i2);
        assert!(!r2.lolos);
        assert!(r2.errors.iter().any(|e| e.kode == "JENJANG_BELUM_DIATUR"));

        // Vektor 3: NISN tidak valid
        let mut i3 = base_input();
        i3.siswa[0].nisn = Some("12345".to_owned());
        i3.siswa[1].nisn = Some("987654321A".to_owned());
        let r3 = validasi_preflight_rapor(&i3);
        assert!(!r3.lolos);
        assert_eq!(r3.errors[0].kode, "NISN_TIDAK_VALID");
        assert_eq!(r3.errors[0].jumlah, 2);

        // Vektor 4: nilai luar rentang
        let mut i4 = base_input();
        i4.nilai_siswa[0].nilai_akhir = Some(105.0);
        i4.nilai_siswa[1].nilai_akhir = Some(-1.0);
        let r4 = validasi_preflight_rapor(&i4);
        assert!(!r4.lolos);
        assert!(r4.errors.iter().any(|e| e.kode == "NILAI_DI_LUAR_RENTANG"));

        // Vektor 5: mapel wajib kosong
        let mut i5 = base_input();
        i5.nilai_siswa.pop();
        let r5 = validasi_preflight_rapor(&i5);
        assert!(!r5.lolos);
        let e5 = r5
            .errors
            .iter()
            .find(|e| e.kode == "NILAI_MAPEL_WAJIB_KOSONG")
            .unwrap();
        assert_eq!(e5.jumlah, 1);
        assert_eq!(e5.detail, vec!["m1:Budi"]);

        // Vektor 6: batas karakter Unicode
        let mut i6 = base_input();
        i6.maks_karakter_deskripsi = 5;
        i6.deskripsi = vec![
            PreflightDeskripsi {
                id_mapel: "m1".to_owned(),
                id_siswa: "s1".to_owned(),
                deskripsi_tertinggi: Some("Halo😊".to_owned()),
                deskripsi_terendah: Some("Ok".to_owned()),
            },
            PreflightDeskripsi {
                id_mapel: "m1".to_owned(),
                id_siswa: "s2".to_owned(),
                deskripsi_tertinggi: Some("Halo😊!".to_owned()),
                deskripsi_terendah: Some("Ok".to_owned()),
            },
        ];
        let r6 = validasi_preflight_rapor(&i6);
        assert!(!r6.lolos);
        let e6 = r6
            .errors
            .iter()
            .find(|e| e.kode == "DESKRIPSI_MELEBIHI_BATAS")
            .unwrap();
        assert_eq!(e6.jumlah, 1);
        assert_eq!(e6.detail, vec!["m1:s2"]);

        // Vektor 7: mode ekspor
        let mut i7 = base_input();
        i7.mode = PreflightMode::Ekspor;
        i7.semester = "Genap".to_owned();
        i7.leger_kehadiran_tersedia = false;
        let r7 = validasi_preflight_rapor(&i7);
        assert!(r7.lolos);

        // Vektor 8: mode pembekuan Genap
        let mut i8 = base_input();
        i8.semester = "Genap".to_owned();
        i8.leger_kehadiran_tersedia = false;
        i8.keputusan_siswa_ids = vec!["s1".to_owned()];
        let r8 = validasi_preflight_rapor(&i8);
        assert!(!r8.lolos);
        let codes: Vec<&str> = r8.errors.iter().map(|e| e.kode.as_str()).collect();
        assert_eq!(
            codes,
            vec!["LEGER_KEHADIRAN_BELUM_BEKU", "KEPUTUSAN_GENAP_KOSONG"]
        );

        // Vektor 9: 4 peringatan
        let mut i9 = base_input();
        i9.ekskul_siswa_ids = vec!["s1".to_owned()];
        i9.catatan_wali_terisi_ids = vec![];
        i9.total_tp_aktif = 5;
        i9.total_tp_formatif_terisi = 3;
        i9.mapel_tanpa_sts_sas = vec!["Matematika".to_owned()];
        let r9 = validasi_preflight_rapor(&i9);
        assert!(r9.lolos);
        let wcodes: Vec<&str> = r9.warnings.iter().map(|w| w.kode.as_str()).collect();
        assert_eq!(
            wcodes,
            vec![
                "EKSKUL_KOSONG",
                "CATATAN_WALI_KOSONG",
                "FORMATIF_TP_BELUM_DINILAI",
                "MAPEL_TANPA_STS_SAS",
            ]
        );
    }

    #[test]
    fn vektor_10_peringatan_dapodik_dan_semester_id() {
        let mut inp = base_input();
        inp.nama_tahun = Some("TA Baru".to_owned());
        inp.mapel_belum_mapping_dapodik = vec!["Matematika".to_owned()];
        let res = validasi_preflight_rapor(&inp);
        assert!(res.lolos);
        let kodes: Vec<&str> = res.warnings.iter().map(|w| w.kode.as_str()).collect();
        assert_eq!(
            kodes,
            vec!["MAPEL_BELUM_MAPPING_DAPODIK", "SEMESTER_ID_TIDAK_TERDETEKSI"]
        );
    }
}
