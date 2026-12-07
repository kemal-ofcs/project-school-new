// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/class_attendance.rs`.

use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::collections::HashMap;

use super::{config::MobileState, models::CommandError, storage, sync};

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

fn optional_text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
}

fn integer(value: &Value, key: &str, fallback: i64) -> i64 {
    value.get(key).and_then(Value::as_i64).unwrap_or(fallback)
}

fn new_attendance_id(prefix: &str) -> String {
    let mut bytes = [0u8; 16];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut id = String::with_capacity(prefix.len() + 32);
    id.push_str(prefix);
    for byte in bytes {
        id.push_str(&format!("{byte:02x}"));
    }
    id
}

fn sqlite_now(transaction: &rusqlite::Transaction<'_>) -> String {
    transaction
        .query_row("SELECT datetime('now');", [], |row| row.get(0))
        .unwrap_or_default()
}

/// Status awal roster SELALU `Hadir` — TIDAK PERNAH diturunkan dari scan gerbang.
///
/// Mengisi `Alfa` untuk siswa tanpa scan gerbang berarti menghukum kegagalan
/// infrastruktur: kartu tertinggal, antrean panjang, atau scanner mati. Kedua
/// jenis kesalahan di sini tidak setara — Alfa yang keliru ikut mengalir ke
/// notifikasi wali, catatan BK, dan laporan `BOLOS_DI_SEKOLAH`, sedangkan Hadir
/// yang keliru dikoreksi guru yang sedang menatap kelasnya sendiri. Jadi sistem
/// sengaja gagal ke arah yang bisa dipulihkan.
///
/// Data gerbang tetap dikirim (`jam_masuk`, `gate_status`) sebagai badge visual
/// pemandu, dan anomali `TANPA_SCAN_GERBANG` yang menjaring sisi sebaliknya —
/// siswa yang ditandai Hadir tetapi tidak pernah scan gerbang.
///
/// Nilainya dulu ditulis sebagai percabangan `if jam_masuk.is_some() { "Hadir" }
/// else { "Hadir" }`. Bentuk itu tidak menyampaikan apa pun kepada pembaca dan
/// justru MEMANCING orang berikutnya mengisi cabang kosongnya dengan `Alfa` —
/// persis keputusan yang ingin dihindari.
const DEFAULT_ROSTER_STATUS: &str = "Hadir";

/// Gerbang nilai `presensi_mapel_detail.status`.
///
/// Kosong berarti "belum ditandai" dan sengaja jatuh ke `Hadir` — itu bawaan
/// yang sama dengan `COALESCE(d.status, 'Hadir')` pada query roster dan dengan
/// tombol "Tandai Semua Hadir".
///
/// Nilai tak dikenal DITOLAK. Versi sebelumnya mengubahnya menjadi `Hadir`
/// secara diam-diam, sehingga bug klien atau nilai status baru akan menandai
/// siswa yang justru tidak hadir sebagai HADIR tanpa satu pun tanda — gagal ke
/// arah yang paling merugikan. CHECK constraint SQLite dan validator Zod
/// sama-sama mengeja kelima nilai ini; menolak di sini membuat ketiganya
/// sepakat dan memberi pesan yang bisa ditindaklanjuti operator.
fn class_status(raw: &str) -> Result<&str, CommandError> {
    match raw {
        "" => Ok("Hadir"),
        "Hadir" | "Izin" | "Sakit" | "Alfa" | "Dispensasi" => Ok(raw),
        other => Err(CommandError::new(
            "VALIDATION_ERROR",
            format!(
                "Status kehadiran '{other}' tidak dikenal. Gunakan Hadir, Izin, Sakit, Alfa, atau Dispensasi."
            ),
        )),
    }
}

/// Batas STRUKTURAL jam pelajaran — pagar terluar, bukan kebijakan sekolah.
///
/// Angka ini hanya menjaga agar teks asing tidak masuk ke kolom yang ikut
/// disinkronkan; jumlah jam pelajaran yang benar-benar dipakai sebuah sekolah
/// diatur terpisah lewat `jp_max_per_hari` di `setting_gex_system`. Keduanya
/// dipisah karena sifatnya berbeda: yang ini melindungi database dan karena itu
/// dieja di kode, yang satu lagi keputusan sekolah dan bisa diubah tanpa
/// memasang ulang aplikasi.
///
/// Dinaikkan dari 12 ke 20: pesantren dan sekolah berasrama benar-benar punya
/// jam pelajaran sampai belasan, dan batas lama menguncinya tanpa alasan
/// teknis apa pun. Cerminan `MAX_JAM_KE` di `class-attendance.ts`.
const MAX_JAM_KE: u32 = 20;

/// Jenis baris pada jadwal bel sekolah. Cerminan `JENIS_JAM_PELAJARAN` di
/// `class-attendance.ts`, dan WAJIB sama dengan CHECK constraint tabelnya.
/// `Pulang` (v60) hanya penanda bel pulang: tanpa nomor dan tanpa jam selesai.
const JENIS_JAM_PELAJARAN: &[&str] = &["KBM", "Istirahat", "Upacara", "Ekstrakurikuler", "Pulang"];

/// Suara bel per baris (v60). Kolomnya tanpa CHECK supaya nada baru tidak
/// menuntut rebuild tabel; nilai asing ditolak di sini. Cerminan `SUARA_BEL`.
const SUARA_BEL: &[&str] = &[
    "nada-1",
    "nada-2",
    "nada-3",
    "mp3-1",
    "mp3-2",
    "mp3-3",
    "pengumuman",
];

/// Kosong jatuh ke nada bawaan, nilai asing `None`. Cerminan `normalizeSuaraBel`.
pub fn normalize_suara_bel(raw: &str) -> Option<&'static str> {
    let value = raw.trim();
    if value.is_empty() {
        return Some(SUARA_BEL[0]);
    }
    SUARA_BEL.iter().copied().find(|suara| *suara == value)
}

/// Jam selesai yang disimpan: baris `Pulang` hanya punya satu pukul, jenis
/// lain wajib selesai sesudah mulai. Cerminan `aturJamSelesaiBel`.
pub fn atur_jam_selesai_bel(jenis: &str, mulai: &str, selesai: &str) -> Result<String, String> {
    if jenis == "Pulang" {
        return Ok(mulai.to_owned());
    }
    if selesai <= mulai {
        return Err("Jam selesai harus lebih lambat daripada jam mulai.".to_owned());
    }
    Ok(selesai.to_owned())
}

/// Normalisasi jam dinding `HH:MM` pada jadwal bel.
///
/// Menerima `7:5` dan mengembalikan `07:05`, karena orang mengetik jam seperti
/// itu; menolak apa pun yang bukan jam. Kolomnya TEKS dan ikut disinkronkan,
/// jadi satu ejaan bebas akan membuat pengurutan bel berantakan di perangkat
/// lain tanpa pesan apa pun.
///
/// Cerminan `normalizeJamBel` di `class-attendance.ts`; keduanya diuji dengan
/// vektor yang sama.
pub fn normalize_jam_bel(raw: &str) -> Option<String> {
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    let (jam_text, menit_text) = compact.split_once(':')?;

    let angka = |bagian: &str| -> Option<u32> {
        if bagian.is_empty()
            || bagian.len() > 2
            || !bagian.chars().all(|c| c.is_ascii_digit())
        {
            return None;
        }
        bagian.parse::<u32>().ok()
    };

    let jam = angka(jam_text)?;
    let menit = angka(menit_text)?;
    if jam > 23 || menit > 59 {
        return None;
    }
    Some(format!("{jam:02}:{menit:02}"))
}

/// Kunci `setting_gex_system` untuk jumlah jam pelajaran per hari.
pub const JP_MAX_PER_DAY_SETTING_KEY: &str = "jp_max_per_hari";

/// Kunci `setting_gex_system` untuk lama satu jam pelajaran (menit).
pub const JP_DURATION_SETTING_KEY: &str = "jp_durasi_menit";

/// Jumlah jam pelajaran per hari bila sekolah belum mengaturnya.
pub const DEFAULT_JP_MAX_PER_DAY: u32 = 12;

/// Lama satu jam pelajaran bila sekolah belum mengaturnya (menit).
pub const DEFAULT_JP_DURATION_MINUTES: u32 = 45;

/// Membaca `jp_max_per_hari` dari nilai mentah `setting_gex_system`.
///
/// Nilai yang hilang, bukan angka, atau di luar `1..MAX_JAM_KE` jatuh ke bawaan
/// — BUKAN ke nol dan bukan ke batas struktural. Nol akan membuat setiap
/// presensi ditolak, dan batas struktural akan diam-diam melonggarkan kebijakan
/// sekolah yang justru sedang salah tulis.
///
/// Cerminan `parseJpMaxPerDay` di `class-attendance.ts`; keduanya diuji dengan
/// vektor yang sama.
pub fn jp_max_per_day(raw: Option<&str>) -> u32 {
    raw.and_then(|value| value.trim().parse::<u32>().ok())
        .filter(|value| (1..=MAX_JAM_KE).contains(value))
        .unwrap_or(DEFAULT_JP_MAX_PER_DAY)
}

/// Membaca `jp_durasi_menit`. Angka ini TIDAK mengubah nominal gaji: honor guru
/// dibayar per jam pelajaran, bukan per menit.
///
/// Cerminan `parseJpDuration` di `class-attendance.ts`.
pub fn jp_duration_minutes(raw: Option<&str>) -> u32 {
    raw.and_then(|value| value.trim().parse::<u32>().ok())
        .filter(|value| (1..=240).contains(value))
        .unwrap_or(DEFAULT_JP_DURATION_MINUTES)
}

/// Kunci pengaturan JP milik satu unit (v60). Cerminan `jpUnitKey`.
pub fn jp_unit_key(base: &str, id_unit: &str) -> String {
    format!("{base}:{id_unit}")
}

/// Batas JP sebuah unit: nilai unitnya bila sah, kalau tidak nilai sekolah
/// (bukan bawaan 12). Cerminan `parseJpMaxForUnit`; vektor sama.
pub fn jp_max_for_unit(unit_raw: Option<&str>, sekolah_raw: Option<&str>) -> u32 {
    unit_raw
        .and_then(|value| value.trim().parse::<u32>().ok())
        .filter(|value| (1..=MAX_JAM_KE).contains(value))
        .unwrap_or_else(|| jp_max_per_day(sekolah_raw))
}

/// Lama JP sebuah unit, pola yang sama. Cerminan `parseJpDurationForUnit`.
pub fn jp_duration_for_unit(unit_raw: Option<&str>, sekolah_raw: Option<&str>) -> u32 {
    unit_raw
        .and_then(|value| value.trim().parse::<u32>().ok())
        .filter(|value| (1..=240).contains(value))
        .unwrap_or_else(|| jp_duration_minutes(sekolah_raw))
}

fn read_setting(conn: &rusqlite::Connection, key: &str) -> Result<Option<String>, CommandError> {
    conn.query_row(
        "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .map_err(|_| CommandError::internal())
}

/// Unit sebuah rombel (v60), `None` bila belum diatur.
fn rombel_unit(conn: &rusqlite::Connection, id_rombel: &str) -> Result<Option<String>, CommandError> {
    Ok(conn
        .query_row(
            "SELECT id_unit FROM akademik_rombel WHERE id_rombel = ?1;",
            params![id_rombel],
            |row| row.get::<_, Option<String>>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?
        .flatten()
        .map(|unit| unit.trim().to_owned())
        .filter(|unit| !unit.is_empty()))
}

fn assert_unit_exists(conn: &rusqlite::Connection, id_unit: &str) -> Result<(), CommandError> {
    let ada: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_unit WHERE id_unit = ?1);",
            params![id_unit],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    if !ada {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Unit tidak ditemukan. Muat ulang daftar unit.",
        ));
    }
    Ok(())
}

/// Jadwal bel sekolah, urut menurut jam pelajaran lalu jam mulai.
///
/// Tanpa LIMIT: satu baris per jam pelajaran per hari sekolah — dibatasi
/// `jp_max_per_hari` ditambah beberapa baris istirahat, bukan oleh waktu.
pub fn list_lesson_periods(state: &MobileState) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id_jam_pelajaran, jam_ke, jam_mulai, jam_selesai, jenis,
                   COALESCE(keterangan, ''), is_aktif, created_at, updated_at,
                   id_unit, hari, bunyi, COALESCE(suara, 'nada-1')
            FROM akademik_jam_pelajaran
            ORDER BY COALESCE(hari, 0), jam_mulai, jam_ke;
            "#,
        )
        .map_err(|_| CommandError::internal())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(json!({
                "id_jam_pelajaran": row.get::<_, String>(0)?,
                "jam_ke": row.get::<_, i64>(1)?,
                "jam_mulai": row.get::<_, String>(2)?,
                "jam_selesai": row.get::<_, String>(3)?,
                "jenis": row.get::<_, String>(4)?,
                "keterangan": row.get::<_, String>(5)?,
                "is_aktif": row.get::<_, i64>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "updated_at": row.get::<_, String>(8)?,
                "id_unit": row.get::<_, Option<String>>(9)?,
                "hari": row.get::<_, Option<i64>>(10)?,
                "bunyi": row.get::<_, i64>(11)?,
                "suara": row.get::<_, String>(12)?,
            }))
        })
        .map_err(|_| CommandError::internal())?;

    Ok(Value::Array(rows.flatten().collect()))
}

/// Nomor `jam_ke` yang disimpan untuk sebuah baris jadwal bel.
///
/// Hanya baris KBM yang bernomor: Istirahat dan Upacara tidak memakan nomor jam
/// pelajaran, kalau tidak, pelajaran jam 3-5 yang melewati istirahat terhitung
/// 3 JP. Baris non-KBM diurutkan menurut pukulnya dan disimpan dengan nomor 1
/// hanya karena kolomnya wajib terisi (CHECK `jam_ke >= 1`).
///
/// Cerminan `aturNomorJamBel` di `validations/class-attendance.ts`; keduanya
/// diuji dengan vektor yang sama.
pub fn atur_nomor_jam_bel(jenis: &str, jam_ke: i64, batas: i64) -> Result<i64, String> {
    if jenis != "KBM" {
        return Ok(1);
    }
    if jam_ke < 1 || jam_ke > batas {
        return Err(format!(
            "Jam pelajaran harus di antara 1 dan {batas}, sesuai Pengaturan."
        ));
    }
    Ok(jam_ke)
}

/// Menyimpan satu baris jadwal bel.
pub fn save_lesson_period(state: &MobileState, draft: &Value) -> Result<Value, CommandError> {
    let id_masuk = text(draft, "id_jam_pelajaran").to_owned();
    let is_new = id_masuk.is_empty();
    let id = if is_new {
        new_attendance_id("jp_")
    } else {
        id_masuk
    };

    let jam_ke_masuk = integer(draft, "jam_ke", 0);
    let jenis = {
        let value = text(draft, "jenis");
        let value = if value.is_empty() { "KBM" } else { value };
        if !JENIS_JAM_PELAJARAN.contains(&value) {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                "Jenis jam pelajaran tidak dikenal.",
            ));
        }
        value.to_owned()
    };
    let jam_mulai = normalize_jam_bel(text(draft, "jam_mulai")).ok_or_else(|| {
        CommandError::new(
            "VALIDATION_ERROR",
            "Jam mulai harus berbentuk jam, misalnya 07:00.",
        )
    })?;
    // Baris Pulang tidak punya jam selesai; jenis lain wajib mengisinya.
    let jam_selesai = if jenis == "Pulang" {
        jam_mulai.clone()
    } else {
        normalize_jam_bel(text(draft, "jam_selesai")).ok_or_else(|| {
            CommandError::new(
                "VALIDATION_ERROR",
                "Jam selesai harus berbentuk jam, misalnya 07:45.",
            )
        })?
    };
    let keterangan = optional_text(draft, "keterangan");
    let is_aktif = if integer(draft, "is_aktif", 1) == 0 { 0 } else { 1 };
    // Cakupan bel (v60): kosong = semua unit / setiap hari.
    let id_unit = optional_text(draft, "id_unit");
    let hari = match draft.get("hari") {
        None | Some(Value::Null) => None,
        Some(value) => match value.as_i64() {
            Some(hari) if (1..=7).contains(&hari) => Some(hari),
            _ => {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    "Hari harus di antara 1 (Senin) dan 7 (Minggu), atau kosong untuk setiap hari.",
                ))
            }
        },
    };
    let bunyi = if integer(draft, "bunyi", 1) == 0 { 0 } else { 1 };
    let suara = normalize_suara_bel(text(draft, "suara")).ok_or_else(|| {
        CommandError::new("VALIDATION_ERROR", "Suara bel tidak dikenal.")
    })?;

    let mut conn = storage::database(&state.data_dir)?;
    if let Some(unit) = id_unit.as_deref() {
        assert_unit_exists(&conn, unit)?;
    }
    let batas = configured_jp_max(&conn, id_unit.as_deref())?;
    let jam_ke = atur_nomor_jam_bel(&jenis, jam_ke_masuk, i64::from(batas))
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    // Jam selesai yang lebih awal daripada jam mulai bukan sekadar salah ketik:
    // ia membuat durasi negatif di layar dan pengurutan bel yang tidak masuk
    // akal. Bel yang melewati tengah malam tidak didukung — sekolah tidak
    // punya jam pelajaran seperti itu, dan menebaknya akan memaksa setiap
    // pembaca menebak hal yang sama.
    let jam_selesai = atur_jam_selesai_bel(&jenis, &jam_mulai, &jam_selesai)
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;

    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    // Keunikan jam pelajaran ditegakkan di APLIKASI, bukan skema: tabelnya
    // sengaja tanpa UNIQUE supaya push dari perangkat offline tidak macet. Hanya
    // antar baris KBM, karena baris lain tidak bernomor (`atur_nomor_jam_bel`),
    // dan hanya dalam cakupan unit + hari yang sama.
    let bentrok: bool = tx
        .prepare(
            "SELECT 1 FROM akademik_jam_pelajaran
             WHERE jam_ke = ?1 AND id_jam_pelajaran <> ?2 AND is_aktif = 1
               AND jenis = 'KBM'
               AND COALESCE(id_unit, '') = COALESCE(?3, '')
               AND COALESCE(hari, 0) = COALESCE(?4, 0)
             LIMIT 1;",
        )
        .map_err(|_| CommandError::internal())?
        .exists(params![jam_ke, id, id_unit, hari])
        .map_err(|_| CommandError::internal())?;
    if bentrok && is_aktif == 1 && jenis == "KBM" {
        return Err(CommandError::new(
            "DUPLICATE_PERIOD",
            format!("Jam pelajaran ke-{jam_ke} sudah terdaftar pada jadwal bel."),
        ));
    }

    let now = sqlite_now(&tx);
    let created_at = tx
        .query_row(
            "SELECT created_at FROM akademik_jam_pelajaran WHERE id_jam_pelajaran = ?1;",
            params![id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?
        .unwrap_or_else(|| now.clone());

    tx.execute(
        r#"
        INSERT INTO akademik_jam_pelajaran (
            id_jam_pelajaran, jam_ke, jam_mulai, jam_selesai, jenis,
            keterangan, is_aktif, created_at, updated_at,
            id_unit, hari, bunyi, suara
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        ON CONFLICT(id_jam_pelajaran) DO UPDATE SET
            jam_ke = excluded.jam_ke,
            jam_mulai = excluded.jam_mulai,
            jam_selesai = excluded.jam_selesai,
            jenis = excluded.jenis,
            keterangan = excluded.keterangan,
            is_aktif = excluded.is_aktif,
            updated_at = excluded.updated_at,
            id_unit = excluded.id_unit,
            hari = excluded.hari,
            bunyi = excluded.bunyi,
            suara = excluded.suara;
        "#,
        params![
            id,
            jam_ke,
            jam_mulai,
            jam_selesai,
            jenis,
            keterangan,
            is_aktif,
            created_at,
            now,
            id_unit,
            hari,
            bunyi,
            suara
        ],
    )
    .map_err(|_| CommandError::new("SAVE_FAILED", "Gagal menyimpan jadwal jam pelajaran."))?;

    let client_id = sync::ensure_client_id(state)?;
    let op = if is_new { "create" } else { "update" };
    sync::enqueue(
        &tx,
        &client_id,
        "academic-period",
        op,
        &id,
        &json!({
            "id_jam_pelajaran": id,
            "jam_ke": jam_ke,
            "jam_mulai": jam_mulai,
            "jam_selesai": jam_selesai,
            "jenis": jenis,
            "keterangan": keterangan,
            "is_aktif": is_aktif,
            "created_at": created_at,
            "updated_at": now,
            "id_unit": id_unit,
            "hari": hari,
            "bunyi": bunyi,
            "suara": suara,
        }),
        None,
    )?;

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "id_jam_pelajaran": id }))
}

/// Menghapus satu baris jadwal bel.
///
/// Tidak ada pemeriksaan "sedang dipakai": jadwal bel hanya KETERANGAN, dan
/// presensi yang sudah tersimpan memegang `jam_ke`-nya sendiri. Menghapus
/// barisnya membuat pukulnya berhenti ditampilkan, bukan merusak presensi.
pub fn delete_lesson_period(state: &MobileState, id: &str) -> Result<Value, CommandError> {
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    tx.execute(
        "DELETE FROM akademik_jam_pelajaran WHERE id_jam_pelajaran = ?1;",
        params![id],
    )
    .map_err(|_| CommandError::new("DELETE_FAILED", "Gagal menghapus jadwal jam pelajaran."))?;

    let client_id = sync::ensure_client_id(state)?;
    sync::enqueue(
        &tx,
        &client_id,
        "academic-period",
        "delete",
        id,
        &json!({ "id_jam_pelajaran": id }),
        None,
    )?;

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true }))
}

/// Pengaturan jam pelajaran sekolah: jumlah per hari dan lama satu jam.
///
/// Dibaca bersama supaya layar presensi hanya melakukan satu panggilan.
///
/// `id_unit` (v60) membaca pengaturan unit itu dengan cadangan nilai sekolah;
/// `khususUnit` memberi tahu layar apakah unit itu sudah punya nilainya sendiri.
pub fn get_jp_settings(state: &MobileState, id_unit: Option<&str>) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let unit = id_unit.map(str::trim).filter(|unit| !unit.is_empty());
    let max_sekolah = read_setting(&conn, JP_MAX_PER_DAY_SETTING_KEY)?;
    let durasi_sekolah = read_setting(&conn, JP_DURATION_SETTING_KEY)?;
    let (max_unit, durasi_unit) = match unit {
        Some(unit) => (
            read_setting(&conn, &jp_unit_key(JP_MAX_PER_DAY_SETTING_KEY, unit))?,
            read_setting(&conn, &jp_unit_key(JP_DURATION_SETTING_KEY, unit))?,
        ),
        None => (None, None),
    };

    Ok(json!({
        "maxPerHari": jp_max_for_unit(max_unit.as_deref(), max_sekolah.as_deref()),
        "durasiMenit": jp_duration_for_unit(durasi_unit.as_deref(), durasi_sekolah.as_deref()),
        "batasStruktural": MAX_JAM_KE,
        "khususUnit": max_unit.is_some() || durasi_unit.is_some(),
        "kunciJadwalAktif": super::hari_khusus::baca_kbm_kunci_jadwal(&conn),
    }))
}

/// Menyimpan kedua pengaturan jam pelajaran.
///
/// Keduanya hidup di `setting_gex_system` yang ikut sinkronisasi: ini kebijakan
/// sekolah, bukan setelan perangkat, sehingga TIDAK boleh masuk
/// `sync::DEVICE_LOCAL_SETTING_KEYS`. Dengan `id_unit` (v60) nilainya disimpan
/// di kunci unit itu, dan kunci sekolah tidak disentuh.
pub fn save_jp_settings(
    state: &MobileState,
    max_per_hari: i64,
    durasi_menit: i64,
    id_unit: Option<&str>,
) -> Result<Value, CommandError> {
    if !(1..=i64::from(MAX_JAM_KE)).contains(&max_per_hari) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            format!("Jumlah jam pelajaran per hari harus di antara 1 dan {MAX_JAM_KE}."),
        ));
    }
    if !(1..=240).contains(&durasi_menit) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Lama satu jam pelajaran harus di antara 1 dan 240 menit.",
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let unit = id_unit.map(str::trim).filter(|unit| !unit.is_empty());
    if let Some(unit) = unit {
        assert_unit_exists(&conn, unit)?;
    }
    let kunci = |base: &str| match unit {
        Some(unit) => jp_unit_key(base, unit),
        None => base.to_owned(),
    };
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    for (key, value) in [
        (kunci(JP_MAX_PER_DAY_SETTING_KEY), max_per_hari.to_string()),
        (kunci(JP_DURATION_SETTING_KEY), durasi_menit.to_string()),
    ] {
        let key = key.as_str();
        tx.execute(
            "INSERT INTO setting_gex_system (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            params![key, value],
        )
        .map_err(|_| {
            CommandError::new("SAVE_FAILED", "Gagal menyimpan pengaturan jam pelajaran.")
        })?;

        // Antrean lama untuk kunci yang sama dibuang lebih dulu, sama seperti
        // `save_alfa_settings`: tanpa itu nilai lama yang gagal terkirim bisa
        // menyusul nilai baru dan mengembalikannya.
        let _ = tx.execute(
            "DELETE FROM desktop_sync_conflict WHERE domain = 'setting' AND entity_key = ?1;",
            params![key],
        );
        let _ = tx.execute(
            "DELETE FROM desktop_sync_outbox WHERE domain = 'setting' AND entity_key = ?1
             AND status IN ('pending', 'failed', 'conflict');",
            params![key],
        );

        sync::enqueue(
            &tx,
            &client_id,
            "setting",
            "update",
            key,
            &json!({ "key": key, "value": value }),
            None,
        )?;
    }

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({
        "sukses": true,
        "maxPerHari": max_per_hari,
        "durasiMenit": durasi_menit,
    }))
}

/// Batas jam pelajaran yang berlaku untuk sebuah unit (atau sekolah bila
/// `None`), dibaca dari database.
fn configured_jp_max(
    conn: &rusqlite::Connection,
    id_unit: Option<&str>,
) -> Result<u32, CommandError> {
    let sekolah = read_setting(conn, JP_MAX_PER_DAY_SETTING_KEY)?;
    let unit = match id_unit {
        Some(unit) => read_setting(conn, &jp_unit_key(JP_MAX_PER_DAY_SETTING_KEY, unit))?,
        None => None,
    };
    Ok(jp_max_for_unit(unit.as_deref(), sekolah.as_deref()))
}

/// Normalisasi dan validasi `presensi_mapel.jam_ke`.
///
/// Kolomnya TEKS, dan itu memang benar — nilainya bukan sekadar angka melainkan
/// juga RENTANG untuk blok dua jam pelajaran (`1-2`, `3-4`). Mengubahnya menjadi
/// INTEGER akan memusnahkan bagian setelah tanda hubung.
///
/// Yang kurang selama ini hanyalah gerbang isinya: sebelumnya kolom ini hanya
/// diperiksa "tidak kosong", sehingga teks apa pun bisa masuk ke tabel yang ikut
/// disinkronkan. `CAST(jam_ke AS INTEGER)` pada pengurutan akan menilai teks
/// asing sebagai 0 dan menempatkannya di urutan paling depan.
///
/// Cerminan `normalizeJamKe` di `src/lib/validations/class-attendance.ts`;
/// keduanya diuji dengan vektor yang sama.
pub fn normalize_jam_ke(raw: &str) -> Result<String, CommandError> {
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    let tolak = || {
        CommandError::new(
            "VALIDATION_ERROR",
            format!(
                "Jam pelajaran '{raw}' tidak valid. Gunakan angka 1-{MAX_JAM_KE} atau rentang seperti 1-2."
            ),
        )
    };

    let angka = |bagian: &str| -> Option<u32> {
        if bagian.is_empty() || !bagian.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        bagian
            .parse::<u32>()
            .ok()
            .filter(|value| (1..=MAX_JAM_KE).contains(value))
    };

    match compact.split_once('-') {
        None => angka(&compact).map(|v| v.to_string()).ok_or_else(tolak),
        Some((awal, akhir)) => {
            let awal = angka(awal).ok_or_else(tolak)?;
            let akhir = angka(akhir).ok_or_else(tolak)?;
            if awal >= akhir {
                return Err(tolak());
            }
            Ok(format!("{awal}-{akhir}"))
        }
    }
}

/// Rentang `(awal, akhir)` dari sebuah `jam_ke`; angka tunggal `3` menjadi `(3, 3)`.
///
/// `None` untuk nilai yang tidak lolos `normalize_jam_ke` — termasuk baris lama
/// yang tersimpan sebelum gerbang itu ada. Pemanggil yang membandingkan dengan
/// baris tersimpan WAJIB memperlakukan `None` sebagai "tidak diketahui", bukan
/// sebagai bentrok: teks asing di satu baris lama tidak boleh mengunci seluruh
/// jadwal rombel itu dari presensi baru.
///
/// Cerminan `rentangJamKe` di `src/lib/validations/class-attendance.ts`;
/// keduanya diuji dengan vektor yang sama.
/// Gerbang `jam_ke` untuk modul lain (jadwal mengajar).
///
/// Dibuka lewat pembungkus, bukan dengan mengubah `normalize_jam_ke` menjadi
/// publik: aturannya tetap hidup di modul presensi, tempat ia dipakai pertama
/// kali dan diuji.
pub(crate) fn normalize_jam_ke_public(raw: &str) -> Result<String, CommandError> {
    normalize_jam_ke(raw)
}

/// Irisan `jam_ke` untuk modul lain (jadwal mengajar).
pub(crate) fn jam_ke_overlaps_public(a: &str, b: &str) -> bool {
    jam_ke_overlaps(a, b)
}

pub(crate) fn jam_ke_range(raw: &str) -> Option<(u32, u32)> {
    let normal = normalize_jam_ke(raw).ok()?;
    match normal.split_once('-') {
        None => normal.parse::<u32>().ok().map(|v| (v, v)),
        Some((awal, akhir)) => Some((awal.parse().ok()?, akhir.parse().ok()?)),
    }
}

/// Apakah dua `jam_ke` memakai setidaknya satu jam pelajaran yang sama?
///
/// Membandingkan IRISAN, bukan teks: `1-2` dan `2` sama-sama memakai jam ke-2.
/// Pemeriksaan duplikat lama mencocokkan teks persis, sehingga pasangan itu
/// lolos sebagai dua sesi dan jam ke-2 tercatat dua kali — begitu JP menjadi
/// dasar honor guru, itu berarti membayar satu jam dua kali.
///
/// Cerminan `jamKeBeririsan` di `src/lib/validations/class-attendance.ts`.
fn jam_ke_overlaps(a: &str, b: &str) -> bool {
    match (jam_ke_range(a), jam_ke_range(b)) {
        (Some((a_awal, a_akhir)), Some((b_awal, b_akhir))) => {
            a_awal <= b_akhir && b_awal <= a_akhir
        }
        _ => false,
    }
}

/// `jam_ke` sesi lain yang beririsan dengan sesi yang sedang disimpan.
///
/// Cakupannya sengaja (rombel, mapel, tanggal) — BUKAN seluruh rombel dan BUKAN
/// seluruh sesi guru:
/// - Dua MAPEL berbeda pada rombel dan jam yang sama itu sah: pelajaran Agama
///   memecah satu rombel menjadi PAI dan PAK yang berjalan bersamaan.
/// - Satu GURU pada dua rombel di jam yang sama juga sah: kelas gabungan
///   (Agama lintas rombel, PJOK) tetap butuh presensi per rombel.
///
/// Menolak keduanya akan memblokir presensi yang benar. Pembayaran ganda pada
/// kasus kedua dicegah di rekap honor, yang menghitung GABUNGAN jam per guru
/// per hari, bukan di sini.
///
/// Tidak ada `LIMIT`: dipatok `tanggal = ?` pada satu rombel dan satu mapel,
/// jadi hasilnya paling banyak beberapa sesi dalam sehari.
fn find_overlapping_session(
    conn: &rusqlite::Connection,
    id_tahun_ajaran: &str,
    id_rombel: &str,
    id_mapel: &str,
    tanggal: &str,
    jam_ke: &str,
    id_presensi: &str,
) -> Result<Option<String>, CommandError> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT jam_ke FROM presensi_mapel
            WHERE id_tahun_ajaran = ?1
              AND id_rombel = ?2
              AND id_mapel = ?3
              AND tanggal = ?4
              AND id_presensi_mapel <> ?5;
            "#,
        )
        .map_err(|_| CommandError::internal())?;
    let lain = stmt
        .query_map(
            params![id_tahun_ajaran, id_rombel, id_mapel, tanggal, id_presensi],
            |row| row.get::<_, String>(0),
        )
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .find(|tersimpan| jam_ke_overlaps(jam_ke, tersimpan));
    Ok(lain)
}

/// Ringkasan scan gerbang: SATU baris per (siswa, tanggal).
///
/// `absensi_harian` ber-PK `id_absensi AUTOINCREMENT` dengan `id_sesi` UNIQUE,
/// sehingga shift ber-`izinkan_multi_sesi` menghasilkan BEBERAPA baris untuk
/// satu orang pada satu tanggal. Menjoin tabel itu secara langsung menggandakan
/// setiap baris roster dan setiap baris anomali sebanyak jumlah sesinya — guru
/// akan melihat siswa yang sama dua kali di daftar presensi.
///
/// `hadir_gerbang` dihitung di sini supaya aturannya tidak perlu diulang di
/// setiap klausa WHERE, dan `NULLIF(TRIM(...))` menutup kasus `jam_masuk`
/// berisi string kosong yang lolos dari pemeriksaan `IS NOT NULL`.
///
/// `status_kehadiran` memakai MAX agar hasilnya deterministik; pada hari dengan
/// beberapa sesi, status yang "lebih berat" secara leksikografis (mis.
/// `Terlambat` di atas `Hadir`) yang ditampilkan.
const GATE_SUMMARY_SUBQUERY: &str = r#"(
            SELECT
                id_karyawan,
                tanggal,
                MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk,
                MAX(CASE
                      WHEN COALESCE(TRIM(jam_masuk), '') <> ''
                       AND COALESCE(status_kehadiran, '') <> 'Alfa'
                      THEN 1 ELSE 0
                    END) AS hadir_gerbang,
                MAX(COALESCE(status_kehadiran, '')) AS status_kehadiran
            FROM absensi_harian
            GROUP BY id_karyawan, tanggal
        )"#;

// ── 1. Daftar Sesi Presensi Mapel ──────────────────────────────────────────

pub fn list_class_attendance_sessions(
    state: &MobileState,
    params: &Value,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;

    let id_tahun_ajaran = optional_text(params, "id_tahun_ajaran");
    let id_rombel = optional_text(params, "id_rombel");
    let id_mapel = optional_text(params, "id_mapel");
    let id_guru = optional_text(params, "id_guru");
    let tanggal = optional_text(params, "tanggal");
    let start_date = optional_text(params, "start_date");
    let end_date = optional_text(params, "end_date");
    let limit = integer(params, "limit", 100).clamp(1, 500);

    let sql = r#"
        SELECT
            p.id_presensi_mapel,
            p.id_tahun_ajaran,
            COALESCE(ta.nama_tahun, '') AS nama_tahun,
            COALESCE(ta.semester, '') AS semester,
            p.id_rombel,
            COALESCE(r.nama_rombel, '') AS nama_rombel,
            COALESCE(r.tingkat, 0) AS tingkat,
            p.id_mapel,
            COALESCE(m.nama_mapel, '') AS nama_mapel,
            COALESCE(m.kode_mapel, '') AS kode_mapel,
            p.id_guru,
            COALESCE(g.nama, '') AS nama_guru,
            p.tanggal,
            p.jam_ke,
            p.materi_pokok,
            p.catatan,
            p.total_hadir,
            p.total_izin,
            p.total_sakit,
            p.total_alfa,
            p.total_dispensasi,
            p.created_at,
            p.updated_at
        FROM presensi_mapel p
        LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = p.id_tahun_ajaran
        LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
        LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
        LEFT JOIN master_data g ON g.id_unik = p.id_guru
        WHERE (?1 IS NULL OR p.id_tahun_ajaran = ?1)
          AND (?2 IS NULL OR p.id_rombel = ?2)
          AND (?3 IS NULL OR p.id_mapel = ?3)
          AND (?4 IS NULL OR p.id_guru = ?4)
          AND (?5 IS NULL OR p.tanggal = ?5)
          AND (?6 IS NULL OR p.tanggal >= ?6)
          AND (?7 IS NULL OR p.tanggal <= ?7)
        ORDER BY p.tanggal DESC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC, p.created_at DESC
        LIMIT ?8;
    "#;

    let mut stmt = conn.prepare(sql).map_err(|_| CommandError::internal())?;
    let rows = stmt
        .query_map(
            params![
                id_tahun_ajaran,
                id_rombel,
                id_mapel,
                id_guru,
                tanggal,
                start_date,
                end_date,
                limit
            ],
            |row| {
                Ok(json!({
                    "id_presensi_mapel": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "nama_tahun": row.get::<_, String>(2)?,
                    "semester": row.get::<_, String>(3)?,
                    "id_rombel": row.get::<_, String>(4)?,
                    "nama_rombel": row.get::<_, String>(5)?,
                    "tingkat": row.get::<_, i64>(6)?,
                    "id_mapel": row.get::<_, String>(7)?,
                    "nama_mapel": row.get::<_, String>(8)?,
                    "kode_mapel": row.get::<_, String>(9)?,
                    "id_guru": row.get::<_, String>(10)?,
                    "nama_guru": row.get::<_, String>(11)?,
                    "tanggal": row.get::<_, String>(12)?,
                    "jam_ke": row.get::<_, String>(13)?,
                    "materi_pokok": row.get::<_, Option<String>>(14)?,
                    "catatan": row.get::<_, Option<String>>(15)?,
                    "total_hadir": row.get::<_, i64>(16)?,
                    "total_izin": row.get::<_, i64>(17)?,
                    "total_sakit": row.get::<_, i64>(18)?,
                    "total_alfa": row.get::<_, i64>(19)?,
                    "total_dispensasi": row.get::<_, i64>(20)?,
                    "created_at": row.get::<_, String>(21)?,
                    "updated_at": row.get::<_, String>(22)?,
                }))
            },
        )
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    Ok(json!(rows))
}

// ── 2. Detail Sesi Presensi Mapel Beserta Roster Siswa ───────────────────────

pub fn get_class_attendance_detail(
    state: &MobileState,
    id_presensi_mapel: &str,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;

    let session_sql = r#"
        SELECT
            p.id_presensi_mapel,
            p.id_tahun_ajaran,
            COALESCE(ta.nama_tahun, '') AS nama_tahun,
            COALESCE(ta.semester, '') AS semester,
            p.id_rombel,
            COALESCE(r.nama_rombel, '') AS nama_rombel,
            COALESCE(r.tingkat, 0) AS tingkat,
            p.id_mapel,
            COALESCE(m.nama_mapel, '') AS nama_mapel,
            COALESCE(m.kode_mapel, '') AS kode_mapel,
            p.id_guru,
            COALESCE(g.nama, '') AS nama_guru,
            p.tanggal,
            p.jam_ke,
            p.materi_pokok,
            p.catatan,
            p.total_hadir,
            p.total_izin,
            p.total_sakit,
            p.total_alfa,
            p.total_dispensasi,
            p.created_at,
            p.updated_at
        FROM presensi_mapel p
        LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = p.id_tahun_ajaran
        LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
        LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
        LEFT JOIN master_data g ON g.id_unik = p.id_guru
        WHERE p.id_presensi_mapel = ?1
        LIMIT 1;
    "#;

    let session = conn
        .query_row(session_sql, params![id_presensi_mapel], |row| {
            Ok(json!({
                "id_presensi_mapel": row.get::<_, String>(0)?,
                "id_tahun_ajaran": row.get::<_, String>(1)?,
                "nama_tahun": row.get::<_, String>(2)?,
                "semester": row.get::<_, String>(3)?,
                "id_rombel": row.get::<_, String>(4)?,
                "nama_rombel": row.get::<_, String>(5)?,
                "tingkat": row.get::<_, i64>(6)?,
                "id_mapel": row.get::<_, String>(7)?,
                "nama_mapel": row.get::<_, String>(8)?,
                "kode_mapel": row.get::<_, String>(9)?,
                "id_guru": row.get::<_, String>(10)?,
                "nama_guru": row.get::<_, String>(11)?,
                "tanggal": row.get::<_, String>(12)?,
                "jam_ke": row.get::<_, String>(13)?,
                "materi_pokok": row.get::<_, Option<String>>(14)?,
                "catatan": row.get::<_, Option<String>>(15)?,
                "total_hadir": row.get::<_, i64>(16)?,
                "total_izin": row.get::<_, i64>(17)?,
                "total_sakit": row.get::<_, i64>(18)?,
                "total_alfa": row.get::<_, i64>(19)?,
                "total_dispensasi": row.get::<_, i64>(20)?,
                "created_at": row.get::<_, String>(21)?,
                "updated_at": row.get::<_, String>(22)?,
            }))
        })
        .map_err(|_| CommandError::new("NOT_FOUND", "Sesi presensi tidak ditemukan."))?;

    let id_rombel = session["id_rombel"].as_str().unwrap_or_default();
    let tanggal = session["tanggal"].as_str().unwrap_or_default();

    let details_sql = format!(
        r#"
        SELECT
            s.id_siswa,
            s.nis,
            s.nisn,
            s.nama_lengkap,
            s.jenis_kelamin,
            s.no_whatsapp_wali,
            s.nama_wali,
            d.id_detail,
            COALESCE(d.status, 'Hadir') AS status,
            COALESCE(d.catatan, '') AS catatan,
            ah.jam_masuk,
            ah.status_kehadiran AS gate_status
        FROM siswa_data s
        LEFT JOIN presensi_mapel_detail d
            ON d.id_presensi_mapel = ?1 AND d.id_siswa = s.id_siswa
        LEFT JOIN {gate} ah
            ON ah.id_karyawan = s.id_siswa AND ah.tanggal = ?2
        WHERE s.id_rombel = ?3 AND LOWER(TRIM(COALESCE(s.status, 'Aktif'))) = 'aktif'
        ORDER BY s.nama_lengkap ASC;
    "#,
        gate = GATE_SUMMARY_SUBQUERY
    );

    let mut stmt = conn
        .prepare(&details_sql)
        .map_err(|_| CommandError::internal())?;
    let details = stmt
        .query_map(params![id_presensi_mapel, tanggal, id_rombel], |row| {
            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nis": row.get::<_, Option<String>>(1)?,
                "nisn": row.get::<_, Option<String>>(2)?,
                "nama_lengkap": row.get::<_, String>(3)?,
                "jenis_kelamin": row.get::<_, Option<String>>(4)?,
                "no_whatsapp_wali": row.get::<_, Option<String>>(5)?,
                "nama_wali": row.get::<_, Option<String>>(6)?,
                "id_detail": row.get::<_, Option<String>>(7)?,
                "status": row.get::<_, String>(8)?,
                "catatan": row.get::<_, String>(9)?,
                "jam_masuk": row.get::<_, Option<String>>(10)?,
                "gate_status": row.get::<_, Option<String>>(11)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    Ok(json!({
        "session": session,
        "details": details,
    }))
}

// ── 3. Roster Siswa Kelas untuk Pembukaan Sesi Baru ──────────────────────────

pub fn get_roster_for_attendance(
    state: &MobileState,
    id_rombel: &str,
    tanggal: &str,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;

    let roster_sql = format!(
        r#"
        SELECT
            s.id_siswa,
            s.nis,
            s.nisn,
            s.nama_lengkap,
            s.jenis_kelamin,
            s.no_whatsapp_wali,
            s.nama_wali,
            ah.jam_masuk,
            ah.status_kehadiran AS gate_status
        FROM siswa_data s
        LEFT JOIN {gate} ah
            ON ah.id_karyawan = s.id_siswa AND ah.tanggal = ?1
        WHERE s.id_rombel = ?2 AND LOWER(TRIM(COALESCE(s.status, 'Aktif'))) = 'aktif'
        ORDER BY s.nama_lengkap ASC;
    "#,
        gate = GATE_SUMMARY_SUBQUERY
    );

    let mut stmt = conn
        .prepare(&roster_sql)
        .map_err(|_| CommandError::internal())?;
    let roster = stmt
        .query_map(params![tanggal, id_rombel], |row| {
            let jam_masuk = row.get::<_, Option<String>>(7)?;
            let gate_status = row.get::<_, Option<String>>(8)?;

            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nis": row.get::<_, Option<String>>(1)?,
                "nisn": row.get::<_, Option<String>>(2)?,
                "nama_lengkap": row.get::<_, String>(3)?,
                "jenis_kelamin": row.get::<_, Option<String>>(4)?,
                "no_whatsapp_wali": row.get::<_, Option<String>>(5)?,
                "nama_wali": row.get::<_, Option<String>>(6)?,
                "status": DEFAULT_ROSTER_STATUS,
                "catatan": "",
                "jam_masuk": jam_masuk,
                "gate_status": gate_status,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    Ok(json!(roster))
}

// Cakupan guru (audit keamanan Fase 3b, T-32).

/// Izin mencatat presensi atas nama guru mana pun. Kembar
/// `IZIN_PRESENSI_SEMUA_GURU` di `validations/cakupan-guru.ts`.
pub const IZIN_PRESENSI_SEMUA_GURU: &str = "class_attendance.manage_all";
/// Izin mengisi/menyunting jurnal untuk sesi guru mana pun. Kembar
/// `IZIN_JURNAL_SEMUA_GURU` di `validations/cakupan-guru.ts`.
pub const IZIN_JURNAL_SEMUA_GURU: &str = "teaching_journal.manage_all";
pub const PESAN_GURU_BELUM_TERTAUT: &str = "Akun ini belum tertaut ke data guru. Mintalah admin menautkannya, atau memberi izin mengisi untuk semua guru.";
pub const PESAN_ATAS_NAMA_SENDIRI: &str = "Presensi dan nilai hanya bisa dicatat atas nama Anda sendiri.";
pub const PESAN_SUNTING_PRESENSI_SENDIRI: &str = "Sesi presensi hanya bisa disunting oleh guru pemilik sesi atau pemegang izin untuk semua guru.";
pub const PESAN_HAPUS_PRESENSI_SENDIRI: &str = "Sesi presensi hanya bisa dihapus oleh guru pemilik sesi atau pemegang izin untuk semua guru.";
pub const PESAN_JURNAL_SENDIRI: &str = "Jurnal mengajar hanya bisa diisi atau diubah oleh guru pemilik sesi.";
pub const PESAN_HAPUS_JURNAL_SENDIRI: &str = "Jurnal mengajar hanya bisa dihapus oleh guru pemilik sesi atau pemegang izin untuk semua guru.";
pub const PESAN_JURNAL_SESI_TIDAK_COCOK: &str = "ID jurnal sudah tertaut ke sesi presensi lain dan tidak dapat dipindahkan.";

/// `id_guru` yang dipakai menyimpan. Pemegang izin semua guru memakai isian
/// apa adanya; selain itu isian harus kosong atau sama dengan akun sendiri.
/// Honor JP dihitung dari presensi berjurnal paraf, dan paraf dibubuhkan
/// penyimpannya, jadi tanpa ini guru bisa membuat sesi fiktif atas namanya.
/// Cermin `idGuruEfektif` di `validations/cakupan-guru.ts`, vektor sama.
pub fn id_guru_efektif(
    id_guru_isian: &str,
    semua_guru: bool,
    id_karyawan_sesi: Option<&str>,
) -> Result<String, &'static str> {
    let isian = id_guru_isian.trim();
    if semua_guru {
        return Ok(isian.to_owned());
    }
    let sesi = id_karyawan_sesi.unwrap_or("").trim();
    if sesi.is_empty() {
        return Err(PESAN_GURU_BELUM_TERTAUT);
    }
    if !isian.is_empty() && isian != sesi {
        return Err(PESAN_ATAS_NAMA_SENDIRI);
    }
    Ok(sesi.to_owned())
}

/// Hari ini dan batas paling lama (7 hari lalu), WIB. Kembar
/// `BATAS_TANGGAL_PRESENSI_SQL` di `validations/cakupan-guru.ts`.
pub(crate) const BATAS_TANGGAL_PRESENSI_SQL: &str = "SELECT date('now', '+7 hours') AS hari_ini, date('now', '+7 hours', '-7 days') AS batas_awal;";
pub const PESAN_TANGGAL_MASA_DEPAN: &str = "Presensi tidak bisa dicatat untuk tanggal yang belum tiba.";
pub const PESAN_TANGGAL_TERLALU_LAMA: &str = "Presensi lebih dari 7 hari lalu hanya bisa dicatat pemegang izin untuk semua guru.";
pub const PESAN_TANGGAL_JURNAL_MASA_DEPAN: &str = "Jurnal mengajar tidak bisa diisi untuk tanggal sesi yang belum tiba.";
pub const PESAN_TANGGAL_JURNAL_TERLALU_LAMA: &str = "Jurnal mengajar untuk sesi lebih dari 7 hari lalu hanya bisa diisi pemegang izin untuk semua guru.";
pub const PESAN_HAPUS_PRESENSI_MASA_DEPAN: &str = "Presensi tidak bisa dihapus untuk tanggal yang belum tiba.";
pub const PESAN_HAPUS_PRESENSI_TERLALU_LAMA: &str = "Presensi lebih dari 7 hari lalu hanya bisa dihapus pemegang izin untuk semua guru.";
pub const PESAN_HAPUS_JURNAL_MASA_DEPAN: &str = "Jurnal mengajar tidak bisa dihapus untuk sesi tanggal yang belum tiba.";
pub const PESAN_HAPUS_JURNAL_TERLALU_LAMA: &str = "Jurnal mengajar untuk sesi lebih dari 7 hari lalu hanya bisa dihapus pemegang izin untuk semua guru.";
pub const PESAN_TANGGAL_TIDAK_VALID: &str = "Format tanggal harus YYYY-MM-DD yang valid.";

/// Tanpa izin semua guru, tanggal presensi tidak boleh di masa depan dan tidak
/// lebih lama dari 7 hari (T-36): sesi fiktif tanggal lampau tetap memberi
/// honor JP. Cermin `tanggalPresensiDitolak`, vektor sama.
pub fn tanggal_presensi_ditolak(
    tanggal: &str,
    semua_guru: bool,
    hari_ini: &str,
    batas_awal: &str,
) -> Option<&'static str> {
    let tanggal = tanggal.trim();
    if !super::time_policy::is_calendar_date(tanggal) {
        return Some(PESAN_TANGGAL_TIDAK_VALID);
    }
    if semua_guru {
        return None;
    }
    if tanggal > hari_ini {
        return Some(PESAN_TANGGAL_MASA_DEPAN);
    }
    if tanggal < batas_awal {
        return Some(PESAN_TANGGAL_TERLALU_LAMA);
    }
    None
}

/// Tanpa izin semua guru, jurnal mengajar hanya bisa diisi untuk sesi hari ini
/// s.d. 7 hari lalu (T-63). Cermin `tanggalJurnalDitolak`, vektor sama.
pub fn tanggal_jurnal_ditolak(
    tanggal: &str,
    semua_guru: bool,
    hari_ini: &str,
    batas_awal: &str,
) -> Option<&'static str> {
    let tanggal = tanggal.trim();
    if !super::time_policy::is_calendar_date(tanggal) {
        return Some(PESAN_TANGGAL_TIDAK_VALID);
    }
    if semua_guru {
        return None;
    }
    if tanggal > hari_ini {
        return Some(PESAN_TANGGAL_JURNAL_MASA_DEPAN);
    }
    if tanggal < batas_awal {
        return Some(PESAN_TANGGAL_JURNAL_TERLALU_LAMA);
    }
    None
}

pub fn tanggal_hapus_presensi_ditolak(
    tanggal: &str,
    semua_guru: bool,
    hari_ini: &str,
    batas_awal: &str,
) -> Option<&'static str> {
    if semua_guru {
        return None;
    }
    let tanggal = tanggal.trim();
    if !super::time_policy::is_calendar_date(tanggal) {
        return Some(PESAN_TANGGAL_TIDAK_VALID);
    }
    if tanggal > hari_ini {
        return Some(PESAN_HAPUS_PRESENSI_MASA_DEPAN);
    }
    if tanggal < batas_awal {
        return Some(PESAN_HAPUS_PRESENSI_TERLALU_LAMA);
    }
    None
}

pub fn tanggal_hapus_jurnal_ditolak(
    tanggal: &str,
    semua_guru: bool,
    hari_ini: &str,
    batas_awal: &str,
) -> Option<&'static str> {
    if semua_guru {
        return None;
    }
    let tanggal = tanggal.trim();
    if !super::time_policy::is_calendar_date(tanggal) {
        return Some(PESAN_TANGGAL_TIDAK_VALID);
    }
    if tanggal > hari_ini {
        return Some(PESAN_HAPUS_JURNAL_MASA_DEPAN);
    }
    if tanggal < batas_awal {
        return Some(PESAN_HAPUS_JURNAL_TERLALU_LAMA);
    }
    None
}

/// Pemeriksaan kepemilikan sesi/jurnal yang sudah tersimpan (T-62, T-63, T-64).
/// Cermin `pemilikSesiDitolak`, vektor sama.
pub fn pemilik_sesi_ditolak(
    id_guru_pemilik: &str,
    semua_guru: bool,
    id_karyawan_sesi: Option<&str>,
    pesan_bukan_pemilik: &'static str,
) -> Option<&'static str> {
    if semua_guru {
        return None;
    }
    let sesi = id_karyawan_sesi.unwrap_or("").trim();
    if sesi.is_empty() {
        return Some(PESAN_GURU_BELUM_TERTAUT);
    }
    if id_guru_pemilik.trim() != sesi {
        return Some(pesan_bukan_pemilik);
    }
    None
}

/// Nama penandatangan jurnal efektif (T-63). Cermin `parafNamaEfektif`,
/// vektor sama.
pub fn paraf_nama_efektif(
    isian: Option<&str>,
    semua_guru: bool,
    nama_guru_sesi: Option<&str>,
    nama_operator_sesi: Option<&str>,
) -> Option<String> {
    if semua_guru {
        return isian
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
    }
    if let Some(nama) = nama_guru_sesi.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(nama.to_owned());
    }
    nama_operator_sesi
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// Terapkan `tanggal_presensi_ditolak` dengan jam database lokal. Di
/// Desktop/Mobile itu jam perangkat, yang dijaga jam acuan scanner (T-02).
pub fn periksa_tanggal_presensi(
    state: &MobileState,
    draft: &Value,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    let semua = operator.is_superadmin
        || operator.permissions.iter().any(|p| p == IZIN_PRESENSI_SEMUA_GURU);
    let (hari_ini, batas_awal): (String, String) = storage::database(&state.data_dir)?
        .query_row(BATAS_TANGGAL_PRESENSI_SQL, [], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|_| CommandError::internal())?;
    let tanggal = draft.get("tanggal").and_then(Value::as_str).unwrap_or("");
    match tanggal_presensi_ditolak(tanggal, semua, &hari_ini, &batas_awal) {
        Some(pesan) => Err(CommandError::new("VALIDATION_ERROR", pesan)),
        None => Ok(()),
    }
}

/// Tulis `id_guru` efektif ke draft presensi (objek JSON) sebelum disimpan.
pub fn cakupkan_draft(
    draft: &mut Value,
    operator: &super::models::OperatorUser,
    izin_semua: &str,
) -> Result<(), CommandError> {
    let semua = operator.is_superadmin || operator.permissions.iter().any(|p| p == izin_semua);
    let isian = draft.get("id_guru").and_then(Value::as_str).unwrap_or("").to_owned();
    let id_guru = id_guru_efektif(&isian, semua, operator.id_karyawan.as_deref())
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    if let Some(objek) = draft.as_object_mut() {
        objek.insert("id_guru".to_owned(), json!(id_guru));
    }
    Ok(())
}

/// Cakupan sunting sesi presensi lama (T-62): tanpa izin semua guru, sesi yang
/// sudah tersimpan hanya bisa disunting pemilik aslinya dan selama tanggal
/// aslinya masih dalam jendela 7 hari. Cermin `periksaSuntingPresensi` TS.
pub fn periksa_sunting_presensi(
    state: &MobileState,
    draft: &Value,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    let semua = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == IZIN_PRESENSI_SEMUA_GURU);
    if semua {
        return Ok(());
    }
    let id = text(draft, "id_presensi_mapel");
    if id.is_empty() {
        return Ok(());
    }
    let conn = storage::database(&state.data_dir)?;
    let lama: Option<(String, String)> = conn
        .query_row(
            "SELECT id_guru, tanggal FROM presensi_mapel WHERE id_presensi_mapel = ?1 LIMIT 1;",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let Some((id_guru_lama, tanggal_lama)) = lama else {
        return Ok(());
    };
    if let Some(pesan) = pemilik_sesi_ditolak(
        &id_guru_lama,
        false,
        operator.id_karyawan.as_deref(),
        PESAN_SUNTING_PRESENSI_SENDIRI,
    ) {
        return Err(CommandError::new("DESKTOP_ACCESS_DENIED", pesan));
    }
    let (hari_ini, batas_awal): (String, String) = conn
        .query_row(BATAS_TANGGAL_PRESENSI_SQL, [], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|_| CommandError::internal())?;
    if let Some(pesan) = tanggal_presensi_ditolak(&tanggal_lama, false, &hari_ini, &batas_awal) {
        return Err(CommandError::new("VALIDATION_ERROR", pesan));
    }
    Ok(())
}

/// Cakupan hapus sesi presensi (T-64): tanpa izin semua guru, hanya sesi milik
/// sendiri yang boleh dihapus. Cermin `periksaHapusPresensi` TS.
pub fn periksa_hapus_presensi(
    state: &MobileState,
    id_presensi_mapel: &str,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    let semua = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == IZIN_PRESENSI_SEMUA_GURU);
    if semua {
        return Ok(());
    }
    let sesi = operator.id_karyawan.as_deref().unwrap_or("").trim();
    if sesi.is_empty() {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            PESAN_GURU_BELUM_TERTAUT,
        ));
    }
    let conn = storage::database(&state.data_dir)?;
    let lama: Option<(String, String)> = conn
        .query_row(
            "SELECT id_guru, tanggal FROM presensi_mapel WHERE id_presensi_mapel = ?1 LIMIT 1;",
            params![id_presensi_mapel.trim()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let Some((id_guru_lama, tanggal_lama)) = lama else {
        return Ok(());
    };
    if let Some(pesan) = pemilik_sesi_ditolak(
        &id_guru_lama,
        false,
        Some(sesi),
        PESAN_HAPUS_PRESENSI_SENDIRI,
    ) {
        return Err(CommandError::new("DESKTOP_ACCESS_DENIED", pesan));
    }
    let (hari_ini, batas_awal): (String, String) = conn
        .query_row(BATAS_TANGGAL_PRESENSI_SQL, [], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|_| CommandError::internal())?;
    if let Some(pesan) = tanggal_hapus_presensi_ditolak(&tanggal_lama, false, &hari_ini, &batas_awal)
    {
        return Err(CommandError::new("VALIDATION_ERROR", pesan));
    }
    Ok(())
}

// ── 4. Simpan Sesi Presensi & Detail Roster (Atomic Transaksi + Outbox) ──────

/// Ambil daftar `jam_ke` dari `jadwal_mengajar` aktif maupun penugasan pengganti
/// (`hr_jp_penanganan`) yang sah untuk guru pada `(ta, guru, rombel, mapel, hari, tanggal)`.
/// Teksnya harfiah sama dengan `JADWAL_GURU_SESI_SQL` di `validations/class-attendance.ts`.
pub const JADWAL_GURU_SESI_SQL: &str = "SELECT jd.jam_ke AS jam_ke FROM jadwal_mengajar jd WHERE COALESCE(jd.is_aktif, 1) = 1 AND jd.id_tahun_ajaran = ?1 AND jd.id_guru = ?2 AND jd.id_rombel = ?3 AND jd.id_mapel = ?4 AND jd.hari = ?5 UNION ALL SELECT CASE WHEN h.jam_ke IS NULL OR TRIM(h.jam_ke) = '' THEN '*' ELSE TRIM(h.jam_ke) END AS jam_ke FROM hr_jp_penanganan h JOIN hr_pengajuan p ON p.id_pengajuan = h.id_pengajuan WHERE h.tanggal = ?6 AND h.tanggal BETWEEN p.tanggal_mulai AND p.tanggal_selesai AND h.id_guru_pengganti = ?2 AND h.id_guru_pengganti <> p.id_karyawan AND h.status IN ('Diganti', 'Digabung') AND COALESCE(h.id_rombel, ?3) = ?3 AND COALESCE(h.id_mapel, ?4) = ?4 AND NOT EXISTS (SELECT 1 FROM hr_pengajuan_keputusan b WHERE b.id_pengajuan = p.id_pengajuan AND b.jenis = 'Batal') AND COALESCE((SELECT k.jenis FROM hr_pengajuan_keputusan k WHERE k.id_pengajuan = p.id_pengajuan AND k.sidik = p.sidik AND k.jenis IN ('Setujui', 'Tolak', 'Setujui Urgent') ORDER BY k.diterima_cloud IS NULL, k.diterima_cloud, k.waktu_perangkat, k.id_keputusan LIMIT 1), '') <> 'Tolak';";

pub struct SesiGuruTersimpan {
    pub id_tahun_ajaran: String,
    pub id_rombel: String,
    pub id_mapel: String,
    pub jam_ke: String,
    pub nama_rombel: Option<String>,
    pub nama_mapel: Option<String>,
}

/// Cegah guru mencatat dua sesi di jam beririsan pada tanggal yang sama kecuali
/// keduanya kelas gabungan sah (tahun ajaran, mapel, jam persis sama, rombel beda).
/// Cerminan `cekBentrokJamGuru` di `validations/class-attendance.ts`.
pub fn cek_bentrok_jam_guru(
    id_tahun_ajaran: &str,
    id_rombel: &str,
    id_mapel: &str,
    jam_ke: &str,
    tersimpan: &[SesiGuruTersimpan],
) -> Option<String> {
    let Ok(jam_calon) = normalize_jam_ke(jam_ke) else {
        return None;
    };
    for baris in tersimpan {
        if !jam_ke_overlaps(&jam_calon, &baris.jam_ke) {
            continue;
        }
        let jam_baris = normalize_jam_ke(&baris.jam_ke).ok();
        let gabungan_sah = baris.id_tahun_ajaran == id_tahun_ajaran
            && baris.id_mapel == id_mapel
            && jam_baris.as_deref() == Some(jam_calon.as_str())
            && baris.id_rombel != id_rombel;
        if gabungan_sah {
            continue;
        }
        let label_mapel = baris
            .nama_mapel
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(" ({s})"))
            .unwrap_or_default();
        let label_rombel = baris
            .nama_rombel
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(" di {s}"))
            .unwrap_or_default();
        return Some(format!(
            "Guru sudah memiliki sesi pada jam ke-{}{label_mapel}{label_rombel}.",
            baris.jam_ke
        ));
    }
    None
}

/// Pastikan setiap jam integer dalam rentang `jam_input` tercakup oleh `daftar_jam_jadwal`.
/// Cerminan `jamTercakupJadwal` di `validations/class-attendance.ts`.
pub fn jam_tercakup_jadwal(jam_input: &str, daftar_jam_jadwal: &[String]) -> bool {
    let Some((awal, akhir)) = jam_ke_range(jam_input) else {
        return false;
    };
    if daftar_jam_jadwal.iter().any(|j| j.trim() == "*") {
        return true;
    }
    let rentang: Vec<(u32, u32)> = daftar_jam_jadwal
        .iter()
        .filter_map(|j| jam_ke_range(j))
        .collect();
    if rentang.is_empty() {
        return false;
    }
    (awal..=akhir).all(|jam| rentang.iter().any(|&(a, b)| a <= jam && jam <= b))
}

fn hari_dari_tanggal(tanggal: &str) -> Option<i64> {
    if !super::time_policy::is_calendar_date(tanggal) {
        return None;
    }
    let days = super::time_policy::days_between("1970-01-01", tanggal).ok()?;
    Some((days + 3).rem_euclid(7) + 1)
}

#[allow(clippy::too_many_arguments)]
fn periksa_jadwal_dan_mode_ujian(
    tx: &rusqlite::Transaction<'_>,
    semua_guru: bool,
    id_tahun_ajaran: &str,
    id_rombel: &str,
    id_mapel: &str,
    id_guru: &str,
    tanggal: &str,
    jam_ke: &str,
) -> Result<(), CommandError> {
    if semua_guru {
        return Ok(());
    }
    let daftar_hk = super::hari_khusus::baca_daftar_hari_khusus(tx);
    let tanpa_kbm_lama = super::hari_khusus::baca_tanpa_kbm_lama(tx);
    let mode_ujian =
        super::hari_khusus::cari_mode_ujian_tanggal(tanggal, &daftar_hk, &tanpa_kbm_lama);

    if mode_ujian.aktif {
        if let Some(maks) = mode_ujian.maks_jam_ke {
            if let Some((_, akhir)) = jam_ke_range(jam_ke) {
                if i64::from(akhir) > maks {
                    let nama_ujian = mode_ujian.nama.as_deref().unwrap_or("Ujian");
                    return Err(CommandError::new(
                        "VALIDATION_ERROR",
                        format!(
                            "Pada masa {nama_ujian}, presensi dibatasi maksimal sampai jam ke-{maks} (jam ke-{akhir} ditolak)."
                        ),
                    ));
                }
            }
        }
        return Ok(());
    }

    if !super::hari_khusus::baca_kbm_kunci_jadwal(tx) {
        return Ok(());
    }

    let Some(hari) = hari_dari_tanggal(tanggal) else {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Format tanggal presensi tidak valid.",
        ));
    };

    let mut stmt = tx
        .prepare(JADWAL_GURU_SESI_SQL)
        .map_err(|_| CommandError::internal())?;
    let daftar_jam: Vec<String> = stmt
        .query_map(
            params![id_tahun_ajaran, id_guru, id_rombel, id_mapel, hari, tanggal],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect();

    if !jam_tercakup_jadwal(jam_ke, &daftar_jam) {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Presensi KBM dikunci ke jadwal mengajar: rombel, mapel, atau jam pelajaran ini tidak sesuai jadwal Anda hari ini.",
        ));
    }
    Ok(())
}

pub fn save_class_attendance(
    state: &MobileState,
    draft: &Value,
    semua_guru: bool,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;
    let id_presensi = simpan_presensi_tx(&tx, &client_id, draft, semua_guru)?;
    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({
        "sukses": true,
        "id_presensi_mapel": id_presensi,
    }))
}

/// Batas rombel dalam satu presensi kelas gabungan. Cerminan
/// `MAKS_ROMBEL_GABUNGAN` di `validations/class-attendance.ts`.
pub const MAKS_ROMBEL_GABUNGAN: usize = 60;

/// Pemeriksaan presensi kelas gabungan sebelum apa pun ditulis: `None` = sah.
///
/// Kelas gabungan disimpan sebagai SATU presensi per rombel, jadi yang dijaga
/// hanyalah bahwa semuanya satu jam mengajar (guru, mapel, tanggal, jam, tahun
/// ajaran sama; rombel berbeda) dan semuanya sesi baru. Honor JP tidak berlipat
/// karena gaji menghitung gabungan per (tanggal, jam) di `summarize_teaching`.
/// Cerminan `periksaPresensiGabungan`; vektor `presensi-gabungan.vektor.json`.
pub fn periksa_presensi_gabungan(drafts: &[Value]) -> Option<String> {
    if drafts.len() < 2 {
        return Some("Presensi gabungan butuh minimal dua rombel.".to_owned());
    }
    if drafts.len() > MAKS_ROMBEL_GABUNGAN {
        return Some(format!(
            "Presensi gabungan paling banyak {MAKS_ROMBEL_GABUNGAN} rombel."
        ));
    }
    let kunci = |draft: &Value| {
        let jam = text(draft, "jam_ke");
        let jam = normalize_jam_ke(jam).unwrap_or_else(|_| jam.to_owned());
        format!(
            "{}|{}|{}|{}|{}",
            text(draft, "id_tahun_ajaran"),
            text(draft, "id_mapel"),
            text(draft, "id_guru"),
            text(draft, "tanggal"),
            jam
        )
    };
    let kunci_pertama = kunci(&drafts[0]);
    let mut rombel = std::collections::HashSet::new();
    for draft in drafts {
        if !text(draft, "id_presensi_mapel").is_empty() {
            return Some("Presensi gabungan hanya untuk sesi baru. Sesi yang sudah tersimpan disunting satu per satu dari Riwayat.".to_owned());
        }
        if kunci(draft) != kunci_pertama {
            return Some("Semua rombel dalam presensi gabungan wajib memakai tahun ajaran, mata pelajaran, guru, tanggal, dan jam pelajaran yang sama.".to_owned());
        }
        let id_rombel = text(draft, "id_rombel");
        if id_rombel.is_empty() {
            return Some("Rombel wajib diisi.".to_owned());
        }
        if !rombel.insert(id_rombel.to_owned()) {
            return Some("Ada rombel yang dipilih dua kali.".to_owned());
        }
    }
    None
}

/// Presensi kelas gabungan: satu sesi per rombel dalam SATU transaksi. Satu
/// rombel yang ditolak membatalkan semuanya, dan pesannya diberi nama rombel.
/// Cerminan `saveClassAttendanceGabungan` di `services/class-attendance.ts`.
pub fn save_class_attendance_gabungan(
    state: &MobileState,
    drafts: &[Value],
    semua_guru: bool,
) -> Result<Value, CommandError> {
    if let Some(pesan) = periksa_presensi_gabungan(drafts) {
        return Err(CommandError::new("VALIDATION_ERROR", pesan));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;
    let mut ids = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let id = simpan_presensi_tx(&tx, &client_id, draft, semua_guru).map_err(|galat| {
            let id_rombel = text(draft, "id_rombel");
            let nama = tx
                .query_row(
                    "SELECT nama_rombel FROM akademik_rombel WHERE id_rombel = ?1;",
                    params![id_rombel],
                    |row| row.get::<_, Option<String>>(0),
                )
                .ok()
                .flatten()
                .unwrap_or_else(|| id_rombel.to_owned());
            CommandError::new(galat.code, format!("Rombel {nama}: {}", galat.message))
        })?;
        ids.push(id);
    }
    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({
        "sukses": true,
        "id_presensi_mapel": ids,
    }))
}

/// Validasi + tulis SATU sesi presensi di dalam transaksi milik pemanggil.
/// Dipakai simpan biasa dan simpan gabungan supaya keduanya lewat aturan yang
/// persis sama.
fn simpan_presensi_tx(
    tx: &rusqlite::Transaction<'_>,
    client_id: &str,
    draft: &Value,
    semua_guru: bool,
) -> Result<String, CommandError> {
    let now = sqlite_now(tx);
    let is_new = text(draft, "id_presensi_mapel").is_empty();
    let id_presensi = if is_new {
        new_attendance_id("pm_")
    } else {
        text(draft, "id_presensi_mapel").to_owned()
    };

    let id_tahun_ajaran = text(draft, "id_tahun_ajaran");
    let id_rombel = text(draft, "id_rombel");
    let id_mapel = text(draft, "id_mapel");
    let id_guru = text(draft, "id_guru");
    let tanggal = text(draft, "tanggal");
    let jam_ke = text(draft, "jam_ke");
    let materi_pokok = optional_text(draft, "materi_pokok");
    let catatan = optional_text(draft, "catatan");

    if id_tahun_ajaran.is_empty()
        || id_rombel.is_empty()
        || id_mapel.is_empty()
        || id_guru.is_empty()
        || tanggal.is_empty()
        || jam_ke.is_empty()
    {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tahun ajaran, rombel, mata pelajaran, guru, tanggal, dan jam ke wajib diisi.",
        ));
    }

    if !super::time_policy::is_calendar_date(tanggal) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            PESAN_TANGGAL_TIDAK_VALID,
        ));
    }

    // Dinormalkan SEBELUM pemeriksaan duplikat: tanpa itu "1-2" dan "1 - 2"
    // terbaca sebagai dua sesi berbeda untuk jam pelajaran yang sama.
    let jam_ke = normalize_jam_ke(jam_ke)?;
    let jam_ke = jam_ke.as_str();

    // Batas sekolah ditegakkan SETELAH batas struktural: yang pertama menjaga
    // databasenya, yang kedua kebijakan sekolahnya. Pesan errornya menyebut
    // angka yang benar-benar dipakai sekolah itu, bukan pagar terluarnya.
    // Batasnya milik unit rombel itu (v60), dengan cadangan nilai sekolah.
    let unit_rombel = rombel_unit(tx, id_rombel)?;
    let batas_sekolah = configured_jp_max(tx, unit_rombel.as_deref())?;
    if let Some((_, akhir)) = jam_ke_range(jam_ke) {
        if akhir > batas_sekolah {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                format!(
                    "Sekolah ini memakai {batas_sekolah} jam pelajaran per hari, sehingga jam ke-{akhir} tidak tersedia. Ubah di Pengaturan bila jumlahnya bertambah."
                ),
            ));
        }
    }

    // Aturan 32: Tegakkan keunikan sesi di aplikasi, bukan skema DB. Yang
    // diperiksa adalah IRISAN jamnya, bukan teksnya: `1-2` dan `2` adalah dua
    // baris berbeda bagi `=`, padahal keduanya memakai jam ke-2 yang sama.
    if let Some(bentrok) = find_overlapping_session(
        tx,
        id_tahun_ajaran,
        id_rombel,
        id_mapel,
        tanggal,
        jam_ke,
        &id_presensi,
    )? {
        return Err(CommandError::new(
            "DUPLICATE_SESSION",
            format!(
                "Sesi mata pelajaran ini pada rombel dan tanggal tersebut sudah tercatat di jam ke-{bentrok}, yang beririsan dengan jam ke-{jam_ke}."
            ),
        ));
    }

    // Cegah guru mencatat 2 sesi beririsan pada tanggal sama (kecuali kelas gabungan sah).
    {
        let mut stmt = tx
            .prepare(
                "SELECT pm.id_tahun_ajaran, pm.id_rombel, pm.id_mapel, pm.jam_ke, r.nama_rombel, mp.nama_mapel
                 FROM presensi_mapel pm
                 LEFT JOIN akademik_rombel r ON r.id_rombel = pm.id_rombel
                 LEFT JOIN akademik_mapel mp ON mp.id_mapel = pm.id_mapel
                 WHERE pm.id_guru = ?1 AND pm.tanggal = ?2 AND pm.id_presensi_mapel <> ?3;",
            )
            .map_err(|_| CommandError::internal())?;
        let tersimpan: Vec<SesiGuruTersimpan> = stmt
            .query_map(params![id_guru, tanggal, &id_presensi], |row| {
                Ok(SesiGuruTersimpan {
                    id_tahun_ajaran: row.get(0)?,
                    id_rombel: row.get(1)?,
                    id_mapel: row.get(2)?,
                    jam_ke: row.get(3)?,
                    nama_rombel: row.get(4)?,
                    nama_mapel: row.get(5)?,
                })
            })
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        if let Some(pesan) =
            cek_bentrok_jam_guru(id_tahun_ajaran, id_rombel, id_mapel, jam_ke, &tersimpan)
        {
            return Err(CommandError::new("CONFLICT", pesan));
        }
    }

    // Periksa kunci jadwal reguler vs mode ujian + batas maks_jam_ke.
    periksa_jadwal_dan_mode_ujian(
        tx,
        semua_guru,
        id_tahun_ajaran,
        id_rombel,
        id_mapel,
        id_guru,
        tanggal,
        jam_ke,
    )?;

    let items = draft
        .get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut total_hadir: i64 = 0;
    let mut total_izin: i64 = 0;
    let mut total_sakit: i64 = 0;
    let mut total_alfa: i64 = 0;
    let mut total_dispensasi: i64 = 0;

    let mut seen_students = std::collections::HashSet::with_capacity(items.len());
    for item in &items {
        let id_siswa = text(item, "id_siswa");
        if id_siswa.is_empty() {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                "Setiap baris detail presensi wajib memiliki ID siswa.",
            ));
        }
        if !seen_students.insert(id_siswa.to_owned()) {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                format!("Duplikat siswa '{id_siswa}' dalam satu sesi presensi tidak diizinkan."),
            ));
        }
        match class_status(text(item, "status"))? {
            "Izin" => total_izin += 1,
            "Sakit" => total_sakit += 1,
            "Alfa" => total_alfa += 1,
            "Dispensasi" => total_dispensasi += 1,
            "Hadir" => total_hadir += 1,
            other => {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    format!("Status kehadiran '{other}' tidak dikenal. Gunakan Hadir, Izin, Sakit, Alfa, atau Dispensasi."),
                ));
            }
        }
    }

    // 1. Simpan baris header ke presensi_mapel
    tx.execute(
        r#"
        INSERT INTO presensi_mapel (
            id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
            tanggal, jam_ke, materi_pokok, catatan,
            total_hadir, total_izin, total_sakit, total_alfa, total_dispensasi,
            created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
        ON CONFLICT(id_presensi_mapel) DO UPDATE SET
            id_tahun_ajaran = excluded.id_tahun_ajaran,
            id_rombel = excluded.id_rombel,
            id_mapel = excluded.id_mapel,
            id_guru = excluded.id_guru,
            tanggal = excluded.tanggal,
            jam_ke = excluded.jam_ke,
            materi_pokok = excluded.materi_pokok,
            catatan = excluded.catatan,
            total_hadir = excluded.total_hadir,
            total_izin = excluded.total_izin,
            total_sakit = excluded.total_sakit,
            total_alfa = excluded.total_alfa,
            total_dispensasi = excluded.total_dispensasi,
            updated_at = excluded.updated_at;
        "#,
        params![
            id_presensi,
            id_tahun_ajaran,
            id_rombel,
            id_mapel,
            id_guru,
            tanggal,
            jam_ke,
            materi_pokok,
            catatan,
            total_hadir,
            total_izin,
            total_sakit,
            total_alfa,
            total_dispensasi,
            now,
            now,
        ],
    )
    .map_err(|e| CommandError::new("DB_ERROR", format!("Gagal menyimpan sesi presensi: {e}")))?;

    // 2. Simpan setiap baris detail ke presensi_mapel_detail & daftarkan ke outbox
    let mut siswa_terkirim: Vec<String> = Vec::with_capacity(items.len());
    for item in &items {
        let id_siswa = text(item, "id_siswa");
        if id_siswa.is_empty() {
            continue;
        }
        siswa_terkirim.push(id_siswa.to_owned());

        let status = class_status(text(item, "status"))?;
        let catatan_item = optional_text(item, "catatan");

        let existing_detail: Option<(String, String)> = tx
            .query_row(
                "SELECT id_detail, created_at FROM presensi_mapel_detail WHERE id_presensi_mapel = ?1 AND id_siswa = ?2 LIMIT 1;",
                params![id_presensi, id_siswa],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .ok();

        let (id_detail, created_at) = match existing_detail {
            Some((existing_id, existing_created)) => (existing_id, existing_created),
            None => (new_attendance_id("pmd_"), now.clone()),
        };

        tx.execute(
            r#"
            INSERT INTO presensi_mapel_detail (
                id_detail, id_presensi_mapel, id_siswa, status, catatan, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id_detail) DO UPDATE SET
                status = excluded.status,
                catatan = excluded.catatan,
                updated_at = excluded.updated_at;
            "#,
            params![
                id_detail,
                id_presensi,
                id_siswa,
                status,
                catatan_item,
                created_at,
                now,
            ],
        )
        .map_err(|e| {
            CommandError::new("DB_ERROR", format!("Gagal menyimpan detail presensi: {e}"))
        })?;

        let detail_payload = json!({
            "id_detail": id_detail,
            "id_presensi_mapel": id_presensi,
            "id_siswa": id_siswa,
            "status": status,
            "catatan": catatan_item,
            "created_at": created_at,
            "updated_at": now,
        });

        sync::enqueue(
            tx,
            client_id,
            "class-attendance-detail",
            "save",
            &id_detail,
            &detail_payload,
            None,
        )?;
    }

    // 2b. Buang baris detail yang sudah tidak ada di roster yang dikirim.
    //
    // Roster yang dikirim adalah kebenaran terakhir untuk sesi ini. Tanpa
    // langkah ini, siswa yang pindah rombel akan meninggalkan baris detail lama
    // dengan status lamanya: `total_*` di header — yang dihitung ulang HANYA
    // dari item yang dikirim — tidak lagi cocok dengan isi tabel detailnya, dan
    // rekonsiliasi terus melaporkan siswa itu Alfa di kelas yang sudah ia
    // tinggalkan. Penghapusannya WAJIB punya event outbox sendiri, sebab
    // `presensi_mapel_detail` ikut disinkronkan dengan `delete_missing: false`.
    let stale: Vec<(String, String)> = {
        let mut stmt = tx
            .prepare(
                "SELECT id_detail, id_siswa FROM presensi_mapel_detail WHERE id_presensi_mapel = ?1;",
            )
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map(params![id_presensi], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .filter(|(_, id_siswa)| !siswa_terkirim.iter().any(|kirim| kirim == id_siswa))
            .collect();
        rows
    };

    for (id_detail, id_siswa) in stale {
        tx.execute(
            "DELETE FROM presensi_mapel_detail WHERE id_detail = ?1;",
            params![id_detail],
        )
        .map_err(|_| CommandError::internal())?;

        sync::enqueue(
            tx,
            client_id,
            "class-attendance-detail",
            "delete",
            &id_detail,
            &json!({
                "id_detail": id_detail,
                "id_presensi_mapel": id_presensi,
                "id_siswa": id_siswa,
            }),
            None,
        )?;
    }

    // 3. Daftarkan header sesi ke outbox
    let op = if is_new { "create" } else { "update" };
    let session_payload = json!({
        "id_presensi_mapel": id_presensi,
        "id_tahun_ajaran": id_tahun_ajaran,
        "id_rombel": id_rombel,
        "id_mapel": id_mapel,
        "id_guru": id_guru,
        "tanggal": tanggal,
        "jam_ke": jam_ke,
        "materi_pokok": materi_pokok,
        "catatan": catatan,
        "total_hadir": total_hadir,
        "total_izin": total_izin,
        "total_sakit": total_sakit,
        "total_alfa": total_alfa,
        "total_dispensasi": total_dispensasi,
        "created_at": now,
        "updated_at": now,
    });

    sync::enqueue(
        tx,
        client_id,
        "class-attendance",
        op,
        &id_presensi,
        &session_payload,
        None,
    )?;

    // 4. Produsen Notifikasi Bolos (Tahap C):
    //    Evaluasi siswa yang diberi status 'Alfa' padahal tercatat masuk gerbang (hadir_gerbang = 1)
    let settings: std::collections::HashMap<String, String> = {
        let mut stmt = tx
            .prepare("SELECT key, value FROM setting_gex_system;")
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        rows
    };

    if super::wa_notification::wa_notify_enabled(&settings, "bolos") {
        for item in &items {
            let status = class_status(text(item, "status")).unwrap_or("Hadir");
            if status == "Alfa" {
                let id_siswa = text(item, "id_siswa").trim();
                if id_siswa.is_empty() {
                    continue;
                }

                // Cek apakah siswa hadir gerbang hari ini
                let hadir_gerbang: bool = tx
                    .query_row(
                        r#"
                        SELECT 1 FROM absensi_harian
                        WHERE id_karyawan = ?1
                          AND tanggal = ?2
                          AND COALESCE(TRIM(jam_masuk), '') <> ''
                          AND COALESCE(status_kehadiran, '') <> 'Alfa'
                        LIMIT 1;
                        "#,
                        params![id_siswa, tanggal],
                        |_| Ok(true),
                    )
                    .optional()
                    .unwrap_or(None)
                    .unwrap_or(false);

                if hadir_gerbang {
                    let dedupe_key = format!("bolos:{id_siswa}:{tanggal}");
                    let already_queued: bool = tx
                        .query_row(
                            "SELECT 1 FROM notifikasi_wa WHERE dedupe_key = ?1 LIMIT 1;",
                            params![dedupe_key],
                            |_| Ok(true),
                        )
                        .optional()
                        .unwrap_or(None)
                        .unwrap_or(false);

                    if !already_queued {
                        let parent_info: Option<(String, String, String, String)> = tx
                            .query_row(
                                r#"
                                SELECT COALESCE(s.nama_lengkap, m.nama, ''),
                                       COALESCE(s.no_whatsapp_wali, m.no_hp, ''),
                                       COALESCE(r.nama_rombel, m.divisi, ''),
                                       COALESCE(mapel.nama_mapel, '')
                                FROM master_data m
                                LEFT JOIN siswa_data s ON s.id_siswa = m.id_unik
                                LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
                                LEFT JOIN akademik_mapel mapel ON mapel.id_mapel = ?2
                                WHERE m.id_unik = ?1
                                LIMIT 1;
                                "#,
                                params![id_siswa, id_mapel],
                                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                            )
                            .optional()
                            .unwrap_or(None);

                        if let Some((nama_siswa, phone, nama_rombel, nama_mapel)) = parent_info {
                            let canon_phone = super::wa_notification::normalize_phone_canonical(&phone);
                            if super::wa_notification::is_valid_phone(&canon_phone) {
                                let nama_tampil = if nama_siswa.is_empty() { "Siswa" } else { &nama_siswa };
                                let rombel_tampil = if nama_rombel.is_empty() { "-" } else { &nama_rombel };
                                let mapel_tampil = if nama_mapel.is_empty() { "Mata Pelajaran" } else { &nama_mapel };
                                let pesan = super::wa_notification::compose_wa_message(
                                    tx,
                                    "bolos",
                                    &[
                                        ("nama", nama_tampil.to_string()),
                                        ("rombel", rombel_tampil.to_string()),
                                        ("mapel", mapel_tampil.to_string()),
                                        ("jam_ke", jam_ke.to_string()),
                                        ("tanggal", tanggal.to_string()),
                                    ],
                                );
                                let draft_notif = json!({
                                    "dedupe_key": dedupe_key,
                                    "jenis": "bolos",
                                    "id_siswa": id_siswa,
                                    "tujuan_nomor": canon_phone,
                                    "isi_pesan": pesan,
                                });
                                let _ = super::wa_notification::queue_wa_notification_tx(tx, client_id, &draft_notif)?;
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(id_presensi)
}

// ── 5. Hapus Sesi Presensi & Detail (Atomic + Outbox Delete) ─────────────────

pub fn delete_class_attendance(
    state: &MobileState,
    id_presensi_mapel: &str,
) -> Result<Value, CommandError> {
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    // Daftar jurnal memakai JOIN ke `presensi_mapel`, jadi menghapus sesinya
    // membuat jurnal itu lenyap dari tampilan tanpa pernah dihapus. Tidak ada
    // FOREIGN KEY yang menolaknya, maka penolakannya di sini — pesannya SAMA
    // dengan `deleteClassAttendance` di `lib/services/class-attendance.ts`.
    let jurnal: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM jurnal_mengajar WHERE id_presensi_mapel = ?1;",
            params![id_presensi_mapel],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    if jurnal > 0 {
        return Err(CommandError::new(
            "CLASS_ATTENDANCE_HAS_JOURNAL",
            "Sesi presensi ini sudah punya jurnal mengajar. Hapus jurnalnya lebih dulu lewat menu Jurnal Mengajar.",
        ));
    }

    tx.execute(
        "DELETE FROM presensi_mapel_detail WHERE id_presensi_mapel = ?1;",
        params![id_presensi_mapel],
    )
    .map_err(|_| CommandError::internal())?;

    let deleted = tx
        .execute(
            "DELETE FROM presensi_mapel WHERE id_presensi_mapel = ?1;",
            params![id_presensi_mapel],
        )
        .map_err(|_| CommandError::internal())?;
    if deleted == 0 {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Sesi presensi pelajaran tidak ditemukan.",
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let payload = json!({
        "id_presensi_mapel": id_presensi_mapel,
    });

    sync::enqueue(
        &tx,
        &client_id,
        "class-attendance",
        "delete",
        id_presensi_mapel,
        &payload,
        None,
    )?;

    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({ "sukses": true }))
}

// ── 6. Rekonsiliasi & Deteksi Bolos di Sekolah ───────────────────────────────

pub fn get_attendance_reconciliation(
    state: &MobileState,
    params: &Value,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;

    // "Hari ini" WAJIB dihitung dalam WIB, bukan UTC.
    //
    // `date('now')` mengembalikan tanggal UTC, sehingga antara pukul 00:00 dan
    // 07:00 WIB ia menunjuk KEMARIN — persis jam ketika wali kelas menyiapkan
    // presensi pagi. Formulanya disamakan dengan `current_jakarta_moment` di
    // `scanner.rs` dan seluruh query di `administration.rs`.
    let tanggal = match optional_text(params, "tanggal") {
        Some(value) => value,
        None => conn
            .query_row("SELECT date('now','+7 hours');", [], |row| {
                row.get::<_, String>(0)
            })
            // Tanggal cadangan yang dipaku akan mengarang hari yang salah tanpa
            // satu pun tanda; lebih baik gagal dengan jelas.
            .map_err(|_| CommandError::internal())?,
    };
    let id_rombel = optional_text(params, "id_rombel");

    // Anomali 1: "BOLOS_DI_SEKOLAH"
    // Siswa tercatat hadir di gerbang sekolah (ada jam_masuk di absensi_harian),
    // tetapi berstatus Alfa pada sesi mata pelajaran tertentu di kelas.
    let bolos_sql = format!(
        r#"
        SELECT
            s.id_siswa,
            COALESCE(s.nis, '') AS nis,
            s.nama_lengkap AS nama_siswa,
            r.id_rombel,
            r.nama_rombel,
            p.tanggal,
            ah.jam_masuk AS jam_masuk_gerbang,
            ah.status_kehadiran AS status_gerbang,
            p.id_presensi_mapel,
            m.nama_mapel,
            p.jam_ke,
            COALESCE(g.nama, '') AS nama_guru,
            d.status AS status_mapel,
            COALESCE(d.catatan, '') AS catatan_mapel,
            s.no_whatsapp_wali,
            s.nama_wali,
            'BOLOS_DI_SEKOLAH' AS anomaly_type,
            'Tercatat masuk gerbang pagi hari, tetapi Alfa pada jam pelajaran' AS anomaly_label
        FROM presensi_mapel_detail d
        JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
        JOIN siswa_data s ON s.id_siswa = d.id_siswa
        JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
        JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
        LEFT JOIN master_data g ON g.id_unik = p.id_guru
        JOIN {gate} ah ON ah.id_karyawan = s.id_siswa AND ah.tanggal = p.tanggal
        WHERE p.tanggal = ?1
          AND (?2 IS NULL OR p.id_rombel = ?2)
          AND d.status = 'Alfa'
          AND ah.hadir_gerbang = 1
        ORDER BY r.nama_rombel ASC, s.nama_lengkap ASC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC;
    "#,
        gate = GATE_SUMMARY_SUBQUERY
    );

    let mut stmt = conn
        .prepare(&bolos_sql)
        .map_err(|_| CommandError::internal())?;
    let mut anomalies = stmt
        .query_map(params![tanggal, id_rombel], |row| {
            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nis": row.get::<_, String>(1)?,
                "nama_siswa": row.get::<_, String>(2)?,
                "id_rombel": row.get::<_, String>(3)?,
                "nama_rombel": row.get::<_, String>(4)?,
                "tanggal": row.get::<_, String>(5)?,
                "jam_masuk_gerbang": row.get::<_, Option<String>>(6)?,
                "status_gerbang": row.get::<_, Option<String>>(7)?,
                "id_presensi_mapel": row.get::<_, String>(8)?,
                "nama_mapel": row.get::<_, String>(9)?,
                "jam_ke": row.get::<_, String>(10)?,
                "nama_guru": row.get::<_, String>(11)?,
                "status_mapel": row.get::<_, String>(12)?,
                "catatan_mapel": row.get::<_, String>(13)?,
                "no_whatsapp_wali": row.get::<_, Option<String>>(14)?,
                "nama_wali": row.get::<_, Option<String>>(15)?,
                "anomaly_type": row.get::<_, String>(16)?,
                "anomaly_label": row.get::<_, String>(17)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    // Anomali 2: "HADIR_TANPA_SCAN_GERBANG"
    // Siswa berstatus Hadir di sesi mapel, namun tidak memiliki rekaman jam_masuk gerbang sekolah.
    let tanpa_scan_sql = format!(
        r#"
        SELECT
            s.id_siswa,
            COALESCE(s.nis, '') AS nis,
            s.nama_lengkap AS nama_siswa,
            r.id_rombel,
            r.nama_rombel,
            p.tanggal,
            ah.jam_masuk AS jam_masuk_gerbang,
            COALESCE(ah.status_kehadiran, 'Tidak Ada Scan') AS status_gerbang,
            p.id_presensi_mapel,
            m.nama_mapel,
            p.jam_ke,
            COALESCE(g.nama, '') AS nama_guru,
            d.status AS status_mapel,
            COALESCE(d.catatan, '') AS catatan_mapel,
            s.no_whatsapp_wali,
            s.nama_wali,
            'HADIR_TANPA_SCAN_GERBANG' AS anomaly_type,
            'Hadir di kelas, tetapi belum/tidak melakukan scan di gerbang sekolah' AS anomaly_label
        FROM presensi_mapel_detail d
        JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
        JOIN siswa_data s ON s.id_siswa = d.id_siswa
        JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
        JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
        LEFT JOIN master_data g ON g.id_unik = p.id_guru
        LEFT JOIN {gate} ah ON ah.id_karyawan = s.id_siswa AND ah.tanggal = p.tanggal
        WHERE p.tanggal = ?1
          AND (?2 IS NULL OR p.id_rombel = ?2)
          AND d.status = 'Hadir'
          AND COALESCE(ah.hadir_gerbang, 0) = 0
        ORDER BY r.nama_rombel ASC, s.nama_lengkap ASC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC;
    "#,
        gate = GATE_SUMMARY_SUBQUERY
    );

    let mut stmt2 = conn
        .prepare(&tanpa_scan_sql)
        .map_err(|_| CommandError::internal())?;
    let mut anomalies2 = stmt2
        .query_map(params![tanggal, id_rombel], |row| {
            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nis": row.get::<_, String>(1)?,
                "nama_siswa": row.get::<_, String>(2)?,
                "id_rombel": row.get::<_, String>(3)?,
                "nama_rombel": row.get::<_, String>(4)?,
                "tanggal": row.get::<_, String>(5)?,
                "jam_masuk_gerbang": row.get::<_, Option<String>>(6)?,
                "status_gerbang": row.get::<_, Option<String>>(7)?,
                "id_presensi_mapel": row.get::<_, String>(8)?,
                "nama_mapel": row.get::<_, String>(9)?,
                "jam_ke": row.get::<_, String>(10)?,
                "nama_guru": row.get::<_, String>(11)?,
                "status_mapel": row.get::<_, String>(12)?,
                "catatan_mapel": row.get::<_, String>(13)?,
                "no_whatsapp_wali": row.get::<_, Option<String>>(14)?,
                "nama_wali": row.get::<_, Option<String>>(15)?,
                "anomaly_type": row.get::<_, String>(16)?,
                "anomaly_label": row.get::<_, String>(17)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    anomalies.append(&mut anomalies2);

    // Pesan wali disusun di sini, bukan di halaman: guru yang membuka
    // rekonsiliasi tidak perlu izin notifikasi untuk membaca template-nya.
    let mut templates = HashMap::new();
    for jenis in ["rekonsiliasi_bolos", "rekonsiliasi_tanpa_scan"] {
        let Some(key) = super::wa_notification::wa_template_key(jenis) else {
            continue;
        };
        let value: Option<String> = conn
            .query_row(
                "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
                params![key],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| CommandError::internal())?;
        if let Some(value) = value {
            templates.insert(jenis.to_owned(), value);
        }
    }
    for item in &mut anomalies {
        let pesan = reconciliation_message(item, &templates);
        item["pesan_wali"] = json!(pesan);
    }

    Ok(json!({
        "tanggal": tanggal,
        "anomalies": anomalies,
    }))
}

/// Pesan "Hubungi Wali" untuk satu baris anomali, dibedakan per jenisnya.
///
/// Dua anomali rekonsiliasi artinya berlawanan; satu kalimat untuk keduanya
/// pernah membuat wali menerima fakta yang terbalik tentang anaknya. Template
/// tersimpan yang kosong atau tidak sah jatuh ke teks bawaan. Cermin
/// `composeReconciliationMessage` (`validations/class-attendance.ts`), diuji
/// dengan vektor yang sama.
pub fn reconciliation_message(item: &Value, templates: &HashMap<String, String>) -> String {
    let teks = |key: &str, cadangan: &str| {
        let value = item.get(key).and_then(Value::as_str).unwrap_or("").trim();
        if value.is_empty() { cadangan.to_owned() } else { value.to_owned() }
    };
    let jenis = if item.get("anomaly_type").and_then(Value::as_str) == Some("HADIR_TANPA_SCAN_GERBANG") {
        "rekonsiliasi_tanpa_scan"
    } else {
        "rekonsiliasi_bolos"
    };
    // `jam_masuk` di absensi_harian berupa stempel lengkap "YYYY-MM-DD HH:MM:SS";
    // wali cukup membaca jam dan menitnya.
    let jam_gerbang: String = item
        .get("jam_masuk_gerbang")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .rsplit(' ')
        .next()
        .unwrap_or("")
        .chars()
        .take(5)
        .collect();
    super::wa_notification::compose_from_stored(
        jenis,
        templates.get(jenis).map(String::as_str),
        &[
            ("nama", teks("nama_siswa", "ananda")),
            ("rombel", teks("nama_rombel", "-")),
            ("mapel", teks("nama_mapel", "mata pelajaran")),
            ("jam_ke", teks("jam_ke", "-")),
            ("guru", teks("nama_guru", "-")),
            ("jam_gerbang", if jam_gerbang.is_empty() { "-".to_owned() } else { jam_gerbang }),
            ("tanggal", teks("tanggal", "-")),
        ],
    )
}

#[cfg(test)]
mod tests_reconciliation_message {
    use super::reconciliation_message;
    use serde_json::json;
    use std::collections::HashMap;

    // Vektor yang sama dengan `composeReconciliationMessage` di
    // `class-attendance.test.ts`.
    const BOLOS_BAWAAN: &str = "Yth. Bapak/Ibu Wali dari Budi Santoso, diberitahukan bahwa ananda tercatat hadir di gerbang sekolah (pukul 07:01), namun TIDAK HADIR (Alfa) pada Matematika jam ke-1-2 (Bu Rina). Mohon konfirmasi kehadiran siswa. Terima kasih.";

    fn dasar(anomaly: &str, jam: Option<&str>) -> serde_json::Value {
        json!({
            "anomaly_type": anomaly,
            "nama_siswa": "Budi Santoso",
            "nama_rombel": "VII-A",
            "nama_mapel": "Matematika",
            "jam_ke": "1-2",
            "nama_guru": "Bu Rina",
            "jam_masuk_gerbang": jam,
            "tanggal": "2026-10-07",
        })
    }

    #[test]
    fn mengikuti_vektor_typescript() {
        let kosong = HashMap::new();
        assert_eq!(
            reconciliation_message(&dasar("BOLOS_DI_SEKOLAH", Some("2026-10-07 07:01:30")), &kosong),
            BOLOS_BAWAAN
        );
        assert_eq!(
            reconciliation_message(&dasar("HADIR_TANPA_SCAN_GERBANG", None), &kosong),
            "Yth. Bapak/Ibu Wali dari Budi Santoso, ananda tercatat HADIR pada Matematika jam ke-1-2 (Bu Rina), namun tidak ditemukan catatan scan di gerbang sekolah hari ini. Mohon dipastikan ananda membawa kartu pelajarnya dan memindai di gerbang saat tiba. Terima kasih."
        );

        let tersimpan = HashMap::from([(
            "rekonsiliasi_bolos".to_owned(),
            "Halo wali {nama} ({rombel}), {mapel} jam {jam_ke} pukul {jam_gerbang} tgl {tanggal}".to_owned(),
        )]);
        assert_eq!(
            reconciliation_message(&dasar("BOLOS_DI_SEKOLAH", Some("06:30:00")), &tersimpan),
            "Halo wali Budi Santoso (VII-A), Matematika jam 1-2 pukul 06:30 tgl 2026-10-07"
        );

        let rusak = HashMap::from([("rekonsiliasi_bolos".to_owned(), "Halo {rombel}".to_owned())]);
        assert_eq!(
            reconciliation_message(&dasar("BOLOS_DI_SEKOLAH", Some("2026-10-07 07:01:30")), &rusak),
            BOLOS_BAWAAN
        );

        assert_eq!(
            reconciliation_message(&json!({ "anomaly_type": "BOLOS_DI_SEKOLAH" }), &kosong),
            "Yth. Bapak/Ibu Wali dari ananda, diberitahukan bahwa ananda tercatat hadir di gerbang sekolah (pukul -), namun TIDAK HADIR (Alfa) pada mata pelajaran jam ke-- (-). Mohon konfirmasi kehadiran siswa. Terima kasih."
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vektor kembar `tanggalPresensiDitolak` di `cakupan-guru.test.ts` (T-36).
    #[test]
    fn tanggal_presensi_ditolak_kembar() {
        let (h, b) = ("2026-11-29", "2026-11-22");
        let kasus = [
            (h, false, None),
            (b, false, None),
            (" 2026-11-25 ", false, None),
            ("2026-11-30", false, Some(PESAN_TANGGAL_MASA_DEPAN)),
            ("2026-11-21", false, Some(PESAN_TANGGAL_TERLALU_LAMA)),
            ("2026-01-01", true, None),
            ("2027-01-01", true, None),
        ];
        for (tanggal, semua, hasil) in kasus {
            assert_eq!(tanggal_presensi_ditolak(tanggal, semua, h, b), hasil, "{tanggal}/{semua}");
        }
    }

    /// Vektor kembar `idGuruEfektif` di `validations/cakupan-guru.test.ts` (T-32).
    #[test]
    fn id_guru_efektif_kembar() {
        // (isian, semua_guru, sesi, hasil; None = ditolak)
        let kasus: [(&str, bool, Option<&str>, Option<&str>); 8] = [
            ("G2", true, Some("G1"), Some("G2")),
            ("", true, None, Some("")),
            ("", false, Some("G1"), Some("G1")),
            ("G1", false, Some("G1"), Some("G1")),
            (" G1 ", false, Some(" G1"), Some("G1")),
            ("G2", false, Some("G1"), None),
            ("G1", false, None, None),
            ("", false, Some("  "), None),
        ];
        for (isian, semua, sesi, hasil) in kasus {
            assert_eq!(
                id_guru_efektif(isian, semua, sesi).ok().as_deref(),
                hasil,
                "{isian:?}/{semua}/{sesi:?}"
            );
        }
    }

    #[test]
    fn test_class_status_validation() {
        // Kosong default ke Hadir
        assert_eq!(class_status("").unwrap(), "Hadir");

        // 5 status kanonik diterima
        assert_eq!(class_status("Hadir").unwrap(), "Hadir");
        assert_eq!(class_status("Izin").unwrap(), "Izin");
        assert_eq!(class_status("Sakit").unwrap(), "Sakit");
        assert_eq!(class_status("Alfa").unwrap(), "Alfa");
        assert_eq!(class_status("Dispensasi").unwrap(), "Dispensasi");

        // Status asing/salah ketik WAJIB ditolak
        assert!(class_status("hadir").is_err());
        assert!(class_status("Bolos").is_err());
        assert!(class_status("Terlambat").is_err());
        assert!(class_status("Unknown").is_err());
    }

    #[test]
    fn test_total_calculation_and_classification() {
        let items = vec![
            json!({ "id_siswa": "s1", "status": "Hadir" }),
            json!({ "id_siswa": "s2", "status": "" }), // Kosong -> Hadir
            json!({ "id_siswa": "s3", "status": "Izin" }),
            json!({ "id_siswa": "s4", "status": "Sakit" }),
            json!({ "id_siswa": "s5", "status": "Alfa" }),
            json!({ "id_siswa": "s6", "status": "Dispensasi" }),
        ];

        let mut total_hadir = 0;
        let mut total_izin = 0;
        let mut total_sakit = 0;
        let mut total_alfa = 0;
        let mut total_dispensasi = 0;

        for item in &items {
            match class_status(text(item, "status")).unwrap() {
                "Izin" => total_izin += 1,
                "Sakit" => total_sakit += 1,
                "Alfa" => total_alfa += 1,
                "Dispensasi" => total_dispensasi += 1,
                "Hadir" => total_hadir += 1,
                _ => unreachable!(),
            }
        }

        assert_eq!(total_hadir, 2);
        assert_eq!(total_izin, 1);
        assert_eq!(total_sakit, 1);
        assert_eq!(total_alfa, 1);
        assert_eq!(total_dispensasi, 1);
    }

    #[test]
    fn test_numeric_jam_ke_sorting() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute(
            "CREATE TABLE test_jam (id TEXT PRIMARY KEY, jam_ke TEXT NOT NULL);",
            [],
        )
        .unwrap();

        let samples = ["10", "1", "2", "11", "3", "12", "4"];
        for (i, jam) in samples.iter().enumerate() {
            conn.execute(
                "INSERT INTO test_jam (id, jam_ke) VALUES (?1, ?2);",
                params![format!("id_{i}"), jam],
            )
            .unwrap();
        }

        let mut stmt = conn
            .prepare(
                "SELECT jam_ke FROM test_jam ORDER BY CAST(jam_ke AS INTEGER) ASC, jam_ke ASC;",
            )
            .unwrap();
        let sorted: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .unwrap()
            .filter_map(Result::ok)
            .collect();

        assert_eq!(sorted, vec!["1", "2", "3", "4", "10", "11", "12"]);
    }

    #[test]
    fn test_duplicate_session_prevention() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute(
            r#"
            CREATE TABLE presensi_mapel (
                id_presensi_mapel TEXT PRIMARY KEY,
                id_tahun_ajaran TEXT NOT NULL,
                id_rombel TEXT NOT NULL,
                id_mapel TEXT NOT NULL,
                id_guru TEXT NOT NULL,
                tanggal TEXT NOT NULL,
                jam_ke TEXT NOT NULL
            );
            "#,
            [],
        )
        .unwrap();

        conn.execute(
            r#"
            INSERT INTO presensi_mapel (
                id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke
            ) VALUES ('pm_1', 'ta_1', 'rom_1', 'map_1', 'guru_1', '2026-09-07', '1-2');
            "#,
            [],
        )
        .unwrap();

        let cari = |jam_ke: &str, id_presensi: &str| {
            find_overlapping_session(
                &conn,
                "ta_1",
                "rom_1",
                "map_1",
                "2026-09-07",
                jam_ke,
                id_presensi,
            )
            .unwrap()
        };

        // Sesi yang sama persis untuk id_presensi_mapel baru: bentrok.
        assert_eq!(cari("1-2", "pm_2"), Some("1-2".to_string()));

        // Irisan sebagian — inilah yang lolos dari pencocokan teks persis, dan
        // inilah bentuk hitung-dobelnya: jam ke-2 tercatat pada dua sesi.
        assert_eq!(cari("2", "pm_2"), Some("1-2".to_string()));
        assert_eq!(cari("2-3", "pm_2"), Some("1-2".to_string()));

        // Bersebelahan tanpa berbagi jam: bukan bentrok.
        assert_eq!(cari("3", "pm_2"), None);
        assert_eq!(cari("3-4", "pm_2"), None);

        // Mengedit sesi yang sama (id_presensi_mapel sama) TIDAK dianggap bentrok.
        assert_eq!(cari("1-2", "pm_1"), None);

        // Rombel dan tanggal yang sama tetapi MAPEL berbeda tidak diperiksa di
        // sini: Agama memecah satu rombel menjadi dua kelas yang berjalan
        // bersamaan, dan keduanya butuh presensinya masing-masing.
        assert_eq!(
            find_overlapping_session(
                &conn,
                "ta_1",
                "rom_1",
                "map_agama_2",
                "2026-09-07",
                "1-2",
                "pm_2"
            )
            .unwrap(),
            None
        );
    }

    /// Vektor irisan `jam_ke` — WAJIB identik dengan `jamKeBeririsan` di
    /// `src/lib/validations/class-attendance.ts`.
    #[test]
    fn irisan_jam_ke_dinilai_dari_rentang_bukan_teks() {
        for (a, b) in [
            ("1", "1"),
            ("1-2", "2"),
            ("2", "1-2"),
            ("1-2", "2-3"),
            ("1-4", "2-3"),
            ("2-3", "1-4"),
            ("1 - 2", "1-2"),
        ] {
            assert!(jam_ke_overlaps(a, b), "{a} seharusnya beririsan dengan {b}");
        }

        for (a, b) in [
            ("1", "2"),
            ("1-2", "3-4"),
            ("3-4", "1-2"),
            ("1-2", "3"),
            // Nilai tidak valid tidak pernah dianggap bentrok: baris lama
            // dengan teks asing tidak boleh mengunci jadwal rombelnya.
            ("1-2", "abc"),
            ("abc", "1-2"),
            ("", "1"),
        ] {
            assert!(
                !jam_ke_overlaps(a, b),
                "{a} seharusnya TIDAK beririsan dengan {b}"
            );
        }
    }

    /// Rentang yang dibaca dari `jam_ke`, vektor yang sama dengan `rentangJamKe`.
    #[test]
    fn rentang_jam_ke_membaca_angka_tunggal_dan_rentang() {
        for (masukan, harapan) in [
            ("1", Some((1, 1))),
            ("12", Some((12, 12))),
            ("1-2", Some((1, 2))),
            ("3 - 5", Some((3, 5))),
            ("20", Some((20, 20))),
            ("abc", None),
            ("2-1", None),
            ("21", None),
        ] {
            assert_eq!(jam_ke_range(masukan), harapan, "masukan: {masukan}");
        }
    }

    /// Regresi: shift multi-sesi TIDAK BOLEH menggandakan baris roster.
    ///
    /// `absensi_harian` ber-PK AUTOINCREMENT dengan `id_sesi` UNIQUE, sehingga
    /// satu siswa bisa punya beberapa baris pada satu tanggal. Sebelum
    /// `GATE_SUMMARY_SUBQUERY`, join langsung ke tabel itu membuat guru melihat
    /// siswa yang sama dua kali di daftar presensi.
    #[test]
    fn ringkasan_gerbang_meruntuhkan_sesi_ganda_menjadi_satu_baris() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE absensi_harian (
                id_absensi INTEGER PRIMARY KEY AUTOINCREMENT,
                tanggal TEXT NOT NULL,
                id_karyawan TEXT NOT NULL,
                jam_masuk TEXT,
                status_kehadiran TEXT,
                id_sesi TEXT UNIQUE NOT NULL
            );
            INSERT INTO absensi_harian (tanggal, id_karyawan, jam_masuk, status_kehadiran, id_sesi)
            VALUES ('2026-09-07', 'sis_1', '07:01', 'Hadir', 'ses-a'),
                   ('2026-09-07', 'sis_1', '10:30', 'Terlambat', 'ses-b');
            "#,
        )
        .unwrap();

        let sql = format!(
            "SELECT jam_masuk, hadir_gerbang, status_kehadiran FROM {gate} \
             WHERE id_karyawan = 'sis_1' AND tanggal = '2026-09-07';",
            gate = GATE_SUMMARY_SUBQUERY
        );
        let mut stmt = conn.prepare(&sql).unwrap();
        let rows: Vec<(Option<String>, i64, String)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();

        assert_eq!(rows.len(), 1, "dua sesi harus meringkas jadi satu baris");
        assert_eq!(
            rows[0].0.as_deref(),
            Some("07:01"),
            "ambil scan paling awal"
        );
        assert_eq!(rows[0].1, 1, "siswa ini hadir di gerbang");
        assert_eq!(rows[0].2, "Terlambat", "MAX dipakai agar deterministik");
    }

    /// `jam_masuk` berisi string kosong BUKAN berarti hadir di gerbang.
    ///
    /// Pemeriksaan lama `jam_masuk IS NOT NULL` meloloskan `''`, sehingga siswa
    /// yang tidak pernah scan bisa lolos dari anomali TANPA_SCAN_GERBANG.
    #[test]
    fn jam_masuk_kosong_tidak_dihitung_hadir_di_gerbang() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE absensi_harian (
                id_absensi INTEGER PRIMARY KEY AUTOINCREMENT,
                tanggal TEXT NOT NULL,
                id_karyawan TEXT NOT NULL,
                jam_masuk TEXT,
                status_kehadiran TEXT,
                id_sesi TEXT UNIQUE NOT NULL
            );
            INSERT INTO absensi_harian (tanggal, id_karyawan, jam_masuk, status_kehadiran, id_sesi)
            VALUES ('2026-09-07', 'kosong', '   ', 'Hadir', 'ses-c'),
                   ('2026-09-07', 'alfa',   '08:00', 'Alfa', 'ses-d');
            "#,
        )
        .unwrap();

        let sql = format!(
            "SELECT id_karyawan, hadir_gerbang FROM {gate} ORDER BY id_karyawan;",
            gate = GATE_SUMMARY_SUBQUERY
        );
        let mut stmt = conn.prepare(&sql).unwrap();
        let rows: Vec<(String, i64)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();

        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], ("alfa".to_owned(), 0), "status Alfa bukan hadir");
        assert_eq!(
            rows[1],
            ("kosong".to_owned(), 0),
            "jam_masuk spasi bukan hadir"
        );
    }

    /// Regresi: siswa yang keluar dari roster harus dibuang, bukan ditinggalkan.
    ///
    /// Tanpa langkah ini `total_*` di header — yang dihitung ulang HANYA dari
    /// item yang dikirim — tidak lagi cocok dengan isi tabel detailnya, dan
    /// rekonsiliasi terus melaporkan siswa itu Alfa di kelas yang ia tinggalkan.
    #[test]
    fn baris_detail_di_luar_roster_terdeteksi_untuk_dibuang() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE presensi_mapel_detail (
                id_detail TEXT PRIMARY KEY,
                id_presensi_mapel TEXT NOT NULL,
                id_siswa TEXT NOT NULL
            );
            INSERT INTO presensi_mapel_detail (id_detail, id_presensi_mapel, id_siswa)
            VALUES ('pmd_1', 'pm_1', 'sis_1'),
                   ('pmd_2', 'pm_1', 'sis_2'),
                   ('pmd_3', 'pm_1', 'sis_pindah'),
                   ('pmd_9', 'pm_lain', 'sis_1');
            "#,
        )
        .unwrap();

        // Roster yang dikirim kini hanya berisi dua siswa.
        let siswa_terkirim = vec!["sis_1".to_owned(), "sis_2".to_owned()];

        let mut stmt = conn
            .prepare("SELECT id_detail, id_siswa FROM presensi_mapel_detail WHERE id_presensi_mapel = ?1;")
            .unwrap();
        let stale: Vec<(String, String)> = stmt
            .query_map(params!["pm_1"], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .unwrap()
            .filter_map(Result::ok)
            .filter(|(_, id_siswa)| !siswa_terkirim.iter().any(|kirim| kirim == id_siswa))
            .collect();

        assert_eq!(
            stale.len(),
            1,
            "hanya siswa yang keluar roster yang dibuang"
        );
        assert_eq!(stale[0].0, "pmd_3");
        assert_eq!(stale[0].1, "sis_pindah");
    }

    /// Vektor jam bel — WAJIB identik dengan `normalizeJamBel` di
    /// `class-attendance.test.ts`.
    #[test]
    fn normalisasi_jam_bel_menerima_bentuk_manusia() {
        for (masukan, harapan) in [
            ("07:00", "07:00"),
            ("7:0", "07:00"),
            ("7:5", "07:05"),
            ("23:59", "23:59"),
            ("00:00", "00:00"),
            (" 08 : 30 ", "08:30"),
        ] {
            assert_eq!(
                normalize_jam_bel(masukan).as_deref(),
                Some(harapan),
                "masukan: {masukan}"
            );
        }

        for masukan in [
            "",
            "0700",   // tanpa titik dua
            "24:00",  // jam di luar hari
            "07:60",  // menit di luar jam
            "7",      // tidak lengkap
            ":30",
            "07:",
            "abc:00",
            "007:00", // lebih dari dua digit
            "０7:00", // digit non-ASCII
        ] {
            assert!(
                normalize_jam_bel(masukan).is_none(),
                "seharusnya ditolak: {masukan}"
            );
        }
    }

    /// Vektor pengaturan jam pelajaran — WAJIB identik dengan blok
    /// "pengaturan jam pelajaran" di `class-attendance.test.ts`.
    #[test]
    fn pengaturan_jp_jatuh_ke_bawaan_bukan_ke_nol() {
        // Nilai cacat jatuh ke BAWAAN, bukan ke nol (setiap presensi akan
        // ditolak) dan bukan ke batas struktural (diam-diam melonggarkan
        // kebijakan sekolah yang justru sedang salah tulis).
        for (mentah, harapan) in [
            (None, 12),
            (Some(""), 12),
            (Some("   "), 12),
            (Some("bukan angka"), 12),
            (Some("0"), 12),
            (Some("-3"), 12),
            (Some("21"), 12),
            (Some("1"), 1),
            (Some("8"), 8),
            (Some("12"), 12),
            (Some("20"), 20),
            (Some(" 10 "), 10),
        ] {
            assert_eq!(jp_max_per_day(mentah), harapan, "maks: {mentah:?}");
        }

        for (mentah, harapan) in [
            (None, 45),
            (Some(""), 45),
            (Some("abc"), 45),
            (Some("0"), 45),
            (Some("241"), 45),
            (Some("35"), 35),
            (Some("40"), 40),
            (Some("45"), 45),
            (Some("240"), 240),
        ] {
            assert_eq!(
                jp_duration_minutes(mentah),
                harapan,
                "durasi: {mentah:?}"
            );
        }
    }

    /// Vektor uji `jam_ke` — WAJIB identik dengan `normalizeJamKe` di
    /// `src/lib/validations/class-attendance.ts`. Pola paritas yang sama dengan
    /// `ip-allowlist` dan `totp`.
    #[test]
    fn normalisasi_jam_ke_menerima_angka_dan_rentang() {
        // Diterima, beserta bentuk kanoniknya.
        for (masukan, harapan) in [
            ("1", "1"),
            ("8", "8"),
            ("12", "12"),
            ("  3  ", "3"),
            ("1-2", "1-2"),
            ("7-8", "7-8"),
            ("1 - 2", "1-2"),
            ("11-12", "11-12"),
            // Batas struktural naik ke 20; jumlah yang dipakai sebuah sekolah
            // dibatasi terpisah lewat `jp_max_per_hari`.
            ("20", "20"),
            ("13-20", "13-20"),
        ] {
            assert_eq!(
                normalize_jam_ke(masukan).unwrap(),
                harapan,
                "masukan: {masukan}"
            );
        }

        // Ditolak.
        for masukan in [
            "",      // kosong
            "0",     // di bawah batas
            "21",    // di atas batas struktural
            "abc",   // bukan angka
            "2-1",   // terbalik
            "3-3",   // rentang nol
            "1-",    // tidak lengkap
            "-2",    // tidak lengkap
            "1-2-3", // rentang bertingkat
            "1,2",   // pemisah salah
            "０",    // digit non-ASCII
        ] {
            assert!(
                normalize_jam_ke(masukan).is_err(),
                "seharusnya ditolak: {masukan}"
            );
        }
    }
}

#[cfg(test)]
mod tests_atur_nomor_jam_bel {
    use super::atur_nomor_jam_bel;

    // Vektor yang sama dengan `aturNomorJamBel` di `class-attendance.test.ts`.
    // Angka pecahan (2.5) hanya diuji di sisi TS: `integer()` di Rust
    // membacanya sebagai 0, sehingga tetap ditolak lewat cabang yang sama.
    #[test]
    fn hanya_kbm_yang_bernomor() {
        assert_eq!(atur_nomor_jam_bel("KBM", 3, 12), Ok(3));
        assert_eq!(atur_nomor_jam_bel("Istirahat", 4, 12), Ok(1));
        assert_eq!(atur_nomor_jam_bel("Upacara", 0, 12), Ok(1));
        for jam_ke in [0, 13] {
            assert_eq!(
                atur_nomor_jam_bel("KBM", jam_ke, 12),
                Err("Jam pelajaran harus di antara 1 dan 12, sesuai Pengaturan.".to_owned())
            );
        }
    }
}

#[cfg(test)]
mod tests_v60_unit_bel {
    use super::{
        atur_jam_selesai_bel, jp_duration_for_unit, jp_max_for_unit, jp_unit_key,
        normalize_suara_bel,
    };

    // Vektor yang sama dengan "pengaturan JP per unit dan bel (v60)" di
    // `class-attendance.test.ts`.
    #[test]
    fn pengaturan_jp_per_unit_dan_bel_v60() {
        assert_eq!(jp_unit_key("jp_max_per_hari", "unt_1"), "jp_max_per_hari:unt_1");

        for (unit, sekolah, harapan) in [
            (None, None, 12),
            (None, Some("8"), 8),
            (Some("10"), Some("8"), 10),
            (Some(" 6 "), Some("8"), 6),
            (Some(""), Some("8"), 8),
            (Some("0"), Some("8"), 8),
            (Some("21"), Some("8"), 8),
            (Some("abc"), Some("8"), 8),
            (Some("abc"), Some("rusak"), 12),
            (Some("20"), None, 20),
        ] {
            assert_eq!(jp_max_for_unit(unit, sekolah), harapan, "maks {unit:?}/{sekolah:?}");
        }

        for (unit, sekolah, harapan) in [
            (None, None, 45),
            (None, Some("40"), 40),
            (Some("35"), Some("40"), 35),
            (Some("0"), Some("40"), 40),
            (Some("241"), Some("40"), 40),
            (Some("x"), Some("x"), 45),
        ] {
            assert_eq!(jp_duration_for_unit(unit, sekolah), harapan, "durasi {unit:?}/{sekolah:?}");
        }

        for (mentah, harapan) in [
            ("", Some("nada-1")),
            ("   ", Some("nada-1")),
            ("nada-2", Some("nada-2")),
            (" mp3-3 ", Some("mp3-3")),
            ("pengumuman", Some("pengumuman")),
            ("nada-4", None),
            ("MP3-1", None),
            ("sirene", None),
        ] {
            assert_eq!(normalize_suara_bel(mentah), harapan, "suara {mentah:?}");
        }

        for (jenis, mulai, selesai, harapan) in [
            ("Pulang", "14:00", "", Some("14:00")),
            ("Pulang", "14:00", "13:00", Some("14:00")),
            ("KBM", "07:00", "07:45", Some("07:45")),
            ("KBM", "07:00", "07:00", None),
            ("Istirahat", "10:00", "09:30", None),
        ] {
            assert_eq!(
                atur_jam_selesai_bel(jenis, mulai, selesai).ok().as_deref(),
                harapan,
                "{jenis} {mulai}-{selesai}"
            );
        }
    }
}

#[cfg(test)]
mod tests_presensi_gabungan {
    use super::{periksa_presensi_gabungan, MAKS_ROMBEL_GABUNGAN};
    use serde_json::{json, Value};

    // Vektor kembar "periksaPresensiGabungan (vektor)" di `class-attendance.test.ts`.
    const VEKTOR: &str = include_str!("../../../src/lib/validations/presensi-gabungan.vektor.json");

    #[test]
    fn presensi_gabungan_vektor() {
        let vektor: Value = serde_json::from_str(VEKTOR).expect("vektor terbaca");
        for kasus in vektor["kasus"].as_array().expect("daftar kasus") {
            let drafts = kasus["drafts"].as_array().expect("drafts");
            let harapan = kasus["hasil"].as_str().map(str::to_owned);
            assert_eq!(
                periksa_presensi_gabungan(drafts),
                harapan,
                "{}",
                kasus["nama"]
            );
        }
    }

    #[test]
    fn presensi_gabungan_batas_rombel() {
        let draft = |i: usize| {
            json!({
                "id_tahun_ajaran": "ta1", "id_rombel": format!("r{i}"), "id_mapel": "m1",
                "id_guru": "g1", "tanggal": "2026-11-18", "jam_ke": "1"
            })
        };
        let lebih: Vec<Value> = (0..=MAKS_ROMBEL_GABUNGAN).map(draft).collect();
        assert_eq!(
            periksa_presensi_gabungan(&lebih),
            Some(format!("Presensi gabungan paling banyak {MAKS_ROMBEL_GABUNGAN} rombel."))
        );
        assert_eq!(periksa_presensi_gabungan(&lebih[..MAKS_ROMBEL_GABUNGAN]), None);
    }
}

#[cfg(test)]
mod tests_cakupan_guru_t62 {
    use super::super::models::OperatorUser;
    use super::{
        paraf_nama_efektif, pemilik_sesi_ditolak, periksa_hapus_presensi, periksa_sunting_presensi,
        storage, tanggal_jurnal_ditolak, MobileState, IZIN_PRESENSI_SEMUA_GURU,
        PESAN_GURU_BELUM_TERTAUT, PESAN_HAPUS_PRESENSI_SENDIRI, PESAN_JURNAL_SENDIRI,
        PESAN_SUNTING_PRESENSI_SENDIRI, PESAN_TANGGAL_JURNAL_MASA_DEPAN,
        PESAN_TANGGAL_JURNAL_TERLALU_LAMA, PESAN_TANGGAL_TERLALU_LAMA,
    };
    use serde_json::json;
    use tempfile::tempdir;

    fn operator_uji(
        id_karyawan: Option<&str>,
        izin: &[&str],
        is_superadmin: bool,
    ) -> OperatorUser {
        OperatorUser {
            id: 1,
            kode_operator: "OP-01".to_owned(),
            nama_operator: "Operator Uji".to_owned(),
            username: "uji".to_owned(),
            role: if is_superadmin { "Superadmin" } else { "Guru" }.to_owned(),
            role_id: if is_superadmin { 1 } else { 2 },
            role_key: if is_superadmin { "superadmin" } else { "guru" }.to_owned(),
            is_superadmin,
            permissions: izin.iter().map(|p| (*p).to_owned()).collect(),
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

    fn state_uji() -> (tempfile::TempDir, MobileState) {
        let dir = tempdir().expect("create tempdir");
        storage::initialize(dir.path()).expect("init db");
        let state = MobileState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_owned()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        let conn = storage::database(&state.data_dir).expect("open db");
        conn.execute_batch(
            r#"
            INSERT INTO akademik_tahun_ajaran (
                id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at
            ) VALUES ('ta_1', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1, '2026-07-01', '2026-07-01');
            INSERT INTO akademik_rombel (
                id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
            ) VALUES ('rom_1', 'ta_1', 10, 'X-A', 36, 1);
            INSERT INTO akademik_mapel (
                id_mapel, kode_mapel, nama_mapel, beban_jam, kkm, is_aktif
            ) VALUES ('map_1', 'MTK', 'Matematika', 4, 75, 1);
            INSERT INTO master_data (
                id_unik, kode_karyawan, nama, divisi, status_aktif, tanggal_daftar, id_shift
            ) VALUES
                ('G1', 'G-01', 'Guru Satu', 'Guru', 'Aktif', '2026-01-01', 1),
                ('G2', 'G-02', 'Guru Dua', 'Guru', 'Aktif', '2026-01-01', 1);
            INSERT INTO presensi_mapel (
                id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                tanggal, jam_ke, total_hadir, total_izin, total_sakit, total_alfa, total_dispensasi,
                created_at, updated_at
            ) VALUES
                ('sesi_g1_baru', 'ta_1', 'rom_1', 'map_1', 'G1', date('now', '+7 hours'), '1', 1, 0, 0, 0, 0, datetime('now'), datetime('now')),
                ('sesi_g1_lama', 'ta_1', 'rom_1', 'map_1', 'G1', date('now', '+7 hours', '-10 days'), '2', 1, 0, 0, 0, 0, datetime('now'), datetime('now')),
                ('sesi_g2_baru', 'ta_1', 'rom_1', 'map_1', 'G2', date('now', '+7 hours'), '3', 1, 0, 0, 0, 0, datetime('now'), datetime('now'));
            "#,
        )
        .expect("seed presensi_mapel");
        (dir, state)
    }

    /// Vektor kembar `pemilikSesiDitolak` di `validations/cakupan-guru.test.ts`.
    #[test]
    fn pemilik_sesi_ditolak_kembar() {
        let kasus = [
            ("G2", true, Some("G1"), None),
            ("G2", true, None, None),
            ("G1", false, Some("G1"), None),
            (" G1 ", false, Some("G1 "), None),
            ("G2", false, Some("G1"), Some(PESAN_JURNAL_SENDIRI)),
            ("G1", false, None, Some(PESAN_GURU_BELUM_TERTAUT)),
            ("G1", false, Some("   "), Some(PESAN_GURU_BELUM_TERTAUT)),
        ];
        for (pemilik, semua, sesi, hasil) in kasus {
            assert_eq!(
                pemilik_sesi_ditolak(pemilik, semua, sesi, PESAN_JURNAL_SENDIRI),
                hasil,
                "{pemilik:?}/{semua}/{sesi:?}"
            );
        }
    }

    /// Vektor kembar `tanggalJurnalDitolak` di `validations/cakupan-guru.test.ts`.
    #[test]
    fn tanggal_jurnal_ditolak_kembar() {
        let (h, b) = ("2026-11-29", "2026-11-22");
        let kasus = [
            (h, false, None),
            (b, false, None),
            (" 2026-11-25 ", false, None),
            ("2026-11-30", false, Some(PESAN_TANGGAL_JURNAL_MASA_DEPAN)),
            ("2026-11-21", false, Some(PESAN_TANGGAL_JURNAL_TERLALU_LAMA)),
            ("2026-01-01", true, None),
            ("2027-01-01", true, None),
        ];
        for (tanggal, semua, hasil) in kasus {
            assert_eq!(
                tanggal_jurnal_ditolak(tanggal, semua, h, b),
                hasil,
                "{tanggal}/{semua}"
            );
        }
    }

    /// Vektor kembar `parafNamaEfektif` di `validations/cakupan-guru.test.ts`.
    #[test]
    fn paraf_nama_efektif_kembar() {
        let kasus = [
            (Some("Nama Bebas"), true, Some("Budi"), Some("Admin"), Some("Nama Bebas")),
            (Some("  "), true, Some("Budi"), Some("Admin"), None),
            (
                Some("Nama Palsu"),
                false,
                Some("Budi Santoso"),
                Some("Operator Budi"),
                Some("Budi Santoso"),
            ),
            (
                Some("Nama Palsu"),
                false,
                Some("  "),
                Some("Operator Budi"),
                Some("Operator Budi"),
            ),
            (Some("Nama Palsu"), false, None, None, None),
        ];
        for (isian, semua, nama_guru, nama_op, hasil) in kasus {
            assert_eq!(
                paraf_nama_efektif(isian, semua, nama_guru, nama_op).as_deref(),
                hasil,
                "{isian:?}/{semua}/{nama_guru:?}"
            );
        }
    }

    #[test]
    fn periksa_sunting_dan_hapus_presensi_menolak_pembajakan() {
        let (_dir, state) = state_uji();
        let guru_1 = operator_uji(Some("G1"), &["class_attendance.manage"], false);
        let tak_tertaut = operator_uji(None, &["class_attendance.manage"], false);
        let wakasek = operator_uji(
            None,
            &["class_attendance.manage", IZIN_PRESENSI_SEMUA_GURU],
            false,
        );

        // Sunting sesi milik sendiri hari ini: boleh.
        assert!(periksa_sunting_presensi(
            &state,
            &json!({ "id_presensi_mapel": "sesi_g1_baru" }),
            &guru_1
        )
        .is_ok());

        // Bajak sesi guru lain (T-62): ditolak.
        let err = periksa_sunting_presensi(
            &state,
            &json!({ "id_presensi_mapel": "sesi_g2_baru" }),
            &guru_1,
        )
        .unwrap_err();
        assert_eq!(err.code, "DESKTOP_ACCESS_DENIED");
        assert_eq!(err.message, PESAN_SUNTING_PRESENSI_SENDIRI);

        // Sunting sesi sendiri yang lebih dari 7 hari lalu: ditolak.
        let err_lama = periksa_sunting_presensi(
            &state,
            &json!({ "id_presensi_mapel": "sesi_g1_lama" }),
            &guru_1,
        )
        .unwrap_err();
        assert_eq!(err_lama.code, "VALIDATION_ERROR");
        assert_eq!(err_lama.message, PESAN_TANGGAL_TERLALU_LAMA);

        // Pemegang class_attendance.manage_all bebas menyunting sesi lama & guru lain.
        assert!(periksa_sunting_presensi(
            &state,
            &json!({ "id_presensi_mapel": "sesi_g2_baru" }),
            &wakasek
        )
        .is_ok());
        assert!(periksa_sunting_presensi(
            &state,
            &json!({ "id_presensi_mapel": "sesi_g1_lama" }),
            &wakasek
        )
        .is_ok());

        // Hapus sesi guru lain (T-64): ditolak.
        let err_hapus = periksa_hapus_presensi(&state, "sesi_g2_baru", &guru_1).unwrap_err();
        assert_eq!(err_hapus.code, "DESKTOP_ACCESS_DENIED");
        assert_eq!(err_hapus.message, PESAN_HAPUS_PRESENSI_SENDIRI);

        // Akun tak tertaut tanpa manage_all ditolak saat hapus.
        let err_taut = periksa_hapus_presensi(&state, "sesi_g1_baru", &tak_tertaut).unwrap_err();
        assert_eq!(err_taut.code, "DESKTOP_ACCESS_DENIED");
        assert_eq!(err_taut.message, PESAN_GURU_BELUM_TERTAUT);

        // Hapus sesi sendiri & hapus oleh pemegang manage_all: boleh.
        assert!(periksa_hapus_presensi(&state, "sesi_g1_baru", &guru_1).is_ok());
        assert!(periksa_hapus_presensi(&state, "sesi_g2_baru", &wakasek).is_ok());
    }

    #[test]
    fn anti_bentrok_jam_guru_dan_kunci_jadwal_ujian() {
        use super::{
            cek_bentrok_jam_guru, hari_dari_tanggal, jam_tercakup_jadwal, SesiGuruTersimpan,
        };
        let tersimpan = vec![SesiGuruTersimpan {
            id_tahun_ajaran: "ta1".into(),
            id_rombel: "r1".into(),
            id_mapel: "m1".into(),
            jam_ke: "1-2".into(),
            nama_rombel: Some("X-A".into()),
            nama_mapel: Some("Matematika".into()),
        }];
        assert!(cek_bentrok_jam_guru("ta1", "r2", "m2", "1-2", &tersimpan).is_some());
        assert!(cek_bentrok_jam_guru("ta1", "r2", "m1", "2-3", &tersimpan).is_some());
        assert!(cek_bentrok_jam_guru("ta1", "r2", "m1", "1 - 2", &tersimpan).is_none());

        assert!(jam_tercakup_jadwal("1-4", &["1-2".into(), "3-4".into()]));
        assert!(!jam_tercakup_jadwal("1-5", &["1-2".into(), "3-4".into()]));
        assert!(jam_tercakup_jadwal("2-3", &["*".into()]));
        assert_eq!(hari_dari_tanggal("2026-12-07"), Some(1));
    }

    #[test]
    fn roster_dan_detail_sesi_tetap_memuat_siswa_aktif_tanpa_master_data() {
        use super::{get_class_attendance_detail, get_roster_for_attendance};
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            "INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
               VALUES ('r-yatim', 'ta1', 10, 'X Yatim');
             INSERT INTO siswa_data (id_siswa, nis, nama_lengkap, jenis_kelamin, id_rombel, angkatan, status, created_at, updated_at)
               VALUES
                 ('s-yatim-1', '224478', 'Budi Tanpa Master', 'L', 'r-yatim', 2026, 'Aktif', '2026-12-07', '2026-12-07'),
                 ('s-yatim-2', '224479', 'Ani Kedua Aktif', 'P', 'r-yatim', 2026, 'Aktif', '2026-12-07', '2026-12-07'),
                 ('s-lulus', '224480', 'Cici Lulus', 'P', 'r-yatim', 2026, 'Lulus', '2026-12-07', '2026-12-07');
             INSERT INTO presensi_mapel (id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke, created_at, updated_at)
               VALUES ('sesi_yatim', 'ta1', 'r-yatim', 'm1', 'G1', '2026-12-07', '1', '2026-12-07', '2026-12-07');",
        )
        .expect("seed yatim");

        let roster = get_roster_for_attendance(&state, "r-yatim", "2026-12-07").expect("roster");
        let roster_ids: Vec<&str> = roster
            .as_array()
            .expect("array")
            .iter()
            .filter_map(|r| r["id_siswa"].as_str())
            .collect();
        assert_eq!(roster_ids, vec!["s-yatim-2", "s-yatim-1"]);

        let detail = get_class_attendance_detail(&state, "sesi_yatim").expect("detail");
        let detail_ids: Vec<&str> = detail["details"]
            .as_array()
            .expect("array")
            .iter()
            .filter_map(|r| r["id_siswa"].as_str())
            .collect();
        assert_eq!(detail_ids, vec!["s-yatim-2", "s-yatim-1"]);
    }
}
