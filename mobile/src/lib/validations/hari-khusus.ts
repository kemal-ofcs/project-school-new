import type { RentangTanpaKbm } from "./hr-kinerja";

/**
 * Aturan murni & validasi Hari Khusus (Mode Ujian & Jam Pulang Cepat) serta
 * sakelar Kunci Jadwal KBM.
 *
 * Cerminan 1:1 dari `web-desktop/src-tauri/src/desktop/hari_khusus.rs`.
 * Kedua sisi diuji dengan vektor kembar `hari-khusus.vektor.json`.
 */

export const KUNCI_HARI_KHUSUS = "kalender_hari_khusus";
export const KUNCI_KBM_KUNCI_JADWAL = "kbm_kunci_jadwal";
export const MAKS_HARI_KHUSUS = 50;
export const MAKS_HARI_PER_RENTANG = 60;
export const MAKS_NAMA_HARI_KHUSUS = 80;
export const MAKS_JAM_KE_HARI_KHUSUS = 20;

export type ModeKbmHariKhusus = "ujian" | "reguler";
export type TargetPulangKhusus = "semua" | "siswa" | "pegawai";

export interface HariKhususItem {
  id: string;
  nama: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  mode_kbm: ModeKbmHariKhusus;
  maks_jam_ke: number | null;
  jam_pulang_khusus: string | null;
  target_pulang: TargetPulangKhusus;
}

export interface HasilModeUjian {
  aktif: boolean;
  nama: string | null;
  maksJamKe: number | null;
}

const POLA_TANGGAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const POLA_JAM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTanggalUtcMs(raw: string): number | null {
  const cocok = POLA_TANGGAL.exec(raw);
  if (!cocok) return null;
  const tahun = Number(cocok[1]);
  const bulan = Number(cocok[2]);
  const hari = Number(cocok[3]);
  const ms = Date.UTC(tahun, bulan - 1, hari);
  const d = new Date(ms);
  if (
    d.getUTCFullYear() !== tahun ||
    d.getUTCMonth() + 1 !== bulan ||
    d.getUTCDate() !== hari
  ) {
    return null;
  }
  return ms;
}

/** Validasi ketat daftar hari khusus. Cermin `validasi_daftar_hari_khusus` di `hari_khusus.rs`. */
export function validasiDaftarHariKhusus(
  raw: unknown,
): { ok: true; data: HariKhususItem[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Daftar hari khusus harus berupa array." };
  }
  if (raw.length > MAKS_HARI_KHUSUS) {
    return {
      ok: false,
      error: `Daftar hari khusus paling banyak ${MAKS_HARI_KHUSUS} rentang.`,
    };
  }

  const hasil: HariKhususItem[] = [];
  const idTerpakai = new Set<string>();

  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        error: `Item hari khusus ke-${idx + 1} harus berupa objek.`,
      };
    }
    const obj = item as Record<string, unknown>;

    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    if (!id || id.length > MAKS_NAMA_HARI_KHUSUS) {
      return {
        ok: false,
        error: `ID hari khusus ke-${idx + 1} wajib diisi (maks ${MAKS_NAMA_HARI_KHUSUS} karakter).`,
      };
    }
    if (idTerpakai.has(id)) {
      return {
        ok: false,
        error: `ID hari khusus "${id}" duplikat.`,
      };
    }
    idTerpakai.add(id);

    const nama = typeof obj.nama === "string" ? obj.nama.trim() : "";
    if (!nama || nama.length > MAKS_NAMA_HARI_KHUSUS) {
      return {
        ok: false,
        error: `Nama hari khusus ke-${idx + 1} wajib diisi (1-${MAKS_NAMA_HARI_KHUSUS} karakter).`,
      };
    }

    const tanggalMulai =
      typeof obj.tanggal_mulai === "string" ? obj.tanggal_mulai.trim() : "";
    const tanggalSelesai =
      typeof obj.tanggal_selesai === "string" ? obj.tanggal_selesai.trim() : "";
    const mulaiMs = parseTanggalUtcMs(tanggalMulai);
    const selesaiMs = parseTanggalUtcMs(tanggalSelesai);
    if (mulaiMs === null || selesaiMs === null) {
      return {
        ok: false,
        error: `Tanggal pada "${nama}" harus berformat YYYY-MM-DD yang valid.`,
      };
    }
    if (selesaiMs < mulaiMs) {
      return {
        ok: false,
        error: `Tanggal selesai pada "${nama}" tidak boleh lebih awal dari tanggal mulai.`,
      };
    }
    const jumlahHari = Math.round((selesaiMs - mulaiMs) / 86_400_000) + 1;
    if (jumlahHari > MAKS_HARI_PER_RENTANG) {
      return {
        ok: false,
        error: `Rentang "${nama}" paling lama ${MAKS_HARI_PER_RENTANG} hari.`,
      };
    }

    if (obj.mode_kbm !== "ujian" && obj.mode_kbm !== "reguler") {
      return {
        ok: false,
        error: `Mode KBM pada "${nama}" tidak dikenal (wajib "ujian" atau "reguler").`,
      };
    }
    const modeKbm: ModeKbmHariKhusus = obj.mode_kbm;

    if (
      obj.target_pulang !== "semua" &&
      obj.target_pulang !== "siswa" &&
      obj.target_pulang !== "pegawai"
    ) {
      return {
        ok: false,
        error: `Target pulang pada "${nama}" tidak dikenal (wajib "semua", "siswa", atau "pegawai").`,
      };
    }
    const targetPulang: TargetPulangKhusus = obj.target_pulang;

    let maksJamKe: number | null = null;
    if (obj.maks_jam_ke !== null && obj.maks_jam_ke !== undefined) {
      if (
        typeof obj.maks_jam_ke !== "number" ||
        !Number.isInteger(obj.maks_jam_ke) ||
        obj.maks_jam_ke < 1 ||
        obj.maks_jam_ke > MAKS_JAM_KE_HARI_KHUSUS
      ) {
        return {
          ok: false,
          error: `Batas maksimal jam ke pada "${nama}" harus bilangan bulat 1-${MAKS_JAM_KE_HARI_KHUSUS}.`,
        };
      }
      maksJamKe = obj.maks_jam_ke;
    }

    let jamPulangKhusus: string | null = null;
    if (obj.jam_pulang_khusus !== null && obj.jam_pulang_khusus !== undefined) {
      if (typeof obj.jam_pulang_khusus !== "string") {
        return {
          ok: false,
          error: `Jam pulang khusus pada "${nama}" harus berupa teks HH:MM.`,
        };
      }
      const trimmedJam = obj.jam_pulang_khusus.trim();
      if (trimmedJam !== "") {
        if (!POLA_JAM.test(trimmedJam)) {
          return {
            ok: false,
            error: `Jam pulang khusus pada "${nama}" harus berformat HH:MM (00:00-23:59).`,
          };
        }
        jamPulangKhusus = trimmedJam;
      }
    }

    if (modeKbm === "reguler" && jamPulangKhusus === null) {
      return {
        ok: false,
        error: `Hari khusus "${nama}" tidak memiliki efek (mode reguler tanpa jam pulang khusus).`,
      };
    }

    hasil.push({
      id,
      nama,
      tanggal_mulai: tanggalMulai,
      tanggal_selesai: tanggalSelesai,
      mode_kbm: modeKbm,
      maks_jam_ke: modeKbm === "ujian" ? maksJamKe : null,
      jam_pulang_khusus: jamPulangKhusus,
      target_pulang: targetPulang,
    });
  }

  for (let i = 0; i < hasil.length; i++) {
    for (let j = i + 1; j < hasil.length; j++) {
      const a = hasil[i];
      const b = hasil[j];
      const tumpangTindih =
        a.tanggal_mulai <= b.tanggal_selesai &&
        b.tanggal_mulai <= a.tanggal_selesai;
      if (tumpangTindih && a.mode_kbm !== b.mode_kbm) {
        return {
          ok: false,
          error: `Rentang "${a.nama}" (${a.mode_kbm}) bertabrakan tanggal dengan "${b.nama}" (${b.mode_kbm}).`,
        };
      }
    }
  }

  return { ok: true, data: hasil };
}

/** Parse aman JSON `kalender_hari_khusus` dari `setting_gex_system`. */
export function parseDaftarHariKhusus(
  raw: string | null | undefined,
): HariKhususItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const valid = validasiDaftarHariKhusus(parsed);
    return valid.ok ? valid.data : [];
  } catch {
    return [];
  }
}

/** Parse aman nilai `kbm_kunci_jadwal`. Bawaan MATI (`false`). */
export function parseKbmKunciJadwal(raw: string | null | undefined): boolean {
  return String(raw ?? "").trim() === "1";
}

/**
 * Cari apakah `tanggal` masuk masa ujian (`mode_kbm === "ujian"` atau
 * `hr_kinerja_tanpa_kbm` lama). Jika beberapa rentang ujian cocok, ambil
 * `maksJamKe` terkecil yang non-null.
 */
export function cariModeUjianTanggal(
  tanggal: string,
  daftarHariKhusus: readonly HariKhususItem[],
  tanpaKbmLama: readonly RentangTanpaKbm[] = [],
): HasilModeUjian {
  const tgl = tanggal.trim();
  const cocokUjian = daftarHariKhusus.filter(
    (item) =>
      item.mode_kbm === "ujian" &&
      item.tanggal_mulai <= tgl &&
      tgl <= item.tanggal_selesai,
  );
  if (cocokUjian.length > 0) {
    let maksJamKe: number | null = null;
    for (const item of cocokUjian) {
      if (item.maks_jam_ke !== null) {
        maksJamKe =
          maksJamKe === null
            ? item.maks_jam_ke
            : Math.min(maksJamKe, item.maks_jam_ke);
      }
    }
    return {
      aktif: true,
      nama: cocokUjian[0].nama,
      maksJamKe,
    };
  }

  const cocokLama = tanpaKbmLama.find(
    (r) => r.mulai <= tgl && tgl <= r.selesai,
  );
  if (cocokLama) {
    return {
      aktif: true,
      nama: cocokLama.nama.trim() || "Tanpa KBM",
      maksJamKe: null,
    };
  }

  return { aktif: false, nama: null, maksJamKe: null };
}

/**
 * Cari jam pulang khusus paling awal pada `tanggal` yang berlaku untuk
 * personil (`adalahSiswa`).
 */
export function cariJamPulangKhususTanggal(
  tanggal: string,
  adalahSiswa: boolean,
  daftarHariKhusus: readonly HariKhususItem[],
): string | null {
  const tgl = tanggal.trim();
  let palingAwal: string | null = null;
  for (const item of daftarHariKhusus) {
    if (item.tanggal_mulai > tgl || tgl > item.tanggal_selesai) continue;
    if (!item.jam_pulang_khusus) continue;
    const cocokTarget =
      item.target_pulang === "semua" ||
      (adalahSiswa
        ? item.target_pulang === "siswa"
        : item.target_pulang === "pegawai");
    if (!cocokTarget) continue;
    if (palingAwal === null || item.jam_pulang_khusus < palingAwal) {
      palingAwal = item.jam_pulang_khusus;
    }
  }
  return palingAwal;
}

/**
 * Gabungkan `hr_kinerja_tanpa_kbm` lama dengan rentang `mode_kbm === "ujian"`
 * dari `kalender_hari_khusus` untuk perhitungan penilaian kinerja HR.
 */
export function gabungTanpaKbmDenganHariKhusus(
  tanpaKbmLama: readonly RentangTanpaKbm[],
  daftarHariKhusus: readonly HariKhususItem[],
): RentangTanpaKbm[] {
  const tambahan: RentangTanpaKbm[] = daftarHariKhusus
    .filter((item) => item.mode_kbm === "ujian")
    .map((item) => ({
      mulai: item.tanggal_mulai,
      selesai: item.tanggal_selesai,
      nama: item.nama,
    }));
  return [...tanpaKbmLama, ...tambahan];
}
