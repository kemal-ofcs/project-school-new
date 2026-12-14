import { z } from "zod";
import { FASE_ROMBEL } from "./jenjang";

/**
 * Konstanta dan aturan murni rombel (satuan + buat massal).
 *
 * Cerminan Rust berada di `web-desktop/src-tauri/src/desktop/academic.rs`
 * (`MAX_ROMBEL_BATCH`, `MIN_KAPASITAS_ROMBEL`, `MAX_KAPASITAS_ROMBEL`,
 * `clean_rombel_name`, `rombel_name_key`). Vektor pengujian keduanya harus
 * tetap identik.
 */
export const MAX_ROMBEL_BATCH = 60;
export const MIN_KAPASITAS_ROMBEL = 1;
export const MAX_KAPASITAS_ROMBEL = 60;
export const MAX_NAMA_ROMBEL_LEN = 80;
export const MAX_AKHIRAN_ANGKA = 30;

export const AKHIRAN_HURUF = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
  "X",
  "Y",
  "Z",
] as const;

const ROMAWI_TINGKAT: Record<number, string> = {
  1: "I",
  2: "II",
  3: "III",
  4: "IV",
  5: "V",
  6: "VI",
  7: "VII",
  8: "VIII",
  9: "IX",
  10: "X",
  11: "XI",
  12: "XII",
  13: "XIII",
};

/**
 * Rapikan nama rombel: buang spasi tepi dan ringkas spasi berulang menjadi satu.
 * Cerminan `clean_rombel_name` di `academic.rs`.
 */
export function cleanRombelName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Kunci pembanding duplikat nama rombel dalam satu tahun ajaran.
 * Cerminan `rombel_name_key` di `academic.rs`.
 */
export function rombelNameKey(value: string): string {
  return cleanRombelName(value).toLowerCase();
}

export function toRomanTingkat(tingkat: number): string | null {
  if (!Number.isInteger(tingkat)) return null;
  return ROMAWI_TINGKAT[tingkat] ?? null;
}

export function formatTingkatToken(
  tingkat: number,
  label: string,
  format: "angka" | "romawi",
): string {
  if (tingkat <= 0) {
    const cleaned = cleanRombelName(label);
    return cleaned || String(tingkat);
  }
  if (format === "romawi") {
    return toRomanTingkat(tingkat) ?? String(tingkat);
  }
  return String(tingkat);
}

export function parseKodeManualList(raw: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,;\n]+/)) {
    const cleaned = cleanRombelName(part);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function buildAkhiranList(
  tipe: "huruf" | "angka",
  dari: string,
  sampai: string,
): { items: string[]; error?: string } {
  if (tipe === "huruf") {
    const startLetter = dari.trim().toUpperCase();
    const endLetter = sampai.trim().toUpperCase();
    const startIdx = AKHIRAN_HURUF.indexOf(
      startLetter as (typeof AKHIRAN_HURUF)[number],
    );
    const endIdx = AKHIRAN_HURUF.indexOf(
      endLetter as (typeof AKHIRAN_HURUF)[number],
    );
    if (startIdx < 0 || endIdx < 0) {
      return { items: [], error: "Akhiran huruf harus di antara A sampai Z." };
    }
    if (startIdx > endIdx) {
      return {
        items: [],
        error: "Huruf akhir harus sama dengan atau setelah huruf awal.",
      };
    }
    return { items: AKHIRAN_HURUF.slice(startIdx, endIdx + 1) };
  }

  const startNum = Number(dari.trim());
  const endNum = Number(sampai.trim());
  if (
    !dari.trim() ||
    !sampai.trim() ||
    !Number.isInteger(startNum) ||
    !Number.isInteger(endNum) ||
    startNum < 1 ||
    endNum > MAX_AKHIRAN_ANGKA
  ) {
    return {
      items: [],
      error: `Akhiran angka harus bilangan bulat 1 sampai ${MAX_AKHIRAN_ANGKA}.`,
    };
  }
  if (startNum > endNum) {
    return {
      items: [],
      error: "Angka akhir harus sama dengan atau lebih besar dari angka awal.",
    };
  }
  const items: string[] = [];
  for (let n = startNum; n <= endNum; n++) {
    items.push(String(n));
  }
  return { items };
}

/**
 * Saring daftar jurusan agar cocok dengan unit yang sedang dipilih.
 * Jurusan tanpa `id_unit` (berlaku untuk semua unit) tetap tampil, begitu juga
 * jurusan yang sedang dipakai oleh rombel saat mode ubah.
 */
export function filterJurusanByUnit<T extends Record<string, unknown>>(
  jurusanList: T[],
  selectedUnitId: string | null | undefined,
  keepJurusanIds?: Iterable<string>,
): T[] {
  const unitId = String(selectedUnitId ?? "").trim();
  if (!unitId) return jurusanList;
  const keep = new Set<string>();
  if (keepJurusanIds) {
    for (const id of keepJurusanIds) {
      const trimmed = String(id ?? "").trim();
      if (trimmed) keep.add(trimmed);
    }
  }
  return jurusanList.filter((item) => {
    const jurusanUnit = String(item.id_unit ?? "").trim();
    const jurusanId = String(item.id_jurusan ?? "").trim();
    return !jurusanUnit || jurusanUnit === unitId || keep.has(jurusanId);
  });
}

export interface TingkatPilihan {
  tingkat: number;
  label: string;
}

export type PemisahRombel = "spasi" | "rapat" | "titik";

export interface JurusanPilihan {
  id_jurusan: string;
  kode_jurusan: string;
}

export interface RombelSatuanSpec {
  tingkat: number;
  labelTingkat?: string;
  formatTingkat: "angka" | "romawi";
  kodeTengah?: string;
  akhiran?: string;
  pemisah: PemisahRombel;
}

/** Merakit satu nama rombel dari komponen 3 kolom (Tingkat + Kode/Jurusan + Akhiran). */
export function buildRombelSatuanName(spec: RombelSatuanSpec): string {
  const prefix = formatTingkatToken(
    spec.tingkat,
    spec.labelTingkat ?? "",
    spec.formatTingkat,
  );
  const mid = cleanRombelName(spec.kodeTengah ?? "");
  const suffix = cleanRombelName(spec.akhiran ?? "");
  let raw = "";
  if (spec.pemisah === "titik") {
    raw = [prefix, mid, suffix].filter(Boolean).join(".");
  } else if (spec.pemisah === "rapat") {
    raw = mid
      ? suffix
        ? `${prefix} ${mid}${suffix}`
        : `${prefix} ${mid}`
      : `${prefix}${suffix}`;
  } else {
    raw = [prefix, mid, suffix].filter(Boolean).join(" ");
  }
  return cleanRombelName(raw);
}

export interface RombelSatuanState {
  tingkat: number;
  tingkatManual: boolean;
  formatTingkat: "angka" | "romawi";
  idJurusan: string;
  kodeManual: string;
  tipeAkhiran: "huruf" | "angka";
  akhiran: string;
  pemisah: PemisahRombel;
  namaManualAktif: boolean;
  namaManual: string;
}

/**
 * Mengurai baris rombel yang sudah ada ke state editor 3 kolom. Bila nama lama
 * tidak mengikuti pola 3 kolom (mis. "Kelas Tahfidz"), otomatis mengaktifkan
 * mode nama manual agar nama lama tidak tertimpa.
 */
export function parseRombelToSatuanState(
  rombel: {
    tingkat?: unknown;
    id_jurusan?: unknown;
    nama_rombel?: unknown;
    id_unit?: unknown;
  },
  tingkatOptions: ReadonlyArray<TingkatPilihan>,
  jurusanList: ReadonlyArray<Record<string, unknown>>,
): RombelSatuanState {
  const tingkatNum = Number(rombel.tingkat) || 1;
  const idJurusan = String(rombel.id_jurusan ?? "").trim();
  const nama = cleanRombelName(String(rombel.nama_rombel ?? ""));
  const tingkatOpt = tingkatOptions.find((t) => t.tingkat === tingkatNum);
  const tingkatManual = !tingkatOpt;
  const labelTingkat = tingkatOpt?.label ?? "";

  const jurusanObj = idJurusan
    ? jurusanList.find((j) => String(j.id_jurusan ?? "").trim() === idJurusan)
    : undefined;
  const kodeJurusan = jurusanObj
    ? cleanRombelName(String(jurusanObj.kode_jurusan ?? ""))
    : "";

  const base: RombelSatuanState = {
    tingkat: tingkatNum,
    tingkatManual,
    formatTingkat: "angka",
    idJurusan: jurusanObj ? idJurusan : "",
    kodeManual: "",
    tipeAkhiran: "huruf",
    akhiran: "A",
    pemisah: "spasi",
    namaManualAktif: false,
    namaManual: nama,
  };

  if (!nama) {
    return { ...base, akhiran: "" };
  }

  const kandidatFormat: Array<"romawi" | "angka"> = ["romawi", "angka"];
  for (const fmt of kandidatFormat) {
    const prefix = formatTingkatToken(tingkatNum, labelTingkat, fmt);
    if (!prefix) continue;
    if (!nama.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    const sisaSetelahPrefix = nama.slice(prefix.length);

    let pemisah: PemisahRombel = "spasi";
    let sisa = sisaSetelahPrefix;
    if (sisa.startsWith(".")) {
      pemisah = "titik";
      sisa = sisa.slice(1);
    } else if (sisa.startsWith(" ")) {
      pemisah = "spasi";
      sisa = sisa.slice(1);
    } else {
      pemisah = "rapat";
    }

    let kodeTengah = "";
    let kodeManual = "";
    if (kodeJurusan) {
      if (!sisa.toLowerCase().startsWith(kodeJurusan.toLowerCase())) continue;
      kodeTengah = kodeJurusan;
      sisa = sisa.slice(kodeJurusan.length);
      if (pemisah === "titik" && sisa.startsWith(".")) sisa = sisa.slice(1);
      else if (pemisah === "spasi" && sisa.startsWith(" "))
        sisa = sisa.slice(1);
      else if (
        pemisah === "spasi" &&
        sisa.length > 0 &&
        !sisa.startsWith(" ")
      ) {
        pemisah = "rapat";
      }
    } else if (pemisah !== "rapat") {
      const sepChar = pemisah === "titik" ? "." : " ";
      const idx = sisa.lastIndexOf(sepChar);
      if (idx > 0) {
        kodeManual = sisa.slice(0, idx).trim();
        kodeTengah = kodeManual;
        sisa = sisa.slice(idx + 1).trim();
      }
    }

    const akhiranClean = sisa.trim();
    let tipeAkhiran: "huruf" | "angka" = "huruf";
    let akhiranValid = "";
    if (!akhiranClean) {
      akhiranValid = "";
    } else if (
      AKHIRAN_HURUF.includes(
        akhiranClean.toUpperCase() as (typeof AKHIRAN_HURUF)[number],
      )
    ) {
      tipeAkhiran = "huruf";
      akhiranValid = akhiranClean.toUpperCase();
    } else if (
      /^\d+$/.test(akhiranClean) &&
      Number(akhiranClean) >= 1 &&
      Number(akhiranClean) <= MAX_AKHIRAN_ANGKA
    ) {
      tipeAkhiran = "angka";
      akhiranValid = String(Number(akhiranClean));
    } else {
      continue;
    }

    const rebuilt = buildRombelSatuanName({
      tingkat: tingkatNum,
      labelTingkat,
      formatTingkat: fmt,
      kodeTengah,
      akhiran: akhiranValid,
      pemisah,
    });
    if (rombelNameKey(rebuilt) === rombelNameKey(nama)) {
      return {
        tingkat: tingkatNum,
        tingkatManual,
        formatTingkat: fmt,
        idJurusan: jurusanObj ? idJurusan : "",
        kodeManual,
        tipeAkhiran,
        akhiran: akhiranValid,
        pemisah,
        namaManualAktif: false,
        namaManual: nama,
      };
    }
  }

  return {
    ...base,
    namaManualAktif: true,
    namaManual: nama,
  };
}

export interface RombelMassalSpec {
  tingkatList: TingkatPilihan[];
  formatTingkat: "angka" | "romawi";
  jurusanList: JurusanPilihan[];
  kodeManual: string;
  tipeAkhiran: "huruf" | "angka";
  akhiranDari: string;
  akhiranSampai: string;
  pemisah: PemisahRombel;
  existingNames?: string[];
}

export interface RombelMassalItem {
  key: string;
  tingkat: number;
  id_jurusan: string | null;
  nama_rombel: string;
  sudahAda: boolean;
}

export interface RombelMassalResult {
  items: RombelMassalItem[];
  totalBaru: number;
  totalSudahAda: number;
  melebihiBatas: boolean;
  error?: string;
}

export function generateRombelMassal(
  spec: RombelMassalSpec,
): RombelMassalResult {
  if (spec.tingkatList.length === 0) {
    return {
      items: [],
      totalBaru: 0,
      totalSudahAda: 0,
      melebihiBatas: false,
      error: "Pilih minimal satu tingkat / kelas.",
    };
  }

  const akhiran = buildAkhiranList(
    spec.tipeAkhiran,
    spec.akhiranDari,
    spec.akhiranSampai,
  );
  if (akhiran.error) {
    return {
      items: [],
      totalBaru: 0,
      totalSudahAda: 0,
      melebihiBatas: false,
      error: akhiran.error,
    };
  }

  const existingKeys = new Set<string>(
    (spec.existingNames ?? []).map((nama) => rombelNameKey(nama)),
  );

  const middleSegments: Array<{ id_jurusan: string | null; kode: string }> = [];
  for (const j of spec.jurusanList) {
    const id = String(j.id_jurusan ?? "").trim();
    if (!id) continue;
    middleSegments.push({
      id_jurusan: id,
      kode: cleanRombelName(String(j.kode_jurusan ?? "")),
    });
  }
  for (const kode of parseKodeManualList(spec.kodeManual)) {
    middleSegments.push({ id_jurusan: null, kode });
  }
  if (middleSegments.length === 0) {
    middleSegments.push({ id_jurusan: null, kode: "" });
  }

  const items: RombelMassalItem[] = [];
  const seenKeys = new Set<string>();

  for (const t of spec.tingkatList) {
    for (const mid of middleSegments) {
      for (const suffix of akhiran.items) {
        const nama = buildRombelSatuanName({
          tingkat: t.tingkat,
          labelTingkat: t.label,
          formatTingkat: spec.formatTingkat,
          kodeTengah: mid.kode,
          akhiran: suffix,
          pemisah: spec.pemisah,
        });
        if (!nama) continue;
        const key = rombelNameKey(nama);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        items.push({
          key,
          tingkat: t.tingkat,
          id_jurusan: mid.id_jurusan,
          nama_rombel: nama,
          sudahAda: existingKeys.has(key),
        });
      }
    }
  }

  const totalBaru = items.filter((item) => !item.sudahAda).length;
  const totalSudahAda = items.length - totalBaru;
  return {
    items,
    totalBaru,
    totalSudahAda,
    melebihiBatas: totalBaru > MAX_ROMBEL_BATCH,
  };
}

export const rombelDraftSchema = z
  .object({
    id_rombel: z.string().trim().max(120).optional(),
    id_tahun_ajaran: z
      .string()
      .trim()
      .min(1, "Tahun ajaran wajib diisi.")
      .max(120),
    tingkat: z.number().int().min(0).max(99),
    id_jurusan: z.string().trim().max(120).nullable().optional(),
    nama_rombel: z
      .string()
      .transform(cleanRombelName)
      .refine((v) => v.length > 0, "Nama rombel wajib diisi.")
      .refine(
        (v) => v.length <= MAX_NAMA_ROMBEL_LEN,
        `Nama rombel maksimal ${MAX_NAMA_ROMBEL_LEN} karakter.`,
      ),
    id_wali_kelas: z.string().trim().max(120).nullable().optional(),
    kapasitas: z
      .number()
      .int()
      .min(MIN_KAPASITAS_ROMBEL)
      .max(MAX_KAPASITAS_ROMBEL)
      .optional(),
    ruang_kelas: z.string().trim().max(80).nullable().optional(),
    is_aktif: z.number().int().min(0).max(1).optional(),
    id_unit: z.string().trim().max(120).nullable().optional(),
    fase: z.enum(FASE_ROMBEL).nullable().optional(),
  })
  .strict();

export const academicClassRouteBodySchema = z.union([
  z
    .object({
      action: z.literal("delete"),
      id: z.string().trim().min(1, "ID rombel wajib disertakan.").max(120),
    })
    .strict(),
  z
    .object({
      action: z.literal("batch"),
      drafts: z
        .array(rombelDraftSchema)
        .min(1, "Minimal satu rombel wajib disertakan.")
        .max(
          MAX_ROMBEL_BATCH,
          `Maksimal ${MAX_ROMBEL_BATCH} rombel dalam sekali simpan.`,
        ),
    })
    .strict(),
  z
    .object({
      draft: rombelDraftSchema,
    })
    .strict(),
]);
