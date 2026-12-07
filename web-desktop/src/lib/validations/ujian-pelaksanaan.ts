import { z } from "zod";
import JENIS_BAWAAN from "./jenis-nilai-bawaan.json";
import {
  HURUF_OPSI_PG,
  type MAKS_BYTE_GAMBAR_UJIAN,
  type MimeGambarUjian,
} from "./ujian-bank-soal";

/**
 * Validasi, helper waktu WIB, pengacakan deterministik, kebijakan remedial,
 * dan jembatan penamaan penilaian untuk Pelaksanaan Ujian (`ujian_jadwal`,
 * `ujian_peserta`, `ujian_jawaban`).
 *
 * Sumber kebenaran kanonik hidup di `web-desktop` dan disalin ke `web-public`
 * lewat `web-public/scripts/sync-shared-lib.ts`.
 */

export const STATUS_JADWAL_UJIAN = ["Draf", "Terbit", "Ditutup"] as const;
export type StatusJadwalUjian = (typeof STATUS_JADWAL_UJIAN)[number];

export const MODE_HASIL_UJIAN = [
  "sembunyikan",
  "skor_saja",
  "skor_pembahasan",
] as const;
export type ModeHasilUjian = (typeof MODE_HASIL_UJIAN)[number];

export const LABEL_MODE_HASIL_UJIAN: Record<ModeHasilUjian, string> = {
  sembunyikan: "Sembunyikan skor sementara",
  skor_saja: "Tampilkan skor saja setelah selesai",
  skor_pembahasan: "Tampilkan skor & pembahasan setelah ditutup",
};

export const STATUS_KOREKSI_PESERTA = [
  "Belum_Mulai",
  "Mengerjakan",
  "Menunggu_Uraian",
  "Selesai",
] as const;
export type StatusKoreksiPeserta = (typeof STATUS_KOREKSI_PESERTA)[number];

export const KEBIJAKAN_REMEDIAL = [
  "maks_kkm",
  "nilai_terbaik",
  "nilai_terakhir",
] as const;
export type KebijakanRemedial = (typeof KEBIJAKAN_REMEDIAL)[number];

export const LABEL_KEBIJAKAN_REMEDIAL: Record<KebijakanRemedial, string> = {
  maks_kkm: "Maksimal KKTP (nilai tidak melampaui KKTP)",
  nilai_terbaik: "Nilai Terbaik (ambil yang lebih tinggi)",
  nilai_terakhir: "Nilai Terakhir (timpa dengan skor remedial)",
};

export const MODE_KEAMANAN_UJIAN = ["standar", "ketat"] as const;
export type ModeKeamananUjian = (typeof MODE_KEAMANAN_UJIAN)[number];

export const LABEL_MODE_KEAMANAN_UJIAN: Record<ModeKeamananUjian, string> = {
  standar: "Standar (Latihan / PR)",
  ketat: "Ketat (Ujian Terawasi)",
};

export const AKSI_PELANGGARAN_UJIAN = [
  "peringatan",
  "kunci_pengawas",
  "auto_kumpul",
] as const;
export type AksiPelanggaranUjian = (typeof AKSI_PELANGGARAN_UJIAN)[number];

export const LABEL_AKSI_PELANGGARAN_UJIAN: Record<
  AksiPelanggaranUjian,
  string
> = {
  peringatan: "Peringatan saja",
  kunci_pengawas: "Kunci layar (tunggu buka kunci pengawas)",
  auto_kumpul: "Kumpulkan ujian otomatis",
};

export const BATAS_PELANGGARAN_MIN = 1;
export const BATAS_PELANGGARAN_MAKS = 20;

export const JENIS_PELANGGARAN_BERAT = [
  "pindah_tab",
  "hilang_fokus",
  "keluar_fullscreen",
  "split_screen",
  "akses_perangkat_lain",
] as const;

export const JENIS_PELANGGARAN_RINGAN = [
  "salin_tempel",
  "shortcut_terlarang",
  "multi_monitor",
  "multi_tab_browser",
  "manipulasi_tampilan",
] as const;

export const JENIS_PELANGGARAN_UJIAN = [
  ...JENIS_PELANGGARAN_BERAT,
  ...JENIS_PELANGGARAN_RINGAN,
] as const;
export type JenisPelanggaranUjian = (typeof JENIS_PELANGGARAN_UJIAN)[number];

export const JENIS_PELANGGARAN_CLIENT = [
  "pindah_tab",
  "hilang_fokus",
  "keluar_fullscreen",
  "split_screen",
  "salin_tempel",
  "shortcut_terlarang",
  "multi_monitor",
  "multi_tab_browser",
  "manipulasi_tampilan",
] as const;
export type JenisPelanggaranClient = (typeof JENIS_PELANGGARAN_CLIENT)[number];

export const TINGKAT_PELANGGARAN_UJIAN = ["ringan", "berat"] as const;
export type TingkatPelanggaranUjian =
  (typeof TINGKAT_PELANGGARAN_UJIAN)[number];

export const LABEL_JENIS_PELANGGARAN: Record<JenisPelanggaranUjian, string> = {
  pindah_tab: "Berpindah tab atau aplikasi",
  hilang_fokus: "Jendela ujian kehilangan fokus",
  keluar_fullscreen: "Keluar dari mode layar penuh",
  split_screen: "Menggunakan layar terbagi (split-screen) atau jendela kecil",
  akses_perangkat_lain: "Percobaan akses dari perangkat lain",
  salin_tempel: "Percobaan salin, tempel, atau klik kanan",
  shortcut_terlarang: "Menekan pintasan terlarang (DevTools / Print / Simpan)",
  multi_monitor: "Terdeteksi layar atau monitor tambahan",
  multi_tab_browser: "Membuka ruang ujian di lebih dari satu tab",
  manipulasi_tampilan: "Percobaan memanipulasi watermark atau tampilan soal",
};

export const MODE_BUKA_KUNCI_UJIAN = ["reset_nol", "satu_kesempatan"] as const;
export type ModeBukaKunciUjian = (typeof MODE_BUKA_KUNCI_UJIAN)[number];

export const LABEL_MODE_BUKA_KUNCI_UJIAN: Record<ModeBukaKunciUjian, string> = {
  reset_nol: "Buka kunci & reset hitungan ke 0",
  satu_kesempatan: "Buka kunci & beri 1 kesempatan terakhir",
};

export interface KonfigurasiKeamananUjian {
  modeKeamanan: ModeKeamananUjian;
  batasPelanggaran: number;
  aksiPelanggaran: AksiPelanggaranUjian;
  wajibFullscreen: boolean;
  kunciPerangkat: boolean;
  blokirSalinTempel: boolean;
  watermarkLayar: boolean;
}

export const PRESET_KEAMANAN_UJIAN: Record<
  ModeKeamananUjian,
  KonfigurasiKeamananUjian
> = {
  standar: {
    modeKeamanan: "standar",
    batasPelanggaran: 5,
    aksiPelanggaran: "peringatan",
    wajibFullscreen: false,
    kunciPerangkat: false,
    blokirSalinTempel: false,
    watermarkLayar: false,
  },
  ketat: {
    modeKeamanan: "ketat",
    batasPelanggaran: 3,
    aksiPelanggaran: "kunci_pengawas",
    wajibFullscreen: true,
    kunciPerangkat: true,
    blokirSalinTempel: true,
    watermarkLayar: true,
  },
};

export const PRESET_KEAMANAN_BAWAAN_FORM: KonfigurasiKeamananUjian =
  PRESET_KEAMANAN_UJIAN.ketat;

const SET_PELANGGARAN_BERAT = new Set<string>(JENIS_PELANGGARAN_BERAT);

export function tingkatPelanggaranUjian(
  jenis: JenisPelanggaranUjian,
): TingkatPelanggaranUjian {
  return SET_PELANGGARAN_BERAT.has(jenis) ? "berat" : "ringan";
}

export function adalahPelanggaranBerat(jenis: JenisPelanggaranUjian): boolean {
  return SET_PELANGGARAN_BERAT.has(jenis);
}

const PRIORITAS_PELANGGARAN: Record<JenisPelanggaranUjian, number> = {
  split_screen: 100,
  pindah_tab: 90,
  keluar_fullscreen: 80,
  hilang_fokus: 70,
  akses_perangkat_lain: 60,
  manipulasi_tampilan: 50,
  multi_tab_browser: 40,
  multi_monitor: 30,
  shortcut_terlarang: 20,
  salin_tempel: 10,
};

/** Urutan prioritas deduplikasi 2,5 detik sesuai K-2.C (`split_screen` > `pindah_tab` > `keluar_fullscreen` > `hilang_fokus`). */
export function prioritasPelanggaranBerat(
  jenis: JenisPelanggaranUjian,
): number {
  return PRIORITAS_PELANGGARAN[jenis];
}

const PERINGKAT_AKSI_PELANGGARAN: Record<AksiPelanggaranUjian, number> = {
  peringatan: 0,
  kunci_pengawas: 1,
  auto_kumpul: 2,
};

/**
 * Keputusan D-3: setelah ujian berstatus `Terbit` dan minimal 1 peserta mulai,
 * guru hanya boleh melonggarkan pengaturan keamanan, bukan memperketat.
 */
export function validasiPelonggaranKeamananUjian(
  lama: KonfigurasiKeamananUjian,
  baru: KonfigurasiKeamananUjian,
): { ok: true } | { ok: false; error: string } {
  if (lama.modeKeamanan === "standar" && baru.modeKeamanan === "ketat") {
    return {
      ok: false,
      error:
        "Mode keamanan tidak dapat diperketat dari Standar ke Ketat setelah ujian dimulai peserta.",
    };
  }
  if (baru.batasPelanggaran < lama.batasPelanggaran) {
    return {
      ok: false,
      error: `Batas pelanggaran tidak boleh diturunkan di bawah ${lama.batasPelanggaran} setelah ujian dimulai peserta.`,
    };
  }
  if (
    PERINGKAT_AKSI_PELANGGARAN[baru.aksiPelanggaran] >
    PERINGKAT_AKSI_PELANGGARAN[lama.aksiPelanggaran]
  ) {
    return {
      ok: false,
      error:
        "Aksi pelanggaran tidak dapat diperketat setelah ujian dimulai peserta.",
    };
  }
  const sakelar: Array<[keyof KonfigurasiKeamananUjian, string]> = [
    ["wajibFullscreen", "Wajib layar penuh"],
    ["kunciPerangkat", "Kunci 1 perangkat"],
    ["blokirSalinTempel", "Blokir salin-tempel"],
    ["watermarkLayar", "Watermark layar"],
  ];
  for (const [kunci, label] of sakelar) {
    if (!lama[kunci] && baru[kunci]) {
      return {
        ok: false,
        error: `${label} tidak dapat diaktifkan setelah ujian dimulai peserta.`,
      };
    }
  }
  return { ok: true };
}

export const AWALAN_ID_PENILAIAN_UJIAN = "pnl-ujn-";
export const AWALAN_ID_NILAI_UJIAN = "ns-ujn-";
export const AWALAN_CATATAN_UJIAN_ONLINE = "[Ujian Online]";

const JENIS_WARISAN_BUATAN = "Tugas";
const MAKS_KUOTA_BOBOT_JENIS = 100;
const POLA_TANGGAL_ISO = /^\d{4}-\d{2}-\d{2}$/;
const POLA_WAKTU_WIB_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const POLA_ID_GAMBAR = /^[0-9a-f]{32}$/;
const ALFABET_TOKEN_RUANG = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function idPenilaianUjian(idJadwal: string): string {
  return `${AWALAN_ID_PENILAIAN_UJIAN}${idJadwal}`;
}

export function idPesertaUjian(idJadwal: string, idSiswa: string): string {
  return `ups-${idJadwal}-${idSiswa}`;
}

export function idJawabanUjian(idPeserta: string, idButir: string): string {
  return `ujw-${idPeserta}-${idButir}`;
}

export function idNilaiSiswaUjian(
  idJadwalEfektif: string,
  idSiswa: string,
): string {
  return `${AWALAN_ID_NILAI_UJIAN}${idJadwalEfektif}-${idSiswa}`;
}

export function adalahPenilaianUjianOnline(
  idPenilaian: string,
  catatan?: string | null,
): boolean {
  return (
    idPenilaian.startsWith(AWALAN_ID_PENILAIAN_UJIAN) ||
    (catatan ?? "").trim().startsWith(AWALAN_CATATAN_UJIAN_ONLINE)
  );
}

/** Cermin `jenisWarisan` di `nilai-akhir.ts` tanpa menarik dependensi admin. */
export function jenisWarisanUjian(idJenis: string): string {
  return (
    JENIS_BAWAAN.find((item) => item.id_jenis === idJenis)?.nama ??
    JENIS_WARISAN_BUATAN
  );
}

/** Cermin `validateBobotPenilaian` di `nilai-akhir.ts`. */
export function validateBobotPenilaianUjian(
  bobot: number,
  terpakaiLain: number,
  bobotLama: number | null = null,
): { ok: true; value: number } | { ok: false; error: string } {
  if (!Number.isInteger(bobot) || bobot < 1 || bobot > MAKS_KUOTA_BOBOT_JENIS) {
    return {
      ok: false,
      error: "Bobot penilaian harus bilangan bulat 1% sampai 100%.",
    };
  }
  const total = terpakaiLain + bobot;
  const memperkecilWarisan = bobotLama !== null && bobot <= bobotLama;
  if (total > MAKS_KUOTA_BOBOT_JENIS && !memperkecilWarisan) {
    const sisa = Math.max(
      0,
      MAKS_KUOTA_BOBOT_JENIS - Math.max(0, terpakaiLain),
    );
    return {
      ok: false,
      error:
        sisa === 0
          ? "Kuota bobot untuk jenis penilaian ini sudah penuh (100%). Kurangi atau ubah bobot penilaian lain lebih dulu."
          : `Total bobot melebihi 100% (terpakai ${terpakaiLain}%, sisa ${sisa}%). Kurangi bobot menjadi maksimal ${sisa}%.`,
    };
  }
  return { ok: true, value: bobot };
}

export function hitungSkorSetelahRemedial(
  skorAwal: number | null,
  skorRemedial: number,
  kkm: number,
  nilaiMaks: number,
  kebijakan: KebijakanRemedial,
): number {
  const maks = Math.max(1, nilaiMaks);
  const remedialTerbatas = Math.max(0, Math.min(maks, skorRemedial));
  const awalTerbatas =
    skorAwal === null ? null : Math.max(0, Math.min(maks, skorAwal));

  let hasil: number;
  if (kebijakan === "maks_kkm") {
    if (awalTerbatas !== null && awalTerbatas >= kkm) {
      hasil = awalTerbatas;
    } else {
      const terbaik = Math.max(awalTerbatas ?? 0, remedialTerbatas);
      hasil = Math.min(terbaik, kkm);
    }
  } else if (kebijakan === "nilai_terbaik") {
    hasil =
      awalTerbatas === null
        ? remedialTerbatas
        : Math.max(awalTerbatas, remedialTerbatas);
  } else {
    hasil = remedialTerbatas;
  }

  return Math.round(hasil * 100) / 100;
}

export function buatTokenRuang(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hasil = "";
  for (const byte of bytes) {
    hasil += ALFABET_TOKEN_RUANG[byte % ALFABET_TOKEN_RUANG.length] ?? "A";
  }
  return hasil;
}

export function normalisasiTokenRuang(
  raw: string | null | undefined,
): string | null {
  const bersih = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return bersih.length === 6 ? bersih : null;
}

// ── Konversi Waktu WIB <-> UTC SQLite (Bebas Zona Waktu OS) ──────────────────

const OFFSET_WIB_MS = 7 * 60 * 60 * 1000;

function parseKomponenWaktu(teks: string): {
  tahun: number;
  bulan: number;
  hari: number;
  jam: number;
  menit: number;
  detik: number;
} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    teks.trim(),
  );
  if (!m) return null;
  const tahun = Number(m[1]);
  const bulan = Number(m[2]);
  const hari = Number(m[3]);
  const jam = Number(m[4]);
  const menit = Number(m[5]);
  const detik = Number(m[6] ?? "0");
  if (
    bulan < 1 ||
    bulan > 12 ||
    hari < 1 ||
    hari > 31 ||
    jam > 23 ||
    menit > 59 ||
    detik > 59
  ) {
    return null;
  }
  const cek = new Date(Date.UTC(tahun, bulan - 1, hari, jam, menit, detik));
  if (
    cek.getUTCFullYear() !== tahun ||
    cek.getUTCMonth() + 1 !== bulan ||
    cek.getUTCDate() !== hari
  ) {
    return null;
  }
  return { tahun, bulan, hari, jam, menit, detik };
}

function formatUtcDateKeSqlite(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function wibInputKeUtcSqlite(wib: string): string | null {
  const p = parseKomponenWaktu(wib);
  if (!p) return null;
  const utcMs =
    Date.UTC(p.tahun, p.bulan - 1, p.hari, p.jam, p.menit, p.detik) -
    OFFSET_WIB_MS;
  return formatUtcDateKeSqlite(new Date(utcMs));
}

export function utcSqliteKeWibInput(utc: string): string {
  const p = parseKomponenWaktu(utc);
  if (!p) return "";
  const wibMs =
    Date.UTC(p.tahun, p.bulan - 1, p.hari, p.jam, p.menit, p.detik) +
    OFFSET_WIB_MS;
  const d = new Date(wibMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const NAMA_BULAN_SINGKAT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agt",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

export function formatWaktuWib(utc: string): string {
  const p = parseKomponenWaktu(utc);
  if (!p) return utc;
  const wibMs =
    Date.UTC(p.tahun, p.bulan - 1, p.hari, p.jam, p.menit, p.detik) +
    OFFSET_WIB_MS;
  const d = new Date(wibMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  const bulan = NAMA_BULAN_SINGKAT[d.getUTCMonth()] ?? "";
  return `${pad(d.getUTCDate())} ${bulan} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
}

export function selisihDetikUtc(dariUtc: string, sampaiUtc: string): number {
  const a = parseKomponenWaktu(dariUtc);
  const b = parseKomponenWaktu(sampaiUtc);
  if (!a || !b) return 0;
  const msA = Date.UTC(a.tahun, a.bulan - 1, a.hari, a.jam, a.menit, a.detik);
  const msB = Date.UTC(b.tahun, b.bulan - 1, b.hari, b.jam, b.menit, b.detik);
  return Math.max(0, Math.floor((msB - msA) / 1000));
}

export function hariIniWibIso(now: Date = new Date()): string {
  const d = new Date(now.getTime() + OFFSET_WIB_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// ── Pengacakan Deterministik Berbasis SHA-256 ────────────────────────────────

async function sha256HexString(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function acakUrutanDeterministik<T>(
  items: readonly T[],
  seed: string,
  getKey: (item: T) => string,
): Promise<T[]> {
  if (items.length <= 1) return [...items];
  const berBobot = await Promise.all(
    items.map(async (item) => ({
      item,
      kunci: getKey(item),
      hash: await sha256HexString(`${seed}:${getKey(item)}`),
    })),
  );
  berBobot.sort((a, b) => {
    if (a.hash < b.hash) return -1;
    if (a.hash > b.hash) return 1;
    return a.kunci.localeCompare(b.kunci);
  });
  return berBobot.map((x) => x.item);
}

// ── Skema Zod Strict (.strict()) ─────────────────────────────────────────────

const skemaWaktuWib = z
  .string()
  .trim()
  .regex(POLA_WAKTU_WIB_INPUT, "Format waktu wajib YYYY-MM-DDTHH:MM.")
  .refine((v) => wibInputKeUtcSqlite(v) !== null, {
    message: "Tanggal atau jam tidak valid.",
  });

const skemaTokenOpsional = z.string().trim().max(12).nullable().optional();

const bidangKeamananJadwalOpsional = {
  modeKeamanan: z.enum(MODE_KEAMANAN_UJIAN).optional(),
  batasPelanggaran: z
    .number()
    .int("Batas pelanggaran harus bilangan bulat.")
    .min(
      BATAS_PELANGGARAN_MIN,
      `Batas pelanggaran minimal ${BATAS_PELANGGARAN_MIN}.`,
    )
    .max(
      BATAS_PELANGGARAN_MAKS,
      `Batas pelanggaran maksimal ${BATAS_PELANGGARAN_MAKS}.`,
    )
    .optional(),
  aksiPelanggaran: z.enum(AKSI_PELANGGARAN_UJIAN).optional(),
  wajibFullscreen: z.boolean().optional(),
  kunciPerangkat: z.boolean().optional(),
  blokirSalinTempel: z.boolean().optional(),
  watermarkLayar: z.boolean().optional(),
};

export const skemaBuatJadwalUjian = z
  .object({
    idPaket: z.string().trim().min(1, "Paket soal wajib dipilih.").max(80),
    rombelIds: z
      .array(z.string().trim().min(1).max(80))
      .min(1, "Pilih minimal satu rombel.")
      .max(40, "Maksimal 40 rombel sekaligus.")
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Daftar rombel mengandung duplikat.",
      }),
    idJenis: z.string().trim().min(1, "Jenis penilaian wajib dipilih.").max(80),
    namaPenilaian: z
      .string()
      .trim()
      .min(2, "Nama penilaian minimal 2 karakter.")
      .max(120, "Nama penilaian maksimal 120 karakter."),
    tanggalNilai: z
      .string()
      .trim()
      .regex(POLA_TANGGAL_ISO, "Tanggal buku nilai harus format YYYY-MM-DD."),
    bobotPenilaian: z
      .number()
      .int("Bobot penilaian harus bilangan bulat.")
      .min(1, "Bobot penilaian minimal 1%.")
      .max(100, "Bobot penilaian maksimal 100%."),
    mulaiWib: skemaWaktuWib,
    selesaiWib: skemaWaktuWib,
    durasiMenit: z
      .number()
      .int("Durasi harus bilangan bulat menit.")
      .min(1, "Durasi minimal 1 menit.")
      .max(600, "Durasi maksimal 600 menit."),
    nilaiMaks: z
      .number()
      .int("Nilai maksimum harus bilangan bulat.")
      .min(1, "Nilai maksimum minimal 1.")
      .max(1000, "Nilai maksimum maksimal 1000."),
    kkm: z
      .number()
      .int("KKTP harus bilangan bulat.")
      .min(0, "KKTP minimal 0.")
      .max(100, "KKTP maksimal 100."),
    acakSoal: z.boolean(),
    acakOpsi: z.boolean(),
    pakaiToken: z.boolean(),
    tokenRuang: skemaTokenOpsional,
    modeHasil: z.enum(MODE_HASIL_UJIAN),
    terbitkanLangsung: z.boolean().default(false),
    ...bidangKeamananJadwalOpsional,
  })
  .strict()
  .superRefine((data, ctx) => {
    const mulaiUtc = wibInputKeUtcSqlite(data.mulaiWib);
    const selesaiUtc = wibInputKeUtcSqlite(data.selesaiWib);
    if (mulaiUtc && selesaiUtc && selesaiUtc <= mulaiUtc) {
      ctx.addIssue({
        code: "custom",
        message: "Waktu selesai ujian harus lebih akhir dari waktu mulai.",
        path: ["selesaiWib"],
      });
    }
    if (
      data.pakaiToken &&
      data.tokenRuang &&
      !normalisasiTokenRuang(data.tokenRuang)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Token ruang harus 6 karakter huruf/angka.",
        path: ["tokenRuang"],
      });
    }
  });

export const skemaBuatRemedialUjian = z
  .object({
    idJadwalInduk: z
      .string()
      .trim()
      .min(1, "Jadwal induk wajib dipilih.")
      .max(80),
    idPaket: z
      .string()
      .trim()
      .min(1, "Paket soal remedial wajib dipilih.")
      .max(80),
    kebijakanRemedial: z.enum(KEBIJAKAN_REMEDIAL),
    namaPenilaian: z
      .string()
      .trim()
      .min(2, "Nama remedial minimal 2 karakter.")
      .max(120, "Nama remedial maksimal 120 karakter.")
      .optional(),
    mulaiWib: skemaWaktuWib,
    selesaiWib: skemaWaktuWib,
    durasiMenit: z
      .number()
      .int("Durasi harus bilangan bulat menit.")
      .min(1, "Durasi minimal 1 menit.")
      .max(600, "Durasi maksimal 600 menit."),
    acakSoal: z.boolean(),
    acakOpsi: z.boolean(),
    pakaiToken: z.boolean(),
    tokenRuang: skemaTokenOpsional,
    modeHasil: z.enum(MODE_HASIL_UJIAN),
    terbitkanLangsung: z.boolean().default(false),
    ...bidangKeamananJadwalOpsional,
  })
  .strict()
  .superRefine((data, ctx) => {
    const mulaiUtc = wibInputKeUtcSqlite(data.mulaiWib);
    const selesaiUtc = wibInputKeUtcSqlite(data.selesaiWib);
    if (mulaiUtc && selesaiUtc && selesaiUtc <= mulaiUtc) {
      ctx.addIssue({
        code: "custom",
        message: "Waktu selesai remedial harus lebih akhir dari waktu mulai.",
        path: ["selesaiWib"],
      });
    }
    if (
      data.pakaiToken &&
      data.tokenRuang &&
      !normalisasiTokenRuang(data.tokenRuang)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Token ruang harus 6 karakter huruf/angka.",
        path: ["tokenRuang"],
      });
    }
  });

export const skemaUbahJadwalUjian = z
  .object({
    namaPenilaian: z.string().trim().min(2).max(120).optional(),
    tanggalNilai: z.string().trim().regex(POLA_TANGGAL_ISO).optional(),
    idJenis: z.string().trim().min(1).max(80).optional(),
    bobotPenilaian: z.number().int().min(1).max(100).optional(),
    mulaiWib: skemaWaktuWib.optional(),
    selesaiWib: skemaWaktuWib.optional(),
    durasiMenit: z.number().int().min(1).max(600).optional(),
    nilaiMaks: z.number().int().min(1).max(1000).optional(),
    kkm: z.number().int().min(0).max(100).optional(),
    acakSoal: z.boolean().optional(),
    acakOpsi: z.boolean().optional(),
    pakaiToken: z.boolean().optional(),
    tokenRuang: skemaTokenOpsional,
    acakUlangToken: z.boolean().optional(),
    modeHasil: z.enum(MODE_HASIL_UJIAN).optional(),
    status: z.enum(["Terbit", "Ditutup"]).optional(),
    ...bidangKeamananJadwalOpsional,
  })
  .strict();

export const skemaMulaiUjianSiswa = z
  .object({
    tokenRuang: z.string().trim().max(12).nullable().optional(),
  })
  .strict();

const skemaItemJawabanSiswa = z
  .object({
    idButir: z.string().trim().min(1).max(80),
    pilihanPg: z.enum(HURUF_OPSI_PG).nullable().optional(),
    jawabanTeks: z
      .string()
      .max(15_000, "Jawaban terlalu panjang.")
      .nullable()
      .optional(),
    idGambarJawaban: z
      .string()
      .regex(POLA_ID_GAMBAR, "ID gambar tidak valid.")
      .nullable()
      .optional(),
  })
  .strict();

export const skemaSimpanJawabanSiswa = z
  .object({
    items: z
      .array(skemaItemJawabanSiswa)
      .max(100, "Maksimal 100 butir dalam satu pengiriman."),
    tambahPindahTab: z.number().int().min(0).max(50).optional(),
  })
  .strict();

export const skemaUnggahGambarJawaban = z
  .object({
    idButir: z.string().trim().min(1, "ID butir wajib diisi.").max(80),
    dataUrl: z.string().min(10, "Berkas gambar tidak valid.").max(700_000),
  })
  .strict();

export const skemaKumpulUjianSiswa = z
  .object({
    tambahPindahTab: z.number().int().min(0).max(50).optional(),
  })
  .strict();

export const skemaCatatPelanggaranSiswa = z
  .object({
    jenis: z.enum(JENIS_PELANGGARAN_CLIENT),
    detail: z
      .string()
      .trim()
      .max(300, "Detail maksimal 300 karakter.")
      .nullable()
      .optional(),
  })
  .strict();

export const skemaBukaKunciPeserta = z
  .object({
    idPeserta: z.string().trim().min(1, "ID peserta wajib diisi.").max(120),
    mode: z.enum(MODE_BUKA_KUNCI_UJIAN),
  })
  .strict();

export const skemaAksiPesertaPengawas = z
  .object({
    idPeserta: z.string().trim().min(1, "ID peserta wajib diisi.").max(120),
  })
  .strict();

export const skemaNilaiKoreksiButir = z
  .object({
    idPeserta: z.string().trim().min(1).max(120),
    idButir: z.string().trim().min(1).max(80),
    skorPoin: z
      .number()
      .finite("Skor harus berupa angka valid.")
      .min(0, "Skor tidak boleh negatif.")
      .max(1000, "Skor melebihi batas."),
    catatanGuru: z
      .string()
      .trim()
      .max(500, "Catatan maksimal 500 karakter.")
      .nullable()
      .optional(),
  })
  .strict();

export const skemaRalatButirUjian = z
  .object({
    idButir: z.string().trim().min(1).max(80),
    isAnulir: z.boolean().optional(),
    kunciPg: z
      .object({
        jawaban: z.enum(HURUF_OPSI_PG),
      })
      .strict()
      .optional(),
    kunciIsianAngka: z
      .object({
        nilai: z.number().finite(),
        toleransi: z.number().finite().min(0).max(1_000_000),
        izinkanPecahan: z.boolean(),
        wajibPecahanSederhana: z.boolean().optional(),
        satuan: z.string().trim().max(24).nullable().optional(),
      })
      .strict()
      .optional(),
    kunciIsianSingkat: z
      .object({
        jawabanBenar: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
        pekaHurufBesar: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type BuatJadwalUjianInput = z.infer<typeof skemaBuatJadwalUjian>;
export type BuatRemedialUjianInput = z.infer<typeof skemaBuatRemedialUjian>;
export type UbahJadwalUjianInput = z.infer<typeof skemaUbahJadwalUjian>;
export type SimpanJawabanSiswaInput = z.infer<typeof skemaSimpanJawabanSiswa>;
export type NilaiKoreksiButirInput = z.infer<typeof skemaNilaiKoreksiButir>;
export type RalatButirUjianInput = z.infer<typeof skemaRalatButirUjian>;
export type CatatPelanggaranSiswaInput = z.infer<
  typeof skemaCatatPelanggaranSiswa
>;
export type BukaKunciPesertaInput = z.infer<typeof skemaBukaKunciPeserta>;
export type AksiPesertaPengawasInput = z.infer<typeof skemaAksiPesertaPengawas>;
export type BatasGambarUjian = {
  maksByte: typeof MAKS_BYTE_GAMBAR_UJIAN;
  mimeDiizinkan: readonly MimeGambarUjian[];
};
