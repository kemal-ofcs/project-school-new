/**
 * Aturan murni & validasi Pusat Kalender, Agenda Kegiatan, Rencana Belanja
 * Inventaris, dan Radar Pengingat Terpadu (v94).
 *
 * Cerminan 1:1 dari `web-desktop/src-tauri/src/desktop/agenda_radar.rs`.
 * Kedua sisi diuji dengan vektor kembar `agenda-radar.vektor.json`.
 */
import { z } from "zod";
import { tanggalValid } from "./hari-kerja";
import { selisihHari, tambahHari } from "./hr-pengajuan";

export const AGENDA_KATEGORI = [
  "Kegiatan",
  "Akademik",
  "Rapat",
  "Keuangan",
  "Sarpras",
  "Administrasi",
] as const;
export type AgendaKategori = (typeof AGENDA_KATEGORI)[number];

export const AGENDA_PRIORITAS = ["Rendah", "Normal", "Tinggi"] as const;
export type AgendaPrioritas = (typeof AGENDA_PRIORITAS)[number];

export const POLA_PENGULANGAN = ["NONE", "MINGGUAN", "BULANAN"] as const;
export type PolaPengulangan = (typeof POLA_PENGULANGAN)[number];

export type StatusWaktuRadar =
  | "DIBATALKAN"
  | "SELESAI"
  | "TERLAMBAT"
  | "HARI_INI"
  | "SEGERA"
  | "TERJADWAL";

export type UrgensiRadar = "KRITIS" | "PERINGATAN" | "INFO";
export type AgingBucket = "1-7" | "8-30" | ">30" | null;

export const MAKS_RENTANG_HARI = 90;
export const MAKS_JUDUL_AGENDA = 120;
export const MAKS_CATATAN_AGENDA = 1000;
export const MAKS_LOKASI_AGENDA = 150;
export const MAKS_PENGULANGAN_SERI = 24;
export const MAKS_INGATKAN_HARI_JUMLAH = 5;
export const MAKS_INGATKAN_HARI_NILAI = 90;
export const MAKS_BARIS_RENCANA = 50;
export const DEFAULT_INGATKAN_HARI = "7,3,1,0";
export const DEFAULT_INGATKAN_LIST: readonly number[] = [7, 3, 1, 0];

export const KUNCI_SETTING_RADAR = {
  reimburseSlaHari: "radar_reimburse_sla_hari",
  reimburseTungguHari: "radar_reimburse_tunggu_hari",
  keuanganHMinus: "radar_keuangan_h_minus",
  inventarisHMinus: "radar_inventaris_h_minus",
  digestAktif: "radar_digest_aktif",
  digestJamWib: "radar_digest_jam_wib",
  digestKanal: "radar_digest_kanal",
  digestWaTujuan: "radar_digest_wa_tujuan",
} as const;

export const DIGEST_KANAL = ["telegram", "wa", "keduanya"] as const;
export type DigestKanal = (typeof DIGEST_KANAL)[number];

export const DEFAULT_RADAR_SETTINGS = {
  reimburseSlaHari: 7,
  reimburseTungguHari: 3,
  keuanganHMinus: 7,
  inventarisHMinus: 14,
  digestAktif: false,
  digestJamWib: "07:00",
  digestKanal: "telegram" as DigestKanal,
  digestWaTujuan: "",
} as const;

export interface RadarSettingsData {
  reimburseSlaHari: number;
  reimburseTungguHari: number;
  keuanganHMinus: number;
  inventarisHMinus: number;
  digestAktif: boolean;
  digestJamWib: string;
  digestKanal: DigestKanal;
  digestWaTujuan: string;
}

export interface RingkasanDigestInput {
  tagihanTerlambat: number;
  tagihanHariIni: number;
  cicilanMendesak: number;
  reimburseSiapBayar: number;
  reimburseMenunggu: number;
  rencanaBelanja7Hari: number;
  pengingatHris: number;
  agendaHariIni: string[];
}

export const POLA_JAM_HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface HasilStatusWaktu {
  status: StatusWaktuRadar;
  selisihHari: number;
  urgensi: UrgensiRadar;
  agingBucket: AgingBucket;
}

export interface RentangSeriTanggal {
  tanggalMulai: string;
  tanggalSelesai: string;
}

const isKabisat = (tahun: number) =>
  (tahun % 4 === 0 && tahun % 100 !== 0) || tahun % 400 === 0;

function hariDalamBulan(tahun: number, bulan1: number): number {
  switch (bulan1) {
    case 2:
      return isKabisat(tahun) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/** Tambah bulan dengan clamping akhir bulan deterministik (31 Jan + 1 bln = 28/29 Feb). */
export function tambahBulanClamp(
  tanggal: string,
  tambah: number,
): string | null {
  if (!tanggalValid(tanggal)) return null;
  const tahun = Number(tanggal.slice(0, 4));
  const bulan = Number(tanggal.slice(5, 7));
  const hari = Number(tanggal.slice(8, 10));
  const totalBulan = tahun * 12 + (bulan - 1) + tambah;
  const tahunBaru = Math.floor(totalBulan / 12);
  const bulanBaru = (totalBulan % 12) + 1;
  if (tahunBaru < 1 || tahunBaru > 9999) return null;
  const hariBaru = Math.min(hari, hariDalamBulan(tahunBaru, bulanBaru));
  return `${String(tahunBaru).padStart(4, "0")}-${String(bulanBaru).padStart(2, "0")}-${String(hariBaru).padStart(2, "0")}`;
}

/**
 * Cermin `evaluasi_status_waktu` di `agenda_radar.rs`.
 * `selisihHari = tanggalTarget - hariIniWib` (negatif = lewat).
 */
export function evaluasiStatusWaktu(
  tanggalTarget: string,
  hariIniWib: string,
  jendelaHMinus: number,
  sudahSelesai: boolean,
  dibatalkan: boolean,
): HasilStatusWaktu {
  const selisih =
    tanggalValid(tanggalTarget) && tanggalValid(hariIniWib)
      ? selisihHari(hariIniWib, tanggalTarget)
      : 0;

  if (dibatalkan) {
    return {
      status: "DIBATALKAN",
      selisihHari: selisih,
      urgensi: "INFO",
      agingBucket: null,
    };
  }
  if (sudahSelesai) {
    return {
      status: "SELESAI",
      selisihHari: selisih,
      urgensi: "INFO",
      agingBucket: null,
    };
  }
  if (selisih < 0) {
    const lewat = -selisih;
    const agingBucket: AgingBucket =
      lewat <= 7 ? "1-7" : lewat <= 30 ? "8-30" : ">30";
    return {
      status: "TERLAMBAT",
      selisihHari: selisih,
      urgensi: "KRITIS",
      agingBucket,
    };
  }
  if (selisih === 0) {
    return {
      status: "HARI_INI",
      selisihHari: 0,
      urgensi: "KRITIS",
      agingBucket: null,
    };
  }
  const batas = Math.max(0, Math.floor(jendelaHMinus));
  if (selisih <= batas) {
    return {
      status: "SEGERA",
      selisihHari: selisih,
      urgensi: selisih === 1 ? "KRITIS" : "PERINGATAN",
      agingBucket: null,
    };
  }
  return {
    status: "TERJADWAL",
    selisihHari: selisih,
    urgensi: "INFO",
    agingBucket: null,
  };
}

/**
 * Cermin `hitung_batas_bayar_reimburse`.
 * Jika `batasBayarManual` valid, gunakan itu; jika tidak, `tanggalDisetujui + slaHari`.
 */
export function hitungBatasBayarReimburse(
  tanggalDisetujuiWib: string,
  batasBayarManual: string | null | undefined,
  slaHari: number,
): string | null {
  const manual =
    typeof batasBayarManual === "string" ? batasBayarManual.trim() : "";
  if (manual && tanggalValid(manual)) {
    return manual;
  }
  if (!tanggalValid(tanggalDisetujuiWib)) return null;
  const hari = Math.max(0, Math.min(365, Math.floor(slaHari)));
  return tambahHari(tanggalDisetujuiWib, hari);
}

/**
 * Cermin `bangun_seri_tanggal`.
 * Menghasilkan daftar rentang tanggal eksplisit (1..24) agar tiap pertemuan
 * dapat disunting/dibatalkan mandiri dan aman untuk sync offline-first.
 */
export function bangunSeriTanggal(
  tanggalMulai: string,
  tanggalSelesai: string,
  pola: PolaPengulangan,
  jumlahPengulangan: number,
): RentangSeriTanggal[] {
  if (!tanggalValid(tanggalMulai) || !tanggalValid(tanggalSelesai)) return [];
  if (tanggalSelesai < tanggalMulai) return [];
  const durasiHari = selisihHari(tanggalMulai, tanggalSelesai);
  if (pola === "NONE") {
    return [{ tanggalMulai, tanggalSelesai }];
  }
  const n = Math.max(
    1,
    Math.min(MAKS_PENGULANGAN_SERI, Math.floor(jumlahPengulangan)),
  );
  const hasil: RentangSeriTanggal[] = [];
  for (let i = 0; i < n; i++) {
    const mulai =
      pola === "MINGGUAN"
        ? tambahHari(tanggalMulai, i * 7)
        : tambahBulanClamp(tanggalMulai, i);
    if (!mulai) break;
    const selesai = tambahHari(mulai, durasiHari);
    if (!selesai) break;
    hasil.push({ tanggalMulai: mulai, tanggalSelesai: selesai });
  }
  return hasil;
}

/**
 * Cermin `parse_ingatkan_hari`: dedup, urut turun, maks 5 nilai 0..90.
 */
export function parseIngatkanHari(raw: string | null | undefined): number[] {
  const teks = typeof raw === "string" ? raw.trim() : "";
  if (!teks) return [...DEFAULT_INGATKAN_LIST];
  const set = new Set<number>();
  for (const bagian of teks.split(",")) {
    const bersih = bagian.trim();
    if (!/^\d+$/.test(bersih)) continue;
    const angka = Number(bersih);
    if (
      Number.isInteger(angka) &&
      angka >= 0 &&
      angka <= MAKS_INGATKAN_HARI_NILAI
    ) {
      set.add(angka);
    }
  }
  if (set.size === 0) return [];
  return [...set].sort((a, b) => b - a).slice(0, MAKS_INGATKAN_HARI_JUMLAH);
}

export function formatIngatkanHari(raw: string | null | undefined): string {
  const list = parseIngatkanHari(raw);
  return list.length > 0 ? list.join(",") : DEFAULT_INGATKAN_HARI;
}

export function labelSelisihHari(selisih: number): string {
  if (selisih < 0) return `Lewat ${-selisih} hari`;
  if (selisih === 0) return "Hari ini";
  if (selisih === 1) return "Besok";
  return `${selisih} hari lagi`;
}

/** Cermin `sudah_waktunya_digest`: bandingkan jam WIB `HH:MM`. */
export function sudahWaktunyaDigest(
  jamSekarangWib: string,
  jamTargetWib: string,
): boolean {
  const s = jamSekarangWib.trim();
  const t = jamTargetWib.trim();
  if (!POLA_JAM_HHMM.test(s) || !POLA_JAM_HHMM.test(t)) return false;
  return s >= t;
}

/**
 * Cermin `format_pesan_morning_digest`: ringkasan pagi bebas PII.
 * Hanya memuat angka agregat per kategori dan maks 5 judul agenda sekolah umum.
 * Mengembalikan `null` jika seluruh angka 0 dan tidak ada agenda hari ini.
 */
export function formatPesanMorningDigest(
  hariIniWib: string,
  r: RingkasanDigestInput,
): string | null {
  const baris: string[] = [];
  if (r.tagihanTerlambat > 0) {
    baris.push(
      `• Tagihan siswa lewat jatuh tempo: ${r.tagihanTerlambat} kelompok`,
    );
  }
  if (r.tagihanHariIni > 0) {
    baris.push(
      `• Tagihan siswa jatuh tempo hari ini: ${r.tagihanHariIni} kelompok`,
    );
  }
  if (r.cicilanMendesak > 0) {
    baris.push(`• Cicilan pembelian mendesak: ${r.cicilanMendesak} jadwal`);
  }
  if (r.reimburseSiapBayar > 0) {
    baris.push(
      `• Reimbursement disetujui belum dibayar: ${r.reimburseSiapBayar} klaim`,
    );
  }
  if (r.reimburseMenunggu > 0) {
    baris.push(
      `• Reimbursement menunggu keputusan: ${r.reimburseMenunggu} klaim`,
    );
  }
  if (r.rencanaBelanja7Hari > 0) {
    baris.push(
      `• Rencana belanja inventaris (≤7 hari): ${r.rencanaBelanja7Hari} rencana`,
    );
  }
  if (r.pengingatHris > 0) {
    baris.push(`• Pengingat dokumen kepegawaian: ${r.pengingatHris} item`);
  }

  const agendaBersih = r.agendaHariIni
    .map((j) => j.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 5);

  if (baris.length === 0 && agendaBersih.length === 0) {
    return null;
  }

  const bagian: string[] = [
    `[Digest ${hariIniWib}] Ringkasan Pagi Radar Sekolah`,
  ];
  if (baris.length > 0) {
    bagian.push(baris.join("\n"));
  }
  if (agendaBersih.length > 0) {
    bagian.push(
      `Agenda hari ini:\n${agendaBersih.map((j) => `- ${j}`).join("\n")}`,
    );
  }
  bagian.push("Buka aplikasi untuk menindaklanjuti.");
  return bagian.join("\n\n");
}

export const RadarSettingsUpdateSchema = z
  .object({
    reimburseSlaHari: z.number().int().min(1).max(90),
    reimburseTungguHari: z.number().int().min(1).max(60),
    keuanganHMinus: z.number().int().min(1).max(60),
    inventarisHMinus: z.number().int().min(1).max(90),
    digestAktif: z.boolean(),
    digestJamWib: z
      .string()
      .trim()
      .refine((v) => POLA_JAM_HHMM.test(v), "Jam digest harus format HH:MM."),
    digestKanal: z.enum(DIGEST_KANAL),
    digestWaTujuan: z.string().trim().max(40).default(""),
  })
  .strict();

// Validasi Zod .strict().

const tanggalSchema = z
  .string()
  .trim()
  .refine((v) => tanggalValid(v), "Tanggal harus berformat YYYY-MM-DD valid.");

const jamOpsionalSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || POLA_JAM_HHMM.test(v),
    "Jam harus berformat HH:MM.",
  )
  .nullable()
  .optional();

export const KalenderQuerySchema = z
  .object({
    mode: z.enum(["ringkas", "kalender"]),
    tanggal_mulai: tanggalSchema.optional(),
    tanggal_selesai: tanggalSchema.optional(),
    kategori: z
      .enum(["Semua", "Kegiatan", "Keuangan", "Inventaris", "Akademik", "HRIS"])
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.mode === "kalender") {
      if (!val.tanggal_mulai || !val.tanggal_selesai) {
        ctx.addIssue({
          code: "custom",
          message: "Rentang tanggal mulai dan selesai wajib diisi.",
        });
        return;
      }
      if (val.tanggal_selesai < val.tanggal_mulai) {
        ctx.addIssue({
          code: "custom",
          message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
        });
        return;
      }
      const span = selisihHari(val.tanggal_mulai, val.tanggal_selesai) + 1;
      if (span > MAKS_RENTANG_HARI) {
        ctx.addIssue({
          code: "custom",
          message: `Rentang kalender maksimal ${MAKS_RENTANG_HARI} hari.`,
        });
      }
    }
  });

export const AgendaPersiapanInputSchema = z
  .object({
    id_persiapan: z.string().trim().min(1).max(100).optional(),
    id_agenda: z.string().trim().min(1).max(100).optional(),
    urutan: z.number().int().min(1).max(100).optional(),
    judul: z.string().trim().min(1).max(MAKS_JUDUL_AGENDA),
    target_tanggal: tanggalSchema,
    id_penanggung_jawab: z.string().trim().max(100).nullable().optional(),
    catatan: z.string().trim().max(MAKS_CATATAN_AGENDA).nullable().optional(),
  })
  .strict();

export const AgendaKegiatanSaveSchema = z
  .object({
    action: z.enum(["save", "cancel"]),
    id_agenda: z.string().trim().min(1).max(100).optional(),
    judul: z.string().trim().min(1).max(MAKS_JUDUL_AGENDA).optional(),
    kategori: z.enum(AGENDA_KATEGORI).optional(),
    tanggal_mulai: tanggalSchema.optional(),
    tanggal_selesai: tanggalSchema.optional(),
    jam_mulai: jamOpsionalSchema,
    jam_selesai: jamOpsionalSchema,
    prioritas: z.enum(AGENDA_PRIORITAS).optional(),
    ingatkan_hari: z.string().trim().max(40).optional(),
    id_penanggung_jawab: z.string().trim().max(100).nullable().optional(),
    id_unit: z.string().trim().max(100).nullable().optional(),
    id_rombel: z.string().trim().max(100).nullable().optional(),
    lokasi: z.string().trim().max(MAKS_LOKASI_AGENDA).nullable().optional(),
    catatan: z.string().trim().max(MAKS_CATATAN_AGENDA).nullable().optional(),
    pola_pengulangan: z.enum(POLA_PENGULANGAN).optional(),
    jumlah_pengulangan: z
      .number()
      .int()
      .min(1)
      .max(MAKS_PENGULANGAN_SERI)
      .optional(),
    persiapan: z.array(AgendaPersiapanInputSchema).max(30).optional(),
    alasan_batal: z.string().trim().max(MAKS_CATATAN_AGENDA).optional(),
  })
  .strict();

export const AgendaPersiapanActionSchema = z
  .object({
    action: z.enum(["save", "toggle", "delete"]),
    id_persiapan: z.string().trim().min(1).max(100).optional(),
    id_agenda: z.string().trim().min(1).max(100).optional(),
    urutan: z.number().int().min(1).max(100).optional(),
    judul: z.string().trim().min(1).max(MAKS_JUDUL_AGENDA).optional(),
    target_tanggal: tanggalSchema.optional(),
    id_penanggung_jawab: z.string().trim().max(100).nullable().optional(),
    catatan: z.string().trim().max(MAKS_CATATAN_AGENDA).nullable().optional(),
    selesai: z.boolean().optional(),
  })
  .strict();

export const InventoryRencanaBarisSchema = z
  .object({
    id_baris: z.string().trim().min(1).max(100).optional(),
    id_barang: z.string().trim().max(100).nullable().optional(),
    nama_barang: z.string().trim().min(1).max(150),
    satuan: z.string().trim().min(1).max(40),
    jumlah: z.number().int().min(1).max(1_000_000),
    estimasi_harga: z.number().int().min(0).max(1_000_000_000),
  })
  .strict();

export const InventoryRencanaActionSchema = z
  .object({
    action: z.enum(["save", "cancel", "link", "detail"]),
    id_rencana: z.string().trim().min(1).max(100).optional(),
    id_pengajuan: z.string().trim().min(1).max(100).optional(),
    judul: z.string().trim().min(1).max(MAKS_JUDUL_AGENDA).optional(),
    target_tanggal: tanggalSchema.optional(),
    prioritas: z.enum(AGENDA_PRIORITAS).optional(),
    sumber_dana: z.string().trim().max(120).nullable().optional(),
    catatan: z.string().trim().max(MAKS_CATATAN_AGENDA).nullable().optional(),
    alasan_batal: z.string().trim().max(MAKS_CATATAN_AGENDA).optional(),
    baris: z
      .array(InventoryRencanaBarisSchema)
      .min(1)
      .max(MAKS_BARIS_RENCANA)
      .optional(),
  })
  .strict();

// SQL agregator kembar, diuji harfiah dengan agenda_radar.rs.

export const SQL_RADAR_TAGIHAN_AGREGAT =
  "SELECT t.jatuh_tempo, t.id_jenis_tagihan, t.nama_tagihan, COUNT(*) AS jumlah_siswa, SUM((t.nominal - t.potongan) - COALESCE(al.dibayar, 0)) AS total_sisa FROM keu_tagihan t LEFT JOIN keu_tagihan_batal b ON b.id_tagihan = t.id_tagihan LEFT JOIN (SELECT a.id_tagihan, SUM(a.nominal) AS dibayar FROM keu_pembayaran_alokasi a LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = a.id_pembayaran WHERE pb.id_pembayaran IS NULL GROUP BY a.id_tagihan) al ON al.id_tagihan = t.id_tagihan WHERE b.id_tagihan IS NULL AND t.jatuh_tempo <= ?1 AND ((t.nominal - t.potongan) - COALESCE(al.dibayar, 0)) > 0 GROUP BY t.jatuh_tempo, t.id_jenis_tagihan, t.nama_tagihan ORDER BY t.jatuh_tempo ASC, t.nama_tagihan ASC LIMIT 200;";

export const SQL_RADAR_CICILAN =
  "SELECT j.id_jadwal, j.id_cicilan, c.id_pengajuan, COALESCE(p.nomor, c.id_cicilan) AS nomor_ref, COALESCE(p.keperluan, 'Cicilan Pembelian') AS keperluan, j.ke, j.jatuh_tempo, j.nominal FROM keu_cicilan_jadwal j JOIN keu_cicilan c ON c.id_cicilan = j.id_cicilan LEFT JOIN inventory_pengajuan p ON p.id_pengajuan = c.id_pengajuan WHERE c.diaktifkan_pada IS NOT NULL AND c.ditutup_pada IS NULL AND j.jatuh_tempo <= ?1 AND (SELECT COALESCE(SUM(j2.nominal), 0) FROM keu_cicilan_jadwal j2 WHERE j2.id_cicilan = j.id_cicilan AND j2.ke <= j.ke) > COALESCE((SELECT SUM(b.nominal + b.potongan) FROM keu_cicilan_bayar b LEFT JOIN keu_cicilan_bayar_batal bb ON bb.id_bayar = b.id_bayar WHERE b.id_cicilan = j.id_cicilan AND b.jenis = 'Bayar' AND bb.id_bayar IS NULL), 0) ORDER BY j.jatuh_tempo ASC, j.id_cicilan ASC LIMIT 200;";

export const SQL_RADAR_KASBON =
  "SELECT p.id_pinjaman, p.id_karyawan, COALESCE(m.nama, p.nama_karyawan) AS nama_karyawan, p.tanggal_pengajuan AS tanggal, p.pokok, p.cicilan, COALESCE(s.terbayar, 0) AS terbayar, (p.pokok - COALESCE(s.terbayar, 0)) AS sisa FROM keu_pinjaman p LEFT JOIN master_data m ON m.id_unik = p.id_karyawan LEFT JOIN (SELECT id_pinjaman, SUM(CASE WHEN jenis IN ('Angsuran Gaji', 'Pelunasan Tunai') THEN jumlah ELSE 0 END) AS terbayar FROM keu_pinjaman_mutasi GROUP BY id_pinjaman) s ON s.id_pinjaman = p.id_pinjaman WHERE p.status = 'Disetujui' AND (p.pokok - COALESCE(s.terbayar, 0)) > 0 ORDER BY p.tanggal_pengajuan ASC LIMIT 200;";

export const SQL_RADAR_INVENTARIS_RENCANA =
  "SELECT r.id_rencana, r.judul, r.target_tanggal, r.prioritas, r.sumber_dana, r.catatan, r.id_pengajuan, r.dibatalkan_pada, COUNT(b.id_baris) AS jumlah_item, COALESCE(SUM(b.jumlah * b.estimasi_harga), 0) AS estimasi_total FROM inventory_rencana_belanja r LEFT JOIN inventory_rencana_baris b ON b.id_rencana = r.id_rencana WHERE r.dibatalkan_pada IS NULL AND r.target_tanggal <= ?1 GROUP BY r.id_rencana, r.judul, r.target_tanggal, r.prioritas, r.sumber_dana, r.catatan, r.id_pengajuan, r.dibatalkan_pada ORDER BY r.target_tanggal ASC LIMIT 200;";

export const SQL_RADAR_INVENTARIS_PENGAJUAN =
  "SELECT p.id_pengajuan, p.nomor, p.keperluan, p.target_tanggal_butuh, p.disetujui_pada, p.ditolak_pada, p.dibatalkan_pada, p.ditutup_pada FROM inventory_pengajuan p WHERE p.ditolak_pada IS NULL AND p.dibatalkan_pada IS NULL AND p.ditutup_pada IS NULL AND COALESCE(p.target_tanggal_butuh, '') <> '' AND p.target_tanggal_butuh <= ?1 ORDER BY p.target_tanggal_butuh ASC LIMIT 200;";

export const SQL_RADAR_INVENTARIS_SERVIS =
  "SELECT s.id_servis, s.id_barang, COALESCE(b.nama_barang, s.id_barang) AS nama_barang, s.keluhan, s.tanggal_mulai, s.penyedia AS vendor FROM inventory_servis s LEFT JOIN inventory_barang b ON b.id_barang = s.id_barang WHERE s.tanggal_selesai IS NULL AND s.dibatalkan_pada IS NULL ORDER BY s.tanggal_mulai ASC LIMIT 100;";

export const SQL_RADAR_AGENDA =
  "SELECT a.id_agenda, a.id_seri, a.judul, a.kategori, a.tanggal_mulai, a.tanggal_selesai, a.jam_mulai, a.jam_selesai, a.prioritas, a.ingatkan_hari, a.id_penanggung_jawab, a.id_unit, a.id_rombel, a.lokasi, a.catatan, a.dibatalkan_pada, COALESCE(m.nama, '') AS nama_pj, COALESCE(u.nama_unit, '') AS nama_unit, COALESCE(r.nama_rombel, '') AS nama_rombel FROM agenda_kegiatan a LEFT JOIN master_data m ON m.id_unik = a.id_penanggung_jawab LEFT JOIN akademik_unit u ON u.id_unit = a.id_unit LEFT JOIN akademik_rombel r ON r.id_rombel = a.id_rombel WHERE a.tanggal_mulai <= ?2 AND a.tanggal_selesai >= ?1 ORDER BY a.tanggal_mulai ASC, COALESCE(a.jam_mulai, '99:99') ASC, a.id_agenda ASC LIMIT 300;";

export const SQL_RADAR_LIBUR =
  "SELECT id_libur, tanggal, nama_libur, jenis_libur, keterangan FROM tbl_hari_libur WHERE COALESCE(status_aktif, 1) = 1 AND tanggal BETWEEN ?1 AND ?2 ORDER BY tanggal ASC LIMIT 100;";

export const SQL_RADAR_PMB =
  "SELECT id_gelombang, nama AS nama_gelombang, tanggal_buka AS tanggal_mulai, tanggal_tutup AS tanggal_selesai, CASE WHEN is_aktif = 1 THEN 'Aktif' ELSE 'Terjadwal' END AS status FROM pmb_gelombang WHERE (tanggal_buka BETWEEN ?1 AND ?2) OR (tanggal_tutup BETWEEN ?1 AND ?2) ORDER BY tanggal_buka ASC LIMIT 50;";

export const SQL_RADAR_TAHUN_AJARAN =
  "SELECT id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif FROM akademik_tahun_ajaran WHERE (tanggal_mulai BETWEEN ?1 AND ?2) OR (tanggal_selesai BETWEEN ?1 AND ?2) ORDER BY tanggal_mulai ASC LIMIT 30;";
