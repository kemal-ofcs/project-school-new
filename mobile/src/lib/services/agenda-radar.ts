import "server-only";

import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { hasPermission } from "@/lib/auth/access";
import type { OperatorUser } from "@/lib/auth/operator-user";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  type AgingBucket,
  bangunSeriTanggal,
  DEFAULT_RADAR_SETTINGS,
  type DigestKanal,
  evaluasiStatusWaktu,
  formatIngatkanHari,
  formatPesanMorningDigest,
  hitungBatasBayarReimburse,
  KUNCI_SETTING_RADAR,
  type PolaPengulangan,
  parseIngatkanHari,
  type RadarSettingsData,
  SQL_RADAR_AGENDA,
  SQL_RADAR_CICILAN,
  SQL_RADAR_INVENTARIS_PENGAJUAN,
  SQL_RADAR_INVENTARIS_RENCANA,
  SQL_RADAR_INVENTARIS_SERVIS,
  SQL_RADAR_KASBON,
  SQL_RADAR_LIBUR,
  SQL_RADAR_PMB,
  SQL_RADAR_TAGIHAN_AGREGAT,
  SQL_RADAR_TAHUN_AJARAN,
  type StatusWaktuRadar,
  sudahWaktunyaDigest,
  type UrgensiRadar,
} from "@/lib/validations/agenda-radar";
import { tanggalValid } from "@/lib/validations/hari-kerja";
import {
  KUNCI_HARI_KHUSUS,
  parseDaftarHariKhusus,
} from "@/lib/validations/hari-khusus";
import { selisihHari, tambahHari } from "@/lib/validations/hr-pengajuan";
import { IZIN_PENGINGAT } from "@/lib/validations/hr-pengingat";
import { IZIN_LIHAT_REIMBURSE } from "@/lib/validations/hr-reimburse";

export interface AgendaPersiapanRow {
  id_persiapan: string;
  urutan: number;
  judul: string;
  target_tanggal: string;
  id_penanggung_jawab: string | null;
  selesai_pada: string | null;
  catatan: string | null;
  nama_pj: string;
}

export interface RadarItem {
  id: string;
  refId: string;
  sumber: string;
  grupKategori: "Kegiatan" | "Keuangan" | "Inventaris" | "Akademik" | "HRIS";
  subKategori: string;
  judul: string;
  ringkasan: string;
  tanggal: string;
  tanggalSelesai?: string;
  jamMulai?: string | null;
  jamSelesai?: string | null;
  prioritas: "Rendah" | "Normal" | "Tinggi";
  status: StatusWaktuRadar;
  selisihHari: number;
  urgensi: UrgensiRadar;
  agingBucket: AgingBucket;
  nominal?: number;
  jumlah?: number;
  href: string;
  aksiLabel: string;
  meta?: Record<string, unknown>;
}

export interface RadarKpi {
  mendesak: number;
  terlambat: number;
  terlamaLewatHari: number;
  mingguIni: number;
  rencana30Hari: number;
  estimasiBelanja30Hari: number;
}

export interface KalenderTerpaduResponse {
  hariIni: string;
  cloudHrOffline: boolean;
  kpi: RadarKpi;
  items: RadarItem[];
}

function newId(prefix: string): string {
  return `${prefix}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function hasAny(user: OperatorUser, keys: readonly PermissionKey[]): boolean {
  return keys.some((k) => hasPermission(user, k));
}

function urutStatus(status: StatusWaktuRadar): number {
  switch (status) {
    case "TERLAMBAT":
      return 0;
    case "HARI_INI":
      return 1;
    case "SEGERA":
      return 2;
    case "TERJADWAL":
      return 3;
    case "SELESAI":
      return 4;
    default:
      return 5;
  }
}

async function hariIniWib(client: Client): Promise<string> {
  const res = await client.execute("SELECT date('now', '+7 hours') AS today;");
  return String(res.rows[0]?.today ?? new Date().toISOString().slice(0, 10));
}

async function bacaSettingInt(
  client: Client,
  key: string,
  bawaan: number,
  min: number,
  max: number,
): Promise<number> {
  const res = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [key],
  });
  const parsed = Number.parseInt(String(res.rows[0]?.value ?? ""), 10);
  if (!Number.isFinite(parsed)) return bawaan;
  return Math.max(min, Math.min(max, parsed));
}

function str(val: unknown): string {
  return val === null || val === undefined ? "" : String(val);
}

function strOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s ? s : null;
}

export async function ambilKalenderTerpadu(
  client: Client,
  user: OperatorUser,
  input: {
    mode: "ringkas" | "kalender";
    tanggal_mulai?: string;
    tanggal_selesai?: string;
    kategori?: string;
  },
): Promise<KalenderTerpaduResponse> {
  const hariIni = await hariIniWib(client);
  const [slaReimburse, tungguReimburse, keuHMinus, invHMinus] =
    await Promise.all([
      bacaSettingInt(
        client,
        KUNCI_SETTING_RADAR.reimburseSlaHari,
        DEFAULT_RADAR_SETTINGS.reimburseSlaHari,
        1,
        90,
      ),
      bacaSettingInt(
        client,
        KUNCI_SETTING_RADAR.reimburseTungguHari,
        DEFAULT_RADAR_SETTINGS.reimburseTungguHari,
        1,
        60,
      ),
      bacaSettingInt(
        client,
        KUNCI_SETTING_RADAR.keuanganHMinus,
        DEFAULT_RADAR_SETTINGS.keuanganHMinus,
        1,
        60,
      ),
      bacaSettingInt(
        client,
        KUNCI_SETTING_RADAR.inventarisHMinus,
        DEFAULT_RADAR_SETTINGS.inventarisHMinus,
        1,
        90,
      ),
    ]);

  const tglAwal =
    input.mode === "ringkas"
      ? (tambahHari(hariIni, -30) ?? hariIni)
      : (input.tanggal_mulai ?? hariIni);
  const tglAkhir =
    input.mode === "ringkas"
      ? (tambahHari(hariIni, 1) ?? hariIni)
      : (input.tanggal_selesai ?? hariIni);
  const batasAtas = (() => {
    const plus30 = tambahHari(hariIni, 30) ?? tglAkhir;
    return tglAkhir > plus30 ? tglAkhir : plus30;
  })();

  const items: RadarItem[] = [];

  const canCalendar = hasPermission(user, "calendar.view");
  const canBilling = hasPermission(user, "billing.view");
  const canAccounting = hasPermission(user, "accounting.view");
  const canLoan = hasPermission(user, "loan.view");
  const canInventory = hasPermission(user, "inventory.view");
  const canReimbAll = hasAny(user, IZIN_LIHAT_REIMBURSE);
  const canReimbSubmit = hasPermission(user, "hr.reimburse.submit");
  const canHrPengingat = hasAny(user, IZIN_PENGINGAT);

  // Agenda Kegiatan + Checklist Persiapan + Libur + Hari Khusus + PMB + Semester
  if (canCalendar) {
    const [agendaRes, liburRes, pmbRes, taRes, khususRes] = await Promise.all([
      client.execute({ sql: SQL_RADAR_AGENDA, args: [tglAwal, batasAtas] }),
      client.execute({ sql: SQL_RADAR_LIBUR, args: [tglAwal, batasAtas] }),
      client.execute({ sql: SQL_RADAR_PMB, args: [tglAwal, batasAtas] }),
      client.execute({
        sql: SQL_RADAR_TAHUN_AJARAN,
        args: [tglAwal, batasAtas],
      }),
      client.execute({
        sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
        args: [KUNCI_HARI_KHUSUS],
      }),
    ]);

    const agendaIds = agendaRes.rows.map((r) => str(r.id_agenda));
    const prepMap = new Map<string, AgendaPersiapanRow[]>();
    if (agendaIds.length > 0) {
      const ph = agendaIds.map(() => "?").join(", ");
      const prepRes = await client.execute({
        sql: `SELECT p.id_persiapan, p.id_agenda, p.urutan, p.judul, p.target_tanggal, p.id_penanggung_jawab, p.selesai_pada, p.catatan, COALESCE(m.nama, '') AS nama_pj
              FROM agenda_persiapan p
              LEFT JOIN master_data m ON m.id_unik = p.id_penanggung_jawab
              WHERE p.id_agenda IN (${ph})
              ORDER BY p.urutan ASC LIMIT 1000;`,
        args: agendaIds,
      });
      for (const r of prepRes.rows) {
        const idA = str(r.id_agenda);
        const list = prepMap.get(idA) ?? [];
        list.push({
          id_persiapan: str(r.id_persiapan),
          urutan: Number(r.urutan ?? 1),
          judul: str(r.judul),
          target_tanggal: str(r.target_tanggal),
          id_penanggung_jawab: strOrNull(r.id_penanggung_jawab),
          selesai_pada: strOrNull(r.selesai_pada),
          catatan: strOrNull(r.catatan),
          nama_pj: str(r.nama_pj),
        });
        prepMap.set(idA, list);
      }
    }

    for (const r of agendaRes.rows) {
      const idAgenda = str(r.id_agenda);
      const tMulai = str(r.tanggal_mulai);
      const tSelesai = str(r.tanggal_selesai);
      const ingatkan = str(r.ingatkan_hari);
      const dibatalkan = strOrNull(r.dibatalkan_pada);
      const prep = prepMap.get(idAgenda) ?? [];
      const prepSelesai = prep.filter((p) => Boolean(p.selesai_pada)).length;
      const jendela = Math.max(7, ...parseIngatkanHari(ingatkan));
      const st = evaluasiStatusWaktu(
        tMulai,
        hariIni,
        jendela,
        false,
        Boolean(dibatalkan),
      );
      items.push({
        id: `agenda:${idAgenda}`,
        refId: idAgenda,
        sumber: "agenda_kegiatan",
        grupKategori: "Kegiatan",
        subKategori: str(r.kategori),
        judul: str(r.judul),
        ringkasan: str(r.lokasi) || str(r.catatan),
        tanggal: tMulai,
        tanggalSelesai: tSelesai,
        jamMulai: strOrNull(r.jam_mulai),
        jamSelesai: strOrNull(r.jam_selesai),
        prioritas: (str(r.prioritas) as RadarItem["prioritas"]) || "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        href: "/kalender",
        aksiLabel: "Buka Detail",
        meta: {
          id_seri: strOrNull(r.id_seri),
          ingatkan_hari: ingatkan,
          id_penanggung_jawab: strOrNull(r.id_penanggung_jawab),
          nama_pj: str(r.nama_pj),
          id_unit: strOrNull(r.id_unit),
          nama_unit: str(r.nama_unit),
          id_rombel: strOrNull(r.id_rombel),
          nama_rombel: str(r.nama_rombel),
          lokasi: strOrNull(r.lokasi),
          catatan: strOrNull(r.catatan),
          dibatalkan_pada: dibatalkan,
          persiapan_selesai: prepSelesai,
          persiapan_total: prep.length,
          persiapan: prep,
        },
      });
    }

    for (const r of liburRes.rows) {
      const tgl = str(r.tanggal);
      const st = evaluasiStatusWaktu(tgl, hariIni, 7, false, false);
      items.push({
        id: `libur:${str(r.id_libur)}`,
        refId: str(r.id_libur),
        sumber: "tbl_hari_libur",
        grupKategori: "Akademik",
        subKategori: str(r.jenis_libur) || "Libur",
        judul: str(r.nama_libur),
        ringkasan: str(r.keterangan),
        tanggal: tgl,
        tanggalSelesai: tgl,
        prioritas: "Rendah",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: "INFO",
        agingBucket: null,
        href: "/holidays",
        aksiLabel: "Lihat Hari Libur",
      });
    }

    for (const hk of parseDaftarHariKhusus(str(khususRes.rows[0]?.value))) {
      if (hk.tanggal_mulai <= batasAtas && hk.tanggal_selesai >= tglAwal) {
        const st = evaluasiStatusWaktu(
          hk.tanggal_mulai,
          hariIni,
          7,
          false,
          false,
        );
        items.push({
          id: `khusus:${hk.id}`,
          refId: hk.id,
          sumber: "hari_khusus",
          grupKategori: "Akademik",
          subKategori: hk.mode_kbm === "ujian" ? "Mode Ujian" : "Pulang Cepat",
          judul: hk.nama,
          ringkasan: hk.jam_pulang_khusus
            ? `Pulang khusus ${hk.jam_pulang_khusus}`
            : "",
          tanggal: hk.tanggal_mulai,
          tanggalSelesai: hk.tanggal_selesai,
          prioritas: "Normal",
          status: st.status,
          selisihHari: st.selisihHari,
          urgensi: st.urgensi,
          agingBucket: st.agingBucket,
          href: "/holidays",
          aksiLabel: "Lihat Jadwal",
        });
      }
    }

    for (const r of pmbRes.rows) {
      const id = str(r.id_gelombang);
      const nama = str(r.nama_gelombang);
      const tMulai = str(r.tanggal_mulai);
      const tSelesai = str(r.tanggal_selesai);
      const statusPmb = str(r.status) || "Terjadwal";
      if (tMulai >= tglAwal && tMulai <= batasAtas) {
        const st = evaluasiStatusWaktu(tMulai, hariIni, 7, false, false);
        items.push({
          id: `pmb-buka:${id}`,
          refId: id,
          sumber: "pmb_gelombang",
          grupKategori: "Akademik",
          subKategori: "PMB",
          judul: `Buka ${nama}`,
          ringkasan: `Status: ${statusPmb}`,
          tanggal: tMulai,
          prioritas: "Normal",
          status: st.status,
          selisihHari: st.selisihHari,
          urgensi: st.urgensi,
          agingBucket: st.agingBucket,
          href: "/pmb",
          aksiLabel: "Buka PMB",
        });
      }
      if (tSelesai >= tglAwal && tSelesai <= batasAtas) {
        const st = evaluasiStatusWaktu(tSelesai, hariIni, 7, false, false);
        items.push({
          id: `pmb-tutup:${id}`,
          refId: id,
          sumber: "pmb_gelombang",
          grupKategori: "Akademik",
          subKategori: "PMB",
          judul: `Tutup ${nama}`,
          ringkasan: `Status: ${statusPmb}`,
          tanggal: tSelesai,
          prioritas: "Normal",
          status: st.status,
          selisihHari: st.selisihHari,
          urgensi: st.urgensi,
          agingBucket: st.agingBucket,
          href: "/pmb",
          aksiLabel: "Buka PMB",
        });
      }
    }

    for (const r of taRes.rows) {
      const tMulai = str(r.tanggal_mulai);
      if (tMulai >= tglAwal && tMulai <= batasAtas) {
        const st = evaluasiStatusWaktu(tMulai, hariIni, 14, false, false);
        items.push({
          id: `ta:${str(r.id_tahun_ajaran)}`,
          refId: str(r.id_tahun_ajaran),
          sumber: "akademik_tahun_ajaran",
          grupKategori: "Akademik",
          subKategori: "Semester",
          judul: `Mulai ${str(r.nama_tahun)} (${str(r.semester)})`,
          ringkasan: "Transisi jadwal akademik & semester",
          tanggal: tMulai,
          prioritas: "Normal",
          status: st.status,
          selisihHari: st.selisihHari,
          urgensi: st.urgensi,
          agingBucket: st.agingBucket,
          href: "/akademik",
          aksiLabel: "Buka Akademik",
        });
      }
    }
  }

  // Tagihan Siswa (diagregasi per jatuh_tempo + jenis)
  if (canBilling) {
    const res = await client.execute({
      sql: SQL_RADAR_TAGIHAN_AGREGAT,
      args: [batasAtas],
    });
    for (const r of res.rows) {
      const jt = str(r.jatuh_tempo);
      const idJenis = str(r.id_jenis_tagihan);
      const jml = Number(r.jumlah_siswa ?? 0);
      const total = Number(r.total_sisa ?? 0);
      const st = evaluasiStatusWaktu(jt, hariIni, keuHMinus, false, false);
      items.push({
        id: `tagihan:${jt}:${idJenis}`,
        refId: idJenis,
        sumber: "keu_tagihan",
        grupKategori: "Keuangan",
        subKategori: "Tagihan Siswa",
        judul: `Jatuh Tempo ${str(r.nama_tagihan)}`,
        ringkasan: `${jml} siswa belum lunas`,
        tanggal: jt,
        prioritas: st.status === "TERLAMBAT" ? "Tinggi" : "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        nominal: total,
        jumlah: jml,
        href: `/tagihan?jatuhTempo=${encodeURIComponent(jt)}&status=belum_lunas`,
        aksiLabel: `Lihat ${jml} Belum Lunas`,
      });
    }
  }

  // Cicilan Pembelian
  if (canAccounting) {
    const res = await client.execute({
      sql: SQL_RADAR_CICILAN,
      args: [batasAtas],
    });
    for (const r of res.rows) {
      const jt = str(r.jatuh_tempo);
      const st = evaluasiStatusWaktu(jt, hariIni, keuHMinus, false, false);
      items.push({
        id: `cicilan:${str(r.id_jadwal)}`,
        refId: str(r.id_cicilan),
        sumber: "keu_cicilan_jadwal",
        grupKategori: "Keuangan",
        subKategori: "Cicilan Pembelian",
        judul: `Cicilan #${Number(r.ke ?? 0)}: ${str(r.nomor_ref)}`,
        ringkasan: str(r.keperluan),
        tanggal: jt,
        prioritas: st.status === "TERLAMBAT" ? "Tinggi" : "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        nominal: Number(r.nominal ?? 0),
        href: "/keuangan",
        aksiLabel: "Buka Pembukuan",
      });
    }
  }

  // Kasbon Karyawan
  if (canLoan) {
    const res = await client.execute(SQL_RADAR_KASBON);
    for (const r of res.rows) {
      items.push({
        id: `kasbon:${str(r.id_pinjaman)}`,
        refId: str(r.id_pinjaman),
        sumber: "keu_pinjaman",
        grupKategori: "Keuangan",
        subKategori: "Kasbon Karyawan",
        judul: `Kasbon Aktif: ${str(r.nama_karyawan)}`,
        ringkasan: `Pinjaman sejak ${str(r.tanggal)}`,
        tanggal: hariIni,
        prioritas: "Normal",
        status: "TERJADWAL",
        selisihHari: 0,
        urgensi: "INFO",
        agingBucket: null,
        nominal: Number(r.sisa ?? 0),
        href: "/kasbon",
        aksiLabel: "Lihat Kasbon",
      });
    }
  }

  // Reimbursement (Cloud-only)
  if (canReimbAll || canReimbSubmit) {
    const sqlReimb = canReimbAll
      ? `SELECT r.id_klaim, r.id_karyawan, COALESCE(m.nama, r.id_karyawan) AS nama, r.tanggal, r.nominal, r.keperluan,
                COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu') AS status_klaim,
                (SELECT k.nominal_disetujui FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS nominal_acc,
                (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS tgl_acc,
                (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS batas_bayar
         FROM hr_reimburse r
         LEFT JOIN master_data m ON m.id_unik = r.id_karyawan
         WHERE NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal'))
           AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar))
         ORDER BY r.tanggal ASC LIMIT 100;`
      : `SELECT r.id_klaim, r.id_karyawan, COALESCE(m.nama, r.id_karyawan) AS nama, r.tanggal, r.nominal, r.keperluan,
                COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu') AS status_klaim,
                (SELECT k.nominal_disetujui FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS nominal_acc,
                (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS tgl_acc,
                (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS batas_bayar
         FROM hr_reimburse r
         LEFT JOIN master_data m ON m.id_unik = r.id_karyawan
         WHERE r.id_karyawan = ?
           AND NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal'))
           AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar))
         ORDER BY r.tanggal ASC LIMIT 100;`;
    const reimbRes = await client.execute({
      sql: sqlReimb,
      args: canReimbAll ? [] : [user.idKaryawan ?? ""],
    });
    for (const r of reimbRes.rows) {
      const idKlaim = str(r.id_klaim);
      const nama = str(r.nama);
      const tglKlaim = str(r.tanggal) || hariIni;
      const statusKlaim = str(r.status_klaim) || "Menunggu";
      const nominal = Number(r.nominal_acc ?? r.nominal ?? 0);
      const keperluan = str(r.keperluan);
      if (statusKlaim === "Setujui") {
        const tglAcc = str(r.tgl_acc) || tglKlaim;
        const target = hitungBatasBayarReimburse(
          tglAcc,
          strOrNull(r.batas_bayar),
          slaReimburse,
        );
        if (target) {
          const st = evaluasiStatusWaktu(target, hariIni, 3, false, false);
          items.push({
            id: `reimb:${idKlaim}`,
            refId: idKlaim,
            sumber: "hr_reimburse",
            grupKategori: "Keuangan",
            subKategori: "Reimbursement",
            judul: `Bayar Reimburse: ${nama}`,
            ringkasan: keperluan,
            tanggal: target,
            prioritas: st.status === "TERLAMBAT" ? "Tinggi" : "Normal",
            status: st.status,
            selisihHari: st.selisihHari,
            urgensi: st.urgensi,
            agingBucket: st.agingBucket,
            nominal,
            href: "/kepegawaian?tab=reimbursement",
            aksiLabel: "Proses Bayar",
          });
        }
      } else {
        const lewat = selisihHari(tglKlaim, hariIni);
        if (lewat >= tungguReimburse) {
          const target = tambahHari(tglKlaim, tungguReimburse) ?? tglKlaim;
          const st = evaluasiStatusWaktu(target, hariIni, 1, false, false);
          items.push({
            id: `reimb-tunggu:${idKlaim}`,
            refId: idKlaim,
            sumber: "hr_reimburse",
            grupKategori: "Keuangan",
            subKategori: "Reimbursement Menunggu",
            judul: `Putuskan Reimburse: ${nama}`,
            ringkasan: keperluan,
            tanggal: target,
            prioritas: "Normal",
            status: st.status,
            selisihHari: st.selisihHari,
            urgensi: st.urgensi,
            agingBucket: st.agingBucket,
            nominal,
            href: "/kepegawaian?tab=reimbursement",
            aksiLabel: "Tinjau Klaim",
          });
        }
      }
    }
  }

  // Inventaris (Rencana Belanja + Pengajuan Target + Servis Aktif)
  if (canInventory) {
    const [rencanaRes, pengajuanRes, servisRes] = await Promise.all([
      client.execute({
        sql: SQL_RADAR_INVENTARIS_RENCANA,
        args: [batasAtas],
      }),
      client.execute({
        sql: SQL_RADAR_INVENTARIS_PENGAJUAN,
        args: [batasAtas],
      }),
      client.execute(SQL_RADAR_INVENTARIS_SERVIS),
    ]);

    for (const r of rencanaRes.rows) {
      const idRencana = str(r.id_rencana);
      const idPengajuan = strOrNull(r.id_pengajuan);
      const sudahDiajukan = Boolean(idPengajuan);
      const jmlItem = Number(r.jumlah_item ?? 0);
      const target = str(r.target_tanggal);
      const st = evaluasiStatusWaktu(
        target,
        hariIni,
        invHMinus,
        sudahDiajukan,
        false,
      );
      items.push({
        id: `rencana:${idRencana}`,
        refId: idRencana,
        sumber: "inventory_rencana_belanja",
        grupKategori: "Inventaris",
        subKategori: "Rencana Belanja",
        judul: str(r.judul),
        ringkasan: sudahDiajukan
          ? `${jmlItem} item • Sudah diajukan`
          : `${jmlItem} item rencana belanja`,
        tanggal: target,
        prioritas: (str(r.prioritas) as RadarItem["prioritas"]) || "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        nominal: Number(r.estimasi_total ?? 0),
        jumlah: jmlItem,
        href: sudahDiajukan
          ? "/inventaris"
          : `/inventaris?tab=pengajuan&dariRencana=${encodeURIComponent(idRencana)}`,
        aksiLabel: sudahDiajukan ? "Lihat Pengajuan" : "Ajukan Pengadaan",
        meta: {
          sumber_dana: strOrNull(r.sumber_dana),
          catatan: strOrNull(r.catatan),
          id_pengajuan: idPengajuan,
        },
      });
    }

    for (const r of pengajuanRes.rows) {
      const target = str(r.target_tanggal_butuh);
      const st = evaluasiStatusWaktu(target, hariIni, invHMinus, false, false);
      items.push({
        id: `pengajuan:${str(r.id_pengajuan)}`,
        refId: str(r.id_pengajuan),
        sumber: "inventory_pengajuan",
        grupKategori: "Inventaris",
        subKategori: "Pengajuan Pengadaan",
        judul: `Target Pengadaan: ${str(r.nomor)}`,
        ringkasan: r.disetujui_pada
          ? `${str(r.keperluan)} (Disetujui, tunggu barang)`
          : `${str(r.keperluan)} (Menunggu persetujuan)`,
        tanggal: target,
        prioritas: st.status === "TERLAMBAT" ? "Tinggi" : "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        href: "/inventaris",
        aksiLabel: "Buka Inventaris",
      });
    }

    for (const r of servisRes.rows) {
      const tMulai = str(r.tanggal_mulai);
      const lama = tanggalValid(tMulai) ? selisihHari(tMulai, hariIni) : 0;
      const st =
        lama >= 14
          ? evaluasiStatusWaktu(tMulai, hariIni, 0, false, false)
          : {
              status: "SEGERA" as StatusWaktuRadar,
              selisihHari: -lama,
              urgensi: "PERINGATAN" as UrgensiRadar,
              agingBucket: null,
            };
      items.push({
        id: `servis:${str(r.id_servis)}`,
        refId: str(r.id_servis),
        sumber: "inventory_servis",
        grupKategori: "Inventaris",
        subKategori: "Servis Aktif",
        judul: `Servis: ${str(r.nama_barang)}`,
        ringkasan: [str(r.keluhan) || "Sedang diperbaiki", str(r.vendor)]
          .filter(Boolean)
          .join(" • "),
        tanggal: tMulai,
        prioritas: lama >= 14 ? "Tinggi" : "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        href: "/inventaris",
        aksiLabel: "Pantau Servis",
      });
    }
  }

  // Pengingat HRIS Dokumen (Cloud-only)
  if (canHrPengingat) {
    const dokRes = await client.execute({
      sql: `SELECT d.id_dokumen, COALESCE(m.nama, d.id_karyawan) AS nama, COALESCE(j.nama, d.id_jenis) AS jenis, d.tanggal_kedaluwarsa
            FROM hr_dokumen d
            LEFT JOIN master_data m ON m.id_unik = d.id_karyawan
            LEFT JOIN hr_dokumen_jenis j ON j.id_jenis = d.id_jenis
            WHERE COALESCE(d.tanggal_kedaluwarsa, '') <> ''
              AND d.tanggal_kedaluwarsa <= date(?, '+30 days')
            ORDER BY d.tanggal_kedaluwarsa ASC LIMIT 50;`,
      args: [hariIni],
    });
    for (const r of dokRes.rows) {
      const tgl = str(r.tanggal_kedaluwarsa);
      if (!tanggalValid(tgl)) continue;
      const st = evaluasiStatusWaktu(tgl, hariIni, 14, false, false);
      items.push({
        id: `hr-dok:${str(r.id_dokumen)}`,
        refId: str(r.id_dokumen),
        sumber: "hr_dokumen",
        grupKategori: "HRIS",
        subKategori: "Dokumen Pegawai",
        judul: `${str(r.jenis)} Kedaluwarsa: ${str(r.nama)}`,
        ringkasan: "Perlu pembaruan dokumen kepegawaian",
        tanggal: tgl,
        prioritas: st.status === "TERLAMBAT" ? "Tinggi" : "Normal",
        status: st.status,
        selisihHari: st.selisihHari,
        urgensi: st.urgensi,
        agingBucket: st.agingBucket,
        href: "/kepegawaian",
        aksiLabel: "Buka Kepegawaian",
      });
    }
  }

  const filtered =
    input.kategori && input.kategori !== "Semua"
      ? items.filter((it) => it.grupKategori === input.kategori)
      : items;

  filtered.sort((a, b) => {
    const sa = urutStatus(a.status);
    const sb = urutStatus(b.status);
    if (sa !== sb) return sa - sb;
    return a.tanggal.localeCompare(b.tanggal);
  });

  const kpi: RadarKpi = {
    mendesak: 0,
    terlambat: 0,
    terlamaLewatHari: 0,
    mingguIni: 0,
    rencana30Hari: 0,
    estimasiBelanja30Hari: 0,
  };
  for (const it of filtered) {
    if (it.status === "TERLAMBAT") {
      kpi.terlambat += 1;
      if (-it.selisihHari > kpi.terlamaLewatHari) {
        kpi.terlamaLewatHari = -it.selisihHari;
      }
    }
    if (
      (it.status === "HARI_INI" || it.status === "SEGERA") &&
      it.selisihHari >= 0 &&
      it.selisihHari <= 7
    ) {
      kpi.mingguIni += 1;
    }
    if (
      it.status !== "SELESAI" &&
      it.status !== "DIBATALKAN" &&
      it.selisihHari >= 0 &&
      it.selisihHari <= 30
    ) {
      kpi.rencana30Hari += 1;
      if (it.sumber === "inventory_rencana_belanja") {
        kpi.estimasiBelanja30Hari += it.nominal ?? 0;
      }
    }
    if (
      it.urgensi === "KRITIS" &&
      it.status !== "SELESAI" &&
      it.status !== "DIBATALKAN"
    ) {
      kpi.mendesak += 1;
    }
  }

  const hasilItems =
    input.mode === "ringkas"
      ? filtered
          .filter(
            (it) =>
              it.urgensi === "KRITIS" &&
              it.status !== "SELESAI" &&
              it.status !== "DIBATALKAN",
          )
          .slice(0, 20)
      : filtered;

  return {
    hariIni,
    cloudHrOffline: false,
    kpi,
    items: hasilItems,
  };
}

export async function simpanAgendaKegiatan(
  client: Client,
  operatorId: string,
  input: {
    id_agenda?: string;
    judul?: string;
    kategori?: string;
    tanggal_mulai?: string;
    tanggal_selesai?: string;
    jam_mulai?: string | null;
    jam_selesai?: string | null;
    prioritas?: string;
    ingatkan_hari?: string;
    id_penanggung_jawab?: string | null;
    id_unit?: string | null;
    id_rombel?: string | null;
    lokasi?: string | null;
    catatan?: string | null;
    pola_pengulangan?: PolaPengulangan;
    jumlah_pengulangan?: number;
    persiapan?: Array<{
      id_persiapan?: string;
      judul: string;
      target_tanggal: string;
      id_penanggung_jawab?: string | null;
      catatan?: string | null;
    }>;
  },
) {
  if (!input.judul || !input.tanggal_mulai) {
    throw new ApiRequestError(
      "Judul dan tanggal mulai agenda wajib diisi.",
      400,
    );
  }
  const tSelesai = input.tanggal_selesai ?? input.tanggal_mulai;
  if (tSelesai < input.tanggal_mulai) {
    throw new ApiRequestError(
      "Tanggal selesai tidak boleh sebelum tanggal mulai.",
      400,
    );
  }
  const rentangs = input.id_agenda
    ? [{ tanggalMulai: input.tanggal_mulai, tanggalSelesai: tSelesai }]
    : bangunSeriTanggal(
        input.tanggal_mulai,
        tSelesai,
        input.pola_pengulangan ?? "NONE",
        input.jumlah_pengulangan ?? 1,
      );
  const idSeri = !input.id_agenda && rentangs.length > 1 ? newId("asr") : null;
  const ingatkan = formatIngatkanHari(input.ingatkan_hari);
  const ids: string[] = [];

  const tx = await client.transaction("write");
  try {
    for (const rentang of rentangs) {
      const idAgenda = input.id_agenda ?? newId("agd");
      await tx.execute({
        sql: `INSERT INTO agenda_kegiatan (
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
                updated_at = datetime('now');`,
        args: [
          idAgenda,
          idSeri,
          input.judul,
          input.kategori ?? "Kegiatan",
          rentang.tanggalMulai,
          rentang.tanggalSelesai,
          strOrNull(input.jam_mulai),
          strOrNull(input.jam_selesai),
          input.prioritas ?? "Normal",
          ingatkan,
          strOrNull(input.id_penanggung_jawab),
          strOrNull(input.id_unit),
          strOrNull(input.id_rombel),
          strOrNull(input.lokasi),
          strOrNull(input.catatan),
          operatorId,
          operatorId,
        ],
      });

      if (input.persiapan?.length) {
        for (let i = 0; i < input.persiapan.length; i++) {
          const p = input.persiapan[i];
          const idPrep = p.id_persiapan ?? newId("agp");
          await tx.execute({
            sql: `INSERT INTO agenda_persiapan (
                    id_persiapan, id_agenda, urutan, judul, target_tanggal,
                    id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                  ON CONFLICT(id_persiapan) DO UPDATE SET
                    urutan = excluded.urutan,
                    judul = excluded.judul,
                    target_tanggal = excluded.target_tanggal,
                    id_penanggung_jawab = excluded.id_penanggung_jawab,
                    catatan = excluded.catatan,
                    updated_at = datetime('now');`,
            args: [
              idPrep,
              idAgenda,
              i + 1,
              p.judul,
              p.target_tanggal || rentang.tanggalMulai,
              strOrNull(p.id_penanggung_jawab),
              strOrNull(p.catatan),
              operatorId,
            ],
          });
        }
      }
      ids.push(idAgenda);
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  } finally {
    tx.close();
  }
  return { ids, count: ids.length };
}

export async function batalkanAgendaKegiatan(
  client: Client,
  idAgenda: string,
  operatorId: string,
  alasan?: string,
) {
  const res = await client.execute({
    sql: `UPDATE agenda_kegiatan
          SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?, alasan_batal = ?, updated_at = datetime('now')
          WHERE id_agenda = ? AND dibatalkan_pada IS NULL;`,
    args: [operatorId, strOrNull(alasan), idAgenda],
  });
  if (Number(res.rowsAffected ?? 0) === 0) {
    throw new ApiRequestError(
      "Agenda tidak ditemukan atau sudah dibatalkan.",
      404,
    );
  }
  return { id_agenda: idAgenda, cancelled: true };
}

export async function simpanAgendaPersiapan(
  client: Client,
  operatorId: string,
  input: {
    id_persiapan?: string;
    id_agenda?: string;
    urutan?: number;
    judul?: string;
    target_tanggal?: string;
    id_penanggung_jawab?: string | null;
    catatan?: string | null;
  },
) {
  if (!input.id_agenda || !input.judul || !input.target_tanggal) {
    throw new ApiRequestError(
      "ID agenda, judul, dan target tanggal checklist wajib diisi.",
      400,
    );
  }
  const idPrep = input.id_persiapan ?? newId("agp");
  let urutan = input.urutan ?? 0;
  if (!urutan) {
    const mx = await client.execute({
      sql: "SELECT COALESCE(MAX(urutan), 0) + 1 AS n FROM agenda_persiapan WHERE id_agenda = ?;",
      args: [input.id_agenda],
    });
    urutan = Number(mx.rows[0]?.n ?? 1);
  }
  await client.execute({
    sql: `INSERT INTO agenda_persiapan (
            id_persiapan, id_agenda, urutan, judul, target_tanggal,
            id_penanggung_jawab, catatan, dibuat_oleh, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
          ON CONFLICT(id_persiapan) DO UPDATE SET
            urutan = excluded.urutan,
            judul = excluded.judul,
            target_tanggal = excluded.target_tanggal,
            id_penanggung_jawab = excluded.id_penanggung_jawab,
            catatan = excluded.catatan,
            updated_at = datetime('now');`,
    args: [
      idPrep,
      input.id_agenda,
      urutan,
      input.judul,
      input.target_tanggal,
      strOrNull(input.id_penanggung_jawab),
      strOrNull(input.catatan),
      operatorId,
    ],
  });
  return { id_persiapan: idPrep };
}

export async function toggleAgendaPersiapan(
  client: Client,
  user: OperatorUser,
  idPersiapan: string,
  selesai: boolean,
) {
  const rowRes = await client.execute({
    sql: "SELECT id_penanggung_jawab FROM agenda_persiapan WHERE id_persiapan = ? LIMIT 1;",
    args: [idPersiapan],
  });
  if (rowRes.rows.length === 0) {
    throw new ApiRequestError("Checklist persiapan tidak ditemukan.", 404);
  }
  const pj = strOrNull(rowRes.rows[0]?.id_penanggung_jawab);
  const canManage = hasPermission(user, "calendar.manage");
  const isAssignedPic = Boolean(
    pj && user.idKaryawan && pj === user.idKaryawan,
  );
  if (!canManage && !isAssignedPic) {
    throw new ApiRequestError(
      "Hanya pengelola kalender atau PIC yang ditugaskan yang dapat mencentang tugas ini.",
      403,
    );
  }
  if (selesai) {
    await client.execute({
      sql: "UPDATE agenda_persiapan SET selesai_pada = datetime('now'), selesai_oleh = ?, updated_at = datetime('now') WHERE id_persiapan = ?;",
      args: [user.username, idPersiapan],
    });
  } else {
    await client.execute({
      sql: "UPDATE agenda_persiapan SET selesai_pada = NULL, selesai_oleh = NULL, updated_at = datetime('now') WHERE id_persiapan = ?;",
      args: [idPersiapan],
    });
  }
  return { id_persiapan: idPersiapan, selesai };
}

export async function hapusAgendaPersiapan(
  client: Client,
  idPersiapan: string,
) {
  await client.execute({
    sql: "DELETE FROM agenda_persiapan WHERE id_persiapan = ?;",
    args: [idPersiapan],
  });
  return { id_persiapan: idPersiapan, deleted: true };
}

export async function simpanRencanaBelanja(
  client: Client,
  operatorId: string,
  input: {
    id_rencana?: string;
    judul?: string;
    target_tanggal?: string;
    prioritas?: string;
    sumber_dana?: string | null;
    catatan?: string | null;
    baris?: Array<{
      id_barang?: string | null;
      nama_barang: string;
      satuan: string;
      jumlah: number;
      estimasi_harga: number;
    }>;
  },
) {
  if (!input.judul || !input.target_tanggal || !input.baris?.length) {
    throw new ApiRequestError(
      "Judul, target tanggal, dan minimal satu baris barang wajib diisi.",
      400,
    );
  }
  const idRencana = input.id_rencana ?? newId("irb");
  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO inventory_rencana_belanja (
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
              updated_at = datetime('now');`,
      args: [
        idRencana,
        input.judul,
        input.target_tanggal,
        input.prioritas ?? "Normal",
        strOrNull(input.sumber_dana),
        strOrNull(input.catatan),
        operatorId,
        operatorId,
      ],
    });
    await tx.execute({
      sql: "DELETE FROM inventory_rencana_baris WHERE id_rencana = ?;",
      args: [idRencana],
    });
    for (let i = 0; i < input.baris.length; i++) {
      const b = input.baris[i];
      await tx.execute({
        sql: `INSERT INTO inventory_rencana_baris (
                id_baris, id_rencana, urutan, id_barang, nama_barang, satuan, jumlah, estimasi_harga
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          `${idRencana}-b${i + 1}`,
          idRencana,
          i + 1,
          strOrNull(b.id_barang),
          b.nama_barang,
          b.satuan,
          b.jumlah,
          b.estimasi_harga,
        ],
      });
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  } finally {
    tx.close();
  }
  return { id_rencana: idRencana };
}

export async function batalkanRencanaBelanja(
  client: Client,
  idRencana: string,
  operatorId: string,
  alasan?: string,
) {
  const res = await client.execute({
    sql: `UPDATE inventory_rencana_belanja
          SET dibatalkan_pada = datetime('now'), dibatalkan_oleh = ?, alasan_batal = ?, updated_at = datetime('now')
          WHERE id_rencana = ? AND dibatalkan_pada IS NULL;`,
    args: [operatorId, strOrNull(alasan), idRencana],
  });
  if (Number(res.rowsAffected ?? 0) === 0) {
    throw new ApiRequestError(
      "Rencana belanja tidak ditemukan atau sudah dibatalkan.",
      404,
    );
  }
  return { id_rencana: idRencana, cancelled: true };
}

export async function ambilDetailRencanaBelanja(
  client: Client,
  idRencana: string,
) {
  const headerRes = await client.execute({
    sql: `SELECT id_rencana, judul, target_tanggal, prioritas, sumber_dana, catatan, id_pengajuan, dibatalkan_pada
          FROM inventory_rencana_belanja WHERE id_rencana = ? LIMIT 1;`,
    args: [idRencana],
  });
  if (headerRes.rows.length === 0) {
    throw new ApiRequestError("Rencana belanja tidak ditemukan.", 404);
  }
  const barisRes = await client.execute({
    sql: `SELECT id_baris, urutan, id_barang, nama_barang, satuan, jumlah, estimasi_harga
          FROM inventory_rencana_baris WHERE id_rencana = ? ORDER BY urutan ASC LIMIT 50;`,
    args: [idRencana],
  });
  return {
    rencana: headerRes.rows[0],
    baris: barisRes.rows,
  };
}

export async function tautkanRencanaKePengajuan(
  client: Client,
  idRencana: string,
  idPengajuan: string,
  operatorId: string,
) {
  await client.execute({
    sql: `UPDATE inventory_rencana_belanja
          SET id_pengajuan = ?, diubah_oleh = ?, updated_at = datetime('now')
          WHERE id_rencana = ?;`,
    args: [idPengajuan, operatorId, idRencana],
  });
  return { id_rencana: idRencana, id_pengajuan: idPengajuan };
}

export async function ambilPengaturanRadar(
  client: Client,
): Promise<RadarSettingsData> {
  const keys = Object.values(KUNCI_SETTING_RADAR);
  const ph = keys.map(() => "?").join(", ");
  const res = await client.execute({
    sql: `SELECT key, value FROM setting_gex_system WHERE key IN (${ph});`,
    args: keys,
  });
  const map = new Map<string, string>();
  for (const row of res.rows) {
    map.set(str(row.key), str(row.value));
  }
  const intVal = (key: string, def: number, min: number, max: number) => {
    const n = Number.parseInt(map.get(key) ?? "", 10);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
  };
  const kanalRaw = map.get(KUNCI_SETTING_RADAR.digestKanal) ?? "telegram";
  const digestKanal: DigestKanal =
    kanalRaw === "wa" || kanalRaw === "keduanya" ? kanalRaw : "telegram";
  return {
    reimburseSlaHari: intVal(
      KUNCI_SETTING_RADAR.reimburseSlaHari,
      DEFAULT_RADAR_SETTINGS.reimburseSlaHari,
      1,
      90,
    ),
    reimburseTungguHari: intVal(
      KUNCI_SETTING_RADAR.reimburseTungguHari,
      DEFAULT_RADAR_SETTINGS.reimburseTungguHari,
      1,
      60,
    ),
    keuanganHMinus: intVal(
      KUNCI_SETTING_RADAR.keuanganHMinus,
      DEFAULT_RADAR_SETTINGS.keuanganHMinus,
      1,
      60,
    ),
    inventarisHMinus: intVal(
      KUNCI_SETTING_RADAR.inventarisHMinus,
      DEFAULT_RADAR_SETTINGS.inventarisHMinus,
      1,
      90,
    ),
    digestAktif: map.get(KUNCI_SETTING_RADAR.digestAktif) === "1",
    digestJamWib:
      map.get(KUNCI_SETTING_RADAR.digestJamWib)?.trim() ||
      DEFAULT_RADAR_SETTINGS.digestJamWib,
    digestKanal,
    digestWaTujuan: map.get(KUNCI_SETTING_RADAR.digestWaTujuan)?.trim() || "",
  };
}

export async function simpanPengaturanRadar(
  client: Client,
  input: RadarSettingsData,
): Promise<RadarSettingsData> {
  const pasangan: Array<[string, string]> = [
    [KUNCI_SETTING_RADAR.reimburseSlaHari, String(input.reimburseSlaHari)],
    [
      KUNCI_SETTING_RADAR.reimburseTungguHari,
      String(input.reimburseTungguHari),
    ],
    [KUNCI_SETTING_RADAR.keuanganHMinus, String(input.keuanganHMinus)],
    [KUNCI_SETTING_RADAR.inventarisHMinus, String(input.inventarisHMinus)],
    [KUNCI_SETTING_RADAR.digestAktif, input.digestAktif ? "1" : "0"],
    [KUNCI_SETTING_RADAR.digestJamWib, input.digestJamWib],
    [KUNCI_SETTING_RADAR.digestKanal, input.digestKanal],
    [KUNCI_SETTING_RADAR.digestWaTujuan, input.digestWaTujuan],
  ];
  await client.batch(
    pasangan.map(([k, v]) => ({
      sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
      args: [k, v],
    })),
    "write",
  );
  return input;
}

export async function bangunPesanDigestSekarang(
  client: Client,
  hariIni: string,
  slaReimburse: number,
  tungguReimburse: number,
): Promise<string | null> {
  const tujuhHari = tambahHari(hariIni, 7) ?? hariIni;
  const [tagRes, cicRes, reimbRes, renRes, dokRes, agRes] = await Promise.all([
    client.execute({ sql: SQL_RADAR_TAGIHAN_AGREGAT, args: [hariIni] }),
    client.execute({ sql: SQL_RADAR_CICILAN, args: [tujuhHari] }),
    client.execute(
      `SELECT r.tanggal,
              COALESCE((SELECT k.aksi FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim ORDER BY CASE WHEN k.aksi = 'Batal' THEN 0 ELSE 1 END, k.created_at DESC LIMIT 1), 'Menunggu') AS status_klaim,
              (SELECT date(k.created_at, '+7 hours') FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS tgl_acc,
              (SELECT k.batas_bayar FROM hr_reimburse_keputusan k WHERE k.id_klaim = r.id_klaim AND k.aksi = 'Setujui' LIMIT 1) AS batas_bayar
       FROM hr_reimburse r
       WHERE NOT EXISTS (SELECT 1 FROM hr_reimburse_keputusan kb WHERE kb.id_klaim = r.id_klaim AND kb.aksi IN ('Tolak', 'Batal'))
         AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar_baris bb JOIN hr_reimburse_bayar b ON b.id_bayar = bb.id_bayar WHERE bb.id_klaim = r.id_klaim AND b.jenis = 'Bayar' AND NOT EXISTS (SELECT 1 FROM hr_reimburse_bayar x WHERE x.jenis = 'Pembatalan' AND x.id_ref = b.id_bayar))
       LIMIT 200;`,
    ),
    client.execute({
      sql: `SELECT COUNT(*) AS n FROM inventory_rencana_belanja WHERE dibatalkan_pada IS NULL AND id_pengajuan IS NULL AND target_tanggal <= ?;`,
      args: [tujuhHari],
    }),
    client.execute({
      sql: `SELECT COUNT(*) AS n FROM hr_dokumen WHERE COALESCE(tanggal_kedaluwarsa, '') <> '' AND tanggal_kedaluwarsa <= date(?, '+30 days');`,
      args: [hariIni],
    }),
    client.execute({
      sql: `SELECT judul FROM agenda_kegiatan WHERE dibatalkan_pada IS NULL AND tanggal_mulai <= ? AND tanggal_selesai >= ? ORDER BY COALESCE(jam_mulai, '99:99') ASC, judul ASC LIMIT 5;`,
      args: [hariIni, hariIni],
    }),
  ]);

  let tagihanTerlambat = 0;
  let tagihanHariIni = 0;
  for (const r of tagRes.rows) {
    const jt = str(r.jatuh_tempo);
    if (jt < hariIni) tagihanTerlambat += 1;
    else if (jt === hariIni) tagihanHariIni += 1;
  }

  let reimburseSiapBayar = 0;
  let reimburseMenunggu = 0;
  for (const r of reimbRes.rows) {
    const st = str(r.status_klaim);
    if (st === "Setujui") {
      const target = hitungBatasBayarReimburse(
        str(r.tgl_acc) || str(r.tanggal),
        strOrNull(r.batas_bayar),
        slaReimburse,
      );
      if (target && target <= tujuhHari) reimburseSiapBayar += 1;
    } else if (selisihHari(str(r.tanggal), hariIni) >= tungguReimburse) {
      reimburseMenunggu += 1;
    }
  }

  return formatPesanMorningDigest(hariIni, {
    tagihanTerlambat,
    tagihanHariIni,
    cicilanMendesak: cicRes.rows.length,
    reimburseSiapBayar,
    reimburseMenunggu,
    rencanaBelanja7Hari: Number(renRes.rows[0]?.n ?? 0),
    pengingatHris: Number(dokRes.rows[0]?.n ?? 0),
    agendaHariIni: agRes.rows.map((r) => str(r.judul)),
  });
}

export async function jalankanMorningDigest(
  client: Client,
  opsi: { paksa?: boolean } = {},
) {
  const waktuRes = await client.execute(
    "SELECT date('now', '+7 hours') AS today, strftime('%H:%M', 'now', '+7 hours') AS jam;",
  );
  const hariIni = str(waktuRes.rows[0]?.today);
  const jamWib = str(waktuRes.rows[0]?.jam);
  const cfg = await ambilPengaturanRadar(client);

  if (!opsi.paksa) {
    if (!cfg.digestAktif) {
      return { terkirim: false, alasan: "Morning digest tidak aktif." };
    }
    if (!sudahWaktunyaDigest(jamWib, cfg.digestJamWib)) {
      return { terkirim: false, alasan: "Belum memasuki jam kirim digest." };
    }
  }

  const pesan = await bangunPesanDigestSekarang(
    client,
    hariIni,
    cfg.reimburseSlaHari,
    cfg.reimburseTungguHari,
  );
  if (!pesan) {
    return { terkirim: false, alasan: "Tidak ada item mendesak hari ini." };
  }

  let antreTelegram = false;
  let antreWa = false;

  if (cfg.digestKanal === "telegram" || cfg.digestKanal === "keduanya") {
    const idNotif = opsi.paksa
      ? `digest-radar-manual:${hariIni}:${Date.now()}`
      : `digest-radar:${hariIni}`;
    const res = await client.execute({
      sql: "INSERT OR IGNORE INTO notifikasi_telegram (id_notifikasi, kejadian, isi_pesan) VALUES (?, 'radar_morning_digest', ?);",
      args: [idNotif, pesan],
    });
    antreTelegram = Number(res.rowsAffected ?? 0) > 0;
  }

  if (
    (cfg.digestKanal === "wa" || cfg.digestKanal === "keduanya") &&
    cfg.digestWaTujuan.trim() !== ""
  ) {
    const dedupeKey = opsi.paksa
      ? `digest-radar-manual:${hariIni}:${Date.now()}`
      : `digest-radar:${hariIni}`;
    const sudahAda = opsi.paksa
      ? { rows: [] }
      : await client.execute({
          sql: "SELECT 1 AS ada FROM notifikasi_wa WHERE dedupe_key = ? LIMIT 1;",
          args: [dedupeKey],
        });
    if (sudahAda.rows.length === 0) {
      await client.execute({
        sql: "INSERT INTO notifikasi_wa (id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, status, created_at, updated_at) VALUES (?, ?, 'radar_morning_digest', ?, ?, 'Menunggu', datetime('now'), datetime('now'));",
        args: [newId("wa-dg"), dedupeKey, cfg.digestWaTujuan.trim(), pesan],
      });
      antreWa = true;
    }
  }

  return {
    terkirim: antreTelegram || antreWa,
    antreTelegram,
    antreWa,
    pesan,
  };
}
