// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/attendance_ledger.rs`.

use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{config::MobileState, grades, models::CommandError, nilai_akhir, storage, sync};

fn validate_semester(semester: &str) -> Result<&str, CommandError> {
    let clean = semester.trim();
    if clean != "Ganjil" && clean != "Genap" {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Semester harus bernilai 'Ganjil' atau 'Genap'.",
        ));
    }
    Ok(clean)
}

fn check_semester_lock(
    conn: &rusqlite::Connection,
    id_ta: &str,
    semester: &str,
    boleh_buka_kunci: bool,
) -> Result<(), CommandError> {
    if boleh_buka_kunci {
        return Ok(());
    }
    let teks: Option<String> = conn
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
            params![grades::KUNCI_NILAI_TERKUNCI],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    if grades::semester_terkunci(teks.as_deref(), id_ta, semester) {
        return Err(CommandError::new("FORBIDDEN", grades::PESAN_NILAI_TERKUNCI));
    }
    Ok(())
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

fn _optional_text(value: &Value, key: &str) -> Option<String> {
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

fn float(value: &Value, key: &str, fallback: f64) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(fallback)
}

fn new_ledger_id() -> String {
    let mut bytes = [0u8; 16];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut id = String::with_capacity(4 + 32);
    id.push_str("lgr_");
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

/// Pratinjau leger dihitung saat diminta dengan pengklasifikasi hari yang SAMA
/// dengan rekap nilai akhir (`nilai_akhir::kehadiran_siswa`, keputusan E N2):
/// hari efektif = tanggal dalam rentang SEMESTER yang termasuk Hari Sekolah
/// unit siswa dan bukan libur aktif; hari bolos dihitung Alfa. Sebelumnya hari
/// efektif adalah `COUNT(DISTINCT tanggal)` seluruh `absensi_harian` sepanjang
/// baris tahun ajaran, sehingga Minggu yang hanya berisi scan satpam ikut
/// terhitung dan angka rapor berbeda dari angka nilai akhir.
pub fn get_ledger_preview(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: Option<&str>,
) -> Result<Value, CommandError> {
    let id_ta = id_tahun_ajaran.trim();
    if id_ta.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "ID Tahun Ajaran wajib diisi.",
        ));
    }
    let sem = validate_semester(semester)?;
    let conn = storage::database(&state.data_dir)?;
    let (start_date, end_date) = nilai_akhir::rentang_untuk(&conn, id_ta, sem)?;
    let total_hari_efektif = nilai_akhir::hari_efektif_bawaan(&conn, &start_date, &end_date)?;
    let siswa = nilai_akhir::siswa_berunit(&conn, id_rombel)?;
    let kehadiran = nilai_akhir::kehadiran_siswa(&conn, &start_date, &end_date, id_rombel, &siswa)?;

    let rows: Vec<Value> = siswa
        .iter()
        .map(|item| {
            let id_siswa = item["id_siswa"].as_str().unwrap_or("");
            let k = kehadiran.get(id_siswa).cloned().unwrap_or_default();
            let persen = k
                .persen()
                .map(|p| (p * 10.0 + 0.5).floor() / 10.0)
                .unwrap_or(0.0);
            json!({
                "id_siswa": id_siswa,
                "nis": item["nis"],
                "nisn": item["nisn"],
                "nama_lengkap": item["nama_lengkap"],
                "id_rombel": item["id_rombel"],
                "nama_rombel": item["nama_rombel"],
                "id_tahun_ajaran": id_ta,
                "semester": sem,
                "total_hari_efektif": k.hari_efektif,
                "hadir": k.hadir,
                "izin": k.izin,
                "sakit": k.sakit,
                "alfa": k.alfa + k.bolos,
                "dispensasi": k.dispensasi,
                "persen_kehadiran": persen,
            })
        })
        .collect();

    Ok(json!({
        "id_tahun_ajaran": id_ta,
        "semester": sem,
        "id_rombel": id_rombel,
        "total_hari_efektif": total_hari_efektif,
        "students": rows,
    }))
}

/// Membekukan angka leger untuk rapor semesteran.
///
/// Sekali dibekukan, angka kehadiran tidak akan berubah saat ada koreksi absensi
/// masa lalu. Pola ini identik dengan pembekuan payroll_items.
pub fn freeze_attendance_ledger(
    state: &MobileState,
    session_operator: &str,
    payload: &Value,
    boleh_buka_kunci: bool,
) -> Result<Value, CommandError> {
    let id_ta = text(payload, "id_tahun_ajaran");
    let semester = validate_semester(text(payload, "semester"))?;
    let id_rombel = text(payload, "id_rombel");

    if id_ta.is_empty() || id_rombel.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tahun ajaran, semester, dan rombel wajib ditentukan untuk pembekuan leger.",
        ));
    }

    let operator = session_operator.trim();
    if operator.is_empty() {
        return Err(CommandError::new(
            "UNAUTHORIZED",
            "Sesi operator tidak valid untuk membekukan leger kehadiran.",
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    check_semester_lock(&tx, id_ta, semester, boleh_buka_kunci)?;

    let existing_count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM leger_kehadiran WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
            params![id_ta, semester, id_rombel],
            |row| row.get(0),
        )
        .unwrap_or(0);
    if existing_count > 0 {
        return Err(CommandError::new(
            "CONFLICT",
            "Leger kehadiran untuk tahun ajaran, semester, dan rombel ini sudah dibekukan. Batalkan pembekuan terlebih dahulu sebelum membekukan ulang.",
        ));
    }

    // Keputusan C: abaikan payload.items dari klien, hitung 100% di backend.
    let (start_date, end_date) = nilai_akhir::rentang_untuk(&tx, id_ta, semester)?;
    let siswa = nilai_akhir::siswa_berunit(&tx, Some(id_rombel))?;
    if siswa.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tidak ada siswa dalam rombel ini untuk dibekukan.",
        ));
    }
    let kehadiran =
        nilai_akhir::kehadiran_siswa(&tx, &start_date, &end_date, Some(id_rombel), &siswa)?;

    let now = sqlite_now(&tx);
    let mut frozen_records = Vec::with_capacity(siswa.len());

    for item in &siswa {
        let id_siswa = item["id_siswa"].as_str().unwrap_or("");
        if id_siswa.is_empty() {
            continue;
        }
        let k = kehadiran.get(id_siswa).cloned().unwrap_or_default();
        let id_leger = new_ledger_id();
        let total_hari_efektif = k.hari_efektif.max(0);
        let hadir = k.hadir.max(0);
        let izin = k.izin.max(0);
        let sakit = k.sakit.max(0);
        let alfa = (k.alfa + k.bolos).max(0);
        let dispensasi = k.dispensasi.max(0);
        let raw_persen = k
            .persen()
            .map(|p| (p * 10.0 + 0.5).floor() / 10.0)
            .unwrap_or(0.0);
        let persen = if raw_persen.is_finite() {
            raw_persen.clamp(0.0, 100.0)
        } else {
            0.0
        };

        tx.execute(
            r#"
            INSERT INTO leger_kehadiran (
                id_leger, id_tahun_ajaran, semester, id_siswa, id_rombel,
                total_hari_efektif, hadir, izin, sakit, alfa, dispensasi,
                persen_kehadiran, dibekukan_at, dibekukan_oleh, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16);
            "#,
            params![
                id_leger,
                id_ta,
                semester,
                id_siswa,
                id_rombel,
                total_hari_efektif,
                hadir,
                izin,
                sakit,
                alfa,
                dispensasi,
                persen,
                now,
                operator,
                now,
                now
            ],
        )
        .map_err(|_| CommandError::new("DB_ERROR", "Gagal membekukan data leger."))?;

        let outbox_payload = json!({
            "id_leger": id_leger,
            "id_tahun_ajaran": id_ta,
            "semester": semester,
            "id_siswa": id_siswa,
            "id_rombel": id_rombel,
            "total_hari_efektif": total_hari_efektif,
            "hadir": hadir,
            "izin": izin,
            "sakit": sakit,
            "alfa": alfa,
            "dispensasi": dispensasi,
            "persen_kehadiran": persen,
            "dibekukan_at": now,
            "dibekukan_oleh": operator,
            "created_at": now,
            "updated_at": now,
        });

        sync::enqueue(
            &tx,
            &client_id,
            "attendance-ledger",
            "freeze",
            &id_leger,
            &outbox_payload,
            None,
        )?;

        frozen_records.push(outbox_payload);
    }

    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({
        "sukses": true,
        "total_dibekukan": frozen_records.len(),
        "items": frozen_records,
    }))
}

pub fn get_frozen_ledger(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: Option<&str>,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let sql = r#"
        SELECT l.id_leger, l.id_tahun_ajaran, l.semester, l.id_siswa, l.id_rombel,
               l.total_hari_efektif, l.hadir, l.izin, l.sakit, l.alfa, l.dispensasi,
               l.persen_kehadiran, l.dibekukan_at, l.dibekukan_oleh,
               l.created_at, l.updated_at,
               s.nis, s.nisn, s.nama_lengkap, r.nama_rombel
        FROM leger_kehadiran l
        JOIN siswa_data s ON s.id_siswa = l.id_siswa
        JOIN akademik_rombel r ON r.id_rombel = l.id_rombel
        WHERE l.id_tahun_ajaran = ?1 AND l.semester = ?2
          AND (?3 IS NULL OR l.id_rombel = ?3)
        ORDER BY s.nama_lengkap ASC;
    "#;

    let mut stmt = conn.prepare(sql).map_err(|_| CommandError::internal())?;
    let rows = stmt
        .query_map(params![id_tahun_ajaran, semester, id_rombel], |row| {
            Ok(json!({
                "id_leger": row.get::<_, String>(0)?,
                "id_tahun_ajaran": row.get::<_, String>(1)?,
                "semester": row.get::<_, String>(2)?,
                "id_siswa": row.get::<_, String>(3)?,
                "id_rombel": row.get::<_, String>(4)?,
                "total_hari_efektif": row.get::<_, i64>(5)?,
                "hadir": row.get::<_, i64>(6)?,
                "izin": row.get::<_, i64>(7)?,
                "sakit": row.get::<_, i64>(8)?,
                "alfa": row.get::<_, i64>(9)?,
                "dispensasi": row.get::<_, i64>(10)?,
                "persen_kehadiran": row.get::<_, f64>(11)?,
                "dibekukan_at": row.get::<_, String>(12)?,
                "dibekukan_oleh": row.get::<_, String>(13)?,
                "created_at": row.get::<_, String>(14)?,
                "updated_at": row.get::<_, String>(15)?,
                "nis": row.get::<_, Option<String>>(16)?,
                "nisn": row.get::<_, Option<String>>(17)?,
                "nama_lengkap": row.get::<_, String>(18)?,
                "nama_rombel": row.get::<_, String>(19)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    Ok(json!(rows))
}

pub fn delete_frozen_ledger(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    boleh_buka_kunci: bool,
) -> Result<Value, CommandError> {
    let id_ta = id_tahun_ajaran.trim();
    let sem = validate_semester(semester)?;
    let rombel = id_rombel.trim();
    if id_ta.is_empty() || rombel.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tahun ajaran, semester, dan rombel wajib diisi.",
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    check_semester_lock(&tx, id_ta, sem, boleh_buka_kunci)?;

    let count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM leger_kehadiran WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
            params![id_ta, sem, rombel],
            |row| row.get(0),
        )
        .unwrap_or(0);

    if count == 0 {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Tidak ada catatan leger beku untuk rombel dan semester tersebut.",
        ));
    }

    tx.execute(
        "DELETE FROM leger_kehadiran WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
        params![id_ta, sem, rombel],
    )
    .map_err(|_| CommandError::new("DB_ERROR", "Gagal menghapus leger beku."))?;

    let scope_key = format!("{id_ta}_{sem}_{rombel}");
    sync::enqueue(
        &tx,
        &client_id,
        "attendance-ledger",
        "delete",
        &scope_key,
        &json!({
            "id_tahun_ajaran": id_ta,
            "semester": sem,
            "id_rombel": rombel,
        }),
        None,
    )?;

    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({ "sukses": true, "deleted_count": count }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn setup_test_state() -> (tempfile::TempDir, MobileState) {
        let dir = tempdir().expect("create tempdir");
        storage::initialize(dir.path()).expect("init db");
        let state = MobileState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        let conn = storage::database(&state.data_dir).expect("init db");

        conn.execute_batch(
            r#"
            INSERT INTO akademik_tahun_ajaran (
                id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at
            ) VALUES ('ta_2026_ganjil', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1, '2026-07-01', '2026-07-01');

            INSERT INTO akademik_rombel (
                id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
            ) VALUES ('rombel_10a', 'ta_2026_ganjil', 10, 'X-A', 36, 1);

            INSERT INTO master_data (
                id_unik, kode_karyawan, nama, divisi, status_aktif, tanggal_daftar, id_shift
            ) VALUES
                ('sis_01', 'S-01', 'Siti Rahma', 'Peserta Didik', 'Aktif', '2026-07-01', 1),
                ('sis_02', 'S-02', 'Ahmad Fadil', 'Peserta Didik', 'Aktif', '2026-07-01', 1);

            INSERT INTO siswa_data (
                id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel, angkatan,
                status, created_at, updated_at
            ) VALUES
                ('sis_01', '1001', '00123', 'Siti Rahma', 'P', 'rombel_10a', 2026, 'Aktif', '2026-07-01', '2026-07-01'),
                ('sis_02', '1002', '00124', 'Ahmad Fadil', 'L', 'rombel_10a', 2026, 'Aktif', '2026-07-01', '2026-07-01');

            INSERT INTO absensi_harian (
                id_absensi, tanggal, id_karyawan, nama, kelas_divisi, jam_masuk,
                status_kehadiran, status_absen, sumber, update_terakhir,
                id_shift, bulan, tahun, id_sesi
            ) VALUES
                (1, '2026-09-01', 'sis_01', 'Siti Rahma', 'Peserta Didik', '07:05:00', 'Hadir', 'Tepat Waktu', 'Scanner', '2026-09-01 07:05:00', 1, 'September', 2026, 'NORMAL-20260901-sis_01-1'),
                (2, '2026-09-02', 'sis_01', 'Siti Rahma', 'Peserta Didik', '07:10:00', 'Hadir', 'Tepat Waktu', 'Scanner', '2026-09-02 07:10:00', 1, 'September', 2026, 'NORMAL-20260902-sis_01-1'),
                (3, '2026-09-01', 'sis_02', 'Ahmad Fadil', 'Peserta Didik', '07:08:00', 'Hadir', 'Tepat Waktu', 'Scanner', '2026-09-01 07:08:00', 1, 'September', 2026, 'NORMAL-20260901-sis_02-1'),
                (4, '2026-09-02', 'sis_02', 'Ahmad Fadil', 'Peserta Didik', NULL, 'Sakit', 'Sakit', 'Import Manual', '2026-09-02 07:00:00', 1, 'September', 2026, 'NORMAL-20260902-sis_02-1');
            "#,
        )
        .expect("seed test data");

        (dir, state)
    }

    #[test]
    fn test_attendance_ledger_preview_and_freeze_lifecycle() {
        let (_dir, state) = setup_test_state();

        let preview = get_ledger_preview(&state, "ta_2026_ganjil", "Ganjil", Some("rombel_10a"))
            .expect("get preview");
        let students = preview["students"].as_array().expect("students array");
        assert_eq!(students.len(), 2);

        let freeze_payload = json!({
            "id_tahun_ajaran": "ta_2026_ganjil",
            "semester": "Ganjil",
            "id_rombel": "rombel_10a",
        });

        let freeze_res = freeze_attendance_ledger(&state, "wali_kelas_10a", &freeze_payload, false)
            .expect("freeze ledger");
        assert_eq!(freeze_res["sukses"], true);
        assert_eq!(freeze_res["total_dibekukan"], 2);

        let frozen = get_frozen_ledger(&state, "ta_2026_ganjil", "Ganjil", Some("rombel_10a"))
            .expect("get frozen ledger");
        let frozen_arr = frozen.as_array().expect("frozen array");
        assert_eq!(frozen_arr.len(), 2);
        assert_eq!(frozen_arr[0]["dibekukan_oleh"], "wali_kelas_10a");

        let del_res = delete_frozen_ledger(&state, "ta_2026_ganjil", "Ganjil", "rombel_10a", false)
            .expect("delete frozen ledger");
        assert_eq!(del_res["sukses"], true);

        let frozen_after =
            get_frozen_ledger(&state, "ta_2026_ganjil", "Ganjil", Some("rombel_10a"))
                .expect("get frozen ledger after delete");
        assert_eq!(frozen_after.as_array().expect("empty array").len(), 0);
    }

    #[test]
    fn decision_c_ledger_ignores_client_items_and_rejects_refreeze() {
        let (_dir, state) = setup_test_state();

        let spoofed_payload = json!({
            "id_tahun_ajaran": "ta_2026_ganjil",
            "semester": "Ganjil",
            "id_rombel": "rombel_10a",
            "items": [{ "id_siswa": "sis_fake", "hadir": 999 }],
        });

        let freeze_res = freeze_attendance_ledger(&state, "wali_kelas_10a", &spoofed_payload, false)
            .expect("initial freeze succeeds ignoring spoofed items");
        assert_eq!(freeze_res["total_dibekukan"], 2);

        let refreeze_err = freeze_attendance_ledger(&state, "wali_kelas_10a", &spoofed_payload, false)
            .expect_err("re-freeze must be rejected until deleted");
        assert_eq!(refreeze_err.code, "CONFLICT");
    }
}
