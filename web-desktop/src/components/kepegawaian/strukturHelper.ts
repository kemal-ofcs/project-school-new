import type { OrgKepegawaian, PegawaiKepegawaian } from "@/lib/gateways/hris";
import { bandingNamaNatural } from "./gaya";

export const NILAI_TANPA = "__tanpa__";

export type FilterStruktur = {
  jenis: "bagian" | "unit";
  nilai: string;
} | null;

export interface SimpulStruktur {
  pegawai: PegawaiKepegawaian;
  bawahan: SimpulStruktur[];
  totalBawahan: number;
  dalamSiklus: boolean;
}

export interface HasilPohonStruktur {
  akarPohon: SimpulStruktur[];
  belumDiaturAtasan: PegawaiKepegawaian[];
  totalAktif: number;
  totalTampil: number;
  idSemuaCabang: string[];
}

export interface ItemDistribusi {
  nilai: string;
  label: string;
  jumlah: number;
  persentase: number;
}

function cocokFilter(p: PegawaiKepegawaian, filter: FilterStruktur): boolean {
  if (!filter) return true;
  const mentah =
    filter.jenis === "bagian" ? (p.divisi || "").trim() : (p.unit || "").trim();
  const target = filter.nilai === NILAI_TANPA ? "" : filter.nilai;
  return mentah === target;
}

/**
 * Membangun pohon hierarki atasan-bawahan untuk pegawai aktif.
 * Pimpinan tanpa atasan yang punya bawahan tetap di `akarPohon`;
 * pegawai tanpa atasan & tanpa bawahan (bukan siklus) dipisahkan ke `belumDiaturAtasan`.
 */
export function bangunPohonStruktur(
  org: OrgKepegawaian,
  filter: FilterStruktur,
): HasilPohonStruktur {
  const aktif = org.pegawai.filter((p) => p.status_aktif === "Aktif");
  const setAktifSemua = new Set(aktif.map((p) => p.id_unik));
  const siklus = new Set(org.atasan_siklus);

  const tampil = aktif.filter((p) => cocokFilter(p, filter));
  const setTampil = new Set(tampil.map((p) => p.id_unik));

  const bawahanMap = new Map<string, PegawaiKepegawaian[]>();
  for (const p of tampil) {
    if (
      !p.id_atasan ||
      p.id_atasan === p.id_unik ||
      !setTampil.has(p.id_atasan) ||
      siklus.has(p.id_unik)
    ) {
      continue;
    }
    const list = bawahanMap.get(p.id_atasan) ?? [];
    list.push(p);
    bawahanMap.set(p.id_atasan, list);
  }
  for (const list of bawahanMap.values()) {
    list.sort((a, b) => bandingNamaNatural(a.nama, b.nama));
  }

  const akarMentah = tampil.filter(
    (p) =>
      !p.id_atasan ||
      p.id_atasan === p.id_unik ||
      !setTampil.has(p.id_atasan) ||
      siklus.has(p.id_unik),
  );

  const idSemuaCabang: string[] = [];

  const bangunSimpul = (
    p: PegawaiKepegawaian,
    dilalui: Set<string>,
  ): SimpulStruktur => {
    const dalamSiklus = siklus.has(p.id_unik);
    const lanjut = new Set(dilalui).add(p.id_unik);
    const anakMentah = dilalui.has(p.id_unik)
      ? []
      : (bawahanMap.get(p.id_unik) ?? []);
    const bawahan = anakMentah
      .filter((a) => !lanjut.has(a.id_unik))
      .map((a) => bangunSimpul(a, lanjut));
    const totalBawahan = bawahan.reduce(
      (sum, child) => sum + 1 + child.totalBawahan,
      0,
    );
    if (bawahan.length > 0) {
      idSemuaCabang.push(p.id_unik);
    }
    return {
      pegawai: p,
      bawahan,
      totalBawahan,
      dalamSiklus,
    };
  };

  const akarPohon: SimpulStruktur[] = [];
  const belumDiaturAtasan: PegawaiKepegawaian[] = [];

  for (const p of akarMentah) {
    const simpul = bangunSimpul(p, new Set());
    const atasanAdaDiluarFilter =
      filter !== null && Boolean(p.id_atasan) && setAktifSemua.has(p.id_atasan);
    if (
      simpul.bawahan.length > 0 ||
      simpul.dalamSiklus ||
      atasanAdaDiluarFilter
    ) {
      akarPohon.push(simpul);
    } else {
      belumDiaturAtasan.push(p);
    }
  }

  akarPohon.sort((a, b) => bandingNamaNatural(a.pegawai.nama, b.pegawai.nama));
  belumDiaturAtasan.sort((a, b) => bandingNamaNatural(a.nama, b.nama));

  return {
    akarPohon,
    belumDiaturAtasan,
    totalAktif: aktif.length,
    totalTampil: tampil.length,
    idSemuaCabang,
  };
}

/** Distribusi pegawai aktif menurut bagian atau unit, lengkap dengan persentase. */
export function hitungDistribusi(
  org: OrgKepegawaian,
  mode: "bagian" | "unit",
): ItemDistribusi[] {
  const aktif = org.pegawai.filter((p) => p.status_aktif === "Aktif");
  const totalAktif = aktif.length;
  const peta = new Map<string, number>();

  if (mode === "bagian") {
    for (const b of org.bagian) {
      if (b.is_aktif === 1) {
        const nama = b.nama.trim();
        if (nama && !peta.has(nama)) peta.set(nama, 0);
      }
    }
  }

  for (const p of aktif) {
    const mentah =
      mode === "bagian" ? (p.divisi || "").trim() : (p.unit || "").trim();
    const kunci = mentah || NILAI_TANPA;
    peta.set(kunci, (peta.get(kunci) ?? 0) + 1);
  }

  const labelKosong = mode === "bagian" ? "Tanpa bagian" : "Tanpa unit";
  const hasil: ItemDistribusi[] = [...peta.entries()].map(
    ([nilai, jumlah]) => ({
      nilai,
      label: nilai === NILAI_TANPA ? labelKosong : nilai,
      jumlah,
      persentase: totalAktif > 0 ? Math.round((jumlah / totalAktif) * 100) : 0,
    }),
  );

  hasil.sort((a, b) => {
    if (b.jumlah !== a.jumlah) return b.jumlah - a.jumlah;
    if (a.nilai === NILAI_TANPA && b.nilai !== NILAI_TANPA) return 1;
    if (b.nilai === NILAI_TANPA && a.nilai !== NILAI_TANPA) return -1;
    return bandingNamaNatural(a.label, b.label);
  });

  return hasil;
}
