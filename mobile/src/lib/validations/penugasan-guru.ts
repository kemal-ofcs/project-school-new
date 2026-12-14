export interface PenugasanGuruItem {
  id_tahun_ajaran: string;
  id_rombel: string;
  id_mapel: string;
  id_guru: string;
}

export interface BentrokPenugasan {
  id_rombel: string;
  id_mapel: string;
  id_guru_lama: string;
  nama_guru_lama: string;
}

export interface HasilKombinasiPenugasan {
  totalDipilih: number;
  akanDibuat: PenugasanGuruItem[];
  sudahSama: number;
  bentrokGuruLain: BentrokPenugasan[];
}

/**
 * Menyusun matriks kombinasi (mapel × rombel) untuk satu guru pada satu tahun
 * ajaran, memisahkan mana yang baru dibuat, yang sudah sama (dilewati), dan
 * yang bentrok karena sudah diampu guru lain pada (TA, rombel, mapel) sama.
 */
export function susunKombinasiPenugasan(input: {
  idTahunAjaran: string;
  idGuru: string;
  mapelIds: Iterable<string>;
  rombelIds: Iterable<string>;
  penugasanSaatIni: ReadonlyArray<Record<string, unknown>>;
}): HasilKombinasiPenugasan {
  const ta = input.idTahunAjaran.trim();
  const guru = input.idGuru.trim();
  const mapelUnik = Array.from(
    new Set([...input.mapelIds].map((s) => s.trim()).filter(Boolean)),
  );
  const rombelUnik = Array.from(
    new Set([...input.rombelIds].map((s) => s.trim()).filter(Boolean)),
  );

  const petaAda = new Map<string, { idGuru: string; namaGuru: string }>();
  for (const row of input.penugasanSaatIni) {
    const rowTa = String(row.id_tahun_ajaran ?? "").trim();
    if (ta && rowTa && rowTa !== ta) continue;
    const idRombel = String(row.id_rombel ?? "").trim();
    const idMapel = String(row.id_mapel ?? "").trim();
    const idGuruRow = String(row.id_guru ?? "").trim();
    if (!idRombel || !idMapel || !idGuruRow) continue;
    petaAda.set(`${idRombel}::${idMapel}`, {
      idGuru: idGuruRow,
      namaGuru: String(row.nama_guru ?? idGuruRow).trim() || idGuruRow,
    });
  }

  const akanDibuat: PenugasanGuruItem[] = [];
  const bentrokGuruLain: BentrokPenugasan[] = [];
  let sudahSama = 0;

  if (!ta || !guru) {
    return {
      totalDipilih: mapelUnik.length * rombelUnik.length,
      akanDibuat,
      sudahSama,
      bentrokGuruLain,
    };
  }

  for (const id_rombel of rombelUnik) {
    for (const id_mapel of mapelUnik) {
      const eksis = petaAda.get(`${id_rombel}::${id_mapel}`);
      if (!eksis) {
        akanDibuat.push({
          id_tahun_ajaran: ta,
          id_rombel,
          id_mapel,
          id_guru: guru,
        });
      } else if (eksis.idGuru === guru) {
        sudahSama += 1;
      } else {
        bentrokGuruLain.push({
          id_rombel,
          id_mapel,
          id_guru_lama: eksis.idGuru,
          nama_guru_lama: eksis.namaGuru,
        });
      }
    }
  }

  return {
    totalDipilih: mapelUnik.length * rombelUnik.length,
    akanDibuat,
    sudahSama,
    bentrokGuruLain,
  };
}

/**
 * Meringkas daftar nama mata pelajaran menjadi teks terurut unik untuk kolom
 * `guru_data.spesialisasi_mapel` (maksimal `maxLen` karakter). Kembar harfiah
 * dengan `academic::ringkas_spesialisasi_mapel` di Rust.
 */
export function ringkasSpesialisasiMapel(
  namaMapelList: ReadonlyArray<string>,
  maxLen = 200,
): string {
  const unik = new Map<string, string>();
  for (const raw of namaMapelList) {
    const bersih = raw.trim().replace(/\s+/g, " ");
    if (!bersih) continue;
    const kunci = bersih.toLowerCase();
    if (!unik.has(kunci)) {
      unik.set(kunci, bersih);
    }
  }
  const terurut = [...unik.values()].sort((a, b) => {
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    if (al < bl) return -1;
    if (al > bl) return 1;
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });

  if (terurut.length === 0 || maxLen <= 0) return "";
  let hasil = "";
  for (const item of terurut) {
    const kandidat = hasil ? `${hasil}, ${item}` : item;
    if ([...kandidat].length <= maxLen) {
      hasil = kandidat;
    } else if (!hasil) {
      hasil = [...item].slice(0, maxLen).join("");
      break;
    } else {
      break;
    }
  }
  return hasil;
}

export interface GrupPenugasanRombel<
  T extends Record<string, unknown> = Record<string, unknown>,
> {
  id_rombel: string;
  nama_rombel: string;
  tingkat: number;
  totalMapel: number;
  totalJp: number;
  items: T[];
}

export interface GrupPenugasanGuru<
  T extends Record<string, unknown> = Record<string, unknown>,
> {
  id_guru: string;
  nama_guru: string;
  nip: string;
  gelar: string;
  totalRombel: number;
  totalPenugasan: number;
  totalJp: number;
  items: T[];
}

export interface RingkasanPenugasan {
  totalPenugasan: number;
  totalRombel: number;
  totalGuru: number;
  totalJp: number;
}

function normalisasiTeks(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function compareNatural(a: string, b: string): number {
  return a.localeCompare(b, "id", { numeric: true, sensitivity: "base" });
}

export function formatNamaGuruDenganGelar(
  nama: unknown,
  gelar?: unknown,
): string {
  const namaBersih = normalisasiTeks(nama);
  if (!namaBersih) return "-";
  const gelarBersih = normalisasiTeks(gelar);
  if (!gelarBersih || gelarBersih === "-") return namaBersih;
  if (namaBersih.toLowerCase().endsWith(gelarBersih.toLowerCase())) {
    return namaBersih;
  }
  return `${namaBersih}, ${gelarBersih}`;
}

export function bersihkanNip(nip: unknown): string {
  const bersih = normalisasiTeks(nip);
  if (!bersih || bersih === "-") return "";
  return bersih;
}

export function urutkanPenugasan<T extends Record<string, unknown>>(
  items: ReadonlyArray<T>,
): T[] {
  return [...items].sort((a, b) => {
    const tingkatA = Number(a.tingkat);
    const tingkatB = Number(b.tingkat);
    const normA = Number.isFinite(tingkatA) && tingkatA > 0 ? tingkatA : 999;
    const normB = Number.isFinite(tingkatB) && tingkatB > 0 ? tingkatB : 999;
    if (normA !== normB) return normA - normB;

    const rombelCmp = compareNatural(
      normalisasiTeks(a.nama_rombel),
      normalisasiTeks(b.nama_rombel),
    );
    if (rombelCmp !== 0) return rombelCmp;

    return compareNatural(
      normalisasiTeks(a.nama_mapel),
      normalisasiTeks(b.nama_mapel),
    );
  });
}

export function saringPenugasan<T extends Record<string, unknown>>(
  items: ReadonlyArray<T>,
  filter: { idGuru?: string; query?: string },
): T[] {
  const idGuru = normalisasiTeks(filter.idGuru);
  const query = normalisasiTeks(filter.query).toLowerCase();

  return items.filter((item) => {
    if (idGuru && normalisasiTeks(item.id_guru) !== idGuru) {
      return false;
    }
    if (!query) return true;
    const gabungan = [
      item.nama_rombel,
      item.nama_mapel,
      item.kode_mapel,
      item.kelompok,
      item.nama_guru,
      item.nip,
      item.gelar,
    ]
      .map((val) => normalisasiTeks(val).toLowerCase())
      .join(" ");
    return gabungan.includes(query);
  });
}

export function kelompokkanPenugasanPerRombel<
  T extends Record<string, unknown>,
>(items: ReadonlyArray<T>): GrupPenugasanRombel<T>[] {
  const terurut = urutkanPenugasan(items);
  const map = new Map<string, GrupPenugasanRombel<T>>();

  for (const item of terurut) {
    const idRombel = normalisasiTeks(item.id_rombel);
    const namaRombel = normalisasiTeks(item.nama_rombel) || "-";
    const key = idRombel || `nama:${namaRombel.toLowerCase()}`;
    const tingkatRaw = Number(item.tingkat);
    const tingkat = Number.isFinite(tingkatRaw) ? tingkatRaw : 0;
    const jp = Number(item.beban_jam) || 0;

    const eksis = map.get(key);
    if (eksis) {
      eksis.items.push(item);
      eksis.totalMapel += 1;
      eksis.totalJp += jp;
    } else {
      map.set(key, {
        id_rombel: idRombel || key,
        nama_rombel: namaRombel,
        tingkat,
        totalMapel: 1,
        totalJp: jp,
        items: [item],
      });
    }
  }

  return Array.from(map.values());
}

export function kelompokkanPenugasanPerGuru<T extends Record<string, unknown>>(
  items: ReadonlyArray<T>,
): GrupPenugasanGuru<T>[] {
  const terurut = urutkanPenugasan(items);
  const map = new Map<
    string,
    GrupPenugasanGuru<T> & { rombelSet: Set<string> }
  >();

  for (const item of terurut) {
    const idGuru = normalisasiTeks(item.id_guru);
    const namaGuru = normalisasiTeks(item.nama_guru) || "-";
    const key = idGuru || `nama:${namaGuru.toLowerCase()}`;
    const nip = bersihkanNip(item.nip);
    const gelarRaw = normalisasiTeks(item.gelar);
    const gelar = gelarRaw === "-" ? "" : gelarRaw;
    const jp = Number(item.beban_jam) || 0;
    const rombelKey =
      normalisasiTeks(item.id_rombel) || normalisasiTeks(item.nama_rombel);

    const eksis = map.get(key);
    if (eksis) {
      eksis.items.push(item);
      eksis.totalPenugasan += 1;
      eksis.totalJp += jp;
      if (!eksis.nip && nip) eksis.nip = nip;
      if (!eksis.gelar && gelar) eksis.gelar = gelar;
      if (rombelKey) eksis.rombelSet.add(rombelKey);
      eksis.totalRombel = eksis.rombelSet.size;
    } else {
      const rombelSet = new Set<string>();
      if (rombelKey) rombelSet.add(rombelKey);
      map.set(key, {
        id_guru: idGuru || key,
        nama_guru: namaGuru,
        nip,
        gelar,
        totalRombel: rombelSet.size,
        totalPenugasan: 1,
        totalJp: jp,
        items: [item],
        rombelSet,
      });
    }
  }

  return Array.from(map.values())
    .map(({ rombelSet: _rombelSet, ...grup }) => grup)
    .sort((a, b) => compareNatural(a.nama_guru, b.nama_guru));
}

export function ringkasanPenugasan(
  items: ReadonlyArray<Record<string, unknown>>,
): RingkasanPenugasan {
  const rombelSet = new Set<string>();
  const guruSet = new Set<string>();
  let totalJp = 0;

  for (const item of items) {
    const rombelKey =
      normalisasiTeks(item.id_rombel) || normalisasiTeks(item.nama_rombel);
    const guruKey =
      normalisasiTeks(item.id_guru) || normalisasiTeks(item.nama_guru);
    if (rombelKey) rombelSet.add(rombelKey);
    if (guruKey) guruSet.add(guruKey);
    totalJp += Number(item.beban_jam) || 0;
  }

  return {
    totalPenugasan: items.length,
    totalRombel: rombelSet.size,
    totalGuru: guruSet.size,
    totalJp,
  };
}
