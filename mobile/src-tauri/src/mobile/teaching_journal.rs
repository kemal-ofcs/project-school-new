// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/teaching_journal.rs`.

use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::class_attendance::{
    normalize_jam_ke, paraf_nama_efektif, pemilik_sesi_ditolak, tanggal_hapus_jurnal_ditolak,
    tanggal_jurnal_ditolak, BATAS_TANGGAL_PRESENSI_SQL, IZIN_JURNAL_SEMUA_GURU,
    PESAN_GURU_BELUM_TERTAUT, PESAN_HAPUS_JURNAL_SENDIRI, PESAN_JURNAL_SENDIRI,
    PESAN_JURNAL_SESI_TIDAK_COCOK,
};
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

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

fn new_journal_id() -> String {
    let mut bytes = [0u8; 16];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut id = String::with_capacity(4 + 32);
    id.push_str("jrn_");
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

pub fn get_teaching_journal(
    state: &MobileState,
    id_presensi_mapel: &str,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let mut stmt = conn
        .prepare(
            r#"
            SELECT j.id_jurnal, j.id_presensi_mapel, j.materi_disampaikan, j.kendala,
                   j.tindak_lanjut, j.paraf_nama, j.paraf_operator, j.paraf_at,
                   j.created_at, j.updated_at,
                   p.tanggal, p.jam_ke, p.materi_pokok,
                   m.nama_mapel, r.nama_rombel, g.nama as nama_guru, j.tp_ids
            FROM jurnal_mengajar j
            JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
            LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
            LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
            LEFT JOIN master_data g ON g.id_unik = p.id_guru
            WHERE j.id_presensi_mapel = ?1
            LIMIT 1;
            "#,
        )
        .map_err(|_| CommandError::internal())?;

    let row = stmt
        .query_row(params![id_presensi_mapel], |row| {
            Ok(json!({
                "id_jurnal": row.get::<_, String>(0)?,
                "id_presensi_mapel": row.get::<_, String>(1)?,
                "materi_disampaikan": row.get::<_, Option<String>>(2)?,
                "kendala": row.get::<_, Option<String>>(3)?,
                "tindak_lanjut": row.get::<_, Option<String>>(4)?,
                "paraf_nama": row.get::<_, Option<String>>(5)?,
                "paraf_operator": row.get::<_, String>(6)?,
                "paraf_at": row.get::<_, String>(7)?,
                "created_at": row.get::<_, String>(8)?,
                "updated_at": row.get::<_, String>(9)?,
                "tanggal": row.get::<_, Option<String>>(10)?,
                "jam_ke": row.get::<_, Option<String>>(11)?,
                "materi_pokok": row.get::<_, Option<String>>(12)?,
                "nama_mapel": row.get::<_, Option<String>>(13)?,
                "nama_rombel": row.get::<_, Option<String>>(14)?,
                "nama_guru": row.get::<_, Option<String>>(15)?,
                "tp_ids": super::master_tp::parse_tp_ids_json(row.get::<_, Option<String>>(16)?.as_deref()),
            }))
        })
        .optional()
        .map_err(|_| CommandError::internal())?;

    Ok(json!(row))
}

pub fn list_teaching_journals(
    state: &MobileState,
    id_rombel: Option<&str>,
    id_mapel: Option<&str>,
    id_guru: Option<&str>,
    tanggal_mulai: Option<&str>,
    tanggal_selesai: Option<&str>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    // Setiap filter opsional, sehingga pemanggilan tanpa filter berarti seluruh
    // jurnal mengajar yang pernah dicatat. Batasnya dijepit sama seperti di
    // `teaching-journal.ts`, supaya Web dan Desktop menjawab hal yang sama.
    let max_rows = limit.unwrap_or(1000).clamp(1, 1000);
    let sql = r#"
        SELECT j.id_jurnal, j.id_presensi_mapel, j.materi_disampaikan, j.kendala,
               j.tindak_lanjut, j.paraf_nama, j.paraf_operator, j.paraf_at,
               j.created_at, j.updated_at,
               p.tanggal, p.jam_ke, p.materi_pokok, p.id_rombel, p.id_mapel, p.id_guru,
               m.nama_mapel, r.nama_rombel, g.nama as nama_guru, j.tp_ids
        FROM jurnal_mengajar j
        JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
        LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
        LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
        LEFT JOIN master_data g ON g.id_unik = p.id_guru
        WHERE (?1 IS NULL OR p.id_rombel = ?1)
          AND (?2 IS NULL OR p.id_mapel = ?2)
          AND (?3 IS NULL OR p.id_guru = ?3)
          AND (?4 IS NULL OR p.tanggal >= ?4)
          AND (?5 IS NULL OR p.tanggal <= ?5)
        ORDER BY p.tanggal DESC, CAST(p.jam_ke AS INTEGER) DESC, p.jam_ke DESC, j.id_jurnal DESC
        LIMIT ?6;
    "#;

    let mut stmt = conn.prepare(sql).map_err(|_| CommandError::internal())?;
    let rows = stmt
        .query_map(
            params![
                id_rombel,
                id_mapel,
                id_guru,
                tanggal_mulai,
                tanggal_selesai,
                max_rows
            ],
            |row| {
                Ok(json!({
                    "id_jurnal": row.get::<_, String>(0)?,
                    "id_presensi_mapel": row.get::<_, String>(1)?,
                    "materi_disampaikan": row.get::<_, Option<String>>(2)?,
                    "kendala": row.get::<_, Option<String>>(3)?,
                    "tindak_lanjut": row.get::<_, Option<String>>(4)?,
                    "paraf_nama": row.get::<_, Option<String>>(5)?,
                    "paraf_operator": row.get::<_, String>(6)?,
                    "paraf_at": row.get::<_, String>(7)?,
                    "created_at": row.get::<_, String>(8)?,
                    "updated_at": row.get::<_, String>(9)?,
                    "tanggal": row.get::<_, Option<String>>(10)?,
                    "jam_ke": row.get::<_, Option<String>>(11)?,
                    "materi_pokok": row.get::<_, Option<String>>(12)?,
                    "id_rombel": row.get::<_, Option<String>>(13)?,
                    "id_mapel": row.get::<_, Option<String>>(14)?,
                    "id_guru": row.get::<_, Option<String>>(15)?,
                    "nama_mapel": row.get::<_, Option<String>>(16)?,
                    "nama_rombel": row.get::<_, Option<String>>(17)?,
                    "nama_guru": row.get::<_, Option<String>>(18)?,
                    "tp_ids": super::master_tp::parse_tp_ids_json(row.get::<_, Option<String>>(19)?.as_deref()),
                }))
            },
        )
        .map_err(|_| CommandError::internal())?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    Ok(json!(rows))
}

/// Cakupan simpan/sunting jurnal mengajar (T-63):
/// 1. `id_jurnal` lama tidak boleh dipindahkan ke `id_presensi_mapel` lain.
/// 2. Tanpa `teaching_journal.manage_all`, hanya guru pemilik sesi yang boleh
///    mengisi/menyunting, tanggal sesi maksimal 7 hari lalu, dan `paraf_nama`
///    dikunci ke nama guru pemilik sesi.
/// Cermin `periksaSimpanJurnal` di `services/cakupan-guru.ts`.
pub fn periksa_simpan_jurnal(
    state: &MobileState,
    draft: &mut Value,
    operator: &OperatorUser,
) -> Result<(), CommandError> {
    let conn = storage::database(&state.data_dir)?;
    let id_presensi = text(draft, "id_presensi_mapel").to_owned();
    let id_jurnal = text(draft, "id_jurnal").to_owned();
    if !id_jurnal.is_empty() {
        let sesi_lama: Option<String> = conn
            .query_row(
                "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ?1 LIMIT 1;",
                params![id_jurnal],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| CommandError::internal())?;
        if let Some(lama) = sesi_lama {
            if lama != id_presensi {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    PESAN_JURNAL_SESI_TIDAK_COCOK,
                ));
            }
        }
    }

    let semua_guru = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == IZIN_JURNAL_SEMUA_GURU);
    let sesi_row: Option<(String, String, String)> = conn
        .query_row(
            r#"
            SELECT p.id_guru, p.tanggal, COALESCE(g.nama, '')
            FROM presensi_mapel p
            LEFT JOIN master_data g ON g.id_unik = p.id_guru
            WHERE p.id_presensi_mapel = ?1
            LIMIT 1;
            "#,
            params![id_presensi],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some((id_guru_pemilik, tanggal_sesi, nama_guru_sesi)) = sesi_row else {
        if !semua_guru && operator.id_karyawan.as_deref().unwrap_or("").trim().is_empty() {
            return Err(CommandError::new(
                "DESKTOP_ACCESS_DENIED",
                PESAN_GURU_BELUM_TERTAUT,
            ));
        }
        return Ok(());
    };

    if !semua_guru {
        if let Some(pesan) = pemilik_sesi_ditolak(
            &id_guru_pemilik,
            false,
            operator.id_karyawan.as_deref(),
            PESAN_JURNAL_SENDIRI,
        ) {
            return Err(CommandError::new("DESKTOP_ACCESS_DENIED", pesan));
        }
        let (hari_ini, batas_awal): (String, String) = conn
            .query_row(BATAS_TANGGAL_PRESENSI_SQL, [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .map_err(|_| CommandError::internal())?;
        if let Some(pesan) = tanggal_jurnal_ditolak(&tanggal_sesi, false, &hari_ini, &batas_awal) {
            return Err(CommandError::new("VALIDATION_ERROR", pesan));
        }
    }

    let isian_paraf = optional_text(draft, "paraf_nama");
    let paraf_efektif = paraf_nama_efektif(
        isian_paraf.as_deref(),
        semua_guru,
        Some(&nama_guru_sesi),
        Some(&operator.nama_operator),
    );
    if let Some(objek) = draft.as_object_mut() {
        objek.insert("paraf_nama".to_owned(), json!(paraf_efektif));
    }
    Ok(())
}

/// Cakupan hapus jurnal mengajar (T-63/T-64): tanpa izin semua guru, hanya
/// jurnal milik sesi sendiri yang boleh dihapus. Cermin `periksaHapusJurnal`.
pub fn periksa_hapus_jurnal(
    state: &MobileState,
    id_jurnal: &str,
    operator: &OperatorUser,
) -> Result<(), CommandError> {
    let semua_guru = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == IZIN_JURNAL_SEMUA_GURU);
    if semua_guru {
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
    let pemilik: Option<(String, String)> = conn
        .query_row(
            r#"
            SELECT COALESCE(p.id_guru, ''), COALESCE(p.tanggal, '')
            FROM jurnal_mengajar j
            LEFT JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
            WHERE j.id_jurnal = ?1
            LIMIT 1;
            "#,
            params![id_jurnal.trim()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;
    let Some((id_guru_pemilik, tanggal)) = pemilik else {
        return Ok(());
    };
    if let Some(pesan) = pemilik_sesi_ditolak(
        &id_guru_pemilik,
        false,
        Some(sesi),
        PESAN_HAPUS_JURNAL_SENDIRI,
    ) {
        return Err(CommandError::new("DESKTOP_ACCESS_DENIED", pesan));
    }
    if !tanggal.trim().is_empty() {
        let (hari_ini, batas_awal): (String, String) = conn
            .query_row(BATAS_TANGGAL_PRESENSI_SQL, [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .map_err(|_| CommandError::internal())?;
        if let Some(pesan) =
            tanggal_hapus_jurnal_ditolak(&tanggal, false, &hari_ini, &batas_awal)
        {
            return Err(CommandError::new("VALIDATION_ERROR", pesan));
        }
    }
    Ok(())
}

pub fn save_teaching_journal(
    state: &MobileState,
    session_operator: &str,
    draft: &Value,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    let now = sqlite_now(&tx);
    let id_presensi_mapel = text(draft, "id_presensi_mapel");
    if id_presensi_mapel.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tautan sesi presensi mapel (id_presensi_mapel) wajib diisi.",
        ));
    }

    let session_exists = tx
        .prepare("SELECT 1 FROM presensi_mapel WHERE id_presensi_mapel = ?1 LIMIT 1;")
        .map_err(|_| CommandError::internal())?
        .exists(params![id_presensi_mapel])
        .map_err(|_| CommandError::internal())?;

    if !session_exists {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Sesi presensi pelajaran tidak ditemukan.",
        ));
    }

    let draft_id = text(draft, "id_jurnal");
    if !draft_id.is_empty() {
        let sesi_lama: Option<String> = tx
            .query_row(
                "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ?1 LIMIT 1;",
                params![draft_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| CommandError::internal())?;
        if let Some(lama) = sesi_lama {
            if lama != id_presensi_mapel {
                return Err(CommandError::new(
                    "VALIDATION_ERROR",
                    PESAN_JURNAL_SESI_TIDAK_COCOK,
                ));
            }
        }
    }

    let existing_id: Option<String> = tx
        .query_row(
            "SELECT id_jurnal FROM jurnal_mengajar WHERE id_presensi_mapel = ?1 LIMIT 1;",
            params![id_presensi_mapel],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let id = match (existing_id, draft_id.is_empty()) {
        (Some(existing), _) => existing,
        (None, false) => draft_id.to_owned(),
        (None, true) => new_journal_id(),
    };

    let materi = optional_text(draft, "materi_disampaikan");
    let kendala = optional_text(draft, "kendala");
    let tindak_lanjut = optional_text(draft, "tindak_lanjut");
    let paraf_nama = optional_text(draft, "paraf_nama");
    let paraf_operator = session_operator.trim();
    if paraf_operator.is_empty() {
        return Err(CommandError::new(
            "UNAUTHORIZED",
            "Sesi operator tidak valid untuk memaraf jurnal.",
        ));
    }
    let paraf_at = now.clone();
    let tp_ids = super::master_tp::validate_tp_ids(draft.get("tp_ids"))
        .map_err(|msg| CommandError::new("VALIDATION_ERROR", msg))?;
    if !tp_ids.is_empty() {
        let placeholders = vec!["?"; tp_ids.len()].join(", ");
        let sql = format!("SELECT COUNT(*) FROM master_tp WHERE id_tp IN ({placeholders});");
        let count: i64 = tx
            .query_row(
                &sql,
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
    let tp_ids_json: Option<String> = if tp_ids.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&tp_ids).map_err(|_| CommandError::internal())?)
    };

    tx.execute(
        r#"
        INSERT INTO jurnal_mengajar (
            id_jurnal, id_presensi_mapel, materi_disampaikan, kendala, tindak_lanjut,
            paraf_nama, paraf_operator, paraf_at, tp_ids, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT(id_jurnal) DO UPDATE SET
            id_presensi_mapel = excluded.id_presensi_mapel,
            materi_disampaikan = excluded.materi_disampaikan,
            kendala = excluded.kendala,
            tindak_lanjut = excluded.tindak_lanjut,
            paraf_nama = excluded.paraf_nama,
            paraf_operator = excluded.paraf_operator,
            paraf_at = excluded.paraf_at,
            tp_ids = excluded.tp_ids,
            updated_at = excluded.updated_at;
        "#,
        params![
            id,
            id_presensi_mapel,
            materi,
            kendala,
            tindak_lanjut,
            paraf_nama,
            paraf_operator,
            paraf_at,
            tp_ids_json,
            now,
            now
        ],
    )
    .map_err(|e| CommandError::new("DB_ERROR", format!("Gagal menyimpan jurnal mengajar: {e}")))?;

    let payload = json!({
        "id_jurnal": id,
        "id_presensi_mapel": id_presensi_mapel,
        "materi_disampaikan": materi,
        "kendala": kendala,
        "tindak_lanjut": tindak_lanjut,
        "paraf_nama": paraf_nama,
        "paraf_operator": paraf_operator,
        "paraf_at": paraf_at,
        "tp_ids": tp_ids_json,
        "created_at": now,
        "updated_at": now,
    });

    sync::enqueue(
        &tx,
        &client_id,
        "teaching-journal",
        "save",
        &id,
        &payload,
        None,
    )?;

    // Kelas gabungan: jurnal berlaku 100% atomik untuk seluruh sesi serumpun
    // (termasuk yang sudah berjurnal agar suntingan selalu serempak).
    // Cerminan `saveTeachingJournal` di `services/teaching-journal.ts`.
    let baris_semua: Vec<(String, String, String, Option<String>)> = {
        let mut stmt = tx
            .prepare(SESI_GABUNGAN_SEMUA_SQL)
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map(params![id_presensi_mapel], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        rows
    };
    let mut jumlah_gabungan = 0usize;
    for (id_sesi, existing_jurnal) in pilih_semua_sesi_gabungan(&baris_semua) {
        if id_sesi == id_presensi_mapel {
            continue;
        }
        let id_gabungan = existing_jurnal.unwrap_or_else(new_journal_id);
        tx.execute(
            r#"
            INSERT INTO jurnal_mengajar (
                id_jurnal, id_presensi_mapel, materi_disampaikan, kendala, tindak_lanjut,
                paraf_nama, paraf_operator, paraf_at, tp_ids, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(id_jurnal) DO UPDATE SET
                id_presensi_mapel = excluded.id_presensi_mapel,
                materi_disampaikan = excluded.materi_disampaikan,
                kendala = excluded.kendala,
                tindak_lanjut = excluded.tindak_lanjut,
                paraf_nama = excluded.paraf_nama,
                paraf_operator = excluded.paraf_operator,
                paraf_at = excluded.paraf_at,
                tp_ids = excluded.tp_ids,
                updated_at = excluded.updated_at;
            "#,
            params![
                id_gabungan,
                id_sesi,
                materi,
                kendala,
                tindak_lanjut,
                paraf_nama,
                paraf_operator,
                paraf_at,
                tp_ids_json,
                now,
                now
            ],
        )
        .map_err(|e| {
            CommandError::new("DB_ERROR", format!("Gagal menyimpan jurnal mengajar: {e}"))
        })?;
        sync::enqueue(
            &tx,
            &client_id,
            "teaching-journal",
            "save",
            &id_gabungan,
            &json!({
                "id_jurnal": id_gabungan,
                "id_presensi_mapel": id_sesi,
                "materi_disampaikan": materi,
                "kendala": kendala,
                "tindak_lanjut": tindak_lanjut,
                "paraf_nama": paraf_nama,
                "paraf_operator": paraf_operator,
                "paraf_at": paraf_at,
                "tp_ids": tp_ids_json,
                "created_at": now,
                "updated_at": now,
            }),
            None,
        )?;
        jumlah_gabungan += 1;
    }
    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({ "sukses": true, "id_jurnal": id, "jumlah_gabungan": jumlah_gabungan }))
}

/// Seluruh sesi kelas gabungan yang sama dengan sesi `?1` (termasuk sesi utama
/// dan sesi yang sudah berjurnal) untuk menjaga Jurnal Mengajar 100% atomik.
/// Teksnya harfiah sama dengan `SESI_GABUNGAN_SEMUA_SQL` di `validations/class-attendance.ts`.
pub const SESI_GABUNGAN_SEMUA_SQL: &str = "SELECT p.id_presensi_mapel, p.jam_ke, utama.jam_ke AS jam_utama, (SELECT j.id_jurnal FROM jurnal_mengajar j WHERE j.id_presensi_mapel = p.id_presensi_mapel ORDER BY j.updated_at DESC, j.id_jurnal ASC LIMIT 1) AS id_jurnal FROM presensi_mapel p JOIN presensi_mapel utama ON utama.id_presensi_mapel = ?1 WHERE p.id_tahun_ajaran = utama.id_tahun_ajaran AND p.id_guru = utama.id_guru AND p.tanggal = utama.tanggal AND p.id_mapel = utama.id_mapel ORDER BY p.id_presensi_mapel ASC;";

/// Saring seluruh anggota grup kelas gabungan yang jamnya identik dengan sesi utama.
/// Cerminan `pilihSemuaSesiGabungan` di `validations/class-attendance.ts`.
pub fn pilih_semua_sesi_gabungan(
    baris: &[(String, String, String, Option<String>)],
) -> Vec<(String, Option<String>)> {
    baris
        .iter()
        .filter(|(_, jam_ke, jam_utama, _)| match normalize_jam_ke(jam_utama) {
            Ok(utama) => normalize_jam_ke(jam_ke).map(|jam| jam == utama).unwrap_or(false),
            Err(_) => false,
        })
        .map(|(id, _, _, id_jurnal)| (id.clone(), id_jurnal.clone()))
        .collect()
}

/// Sesi lain dari kelas gabungan yang sama dengan sesi `?1` dan BELUM punya
/// jurnal. Teksnya harfiah sama dengan `SESI_GABUNGAN_TANPA_JURNAL_SQL` di
/// `validations/class-attendance.ts` (diperiksa `class-attendance.test.ts`).
#[allow(dead_code)]
pub const SESI_GABUNGAN_TANPA_JURNAL_SQL: &str = "SELECT p.id_presensi_mapel, p.jam_ke, utama.jam_ke AS jam_utama FROM presensi_mapel p JOIN presensi_mapel utama ON utama.id_presensi_mapel = ?1 WHERE p.id_presensi_mapel <> utama.id_presensi_mapel AND p.id_tahun_ajaran = utama.id_tahun_ajaran AND p.id_guru = utama.id_guru AND p.tanggal = utama.tanggal AND p.id_mapel = utama.id_mapel AND NOT EXISTS (SELECT 1 FROM jurnal_mengajar j WHERE j.id_presensi_mapel = p.id_presensi_mapel) ORDER BY p.id_presensi_mapel\n-- batas: satu guru, satu tanggal, satu mapel; paling banyak sebanyak rombel kelas gabungan\n;";

/// Id sesi yang jamnya SAMA dengan sesi utama; baris = (id, jam_ke, jam_utama).
/// Jam utama yang tidak terbaca berarti tidak ada gabungan.
/// Cerminan `pilihSesiGabungan` di `validations/class-attendance.ts`.
pub fn pilih_sesi_gabungan(baris: &[(String, String, String)]) -> Vec<String> {
    baris
        .iter()
        .filter(|(_, jam_ke, jam_utama)| match normalize_jam_ke(jam_utama) {
            Ok(utama) => normalize_jam_ke(jam_ke).map(|jam| jam == utama).unwrap_or(false),
            Err(_) => false,
        })
        .map(|(id, _, _)| id.clone())
        .collect()
}

pub fn delete_teaching_journal(
    state: &MobileState,
    id_jurnal: &str,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let tx = conn.transaction().map_err(|_| CommandError::internal())?;

    let id_presensi_utama: Option<String> = tx
        .query_row(
            "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ?1 LIMIT 1;",
            params![id_jurnal],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| CommandError::internal())?;

    let Some(id_presensi_utama) = id_presensi_utama else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Jurnal mengajar tidak ditemukan.",
        ));
    };

    // Hapus seluruh jurnal milik anggota grup kelas gabungan yang sama secara atomik.
    let mut id_jurnal_dihapus: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    if seen.insert(id_jurnal.to_string()) {
        id_jurnal_dihapus.push(id_jurnal.to_string());
    }

    let baris_semua: Vec<(String, String, String, Option<String>)> = {
        let mut stmt = tx
            .prepare(SESI_GABUNGAN_SEMUA_SQL)
            .map_err(|_| CommandError::internal())?;
        let rows = stmt
            .query_map(params![id_presensi_utama], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        rows
    };

    for (id_sesi, _) in pilih_semua_sesi_gabungan(&baris_semua) {
        let mut stmt = tx
            .prepare("SELECT id_jurnal FROM jurnal_mengajar WHERE id_presensi_mapel = ?1;")
            .map_err(|_| CommandError::internal())?;
        let ids: Vec<String> = stmt
            .query_map(params![id_sesi], |row| row.get(0))
            .map_err(|_| CommandError::internal())?
            .filter_map(Result::ok)
            .collect();
        for jid in ids {
            if seen.insert(jid.clone()) {
                id_jurnal_dihapus.push(jid);
            }
        }
    }

    for jid in &id_jurnal_dihapus {
        tx.execute(
            "DELETE FROM jurnal_mengajar WHERE id_jurnal = ?1;",
            params![jid],
        )
        .map_err(|e| {
            CommandError::new("DB_ERROR", format!("Gagal menghapus jurnal mengajar: {e}"))
        })?;

        sync::enqueue(
            &tx,
            &client_id,
            "teaching-journal",
            "delete",
            jid,
            &json!({ "id_jurnal": jid }),
            None,
        )?;
    }

    let jumlah_dihapus = id_jurnal_dihapus.len();
    tx.commit().map_err(|_| CommandError::internal())?;

    Ok(json!({ "sukses": true, "jumlah_dihapus": jumlah_dihapus }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    pub(super) fn setup_test_state() -> (tempfile::TempDir, MobileState) {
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

            INSERT INTO akademik_mapel (
                id_mapel, kode_mapel, nama_mapel, beban_jam, kkm, is_aktif
            ) VALUES ('mapel_mtk', 'MTK', 'Matematika', 4, 75, 1);

            INSERT INTO master_data (
                id_unik, kode_karyawan, nama, divisi, status_aktif, tanggal_daftar, id_shift
            ) VALUES ('guru_01', 'G-01', 'Budi Santoso', 'Tenaga Pengajar', 'Aktif', '2026-01-01', 1);

            INSERT INTO presensi_mapel (
                id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                tanggal, jam_ke, materi_pokok, total_hadir, total_izin,
                total_sakit, total_alfa, total_dispensasi, created_at, updated_at
            ) VALUES (
                'sesi_01', 'ta_2026_ganjil', 'rombel_10a', 'mapel_mtk', 'guru_01',
                '2026-09-07', '1-2', 'Aljabar Linear', 35, 1, 0, 0, 0, '2026-09-07 08:00:00', '2026-09-07 09:30:00'
            );
            "#,
        )
        .expect("seed test data");

        (dir, state)
    }

    #[test]
    fn test_teaching_journal_lifecycle() {
        let (_dir, state) = setup_test_state();

        let initial = get_teaching_journal(&state, "sesi_01").expect("get journal");
        assert!(initial.is_null());

        let draft = json!({
            "id_presensi_mapel": "sesi_01",
            "materi_disampaikan": "Membahas eliminasi Gauss",
            "kendala": "Proyektor mati di 15 menit pertama",
            "tindak_lanjut": "Latihan mandiri halaman 45",
            "paraf_nama": "Budi Santoso",
        });

        let save_res = save_teaching_journal(&state, "guru_budi", &draft).expect("save journal");
        assert_eq!(save_res["sukses"], true);
        let id_jurnal = save_res["id_jurnal"].as_str().expect("id_jurnal string");

        let saved = get_teaching_journal(&state, "sesi_01").expect("get saved journal");
        assert_eq!(saved["id_jurnal"], id_jurnal);
        assert_eq!(saved["paraf_operator"], "guru_budi");
        assert_eq!(saved["materi_disampaikan"], "Membahas eliminasi Gauss");
        assert_eq!(saved["nama_mapel"], "Matematika");
        assert_eq!(saved["nama_rombel"], "X-A");

        let list = list_teaching_journals(&state, Some("rombel_10a"), None, None, None, None, None)
            .expect("list journals");
        assert_eq!(list.as_array().expect("array").len(), 1);

        let del_res = delete_teaching_journal(&state, id_jurnal).expect("delete journal");
        assert_eq!(del_res["sukses"], true);

        let after_del = get_teaching_journal(&state, "sesi_01").expect("get journal after delete");
        assert!(after_del.is_null());
    }

    fn operator_jurnal(
        id_karyawan: Option<&str>,
        izin: &[&str],
        is_superadmin: bool,
    ) -> OperatorUser {
        OperatorUser {
            id: 2,
            kode_operator: "OP-02".to_owned(),
            nama_operator: "Operator Guru".to_owned(),
            username: "op_guru".to_owned(),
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

    #[test]
    fn test_cakupan_jurnal_t63_dan_t64() {
        let (_dir, state) = setup_test_state();
        let conn = storage::database(&state.data_dir).expect("open db");
        conn.execute_batch(
            r#"
            INSERT INTO master_data (
                id_unik, kode_karyawan, nama, divisi, status_aktif, tanggal_daftar, id_shift
            ) VALUES ('guru_02', 'G-02', 'Siti Aminah', 'Tenaga Pengajar', 'Aktif', '2026-01-01', 1);

            INSERT INTO presensi_mapel (
                id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                tanggal, jam_ke, materi_pokok, total_hadir, total_izin,
                total_sakit, total_alfa, total_dispensasi, created_at, updated_at
            ) VALUES
                ('sesi_g1_kini', 'ta_2026_ganjil', 'rombel_10a', 'mapel_mtk', 'guru_01',
                 date('now', '+7 hours'), '1', 'Hari ini', 35, 0, 0, 0, 0, datetime('now'), datetime('now')),
                ('sesi_g1_lama', 'ta_2026_ganjil', 'rombel_10a', 'mapel_mtk', 'guru_01',
                 date('now', '+7 hours', '-10 days'), '2', 'Lama', 35, 0, 0, 0, 0, datetime('now'), datetime('now')),
                ('sesi_g2_kini', 'ta_2026_ganjil', 'rombel_10a', 'mapel_mtk', 'guru_02',
                 date('now', '+7 hours'), '3', 'Milik guru 2', 35, 0, 0, 0, 0, datetime('now'), datetime('now'));
            "#,
        )
        .expect("seed sessions");
        drop(conn);

        let guru_1 = operator_jurnal(Some("guru_01"), &["teaching_journal.manage"], false);
        let wakasek = operator_jurnal(
            None,
            &["teaching_journal.manage", IZIN_JURNAL_SEMUA_GURU],
            false,
        );
        let superadmin = operator_jurnal(None, &[], true);

        // Guru 1 tidak boleh mengisi jurnal sesi milik Guru 2.
        let mut draft_bajak = json!({
            "id_presensi_mapel": "sesi_g2_kini",
            "materi_disampaikan": "Coba bajak",
            "paraf_nama": "Nama Palsu",
        });
        let err_bajak = periksa_simpan_jurnal(&state, &mut draft_bajak, &guru_1).unwrap_err();
        assert_eq!(err_bajak.code, "DESKTOP_ACCESS_DENIED");
        assert_eq!(err_bajak.message, PESAN_JURNAL_SENDIRI);

        // Guru 1 tidak boleh mengisi jurnal sesi > 7 hari lalu.
        let mut draft_lama = json!({
            "id_presensi_mapel": "sesi_g1_lama",
            "materi_disampaikan": "Terlambat isi",
        });
        let err_lama = periksa_simpan_jurnal(&state, &mut draft_lama, &guru_1).unwrap_err();
        assert_eq!(err_lama.code, "VALIDATION_ERROR");

        // Guru 1 mengisi jurnal sendiri hari ini: paraf_nama dipaksa ke nama guru sesi.
        let mut draft_sendiri = json!({
            "id_presensi_mapel": "sesi_g1_kini",
            "materi_disampaikan": "Materi sah",
            "paraf_nama": "Nama Palsu",
        });
        periksa_simpan_jurnal(&state, &mut draft_sendiri, &guru_1).expect("allow own journal");
        assert_eq!(draft_sendiri["paraf_nama"], "Budi Santoso");

        let saved = save_teaching_journal(&state, "op_guru", &draft_sendiri).expect("save journal");
        let id_jurnal_g1 = saved["id_jurnal"].as_str().expect("id_jurnal").to_owned();

        // Memindahkan id_jurnal yang sudah ada ke sesi lain ditolak untuk SEMUA role termasuk Superadmin.
        let mut draft_rebind = json!({
            "id_jurnal": id_jurnal_g1,
            "id_presensi_mapel": "sesi_g2_kini",
            "materi_disampaikan": "Pindah sesi",
        });
        let err_rebind =
            periksa_simpan_jurnal(&state, &mut draft_rebind, &superadmin).unwrap_err();
        assert_eq!(err_rebind.code, "VALIDATION_ERROR");
        assert_eq!(err_rebind.message, PESAN_JURNAL_SESI_TIDAK_COCOK);

        // Defense-in-depth di save_teaching_journal sendiri juga menolak rebinding.
        let err_save_rebind = save_teaching_journal(&state, "admin", &draft_rebind).unwrap_err();
        assert_eq!(err_save_rebind.code, "VALIDATION_ERROR");
        assert_eq!(err_save_rebind.message, PESAN_JURNAL_SESI_TIDAK_COCOK);

        // Wakasek dengan teaching_journal.manage_all boleh mengisi jurnal guru lain & paraf bebas.
        let mut draft_wakasek = json!({
            "id_presensi_mapel": "sesi_g2_kini",
            "materi_disampaikan": "Diisi Wakasek",
            "paraf_nama": "Wakasek Kurikulum",
        });
        periksa_simpan_jurnal(&state, &mut draft_wakasek, &wakasek).expect("allow manage_all");
        assert_eq!(draft_wakasek["paraf_nama"], "Wakasek Kurikulum");
        let saved_g2 =
            save_teaching_journal(&state, "wakasek", &draft_wakasek).expect("save g2 journal");
        let id_jurnal_g2 = saved_g2["id_jurnal"].as_str().expect("id_jurnal g2").to_owned();

        // Guru 1 tidak boleh menghapus jurnal milik Guru 2, boleh menghapus miliknya sendiri.
        let err_hapus = periksa_hapus_jurnal(&state, &id_jurnal_g2, &guru_1).unwrap_err();
        assert_eq!(err_hapus.code, "DESKTOP_ACCESS_DENIED");
        assert_eq!(err_hapus.message, PESAN_HAPUS_JURNAL_SENDIRI);
        assert!(periksa_hapus_jurnal(&state, &id_jurnal_g1, &guru_1).is_ok());
        assert!(periksa_hapus_jurnal(&state, &id_jurnal_g2, &wakasek).is_ok());
    }
}

#[cfg(test)]
mod tests_sesi_gabungan {
    use super::pilih_sesi_gabungan;
    use serde_json::Value;

    // Vektor kembar `sesi_jurnal` di `class-attendance.test.ts`.
    const VEKTOR: &str = include_str!("../../../src/lib/validations/presensi-gabungan.vektor.json");

    fn baris(nilai: &Value) -> Vec<(String, String, String)> {
        nilai
            .as_array()
            .expect("baris")
            .iter()
            .map(|b| {
                (
                    b["id_presensi_mapel"].as_str().unwrap_or("").to_owned(),
                    b["jam_ke"].as_str().unwrap_or("").to_owned(),
                    b["jam_utama"].as_str().unwrap_or("").to_owned(),
                )
            })
            .collect()
    }

    #[test]
    fn sesi_gabungan_vektor() {
        let vektor: Value = serde_json::from_str(VEKTOR).expect("vektor terbaca");
        let kasus = &vektor["sesi_jurnal"];
        let harapan: Vec<String> = kasus["hasil"]
            .as_array()
            .expect("hasil")
            .iter()
            .map(|v| v.as_str().unwrap_or("").to_owned())
            .collect();
        assert_eq!(pilih_sesi_gabungan(&baris(&kasus["baris"])), harapan);
        assert!(pilih_sesi_gabungan(&baris(&kasus["utama_rusak"])).is_empty());
    }

    #[test]
    fn jurnal_gabungan_atomik_buat_sunting_hapus() {
        let (_dir, state) = super::tests::setup_test_state();
        let conn = super::super::storage::database(&state.data_dir).expect("conn");
        conn.execute_batch(
            "INSERT INTO presensi_mapel (id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke, created_at, updated_at)
             VALUES
               ('pm_a', 'ta1', 'r_a', 'm1', 'g1', '2026-12-01', '1-2', '2026-12-01', '2026-12-01'),
               ('pm_b', 'ta1', 'r_b', 'm1', 'g1', '2026-12-01', '1 - 2', '2026-12-01', '2026-12-01'),
               ('pm_c', 'ta1', 'r_c', 'm1', 'g1', '2026-12-01', '3', '2026-12-01', '2026-12-01');",
        )
        .expect("seed presensi_mapel");
        drop(conn);

        // Buat tanpa flag terapkan_gabungan -> otomatis mengisi pm_a dan pm_b
        let res1 = super::save_teaching_journal(
            &state,
            "op1",
            &serde_json::json!({
                "id_presensi_mapel": "pm_a",
                "materi_disampaikan": "Materi Awal",
                "paraf_nama": "Pak Guru",
            }),
        )
        .expect("save atomik");
        assert_eq!(res1["jumlah_gabungan"], 1);
        let id_a = res1["id_jurnal"].as_str().unwrap().to_owned();

        let conn = super::super::storage::database(&state.data_dir).expect("conn");
        let id_b: String = conn
            .query_row(
                "SELECT id_jurnal FROM jurnal_mengajar WHERE id_presensi_mapel = 'pm_b';",
                [],
                |r| r.get(0),
            )
            .expect("jurnal b");
        drop(conn);

        // Sunting dari pm_a -> pm_b ikut terupdate dengan id_jurnal yang sama
        let _res2 = super::save_teaching_journal(
            &state,
            "op1",
            &serde_json::json!({
                "id_jurnal": id_a,
                "id_presensi_mapel": "pm_a",
                "materi_disampaikan": "Materi Revisi",
                "paraf_nama": "Pak Guru",
            }),
        )
        .expect("edit atomik");

        let conn = super::super::storage::database(&state.data_dir).expect("conn");
        let (id_b_after, materi_b): (String, String) = conn
            .query_row(
                "SELECT id_jurnal, materi_disampaikan FROM jurnal_mengajar WHERE id_presensi_mapel = 'pm_b';",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .expect("jurnal b after edit");
        assert_eq!(id_b_after, id_b);
        assert_eq!(materi_b, "Materi Revisi");
        drop(conn);

        // Hapus dari id_a -> pm_a dan pm_b terhapus serempak
        let del = super::delete_teaching_journal(&state, &id_a).expect("delete atomik");
        assert_eq!(del["jumlah_dihapus"], 2);
        let conn = super::super::storage::database(&state.data_dir).expect("conn");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM jurnal_mengajar;", [], |r| r.get(0))
            .expect("count");
        assert_eq!(count, 0);
    }

    #[test]
    fn jurnal_mengajar_menyimpan_tp_ids() {
        let (_dir, state) = super::tests::setup_test_state();
        let conn = super::super::storage::database(&state.data_dir).expect("conn");
        conn.execute_batch(
            "INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
               VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-20', 1, 'x', 'x');
             INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika');
             INSERT INTO master_tp (id_tp, id_tahun_ajaran, semester, id_mapel, kode_tp, rumusan, urutan, is_aktif, created_at, updated_at)
               VALUES ('tp-1', 'ta1', 'Ganjil', 'mtk', 'TP-01', 'Menghitung aljabar', 1, 1, 'x', 'x');
             INSERT INTO presensi_mapel (id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke, created_at, updated_at)
               VALUES ('pm_tp', 'ta1', 'r1', 'mtk', 'g1', '2026-08-01', '1', 'x', 'x');",
        )
        .expect("seed");
        drop(conn);

        let gagal = super::save_teaching_journal(
            &state,
            "op1",
            &serde_json::json!({
                "id_presensi_mapel": "pm_tp",
                "materi_disampaikan": "Materi",
                "tp_ids": ["tp-tidak-ada"]
            }),
        )
        .expect_err("tp tidak ada");
        assert_eq!(
            gagal.message,
            "Sebagian TP yang dipilih tidak ditemukan di Master TP."
        );

        super::save_teaching_journal(
            &state,
            "op1",
            &serde_json::json!({
                "id_presensi_mapel": "pm_tp",
                "materi_disampaikan": "Materi",
                "tp_ids": ["tp-1"]
            }),
        )
        .expect("simpan tp");

        let detail = super::get_teaching_journal(&state, "pm_tp").expect("get");
        assert_eq!(detail["tp_ids"], serde_json::json!(["tp-1"]));
    }
}
