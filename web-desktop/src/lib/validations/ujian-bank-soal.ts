import { z } from "zod";

/**
 * Validasi, parser angka Indonesia, mesin hitung skor murni, dan validasi
 * gambar untuk Bank Soal & Ujian (`ujian_paket`, `ujian_butir`, `ujian_gambar`).
 *
 * Berkas ini hidup di `web-desktop` sebagai sumber kebenaran kanonik dan
 * disalin ke `web-public` lewat `web-public/scripts/sync-shared-lib.ts`.
 */

export const TIPE_BUTIR_UJIAN = [
  "pg",
  "isian_angka",
  "isian_singkat",
  "uraian",
] as const;

export type TipeButirUjian = (typeof TIPE_BUTIR_UJIAN)[number];

export const LABEL_TIPE_BUTIR: Record<TipeButirUjian, string> = {
  pg: "Pilihan Ganda",
  isian_angka: "Isian Angka",
  isian_singkat: "Isian Singkat",
  uraian: "Uraian / Esai",
};

export const HURUF_OPSI_PG = ["A", "B", "C", "D", "E"] as const;
export type HurufOpsiPg = (typeof HURUF_OPSI_PG)[number];

export const MAKS_BYTE_GAMBAR_UJIAN = 409_600; // 400 KB
export const MAKS_BYTE_FOTO_JAWABAN_UJIAN = 307_200; // 300 KB
export const MIME_GAMBAR_UJIAN = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type MimeGambarUjian = (typeof MIME_GAMBAR_UJIAN)[number];

const POLA_ID_GAMBAR = /^[0-9a-f]{32}$/;
const POLA_DATA_URL_GAMBAR =
  /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]*={0,2})$/;

export function idGambarUjianSah(nilai: unknown): nilai is string {
  return typeof nilai === "string" && POLA_ID_GAMBAR.test(nilai);
}

export const MAKS_BYTE_VIDEO_UJIAN = 10 * 1024 * 1024; // 10 MB
export const UKURAN_POTONGAN_VIDEO_UJIAN = 1024 * 1024; // 1 MB
export const MAKS_POTONGAN_VIDEO_UJIAN = 10;
export const MIME_VIDEO_UJIAN = ["video/mp4", "video/webm"] as const;

export type MimeVideoUjian = (typeof MIME_VIDEO_UJIAN)[number];

const POLA_ID_VIDEO = /^[0-9a-f]{32}$/;

export function idVideoUjianSah(nilai: unknown): nilai is string {
  return typeof nilai === "string" && POLA_ID_VIDEO.test(nilai);
}

export function tandaTanganVideoUjianCocok(
  mimeType: MimeVideoUjian,
  awal: Uint8Array,
): boolean {
  if (mimeType === "video/mp4") {
    if (awal.length < 12) return false;
    const boxSize =
      ((awal[0] ?? 0) << 24) |
      ((awal[1] ?? 0) << 16) |
      ((awal[2] ?? 0) << 8) |
      (awal[3] ?? 0);
    const ukuranU32 = boxSize >>> 0;
    const tipe = String.fromCharCode(
      awal[4] ?? 0,
      awal[5] ?? 0,
      awal[6] ?? 0,
      awal[7] ?? 0,
    );
    return tipe === "ftyp" && (ukuranU32 >= 8 || ukuranU32 === 1);
  }
  return (
    awal.length >= 4 &&
    awal[0] === 0x1a &&
    awal[1] === 0x45 &&
    awal[2] === 0xdf &&
    awal[3] === 0xa3
  );
}

export type HasilRangeByteVideo =
  | { jenis: "penuh" }
  | { jenis: "parsial"; awal: number; akhir: number }
  | { jenis: "tidak_sah" };

export function uraiRangeByteVideo(
  headerRange: string | null | undefined,
  totalByte: number,
  maksJendelaTerbuka = 2 * UKURAN_POTONGAN_VIDEO_UJIAN,
): HasilRangeByteVideo {
  if (!headerRange || !headerRange.trim()) {
    return { jenis: "penuh" };
  }
  if (!Number.isInteger(totalByte) || totalByte <= 0) {
    return { jenis: "tidak_sah" };
  }
  const rapi = headerRange.trim();
  if (!rapi.toLowerCase().startsWith("bytes=") || rapi.includes(",")) {
    return { jenis: "tidak_sah" };
  }
  const spec = rapi.slice(6).trim();
  const cocok = /^(\d*)-(\d*)$/.exec(spec);
  if (!cocok) {
    return { jenis: "tidak_sah" };
  }
  const awalStr = cocok[1] ?? "";
  const akhirStr = cocok[2] ?? "";
  if (!awalStr && !akhirStr) {
    return { jenis: "tidak_sah" };
  }

  let awal: number;
  let akhir: number;
  if (!awalStr) {
    const suffix = Number(akhirStr);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return { jenis: "tidak_sah" };
    }
    awal = Math.max(0, totalByte - suffix);
    akhir = totalByte - 1;
  } else {
    awal = Number(awalStr);
    if (!Number.isSafeInteger(awal) || awal < 0 || awal >= totalByte) {
      return { jenis: "tidak_sah" };
    }
    if (!akhirStr) {
      const jendela = Math.max(1, maksJendelaTerbuka);
      akhir = Math.min(totalByte - 1, awal + jendela - 1);
    } else {
      akhir = Number(akhirStr);
      if (!Number.isSafeInteger(akhir) || akhir < awal) {
        return { jenis: "tidak_sah" };
      }
      if (akhir >= totalByte) {
        akhir = totalByte - 1;
      }
    }
  }

  if (awal < 0 || akhir < awal || akhir >= totalByte) {
    return { jenis: "tidak_sah" };
  }
  return { jenis: "parsial", awal, akhir };
}

export type HasilUraiGambarUjian =
  | {
      ok: true;
      mimeType: MimeGambarUjian;
      base64: string;
      ukuranByte: number;
    }
  | { ok: false; pesan: string };

export function ukuranBase64Gambar(base64: string): number {
  if (base64.length % 4 !== 0) return -1;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

export function tandaTanganGambarUjianCocok(
  mimeType: MimeGambarUjian,
  awal: Uint8Array,
): boolean {
  if (mimeType === "image/jpeg") {
    return awal[0] === 0xff && awal[1] === 0xd8 && awal[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      awal[0] === 0x89 &&
      awal[1] === 0x50 &&
      awal[2] === 0x4e &&
      awal[3] === 0x47
    );
  }
  const ascii = (dari: number, sampai: number) =>
    String.fromCharCode(...awal.slice(dari, sampai));
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
}

export function uraiGambarUjian(
  dataUrl: unknown,
  dekodeAwal: (base64: string) => Uint8Array,
  maksByte: number = MAKS_BYTE_GAMBAR_UJIAN,
): HasilUraiGambarUjian {
  const cocok = POLA_DATA_URL_GAMBAR.exec(String(dataUrl ?? "").trim());
  if (!cocok) {
    return { ok: false, pesan: "Berkas gambar tidak terbaca." };
  }
  const [, mimeMentah, base64] = cocok;
  const mimeType = MIME_GAMBAR_UJIAN.find((m) => m === mimeMentah);
  if (!mimeType) {
    return {
      ok: false,
      pesan: "Gambar harus berformat JPG, PNG, atau WEBP.",
    };
  }
  const ukuranByte = ukuranBase64Gambar(base64);
  if (ukuranByte <= 0) {
    return { ok: false, pesan: "Berkas gambar tidak valid." };
  }
  if (ukuranByte > maksByte) {
    return {
      ok: false,
      pesan: `Ukuran gambar melebihi batas ${Math.round(maksByte / 1024)} KB setelah dikompres. Pilih gambar lain.`,
    };
  }
  if (!tandaTanganGambarUjianCocok(mimeType, dekodeAwal(base64.slice(0, 16)))) {
    return {
      ok: false,
      pesan: "Isi berkas gambar tidak sesuai dengan format yang dinyatakan.",
    };
  }
  return { ok: true, mimeType, base64, ukuranByte };
}

// ── Parser Angka & Pecahan Indonesia ─────────────────────────────────────────

export interface HasilUraiAngka {
  ok: true;
  /** Nilai numerik utama yang paling kanonik. */
  nilai: number;
  /**
   * Semua interpretasi numerik yang sah (berguna untuk kasus seperti `1.250`:
   * ribuan Indonesia `1250` dan desimal titik `1.25`).
   */
  kandidat: number[];
  bentuk: "desimal" | "pecahan";
  adalahPecahan: boolean;
  adalahSederhana: boolean;
}

function fpb(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function uraiAngkaIndonesia(
  masukan: string | number | null | undefined,
): HasilUraiAngka | { ok: false; pesan: string } {
  if (typeof masukan === "number") {
    if (!Number.isFinite(masukan)) {
      return { ok: false, pesan: "Angka tidak valid." };
    }
    return {
      ok: true,
      nilai: masukan,
      kandidat: [masukan],
      bentuk: "desimal",
      adalahPecahan: false,
      adalahSederhana: true,
    };
  }

  const mentah = String(masukan ?? "")
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, " ");

  if (!mentah) {
    return { ok: false, pesan: "Jawaban angka masih kosong." };
  }

  // 1. Pecahan campuran: `1 1/2` atau `-2 3/4`
  const campuran = /^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(mentah);
  if (campuran) {
    const bulatStr = campuran[1] ?? "0";
    const pembilang = Number(campuran[2]);
    const penyebut = Number(campuran[3]);
    if (
      !Number.isSafeInteger(pembilang) ||
      !Number.isSafeInteger(penyebut) ||
      penyebut <= 0
    ) {
      return { ok: false, pesan: "Penyebut pecahan harus lebih dari 0." };
    }
    const bulat = Number(bulatStr);
    const tanda = bulatStr.startsWith("-") ? -1 : 1;
    const nilai =
      tanda < 0
        ? -(Math.abs(bulat) + pembilang / penyebut)
        : bulat + pembilang / penyebut;
    if (!Number.isFinite(nilai)) {
      return { ok: false, pesan: "Nilai pecahan tidak valid." };
    }
    const pembilangTotal = Math.abs(bulat) * penyebut + pembilang;
    const sederhana = fpb(pembilangTotal, penyebut) === 1;
    return {
      ok: true,
      nilai,
      kandidat: [nilai],
      bentuk: "pecahan",
      adalahPecahan: true,
      adalahSederhana: sederhana,
    };
  }

  // 2. Pecahan biasa: `3/4`, `-6/8`, `3 / 4`
  const biasa = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(mentah);
  if (biasa) {
    const pembilang = Number(biasa[1]);
    const penyebut = Number(biasa[2]);
    if (
      !Number.isFinite(pembilang) ||
      !Number.isFinite(penyebut) ||
      penyebut <= 0
    ) {
      return { ok: false, pesan: "Penyebut pecahan harus lebih dari 0." };
    }
    const nilai = pembilang / penyebut;
    if (!Number.isFinite(nilai)) {
      return { ok: false, pesan: "Nilai pecahan tidak valid." };
    }
    return {
      ok: true,
      nilai,
      kandidat: [nilai],
      bentuk: "pecahan",
      adalahPecahan: true,
      adalahSederhana: fpb(pembilang, penyebut) === 1,
    };
  }

  // 3. Angka desimal / ribuan (hapus spasi pemisah ribuan bila ada)
  const bersih = mentah.replace(/\s+/g, "");
  const tanda = bersih.startsWith("-") ? -1 : 1;
  const tanpaTanda =
    bersih.startsWith("-") || bersih.startsWith("+") ? bersih.slice(1) : bersih;

  if (!/^[0-9.,]+$/.test(tanpaTanda) || !/\d/.test(tanpaTanda)) {
    return { ok: false, pesan: "Format angka tidak dikenali." };
  }

  const titikCount = (tanpaTanda.match(/\./g) ?? []).length;
  const komaCount = (tanpaTanda.match(/,/g) ?? []).length;

  let kanonik = "";
  const kandidatSet = new Set<number>();

  if (titikCount === 0 && komaCount === 0) {
    kanonik = tanpaTanda;
  } else if (titikCount > 0 && komaCount > 0) {
    // Tentukan pemisah desimal berdasarkan posisi terakhir
    const posTitik = tanpaTanda.lastIndexOf(".");
    const posKoma = tanpaTanda.lastIndexOf(",");
    if (posKoma > posTitik) {
      // Format Indonesia: `1.250,5` -> `1250.5`
      if (!/^\d{1,3}(\.\d{3})*,\d+$/.test(tanpaTanda)) {
        return { ok: false, pesan: "Format pemisah ribuan/desimal tidak sah." };
      }
      kanonik = tanpaTanda.replace(/\./g, "").replace(",", ".");
    } else {
      // Format internasional: `1,250.5` -> `1250.5`
      if (!/^\d{1,3}(,\d{3})*\.\d+$/.test(tanpaTanda)) {
        return { ok: false, pesan: "Format pemisah ribuan/desimal tidak sah." };
      }
      kanonik = tanpaTanda.replace(/,/g, "");
    }
  } else if (komaCount === 1) {
    // Satu koma tanpa titik: `12,5` -> `12.5` (atau ribuan bila `,000`? Standar ID adalah desimal)
    if (!/^\d*,\d+$/.test(tanpaTanda)) {
      return { ok: false, pesan: "Format angka desimal tidak sah." };
    }
    kanonik = tanpaTanda.replace(",", ".");
  } else if (komaCount > 1) {
    // Beberapa koma tanpa titik: ribuan internasional `1,250,000`
    if (!/^\d{1,3}(,\d{3})+$/.test(tanpaTanda)) {
      return { ok: false, pesan: "Format angka tidak sah." };
    }
    kanonik = tanpaTanda.replace(/,/g, "");
  } else if (titikCount === 1) {
    // Satu titik tanpa koma: bisa desimal (`3.14`, `12.5`) atau ribuan ID (`1.250`)
    if (!/^\d*\.\d+$/.test(tanpaTanda)) {
      return { ok: false, pesan: "Format angka tidak sah." };
    }
    const sebagaiRibuanId = /^[1-9]\d{0,2}\.\d{3}$/.test(tanpaTanda);
    if (sebagaiRibuanId) {
      const nilaiRibuan = tanda * Number(tanpaTanda.replace(".", ""));
      const nilaiDesimal = tanda * Number(tanpaTanda);
      if (Number.isFinite(nilaiRibuan)) kandidatSet.add(nilaiRibuan);
      if (Number.isFinite(nilaiDesimal)) kandidatSet.add(nilaiDesimal);
      kanonik = tanpaTanda.replace(".", "");
    } else {
      kanonik = tanpaTanda;
    }
  } else {
    // Beberapa titik tanpa koma: ribuan Indonesia `1.250.000`
    if (!/^\d{1,3}(\.\d{3})+$/.test(tanpaTanda)) {
      return { ok: false, pesan: "Format pemisah ribuan tidak sah." };
    }
    kanonik = tanpaTanda.replace(/\./g, "");
  }

  const nilaiUtama = tanda * Number(kanonik);
  if (!Number.isFinite(nilaiUtama)) {
    return { ok: false, pesan: "Angka di luar jangkauan." };
  }
  kandidatSet.add(nilaiUtama);

  return {
    ok: true,
    nilai: nilaiUtama,
    kandidat: Array.from(kandidatSet),
    bentuk: "desimal",
    adalahPecahan: false,
    adalahSederhana: true,
  };
}

// ── Tipe & Mesin Hitung Skor Murni ───────────────────────────────────────────

export interface OpsiPgItem {
  kunci: HurufOpsiPg;
  teks: string;
  idGambar?: string | null;
}

export interface KunciPg {
  jawaban: HurufOpsiPg;
}

export interface KunciIsianAngka {
  nilai: number;
  toleransi: number;
  izinkanPecahan: boolean;
  wajibPecahanSederhana?: boolean;
  satuan?: string | null;
}

export interface KunciIsianSingkat {
  jawabanBenar: string[];
  pekaHurufBesar?: boolean;
}

export interface KunciUraian {
  pedomanPenskoran: string;
}

export interface HasilSkorButir {
  benar: boolean;
  skorPoin: number;
  alasan?: string;
}

export function hitungSkorPg(
  jawaban: string | null | undefined,
  kunci: KunciPg,
  bobotPoin: number,
): HasilSkorButir {
  const bersih = String(jawaban ?? "")
    .trim()
    .toUpperCase();
  if (!bersih) {
    return { benar: false, skorPoin: 0, alasan: "Belum dijawab." };
  }
  const benar = bersih === kunci.jawaban;
  return {
    benar,
    skorPoin: benar ? bobotPoin : 0,
  };
}

export function hitungSkorIsianAngka(
  jawaban: string | null | undefined,
  kunci: KunciIsianAngka,
  bobotPoin: number,
): HasilSkorButir {
  const hasil = uraiAngkaIndonesia(jawaban);
  if (!hasil.ok) {
    return { benar: false, skorPoin: 0, alasan: hasil.pesan };
  }
  if (hasil.adalahPecahan && !kunci.izinkanPecahan) {
    return {
      benar: false,
      skorPoin: 0,
      alasan: "Soal ini meminta jawaban angka desimal/bulat, bukan pecahan.",
    };
  }
  if (
    hasil.adalahPecahan &&
    kunci.wajibPecahanSederhana &&
    !hasil.adalahSederhana
  ) {
    return {
      benar: false,
      skorPoin: 0,
      alasan: "Pecahan belum dalam bentuk paling sederhana.",
    };
  }
  const toleransi = Math.max(0, kunci.toleransi) + 1e-9;
  const benar = hasil.kandidat.some(
    (k) => Math.abs(k - kunci.nilai) <= toleransi,
  );
  return {
    benar,
    skorPoin: benar ? bobotPoin : 0,
  };
}

function normalisasiTeksIsian(teks: string, pekaHurufBesar: boolean): string {
  const rapi = teks.trim().replace(/\s+/g, " ");
  return pekaHurufBesar ? rapi : rapi.toLowerCase();
}

export function hitungSkorIsianSingkat(
  jawaban: string | null | undefined,
  kunci: KunciIsianSingkat,
  bobotPoin: number,
): HasilSkorButir {
  const peka = Boolean(kunci.pekaHurufBesar);
  const target = normalisasiTeksIsian(String(jawaban ?? ""), peka);
  if (!target) {
    return { benar: false, skorPoin: 0, alasan: "Belum dijawab." };
  }
  const benar = kunci.jawabanBenar.some(
    (varian) => normalisasiTeksIsian(varian, peka) === target,
  );
  return {
    benar,
    skorPoin: benar ? bobotPoin : 0,
  };
}

export function hitungSkorUjian(
  butir: ReadonlyArray<{
    bobotPoin: number;
    isAnulir: boolean;
    skorPoin: number | null;
  }>,
  nilaiMaks = 100,
): number {
  if (butir.length === 0) return 0;
  let totalBobotAktif = 0;
  let totalSkor = 0;
  let adaButirAktif = false;

  for (const item of butir) {
    if (item.isAnulir) continue;
    adaButirAktif = true;
    totalBobotAktif += item.bobotPoin;
    totalSkor += Math.max(0, Math.min(item.bobotPoin, item.skorPoin ?? 0));
  }

  if (!adaButirAktif) return nilaiMaks;
  if (totalBobotAktif <= 0) return 0;
  return Math.round((totalSkor / totalBobotAktif) * nilaiMaks * 100) / 100;
}

// ── Helper Cepat: Duplikat & Ubah Angka Soal ─────────────────────────────────

export interface PasanganGantiAngka {
  lama: string;
  baru: string;
}

/**
 * Ambil token angka yang sering muncul di soal eksakta (bilangan bulat,
 * desimal koma/titik, pecahan sederhana `a/b`) agar guru bisa menggantinya
 * secara cepat saat menduplikasi soal.
 */
export function ekstrakTokenAngkaSoal(teks: string): string[] {
  const hasil: string[] = [];
  const sudah = new Set<string>();
  const pola =
    /(?<![A-Za-z0-9\\])(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)(?![A-Za-z0-9])/g;
  for (const cocok of teks.matchAll(pola)) {
    const token = (cocok[1] ?? "").replace(/\s+/g, "");
    if (!token || sudah.has(token)) continue;
    sudah.add(token);
    hasil.push(token);
    if (hasil.length >= 12) break;
  }
  return hasil;
}

function escapeRegExp(teks: string): string {
  return teks.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function terapkanGantiAngkaSoal(
  teks: string,
  pasangan: ReadonlyArray<PasanganGantiAngka>,
): string {
  let hasil = teks;
  for (const { lama, baru } of pasangan) {
    const cari = lama.trim();
    const ganti = baru.trim();
    if (!cari || !ganti || cari === ganti) continue;
    const pola = new RegExp(
      `(?<![A-Za-z0-9\\d])${escapeRegExp(cari)}(?!\\d)`,
      "g",
    );
    hasil = hasil.replace(pola, ganti);
  }
  return hasil;
}

// ── Skema Zod Strict (.strict()) ─────────────────────────────────────────────

const idGambarOpsional = z
  .string()
  .regex(POLA_ID_GAMBAR, "ID gambar tidak valid.")
  .nullable()
  .optional();

const idVideoOpsional = z
  .string()
  .regex(POLA_ID_VIDEO, "ID video tidak valid.")
  .nullable()
  .optional();

export const skemaPaketUjianBuat = z
  .object({
    idMapel: z.string().trim().min(1, "Mata pelajaran wajib dipilih.").max(80),
    judul: z
      .string()
      .trim()
      .min(3, "Judul paket minimal 3 karakter.")
      .max(160, "Judul paket maksimal 160 karakter."),
    deskripsi: z
      .string()
      .trim()
      .max(1000, "Deskripsi maksimal 1000 karakter.")
      .nullable()
      .optional(),
    tingkat: z
      .number()
      .int("Tingkat harus berupa bilangan bulat.")
      .min(1, "Tingkat minimal 1.")
      .max(12, "Tingkat maksimal 12.")
      .nullable()
      .optional(),
  })
  .strict();

export const skemaPaketUjianUbah = z
  .object({
    idMapel: z
      .string()
      .trim()
      .min(1, "Mata pelajaran wajib dipilih.")
      .max(80)
      .optional(),
    judul: z
      .string()
      .trim()
      .min(3, "Judul paket minimal 3 karakter.")
      .max(160, "Judul paket maksimal 160 karakter.")
      .optional(),
    deskripsi: z
      .string()
      .trim()
      .max(1000, "Deskripsi maksimal 1000 karakter.")
      .nullable()
      .optional(),
    tingkat: z
      .number()
      .int("Tingkat harus berupa bilangan bulat.")
      .min(1, "Tingkat minimal 1.")
      .max(12, "Tingkat maksimal 12.")
      .nullable()
      .optional(),
    isArsip: z.boolean().optional(),
  })
  .strict();

const skemaOpsiPg = z
  .object({
    kunci: z.enum(HURUF_OPSI_PG),
    teks: z.string().trim().max(2000, "Teks opsi maksimal 2000 karakter."),
    idGambar: idGambarOpsional,
  })
  .strict()
  .refine((opsi) => opsi.teks.length > 0 || Boolean(opsi.idGambar), {
    message: "Setiap opsi harus memiliki teks atau gambar.",
  });

const bidangButirUmum = {
  pertanyaanTeks: z
    .string()
    .trim()
    .min(1, "Pertanyaan wajib diisi.")
    .max(10_000, "Pertanyaan maksimal 10.000 karakter."),
  idGambarSoal: idGambarOpsional,
  idVideoSoal: idVideoOpsional,
  pembahasanTeks: z
    .string()
    .trim()
    .max(5000, "Pembahasan maksimal 5.000 karakter.")
    .nullable()
    .optional(),
  bobotPoin: z
    .number()
    .finite("Bobot poin harus berupa angka valid.")
    .positive("Bobot poin harus lebih dari 0.")
    .max(1000, "Bobot poin maksimal 1000."),
};

const skemaButirPg = z
  .object({
    tipe: z.literal("pg"),
    ...bidangButirUmum,
    opsi: z
      .array(skemaOpsiPg)
      .min(4, "Pilihan ganda minimal memiliki 4 opsi (A–D).")
      .max(5, "Pilihan ganda maksimal memiliki 5 opsi (A–E)."),
    kunci: z
      .object({
        jawaban: z.enum(HURUF_OPSI_PG),
      })
      .strict(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const kunciOpsi = data.opsi.map((o) => o.kunci);
    const unik = new Set(kunciOpsi);
    if (unik.size !== kunciOpsi.length) {
      ctx.addIssue({
        code: "custom",
        message: "Huruf opsi tidak boleh duplikat.",
        path: ["opsi"],
      });
    }
    if (!unik.has(data.kunci.jawaban)) {
      ctx.addIssue({
        code: "custom",
        message: "Kunci jawaban harus sesuai salah satu opsi yang tersedia.",
        path: ["kunci", "jawaban"],
      });
    }
  });

const skemaButirIsianAngka = z
  .object({
    tipe: z.literal("isian_angka"),
    ...bidangButirUmum,
    kunci: z
      .object({
        nilai: z.number().finite("Kunci angka harus berupa angka valid."),
        toleransi: z
          .number()
          .finite("Toleransi harus berupa angka valid.")
          .min(0, "Toleransi tidak boleh negatif.")
          .max(1_000_000, "Toleransi terlalu besar."),
        izinkanPecahan: z.boolean(),
        wajibPecahanSederhana: z.boolean().optional(),
        satuan: z
          .string()
          .trim()
          .max(24, "Satuan maksimal 24 karakter.")
          .nullable()
          .optional(),
      })
      .strict(),
  })
  .strict();

const skemaButirIsianSingkat = z
  .object({
    tipe: z.literal("isian_singkat"),
    ...bidangButirUmum,
    kunci: z
      .object({
        jawabanBenar: z
          .array(
            z
              .string()
              .trim()
              .min(1, "Variasi kunci tidak boleh kosong.")
              .max(200, "Variasi kunci maksimal 200 karakter."),
          )
          .min(1, "Minimal 1 variasi jawaban benar wajib diisi.")
          .max(20, "Maksimal 20 variasi jawaban benar."),
        pekaHurufBesar: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const skemaButirUraian = z
  .object({
    tipe: z.literal("uraian"),
    ...bidangButirUmum,
    izinkanFotoJawaban: z.boolean(),
    kunci: z
      .object({
        pedomanPenskoran: z
          .string()
          .trim()
          .max(5000, "Pedoman penskoran maksimal 5.000 karakter."),
      })
      .strict(),
  })
  .strict();

export const skemaButirUjianInput = z.discriminatedUnion("tipe", [
  skemaButirPg,
  skemaButirIsianAngka,
  skemaButirIsianSingkat,
  skemaButirUraian,
]);

export type ButirUjianInput = z.infer<typeof skemaButirUjianInput>;

export const skemaBuatButirRequest = z
  .object({
    idPaket: z.string().trim().min(1, "ID paket wajib diisi.").max(80),
    butir: skemaButirUjianInput,
  })
  .strict();

export const skemaDuplikatButirRequest = z
  .object({
    idButir: z.string().trim().min(1, "ID butir wajib diisi.").max(80),
    override: skemaButirUjianInput.optional(),
  })
  .strict();

export const MAKS_BUTIR_PER_PAKET = 300;
export const MAKS_IMPOR_BUTIR_SEKALI = 150;

export const skemaUrutkanButirRequest = z
  .object({
    idPaket: z.string().trim().min(1, "ID paket wajib diisi.").max(80),
    urutanIds: z
      .array(z.string().trim().min(1).max(80))
      .min(1, "Daftar urutan tidak boleh kosong.")
      .max(
        MAKS_BUTIR_PER_PAKET,
        `Maksimal ${MAKS_BUTIR_PER_PAKET} butir per paket.`,
      )
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Daftar urutan mengandung ID duplikat.",
      }),
  })
  .strict();

export const skemaImporButirRequest = z
  .object({
    idPaket: z.string().trim().min(1, "ID paket wajib diisi.").max(80),
    butirList: z
      .array(skemaButirUjianInput)
      .min(1, "Minimal 1 butir soal untuk diimpor.")
      .max(
        MAKS_IMPOR_BUTIR_SEKALI,
        `Maksimal ${MAKS_IMPOR_BUTIR_SEKALI} butir soal per sekali impor.`,
      ),
  })
  .strict();

export const skemaAksiVideoUjian = z.discriminatedUnion("aksi", [
  z
    .object({
      aksi: z.literal("mulai"),
      mimeType: z.enum(MIME_VIDEO_UJIAN, {
        message: "Video harus berformat MP4 atau WebM.",
      }),
      ukuranByte: z
        .number()
        .int("Ukuran video harus berupa bilangan bulat.")
        .positive("Berkas video tidak boleh kosong.")
        .max(
          MAKS_BYTE_VIDEO_UJIAN,
          `Ukuran video maksimal ${Math.round(MAKS_BYTE_VIDEO_UJIAN / (1024 * 1024))} MB.`,
        ),
      jumlahPotongan: z
        .number()
        .int("Jumlah potongan tidak valid.")
        .min(1, "Minimal 1 potongan video.")
        .max(
          MAKS_POTONGAN_VIDEO_UJIAN,
          `Maksimal ${MAKS_POTONGAN_VIDEO_UJIAN} potongan video.`,
        ),
    })
    .strict()
    .superRefine((data, ctx) => {
      const diharapkan = Math.ceil(
        data.ukuranByte / UKURAN_POTONGAN_VIDEO_UJIAN,
      );
      if (data.jumlahPotongan !== diharapkan) {
        ctx.addIssue({
          code: "custom",
          message: "Jumlah potongan tidak sesuai dengan ukuran video.",
          path: ["jumlahPotongan"],
        });
      }
    }),
  z
    .object({
      aksi: z.literal("selesai"),
      idVideo: z.string().regex(POLA_ID_VIDEO, "ID video tidak valid."),
    })
    .strict(),
  z
    .object({
      aksi: z.literal("batal"),
      idVideo: z.string().regex(POLA_ID_VIDEO, "ID video tidak valid."),
    })
    .strict(),
]);

export type AksiVideoUjianInput = z.infer<typeof skemaAksiVideoUjian>;
