// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/grades.rs`.

use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{
    config::MobileState,
    models::CommandError,
    nilai_akhir::{self, JENIS_EFEKTIF_SQL},
    storage, sync,
};

/// Modul nilai akademik (v28).
///
/// Kedua tabelnya IKUT SINKRONISASI dan melewati outbox, jadi setiap penulisan
/// di sini mengikuti pola `class_attendance.rs`: tulis ke SQLite lokal dan
/// daftarkan event outbox-nya di dalam SATU transaksi. Menulis lokal tanpa
/// event berarti nilai yang hanya ada di satu perangkat; mendaftarkan event
/// tanpa tulisan lokal berarti guru tidak melihat apa yang baru ia simpan.
///
/// Yang paling mudah salah di modul ini: `skor` NULL berarti BELUM DINILAI,
/// bukan nol. Tidak ada satu pun `unwrap_or(0.0)` di berkas ini, dan tidak
/// boleh ada.

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

fn optional_text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|teks| !teks.is_empty())
        .map(str::to_owned)
}

fn integer(value: &Value, key: &str, fallback: i64) -> i64 {
    value.get(key).and_then(Value::as_i64).unwrap_or(fallback)
}

/// Id baris: `<prefix><epoch detik>-<48 bit acak>`.
/// Bagian acak mencegah tabrakan saat menyimpan satu kelas sekaligus.
fn new_grade_id(prefix: &str) -> String {
    let mut bytes = [0u8; 6];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    format!(
        "{prefix}{}-{}",
        storage::now_epoch_seconds(),
        hex::encode(bytes)
    )
}

/// Stempel waktu dari SQLite, bukan dari jam proses.
///
/// Baris yang sama bisa ditulis Rust di satu perangkat dan dibaca TypeScript di
/// perangkat lain; dua sumber jam menghasilkan urutan yang tidak bisa dipercaya.
fn sqlite_now(transaction: &rusqlite::Transaction<'_>) -> String {
    transaction
        .query_row("SELECT datetime('now');", [], |row| row.get::<_, String>(0))
        .unwrap_or_default()
}

const JENIS_PENILAIAN: &[&str] = &["Tugas", "Ulangan Harian", "Praktik", "UTS", "UAS"];

/// Tolak jenis penilaian asing (jangan dinormalkan) agar tidak gagal CHECK constraint
/// saat push dan menghentikan event di outbox secara permanen.
fn jenis_penilaian(raw: &str) -> Result<&str, CommandError> {
    JENIS_PENILAIAN
        .iter()
        .find(|jenis| **jenis == raw)
        .copied()
        .ok_or_else(|| {
            CommandError::new(
                "VALIDATION_ERROR",
                format!(
                    "Jenis penilaian '{raw}' tidak dikenal. Gunakan salah satu dari: {}.",
                    JENIS_PENILAIAN.join(", ")
                ),
            )
        })
}

/// Nilai saringan jenis: nama jenis lama diterjemahkan ke id bawaannya, id
/// jenis (`jns-...`) diterima apa adanya, selain itu ditolak. Cermin
/// `jenisSaringan` di `services/grades.ts`.
fn jenis_saringan(raw: &str) -> Result<String, CommandError> {
    if raw.starts_with("jns-") {
        return Ok(raw.to_owned());
    }
    let jenis = jenis_penilaian(raw)?;
    nilai_akhir::id_jenis_efektif(None, jenis).ok_or_else(CommandError::internal)
}

fn semester(raw: &str) -> Result<&str, CommandError> {
    match raw {
        "Ganjil" => Ok("Ganjil"),
        "Genap" => Ok("Genap"),
        other => Err(CommandError::new(
            "VALIDATION_ERROR",
            format!("Semester '{other}' tidak dikenal. Gunakan Ganjil atau Genap."),
        )),
    }
}

/// Daftar penilaian satu semester, disaring rombel, mapel, dan jenis.
/// `AVG(skor)` mengabaikan NULL (hanya siswa yang sudah dinilai); `nama_rombel` ikut dibawa saat rombel kosong.
pub fn list_assessments(
    state: &MobileState,
    id_tahun_ajaran: &str,
    semester_filter: &str,
    id_rombel: Option<&str>,
    id_mapel: Option<&str>,
    jenis: Option<&str>,
    id_guru_cakupan: Option<&str>,
) -> Result<Value, CommandError> {
    let (sql, args) = assessment_list_query(
        id_tahun_ajaran,
        semester_filter,
        id_rombel,
        id_mapel,
        jenis,
        id_guru_cakupan,
    )?;
    let conn = storage::database(&state.data_dir)?;

    let mut stmt = conn.prepare(&sql).map_err(|e| {
        CommandError::new("DB_ERROR", format!("Gagal menyiapkan daftar nilai: {e}"))
    })?;

    let rows: Vec<Value> = stmt
        .query_map(rusqlite::params_from_iter(args.iter()), |row| {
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
                "jumlah_siswa": row.get::<_, i64>(17)?,
                "jumlah_dinilai": row.get::<_, i64>(18)?,
                // `Option<f64>`: NULL berarti belum ada satu pun skor, bukan nol.
                "rata_rata": row.get::<_, Option<f64>>(19)?,
                "id_jenis": row.get::<_, Option<String>>(20)?,
                "nama_jenis": row.get::<_, String>(21)?,
                "peran_kurikulum": super::intrakurikuler::turunkan_peran_kurikulum(
                    row.get::<_, Option<String>>(22)?.as_deref(),
                    row.get::<_, Option<String>>(20)?.as_deref(),
                ),
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect();

    let mut rows = rows;
    if !rows.is_empty() {
        let ids: Vec<String> = rows
            .iter()
            .filter_map(|r| r["id_penilaian"].as_str().map(str::to_owned))
            .collect();
        let placeholders = vec!["?"; ids.len()].join(", ");
        let sql_tp = format!(
            "SELECT id_penilaian, id_tp FROM nilai_penilaian_tp WHERE id_penilaian IN ({placeholders});"
        );
        let mut stmt_tp = conn.prepare(&sql_tp).map_err(|_| CommandError::internal())?;
        let mut map_tp: std::collections::HashMap<String, Vec<String>> =
            std::collections::HashMap::new();
        let pairs = stmt_tp
            .query_map(
                rusqlite::params_from_iter(ids.iter().map(|s| s.as_str())),
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .map_err(|_| CommandError::internal())?;
        for (id_p, id_t) in pairs.flatten() {
            map_tp.entry(id_p).or_default().push(id_t);
        }
        for r in &mut rows {
            if let Some(id_p) = r["id_penilaian"].as_str().map(str::to_owned) {
                r["tp_ids"] = json!(map_tp.get(&id_p).cloned().unwrap_or_default());
            }
        }
    }

    Ok(json!({ "items": rows }))
}

/// SQL + argumen `list_assessments`. Cerminan `listAssessments` di
/// `services/grades.ts`: filter kosong diabaikan, jenis asing DITOLAK.
fn assessment_list_query(
    id_tahun_ajaran: &str,
    semester_filter: &str,
    id_rombel: Option<&str>,
    id_mapel: Option<&str>,
    jenis: Option<&str>,
    id_guru_cakupan: Option<&str>,
) -> Result<(String, Vec<String>), CommandError> {
    let isi = |nilai: Option<&str>| {
        nilai
            .map(str::trim)
            .filter(|teks| !teks.is_empty())
            .map(str::to_owned)
    };

    let mut sql = format!(
        r#"
        SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
               p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
               p.bobot, p.kkm, p.nilai_maks, p.catatan, p.created_at, p.updated_at,
               COALESCE(m.nama_mapel, '') AS nama_mapel,
               COALESCE(r.nama_rombel, '') AS nama_rombel,
               (SELECT COUNT(*) FROM nilai_siswa n WHERE n.id_penilaian = p.id_penilaian)
                 AS jumlah_siswa,
               (SELECT COUNT(*) FROM nilai_siswa n
                 WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL)
                 AS jumlah_dinilai,
               (SELECT AVG(n.skor) FROM nilai_siswa n
                 WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL)
                 AS rata_rata,
               {JENIS_EFEKTIF_SQL} AS id_jenis,
               COALESCE(j.nama, p.jenis) AS nama_jenis,
               p.peran_kurikulum
          FROM nilai_penilaian p
          LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
          LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
          LEFT JOIN nilai_jenis j ON j.id_jenis = {JENIS_EFEKTIF_SQL}
         WHERE p.id_tahun_ajaran = ? AND p.semester = ?
        "#
    );
    let mut args = vec![id_tahun_ajaran.to_owned(), semester_filter.to_owned()];

    if let Some(rombel) = isi(id_rombel) {
        sql.push_str(" AND p.id_rombel = ?");
        args.push(rombel);
    }
    if let Some(mapel) = isi(id_mapel) {
        sql.push_str(" AND p.id_mapel = ?");
        args.push(mapel);
    }
    if let Some(raw) = isi(jenis) {
        sql.push_str(&format!(" AND {JENIS_EFEKTIF_SQL} = ?"));
        args.push(jenis_saringan(&raw)?);
    }
    if let Some(guru) = isi(id_guru_cakupan) {
        sql.push_str(
            " AND (EXISTS (SELECT 1 FROM akademik_guru_mapel gm WHERE gm.id_guru = ? AND gm.id_mapel = p.id_mapel AND gm.id_rombel = p.id_rombel) OR r.id_wali_kelas = ?)",
        );
        args.push(guru.clone());
        args.push(guru);
    }
    // Berbatas meski `nilai_penilaian` tumbuh per semester, bukan per hari:
    // tanpa rombel, satu semester seluruh sekolah bisa ribuan penilaian dan
    // halamannya merender semuanya sekaligus.
    sql.push_str(" ORDER BY p.tanggal DESC, p.created_at DESC LIMIT 300;");

    Ok((sql, args))
}

/// Satu penilaian beserta skor seluruh siswa rombelnya.
///
/// Roster diambil dari `siswa_data` dan di-LEFT JOIN ke `nilai_siswa`, bukan
/// sebaliknya: siswa yang belum punya baris nilai tetap harus muncul di layar
/// guru dengan kolom kosong. Mengambil dari `nilai_siswa` saja akan
/// menyembunyikan anak yang justru paling perlu dinilai.
pub fn get_assessment(state: &MobileState, id_penilaian: &str) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;

    let penilaian: Option<Value> = conn
        .query_row(
            &format!(
                r#"SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
                      p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
                      p.bobot, p.kkm, p.nilai_maks, p.catatan,
                      COALESCE(m.nama_mapel, '') AS nama_mapel,
                      COALESCE(r.nama_rombel, '') AS nama_rombel,
                      {JENIS_EFEKTIF_SQL} AS id_jenis,
                      COALESCE(j.nama, p.jenis) AS nama_jenis,
                      p.peran_kurikulum
                 FROM nilai_penilaian p
                 LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
                 LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
                 LEFT JOIN nilai_jenis j ON j.id_jenis = {JENIS_EFEKTIF_SQL}
                WHERE p.id_penilaian = ?1
                LIMIT 1;"#
            ),
            params![id_penilaian],
            |row| {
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
                    "nama_mapel": row.get::<_, String>(13)?,
                    "nama_rombel": row.get::<_, String>(14)?,
                    "id_jenis": row.get::<_, Option<String>>(15)?,
                    "nama_jenis": row.get::<_, String>(16)?,
                    "peran_kurikulum": super::intrakurikuler::turunkan_peran_kurikulum(
                        row.get::<_, Option<String>>(17)?.as_deref(),
                        row.get::<_, Option<String>>(15)?.as_deref(),
                    ),
                }))
            },
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some(mut penilaian) = penilaian else {
        return Err(CommandError::new("NOT_FOUND", "Penilaian tidak ditemukan."));
    };
    let mut stmt_tp = conn
        .prepare("SELECT id_tp FROM nilai_penilaian_tp WHERE id_penilaian = ?1;")
        .map_err(|_| CommandError::internal())?;
    let tp_ids: Vec<String> = stmt_tp
        .query_map(params![id_penilaian], |row| row.get(0))
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect();
    penilaian["tp_ids"] = json!(tp_ids);

    let id_rombel = penilaian
        .get("id_rombel")
        .and_then(Value::as_str)
        .unwrap_or("");

    let mut stmt = conn
        .prepare(
            r#"SELECT s.id_siswa, s.nama_lengkap, COALESCE(s.nis, '') AS nis,
                      n.id_nilai, n.skor, n.keterangan
                 FROM siswa_data s
                 LEFT JOIN nilai_siswa n
                        ON n.id_siswa = s.id_siswa AND n.id_penilaian = ?1
                WHERE s.id_rombel = ?2 AND s.status = 'Aktif'
             ORDER BY s.nama_lengkap ASC
                LIMIT 200;"#,
        )
        .map_err(|_| CommandError::internal())?;

    let items: Vec<Value> = stmt
        .query_map(params![id_penilaian, id_rombel], |row| {
            Ok(json!({
                "id_siswa": row.get::<_, String>(0)?,
                "nama_lengkap": row.get::<_, String>(1)?,
                "nis": row.get::<_, String>(2)?,
                "id_nilai": row.get::<_, Option<String>>(3)?,
                // NULL = belum dinilai. JANGAN diganti 0.
                "skor": row.get::<_, Option<f64>>(4)?,
                "keterangan": row.get::<_, Option<String>>(5)?,
            }))
        })
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect();

    Ok(json!({ "penilaian": penilaian, "items": items }))
}

/// `(id_jenis, jenis warisan)` untuk penilaian yang disimpan.
///
/// Klien baru mengirim `id_jenis`; klien lama hanya `jenis`. Kolom `jenis`
/// tetap terisi nama yang lolos CHECK lama (`nilai_akhir::jenis_warisan`),
/// supaya perangkat yang belum diperbarui tetap menerima barisnya. Jenis
/// nonaktif ditolak, kecuali penilaian itu memang sudah memakainya.
fn jenis_untuk_simpan(
    tx: &rusqlite::Transaction<'_>,
    draft: &Value,
    id_penilaian: &str,
    is_new: bool,
) -> Result<(String, String), CommandError> {
    let Some(id_jenis) = optional_text(draft, "id_jenis") else {
        let jenis = jenis_penilaian(text(draft, "jenis"))?;
        let id = nilai_akhir::id_jenis_efektif(None, jenis).ok_or_else(CommandError::internal)?;
        return Ok((id, jenis.to_owned()));
    };
    let aktif: Option<i64> = tx
        .query_row(
            "SELECT is_aktif FROM nilai_jenis WHERE id_jenis = ?1;",
            params![id_jenis],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let Some(aktif) = aktif else {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Jenis penilaian tidak ditemukan.",
        ));
    };
    if aktif != 1 {
        let tersimpan: Option<Option<String>> = if is_new {
            None
        } else {
            tx.query_row(
                &format!(
                    "SELECT {JENIS_EFEKTIF_SQL} FROM nilai_penilaian p WHERE p.id_penilaian = ?1;"
                ),
                params![id_penilaian],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| CommandError::internal())?
        };
        if tersimpan.flatten().as_deref() != Some(id_jenis.as_str()) {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                "Jenis penilaian ini nonaktif.",
            ));
        }
    }
    let jenis = nilai_akhir::jenis_warisan(&id_jenis);
    Ok((id_jenis, jenis))
}

// `kkm` hanya diambil saat penilaian baru dibuat; pembaruan mempertahankan nilai lama.
// Cakupan guru (audit keamanan Fase 3b, T-34).

/// Izin mengisi nilai mapel/rombel mana pun. Kembar `IZIN_NILAI_SEMUA_GURU`
/// di `validations/cakupan-guru.ts`.
pub const IZIN_NILAI_SEMUA_GURU: &str = "grades.manage_all";
pub const IZIN_WALI_KELAS: &str = "grades.homeroom";
pub const PESAN_NILAI_DI_LUAR_TUGAS: &str = "Nilai hanya bisa diisi untuk mapel dan rombel yang ditugaskan kepada Anda.";
pub const PESAN_BUKAN_WALI_KELAS: &str = "Aksi ini hanya dapat dilakukan oleh wali kelas rombel tersebut atau pemegang izin semua guru.";
/// `1` bila guru (`?` 1) ditugaskan mengajar mapel (`?` 2) di rombel (`?` 3).
/// Kembar `NILAI_CAKUPAN_SQL` di `validations/cakupan-guru.ts`.
pub const NILAI_CAKUPAN_SQL: &str = "SELECT EXISTS(SELECT 1 FROM akademik_guru_mapel WHERE id_guru = ? AND id_mapel = ? AND id_rombel = ?) AS boleh;";
/// `1` bila rombel (`?` 1) diampu oleh wali kelas (`?` 2).
/// Kembar `WALI_KELAS_CAKUPAN_SQL` di `validations/cakupan-guru.ts`.
pub const WALI_KELAS_CAKUPAN_SQL: &str = "SELECT EXISTS(SELECT 1 FROM akademik_rombel WHERE id_rombel = ? AND id_wali_kelas = ?) AS boleh;";

pub(crate) fn semua_guru(operator: &super::models::OperatorUser) -> bool {
    operator.is_superadmin || operator.permissions.iter().any(|p| p == IZIN_NILAI_SEMUA_GURU)
}

fn ditugaskan(
    state: &MobileState,
    id_guru: &str,
    id_mapel: &str,
    id_rombel: &str,
) -> Result<(), CommandError> {
    let boleh: bool = storage::database(&state.data_dir)?
        .query_row(NILAI_CAKUPAN_SQL, params![id_guru, id_mapel, id_rombel], |row| row.get(0))
        .map_err(|_| CommandError::internal())?;
    if boleh {
        Ok(())
    } else {
        Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_DI_LUAR_TUGAS))
    }
}

/// Penilaian yang sudah tersimpan juga harus milik tugas pemanggil, supaya
/// penilaian guru lain tidak bisa ditimpa lewat id-nya.
fn penilaian_dalam_tugas(
    state: &MobileState,
    id_penilaian: &str,
    id_guru: &str,
) -> Result<(), CommandError> {
    let lama: Option<(String, String)> = storage::database(&state.data_dir)?
        .query_row(
            "SELECT id_mapel, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
            params![id_penilaian],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    match lama {
        Some((id_mapel, id_rombel)) => ditugaskan(state, id_guru, &id_mapel, &id_rombel),
        None => Ok(()),
    }
}

/// Cakupan untuk simpan penilaian: `id_guru` atas nama sendiri, mapel/rombel
/// draft dan penilaian lama (bila ada) termasuk tugas pemanggil.
pub fn cakupkan_penilaian(
    state: &MobileState,
    draft: &mut Value,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    super::class_attendance::cakupkan_draft(draft, operator, IZIN_NILAI_SEMUA_GURU)?;
    let id_guru = text(draft, "id_guru").to_owned();
    ditugaskan(state, &id_guru, text(draft, "id_mapel"), text(draft, "id_rombel"))?;
    penilaian_dalam_tugas(state, text(draft, "id_penilaian"), &id_guru)
}

/// Validasi murni cakupan wali kelas (`id_wali_kelas` di `akademik_rombel`).
/// Kembar `waliKelasDitolak` di `validations/cakupan-guru.ts`.
pub fn wali_kelas_ditolak(
    id_wali_rombel: Option<&str>,
    semua_guru: bool,
    id_karyawan_sesi: Option<&str>,
) -> Option<&'static str> {
    if semua_guru {
        return None;
    }
    let sesi = id_karyawan_sesi.map(str::trim).filter(|s| !s.is_empty());
    let Some(sesi) = sesi else {
        return Some(super::class_attendance::PESAN_GURU_BELUM_TERTAUT);
    };
    if id_wali_rombel.map(str::trim).unwrap_or("") != sesi {
        return Some(PESAN_BUKAN_WALI_KELAS);
    }
    None
}

/// Cakupan wali kelas rombel (`akademik_rombel.id_wali_kelas`).
pub fn cakupkan_wali_kelas(
    state: &MobileState,
    id_rombel: &str,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    let id_guru = super::class_attendance::id_guru_efektif("", false, operator.id_karyawan.as_deref())
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    let boleh: bool = storage::database(&state.data_dir)?
        .query_row(WALI_KELAS_CAKUPAN_SQL, params![id_rombel.trim(), id_guru], |row| row.get(0))
        .map_err(|_| CommandError::internal())?;
    if boleh {
        Ok(())
    } else {
        Err(CommandError::new("VALIDATION_ERROR", PESAN_BUKAN_WALI_KELAS))
    }
}

fn perlu_batasi_baca_nilai(operator: &super::models::OperatorUser) -> bool {
    !semua_guru(operator)
        && operator
            .permissions
            .iter()
            .any(|p| p == "grades.manage" || p == IZIN_WALI_KELAS)
}

/// Mengembalikan `None` bila bebas membaca semua nilai, `Some(None)` bila dibatasi
/// namun akun belum tertaut ke personil guru, atau `Some(Some(id_guru))`.
pub fn id_guru_cakupan_baca(operator: &super::models::OperatorUser) -> Option<Option<String>> {
    if !perlu_batasi_baca_nilai(operator) {
        return None;
    }
    let id = operator
        .id_karyawan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    Some(id)
}

/// Cakupan hapus/akses penilaian berdasarkan id: penilaiannya harus ada dan
/// termasuk tugas pemanggil (kecuali pemegang `grades.manage_all`).
pub fn cakupkan_hapus_penilaian(
    state: &MobileState,
    id_penilaian: &str,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    let id_guru = super::class_attendance::id_guru_efektif("", false, operator.id_karyawan.as_deref())
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    let ada: bool = storage::database(&state.data_dir)?
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM nilai_penilaian WHERE id_penilaian = ?);",
            params![id_penilaian],
            |row| row.get(0),
        )
        .map_err(|_| CommandError::internal())?;
    if !ada {
        return Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_DI_LUAR_TUGAS));
    }
    penilaian_dalam_tugas(state, id_penilaian, &id_guru)
}

/// Cakupan baca satu penilaian beserta skor siswanya: pemegang `grades.view`
/// murni (tanpa `grades.manage` atau `grades.homeroom`) tidak dibatasi; guru
/// pengelola dibatasi ke mapel & rombel tugasnya atau rombel perwaliannya.
pub fn cakupkan_baca_penilaian(
    state: &MobileState,
    id_penilaian: &str,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    if !perlu_batasi_baca_nilai(operator) {
        return Ok(());
    }
    let id_guru = super::class_attendance::id_guru_efektif("", false, operator.id_karyawan.as_deref())
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    let conn = storage::database(&state.data_dir)?;
    let lama: Option<(String, String)> = conn
        .query_row(
            "SELECT id_mapel, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
            params![id_penilaian.trim()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let Some((id_mapel, id_rombel)) = lama else {
        return Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_DI_LUAR_TUGAS));
    };
    let boleh_mapel: bool = conn
        .query_row(NILAI_CAKUPAN_SQL, params![&id_guru, &id_mapel, &id_rombel], |row| row.get(0))
        .map_err(|_| CommandError::internal())?;
    if boleh_mapel {
        return Ok(());
    }
    let boleh_wali: bool = conn
        .query_row(WALI_KELAS_CAKUPAN_SQL, params![&id_rombel, &id_guru], |row| row.get(0))
        .map_err(|_| CommandError::internal())?;
    if boleh_wali {
        return Ok(());
    }
    Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_DI_LUAR_TUGAS))
}

/// Cakupan untuk simpan nilai siswa: penilaiannya termasuk tugas pemanggil.
pub fn cakupkan_nilai(
    state: &MobileState,
    draft: &Value,
    operator: &super::models::OperatorUser,
) -> Result<(), CommandError> {
    cakupkan_hapus_penilaian(state, text(draft, "id_penilaian"), operator)
}

// Kunci nilai per tahun ajaran + semester (audit keamanan Fase 6, T-40).
// Kembar `validations/kunci-nilai.ts`, vektor sama di kedua tes.

/// Kunci `setting_gex_system`: larik JSON berisi `"id_tahun_ajaran|semester"`.
pub const KUNCI_NILAI_TERKUNCI: &str = "nilai_semester_terkunci";
pub const PESAN_NILAI_TERKUNCI: &str = "Nilai semester ini sudah dikunci. Perubahan hanya bisa dilakukan pemegang izin semua guru.";
pub const PERIODE_PENILAIAN_SQL: &str = "SELECT id_tahun_ajaran, semester FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;";

pub fn periode_kunci(id_tahun_ajaran: &str, semester: &str) -> String {
    format!("{}|{}", id_tahun_ajaran.trim(), semester.trim())
}

/// Isi setting yang rusak dibaca sebagai kosong (tidak ada yang terkunci):
/// setting ini hanya ditulis lewat `atur_kunci`, jadi isi rusak berarti
/// penulisan langsung ke database, bukan jalur aplikasi.
pub fn daftar_kunci(teks: Option<&str>) -> Vec<String> {
    let mut daftar: Vec<String> = teks
        .and_then(|teks| serde_json::from_str::<Vec<Value>>(teks).ok())
        .unwrap_or_default()
        .iter()
        .filter_map(Value::as_str)
        .map(|item| item.trim().to_owned())
        .filter(|item| !item.is_empty())
        .collect();
    daftar.sort();
    daftar.dedup();
    daftar
}

pub fn semester_terkunci(teks: Option<&str>, id_tahun_ajaran: &str, semester: &str) -> bool {
    daftar_kunci(teks).contains(&periode_kunci(id_tahun_ajaran, semester))
}

/// Daftar baru setelah satu periode dikunci atau dibuka.
pub fn atur_kunci(teks: Option<&str>, id_tahun_ajaran: &str, semester: &str, terkunci: bool) -> Vec<String> {
    let periode = periode_kunci(id_tahun_ajaran, semester);
    let mut daftar: Vec<String> = daftar_kunci(teks).into_iter().filter(|item| item != &periode).collect();
    if terkunci {
        daftar.push(periode);
        daftar.sort();
    }
    daftar
}

/// Tolak perubahan penilaian/nilai di semester terkunci. Periode penilaian
/// lama ikut diperiksa supaya penilaian tidak bisa dipindah keluar dari
/// semester terkunci lewat edit.
pub fn tolak_nilai_terkunci(
    state: &MobileState,
    operator: &super::models::OperatorUser,
    id_penilaian: &str,
    periode_draft: Option<(&str, &str)>,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    let connection = storage::database(&state.data_dir)?;
    let teks: Option<String> = connection
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?;",
            params![KUNCI_NILAI_TERKUNCI],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let mut periode: Vec<(String, String)> = periode_draft
        .map(|(tahun, semester)| (tahun.to_owned(), semester.to_owned()))
        .into_iter()
        .collect();
    if !id_penilaian.trim().is_empty() {
        let lama: Option<(String, String)> = connection
            .query_row(PERIODE_PENILAIAN_SQL, params![id_penilaian], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()
            .map_err(|_| CommandError::internal())?;
        periode.extend(lama);
    }
    if periode
        .iter()
        .any(|(tahun, semester)| semester_terkunci(teks.as_deref(), tahun, semester))
    {
        return Err(CommandError::new("VALIDATION_ERROR", PESAN_NILAI_TERKUNCI));
    }
    Ok(())
}

pub fn save_assessment(state: &MobileState, draft: &Value) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    let now = sqlite_now(&tx);
    let is_new = text(draft, "id_penilaian").is_empty();
    let id_penilaian = if is_new {
        new_grade_id("nil-")
    } else {
        text(draft, "id_penilaian").to_owned()
    };

    let id_tahun_ajaran = text(draft, "id_tahun_ajaran");
    let semester_value = semester(text(draft, "semester"))?;
    let id_rombel = text(draft, "id_rombel");
    let id_mapel = text(draft, "id_mapel");
    let id_guru = text(draft, "id_guru");
    let (id_jenis, jenis) = jenis_untuk_simpan(&tx, draft, &id_penilaian, is_new)?;
    let nama_penilaian = text(draft, "nama_penilaian");
    let tanggal = text(draft, "tanggal");
    let catatan = optional_text(draft, "catatan");

    if id_tahun_ajaran.is_empty()
        || id_rombel.is_empty()
        || id_mapel.is_empty()
        || id_guru.is_empty()
        || nama_penilaian.is_empty()
        || tanggal.is_empty()
    {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tahun ajaran, rombel, mata pelajaran, guru, nama penilaian, dan tanggal wajib diisi.",
        ));
    }

    let bobot_raw = match draft.get("bobot") {
        None | Some(Value::Null) => 1,
        Some(val) => val.as_i64().ok_or_else(|| {
            CommandError::new(
                "VALIDATION_ERROR",
                "Bobot penilaian harus bilangan bulat 1% sampai 100%.",
            )
        })?,
    };
    let nilai_maks = match draft.get("nilai_maks") {
        None | Some(Value::Null) => 100,
        Some(val) => val.as_i64().ok_or_else(|| {
            CommandError::new(
                "VALIDATION_ERROR",
                "Nilai maksimum harus bilangan bulat 1 sampai 1000.",
            )
        })?,
    };
    if !(1..=1000).contains(&nilai_maks) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Nilai maksimum harus bilangan bulat 1 sampai 1000.",
        ));
    }

    let terpakai_lain: i64 = tx
        .query_row(
            &format!(
                "SELECT COALESCE(SUM(p.bobot), 0)
                 FROM nilai_penilaian p
                 WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
                   AND p.id_mapel = ?4 AND {JENIS_EFEKTIF_SQL} = ?5
                   AND p.id_penilaian <> ?6;"
            ),
            params![
                id_tahun_ajaran,
                semester_value,
                id_rombel,
                id_mapel,
                id_jenis,
                id_penilaian
            ],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|_| CommandError::internal())?;

    let mut bobot_lama: Option<i64> = None;
    if !is_new {
        let lama: Option<(i64, String, String, String, String, Option<String>, Option<f64>)> = tx
            .query_row(
                &format!(
                    "SELECT p.bobot, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_mapel,
                            {JENIS_EFEKTIF_SQL} AS id_jenis_lama,
                            (SELECT MAX(n.skor) FROM nilai_siswa n
                              WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL) AS maks_skor
                     FROM nilai_penilaian p
                     WHERE p.id_penilaian = ?1
                     LIMIT 1;"
                ),
                params![id_penilaian],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                    ))
                },
            )
            .optional()
            .map_err(|_| CommandError::internal())?;
        if let Some((b_lama, ta_lama, sem_lama, r_lama, m_lama, j_lama, maks_skor)) = lama {
            if let Some(maks) = maks_skor {
                if (nilai_maks as f64) < maks {
                    return Err(CommandError::new(
                        "VALIDATION_ERROR",
                        format!(
                            "Nilai maksimum tidak boleh lebih kecil dari skor siswa yang sudah tercatat ({maks})."
                        ),
                    ));
                }
            }
            if ta_lama == id_tahun_ajaran
                && sem_lama == semester_value
                && r_lama == id_rombel
                && m_lama == id_mapel
                && j_lama.as_deref() == Some(id_jenis.as_str())
            {
                bobot_lama = Some(b_lama);
            }
        }
    }

    let bobot = nilai_akhir::validate_bobot_penilaian(bobot_raw, terpakai_lain, bobot_lama)
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;

    // Keunikan ditegakkan di APLIKASI, bukan lewat UNIQUE constraint. Tabel ini
    // melewati outbox: sebuah UNIQUE akan membuat push dari perangkat kedua
    // gagal PERMANEN dengan `next_retry_at = NULL`, dan nilainya hilang tanpa
    // jalan pulih dari UI. Aturan yang sama dengan `hari_libur_whitelist`.
    let bentrok: Option<String> = tx
        .query_row(
            r#"SELECT nama_penilaian FROM nilai_penilaian
                WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
                  AND id_mapel = ?4 AND LOWER(TRIM(nama_penilaian)) = LOWER(TRIM(?5))
                  AND id_penilaian <> ?6
                LIMIT 1;"#,
            params![
                id_tahun_ajaran,
                semester_value,
                id_rombel,
                id_mapel,
                nama_penilaian,
                id_penilaian
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    if let Some(nama) = bentrok {
        return Err(CommandError::new(
            "DUPLICATE_ASSESSMENT",
            format!(
                "Penilaian bernama '{nama}' sudah ada pada mata pelajaran dan rombel ini di semester yang sama."
            ),
        ));
    }

    // KKM dibekukan: draft hanya dipakai saat baris BARU dibuat.
    let kkm_tersimpan: Option<i64> = tx
        .query_row(
            "SELECT kkm FROM nilai_penilaian WHERE id_penilaian = ?1 LIMIT 1;",
            params![id_penilaian],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let kkm = match kkm_tersimpan {
        Some(nilai) => nilai,
        None => {
            // Diambil dari mapelnya bila draft tidak menyebutkan, supaya guru
            // tidak perlu mengetik ulang angka yang sudah jadi kebijakan sekolah.
            let bawaan_mapel: Option<i64> = tx
                .query_row(
                    "SELECT kkm FROM akademik_mapel WHERE id_mapel = ?1 LIMIT 1;",
                    params![id_mapel],
                    |row| row.get::<_, i64>(0),
                )
                .optional()
                .map_err(|_| CommandError::internal())?;
            integer(draft, "kkm", bawaan_mapel.unwrap_or(75)).clamp(0, 100)
        }
    };

    let created_at: String = if is_new {
        now.clone()
    } else {
        tx.query_row(
            "SELECT created_at FROM nilai_penilaian WHERE id_penilaian = ?1 LIMIT 1;",
            params![id_penilaian],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?
        .unwrap_or_else(|| now.clone())
    };

    let peran_input = super::intrakurikuler::validate_peran_kurikulum(
        draft.get("peran_kurikulum").and_then(Value::as_str),
    )
    .map_err(|msg| CommandError::new("VALIDATION_ERROR", msg))?;
    let peran_kurikulum: String = match peran_input {
        Some(p) => p,
        None if is_new => {
            super::intrakurikuler::turunkan_peran_kurikulum(None, Some(&id_jenis)).to_owned()
        }
        None => tx
            .query_row(
                "SELECT peran_kurikulum FROM nilai_penilaian WHERE id_penilaian = ?1 LIMIT 1;",
                params![id_penilaian],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()
            .map_err(|_| CommandError::internal())?
            .flatten()
            .unwrap_or_else(|| {
                super::intrakurikuler::turunkan_peran_kurikulum(None, Some(&id_jenis)).to_owned()
            }),
    };

    tx.execute(
        r#"
        INSERT INTO nilai_penilaian (
            id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru,
            jenis, nama_penilaian, tanggal, bobot, kkm, nilai_maks, catatan,
            created_at, updated_at, id_jenis, peran_kurikulum
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
        ON CONFLICT(id_penilaian) DO UPDATE SET
            id_jenis = excluded.id_jenis,
            peran_kurikulum = excluded.peran_kurikulum,
            id_tahun_ajaran = excluded.id_tahun_ajaran,
            semester = excluded.semester,
            id_rombel = excluded.id_rombel,
            id_mapel = excluded.id_mapel,
            id_guru = excluded.id_guru,
            jenis = excluded.jenis,
            nama_penilaian = excluded.nama_penilaian,
            tanggal = excluded.tanggal,
            bobot = excluded.bobot,
            nilai_maks = excluded.nilai_maks,
            catatan = excluded.catatan,
            updated_at = excluded.updated_at;
        "#,
        params![
            id_penilaian,
            id_tahun_ajaran,
            semester_value,
            id_rombel,
            id_mapel,
            id_guru,
            jenis,
            nama_penilaian,
            tanggal,
            bobot,
            kkm,
            nilai_maks,
            catatan,
            created_at,
            now,
            id_jenis,
            peran_kurikulum,
        ],
    )
    .map_err(|e| CommandError::new("DB_ERROR", format!("Gagal menyimpan penilaian: {e}")))?;

    let payload = json!({
        "id_penilaian": id_penilaian,
        "id_tahun_ajaran": id_tahun_ajaran,
        "semester": semester_value,
        "id_rombel": id_rombel,
        "id_mapel": id_mapel,
        "id_guru": id_guru,
        "jenis": jenis,
        "id_jenis": id_jenis,
        "peran_kurikulum": peran_kurikulum,
        "nama_penilaian": nama_penilaian,
        "tanggal": tanggal,
        "bobot": bobot,
        "kkm": kkm,
        "nilai_maks": nilai_maks,
        "catatan": catatan,
        "created_at": created_at,
        "updated_at": now,
    });

    sync::enqueue(
        &tx,
        &client_id,
        "grade",
        if is_new { "create" } else { "update" },
        &id_penilaian,
        &payload,
        None,
    )?;

    if let Some(tp_val) = draft.get("tp_ids") {
        let tp_ids = super::master_tp::validate_tp_ids(Some(tp_val))
            .map_err(|msg| CommandError::new("VALIDATION_ERROR", msg))?;
        if !tp_ids.is_empty() {
            let placeholders = vec!["?"; tp_ids.len()].join(", ");
            let sql_check = format!("SELECT COUNT(*) FROM master_tp WHERE id_tp IN ({placeholders});");
            let count: i64 = tx
                .query_row(
                    &sql_check,
                    rusqlite::params_from_iter(tp_ids.iter().map(|s| s.as_str())),
                    |row| row.get(0),
                )
                .map_err(|_| CommandError::internal())?;
            if count as usize != tp_ids.len() {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    "Sebagian TP yang dipilih tidak ditemukan di Master TP.",
                ));
            }
        }
        let existing_links: Vec<(String, String)> = {
            let mut stmt = tx
                .prepare("SELECT id_tautan, id_tp FROM nilai_penilaian_tp WHERE id_penilaian = ?1;")
                .map_err(|_| CommandError::internal())?;
            let items = stmt
                .query_map(params![id_penilaian], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|_| CommandError::internal())?
                .filter_map(Result::ok)
                .collect();
            items
        };
        let target_set: std::collections::HashSet<&str> =
            tp_ids.iter().map(String::as_str).collect();
        let existing_tp_set: std::collections::HashSet<String> =
            existing_links.iter().map(|(_, t)| t.clone()).collect();
        for (id_tautan, id_tp) in &existing_links {
            if !target_set.contains(id_tp.as_str()) {
                tx.execute(
                    "DELETE FROM nilai_penilaian_tp WHERE id_tautan = ?1;",
                    params![id_tautan],
                )
                .map_err(|_| CommandError::internal())?;
                sync::enqueue(
                    &tx,
                    &client_id,
                    "grade-tp-link",
                    "delete",
                    id_tautan,
                    &json!({ "id_tautan": id_tautan }),
                    None,
                )?;
            }
        }
        for id_tp in &tp_ids {
            if !existing_tp_set.contains(id_tp) {
                let id_tautan =
                    super::intrakurikuler::id_tautan_penilaian_tp(&id_penilaian, id_tp);
                tx.execute(
                    "INSERT INTO nilai_penilaian_tp (id_tautan, id_penilaian, id_tp, created_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(id_tautan) DO NOTHING;",
                    params![id_tautan, id_penilaian, id_tp, now],
                )
                .map_err(|_| CommandError::internal())?;
                sync::enqueue(
                    &tx,
                    &client_id,
                    "grade-tp-link",
                    "save",
                    &id_tautan,
                    &json!({
                        "id_tautan": id_tautan,
                        "id_penilaian": id_penilaian,
                        "id_tp": id_tp,
                        "created_at": now,
                    }),
                    None,
                )?;
            }
        }
    }

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "id_penilaian": id_penilaian }))
}

/// Simpan skor satu kelas sekaligus.
///
/// Seluruhnya dalam SATU transaksi: kegagalan di tengah tidak boleh
/// meninggalkan separuh kelas tersimpan dan separuhnya tidak, karena guru tidak
/// punya cara mengetahui mana yang sudah masuk.
///
/// Skor yang dikirim sebagai `null` DISIMPAN sebagai NULL, bukan dilewati dan
/// bukan diubah menjadi nol. Guru yang mengosongkan kembali sebuah nilai berhak
/// mengembalikan anak itu ke keadaan "belum dinilai".
pub fn save_scores(state: &MobileState, draft: &Value) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    let now = sqlite_now(&tx);
    let id_penilaian = text(draft, "id_penilaian");
    if id_penilaian.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Penilaian wajib dipilih sebelum menyimpan nilai.",
        ));
    }

    let nilai_maks: i64 = tx
        .query_row(
            "SELECT nilai_maks FROM nilai_penilaian WHERE id_penilaian = ?1 LIMIT 1;",
            params![id_penilaian],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Penilaian tidak ditemukan."))?;

    let items = draft
        .get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut tersimpan = 0usize;

    for item in items {
        let id_siswa = text(&item, "id_siswa");
        if id_siswa.is_empty() {
            continue;
        }

        // Nilai non-angka dan null sama-sama dianggap belum dinilai (None).
        let skor = item.get("skor").and_then(Value::as_f64);
        if let Some(nilai) = skor {
            if !nilai.is_finite() || nilai < 0.0 || nilai > nilai_maks as f64 {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    format!(
                        "Nilai {nilai} di luar rentang yang diizinkan (0 sampai {nilai_maks})."
                    ),
                ));
            }
        }
        let keterangan = optional_text(&item, "keterangan");

        let tersedia: Option<(String, String)> = tx
            .query_row(
                "SELECT id_nilai, created_at FROM nilai_siswa WHERE id_penilaian = ?1 AND id_siswa = ?2 LIMIT 1;",
                params![id_penilaian, id_siswa],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(|_| CommandError::internal())?;

        let (id_nilai, created_at) = match tersedia {
            Some(ada) => ada,
            None => (new_grade_id("nis-"), now.clone()),
        };

        tx.execute(
            r#"
            INSERT INTO nilai_siswa (
                id_nilai, id_penilaian, id_siswa, skor, keterangan, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id_nilai) DO UPDATE SET
                skor = excluded.skor,
                keterangan = excluded.keterangan,
                updated_at = excluded.updated_at;
            "#,
            params![
                id_nilai,
                id_penilaian,
                id_siswa,
                skor,
                keterangan,
                created_at,
                now,
            ],
        )
        .map_err(|e| CommandError::new("DB_ERROR", format!("Gagal menyimpan nilai: {e}")))?;

        sync::enqueue(
            &tx,
            &client_id,
            "grade-detail",
            "save",
            &id_nilai,
            &json!({
                "id_nilai": id_nilai,
                "id_penilaian": id_penilaian,
                "id_siswa": id_siswa,
                "skor": skor,
                "keterangan": keterangan,
                "created_at": created_at,
                "updated_at": now,
            }),
            None,
        )?;

        tersimpan += 1;
    }

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true, "tersimpan": tersimpan }))
}

/// Hapus penilaian beserta seluruh nilainya.
/// Setiap detail mendapat event `grade-detail/delete` sendiri karena `nilai_siswa` memakai `delete_missing: false`.
pub fn delete_assessment(state: &MobileState, id_penilaian: &str) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    let ada: Option<String> = tx
        .query_row(
            "SELECT id_penilaian FROM nilai_penilaian WHERE id_penilaian = ?1 LIMIT 1;",
            params![id_penilaian],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    if ada.is_none() {
        return Err(CommandError::new("NOT_FOUND", "Penilaian tidak ditemukan."));
    }

    let detail: Vec<(String, String)> = {
        let mut stmt = tx
            .prepare("SELECT id_nilai, id_siswa FROM nilai_siswa WHERE id_penilaian = ?1;")
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map(params![id_penilaian], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        rows
    };

    for (id_nilai, id_siswa) in detail {
        sync::enqueue(
            &tx,
            &client_id,
            "grade-detail",
            "delete",
            &id_nilai,
            &json!({
                "id_nilai": id_nilai,
                "id_penilaian": id_penilaian,
                "id_siswa": id_siswa,
            }),
            None,
        )?;
    }

    let tautan_ids: Vec<String> = {
        let mut stmt = tx
            .prepare("SELECT id_tautan FROM nilai_penilaian_tp WHERE id_penilaian = ?1;")
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map(params![id_penilaian], |row| row.get::<_, String>(0))
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        rows
    };
    tx.execute(
        "DELETE FROM nilai_penilaian_tp WHERE id_penilaian = ?1;",
        params![id_penilaian],
    )
    .map_err(|_| CommandError::internal())?;
    for id_tautan in tautan_ids {
        sync::enqueue(
            &tx,
            &client_id,
            "grade-tp-link",
            "delete",
            &id_tautan,
            &json!({ "id_tautan": id_tautan }),
            None,
        )?;
    }
    tx.execute(
        "DELETE FROM nilai_siswa WHERE id_penilaian = ?1;",
        params![id_penilaian],
    )
    .map_err(|_| CommandError::internal())?;
    tx.execute(
        "DELETE FROM nilai_penilaian WHERE id_penilaian = ?1;",
        params![id_penilaian],
    )
    .map_err(|_| CommandError::internal())?;

    sync::enqueue(
        &tx,
        &client_id,
        "grade",
        "delete",
        id_penilaian,
        &json!({ "id_penilaian": id_penilaian }),
        None,
    )?;

    tx.commit().map_err(|_| CommandError::internal())?;
    Ok(json!({ "sukses": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vektor kembar `kunci-nilai.test.ts`.
    #[test]
    fn kunci_nilai_kembar() {
        let kasus: [(Option<&str>, &str, &str, bool); 8] = [
            (None, "ta-1", "Ganjil", false),
            (Some(r#"["ta-1|Ganjil"]"#), "ta-1", "Ganjil", true),
            (Some(r#"["ta-1|Ganjil"]"#), "ta-1", "Genap", false),
            (Some(r#"["ta-1|Ganjil"]"#), "ta-2", "Ganjil", false),
            (Some(r#"[" ta-1|Ganjil "]"#), " ta-1 ", "Ganjil", true),
            (Some(r#"["ta-1|Ganjil", 5, null]"#), "ta-1", "Ganjil", true),
            (Some("rusak"), "ta-1", "Ganjil", false),
            (Some(""), "ta-1", "Ganjil", false),
        ];
        for (teks, tahun, semester, terkunci) in kasus {
            assert_eq!(semester_terkunci(teks, tahun, semester), terkunci, "{teks:?} {tahun} {semester}");
        }
        assert_eq!(
            atur_kunci(Some(r#"["ta-2|Genap","ta-2|Genap"]"#), "ta-1", "Ganjil", true),
            vec!["ta-1|Ganjil".to_owned(), "ta-2|Genap".to_owned()]
        );
        assert_eq!(
            atur_kunci(Some(r#"["ta-1|Ganjil","ta-2|Genap"]"#), "ta-1", "Ganjil", false),
            vec!["ta-2|Genap".to_owned()]
        );
        assert!(atur_kunci(None, "ta-1", "Genap", false).is_empty());
    }

    #[test]
    fn jenis_asing_ditolak_bukan_dinormalkan() {
        // Menormalkan nilai asing menjadi bawaan akan mengubah bug klien
        // menjadi baris yang salah tanpa jejak — dan CHECK constraint cloud
        // akan menolaknya saat push, menghentikan event-nya PERMANEN.
        assert!(jenis_penilaian("Kuis Dadakan").is_err());
        assert_eq!(jenis_penilaian("UTS").expect("UTS sah"), "UTS");
        assert_eq!(
            jenis_penilaian("Ulangan Harian").expect("UH sah"),
            "Ulangan Harian"
        );
    }

    #[test]
    fn semester_asing_ditolak() {
        assert!(semester("Pendek").is_err());
        assert_eq!(semester("Ganjil").expect("sah"), "Ganjil");
        assert_eq!(semester("Genap").expect("sah"), "Genap");
    }

    #[test]
    fn id_nilai_selalu_berbeda_meski_dibuat_beruntun() {
        // Penilaian satu kelas disimpan tiga puluh baris sekaligus; id epoch
        // telanjang sudah pernah bertabrakan persis pada pola itu.
        let ids: std::collections::HashSet<String> =
            (0..200).map(|_| new_grade_id("nis-")).collect();
        assert_eq!(ids.len(), 200, "id nilai bertabrakan dalam satu batch");
    }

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

    /// Vektor kembar: `listAssessments` di `services/grades.test.ts` memakai
    /// data dan harapan yang sama.
    #[test]
    fn daftar_penilaian_semua_rombel_dan_filter_jenis() {
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            r#"
            INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
            VALUES ('r7a', 'ta1', 7, 'VII A'), ('r7b', 'ta1', 7, 'VII B');
            INSERT INTO nilai_penilaian (id_penilaian, id_tahun_ajaran, semester, id_rombel,
              id_mapel, id_guru, jenis, nama_penilaian, tanggal, created_at, updated_at)
            VALUES
              ('p1', 'ta1', 'Ganjil', 'r7a', 'mtk', 'g', 'UTS', 'UTS MTK', '2026-09-01', 'x', 'x'),
              ('p2', 'ta1', 'Ganjil', 'r7b', 'mtk', 'g', 'Tugas', 'Tugas 1', '2026-09-02', 'x', 'x'),
              ('p3', 'ta1', 'Ganjil', 'r7b', 'ipa', 'g', 'UTS', 'UTS IPA', '2026-09-03', 'x', 'x'),
              ('p4', 'ta1', 'Genap', 'r7a', 'mtk', 'g', 'UTS', 'UTS Genap', '2026-09-04', 'x', 'x');
            "#,
        )
        .expect("seed");

        let ids = |rombel: Option<&str>, mapel: Option<&str>, jenis: Option<&str>| {
            let hasil =
                list_assessments(&state, "ta1", "Ganjil", rombel, mapel, jenis, None).expect("daftar");
            hasil["items"]
                .as_array()
                .expect("items")
                .iter()
                .map(|item| {
                    format!(
                        "{}:{}",
                        item["id_penilaian"].as_str().unwrap_or(""),
                        item["nama_rombel"].as_str().unwrap_or("")
                    )
                })
                .collect::<Vec<_>>()
        };

        assert_eq!(ids(None, None, None), ["p3:VII B", "p2:VII B", "p1:VII A"]);
        // String kosong = tanpa filter, sama dengan None.
        assert_eq!(ids(Some(" "), Some(""), Some("")), ids(None, None, None));
        assert_eq!(ids(Some("r7b"), None, None), ["p3:VII B", "p2:VII B"]);
        assert_eq!(ids(None, None, Some("UTS")), ["p3:VII B", "p1:VII A"]);
        assert_eq!(ids(Some("r7b"), Some("mtk"), Some("Tugas")), ["p2:VII B"]);

        let galat = list_assessments(&state, "ta1", "Ganjil", None, None, Some("Kuis"), None)
            .expect_err("jenis asing harus ditolak");
        assert_eq!(galat.code, "VALIDATION_ERROR");
    }

    /// Vektor kembar `grades.test.ts`: kuota bobot 100% per jenis saat buat
    /// & ubah, serta penolakan penurunan `nilai_maks` di bawah skor tercatat.
    #[test]
    fn kuota_bobot_penilaian_100_persen_dan_sunting() {
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            r#"
            INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
            VALUES ('r8a', 'ta1', 8, 'VIII A');
            INSERT INTO siswa_data (id_siswa, nama_lengkap, id_rombel, angkatan, status, created_at, updated_at)
            VALUES ('s-uji', 'Cici', 'r8a', 2026, 'Aktif', 'x', 'x');
            "#,
        )
        .expect("seed");

        let t1 = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 1",
                "tanggal": "2026-09-01",
                "bobot": 20,
                "nilai_maks": 100,
            }),
        )
        .expect("t1");
        let id_t1 = t1["id_penilaian"].as_str().expect("id t1").to_owned();

        save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-uts",
                "nama_penilaian": "UTS",
                "tanggal": "2026-09-10",
                "bobot": 100,
                "nilai_maks": 100,
            }),
        )
        .expect("uts");

        let err_lebih = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 2",
                "tanggal": "2026-09-02",
                "bobot": 90,
                "nilai_maks": 100,
            }),
        )
        .expect_err("melebihi sisa");
        assert!(err_lebih.message.contains("sisa 80%"));

        let t2 = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 2",
                "tanggal": "2026-09-02",
                "bobot": 80,
                "nilai_maks": 100,
            }),
        )
        .expect("t2");
        let id_t2 = t2["id_penilaian"].as_str().expect("id t2").to_owned();

        let err_penuh = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 3",
                "tanggal": "2026-09-03",
                "bobot": 10,
                "nilai_maks": 100,
            }),
        )
        .expect_err("penuh");
        assert!(err_penuh.message.contains("sudah penuh (100%)"));

        save_assessment(
            &state,
            &json!({
                "id_penilaian": id_t2,
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 2",
                "tanggal": "2026-09-02",
                "bobot": 50,
                "nilai_maks": 100,
            }),
        )
        .expect("edit t2");

        save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 3",
                "tanggal": "2026-09-03",
                "bobot": 30,
                "nilai_maks": 100,
            }),
        )
        .expect("t3");

        save_scores(
            &state,
            &json!({
                "id_penilaian": id_t1,
                "items": [{ "id_siswa": "s-uji", "skor": 95 }],
            }),
        )
        .expect("skor");

        let err_maks = save_assessment(
            &state,
            &json!({
                "id_penilaian": id_t1,
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas 1",
                "tanggal": "2026-09-01",
                "bobot": 20,
                "nilai_maks": 50,
            }),
        )
        .expect_err("nilai_maks terlalu kecil");
        assert!(err_maks.message.contains("skor siswa yang sudah tercatat (95)"));
    }

    #[test]
    fn cakupan_baca_daftar_dan_hapus_penilaian_sesuai_penugasan() {
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute(
            "INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
             VALUES ('gm-1', 'ta1', 'r7a', 'mtk', 'g1'), ('gm-2', 'ta1', 'r8a', 'ipa', 'g2')",
            [],
        )
        .expect("seed penugasan");

        let p1 = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r7a",
                "id_mapel": "mtk",
                "id_guru": "g1",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas MTK",
                "tanggal": "2026-09-01",
                "bobot": 20,
            }),
        )
        .expect("p1")["id_penilaian"]
            .as_str()
            .unwrap()
            .to_owned();

        let p2 = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "ipa",
                "id_guru": "g2",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas IPA",
                "tanggal": "2026-09-01",
                "bobot": 20,
            }),
        )
        .expect("p2")["id_penilaian"]
            .as_str()
            .unwrap()
            .to_owned();

        let guru_biasa = super::super::models::OperatorUser {
            id: 1,
            kode_operator: "G1".to_owned(),
            nama_operator: "Guru 1".to_owned(),
            username: "g1".to_owned(),
            role: "Guru".to_owned(),
            role_id: 2,
            role_key: "guru".to_owned(),
            is_superadmin: false,
            permissions: vec![
                "grades.view".to_owned(),
                "grades.manage".to_owned(),
                "grades.delete".to_owned(),
            ],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: Some("g1".to_owned()),
            login_at: None,
        };

        let daftar = list_assessments(&state, "ta1", "Ganjil", None, None, None, Some("g1"))
            .expect("daftar g1");
        let items = daftar["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id_penilaian"].as_str(), Some(p1.as_str()));

        assert!(cakupkan_baca_penilaian(&state, &p1, &guru_biasa).is_ok());
        assert!(cakupkan_baca_penilaian(&state, &p2, &guru_biasa).is_err());
        assert!(cakupkan_hapus_penilaian(&state, &p2, &guru_biasa).is_err());
        assert!(cakupkan_hapus_penilaian(&state, &p1, &guru_biasa).is_ok());

        let pemantau = super::super::models::OperatorUser {
            permissions: vec!["grades.view".to_owned()],
            id_karyawan: None,
            ..guru_biasa.clone()
        };
        assert!(id_guru_cakupan_baca(&pemantau).is_none());
        assert!(cakupkan_baca_penilaian(&state, &p2, &pemantau).is_ok());
    }

    #[test]
    fn wali_kelas_cakupan_vektor_kembar_dan_baca_rombel() {
        assert_eq!(wali_kelas_ditolak(Some("g1"), false, Some("g1")), None);
        assert_eq!(
            wali_kelas_ditolak(Some("g2"), false, Some("g1")),
            Some(PESAN_BUKAN_WALI_KELAS)
        );
        assert_eq!(
            wali_kelas_ditolak(Some("g2"), false, None),
            Some(super::super::class_attendance::PESAN_GURU_BELUM_TERTAUT)
        );
        assert_eq!(wali_kelas_ditolak(Some("g2"), true, None), None);

        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            r#"
            INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas)
            VALUES ('r7a', 'ta1', 7, 'VII A', 'g1'), ('r8a', 'ta1', 8, 'VIII A', 'g2');
            INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
            VALUES ('gm1', 'ta1', 'r7a', 'mtk', 'g1');
            "#,
        )
        .expect("seed");

        let p_r8a_mtk = save_assessment(
            &state,
            &json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_rombel": "r8a",
                "id_mapel": "mtk",
                "id_guru": "g1",
                "id_jenis": "jns-tugas",
                "nama_penilaian": "Tugas R8A",
                "tanggal": "2026-09-01",
                "bobot": 20,
            }),
        )
        .expect("p_r8a_mtk")["id_penilaian"]
            .as_str()
            .unwrap()
            .to_owned();

        let wali_g2 = super::super::models::OperatorUser {
            id: 2,
            kode_operator: "G2".to_owned(),
            nama_operator: "Guru 2".to_owned(),
            username: "g2".to_owned(),
            role: "Guru".to_owned(),
            role_id: 2,
            role_key: "guru".to_owned(),
            is_superadmin: false,
            permissions: vec!["grades.view".to_owned(), "grades.homeroom".to_owned()],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: Some("g2".to_owned()),
            login_at: None,
        };

        assert!(cakupkan_wali_kelas(&state, "r8a", &wali_g2).is_ok());
        assert!(cakupkan_wali_kelas(&state, "r7a", &wali_g2).is_err());

        let daftar = list_assessments(&state, "ta1", "Ganjil", None, None, None, Some("g2"))
            .expect("daftar g2");
        let items = daftar["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id_penilaian"].as_str(), Some(p_r8a_mtk.as_str()));

        assert!(cakupkan_baca_penilaian(&state, &p_r8a_mtk, &wali_g2).is_ok());
        assert!(cakupkan_hapus_penilaian(&state, &p_r8a_mtk, &wali_g2).is_err());
    }
}
