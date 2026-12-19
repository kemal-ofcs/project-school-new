// Gaya bersama halaman /kepegawaian (Web/Desktop; tidak disalin ke Mobile).

export const INPUT =
  "min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-white outline-none transition focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40";
export const TOMBOL =
  "min-h-10 rounded-xl border border-white/10 px-3 text-sm font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50";
export const TOMBOL_UTAMA =
  "min-h-10 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-on-accent transition hover:bg-sky-600 disabled:opacity-50";
export const TOMBOL_SEKUNDER_BIRU =
  "hris-btn-soft-blue inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-sm font-semibold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50";
export const KARTU_SEKSI = "rounded-2xl border border-white/10 bg-slate-900/70";
export const LABEL = "mb-1 block text-sm font-semibold text-slate-300";
export const PERINGATAN =
  "rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-100";

const COLLATOR_ID = new Intl.Collator("id-ID", {
  numeric: true,
  sensitivity: "base",
});

/** Urutan nama alami bahasa Indonesia (`Guru 1, Guru 2, ..., Guru 10`). */
export function bandingNamaNatural(a: string, b: string): number {
  return COLLATOR_ID.compare(a, b);
}

const WARNA_UNIT = [
  "border-sky-500/30 bg-sky-500/10 text-sky-300",
  "border-violet-500/30 bg-violet-500/10 text-violet-300",
  "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  "border-amber-500/30 bg-amber-500/10 text-amber-300",
] as const;

/** Soft pill badge konsisten per nama unit (memiliki override tema terang). */
export function kelasBadgeUnit(unit: string): string {
  const bersih = unit.trim();
  if (!bersih) return "border-white/10 bg-slate-800/70 text-slate-400";
  let hash = 0;
  for (const ch of bersih) {
    hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return WARNA_UNIT[hash % WARNA_UNIT.length];
}

/** Soft pill badge berdasarkan kelompok status kepegawaian. */
export function kelasBadgeStatus(status: string): string {
  const normal = status.trim().toUpperCase();
  if (
    normal === "GTY" ||
    normal === "PTY" ||
    normal === "PNS" ||
    normal === "PPPK"
  ) {
    return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
  }
  if (normal === "GTT" || normal === "PTT" || normal === "HONORER") {
    return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  }
  return "border-white/10 bg-slate-800/70 text-slate-400";
}

/**
 * Tanggal kalender HRIS (`YYYY-MM-DD`) apa adanya. Bukan instant, jadi tidak
 * lewat `formatTanggalOperasional`, yang menolak teks tanpa offset zona dan
 * dulu membuat seluruh halaman gagal dimuat begitu ada satu baris data.
 */
export function tgl(t: string) {
  return t ? t.slice(0, 10) : "-";
}

export function pesanGalat(error: unknown) {
  return error instanceof Error ? error.message : "Permintaan gagal.";
}

/** Masa kerja dari TMT sampai hari ini WIB; tidak disimpan (§19.2.1). */
export function masaKerja(tmt: string, hariIni: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tmt) || tmt > hariIni) return "-";
  const [ty, tm, td] = tmt.split("-").map(Number);
  const [hy, hm, hd] = hariIni.split("-").map(Number);
  let bulan = (hy - ty) * 12 + (hm - tm);
  if (hd < td) bulan -= 1;
  const tahun = Math.floor(bulan / 12);
  const sisa = bulan % 12;
  if (tahun === 0) return `${sisa} bln`;
  return sisa === 0 ? `${tahun} th` : `${tahun} th ${sisa} bln`;
}
