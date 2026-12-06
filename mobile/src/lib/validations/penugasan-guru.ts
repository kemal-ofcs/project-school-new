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
