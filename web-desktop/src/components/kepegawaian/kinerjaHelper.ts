import {
  type BelumDinilai,
  type DaftarKinerja,
  type PenilaianDaftar,
  STATUS_DIAJUKAN,
  STATUS_DIBATALKAN,
  STATUS_DRAF,
  STATUS_FINAL,
  type StatusKinerja,
} from "@/lib/validations/hr-kinerja";
import { bandingNamaNatural } from "./gaya";

export type SaringanKinerja = "Semua" | "Belum dinilai" | StatusKinerja;

export const URUTAN_SARINGAN: SaringanKinerja[] = [
  "Semua",
  "Belum dinilai",
  STATUS_DRAF,
  STATUS_DIAJUKAN,
  STATUS_FINAL,
  STATUS_DIBATALKAN,
];

export interface RingkasanKinerja {
  penilaianTersaring: PenilaianDaftar[];
  belumTersaring: BelumDinilai[];
  totalPegawai: number;
  sudahDinilai: number;
  persen: number;
  hitungan: Record<SaringanKinerja, number>;
}

function cocokCari(
  item: {
    nama: string;
    jabatan: string;
    unit: string;
    kelompok: string;
  },
  query: string,
): boolean {
  if (!query) return true;
  return (
    item.nama.toLowerCase().includes(query) ||
    item.jabatan.toLowerCase().includes(query) ||
    item.unit.toLowerCase().includes(query) ||
    item.kelompok.toLowerCase().includes(query)
  );
}

/**
 * Menghitung ringkasan progres periode, hitungan per status, dan daftar
 * pegawai tersaring (`perluSaya` + `kataCari`) yang diurutkan alami.
 */
export function hitungRingkasanKinerja(
  data: DaftarKinerja | null,
  perluSaya: boolean,
  kataCari: string,
): RingkasanKinerja {
  const query = kataCari.trim().toLowerCase();
  const semuaPenilaian = data?.penilaian ?? [];
  const semuaBelum = data?.belum_dinilai ?? [];

  const totalPegawai = semuaPenilaian.length + semuaBelum.length;
  const sudahDinilai = semuaPenilaian.filter(
    (p) => p.status !== STATUS_DIBATALKAN,
  ).length;
  const persen =
    totalPegawai > 0 ? Math.round((sudahDinilai / totalPegawai) * 100) : 0;

  const penilaianTersaring = semuaPenilaian
    .filter((p) => (!perluSaya || p.perlu_saya) && cocokCari(p, query))
    .sort((a, b) => bandingNamaNatural(a.nama, b.nama));

  const belumTersaring = semuaBelum
    .filter((b) => (!perluSaya || b.perlu_saya) && cocokCari(b, query))
    .sort((a, b) => bandingNamaNatural(a.nama, b.nama));

  const hitungan: Record<SaringanKinerja, number> = {
    Semua: penilaianTersaring.length + belumTersaring.length,
    "Belum dinilai": belumTersaring.length,
    [STATUS_DRAF]: 0,
    [STATUS_DIAJUKAN]: 0,
    [STATUS_FINAL]: 0,
    [STATUS_DIBATALKAN]: 0,
  };
  for (const p of penilaianTersaring) {
    hitungan[p.status] += 1;
  }

  return {
    penilaianTersaring,
    belumTersaring,
    totalPegawai,
    sudahDinilai,
    persen,
    hitungan,
  };
}

/**
 * `Semua`, `Belum dinilai`, dan `Final` selalu tampil.
 * `Draf`, `Diajukan`, dan `Dibatalkan` hanya tampil bila jumlahnya > 0 atau sedang aktif.
 */
export function statusPillTerlihat(
  hitungan: Record<SaringanKinerja, number>,
  saringAktif: SaringanKinerja,
): SaringanKinerja[] {
  return URUTAN_SARINGAN.filter((s) => {
    if (s === "Semua" || s === "Belum dinilai" || s === STATUS_FINAL) {
      return true;
    }
    return hitungan[s] > 0 || saringAktif === s;
  });
}

/** Ringkasan singkat + daftar catatan lengkap untuk pegawai belum dinilai. */
export function susunCatatanBelumDinilai(b: BelumDinilai): {
  ringkas: string;
  daftar: string[];
} {
  const daftar: string[] = [];
  if (!b.penilai_bawaan) daftar.push("Belum ada penilai bawaan");
  if (b.periode_tidak_penuh) daftar.push("Tidak aktif sepanjang periode");
  if (b.perlu_saya) daftar.push("Perlu Anda nilai");

  let ringkas = "";
  if (!b.penilai_bawaan) ringkas = "Tanpa penilai";
  else if (b.periode_tidak_penuh) ringkas = "Periode tak penuh";
  else if (b.perlu_saya) ringkas = "Perlu Anda nilai";

  return { ringkas, daftar };
}
