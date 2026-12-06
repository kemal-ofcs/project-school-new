import "server-only";
import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import {
  klasifikasiTautanProfil,
  PROFIL_ABSENSI_HARI_INI_SQL,
  PROFIL_MENGAJAR_SQL,
  PROFIL_PERSONIL_SQL,
  PROFIL_TUGAS_SQL,
  PROFIL_WAJAH_SQL,
  type ProfilAbsensiHariIni,
  type ProfilAkun,
  type ProfilFoto,
  type ProfilMengajar,
  type ProfilSaya,
  type ProfilTugasTambahan,
  type ProfilWajah,
  rakitBagianPersonil,
} from "@/lib/validations/profil-saya";

export async function muatProfilSaya(
  db: Client,
  actor: OperatorUser,
): Promise<ProfilSaya> {
  const opResult = await db.execute({
    sql: "SELECT COALESCE(totp_enabled, 0) AS totp_enabled FROM master_operator WHERE id = ?1 LIMIT 1;",
    args: [actor.id],
  });
  const totpEnabled = Number(opResult.rows[0]?.totp_enabled ?? 0) === 1;

  const akun: ProfilAkun = {
    id: actor.id,
    kodeOperator: actor.kode_operator,
    namaOperator: actor.nama_operator,
    username: actor.username,
    role: actor.role,
    roleKey: actor.roleKey,
    isSuperadmin: actor.isSuperadmin,
    totpEnabled,
    loginAt: actor.loginAt ?? null,
  };

  const idKaryawanTertaut = (actor.idKaryawan ?? "").trim() || null;
  if (!idKaryawanTertaut) {
    return {
      akun,
      statusTautan: "belum_tertaut",
      idKaryawanTertaut: null,
      personil: null,
      shift: null,
      guru: null,
      tugasTambahan: [],
      mengajar: [],
      wajah: { terdaftar: false, jumlahSampel: 0, updatedAt: null },
      foto: null,
      absensiHariIni: null,
    };
  }

  const personilResult = await db.execute({
    sql: PROFIL_PERSONIL_SQL,
    args: [idKaryawanTertaut],
  });
  const personilRow = personilResult.rows[0] as
    | Record<string, unknown>
    | undefined;
  const statusTautan = klasifikasiTautanProfil(
    idKaryawanTertaut,
    Boolean(personilRow),
  );

  if (!personilRow) {
    return {
      akun,
      statusTautan,
      idKaryawanTertaut,
      personil: null,
      shift: null,
      guru: null,
      tugasTambahan: [],
      mengajar: [],
      wajah: { terdaftar: false, jumlahSampel: 0, updatedAt: null },
      foto: null,
      absensiHariIni: null,
    };
  }

  const { personil, shift, guru } = rakitBagianPersonil(personilRow);

  const [tugasResult, mengajarResult, wajahResult, fotoResult, absensiResult] =
    await Promise.all([
      db.execute({ sql: PROFIL_TUGAS_SQL, args: [idKaryawanTertaut] }),
      db.execute({ sql: PROFIL_MENGAJAR_SQL, args: [idKaryawanTertaut] }),
      db.execute({ sql: PROFIL_WAJAH_SQL, args: [idKaryawanTertaut] }),
      db.execute({
        sql: "SELECT foto_mime, foto_base64, updated_at FROM personil_foto WHERE id_unik = ?1 LIMIT 1;",
        args: [idKaryawanTertaut],
      }),
      db.execute({
        sql: PROFIL_ABSENSI_HARI_INI_SQL,
        args: [idKaryawanTertaut],
      }),
    ]);

  const tugasTambahan: ProfilTugasTambahan[] = tugasResult.rows.map((row) => ({
    namaTugas: String(row.nama_tugas ?? "").trim(),
    unit: String(row.unit ?? "").trim() || null,
    keterangan: String(row.keterangan ?? "").trim() || null,
  }));

  const mengajar: ProfilMengajar[] = mengajarResult.rows.map((row) => ({
    idMapel: String(row.id_mapel ?? "").trim(),
    namaMapel: String(row.nama_mapel ?? "").trim(),
    kodeMapel: String(row.kode_mapel ?? "").trim(),
    bebanJam: Number(row.beban_jam ?? 0),
    namaRombel: String(row.nama_rombel ?? "").trim(),
    tingkat: Number(row.tingkat ?? 0),
    namaTahun: String(row.nama_tahun ?? "").trim(),
    semester: String(row.semester ?? "").trim(),
  }));

  const wajahRow = wajahResult.rows[0];
  const jumlahSampel = Number(wajahRow?.jumlah_sampel ?? 0);
  const wajah: ProfilWajah = wajahRow
    ? {
        terdaftar: jumlahSampel > 0,
        jumlahSampel,
        updatedAt: String(wajahRow.updated_at ?? "").trim() || null,
      }
    : { terdaftar: false, jumlahSampel: 0, updatedAt: null };

  const fotoRow = fotoResult.rows[0];
  const fotoBase64 = String(fotoRow?.foto_base64 ?? "").trim();
  const foto: ProfilFoto | null =
    fotoRow && fotoBase64 !== ""
      ? {
          fotoMime: String(fotoRow.foto_mime ?? "").trim() || "image/jpeg",
          fotoBase64,
          updatedAt: String(fotoRow.updated_at ?? "").trim(),
        }
      : null;

  const absensiRow = absensiResult.rows[0];
  const absensiHariIni: ProfilAbsensiHariIni | null = absensiRow
    ? {
        tanggal: String(absensiRow.tanggal ?? "").trim(),
        jamMasuk: String(absensiRow.jam_masuk ?? "").trim() || null,
        jamPulang: String(absensiRow.jam_pulang ?? "").trim() || null,
        statusKehadiran:
          String(absensiRow.status_kehadiran ?? "").trim() || "-",
        menitTerlambat: Number(absensiRow.menit_terlambat ?? 0),
      }
    : null;

  return {
    akun,
    statusTautan,
    idKaryawanTertaut,
    personil,
    shift,
    guru,
    tugasTambahan,
    mengajar,
    wajah,
    foto,
    absensiHariIni,
  };
}
