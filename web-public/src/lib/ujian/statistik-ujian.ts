import type {
  ButirKoreksiItem,
  JadwalUjianRingkas,
  JawabanPesertaItem,
  PesertaKoreksiItem,
  WorkspaceKoreksiData,
} from "@/lib/services/ujian-jadwal";
import type {
  HurufOpsiPg,
  KunciIsianAngka,
  KunciIsianSingkat,
  KunciPg,
  KunciUraian,
  TipeButirUjian,
} from "@/lib/validations/ujian-bank-soal";

export interface BucketSebaranNilai {
  label: string;
  min: number;
  max: number;
  jumlah: number;
  persentase: number;
}

export type StatusKktpSiswa = "tuntas" | "remedial" | "belum_selesai";

export interface PesertaStatistikItem extends PesertaKoreksiItem {
  statusKktp: StatusKktpSiswa;
}

export interface StatistikKelasUjian {
  totalSiswaRombel: number;
  jumlahHadir: number;
  jumlahBelumMengerjakan: number;
  jumlahSelesai: number;
  jumlahMenungguUraian: number;
  jumlahSedangMengerjakan: number;
  rataRata: number | null;
  median: number | null;
  tertinggi: number | null;
  terendah: number | null;
  simpanganBaku: number | null;
  kkm: number;
  nilaiMaks: number;
  jumlahTuntas: number;
  jumlahRemedial: number;
  persentaseTuntas: number;
  sebaran: BucketSebaranNilai[];
  daftarTuntas: PesertaStatistikItem[];
  daftarRemedial: PesertaStatistikItem[];
  daftarBelumSelesai: PesertaStatistikItem[];
}

export interface DistribusiOpsiPg {
  kunci: HurufOpsiPg;
  teks: string;
  adalahKunci: boolean;
  jumlahPemilih: number;
  persentase: number;
  melebihiKunci: boolean;
}

export interface JawabanSalahFrekuensi {
  teks: string;
  jumlah: number;
  persentase: number;
}

export type KategoriKesukaran =
  | "Mudah"
  | "Sedang"
  | "Sukar"
  | "Anulir"
  | "Belum Ada Data";

export interface AnalisisButirItem {
  idButir: string;
  urutan: number;
  tipe: TipeButirUjian;
  pertanyaanTeks: string;
  idGambarSoal: string | null;
  bobotPoin: number;
  isAnulir: boolean;
  kunciRingkas: string;
  jumlahPeserta: number;
  jumlahMenjawab: number;
  jumlahKosong: number;
  jumlahBenar: number;
  rataRataPoin: number | null;
  tingkatKesukaran: number | null;
  kategoriKesukaran: KategoriKesukaran;
  dayaPembeda: number | null;
  distribusiPg: DistribusiOpsiPg[] | null;
  jawabanSalahTersering: JawabanSalahFrekuensi[];
  anomali: string[];
}

export interface StatistikUjianLengkap {
  jadwal: JadwalUjianRingkas;
  semesterTerkunci: boolean;
  kelas: StatistikKelasUjian;
  peserta: PesertaStatistikItem[];
  butir: AnalisisButirItem[];
  jumlahAnomali: number;
}

function bulatkan2(nilai: number): number {
  return Math.round(nilai * 100) / 100;
}

function bulatkan3(nilai: number): number {
  return Math.round(nilai * 1000) / 1000;
}

function formatAngkaRingkas(nilai: number): string {
  return String(nilai).replace(".", ",");
}

export function formatKunciRingkas(butir: ButirKoreksiItem): string {
  if (butir.isAnulir) {
    return "Anulir / Bonus";
  }
  if (butir.tipe === "pg") {
    const kunci = butir.kunci as KunciPg;
    return `Opsi ${kunci.jawaban}`;
  }
  if (butir.tipe === "isian_angka") {
    const kunci = butir.kunci as KunciIsianAngka;
    const nilaiStr = formatAngkaRingkas(kunci.nilai);
    const tolStr =
      kunci.toleransi > 0 ? ` (±${formatAngkaRingkas(kunci.toleransi)})` : "";
    const satStr = kunci.satuan ? ` ${kunci.satuan}` : "";
    return `${nilaiStr}${tolStr}${satStr}`.trim();
  }
  if (butir.tipe === "isian_singkat") {
    const kunci = butir.kunci as KunciIsianSingkat;
    return kunci.jawabanBenar.join(" / ") || "-";
  }
  const kunci = butir.kunci as KunciUraian;
  const pedoman = (kunci.pedomanPenskoran ?? "").trim();
  if (!pedoman) return "Pedoman uraian";
  return pedoman.length > 90 ? `${pedoman.slice(0, 87)}...` : pedoman;
}

function buatBucketSebaran(
  nilaiMaks: number,
  skorList: ReadonlyArray<number>,
): BucketSebaranNilai[] {
  const maks = Math.max(10, Math.round(nilaiMaks));
  const jumlahBucket = 10;
  const buckets: Array<{
    label: string;
    min: number;
    max: number;
    jumlah: number;
  }> = [];

  if (maks === 100) {
    for (let i = 0; i < jumlahBucket; i++) {
      const min = i === 0 ? 0 : i * 10 + 1;
      const max = (i + 1) * 10;
      buckets.push({ label: `${min}–${max}`, min, max, jumlah: 0 });
    }
  } else {
    const langkah = maks / jumlahBucket;
    for (let i = 0; i < jumlahBucket; i++) {
      const min = i === 0 ? 0 : Math.round(i * langkah * 100) / 100;
      const max =
        i === jumlahBucket - 1
          ? maks
          : Math.round((i + 1) * langkah * 100) / 100;
      buckets.push({
        label: `${formatAngkaRingkas(Math.round(min))}–${formatAngkaRingkas(Math.round(max))}`,
        min,
        max,
        jumlah: 0,
      });
    }
  }

  for (const skorRaw of skorList) {
    const skor = Math.max(0, Math.min(maks, skorRaw));
    if (maks === 100) {
      const idx =
        skor <= 10 ? 0 : Math.min(9, Math.floor((skor - 0.000001) / 10));
      const target = buckets[idx];
      if (target) target.jumlah++;
    } else {
      const langkah = maks / jumlahBucket;
      const idx =
        skor <= 0 ? 0 : Math.min(9, Math.floor((skor - 0.000001) / langkah));
      const target = buckets[idx];
      if (target) target.jumlah++;
    }
  }

  const total = skorList.length;
  return buckets.map((b) => ({
    ...b,
    persentase: total > 0 ? bulatkan2((b.jumlah / total) * 100) : 0,
  }));
}

function hitungKategoriKesukaran(
  isAnulir: boolean,
  p: number | null,
): KategoriKesukaran {
  if (isAnulir) return "Anulir";
  if (p === null) return "Belum Ada Data";
  if (p > 0.7) return "Mudah";
  if (p >= 0.3) return "Sedang";
  return "Sukar";
}

function jawabanTerisi(
  butir: ButirKoreksiItem,
  jwb: JawabanPesertaItem | undefined,
): boolean {
  if (!jwb) return false;
  if (butir.tipe === "pg") return Boolean(jwb.pilihanPg);
  if (butir.tipe === "uraian") {
    return Boolean(jwb.jawabanTeks?.trim()) || Boolean(jwb.idGambarJawaban);
  }
  return Boolean(jwb.jawabanTeks?.trim());
}

export function hitungStatistikUjian(
  workspace: WorkspaceKoreksiData,
): StatistikUjianLengkap {
  const { jadwal, semesterTerkunci, butir, peserta, jawaban } = workspace;

  const petaJawaban = new Map<string, JawabanPesertaItem>();
  for (const j of jawaban) {
    petaJawaban.set(`${j.idPeserta}:${j.idButir}`, j);
  }

  let jumlahHadir = 0;
  let jumlahBelumMengerjakan = 0;
  let jumlahSelesai = 0;
  let jumlahMenungguUraian = 0;
  let jumlahSedangMengerjakan = 0;

  const pesertaStatistik: PesertaStatistikItem[] = peserta.map((p) => {
    if (p.idPeserta === null || p.statusKoreksi === "Belum_Mulai") {
      jumlahBelumMengerjakan++;
      return { ...p, statusKktp: "belum_selesai" };
    }
    jumlahHadir++;
    if (p.statusKoreksi === "Mengerjakan") {
      jumlahSedangMengerjakan++;
      return { ...p, statusKktp: "belum_selesai" };
    }
    if (p.statusKoreksi === "Menunggu_Uraian") {
      jumlahMenungguUraian++;
      return { ...p, statusKktp: "belum_selesai" };
    }
    if (p.skorAkhir === null) {
      return { ...p, statusKktp: "belum_selesai" };
    }
    jumlahSelesai++;
    return {
      ...p,
      statusKktp: p.skorAkhir >= jadwal.kkm ? "tuntas" : "remedial",
    };
  });

  const pesertaSelesai = pesertaStatistik.filter(
    (p): p is PesertaStatistikItem & { idPeserta: string; skorAkhir: number } =>
      p.idPeserta !== null &&
      p.statusKoreksi === "Selesai" &&
      p.skorAkhir !== null,
  );

  const skorUrut = pesertaSelesai.map((p) => p.skorAkhir).sort((a, b) => a - b);

  const nSelesai = skorUrut.length;
  let rataRata: number | null = null;
  let median: number | null = null;
  let tertinggi: number | null = null;
  let terendah: number | null = null;
  let simpanganBaku: number | null = null;

  if (nSelesai > 0) {
    const jumlah = skorUrut.reduce((acc, s) => acc + s, 0);
    const mean = jumlah / nSelesai;
    rataRata = bulatkan2(mean);

    const tengah = Math.floor(nSelesai / 2);
    const med =
      nSelesai % 2 === 1
        ? (skorUrut[tengah] ?? 0)
        : ((skorUrut[tengah - 1] ?? 0) + (skorUrut[tengah] ?? 0)) / 2;
    median = bulatkan2(med);

    terendah = bulatkan2(skorUrut[0] ?? 0);
    tertinggi = bulatkan2(skorUrut[nSelesai - 1] ?? 0);

    const varians =
      skorUrut.reduce((acc, s) => acc + (s - mean) ** 2, 0) / nSelesai;
    simpanganBaku = bulatkan2(Math.sqrt(varians));
  }

  const daftarTuntas = pesertaStatistik
    .filter((p) => p.statusKktp === "tuntas")
    .sort((a, b) => {
      const diff = (b.skorAkhir ?? 0) - (a.skorAkhir ?? 0);
      return diff !== 0 ? diff : a.namaSiswa.localeCompare(b.namaSiswa);
    });

  const daftarRemedial = pesertaStatistik
    .filter((p) => p.statusKktp === "remedial")
    .sort((a, b) => {
      const diff = (a.skorAkhir ?? 0) - (b.skorAkhir ?? 0);
      return diff !== 0 ? diff : a.namaSiswa.localeCompare(b.namaSiswa);
    });

  const daftarBelumSelesai = pesertaStatistik
    .filter((p) => p.statusKktp === "belum_selesai")
    .sort((a, b) => a.namaSiswa.localeCompare(b.namaSiswa));

  const jumlahTuntas = daftarTuntas.length;
  const jumlahRemedial = daftarRemedial.length;
  const persentaseTuntas =
    nSelesai > 0 ? bulatkan2((jumlahTuntas / nSelesai) * 100) : 0;

  const sebaran = buatBucketSebaran(jadwal.nilaiMaks, skorUrut);

  // Urutkan pesertaSelesai untuk kelompok atas & bawah daya pembeda (D).
  const pesertaUntukDayaPembeda = [...pesertaSelesai].sort((a, b) => {
    const diff = b.skorAkhir - a.skorAkhir;
    return diff !== 0 ? diff : a.idPeserta.localeCompare(b.idPeserta);
  });
  const kDaya =
    nSelesai >= 4
      ? Math.min(
          Math.floor(nSelesai / 2),
          Math.max(1, Math.round(nSelesai * 0.27)),
        )
      : 0;
  const kelompokAtas = kDaya > 0 ? pesertaUntukDayaPembeda.slice(0, kDaya) : [];
  const kelompokBawah =
    kDaya > 0 ? pesertaUntukDayaPembeda.slice(nSelesai - kDaya) : [];

  const analisisButir: AnalisisButirItem[] = butir.map((b) => {
    const bobot = Math.max(0.0001, b.bobotPoin);
    let jumlahMenjawab = 0;
    let jumlahBenar = 0;
    let totalPoin = 0;

    for (const p of pesertaSelesai) {
      const jwb = petaJawaban.get(`${p.idPeserta}:${b.idButir}`);
      if (jawabanTerisi(b, jwb)) {
        jumlahMenjawab++;
      }
      const poin = Math.max(0, Math.min(b.bobotPoin, jwb?.skorPoin ?? 0));
      totalPoin += poin;
      if (poin >= b.bobotPoin - 1e-6) {
        jumlahBenar++;
      }
    }

    const jumlahKosong = Math.max(0, nSelesai - jumlahMenjawab);
    const rataRataPoin = nSelesai > 0 ? bulatkan2(totalPoin / nSelesai) : null;
    const tingkatKesukaran =
      nSelesai > 0 ? bulatkan3(totalPoin / (nSelesai * bobot)) : null;
    const kategoriKesukaran = hitungKategoriKesukaran(
      b.isAnulir,
      tingkatKesukaran,
    );

    let dayaPembeda: number | null = null;
    if (kDaya > 0 && !b.isAnulir) {
      const rataAtas =
        kelompokAtas.reduce((acc, p) => {
          const jwb = petaJawaban.get(`${p.idPeserta}:${b.idButir}`);
          const poin = Math.max(0, Math.min(b.bobotPoin, jwb?.skorPoin ?? 0));
          return acc + poin / bobot;
        }, 0) / kDaya;
      const rataBawah =
        kelompokBawah.reduce((acc, p) => {
          const jwb = petaJawaban.get(`${p.idPeserta}:${b.idButir}`);
          const poin = Math.max(0, Math.min(b.bobotPoin, jwb?.skorPoin ?? 0));
          return acc + poin / bobot;
        }, 0) / kDaya;
      dayaPembeda = bulatkan3(rataAtas - rataBawah);
    }

    let distribusiPg: DistribusiOpsiPg[] | null = null;
    if (b.tipe === "pg" && b.opsi) {
      const kunciPg = (b.kunci as KunciPg).jawaban;
      const hitungan = new Map<HurufOpsiPg, number>();
      for (const opsi of b.opsi) {
        hitungan.set(opsi.kunci, 0);
      }
      for (const p of pesertaSelesai) {
        const jwb = petaJawaban.get(`${p.idPeserta}:${b.idButir}`);
        const pilihan = jwb?.pilihanPg as HurufOpsiPg | null | undefined;
        if (pilihan && hitungan.has(pilihan)) {
          hitungan.set(pilihan, (hitungan.get(pilihan) ?? 0) + 1);
        }
      }
      const jumlahPemilihKunci = hitungan.get(kunciPg) ?? 0;
      distribusiPg = b.opsi.map((opsi) => {
        const jumlahPemilih = hitungan.get(opsi.kunci) ?? 0;
        const adalahKunci = opsi.kunci === kunciPg;
        return {
          kunci: opsi.kunci,
          teks: opsi.teks,
          adalahKunci,
          jumlahPemilih,
          persentase:
            nSelesai > 0 ? bulatkan2((jumlahPemilih / nSelesai) * 100) : 0,
          melebihiKunci: !adalahKunci && jumlahPemilih > jumlahPemilihKunci,
        };
      });
    }

    const jawabanSalahTersering: JawabanSalahFrekuensi[] = [];
    if (b.tipe === "isian_angka" || b.tipe === "isian_singkat") {
      const pekaHurufBesar =
        b.tipe === "isian_singkat"
          ? Boolean((b.kunci as KunciIsianSingkat).pekaHurufBesar)
          : false;
      const grup = new Map<string, { teks: string; jumlah: number }>();

      for (const p of pesertaSelesai) {
        const jwb = petaJawaban.get(`${p.idPeserta}:${b.idButir}`);
        const teksAsli = jwb?.jawabanTeks?.trim() ?? "";
        if (!teksAsli) continue;
        const poin = jwb?.skorPoin ?? 0;
        if (poin >= b.bobotPoin - 1e-6) continue;
        const kunciGrup =
          b.tipe === "isian_singkat" && !pekaHurufBesar
            ? teksAsli.replace(/\s+/g, " ").toLowerCase()
            : teksAsli.replace(/\s+/g, " ");
        const ada = grup.get(kunciGrup);
        if (ada) {
          ada.jumlah++;
        } else {
          grup.set(kunciGrup, {
            teks: teksAsli.replace(/\s+/g, " "),
            jumlah: 1,
          });
        }
      }

      const urut = Array.from(grup.values())
        .sort((a, c) =>
          c.jumlah !== a.jumlah
            ? c.jumlah - a.jumlah
            : a.teks.localeCompare(c.teks),
        )
        .slice(0, 5);
      for (const item of urut) {
        jawabanSalahTersering.push({
          teks: item.teks,
          jumlah: item.jumlah,
          persentase:
            nSelesai > 0 ? bulatkan2((item.jumlah / nSelesai) * 100) : 0,
        });
      }
    }

    const anomali: string[] = [];
    if (!b.isAnulir && nSelesai > 0) {
      if (tingkatKesukaran !== null && tingkatKesukaran < 0.2) {
        anomali.push(
          "Tingkat benar di bawah 20% — periksa kemungkinan salah kunci atau soal terlalu sukar.",
        );
      }
      if (dayaPembeda !== null && dayaPembeda < 0) {
        anomali.push(
          "Daya pembeda negatif — siswa kelompok bawah lebih banyak menjawab benar; periksa kunci jawaban.",
        );
      }
    }

    return {
      idButir: b.idButir,
      urutan: b.urutan,
      tipe: b.tipe,
      pertanyaanTeks: b.pertanyaanTeks,
      idGambarSoal: b.idGambarSoal,
      bobotPoin: b.bobotPoin,
      isAnulir: b.isAnulir,
      kunciRingkas: formatKunciRingkas(b),
      jumlahPeserta: nSelesai,
      jumlahMenjawab,
      jumlahKosong,
      jumlahBenar,
      rataRataPoin,
      tingkatKesukaran,
      kategoriKesukaran,
      dayaPembeda,
      distribusiPg,
      jawabanSalahTersering,
      anomali,
    };
  });

  const jumlahAnomali = analisisButir.filter(
    (item) => item.anomali.length > 0,
  ).length;

  return {
    jadwal,
    semesterTerkunci,
    kelas: {
      totalSiswaRombel: peserta.length,
      jumlahHadir,
      jumlahBelumMengerjakan,
      jumlahSelesai,
      jumlahMenungguUraian,
      jumlahSedangMengerjakan,
      rataRata,
      median,
      tertinggi,
      terendah,
      simpanganBaku,
      kkm: jadwal.kkm,
      nilaiMaks: jadwal.nilaiMaks,
      jumlahTuntas,
      jumlahRemedial,
      persentaseTuntas,
      sebaran,
      daftarTuntas,
      daftarRemedial,
      daftarBelumSelesai,
    },
    peserta: pesertaStatistik,
    butir: analisisButir,
    jumlahAnomali,
  };
}
