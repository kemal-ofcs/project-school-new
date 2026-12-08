import type { JadwalUjianRingkas } from "@/lib/services/ujian-jadwal";
import type { StatusJadwalUjian } from "@/lib/validations/ujian-pelaksanaan";

export interface GrupJadwalUjian {
  kunci: string;
  utama: JadwalUjianRingkas;
  anggota: JadwalUjianRingkas[];
  totalSiswaRombel: number;
  totalPesertaMulai: number;
  totalTerkunci: number;
  totalSelesai: number;
  totalMenungguUraian: number;
  totalTersinkron: number;
  jumlahTerbit: number;
  jumlahDraf: number;
  jumlahDitutup: number;
  semuaSamaStatus: StatusJadwalUjian | null;
  semuaSamaKeamanan: boolean;
  tokenBersama: string | null;
}

function kunciGrupJadwal(item: JadwalUjianRingkas): string {
  if (item.adalahRemedial) {
    return `remedial:${item.idJadwal}`;
  }
  return [
    item.idPaket,
    item.idMapel,
    item.idJenis,
    item.namaPenilaian.trim().toLowerCase(),
    item.mulaiAt,
    item.selesaiAt,
    item.durasiMenit,
    item.bobotPenilaian,
    item.kkm,
  ].join("|");
}

function samaKeamanan(a: JadwalUjianRingkas, b: JadwalUjianRingkas): boolean {
  return (
    a.modeKeamanan === b.modeKeamanan &&
    a.batasPelanggaran === b.batasPelanggaran &&
    a.aksiPelanggaran === b.aksiPelanggaran &&
    a.wajibFullscreen === b.wajibFullscreen &&
    a.kunciPerangkat === b.kunciPerangkat &&
    a.blokirSalinTempel === b.blokirSalinTempel &&
    a.watermarkLayar === b.watermarkLayar
  );
}

/**
 * Mengelompokkan jadwal ujian yang dibuat untuk beberapa rombel sekaligus
 * (paket, mapel, jenis, nama penilaian, waktu, durasi, bobot, dan KKTP sama)
 * menjadi satu kartu grup di halaman guru. Sesi remedial tetap berdiri sendiri.
 */
export function kelompokkanJadwalUjian(
  daftar: JadwalUjianRingkas[],
): GrupJadwalUjian[] {
  const urutanKunci: string[] = [];
  const peta = new Map<string, JadwalUjianRingkas[]>();

  for (const item of daftar) {
    const kunci = kunciGrupJadwal(item);
    const list = peta.get(kunci);
    if (list) {
      list.push(item);
    } else {
      urutanKunci.push(kunci);
      peta.set(kunci, [item]);
    }
  }

  return urutanKunci.map((kunci) => {
    const anggotaMentah = peta.get(kunci) ?? [];
    const anggota = [...anggotaMentah].sort(
      (a, b) =>
        a.tingkat - b.tingkat || a.namaRombel.localeCompare(b.namaRombel, "id"),
    );
    const utama = anggota[0];

    let totalSiswaRombel = 0;
    let totalPesertaMulai = 0;
    let totalTerkunci = 0;
    let totalSelesai = 0;
    let totalMenungguUraian = 0;
    let totalTersinkron = 0;
    let jumlahTerbit = 0;
    let jumlahDraf = 0;
    let jumlahDitutup = 0;
    let semuaSamaKeamanan = true;

    const statusSet = new Set<StatusJadwalUjian>();
    const tokenSet = new Set<string>();
    let adaTanpaToken = false;

    for (const item of anggota) {
      totalSiswaRombel += item.jumlahSiswaRombel;
      totalPesertaMulai += item.jumlahPesertaMulai;
      totalTerkunci += item.jumlahTerkunci;
      totalSelesai += item.jumlahSelesai;
      totalMenungguUraian += item.jumlahMenungguUraian;
      totalTersinkron += item.jumlahTersinkron;

      if (item.status === "Terbit") jumlahTerbit += 1;
      else if (item.status === "Draf") jumlahDraf += 1;
      else if (item.status === "Ditutup") jumlahDitutup += 1;
      statusSet.add(item.status);

      if (!samaKeamanan(utama, item)) {
        semuaSamaKeamanan = false;
      }

      const token = item.tokenRuang?.trim() || "";
      if (!token) {
        adaTanpaToken = true;
      } else {
        tokenSet.add(token);
      }
    }

    const semuaSamaStatus =
      statusSet.size === 1 ? (Array.from(statusSet)[0] ?? null) : null;
    const tokenBersama =
      !adaTanpaToken && tokenSet.size === 1
        ? (Array.from(tokenSet)[0] ?? null)
        : null;

    return {
      kunci,
      utama,
      anggota,
      totalSiswaRombel,
      totalPesertaMulai,
      totalTerkunci,
      totalSelesai,
      totalMenungguUraian,
      totalTersinkron,
      jumlahTerbit,
      jumlahDraf,
      jumlahDitutup,
      semuaSamaStatus,
      semuaSamaKeamanan,
      tokenBersama,
    };
  });
}
