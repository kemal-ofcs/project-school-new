// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/agenda_radar.rs`.

//! Aturan murni, validasi, query agregator lokal, mutasi + outbox atomik, dan
//! handler push cloud untuk Pusat Kalender, Agenda Kegiatan, Checklist Persiapan,
//! dan Rencana Belanja Inventaris (v94).
//!
//! Cerminan 1:1 dari `web-desktop/src/lib/validations/agenda-radar.ts`.
//! Kedua sisi diuji dengan vektor kembar `agenda-radar.vektor.json`.

use std::collections::BTreeSet;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::mobile::config::MobileState;
use crate::mobile::hari_kerja::tanggal_valid;
use crate::mobile::hari_khusus;
use crate::mobile::inventory::new_hex_id;
use crate::mobile::models::CommandError;
use crate::mobile::storage;
use crate::mobile::sync;

fn err_valid(msg: impl Into<String>) -> CommandError {
    CommandError::new("VALIDATION_ERROR", msg)
}
fn err_not_found(msg: impl Into<String>) -> CommandError {
    CommandError::new("NOT_FOUND", msg)
}
fn err_forbidden(msg: impl Into<String>) -> CommandError {
    CommandError::new("FORBIDDEN", msg)
}
fn err_internal(msg: impl Into<String>) -> CommandError {
    CommandError::new("INTERNAL_ERROR", msg)
}

pub const AGENDA_KATEGORI: &[&str] = &[
    "Kegiatan",
    "Akademik",
    "Rapat",
    "Keuangan",
    "Sarpras",
    "Administrasi",
];
pub const AGENDA_PRIORITAS: &[&str] = &["Rendah", "Normal", "Tinggi"];
pub const POLA_PENGULANGAN: &[&str] = &["NONE", "MINGGUAN", "BULANAN"];

pub const MAKS_RENTANG_HARI: i64 = 90;
pub const MAKS_JUDUL_AGENDA: usize = 120;
pub const MAKS_CATATAN_AGENDA: usize = 1000;
pub const MAKS_LOKASI_AGENDA: usize = 150;
pub const MAKS_PENGULANGAN_SERI: usize = 24;
pub const MAKS_INGATKAN_HARI_JUMLAH: usize = 5;
pub const MAKS_INGATKAN_HARI_NILAI: i64 = 90;
pub const MAKS_BARIS_RENCANA: usize = 50;
pub const DEFAULT_INGATKAN_HARI: &str = "7,3,1,0";
pub const DEFAULT_INGATKAN_LIST: &[i64] = &[7, 3, 1, 0];

pub const DEFAULT_REIMBURSE_SLA_HARI: i64 = 7;
pub const DEFAULT_REIMBURSE_TUNGGU_HARI: i64 = 3;
pub const DEFAULT_KEUANGAN_H_MINUS: i64 = 7;
pub const DEFAULT_INVENTARIS_H_MINUS: i64 = 14;
pub const DEFAULT_DIGEST_JAM_WIB: &str = "07:00";
pub const DIGEST_KANAL: &[&str] = &["telegram", "wa", "keduanya"];

#[derive(Debug, Clone, Default)]
pub struct RingkasanDigestInput {
    pub tagihan_terlambat: i64,
    pub tagihan_hari_ini: i64,
    pub cicilan_mendesak: i64,
    pub reimburse_siap_bayar: i64,
    pub reimburse_menunggu: i64,
    pub rencana_belanja_7_hari: i64,
    pub pengingat_hris: i64,
    pub agenda_hari_ini: Vec<String>,
}

/// Cermin `sudahWaktunyaDigest`: bandingkan jam WIB `HH:MM`.
pub fn sudah_waktunya_digest(jam_sekarang_wib: &str, jam_target_wib: &str) -> bool {
    let s = jam_sekarang_wib.trim();
    let t = jam_target_wib.trim();
    if !jam_valid(s) || !jam_valid(t) {
        return false;
    }
    s >= t
}

/// Cermin `formatPesanMorningDigest`: ringkasan pagi agregat bebas PII.
pub fn format_pesan_morning_digest(
    hari_ini_wib: &str,
    r: &RingkasanDigestInput,
) -> Option<String> {
    let mut baris: Vec<String> = Vec::new();
    if r.tagihan_terlambat > 0 {
        baris.push(format!(
            "• Tagihan siswa lewat jatuh tempo: {} kelompok",
            r.tagihan_terlambat
        ));
    }
    if r.tagihan_hari_ini > 0 {
        baris.push(format!(
            "• Tagihan siswa jatuh tempo hari ini: {} kelompok",
            r.tagihan_hari_ini
        ));
    }
    if r.cicilan_mendesak > 0 {
        baris.push(format!(
            "• Cicilan pembelian mendesak: {} jadwal",
            r.cicilan_mendesak
        ));
    }
    if r.reimburse_siap_bayar > 0 {
        baris.push(format!(
            "• Reimbursement disetujui belum dibayar: {} klaim",
            r.reimburse_siap_bayar
        ));
    }
    if r.reimburse_menunggu > 0 {
        baris.push(format!(
            "• Reimbursement menunggu keputusan: {} klaim",
            r.reimburse_menunggu
        ));
    }
    if r.rencana_belanja_7_hari > 0 {
        baris.push(format!(
            "• Rencana belanja inventaris (≤7 hari): {} rencana",
            r.rencana_belanja_7_hari
        ));
    }
    if r.pengingat_hris > 0 {
        baris.push(format!(
            "• Pengingat dokumen kepegawaian: {} item",
            r.pengingat_hris
        ));
    }

    let agenda_bersih: Vec<String> = r
        .agenda_hari_ini
        .iter()
        .map(|j| j.trim().chars().take(80).collect::<String>())
        .filter(|j| !j.is_empty())
        .take(5)
        .collect();

    if baris.is_empty() && agenda_bersih.is_empty() {
        return None;
    }

    let mut bagian = vec![format!(
        "[Digest {hari_ini_wib}] Ringkasan Pagi Radar Sekolah"
    )];
    if !baris.is_empty() {
        bagian.push(baris.join("\n"));
    }
    if !agenda_bersih.is_empty() {
        bagian.push(format!(
            "Agenda hari ini:\n{}",
            agenda_bersih
                .iter()
                .map(|j| format!("- {j}"))
                .collect::<Vec<_>>()
                .join("\n")
        ));
    }
    bagian.push("Buka aplikasi untuk menindaklanjuti.".to_owned());
    Some(bagian.join("\n\n"))
}

// SQL agregator kembar, diuji harfiah oleh agenda-radar.test.ts.
pub const SQL_RADAR_TAGIHAN_AGREGAT: &str = "SELECT t.jatuh_tempo, t.id_jenis_tagihan, t.nama_tagihan, COUNT(*) AS jumlah_siswa, SUM((t.nominal - t.potongan) - COALESCE(al.dibayar, 0)) AS total_sisa FROM keu_tagihan t LEFT JOIN keu_tagihan_batal b ON b.id_tagihan = t.id_tagihan LEFT JOIN (SELECT a.id_tagihan, SUM(a.nominal) AS dibayar FROM keu_pembayaran_alokasi a LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = a.id_pembayaran WHERE pb.id_pembayaran IS NULL GROUP BY a.id_tagihan) al ON al.id_tagihan = t.id_tagihan WHERE b.id_tagihan IS NULL AND t.jatuh_tempo <= ?1 AND ((t.nominal - t.potongan) - COALESCE(al.dibayar, 0)) > 0 GROUP BY t.jatuh_tempo, t.id_jenis_tagihan, t.nama_tagihan ORDER BY t.jatuh_tempo ASC, t.nama_tagihan ASC LIMIT 200;";
pub const SQL_RADAR_CICILAN: &str = "SELECT j.id_jadwal, j.id_cicilan, c.id_pengajuan, COALESCE(p.nomor, c.id_cicilan) AS nomor_ref, COALESCE(p.keperluan, 'Cicilan Pembelian') AS keperluan, j.ke, j.jatuh_tempo, j.nominal FROM keu_cicilan_jadwal j JOIN keu_cicilan c ON c.id_cicilan = j.id_cicilan LEFT JOIN inventory_pengajuan p ON p.id_pengajuan = c.id_pengajuan WHERE c.diaktifkan_pada IS NOT NULL AND c.ditutup_pada IS NULL AND j.jatuh_tempo <= ?1 AND (SELECT COALESCE(SUM(j2.nominal), 0) FROM keu_cicilan_jadwal j2 WHERE j2.id_cicilan = j.id_cicilan AND j2.ke <= j.ke) > COALESCE((SELECT SUM(b.nominal + b.potongan) FROM keu_cicilan_bayar b LEFT JOIN keu_cicilan_bayar_batal bb ON bb.id_bayar = b.id_bayar WHERE b.id_cicilan = j.id_cicilan AND b.jenis = 'Bayar' AND bb.id_bayar IS NULL), 0) ORDER BY j.jatuh_tempo ASC, j.id_cicilan ASC LIMIT 200;";
pub const SQL_RADAR_KASBON: &str = "SELECT p.id_pinjaman, p.id_karyawan, COALESCE(m.nama, p.nama_karyawan) AS nama_karyawan, p.tanggal_pengajuan AS tanggal, p.pokok, p.cicilan, COALESCE(s.terbayar, 0) AS terbayar, (p.pokok - COALESCE(s.terbayar, 0)) AS sisa FROM keu_pinjaman p LEFT JOIN master_data m ON m.id_unik = p.id_karyawan LEFT JOIN (SELECT id_pinjaman, SUM(CASE WHEN jenis IN ('Angsuran Gaji', 'Pelunasan Tunai') THEN jumlah ELSE 0 END) AS terbayar FROM keu_pinjaman_mutasi GROUP BY id_pinjaman) s ON s.id_pinjaman = p.id_pinjaman WHERE p.status = 'Disetujui' AND (p.pokok - COALESCE(s.terbayar, 0)) > 0 ORDER BY p.tanggal_pengajuan ASC LIMIT 200;";
pub const SQL_RADAR_INVENTARIS_RENCANA: &str = "SELECT r.id_rencana, r.judul, r.target_tanggal, r.prioritas, r.sumber_dana, r.catatan, r.id_pengajuan, r.dibatalkan_pada, COUNT(b.id_baris) AS jumlah_item, COALESCE(SUM(b.jumlah * b.estimasi_harga), 0) AS estimasi_total FROM inventory_rencana_belanja r LEFT JOIN inventory_rencana_baris b ON b.id_rencana = r.id_rencana WHERE r.dibatalkan_pada IS NULL AND r.target_tanggal <= ?1 GROUP BY r.id_rencana, r.judul, r.target_tanggal, r.prioritas, r.sumber_dana, r.catatan, r.id_pengajuan, r.dibatalkan_pada ORDER BY r.target_tanggal ASC LIMIT 200;";
pub const SQL_RADAR_INVENTARIS_PENGAJUAN: &str = "SELECT p.id_pengajuan, p.nomor, p.keperluan, p.target_tanggal_butuh, p.disetujui_pada, p.ditolak_pada, p.dibatalkan_pada, p.ditutup_pada FROM inventory_pengajuan p WHERE p.ditolak_pada IS NULL AND p.dibatalkan_pada IS NULL AND p.ditutup_pada IS NULL AND COALESCE(p.target_tanggal_butuh, '') <> '' AND p.target_tanggal_butuh <= ?1 ORDER BY p.target_tanggal_butuh ASC LIMIT 200;";
pub const SQL_RADAR_INVENTARIS_SERVIS: &str = "SELECT s.id_servis, s.id_barang, COALESCE(b.nama_barang, s.id_barang) AS nama_barang, s.keluhan, s.tanggal_mulai, s.penyedia AS vendor FROM inventory_servis s LEFT JOIN inventory_barang b ON b.id_barang = s.id_barang WHERE s.tanggal_selesai IS NULL AND s.dibatalkan_pada IS NULL ORDER BY s.tanggal_mulai ASC LIMIT 100;";
pub const SQL_RADAR_AGENDA: &str = "SELECT a.id_agenda, a.id_seri, a.judul, a.kategori, a.tanggal_mulai, a.tanggal_selesai, a.jam_mulai, a.jam_selesai, a.prioritas, a.ingatkan_hari, a.id_penanggung_jawab, a.id_unit, a.id_rombel, a.lokasi, a.catatan, a.dibatalkan_pada, COALESCE(m.nama, '') AS nama_pj, COALESCE(u.nama_unit, '') AS nama_unit, COALESCE(r.nama_rombel, '') AS nama_rombel FROM agenda_kegiatan a LEFT JOIN master_data m ON m.id_unik = a.id_penanggung_jawab LEFT JOIN akademik_unit u ON u.id_unit = a.id_unit LEFT JOIN akademik_rombel r ON r.id_rombel = a.id_rombel WHERE a.tanggal_mulai <= ?2 AND a.tanggal_selesai >= ?1 ORDER BY a.tanggal_mulai ASC, COALESCE(a.jam_mulai, '99:99') ASC, a.id_agenda ASC LIMIT 300;";
pub const SQL_RADAR_LIBUR: &str = "SELECT id_libur, tanggal, nama_libur, jenis_libur, keterangan FROM tbl_hari_libur WHERE COALESCE(status_aktif, 1) = 1 AND tanggal BETWEEN ?1 AND ?2 ORDER BY tanggal ASC LIMIT 100;";
pub const SQL_RADAR_PMB: &str = "SELECT id_gelombang, nama AS nama_gelombang, tanggal_buka AS tanggal_mulai, tanggal_tutup AS tanggal_selesai, CASE WHEN is_aktif = 1 THEN 'Aktif' ELSE 'Terjadwal' END AS status FROM pmb_gelombang WHERE (tanggal_buka BETWEEN ?1 AND ?2) OR (tanggal_tutup BETWEEN ?1 AND ?2) ORDER BY tanggal_buka ASC LIMIT 50;";
pub const SQL_RADAR_TAHUN_AJARAN: &str = "SELECT id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif FROM akademik_tahun_ajaran WHERE (tanggal_mulai BETWEEN ?1 AND ?2) OR (tanggal_selesai BETWEEN ?1 AND ?2) ORDER BY tanggal_mulai ASC LIMIT 30;";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HasilStatusWaktu {
    pub status: String,
    pub selisih_hari: i64,
    pub urgensi: String,
    pub aging_bucket: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RentangSeriTanggal {
    pub tanggal_mulai: String,
    pub tanggal_selesai: String,
}

fn parse_ymd(tanggal: &str) -> Option<(i32, u32, u32)> {
    if !tanggal_valid(tanggal) {
        return None;
    }
    let chars: Vec<char> = tanggal.chars().collect();
    if chars.len() != 10 {
        return None;
    }
    let y = chars[0..4].iter().collect::<String>().parse::<i32>().ok()?;
    let m = chars[5..7].iter().collect::<String>().parse::<u32>().ok()?;
    let d = chars[8..10].iter().collect::<String>().parse::<u32>().ok()?;
    Some((y, m, d))
}

fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = y as i64 - if m <= 2 { 1 } else { 0 };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = if m > 2 { m as i64 - 3 } else { m as i64 + 9 };
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    (y as i32, m as u32, d as u32)
}

pub fn selisih_hari(dari: &str, ke: &str) -> Option<i64> {
    let (y1, m1, d1) = parse_ymd(dari)?;
    let (y2, m2, d2) = parse_ymd(ke)?;
    Some(days_from_civil(y2, m2, d2) - days_from_civil(y1, m1, d1))
}

pub fn tambah_hari(tanggal: &str, hari: i64) -> Option<String> {
    let (y, m, d) = parse_ymd(tanggal)?;
    let (ny, nm, nd) = civil_from_days(days_from_civil(y, m, d) + hari);
    Some(format!("{ny:04}-{nm:02}-{nd:02}"))
}

fn is_kabisat(tahun: i32) -> bool {
    (tahun % 4 == 0 && tahun % 100 != 0) || tahun % 400 == 0
}

fn hari_dalam_bulan(tahun: i32, bulan1: u32) -> u32 {
    match bulan1 {
        2 => {
            if is_kabisat(tahun) {
                29
            } else {
                28
            }
        }
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

pub fn tambah_bulan_clamp(tanggal: &str, tambah: i32) -> Option<String> {
    let (tahun, bulan, hari) = parse_ymd(tanggal)?;
    let total_bulan = tahun * 12 + (bulan as i32 - 1) + tambah;
    let tahun_baru = total_bulan.div_euclid(12);
    let bulan_baru = (total_bulan.rem_euclid(12) + 1) as u32;
    if !(1..=9999).contains(&tahun_baru) {
        return None;
    }
    let hari_baru = hari.min(hari_dalam_bulan(tahun_baru, bulan_baru));
    Some(format!("{tahun_baru:04}-{bulan_baru:02}-{hari_baru:02}"))
}

pub fn evaluasi_status_waktu(
    tanggal_target: &str,
    hari_ini_wib: &str,
    jendela_h_minus: i64,
    sudah_selesai: bool,
    dibatalkan: bool,
) -> HasilStatusWaktu {
    let selisih = selisih_hari(hari_ini_wib, tanggal_target).unwrap_or(0);
    if dibatalkan {
        return HasilStatusWaktu {
            status: "DIBATALKAN".to_owned(),
            selisih_hari: selisih,
            urgensi: "INFO".to_owned(),
            aging_bucket: None,
        };
    }
    if sudah_selesai {
        return HasilStatusWaktu {
            status: "SELESAI".to_owned(),
            selisih_hari: selisih,
            urgensi: "INFO".to_owned(),
            aging_bucket: None,
        };
    }
    if selisih < 0 {
        let lewat = -selisih;
        let bucket = if lewat <= 7 {
            "1-7"
        } else if lewat <= 30 {
            "8-30"
        } else {
            ">30"
        };
        return HasilStatusWaktu {
            status: "TERLAMBAT".to_owned(),
            selisih_hari: selisih,
            urgensi: "KRITIS".to_owned(),
            aging_bucket: Some(bucket.to_owned()),
        };
    }
    if selisih == 0 {
        return HasilStatusWaktu {
            status: "HARI_INI".to_owned(),
            selisih_hari: 0,
            urgensi: "KRITIS".to_owned(),
            aging_bucket: None,
        };
    }
    let batas = jendela_h_minus.max(0);
    if selisih <= batas {
        return HasilStatusWaktu {
            status: "SEGERA".to_owned(),
            selisih_hari: selisih,
            urgensi: if selisih == 1 { "KRITIS" } else { "PERINGATAN" }.to_owned(),
            aging_bucket: None,
        };
    }
    HasilStatusWaktu {
        status: "TERJADWAL".to_owned(),
        selisih_hari: selisih,
        urgensi: "INFO".to_owned(),
        aging_bucket: None,
    }
}

pub fn hitung_batas_bayar_reimburse(
    tanggal_disetujui_wib: &str,
    batas_bayar_manual: Option<&str>,
    sla_hari: i64,
) -> Option<String> {
    if let Some(manual) = batas_bayar_manual.map(str::trim).filter(|s| !s.is_empty()) {
        if tanggal_valid(manual) {
            return Some(manual.to_owned());
        }
    }
    if !tanggal_valid(tanggal_disetujui_wib) {
        return None;
    }
    let hari = sla_hari.clamp(0, 365);
    tambah_hari(tanggal_disetujui_wib, hari)
}

pub fn bangun_seri_tanggal(
    tanggal_mulai: &str,
    tanggal_selesai: &str,
    pola: &str,
    jumlah_pengulangan: usize,
) -> Vec<RentangSeriTanggal> {
    if !tanggal_valid(tanggal_mulai) || !tanggal_valid(tanggal_selesai) {
        return Vec::new();
    }
    if tanggal_selesai < tanggal_mulai {
        return Vec::new();
    }
    let Some(durasi) = selisih_hari(tanggal_mulai, tanggal_selesai) else {
        return Vec::new();
    };
    if pola == "NONE" {
        return vec![RentangSeriTanggal {
            tanggal_mulai: tanggal_mulai.to_owned(),
            tanggal_selesai: tanggal_selesai.to_owned(),
        }];
    }
    let n = jumlah_pengulangan.clamp(1, MAKS_PENGULANGAN_SERI);
    let mut hasil = Vec::with_capacity(n);
    for i in 0..n {
        let mulai = match pola {
            "MINGGUAN" => tambah_hari(tanggal_mulai, (i as i64) * 7),
            "BULANAN" => tambah_bulan_clamp(tanggal_mulai, i as i32),
            _ => None,
        };
        let Some(m) = mulai else { break };
        let Some(s) = tambah_hari(&m, durasi) else { break };
        hasil.push(RentangSeriTanggal {
            tanggal_mulai: m,
            tanggal_selesai: s,
        });
    }
    hasil
}

pub fn parse_ingatkan_hari(raw: Option<&str>) -> Vec<i64> {
    let teks = raw.unwrap_or("").trim();
    if teks.is_empty() {
        return DEFAULT_INGATKAN_LIST.to_vec();
    }
    let mut set = BTreeSet::new();
    for bagian in teks.split(',') {
        let bersih = bagian.trim();
        if bersih.is_empty() || !bersih.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        if let Ok(angka) = bersih.parse::<i64>() {
            if (0..=MAKS_INGATKAN_HARI_NILAI).contains(&angka) {
                set.insert(angka);
            }
        }
    }
    if set.is_empty() {
        return Vec::new();
    }
    set.into_iter().rev().take(MAKS_INGATKAN_HARI_JUMLAH).collect()
}

pub fn format_ingatkan_hari(raw: Option<&str>) -> String {
    let list = parse_ingatkan_hari(raw);
    if list.is_empty() {
        DEFAULT_INGATKAN_HARI.to_owned()
    } else {
        list.into_iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",")
    }
}

fn jam_valid(raw: &str) -> bool {
    let chars: Vec<char> = raw.chars().collect();
    if chars.len() != 5 || chars[2] != ':' {
        return false;
    }
    let hh = chars[0..2].iter().collect::<String>().parse::<u32>();
    let mm = chars[3..5].iter().collect::<String>().parse::<u32>();
    matches!((hh, mm), (Ok(h), Ok(m)) if h < 24 && m < 60)
}

fn payload_text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn payload_i64(value: &Value, key: &str) -> Option<i64> {
    value.get(key).and_then(|v| v.as_i64())
}

fn hari_ini_wib(conn: &Connection) -> String {
    conn.query_row("SELECT date('now', '+7 hours');", [], |row| {
        row.get::<_, String>(0)
    })
    .unwrap_or_else(|_| "1970-01-01".to_owned())
}

fn read_setting_i64(conn: &Connection, key: &str, default_val: i64, min: i64, max: i64) -> i64 {
    conn.query_row(
        "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| s.trim().parse::<i64>().ok())
    .map(|v| v.clamp(min, max))
    .unwrap_or(default_val)
}

fn new_id(prefix: &str) -> String {
    new_hex_id(&format!("{prefix}-"))
}

fn has_perm(perms: &[String], key: &str, is_superadmin: bool) -> bool {
    is_superadmin || perms.iter().any(|p| p == key)
}

fn has_any_perm(perms: &[String], keys: &[&str], is_superadmin: bool) -> bool {
    is_superadmin || keys.iter().any(|k| perms.iter().any(|p| p == *k))
}

fn urut_status(status: &str) -> u8 {
    match status {
        "TERLAMBAT" => 0,
        "HARI_INI" => 1,
        "SEGERA" => 2,
        "TERJADWAL" => 3,
        "SELESAI" => 4,
        _ => 5,
    }
}

/// Query kalender terpadu atau ringkasan lonceng dari SQLite lokal (offline-first).
/// Penyaringan RBAC dilaksanakan langsung di sini memakai izin sesi aktif.
pub fn query_kalender_lokal(
    state: &MobileState,
    mode: &str,
    tanggal_mulai: Option<&str>,
    tanggal_selesai: Option<&str>,
    kategori_filter: Option<&str>,
    perms: &[String],
    is_superadmin: bool,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let hari_ini = hari_ini_wib(&conn);
    let keu_h_minus = read_setting_i64(
        &conn,
        "radar_keuangan_h_minus",
        DEFAULT_KEUANGAN_H_MINUS,
        1,
        60,
    );
    let inv_h_minus = read_setting_i64(
        &conn,
        "radar_inventaris_h_minus",
        DEFAULT_INVENTARIS_H_MINUS,
        1,
        90,
    );

    let (tgl_awal, tgl_akhir) = if mode == "ringkas" {
        let awal = tambah_hari(&hari_ini, -30).unwrap_or_else(|| hari_ini.clone());
        let akhir = tambah_hari(&hari_ini, 1).unwrap_or_else(|| hari_ini.clone());
        (awal, akhir)
    } else {
        let a = tanggal_mulai.unwrap_or(&hari_ini).trim().to_owned();
        let b = tanggal_selesai.unwrap_or(&hari_ini).trim().to_owned();
        if !tanggal_valid(&a) || !tanggal_valid(&b) || b < a {
            return Err(err_valid("Rentang tanggal kalender tidak valid."));
        }
        let span = selisih_hari(&a, &b).unwrap_or(0) + 1;
        if span > MAKS_RENTANG_HARI {
            return Err(err_valid(format!(
                "Rentang kalender maksimal {MAKS_RENTANG_HARI} hari."
            )));
        }
        (a, b)
    };

    let batas_atas = {
        let tiga_puluh = tambah_hari(&hari_ini, 30).unwrap_or_else(|| tgl_akhir.clone());
        if tgl_akhir > tiga_puluh {
            tgl_akhir.clone()
        } else {
            tiga_puluh
        }
    };

    let mut items: Vec<Value> = Vec::new();
    let can_calendar = has_perm(perms, "calendar.view", is_superadmin);
    let can_billing = has_perm(perms, "billing.view", is_superadmin);
    let can_accounting = has_perm(perms, "accounting.view", is_superadmin);
    let can_loan = has_perm(perms, "loan.view", is_superadmin);
    let can_inventory = has_perm(perms, "inventory.view", is_superadmin);

    // Agenda Kegiatan + Checklist Persiapan
    if can_calendar {
        let mut stmt = conn
            .prepare(SQL_RADAR_AGENDA)
            .map_err(|_| err_internal("Gagal menyiapkan query agenda."))?;
        let rows = stmt
            .query_map(params![tgl_awal, batas_atas], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, String>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, Option<String>>(11)?,
                    row.get::<_, Option<String>>(12)?,
                    row.get::<_, Option<String>>(13)?,
                    row.get::<_, Option<String>>(14)?,
                    row.get::<_, Option<String>>(15)?,
                    row.get::<_, String>(16)?,
                    row.get::<_, String>(17)?,
                    row.get::<_, String>(18)?,
                ))
            })
            .map_err(|_| err_internal("Gagal membaca agenda kegiatan."))?;

        for row in rows.flatten() {
            let (
                id_agenda,
                id_seri,
                judul,
                kategori,
                t_mulai,
                t_selesai,
                jam_mulai,
                jam_selesai,
                prioritas,
                ingatkan_hari,
                id_pj,
                id_unit,
                id_rombel,
                lokasi,
                catatan,
                dibatalkan_pada,
                nama_pj,
                nama_unit,
                nama_rombel,
            ) = row;

            let mut prep_stmt = conn
                .prepare(
                    "SELECT p.id_persiapan, p.urutan, p.judul, p.target_tanggal, p.id_penanggung_jawab, p.selesai_pada, p.catatan, COALESCE(m.nama, '') FROM agenda_persiapan p LEFT JOIN master_data m ON m.id_unik = p.id_penanggung_jawab WHERE p.id_agenda = ?1 ORDER BY p.urutan ASC LIMIT 50;",
                )
                .map_err(|_| err_internal("Gagal menyiapkan query persiapan."))?;
            let prep_rows = prep_stmt
                .query_map(params![id_agenda], |r| {
                    Ok(json!({
                        "id_persiapan": r.get::<_, String>(0)?,
                        "urutan": r.get::<_, i64>(1)?,
                        "judul": r.get::<_, String>(2)?,
                        "target_tanggal": r.get::<_, String>(3)?,
                        "id_penanggung_jawab": r.get::<_, Option<String>>(4)?,
                        "selesai_pada": r.get::<_, Option<String>>(5)?,
                        "catatan": r.get::<_, Option<String>>(6)?,
                        "nama_pj": r.get::<_, String>(7)?,
                    }))
                })
                .map_err(|_| err_internal("Gagal membaca checklist persiapan."))?;
            let mut persiapan = Vec::new();
            let mut selesai_count = 0usize;
            for p in prep_rows.flatten() {
                if p.get("selesai_pada").and_then(|v| v.as_str()).is_some() {
                    selesai_count += 1;
                }
                persiapan.push(p);
            }
            let total_prep = persiapan.len();
            let jendela = parse_ingatkan_hari(Some(&ingatkan_hari))
                .into_iter()
                .max()
                .unwrap_or(7);
            let st = evaluasi_status_waktu(
                &t_mulai,
                &hari_ini,
                jendela,
                false,
                dibatalkan_pada.is_some(),
            );
            items.push(json!({
                "id": format!("agenda:{id_agenda}"),
                "refId": id_agenda,
                "sumber": "agenda_kegiatan",
                "grupKategori": "Kegiatan",
                "subKategori": kategori,
                "judul": judul,
                "ringkasan": if !lokasi.as_deref().unwrap_or("").is_empty() {
                    lokasi.clone().unwrap_or_default()
                } else {
                    catatan.clone().unwrap_or_default()
                },
                "tanggal": t_mulai,
                "tanggalSelesai": t_selesai,
                "jamMulai": jam_mulai,
                "jamSelesai": jam_selesai,
                "prioritas": prioritas,
                "status": st.status,
                "selisihHari": st.selisih_hari,
                "urgensi": st.urgensi,
                "agingBucket": st.aging_bucket,
                "href": "/kalender",
                "aksiLabel": "Buka Detail",
                "meta": {
                    "id_seri": id_seri,
                    "ingatkan_hari": ingatkan_hari,
                    "id_penanggung_jawab": id_pj,
                    "nama_pj": nama_pj,
                    "id_unit": id_unit,
                    "nama_unit": nama_unit,
                    "id_rombel": id_rombel,
                    "nama_rombel": nama_rombel,
                    "lokasi": lokasi,
                    "catatan": catatan,
                    "dibatalkan_pada": dibatalkan_pada,
                    "persiapan_selesai": selesai_count,
                    "persiapan_total": total_prep,
                    "persiapan": persiapan,
                }
            }));
        }

        // Hari libur
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_LIBUR) {
            if let Ok(rows) = stmt.query_map(params![tgl_awal, batas_atas], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (id_libur, tanggal, nama, jenis, ket) = row;
                    let st = evaluasi_status_waktu(&tanggal, &hari_ini, 7, false, false);
                    items.push(json!({
                        "id": format!("libur:{id_libur}"),
                        "refId": id_libur.to_string(),
                        "sumber": "tbl_hari_libur",
                        "grupKategori": "Akademik",
                        "subKategori": jenis.unwrap_or_else(|| "Libur".to_owned()),
                        "judul": nama,
                        "ringkasan": ket.unwrap_or_default(),
                        "tanggal": tanggal,
                        "tanggalSelesai": tanggal,
                        "prioritas": "Rendah",
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": "INFO",
                        "agingBucket": Value::Null,
                        "href": "/holidays",
                        "aksiLabel": "Lihat Hari Libur",
                    }));
                }
            }
        }

        // Hari Khusus (Mode Ujian / Pulang Cepat)
        if let Ok(raw_khusus) = conn.query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
            params![hari_khusus::KUNCI_HARI_KHUSUS],
            |r| r.get::<_, String>(0),
        ) {
            for hk in hari_khusus::parse_daftar_hari_khusus(Some(&raw_khusus)) {
                if hk.tanggal_mulai <= batas_atas && hk.tanggal_selesai >= tgl_awal {
                    let st = evaluasi_status_waktu(&hk.tanggal_mulai, &hari_ini, 7, false, false);
                    items.push(json!({
                        "id": format!("khusus:{}", hk.id),
                        "refId": hk.id,
                        "sumber": "hari_khusus",
                        "grupKategori": "Akademik",
                        "subKategori": if hk.mode_kbm == "ujian" { "Mode Ujian" } else { "Pulang Cepat" },
                        "judul": hk.nama,
                        "ringkasan": hk.jam_pulang_khusus.map(|j| format!("Pulang khusus {j}")).unwrap_or_default(),
                        "tanggal": hk.tanggal_mulai,
                        "tanggalSelesai": hk.tanggal_selesai,
                        "prioritas": "Normal",
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "href": "/holidays",
                        "aksiLabel": "Lihat Jadwal",
                    }));
                }
            }
        }

        // Gelombang PMB
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_PMB) {
            if let Ok(rows) = stmt.query_map(params![tgl_awal, batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            }) {
                for (id, nama, t_mulai, t_selesai, status_pmb) in rows.flatten() {
                    if t_mulai >= tgl_awal && t_mulai <= batas_atas {
                        let st = evaluasi_status_waktu(&t_mulai, &hari_ini, 7, false, false);
                        items.push(json!({
                            "id": format!("pmb-buka:{id}"),
                            "refId": id,
                            "sumber": "pmb_gelombang",
                            "grupKategori": "Akademik",
                            "subKategori": "PMB",
                            "judul": format!("Buka {nama}"),
                            "ringkasan": format!("Status: {}", status_pmb.clone().unwrap_or_else(|| "Terjadwal".to_owned())),
                            "tanggal": t_mulai,
                            "prioritas": "Normal",
                            "status": st.status,
                            "selisihHari": st.selisih_hari,
                            "urgensi": st.urgensi,
                            "agingBucket": st.aging_bucket,
                            "href": "/pmb",
                            "aksiLabel": "Buka PMB",
                        }));
                    }
                    if t_selesai >= tgl_awal && t_selesai <= batas_atas {
                        let st = evaluasi_status_waktu(&t_selesai, &hari_ini, 7, false, false);
                        items.push(json!({
                            "id": format!("pmb-tutup:{id}"),
                            "refId": id,
                            "sumber": "pmb_gelombang",
                            "grupKategori": "Akademik",
                            "subKategori": "PMB",
                            "judul": format!("Tutup {nama}"),
                            "ringkasan": format!("Status: {}", status_pmb.unwrap_or_else(|| "Terjadwal".to_owned())),
                            "tanggal": t_selesai,
                            "prioritas": "Normal",
                            "status": st.status,
                            "selisihHari": st.selisih_hari,
                            "urgensi": st.urgensi,
                            "agingBucket": st.aging_bucket,
                            "href": "/pmb",
                            "aksiLabel": "Buka PMB",
                        }));
                    }
                }
            }
        }

        // Tahun ajaran
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_TAHUN_AJARAN) {
            if let Ok(rows) = stmt.query_map(params![tgl_awal, batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            }) {
                for (id, nama, semester, t_mulai, _) in rows.flatten() {
                    if t_mulai >= tgl_awal && t_mulai <= batas_atas {
                        let st = evaluasi_status_waktu(&t_mulai, &hari_ini, 14, false, false);
                        items.push(json!({
                            "id": format!("ta:{id}"),
                            "refId": id,
                            "sumber": "akademik_tahun_ajaran",
                            "grupKategori": "Akademik",
                            "subKategori": "Semester",
                            "judul": format!("Mulai {nama} ({semester})"),
                            "ringkasan": "Transisi jadwal akademik & semester",
                            "tanggal": t_mulai,
                            "prioritas": "Normal",
                            "status": st.status,
                            "selisihHari": st.selisih_hari,
                            "urgensi": st.urgensi,
                            "agingBucket": st.aging_bucket,
                            "href": "/akademik",
                            "aksiLabel": "Buka Akademik",
                        }));
                    }
                }
            }
        }
    }

    // Tagihan Siswa (diagregasi per jatuh_tempo + jenis tagihan)
    if can_billing {
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_TAGIHAN_AGREGAT) {
            if let Ok(rows) = stmt.query_map(params![batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            }) {
                for (jatuh_tempo, id_jenis, nama_tagihan, jumlah_siswa, total_sisa) in rows.flatten()
                {
                    let st = evaluasi_status_waktu(&jatuh_tempo, &hari_ini, keu_h_minus, false, false);
                    items.push(json!({
                        "id": format!("tagihan:{jatuh_tempo}:{id_jenis}"),
                        "refId": id_jenis,
                        "sumber": "keu_tagihan",
                        "grupKategori": "Keuangan",
                        "subKategori": "Tagihan Siswa",
                        "judul": format!("Jatuh Tempo {nama_tagihan}"),
                        "ringkasan": format!("{jumlah_siswa} siswa belum lunas"),
                        "tanggal": jatuh_tempo,
                        "prioritas": if st.status == "TERLAMBAT" { "Tinggi" } else { "Normal" },
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "nominal": total_sisa,
                        "jumlah": jumlah_siswa,
                        "href": format!("/tagihan?jatuhTempo={jatuh_tempo}&status=belum_lunas"),
                        "aksiLabel": format!("Lihat {jumlah_siswa} Belum Lunas"),
                    }));
                }
            }
        }
    }

    // Cicilan Pembelian
    if can_accounting {
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_CICILAN) {
            if let Ok(rows) = stmt.query_map(params![batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            }) {
                for (id_jadwal, id_cicilan, nomor_ref, keperluan, ke, jatuh_tempo, nominal) in
                    rows.flatten()
                {
                    let st = evaluasi_status_waktu(&jatuh_tempo, &hari_ini, keu_h_minus, false, false);
                    items.push(json!({
                        "id": format!("cicilan:{id_jadwal}"),
                        "refId": id_cicilan,
                        "sumber": "keu_cicilan_jadwal",
                        "grupKategori": "Keuangan",
                        "subKategori": "Cicilan Pembelian",
                        "judul": format!("Cicilan #{ke}: {nomor_ref}"),
                        "ringkasan": keperluan,
                        "tanggal": jatuh_tempo,
                        "prioritas": if st.status == "TERLAMBAT" { "Tinggi" } else { "Normal" },
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "nominal": nominal,
                        "href": "/keuangan",
                        "aksiLabel": "Buka Pembukuan",
                    }));
                }
            }
        }
    }

    // Kasbon Karyawan
    if can_loan {
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_KASBON) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(7)?,
                ))
            }) {
                for (id_pinjaman, nama_karyawan, tanggal, sisa) in rows.flatten() {
                    items.push(json!({
                        "id": format!("kasbon:{id_pinjaman}"),
                        "refId": id_pinjaman,
                        "sumber": "keu_pinjaman",
                        "grupKategori": "Keuangan",
                        "subKategori": "Kasbon Karyawan",
                        "judul": format!("Kasbon Aktif: {nama_karyawan}"),
                        "ringkasan": format!("Pinjaman sejak {tanggal}"),
                        "tanggal": hari_ini,
                        "prioritas": "Normal",
                        "status": "TERJADWAL",
                        "selisihHari": 0,
                        "urgensi": "INFO",
                        "agingBucket": Value::Null,
                        "nominal": sisa,
                        "href": "/kasbon",
                        "aksiLabel": "Lihat Kasbon",
                    }));
                }
            }
        }
    }

    // Inventaris (Rencana Belanja + Pengajuan Target + Servis Aktif)
    if can_inventory {
        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_INVENTARIS_RENCANA) {
            if let Ok(rows) = stmt.query_map(params![batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, i64>(8)?,
                    r.get::<_, i64>(9)?,
                ))
            }) {
                for (
                    id_rencana,
                    judul,
                    target_tanggal,
                    prioritas,
                    sumber_dana,
                    catatan,
                    id_pengajuan,
                    jumlah_item,
                    estimasi_total,
                ) in rows.flatten()
                {
                    let sudah_diajukan = id_pengajuan.as_deref().is_some_and(|s| !s.is_empty());
                    let st = evaluasi_status_waktu(
                        &target_tanggal,
                        &hari_ini,
                        inv_h_minus,
                        sudah_diajukan,
                        false,
                    );
                    items.push(json!({
                        "id": format!("rencana:{id_rencana}"),
                        "refId": id_rencana,
                        "sumber": "inventory_rencana_belanja",
                        "grupKategori": "Inventaris",
                        "subKategori": "Rencana Belanja",
                        "judul": judul,
                        "ringkasan": if sudah_diajukan {
                            format!("{jumlah_item} item • Sudah diajukan")
                        } else {
                            format!("{jumlah_item} item rencana belanja")
                        },
                        "tanggal": target_tanggal,
                        "prioritas": prioritas,
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "nominal": estimasi_total,
                        "jumlah": jumlah_item,
                        "href": if sudah_diajukan {
                            "/inventaris".to_owned()
                        } else {
                            format!("/inventaris?tab=pengajuan&dariRencana={id_rencana}")
                        },
                        "aksiLabel": if sudah_diajukan { "Lihat Pengajuan" } else { "Ajukan Pengadaan" },
                        "meta": {
                            "sumber_dana": sumber_dana,
                            "catatan": catatan,
                            "id_pengajuan": id_pengajuan,
                        }
                    }));
                }
            }
        }

        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_INVENTARIS_PENGAJUAN) {
            if let Ok(rows) = stmt.query_map(params![batas_atas], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            }) {
                for (id_pengajuan, nomor, keperluan, target_butuh, disetujui_pada) in rows.flatten()
                {
                    let st = evaluasi_status_waktu(&target_butuh, &hari_ini, inv_h_minus, false, false);
                    items.push(json!({
                        "id": format!("pengajuan:{id_pengajuan}"),
                        "refId": id_pengajuan,
                        "sumber": "inventory_pengajuan",
                        "grupKategori": "Inventaris",
                        "subKategori": "Pengajuan Pengadaan",
                        "judul": format!("Target Pengadaan: {nomor}"),
                        "ringkasan": if disetujui_pada.is_some() {
                            format!("{keperluan} (Disetujui, tunggu barang)")
                        } else {
                            format!("{keperluan} (Menunggu persetujuan)")
                        },
                        "tanggal": target_butuh,
                        "prioritas": if st.status == "TERLAMBAT" { "Tinggi" } else { "Normal" },
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "href": "/inventaris",
                        "aksiLabel": "Buka Inventaris",
                    }));
                }
            }
        }

        if let Ok(mut stmt) = conn.prepare(SQL_RADAR_INVENTARIS_SERVIS) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                ))
            }) {
                for (id_servis, nama_barang, keluhan, t_mulai, vendor) in rows.flatten() {
                    let lama = selisih_hari(&t_mulai, &hari_ini).unwrap_or(0);
                    let st = if lama >= 14 {
                        evaluasi_status_waktu(&t_mulai, &hari_ini, 0, false, false)
                    } else {
                        HasilStatusWaktu {
                            status: "SEGERA".to_owned(),
                            selisih_hari: -lama,
                            urgensi: "PERINGATAN".to_owned(),
                            aging_bucket: None,
                        }
                    };
                    items.push(json!({
                        "id": format!("servis:{id_servis}"),
                        "refId": id_servis,
                        "sumber": "inventory_servis",
                        "grupKategori": "Inventaris",
                        "subKategori": "Servis Aktif",
                        "judul": format!("Servis: {nama_barang}"),
                        "ringkasan": format!(
                            "{}{}",
                            keluhan.unwrap_or_else(|| "Sedang diperbaiki".to_owned()),
                            vendor.map(|v| format!(" • {v}")).unwrap_or_default()
                        ),
                        "tanggal": t_mulai,
                        "prioritas": if lama >= 14 { "Tinggi" } else { "Normal" },
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "href": "/inventaris",
                        "aksiLabel": "Pantau Servis",
                    }));
                }
            }
        }
    }

    if let Some(kat) = kategori_filter.filter(|k| !k.is_empty() && *k != "Semua") {
        items.retain(|it| it.get("grupKategori").and_then(|v| v.as_str()) == Some(kat));
    }

    items.sort_by(|a, b| {
        let sa = urut_status(a.get("status").and_then(|v| v.as_str()).unwrap_or(""));
        let sb = urut_status(b.get("status").and_then(|v| v.as_str()).unwrap_or(""));
        let da = a.get("tanggal").and_then(|v| v.as_str()).unwrap_or("");
        let db = b.get("tanggal").and_then(|v| v.as_str()).unwrap_or("");
        sa.cmp(&sb).then_with(|| da.cmp(db))
    });

    let mut terlambat = 0i64;
    let mut terlama_lewat = 0i64;
    let mut minggu_ini = 0i64;
    let mut rencana_30_hari = 0i64;
    let mut estimasi_belanja_30_hari = 0i64;
    let mut mendesak = 0i64;

    for it in &items {
        let status = it.get("status").and_then(|v| v.as_str()).unwrap_or("");
        let selisih = it.get("selisihHari").and_then(|v| v.as_i64()).unwrap_or(0);
        let urgensi = it.get("urgensi").and_then(|v| v.as_str()).unwrap_or("");
        let sumber = it.get("sumber").and_then(|v| v.as_str()).unwrap_or("");
        if status == "TERLAMBAT" {
            terlambat += 1;
            if -selisih > terlama_lewat {
                terlama_lewat = -selisih;
            }
        }
        if matches!(status, "HARI_INI" | "SEGERA") && (0..=7).contains(&selisih) {
            minggu_ini += 1;
        }
        if !matches!(status, "SELESAI" | "DIBATALKAN") && (0..=30).contains(&selisih) {
            rencana_30_hari += 1;
            if sumber == "inventory_rencana_belanja" {
                estimasi_belanja_30_hari += it.get("nominal").and_then(|v| v.as_i64()).unwrap_or(0);
            }
        }
        if urgensi == "KRITIS" && !matches!(status, "SELESAI" | "DIBATALKAN") {
            mendesak += 1;
        }
    }

    let wants_cloud = has_any_perm(
        perms,
        &[
            "hr.reimburse.view",
            "hr.reimburse.decide",
            "hr.reimburse.pay",
            "hr.reimburse.submit",
            "hr.contract.manage",
            "hr.personal.view",
            "hr.document.view",
            "hr.warning.view",
            "hr.request.decide",
            "hr.request.decide_major",
            "hr.substitute.manage",
            "hr.duty.manage",
        ],
        is_superadmin,
    );

    if mode == "ringkas" {
        items.retain(|it| {
            let urg = it.get("urgensi").and_then(|v| v.as_str()).unwrap_or("");
            let st = it.get("status").and_then(|v| v.as_str()).unwrap_or("");
            urg == "KRITIS" && !matches!(st, "SELESAI" | "DIBATALKAN")
        });
        items.truncate(20);
    }

    Ok(json!({
        "hariIni": hari_ini,
        "cloudHrOffline": wants_cloud,
        "kpi": {
            "mendesak": mendesak,
            "terlambat": terlambat,
            "terlamaLewatHari": terlama_lewat,
            "mingguIni": minggu_ini,
            "rencana30Hari": rencana_30_hari,
            "estimasiBelanja30Hari": estimasi_belanja_30_hari,
        },
        "items": items,
    }))
}

pub fn upsert_agenda_kegiatan_lokal(
    state: &MobileState,
    payload: &Value,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let judul = payload_text(payload, "judul")
        .ok_or_else(|| err_valid("Judul agenda wajib diisi."))?;
    if judul.chars().count() > MAKS_JUDUL_AGENDA {
        return Err(err_valid(format!(
            "Judul agenda maksimal {MAKS_JUDUL_AGENDA} karakter."
        )));
    }
    let kategori = payload_text(payload, "kategori").unwrap_or_else(|| "Kegiatan".to_owned());
    if !AGENDA_KATEGORI.contains(&kategori.as_str()) {
        return Err(err_valid("Kategori agenda tidak valid."));
    }
    let tanggal_mulai = payload_text(payload, "tanggal_mulai")
        .ok_or_else(|| err_valid("Tanggal mulai wajib diisi."))?;
    let tanggal_selesai =
        payload_text(payload, "tanggal_selesai").unwrap_or_else(|| tanggal_mulai.clone());
    if !tanggal_valid(&tanggal_mulai) || !tanggal_valid(&tanggal_selesai) {
        return Err(err_valid("Format tanggal harus YYYY-MM-DD valid."));
    }
    if tanggal_selesai < tanggal_mulai {
        return Err(err_valid(
            "Tanggal selesai tidak boleh sebelum tanggal mulai.",
        ));
    }
    let jam_mulai = payload_text(payload, "jam_mulai");
    let jam_selesai = payload_text(payload, "jam_selesai");
    if jam_mulai.as_deref().is_some_and(|j| !jam_valid(j))
        || jam_selesai.as_deref().is_some_and(|j| !jam_valid(j))
    {
        return Err(err_valid("Format jam harus HH:MM."));
    }
    let prioritas = payload_text(payload, "prioritas").unwrap_or_else(|| "Normal".to_owned());
    if !AGENDA_PRIORITAS.contains(&prioritas.as_str()) {
        return Err(err_valid("Prioritas agenda tidak valid."));
    }
    let ingatkan_hari = format_ingatkan_hari(payload.get("ingatkan_hari").and_then(|v| v.as_str()));
    let id_pj = payload_text(payload, "id_penanggung_jawab");
    let id_unit = payload_text(payload, "id_unit");
    let id_rombel = payload_text(payload, "id_rombel");
    let lokasi = payload_text(payload, "lokasi");
    if lokasi
        .as_deref()
        .is_some_and(|s| s.chars().count() > MAKS_LOKASI_AGENDA)
    {
        return Err(err_valid(format!(
            "Lokasi maksimal {MAKS_LOKASI_AGENDA} karakter."
        )));
    }
    let catatan = payload_text(payload, "catatan");
    if catatan
        .as_deref()
        .is_some_and(|s| s.chars().count() > MAKS_CATATAN_AGENDA)
    {
        return Err(err_valid(format!(
            "Catatan maksimal {MAKS_CATATAN_AGENDA} karakter."
        )));
    }

    let id_existing = payload_text(payload, "id_agenda");
    let pola = payload_text(payload, "pola_pengulangan").unwrap_or_else(|| "NONE".to_owned());
    if !POLA_PENGULANGAN.contains(&pola.as_str()) {
        return Err(err_valid("Pola pengulangan tidak valid."));
    }
    let jumlah_ulang = payload_i64(payload, "jumlah_pengulangan").unwrap_or(1).max(1) as usize;

    let rentangs = if id_existing.is_some() {
        vec![RentangSeriTanggal {
            tanggal_mulai,
            tanggal_selesai,
        }]
    } else {
        bangun_seri_tanggal(&tanggal_mulai, &tanggal_selesai, &pola, jumlah_ulang)
    };
    let id_seri = if id_existing.is_none() && rentangs.len() > 1 {
        Some(new_id("asr"))
    } else {
        None
    };

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi agenda."))?;

    let mut created_ids = Vec::new();
    let prep_input = payload.get("persiapan").and_then(|v| v.as_array());

    for rentang in &rentangs {
        let id_agenda = id_existing.clone().unwrap_or_else(|| new_id("agd"));
        tx.execute(
            r#"INSERT INTO agenda_kegiatan (
                id_agenda, id_seri, judul, kategori, tanggal_mulai, tanggal_selesai,
                jam_mulai, jam_selesai, prioritas, ingatkan_hari, id_penanggung_jawab,
                id_unit, id_rombel, lokasi, catatan, dibuat_oleh, diubah_oleh,
                created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16, datetime('now'), datetime('now'))
            ON CONFLICT(id_agenda) DO UPDATE SET
                judul = excluded.judul,
                kategori = excluded.kategori,
                tanggal_mulai = excluded.tanggal_mulai,
                tanggal_selesai = excluded.tanggal_selesai,
                jam_mulai = excluded.jam_mulai,
                jam_selesai = excluded.jam_selesai,
                prioritas = excluded.prioritas,
                ingatkan_hari = excluded.ingatkan_hari,
                id_penanggung_jawab = excluded.id_penanggung_jawab,
                id_unit = excluded.id_unit,
                id_rombel = excluded.id_rombel,
                lokasi = excluded.lokasi,
                catatan = excluded.catatan,
                diubah_oleh = excluded.diubah_oleh,
                updated_at = datetime('now');"#,
            params![
                id_agenda,
                id_seri,
                judul,
                kategori,
                rentang.tanggal_mulai,
                rentang.tanggal_selesai,
                jam_mulai,
                jam_selesai,
                prioritas,
                ingatkan_hari,
                id_pj,
                id_unit,
                id_rombel,
                lokasi,
                catatan,
                operator_id,
            ],
        )
        .map_err(|_| err_internal("Gagal menyimpan agenda kegiatan."))?;

        let mut prep_events = Vec::new();
        if let Some(list) = prep_input {
            for (idx, p) in list.iter().take(30).enumerate() {
                let Some(pj) = payload_text(p, "judul") else {
                    continue;
                };
                let target_t =
                    payload_text(p, "target_tanggal").unwrap_or_else(|| rentang.tanggal_mulai.clone());
                if !tanggal_valid(&target_t) {
                    continue;
                }
                let id_prep = payload_text(p, "id_persiapan").unwrap_or_else(|| new_id("agp"));
                let p_pj = payload_text(p, "id_penanggung_jawab");
                let p_catatan = payload_text(p, "catatan");
                let urutan = (idx as i64) + 1;
                tx.execute(
                    r#"INSERT INTO agenda_persiapan (
                        id_persiapan, id_agenda, urutan, judul, target_tanggal,
                        id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'), datetime('now'))
                    ON CONFLICT(id_persiapan) DO UPDATE SET
                        urutan = excluded.urutan,
                        judul = excluded.judul,
                        target_tanggal = excluded.target_tanggal,
                        id_penanggung_jawab = excluded.id_penanggung_jawab,
                        catatan = excluded.catatan,
                        updated_at = datetime('now');"#,
                    params![id_prep, id_agenda, urutan, pj, target_t, p_pj, p_catatan, operator_id],
                )
                .map_err(|_| err_internal("Gagal menyimpan checklist persiapan."))?;
                prep_events.push(json!({
                    "id_persiapan": id_prep,
                    "id_agenda": id_agenda,
                    "urutan": urutan,
                    "judul": pj,
                    "target_tanggal": target_t,
                    "id_penanggung_jawab": p_pj,
                    "catatan": p_catatan,
                    "dibuat_oleh": operator_id,
                }));
            }
        }

        let event_payload = json!({
            "id_agenda": id_agenda,
            "id_seri": id_seri,
            "judul": judul,
            "kategori": kategori,
            "tanggal_mulai": rentang.tanggal_mulai,
            "tanggal_selesai": rentang.tanggal_selesai,
            "jam_mulai": jam_mulai,
            "jam_selesai": jam_selesai,
            "prioritas": prioritas,
            "ingatkan_hari": ingatkan_hari,
            "id_penanggung_jawab": id_pj,
            "id_unit": id_unit,
            "id_rombel": id_rombel,
            "lokasi": lokasi,
            "catatan": catatan,
            "dibuat_oleh": operator_id,
            "diubah_oleh": operator_id,
            "persiapan": prep_events,
        });
        sync::enqueue(&tx, &client_id, "agenda-event", "save", &id_agenda, &event_payload, None)?;
        created_ids.push(id_agenda);
    }

    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi penyimpanan agenda."))?;
    Ok(json!({ "ids": created_ids, "count": created_ids.len() }))
}

pub fn cancel_agenda_kegiatan_lokal(
    state: &MobileState,
    id_agenda: &str,
    alasan: Option<&str>,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let id = id_agenda.trim();
    if id.is_empty() {
        return Err(err_valid("ID agenda wajib diisi."));
    }
    let alasan_clean = alasan.map(str::trim).filter(|s| !s.is_empty());
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi pembatalan agenda."))?;
    let changed = tx
        .execute(
            "UPDATE agenda_kegiatan SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?2, alasan_batal = ?3, updated_at = datetime('now') WHERE id_agenda = ?1 AND dibatalkan_pada IS NULL;",
            params![id, operator_id, alasan_clean],
        )
        .map_err(|_| err_internal("Gagal membatalkan agenda."))?;
    if changed == 0 {
        return Err(err_not_found("Agenda tidak ditemukan atau sudah dibatalkan."));
    }
    sync::enqueue(
        &tx,
        &client_id,
        "agenda-event",
        "cancel",
        id,
        &json!({
            "id_agenda": id,
            "dibatalkan_oleh": operator_id,
            "alasan_batal": alasan_clean,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi pembatalan agenda."))?;
    Ok(json!({ "id_agenda": id, "cancelled": true }))
}

pub fn upsert_agenda_persiapan_lokal(
    state: &MobileState,
    payload: &Value,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let id_agenda = payload_text(payload, "id_agenda")
        .ok_or_else(|| err_valid("ID agenda wajib diisi."))?;
    let judul = payload_text(payload, "judul")
        .ok_or_else(|| err_valid("Judul checklist wajib diisi."))?;
    let target_tanggal = payload_text(payload, "target_tanggal")
        .ok_or_else(|| err_valid("Target tanggal checklist wajib diisi."))?;
    if !tanggal_valid(&target_tanggal) {
        return Err(err_valid("Format target tanggal tidak valid."));
    }
    let id_persiapan = payload_text(payload, "id_persiapan").unwrap_or_else(|| new_id("agp"));
    let id_pj = payload_text(payload, "id_penanggung_jawab");
    let catatan = payload_text(payload, "catatan");

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi checklist."))?;
    let urutan = payload_i64(payload, "urutan").unwrap_or_else(|| {
        tx.query_row(
            "SELECT COALESCE(MAX(urutan), 0) + 1 FROM agenda_persiapan WHERE id_agenda = ?1;",
            params![id_agenda],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(1)
    });
    tx.execute(
        r#"INSERT INTO agenda_persiapan (
            id_persiapan, id_agenda, urutan, judul, target_tanggal,
            id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'), datetime('now'))
        ON CONFLICT(id_persiapan) DO UPDATE SET
            urutan = excluded.urutan,
            judul = excluded.judul,
            target_tanggal = excluded.target_tanggal,
            id_penanggung_jawab = excluded.id_penanggung_jawab,
            catatan = excluded.catatan,
            updated_at = datetime('now');"#,
        params![id_persiapan, id_agenda, urutan, judul, target_tanggal, id_pj, catatan, operator_id],
    )
    .map_err(|_| err_internal("Gagal menyimpan checklist persiapan."))?;
    sync::enqueue(
        &tx,
        &client_id,
        "agenda-prep",
        "save",
        &id_persiapan,
        &json!({
            "id_persiapan": id_persiapan,
            "id_agenda": id_agenda,
            "urutan": urutan,
            "judul": judul,
            "target_tanggal": target_tanggal,
            "id_penanggung_jawab": id_pj,
            "catatan": catatan,
            "dibuat_oleh": operator_id,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi checklist."))?;
    Ok(json!({ "id_persiapan": id_persiapan }))
}

pub fn toggle_agenda_persiapan_lokal(
    state: &MobileState,
    id_persiapan: &str,
    selesai: bool,
    operator_id: &str,
    operator_karyawan_id: Option<&str>,
    can_manage_all: bool,
) -> Result<Value, CommandError> {
    let id = id_persiapan.trim();
    if id.is_empty() {
        return Err(err_valid("ID checklist wajib diisi."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi toggle checklist."))?;
    let owner_pj: Option<String> = tx
        .query_row(
            "SELECT id_penanggung_jawab FROM agenda_persiapan WHERE id_persiapan = ?1 LIMIT 1;",
            params![id],
            |r| r.get(0),
        )
        .map_err(|_| err_not_found("Checklist persiapan tidak ditemukan."))?;

    let is_assigned_pic = owner_pj
        .as_deref()
        .is_some_and(|pj| !pj.is_empty() && operator_karyawan_id == Some(pj));
    if !can_manage_all && !is_assigned_pic {
        return Err(err_forbidden(
            "Hanya pengelola kalender atau PIC yang ditugaskan yang dapat mencentang tugas ini.",
        ));
    }

    if selesai {
        tx.execute(
            "UPDATE agenda_persiapan SET selesai_pada = datetime('now'), selesai_oleh = ?2, updated_at = datetime('now') WHERE id_persiapan = ?1;",
            params![id, operator_id],
        )
    } else {
        tx.execute(
            "UPDATE agenda_persiapan SET selesai_pada = NULL, selesai_oleh = NULL, updated_at = datetime('now') WHERE id_persiapan = ?1;",
            params![id],
        )
    }
    .map_err(|_| err_internal("Gagal memperbarui status checklist."))?;

    sync::enqueue(
        &tx,
        &client_id,
        "agenda-prep",
        "toggle",
        id,
        &json!({
            "id_persiapan": id,
            "selesai": selesai,
            "selesai_oleh": operator_id,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi status checklist."))?;
    Ok(json!({ "id_persiapan": id, "selesai": selesai }))
}

pub fn delete_agenda_persiapan_lokal(
    state: &MobileState,
    id_persiapan: &str,
) -> Result<Value, CommandError> {
    let id = id_persiapan.trim();
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi hapus checklist."))?;
    tx.execute("DELETE FROM agenda_persiapan WHERE id_persiapan = ?1;", params![id])
        .map_err(|_| err_internal("Gagal menghapus checklist."))?;
    sync::enqueue(
        &tx,
        &client_id,
        "agenda-prep",
        "delete",
        id,
        &json!({ "id_persiapan": id }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi hapus checklist."))?;
    Ok(json!({ "id_persiapan": id, "deleted": true }))
}

pub fn upsert_inventory_rencana_lokal(
    state: &MobileState,
    payload: &Value,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let judul = payload_text(payload, "judul")
        .ok_or_else(|| err_valid("Judul rencana belanja wajib diisi."))?;
    let target_tanggal = payload_text(payload, "target_tanggal")
        .ok_or_else(|| err_valid("Target tanggal belanja wajib diisi."))?;
    if !tanggal_valid(&target_tanggal) {
        return Err(err_valid("Format target tanggal tidak valid."));
    }
    let prioritas = payload_text(payload, "prioritas").unwrap_or_else(|| "Normal".to_owned());
    if !AGENDA_PRIORITAS.contains(&prioritas.as_str()) {
        return Err(err_valid("Prioritas rencana tidak valid."));
    }
    let sumber_dana = payload_text(payload, "sumber_dana");
    let catatan = payload_text(payload, "catatan");
    let baris_raw = payload
        .get("baris")
        .and_then(|v| v.as_array())
        .ok_or_else(|| err_valid("Minimal satu baris barang wajib diisi."))?;
    if baris_raw.is_empty() || baris_raw.len() > MAKS_BARIS_RENCANA {
        return Err(err_valid(format!(
            "Jumlah baris barang harus 1 sampai {MAKS_BARIS_RENCANA}."
        )));
    }

    let id_rencana = payload_text(payload, "id_rencana").unwrap_or_else(|| new_id("irb"));
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi rencana belanja."))?;

    tx.execute(
        r#"INSERT INTO inventory_rencana_belanja (
            id_rencana, judul, target_tanggal, prioritas, sumber_dana, catatan,
            dibuat_oleh, diubah_oleh, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, datetime('now'), datetime('now'))
        ON CONFLICT(id_rencana) DO UPDATE SET
            judul = excluded.judul,
            target_tanggal = excluded.target_tanggal,
            prioritas = excluded.prioritas,
            sumber_dana = excluded.sumber_dana,
            catatan = excluded.catatan,
            diubah_oleh = excluded.diubah_oleh,
            updated_at = datetime('now');"#,
        params![id_rencana, judul, target_tanggal, prioritas, sumber_dana, catatan, operator_id],
    )
    .map_err(|_| err_internal("Gagal menyimpan rencana belanja."))?;

    tx.execute(
        "DELETE FROM inventory_rencana_baris WHERE id_rencana = ?1;",
        params![id_rencana],
    )
    .map_err(|_| err_internal("Gagal memperbarui baris rencana belanja."))?;

    let mut baris_events = Vec::new();
    for (idx, b) in baris_raw.iter().enumerate() {
        let nama = payload_text(b, "nama_barang")
            .ok_or_else(|| err_valid("Nama barang wajib diisi."))?;
        let satuan = payload_text(b, "satuan").unwrap_or_else(|| "pcs".to_owned());
        let jumlah = payload_i64(b, "jumlah").unwrap_or(0);
        let estimasi_harga = payload_i64(b, "estimasi_harga").unwrap_or(0);
        if jumlah < 1 || estimasi_harga < 0 {
            return Err(err_valid(
                "Jumlah harus >= 1 dan estimasi harga >= 0.",
            ));
        }
        let id_barang = payload_text(b, "id_barang");
        let urutan = (idx as i64) + 1;
        let id_baris = format!("{id_rencana}-b{urutan}");
        tx.execute(
            r#"INSERT INTO inventory_rencana_baris (
                id_baris, id_rencana, urutan, id_barang, nama_barang, satuan, jumlah, estimasi_harga
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);"#,
            params![id_baris, id_rencana, urutan, id_barang, nama, satuan, jumlah, estimasi_harga],
        )
        .map_err(|_| err_internal("Gagal menyimpan baris barang rencana."))?;
        baris_events.push(json!({
            "id_baris": id_baris,
            "id_rencana": id_rencana,
            "urutan": urutan,
            "id_barang": id_barang,
            "nama_barang": nama,
            "satuan": satuan,
            "jumlah": jumlah,
            "estimasi_harga": estimasi_harga,
        }));
    }

    sync::enqueue(
        &tx,
        &client_id,
        "inventory-plan",
        "save",
        &id_rencana,
        &json!({
            "id_rencana": id_rencana,
            "judul": judul,
            "target_tanggal": target_tanggal,
            "prioritas": prioritas,
            "sumber_dana": sumber_dana,
            "catatan": catatan,
            "dibuat_oleh": operator_id,
            "diubah_oleh": operator_id,
            "baris": baris_events,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi rencana belanja."))?;
    Ok(json!({ "id_rencana": id_rencana }))
}

pub fn cancel_inventory_rencana_lokal(
    state: &MobileState,
    id_rencana: &str,
    alasan: Option<&str>,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let id = id_rencana.trim();
    let alasan_clean = alasan.map(str::trim).filter(|s| !s.is_empty());
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi batal rencana."))?;
    let changed = tx
        .execute(
            "UPDATE inventory_rencana_belanja SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?2, alasan_batal = ?3, updated_at = datetime('now') WHERE id_rencana = ?1 AND dibatalkan_pada IS NULL;",
            params![id, operator_id, alasan_clean],
        )
        .map_err(|_| err_internal("Gagal membatalkan rencana belanja."))?;
    if changed == 0 {
        return Err(err_not_found("Rencana belanja tidak ditemukan atau sudah dibatalkan."));
    }
    sync::enqueue(
        &tx,
        &client_id,
        "inventory-plan",
        "cancel",
        id,
        &json!({
            "id_rencana": id,
            "dibatalkan_oleh": operator_id,
            "alasan_batal": alasan_clean,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi pembatalan rencana."))?;
    Ok(json!({ "id_rencana": id, "cancelled": true }))
}

pub fn link_inventory_rencana_lokal(
    state: &MobileState,
    id_rencana: &str,
    id_pengajuan: &str,
    operator_id: &str,
) -> Result<Value, CommandError> {
    let id_r = id_rencana.trim();
    let id_p = id_pengajuan.trim();
    if id_r.is_empty() || id_p.is_empty() {
        return Err(err_valid("ID rencana dan ID pengajuan wajib diisi."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi tautan rencana."))?;
    tx.execute(
        "UPDATE inventory_rencana_belanja SET id_pengajuan = ?2, diubah_oleh = ?3, updated_at = datetime('now') WHERE id_rencana = ?1;",
        params![id_r, id_p, operator_id],
    )
    .map_err(|_| err_internal("Gagal menautkan rencana ke pengajuan."))?;
    sync::enqueue(
        &tx,
        &client_id,
        "inventory-plan",
        "link",
        id_r,
        &json!({
            "id_rencana": id_r,
            "id_pengajuan": id_p,
            "diubah_oleh": operator_id,
        }),
        None,
    )?;
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi tautan rencana."))?;
    Ok(json!({ "id_rencana": id_r, "id_pengajuan": id_p }))
}

/// Mengambil detail rencana belanja beserta seluruh baris barangnya untuk
/// pre-fill 1-klik pada formulir Pengajuan Inventaris.
pub fn get_inventory_rencana_detail_lokal(
    state: &MobileState,
    id_rencana: &str,
) -> Result<Value, CommandError> {
    let id = id_rencana.trim();
    if id.is_empty() {
        return Err(err_valid("ID rencana belanja wajib diisi."));
    }
    let conn = storage::database(&state.data_dir)?;
    let header = conn
        .query_row(
            "SELECT id_rencana, judul, target_tanggal, prioritas, sumber_dana, catatan, id_pengajuan, dibatalkan_pada
             FROM inventory_rencana_belanja WHERE id_rencana = ?1 LIMIT 1;",
            params![id],
            |r| {
                Ok(json!({
                    "id_rencana": r.get::<_, String>(0)?,
                    "judul": r.get::<_, String>(1)?,
                    "target_tanggal": r.get::<_, String>(2)?,
                    "prioritas": r.get::<_, String>(3)?,
                    "sumber_dana": r.get::<_, Option<String>>(4)?,
                    "catatan": r.get::<_, Option<String>>(5)?,
                    "id_pengajuan": r.get::<_, Option<String>>(6)?,
                    "dibatalkan_pada": r.get::<_, Option<String>>(7)?,
                }))
            },
        )
        .map_err(|_| err_not_found("Rencana belanja tidak ditemukan."))?;

    let mut stmt = conn
        .prepare(
            "SELECT id_baris, urutan, id_barang, nama_barang, satuan, jumlah, estimasi_harga
             FROM inventory_rencana_baris WHERE id_rencana = ?1 ORDER BY urutan ASC LIMIT 50;",
        )
        .map_err(|_| err_internal("Gagal menyiapkan query baris rencana."))?;
    let rows = stmt
        .query_map(params![id], |r| {
            Ok(json!({
                "id_baris": r.get::<_, String>(0)?,
                "urutan": r.get::<_, i64>(1)?,
                "id_barang": r.get::<_, Option<String>>(2)?,
                "nama_barang": r.get::<_, String>(3)?,
                "satuan": r.get::<_, String>(4)?,
                "jumlah": r.get::<_, i64>(5)?,
                "estimasi_harga": r.get::<_, i64>(6)?,
            }))
        })
        .map_err(|_| err_internal("Gagal membaca baris rencana belanja."))?;
    let mut baris = Vec::new();
    for b in rows.flatten() {
        baris.push(b);
    }
    Ok(json!({ "rencana": header, "baris": baris }))
}

/// Wrapper async yang menggabungkan data lokal dengan item cloud-only
/// (`hr_reimburse` & `hr-pengingat`) secara best-effort saat perangkat online.
pub async fn query_kalender_lengkap(
    state: &MobileState,
    mode: &str,
    tanggal_mulai: Option<&str>,
    tanggal_selesai: Option<&str>,
    kategori_filter: Option<&str>,
    perms: &[String],
    is_superadmin: bool,
    operator_karyawan_id: Option<&str>,
) -> Result<Value, CommandError> {
    let mut hasil = query_kalender_lokal(
        state,
        mode,
        tanggal_mulai,
        tanggal_selesai,
        kategori_filter,
        perms,
        is_superadmin,
    )?;

    let wants_cloud = hasil
        .get("cloudHrOffline")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !wants_cloud {
        return Ok(hasil);
    }
    let Ok(turso) = state.get_turso_client() else {
        return Ok(hasil);
    };

    let hari_ini = hasil
        .get("hariIni")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let (sla_hari, tunggu_hari) = {
        let conn = storage::database(&state.data_dir)?;
        (
            read_setting_i64(&conn, "radar_reimburse_sla_hari", DEFAULT_REIMBURSE_SLA_HARI, 1, 90),
            read_setting_i64(&conn, "radar_reimburse_tunggu_hari", DEFAULT_REIMBURSE_TUNGGU_HARI, 1, 60),
        )
    };

    let can_reimb_all = has_any_perm(
        perms,
        &["hr.reimburse.view", "hr.reimburse.decide", "hr.reimburse.pay"],
        is_superadmin,
    );
    let can_reimb_submit = has_perm(perms, "hr.reimburse.submit", is_superadmin);
    let can_hr_pengingat = has_any_perm(
        perms,
        &[
            "hr.contract.manage",
            "hr.personal.view",
            "hr.document.view",
            "hr.warning.view",
            "hr.request.decide",
            "hr.request.decide_major",
            "hr.substitute.manage",
            "hr.duty.manage",
        ],
        is_superadmin,
    );

    let mut cloud_items: Vec<Value> = Vec::new();
    let mut cloud_ok = false;

    if can_reimb_all || can_reimb_submit {
        let sql_reimb = if can_reimb_all {
            "SELECT r.id_klaim, r.id_karyawan, COALESCE(m.nama, r.id_karyawan) AS nama, r.tanggal, r.nominal, r.keperluan, COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu') AS status_klaim, (SELECT k.nominal_disetujui FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS nominal_acc, (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS tgl_acc, (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS batas_bayar FROM hr_reimburse r LEFT JOIN master_data m ON m.id_unik = r.id_karyawan WHERE NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal')) AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar)) ORDER BY r.tanggal ASC LIMIT 100;"
        } else {
            "SELECT r.id_klaim, r.id_karyawan, COALESCE(m.nama, r.id_karyawan) AS nama, r.tanggal, r.nominal, r.keperluan, COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu') AS status_klaim, (SELECT k.nominal_disetujui FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS nominal_acc, (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS tgl_acc, (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS batas_bayar FROM hr_reimburse r LEFT JOIN master_data m ON m.id_unik = r.id_karyawan WHERE r.id_karyawan = ?1 AND NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal')) AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar)) ORDER BY r.tanggal ASC LIMIT 100;"
        };
        let args = if can_reimb_all {
            vec![]
        } else {
            vec![json!(operator_karyawan_id.unwrap_or(""))]
        };
        if let Ok(res) = turso.query_one(sql_reimb, args).await {
            cloud_ok = true;
            for r in res.rows {
                let id_klaim = r.first().and_then(Value::as_str).unwrap_or("");
                let nama = r.get(2).and_then(Value::as_str).unwrap_or("");
                let tgl_klaim = r.get(3).and_then(Value::as_str).unwrap_or(&hari_ini);
                let status_klaim = r.get(6).and_then(Value::as_str).unwrap_or("Menunggu");
                let nominal = r
                    .get(7)
                    .and_then(Value::as_i64)
                    .or_else(|| r.get(4).and_then(Value::as_i64))
                    .unwrap_or(0);
                let keperluan = r.get(5).and_then(Value::as_str).unwrap_or("");
                if status_klaim == "Setujui" {
                    let tgl_acc = r.get(8).and_then(Value::as_str).unwrap_or(tgl_klaim);
                    let batas_manual = r.get(9).and_then(Value::as_str);
                    if let Some(target) = hitung_batas_bayar_reimburse(tgl_acc, batas_manual, sla_hari) {
                        let st = evaluasi_status_waktu(&target, &hari_ini, 3, false, false);
                        cloud_items.push(json!({
                            "id": format!("reimb:{id_klaim}"),
                            "refId": id_klaim,
                            "sumber": "hr_reimburse",
                            "grupKategori": "Keuangan",
                            "subKategori": "Reimbursement",
                            "judul": format!("Bayar Reimburse: {nama}"),
                            "ringkasan": keperluan,
                            "tanggal": target,
                            "prioritas": if st.status == "TERLAMBAT" { "Tinggi" } else { "Normal" },
                            "status": st.status,
                            "selisihHari": st.selisih_hari,
                            "urgensi": st.urgensi,
                            "agingBucket": st.aging_bucket,
                            "nominal": nominal,
                            "href": "/kepegawaian?tab=reimbursement",
                            "aksiLabel": "Proses Bayar",
                        }));
                    }
                } else {
                    let lewat = selisih_hari(tgl_klaim, &hari_ini).unwrap_or(0);
                    if lewat >= tunggu_hari {
                        let target = tambah_hari(tgl_klaim, tunggu_hari).unwrap_or_else(|| tgl_klaim.to_owned());
                        let st = evaluasi_status_waktu(&target, &hari_ini, 1, false, false);
                        cloud_items.push(json!({
                            "id": format!("reimb-tunggu:{id_klaim}"),
                            "refId": id_klaim,
                            "sumber": "hr_reimburse",
                            "grupKategori": "Keuangan",
                            "subKategori": "Reimbursement Menunggu",
                            "judul": format!("Putuskan Reimburse: {nama}"),
                            "ringkasan": keperluan,
                            "tanggal": target,
                            "prioritas": "Normal",
                            "status": st.status,
                            "selisihHari": st.selisih_hari,
                            "urgensi": st.urgensi,
                            "agingBucket": st.aging_bucket,
                            "nominal": nominal,
                            "href": "/kepegawaian?tab=reimbursement",
                            "aksiLabel": "Tinjau Klaim",
                        }));
                    }
                }
            }
        }
    }

    if can_hr_pengingat {
        if let Ok(res) = turso
            .query_one(
                "SELECT d.id_dokumen, COALESCE(m.nama, d.id_karyawan) AS nama, COALESCE(j.nama, d.id_jenis) AS jenis, d.tanggal_kedaluwarsa FROM hr_dokumen d LEFT JOIN master_data m ON m.id_unik = d.id_karyawan LEFT JOIN hr_dokumen_jenis j ON j.id_jenis = d.id_jenis WHERE COALESCE(d.tanggal_kedaluwarsa, '') <> '' AND d.tanggal_kedaluwarsa <= date(?1, '+30 days') ORDER BY d.tanggal_kedaluwarsa ASC LIMIT 50;",
                vec![json!(hari_ini)],
            )
            .await
        {
            cloud_ok = true;
            for r in res.rows {
                let id_dok = r.first().and_then(Value::as_str).unwrap_or("");
                let nama = r.get(1).and_then(Value::as_str).unwrap_or("");
                let jenis = r.get(2).and_then(Value::as_str).unwrap_or("Dokumen");
                let tgl = r.get(3).and_then(Value::as_str).unwrap_or("");
                if tanggal_valid(tgl) {
                    let st = evaluasi_status_waktu(tgl, &hari_ini, 14, false, false);
                    cloud_items.push(json!({
                        "id": format!("hr-dok:{id_dok}"),
                        "refId": id_dok,
                        "sumber": "hr_dokumen",
                        "grupKategori": "HRIS",
                        "subKategori": "Dokumen Pegawai",
                        "judul": format!("{jenis} Kedaluwarsa: {nama}"),
                        "ringkasan": "Perlu pembaruan dokumen kepegawaian",
                        "tanggal": tgl,
                        "prioritas": if st.status == "TERLAMBAT" { "Tinggi" } else { "Normal" },
                        "status": st.status,
                        "selisihHari": st.selisih_hari,
                        "urgensi": st.urgensi,
                        "agingBucket": st.aging_bucket,
                        "href": "/kepegawaian",
                        "aksiLabel": "Buka Kepegawaian",
                    }));
                }
            }
        }
    }

    if let Some(kat) = kategori_filter.filter(|k| !k.is_empty() && *k != "Semua") {
        cloud_items.retain(|it| it.get("grupKategori").and_then(Value::as_str) == Some(kat));
    }

    if cloud_ok {
        if let Some(arr) = hasil.get_mut("items").and_then(Value::as_array_mut) {
            arr.extend(cloud_items);
            arr.sort_by(|a, b| {
                let sa = urut_status(a.get("status").and_then(Value::as_str).unwrap_or(""));
                let sb = urut_status(b.get("status").and_then(Value::as_str).unwrap_or(""));
                let da = a.get("tanggal").and_then(Value::as_str).unwrap_or("");
                let db = b.get("tanggal").and_then(Value::as_str).unwrap_or("");
                sa.cmp(&sb).then_with(|| da.cmp(db))
            });

            let mut terlambat = 0i64;
            let mut terlama_lewat = 0i64;
            let mut minggu_ini = 0i64;
            let mut rencana_30_hari = 0i64;
            let mut estimasi_belanja_30_hari = 0i64;
            let mut mendesak = 0i64;
            for it in arr.iter() {
                let status = it.get("status").and_then(Value::as_str).unwrap_or("");
                let selisih = it.get("selisihHari").and_then(Value::as_i64).unwrap_or(0);
                let urgensi = it.get("urgensi").and_then(Value::as_str).unwrap_or("");
                let sumber = it.get("sumber").and_then(Value::as_str).unwrap_or("");
                if status == "TERLAMBAT" {
                    terlambat += 1;
                    if -selisih > terlama_lewat {
                        terlama_lewat = -selisih;
                    }
                }
                if matches!(status, "HARI_INI" | "SEGERA") && (0..=7).contains(&selisih) {
                    minggu_ini += 1;
                }
                if !matches!(status, "SELESAI" | "DIBATALKAN") && (0..=30).contains(&selisih) {
                    rencana_30_hari += 1;
                    if sumber == "inventory_rencana_belanja" {
                        estimasi_belanja_30_hari += it.get("nominal").and_then(Value::as_i64).unwrap_or(0);
                    }
                }
                if urgensi == "KRITIS" && !matches!(status, "SELESAI" | "DIBATALKAN") {
                    mendesak += 1;
                }
            }
            if mode == "ringkas" {
                arr.retain(|it| {
                    let urg = it.get("urgensi").and_then(Value::as_str).unwrap_or("");
                    let st = it.get("status").and_then(Value::as_str).unwrap_or("");
                    urg == "KRITIS" && !matches!(st, "SELESAI" | "DIBATALKAN")
                });
                arr.truncate(20);
            }
            hasil["kpi"] = json!({
                "mendesak": mendesak,
                "terlambat": terlambat,
                "terlamaLewatHari": terlama_lewat,
                "mingguIni": minggu_ini,
                "rencana30Hari": rencana_30_hari,
                "estimasiBelanja30Hari": estimasi_belanja_30_hari,
            });
        }
        hasil["cloudHrOffline"] = json!(false);
    }

    Ok(hasil)
}

pub fn get_radar_settings_lokal(state: &MobileState) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let read_str = |key: &str, default_val: &str| -> String {
        conn.query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
            params![key],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_val.to_owned())
    };
    let kanal = read_str("radar_digest_kanal", "telegram");
    let kanal_norm = if kanal == "wa" || kanal == "keduanya" {
        kanal
    } else {
        "telegram".to_owned()
    };
    Ok(json!({
        "reimburseSlaHari": read_setting_i64(&conn, "radar_reimburse_sla_hari", DEFAULT_REIMBURSE_SLA_HARI, 1, 90),
        "reimburseTungguHari": read_setting_i64(&conn, "radar_reimburse_tunggu_hari", DEFAULT_REIMBURSE_TUNGGU_HARI, 1, 60),
        "keuanganHMinus": read_setting_i64(&conn, "radar_keuangan_h_minus", DEFAULT_KEUANGAN_H_MINUS, 1, 60),
        "inventarisHMinus": read_setting_i64(&conn, "radar_inventaris_h_minus", DEFAULT_INVENTARIS_H_MINUS, 1, 90),
        "digestAktif": read_str("radar_digest_aktif", "0") == "1",
        "digestJamWib": read_str("radar_digest_jam_wib", DEFAULT_DIGEST_JAM_WIB),
        "digestKanal": kanal_norm,
        "digestWaTujuan": read_str("radar_digest_wa_tujuan", ""),
    }))
}

pub fn save_radar_settings_lokal(
    state: &MobileState,
    payload: &Value,
) -> Result<Value, CommandError> {
    let sla = payload_i64(payload, "reimburseSlaHari").unwrap_or(DEFAULT_REIMBURSE_SLA_HARI).clamp(1, 90);
    let tunggu = payload_i64(payload, "reimburseTungguHari").unwrap_or(DEFAULT_REIMBURSE_TUNGGU_HARI).clamp(1, 60);
    let keu_h = payload_i64(payload, "keuanganHMinus").unwrap_or(DEFAULT_KEUANGAN_H_MINUS).clamp(1, 60);
    let inv_h = payload_i64(payload, "inventarisHMinus").unwrap_or(DEFAULT_INVENTARIS_H_MINUS).clamp(1, 90);
    let aktif = payload.get("digestAktif").and_then(Value::as_bool).unwrap_or(false);
    let jam = payload_text(payload, "digestJamWib").unwrap_or_else(|| DEFAULT_DIGEST_JAM_WIB.to_owned());
    if !jam_valid(&jam) {
        return Err(err_valid("Jam digest harus berformat HH:MM."));
    }
    let kanal = payload_text(payload, "digestKanal").unwrap_or_else(|| "telegram".to_owned());
    if !DIGEST_KANAL.contains(&kanal.as_str()) {
        return Err(err_valid("Kanal digest tidak valid."));
    }
    let wa_tujuan = payload_text(payload, "digestWaTujuan").unwrap_or_default();

    let pairs = [
        ("radar_reimburse_sla_hari", sla.to_string()),
        ("radar_reimburse_tunggu_hari", tunggu.to_string()),
        ("radar_keuangan_h_minus", keu_h.to_string()),
        ("radar_inventaris_h_minus", inv_h.to_string()),
        ("radar_digest_aktif", if aktif { "1" } else { "0" }.to_owned()),
        ("radar_digest_jam_wib", jam.clone()),
        ("radar_digest_kanal", kanal.clone()),
        ("radar_digest_wa_tujuan", wa_tujuan.clone()),
    ];

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn
        .transaction()
        .map_err(|_| err_internal("Gagal memulai transaksi pengaturan radar."))?;
    for (k, v) in &pairs {
        tx.execute(
            "INSERT INTO setting_gex_system (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![k, v],
        )
        .map_err(|_| err_internal("Gagal menyimpan pengaturan radar."))?;
        sync::enqueue(
            &tx,
            &client_id,
            "setting",
            "update",
            k,
            &json!({ "key": k, "value": v }),
            None,
        )?;
    }
    tx.commit()
        .map_err(|_| err_internal("Gagal mengonfirmasi pengaturan radar."))?;

    Ok(json!({
        "reimburseSlaHari": sla,
        "reimburseTungguHari": tunggu,
        "keuanganHMinus": keu_h,
        "inventarisHMinus": inv_h,
        "digestAktif": aktif,
        "digestJamWib": jam,
        "digestKanal": kanal,
        "digestWaTujuan": wa_tujuan,
    }))
}

pub async fn run_morning_digest_async(
    state: &MobileState,
    paksa: bool,
) -> Result<Value, CommandError> {
    let cfg = get_radar_settings_lokal(state)?;
    let aktif = cfg.get("digestAktif").and_then(Value::as_bool).unwrap_or(false);
    let jam_target = cfg.get("digestJamWib").and_then(Value::as_str).unwrap_or(DEFAULT_DIGEST_JAM_WIB);
    let kanal = cfg.get("digestKanal").and_then(Value::as_str).unwrap_or("telegram");
    let wa_tujuan = cfg.get("digestWaTujuan").and_then(Value::as_str).unwrap_or("");
    let sla = cfg.get("reimburseSlaHari").and_then(Value::as_i64).unwrap_or(DEFAULT_REIMBURSE_SLA_HARI);
    let tunggu = cfg.get("reimburseTungguHari").and_then(Value::as_i64).unwrap_or(DEFAULT_REIMBURSE_TUNGGU_HARI);

    let (hari_ini, jam_wib) = {
        let conn = storage::database(&state.data_dir)?;
        let row: (String, String) = conn
            .query_row(
                "SELECT date('now', '+7 hours'), strftime('%H:%M', 'now', '+7 hours');",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_else(|_| ("1970-01-01".to_owned(), "00:00".to_owned()));
        row
    };

    if !paksa {
        if !aktif {
            return Ok(json!({ "terkirim": false, "alasan": "Morning digest tidak aktif." }));
        }
        if !sudah_waktunya_digest(&jam_wib, jam_target) {
            return Ok(json!({ "terkirim": false, "alasan": "Belum memasuki jam kirim digest." }));
        }
    }

    let Ok(turso) = state.get_turso_client() else {
        return Ok(json!({ "terkirim": false, "alasan": "Mode offline: cloud belum tersambung." }));
    };

    let tujuh_hari = tambah_hari(&hari_ini, 7).unwrap_or_else(|| hari_ini.clone());
    let mut ringkasan = RingkasanDigestInput::default();

    if let Ok(res) = turso.query_one(SQL_RADAR_TAGIHAN_AGREGAT, vec![json!(hari_ini)]).await {
        for r in res.rows {
            let jt = r.first().and_then(Value::as_str).unwrap_or("");
            if jt < hari_ini.as_str() {
                ringkasan.tagihan_terlambat += 1;
            } else if jt == hari_ini.as_str() {
                ringkasan.tagihan_hari_ini += 1;
            }
        }
    }
    if let Ok(res) = turso.query_one(SQL_RADAR_CICILAN, vec![json!(tujuh_hari)]).await {
        ringkasan.cicilan_mendesak = res.rows.len() as i64;
    }
    if let Ok(res) = turso
        .query_one(
            "SELECT r.tanggal, COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu'), (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1), (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) FROM hr_reimburse r WHERE NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal')) AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar)) LIMIT 200;",
            vec![],
        )
        .await
    {
        for r in res.rows {
            let tgl = r.first().and_then(Value::as_str).unwrap_or("");
            let st = r.get(1).and_then(Value::as_str).unwrap_or("Menunggu");
            if st == "Setujui" {
                let tgl_acc = r.get(2).and_then(Value::as_str).unwrap_or(tgl);
                let batas = r.get(3).and_then(Value::as_str);
                if let Some(target) = hitung_batas_bayar_reimburse(tgl_acc, batas, sla) {
                    if target <= tujuh_hari {
                        ringkasan.reimburse_siap_bayar += 1;
                    }
                }
            } else if selisih_hari(tgl, &hari_ini).unwrap_or(0) >= tunggu {
                ringkasan.reimburse_menunggu += 1;
            }
        }
    }
    if let Ok(res) = turso
        .query_one(
            "SELECT COUNT(*) FROM inventory_rencana_belanja WHERE dibatalkan_pada IS NULL AND id_pengajuan IS NULL AND target_tanggal <= ?1;",
            vec![json!(tujuh_hari)],
        )
        .await
    {
        ringkasan.rencana_belanja_7_hari = res.rows.first().and_then(|r| r.first()).and_then(Value::as_i64).unwrap_or(0);
    }
    if let Ok(res) = turso
        .query_one(
            "SELECT COUNT(*) FROM hr_dokumen WHERE COALESCE(tanggal_kedaluwarsa, '') <> '' AND tanggal_kedaluwarsa <= date(?1, '+30 days');",
            vec![json!(hari_ini)],
        )
        .await
    {
        ringkasan.pengingat_hris = res.rows.first().and_then(|r| r.first()).and_then(Value::as_i64).unwrap_or(0);
    }
    if let Ok(res) = turso
        .query_one(
            "SELECT judul FROM agenda_kegiatan WHERE dibatalkan_pada IS NULL AND tanggal_mulai <= ?1 AND tanggal_selesai >= ?1 ORDER BY COALESCE(jam_mulai, '99:99') ASC, judul ASC LIMIT 5;",
            vec![json!(hari_ini)],
        )
        .await
    {
        for r in res.rows {
            if let Some(j) = r.first().and_then(Value::as_str) {
                ringkasan.agenda_hari_ini.push(j.to_owned());
            }
        }
    }

    let Some(pesan) = format_pesan_morning_digest(&hari_ini, &ringkasan) else {
        return Ok(json!({ "terkirim": false, "alasan": "Tidak ada item mendesak hari ini." }));
    };

    let mut antre_telegram = false;
    let mut antre_wa = false;
    if kanal == "telegram" || kanal == "keduanya" {
        let id_notif = if paksa {
            new_id(&format!("digest-radar-manual:{hari_ini}"))
        } else {
            format!("digest-radar:{hari_ini}")
        };
        if let Ok(r) = turso
            .query_one(
                "INSERT OR IGNORE INTO notifikasi_telegram (id_notifikasi, kejadian, isi_pesan) VALUES (?1, 'radar_morning_digest', ?2);",
                vec![json!(id_notif), json!(pesan)],
            )
            .await
        {
            antre_telegram = r.rows_affected > 0;
        }
    }
    if (kanal == "wa" || kanal == "keduanya") && !wa_tujuan.trim().is_empty() {
        let id_wa = new_id("wa-dg");
        let dedupe_key = if paksa {
            format!("digest-radar-manual:{hari_ini}:{id_wa}")
        } else {
            format!("digest-radar:{hari_ini}")
        };
        let sudah_ada = if paksa {
            false
        } else {
            turso
                .query_one(
                    "SELECT 1 FROM notifikasi_wa WHERE dedupe_key = ?1 LIMIT 1;",
                    vec![json!(dedupe_key)],
                )
                .await
                .map(|r| !r.rows.is_empty())
                .unwrap_or(false)
        };
        if !sudah_ada {
            if turso
                .query_one(
                    "INSERT INTO notifikasi_wa (id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, status, created_at, updated_at) VALUES (?1, ?2, 'radar_morning_digest', ?3, ?4, 'Menunggu', datetime('now'), datetime('now'));",
                    vec![json!(id_wa), json!(dedupe_key), json!(wa_tujuan.trim()), json!(pesan)],
                )
                .await
                .is_ok()
            {
                antre_wa = true;
            }
        }
    }

    Ok(json!({
        "terkirim": antre_telegram || antre_wa,
        "antreTelegram": antre_telegram,
        "antreWa": antre_wa,
        "pesan": pesan,
    }))
}

// Helper push cloud yang dipakai turso.rs.

pub fn cloud_agenda_event_save_statements(
    payload: &Value,
    entity_key: &str,
) -> Option<Vec<(&'static str, Vec<Value>)>> {
    let id = payload_text(payload, "id_agenda").unwrap_or_else(|| entity_key.trim().to_owned());
    let judul = payload_text(payload, "judul")?;
    let kategori = payload_text(payload, "kategori")?;
    let tanggal_mulai = payload_text(payload, "tanggal_mulai")?;
    let tanggal_selesai = payload_text(payload, "tanggal_selesai").unwrap_or_else(|| tanggal_mulai.clone());
    if id.is_empty() || !tanggal_valid(&tanggal_mulai) || !tanggal_valid(&tanggal_selesai) {
        return None;
    }
    let mut stmts = vec![(
        r#"INSERT INTO agenda_kegiatan (
            id_agenda, id_seri, judul, kategori, tanggal_mulai, tanggal_selesai,
            jam_mulai, jam_selesai, prioritas, ingatkan_hari, id_penanggung_jawab,
            id_unit, id_rombel, lokasi, catatan, dibuat_oleh, diubah_oleh,
            created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        ON CONFLICT(id_agenda) DO UPDATE SET
            judul = excluded.judul,
            kategori = excluded.kategori,
            tanggal_mulai = excluded.tanggal_mulai,
            tanggal_selesai = excluded.tanggal_selesai,
            jam_mulai = excluded.jam_mulai,
            jam_selesai = excluded.jam_selesai,
            prioritas = excluded.prioritas,
            ingatkan_hari = excluded.ingatkan_hari,
            id_penanggung_jawab = excluded.id_penanggung_jawab,
            id_unit = excluded.id_unit,
            id_rombel = excluded.id_rombel,
            lokasi = excluded.lokasi,
            catatan = excluded.catatan,
            diubah_oleh = excluded.diubah_oleh,
            updated_at = datetime('now');"#,
        vec![
            json!(id),
            json!(payload_text(payload, "id_seri")),
            json!(judul),
            json!(kategori),
            json!(tanggal_mulai),
            json!(tanggal_selesai),
            json!(payload_text(payload, "jam_mulai")),
            json!(payload_text(payload, "jam_selesai")),
            json!(payload_text(payload, "prioritas").unwrap_or_else(|| "Normal".to_owned())),
            json!(format_ingatkan_hari(payload.get("ingatkan_hari").and_then(|v| v.as_str()))),
            json!(payload_text(payload, "id_penanggung_jawab")),
            json!(payload_text(payload, "id_unit")),
            json!(payload_text(payload, "id_rombel")),
            json!(payload_text(payload, "lokasi")),
            json!(payload_text(payload, "catatan")),
            json!(payload_text(payload, "dibuat_oleh").unwrap_or_else(|| "sync".to_owned())),
            json!(payload_text(payload, "diubah_oleh")),
        ],
    )];

    if let Some(preps) = payload.get("persiapan").and_then(|v| v.as_array()) {
        for (idx, p) in preps.iter().take(30).enumerate() {
            if let (Some(pid), Some(pjudul), Some(ptgl)) = (
                payload_text(p, "id_persiapan"),
                payload_text(p, "judul"),
                payload_text(p, "target_tanggal"),
            ) {
                if tanggal_valid(&ptgl) {
                    stmts.push((
                        r#"INSERT INTO agenda_persiapan (
                            id_persiapan, id_agenda, urutan, judul, target_tanggal,
                            id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                        ON CONFLICT(id_persiapan) DO UPDATE SET
                            urutan = excluded.urutan,
                            judul = excluded.judul,
                            target_tanggal = excluded.target_tanggal,
                            id_penanggung_jawab = excluded.id_penanggung_jawab,
                            catatan = excluded.catatan,
                            updated_at = datetime('now');"#,
                        vec![
                            json!(pid),
                            json!(id),
                            json!(payload_i64(p, "urutan").unwrap_or((idx as i64) + 1)),
                            json!(pjudul),
                            json!(ptgl),
                            json!(payload_text(p, "id_penanggung_jawab")),
                            json!(payload_text(p, "catatan")),
                            json!(payload_text(p, "dibuat_oleh").unwrap_or_else(|| "sync".to_owned())),
                        ],
                    ));
                }
            }
        }
    }
    Some(stmts)
}

pub const CLOUD_CANCEL_AGENDA_SQL: &str = "UPDATE agenda_kegiatan SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?, alasan_batal = ?, updated_at = datetime('now') WHERE id_agenda = ? AND dibatalkan_pada IS NULL;";

pub const CLOUD_SAVE_PREP_SQL: &str = r#"INSERT INTO agenda_persiapan (
    id_persiapan, id_agenda, urutan, judul, target_tanggal,
    id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
ON CONFLICT(id_persiapan) DO UPDATE SET
    urutan = excluded.urutan,
    judul = excluded.judul,
    target_tanggal = excluded.target_tanggal,
    id_penanggung_jawab = excluded.id_penanggung_jawab,
    catatan = excluded.catatan,
    updated_at = datetime('now');"#;

pub const CLOUD_TOGGLE_PREP_DONE_SQL: &str = "UPDATE agenda_persiapan SET selesai_pada = datetime('now'), selesai_oleh = ?, updated_at = datetime('now') WHERE id_persiapan = ?;";
pub const CLOUD_TOGGLE_PREP_UNDO_SQL: &str = "UPDATE agenda_persiapan SET selesai_pada = NULL, selesai_oleh = NULL, updated_at = datetime('now') WHERE id_persiapan = ?;";
pub const CLOUD_DELETE_PREP_SQL: &str = "DELETE FROM agenda_persiapan WHERE id_persiapan = ?;";

pub fn cloud_inventory_plan_save_statements(
    payload: &Value,
    entity_key: &str,
) -> Option<Vec<(&'static str, Vec<Value>)>> {
    let id = payload_text(payload, "id_rencana").unwrap_or_else(|| entity_key.trim().to_owned());
    let judul = payload_text(payload, "judul")?;
    let target = payload_text(payload, "target_tanggal")?;
    if id.is_empty() || !tanggal_valid(&target) {
        return None;
    }
    let mut stmts = vec![
        (
            r#"INSERT INTO inventory_rencana_belanja (
                id_rencana, judul, target_tanggal, prioritas, sumber_dana, catatan,
                dibuat_oleh, diubah_oleh, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_rencana) DO UPDATE SET
                judul = excluded.judul,
                target_tanggal = excluded.target_tanggal,
                prioritas = excluded.prioritas,
                sumber_dana = excluded.sumber_dana,
                catatan = excluded.catatan,
                diubah_oleh = excluded.diubah_oleh,
                updated_at = datetime('now');"#,
            vec![
                json!(id),
                json!(judul),
                json!(target),
                json!(payload_text(payload, "prioritas").unwrap_or_else(|| "Normal".to_owned())),
                json!(payload_text(payload, "sumber_dana")),
                json!(payload_text(payload, "catatan")),
                json!(payload_text(payload, "dibuat_oleh").unwrap_or_else(|| "sync".to_owned())),
                json!(payload_text(payload, "diubah_oleh")),
            ],
        ),
        (
            "DELETE FROM inventory_rencana_baris WHERE id_rencana = ?;",
            vec![json!(id)],
        ),
    ];

    if let Some(baris) = payload.get("baris").and_then(|v| v.as_array()) {
        for (idx, b) in baris.iter().take(MAKS_BARIS_RENCANA).enumerate() {
            if let Some(nama) = payload_text(b, "nama_barang") {
                let urutan = payload_i64(b, "urutan").unwrap_or((idx as i64) + 1);
                let id_baris = payload_text(b, "id_baris")
                    .unwrap_or_else(|| format!("{id}-b{urutan}"));
                let jumlah = payload_i64(b, "jumlah").unwrap_or(1).max(1);
                let estimasi = payload_i64(b, "estimasi_harga").unwrap_or(0).max(0);
                stmts.push((
                    "INSERT INTO inventory_rencana_baris (id_baris, id_rencana, urutan, id_barang, nama_barang, satuan, jumlah, estimasi_harga) VALUES (?, ?, ?, ?, ?, ?, ?, ?);",
                    vec![
                        json!(id_baris),
                        json!(id),
                        json!(urutan),
                        json!(payload_text(b, "id_barang")),
                        json!(nama),
                        json!(payload_text(b, "satuan").unwrap_or_else(|| "pcs".to_owned())),
                        json!(jumlah),
                        json!(estimasi),
                    ],
                ));
            }
        }
    }
    Some(stmts)
}

pub const CLOUD_CANCEL_PLAN_SQL: &str = "UPDATE inventory_rencana_belanja SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?, alasan_batal = ?, updated_at = datetime('now') WHERE id_rencana = ? AND dibatalkan_pada IS NULL;";
pub const CLOUD_LINK_PLAN_SQL: &str = "UPDATE inventory_rencana_belanja SET id_pengajuan = ?, diubah_oleh = ?, updated_at = datetime('now') WHERE id_rencana = ?;";

#[cfg(test)]
mod tests {
    use super::*;

    const VEKTOR_JSON: &str = include_str!("../../../src/lib/validations/agenda-radar.vektor.json");

    #[test]
    fn vektor_kembar_agenda_radar() {
        let vektor: Value = serde_json::from_str(VEKTOR_JSON).expect("JSON vektor valid");

        for kasus in vektor["evaluasiStatusWaktu"].as_array().unwrap() {
            let hasil = evaluasi_status_waktu(
                kasus["tanggalTarget"].as_str().unwrap(),
                kasus["hariIni"].as_str().unwrap(),
                kasus["jendelaHMinus"].as_i64().unwrap(),
                kasus["sudahSelesai"].as_bool().unwrap(),
                kasus["dibatalkan"].as_bool().unwrap(),
            );
            let harapan: HasilStatusWaktu = serde_json::from_value(kasus["harapan"].clone()).unwrap();
            assert_eq!(hasil, harapan, "kasus: {}", kasus["nama"]);
        }

        for kasus in vektor["hitungBatasBayarReimburse"].as_array().unwrap() {
            let hasil = hitung_batas_bayar_reimburse(
                kasus["tanggalDisetujui"].as_str().unwrap(),
                kasus["batasBayarManual"].as_str(),
                kasus["slaHari"].as_i64().unwrap(),
            );
            let harapan = kasus["harapan"].as_str().map(str::to_owned);
            assert_eq!(hasil, harapan, "kasus: {}", kasus["nama"]);
        }

        for kasus in vektor["bangunSeriTanggal"].as_array().unwrap() {
            let hasil = bangun_seri_tanggal(
                kasus["tanggalMulai"].as_str().unwrap(),
                kasus["tanggalSelesai"].as_str().unwrap(),
                kasus["pola"].as_str().unwrap(),
                kasus["jumlah"].as_u64().unwrap() as usize,
            );
            let harapan: Vec<RentangSeriTanggal> =
                serde_json::from_value(kasus["harapan"].clone()).unwrap();
            assert_eq!(hasil, harapan, "kasus: {}", kasus["nama"]);
        }

        for kasus in vektor["parseIngatkanHari"].as_array().unwrap() {
            let hasil = parse_ingatkan_hari(kasus["raw"].as_str());
            let harapan: Vec<i64> = serde_json::from_value(kasus["harapan"].clone()).unwrap();
            assert_eq!(hasil, harapan, "kasus: {}", kasus["nama"]);
        }

        for kasus in vektor["sudahWaktunyaDigest"].as_array().unwrap() {
            let hasil = sudah_waktunya_digest(
                kasus["jamSekarang"].as_str().unwrap(),
                kasus["jamTarget"].as_str().unwrap(),
            );
            let harapan = kasus["harapan"].as_bool().unwrap();
            assert_eq!(hasil, harapan, "kasus: {}", kasus["nama"]);
        }

        assert_eq!(
            format_pesan_morning_digest("2026-12-20", &RingkasanDigestInput::default()),
            None
        );
        let pesan = format_pesan_morning_digest(
            "2026-12-20",
            &RingkasanDigestInput {
                tagihan_terlambat: 2,
                reimburse_siap_bayar: 1,
                agenda_hari_ini: vec!["Rapat Evaluasi".to_owned()],
                ..Default::default()
            },
        )
        .expect("pesan terisi");
        assert!(pesan.contains("[Digest 2026-12-20] Ringkasan Pagi Radar Sekolah"));
        assert!(pesan.contains("2 kelompok"));
        assert!(pesan.contains("Rapat Evaluasi"));
        assert!(!pesan.contains("Rp "));
    }
}
