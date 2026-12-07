import {
  HURUF_OPSI_PG,
  type HurufOpsiPg,
  type TipeButirUjian,
} from "@/lib/validations/ujian-bank-soal";

export const PENANDA_KUNCI_INTERNAL = "[[KUNCI_TANDA]]";
const POLA_TOKEN_GAMBAR = /\[\[GAMBAR:([^\]]+)\]\]/g;

export interface GambarLokalImpor {
  key: string;
  bytes: Uint8Array;
  mimeType: string;
  namaBerkas: string;
}

export interface OpsiDrafImpor {
  kunci: HurufOpsiPg;
  teks: string;
  gambarLokal?: GambarLokalImpor | null;
}

export interface DrafButirImpor {
  idSementara: string;
  nomorAsli: number | null;
  tipe: TipeButirUjian;
  pertanyaanTeks: string;
  gambarSoal: GambarLokalImpor | null;
  opsi: OpsiDrafImpor[];
  kunciPg: HurufOpsiPg | null;
  kunciAngkaTeks: string;
  toleransiTeks: string;
  satuanAngka: string;
  variasiSingkatTeks: string;
  pedomanUraian: string;
  izinkanFotoJawaban: boolean;
  pembahasanTeks: string;
  bobotPoin: number;
  peringatan: string[];
}

export interface HasilParseImporSoal {
  draf: DrafButirImpor[];
  jumlahKunciTerpisahTerdeteksi: number;
  peringatanGlobal: string[];
}

function buatOpsiKosong(jumlah: 4 | 5 = 4): OpsiDrafImpor[] {
  return HURUF_OPSI_PG.slice(0, jumlah).map((kunci) => ({
    kunci,
    teks: "",
    gambarLokal: null,
  }));
}

function hurufPgSah(nilai: string): HurufOpsiPg | null {
  const atas = nilai.trim().toUpperCase();
  return (HURUF_OPSI_PG as readonly string[]).includes(atas)
    ? (atas as HurufOpsiPg)
    : null;
}

/**
 * Mengurai daftar kunci jawaban terpisah (di akhir dokumen atau kotak khusus).
 * Mendukung format per baris (`1. B`, `2) A`, `3 - C`, `4: D`, `5. E (ket)`),
 * berjejer (`1. B   2. A   3. D`, `1.B, 2.A, 3.C`), dan huruf polos satu per baris.
 */
export function parseDaftarKunciJawaban(
  teks: string,
): Map<number, HurufOpsiPg> {
  const hasil = new Map<number, HurufOpsiPg>();
  const bersih = teks.replace(/\r\n/g, "\n").trim();
  if (!bersih) return hasil;

  // Pola bernomor: `1. B`, `1) B`, `1 - B`, `1: B`, `1 = B`, `1.B`, `No. 1: B`
  const polaBernomor =
    /(?:^|[\s,;|\t])(?:No\.?\s*)?(\d{1,3})\s*(?:[.)\-:=]|\s)\s*([A-Ea-e])(?![A-Za-z0-9])/g;

  for (const cocok of bersih.matchAll(polaBernomor)) {
    const nomor = Number(cocok[1]);
    const huruf = hurufPgSah(cocok[2] ?? "");
    if (Number.isInteger(nomor) && nomor >= 1 && nomor <= 500 && huruf) {
      hasil.set(nomor, huruf);
    }
  }

  if (hasil.size > 0) return hasil;

  // Fallback: deretan huruf polos satu per baris (`B\nA\nD...`)
  const barisList = bersih
    .split("\n")
    .map((b) => b.trim())
    .filter(Boolean);
  const hurufPolos: HurufOpsiPg[] = [];
  for (const baris of barisList) {
    if (/^(?:KUNCI|JAWABAN)/i.test(baris)) continue;
    const cocok = /^\(?([A-Ea-e])\)?\.?$/.exec(baris);
    if (!cocok) return hasil;
    const h = hurufPgSah(cocok[1] ?? "");
    if (!h) return hasil;
    hurufPolos.push(h);
  }
  hurufPolos.forEach((h, idx) => {
    hasil.set(idx + 1, h);
  });

  return hasil;
}

function adalahJudulBagianKunci(baris: string): boolean {
  return /^(?:#+\s*)?(?:KUNCI\s+JAWABAN|KUNCI\s+SOAL|DAFTAR\s+KUNCI|KUNCI|JAWABAN)\s*:?\s*$/i.test(
    baris.trim(),
  );
}

function deteksiJudulTipeBagian(baris: string): TipeButirUjian | null {
  const rapi = baris
    .trim()
    .replace(/^[#*\-\s]+/, "")
    .replace(/[:\s]+$/, "")
    .toUpperCase();
  if (
    /^(?:(?:[A-Z]|[IVX]+)\.\s*)?(?:SOAL\s+)?(?:PILIHAN\s+GANDA|PG)$/.test(rapi)
  ) {
    return "pg";
  }
  if (
    /^(?:(?:[A-Z]|[IVX]+)\.\s*)?(?:SOAL\s+)?(?:URAIAN|ESAI|ESSAY)$/.test(rapi)
  ) {
    return "uraian";
  }
  if (/^(?:(?:[A-Z]|[IVX]+)\.\s*)?(?:SOAL\s+)?ISIAN\s+SINGKAT$/.test(rapi)) {
    return "isian_singkat";
  }
  if (/^(?:(?:[A-Z]|[IVX]+)\.\s*)?(?:SOAL\s+)?ISIAN\s+ANGKA$/.test(rapi)) {
    return "isian_angka";
  }

  // Kalimat petunjuk bagian naskah ujian Indonesia (bukan pertanyaan soal)
  if (rapi.length <= 160 && !rapi.includes("?")) {
    const awalanBagian =
      "(?:(?:BAGIAN\\s+)?(?:\\(?[A-Z0-9]{1,3}\\)?|[IVX]+|\\([IVX]+\\))\\s*[.):\\-]?\\s+)?";
    if (
      new RegExp(
        `^${awalanBagian}(?:PILIHLAH|BERILAH\\s+TANDA\\s+SILANG)\\b.*(?:A\\s*,\\s*B|JAWABAN\\s+YANG\\s+(?:PALING\\s+)?(?:BENAR|TEPAT)|PADA\\s+SOAL\\s+DI\\s*BAWAH|BERIKUT)`,
      ).test(rapi)
    ) {
      return "pg";
    }
    if (
      new RegExp(
        `^${awalanBagian}(?:JAWABLAH|URAIKANLAH|SELESAIKANLAH|KERJAKANLAH)\\s+(?:(?:PERTANYAAN|SOAL)(?:[- ]*(?:PERTANYAAN|SOAL))?\\s+)?(?:DI\\s*BAWAH|BERIKUT|DENGAN\\s+(?:BENAR|TEPAT|JELAS|SINGKAT))`,
      ).test(rapi)
    ) {
      return "uraian";
    }
  }
  return null;
}

function adalahBarisKunciSaja(baris: string): boolean {
  const rapi = baris.trim();
  if (!rapi) return false;
  if (/^[A-Ea-e]\s*[.)]\s+\S{2,}/.test(rapi)) return false;
  const peta = parseDaftarKunciJawaban(rapi);
  if (peta.size === 0) return false;
  const sisa = rapi
    .replace(
      /(?:^|[\s,;|\t])(?:No\.?\s*)?\d{1,3}\s*(?:[.)\-:=]|\s)\s*[A-Ea-e](?:\s*\([^)]*\))?/gi,
      "",
    )
    .replace(/[,;|\s.]/g, "");
  return sisa.length === 0;
}

function pisahkanBagianKunciAkhir(teks: string): {
  teksSoal: string;
  kunciAkhir: Map<number, HurufOpsiPg>;
} {
  const barisList = teks.replace(/\r\n/g, "\n").split("\n");

  // 1. Cari judul eksplisit KUNCI JAWABAN dari bawah ke atas
  for (let i = barisList.length - 1; i >= 0; i--) {
    if (adalahJudulBagianKunci(barisList[i] ?? "")) {
      const blokKunci = barisList.slice(i + 1).join("\n");
      const peta = parseDaftarKunciJawaban(blokKunci);
      if (peta.size > 0) {
        return {
          teksSoal: barisList.slice(0, i).join("\n"),
          kunciAkhir: peta,
        };
      }
    }
  }

  // 2. Tanpa judul: cek blok penutup berisi >= 2 baris kunci bernomor di akhir dokumen
  let akhirNonKosong = barisList.length - 1;
  while (akhirNonKosong >= 0 && !(barisList[akhirNonKosong] ?? "").trim()) {
    akhirNonKosong--;
  }
  let awalBlok = akhirNonKosong;
  let jumlahBarisKunci = 0;
  while (awalBlok >= 0) {
    const baris = (barisList[awalBlok] ?? "").trim();
    if (!baris) {
      if (jumlahBarisKunci >= 2) break;
      awalBlok--;
      continue;
    }
    if (adalahBarisKunciSaja(baris)) {
      jumlahBarisKunci++;
      awalBlok--;
    } else {
      break;
    }
  }

  if (jumlahBarisKunci >= 2) {
    const blokKunci = barisList
      .slice(awalBlok + 1, akhirNonKosong + 1)
      .join("\n");
    const peta = parseDaftarKunciJawaban(blokKunci);
    if (peta.size >= 2) {
      return {
        teksSoal: barisList.slice(0, awalBlok + 1).join("\n"),
        kunciAkhir: peta,
      };
    }
  }

  return { teksSoal: teks, kunciAkhir: new Map() };
}

function ekstrakGambarDariTeks(
  teks: string,
  gambarMap?: Map<string, GambarLokalImpor>,
): { teksBersih: string; gambarPertama: GambarLokalImpor | null } {
  let gambarPertama: GambarLokalImpor | null = null;
  const teksBersih = teks
    .replace(POLA_TOKEN_GAMBAR, (_, key: string) => {
      if (!gambarPertama && gambarMap) {
        gambarPertama = gambarMap.get(key) ?? null;
      }
      return "";
    })
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return { teksBersih, gambarPertama };
}

function punyaOpsiPg(barisList: ReadonlyArray<string>): boolean {
  let hitung = 0;
  for (const b of barisList) {
    if (/^\s*(?:\([A-Ea-e]\)|\*?\s*[A-Ea-e]\s*[.)])\s+\S/.test(b)) {
      hitung++;
    }
  }
  return hitung >= 2;
}

interface SegmenOpsi {
  kunci: HurufOpsiPg;
  teks: string;
  ditandaiKunci: boolean;
}

function pecahOpsiSatuBaris(baris: string): SegmenOpsi[] | null {
  // Tangkap satu atau lebih opsi di baris yang sama, mis. `A. Jakarta   B. Bandung`
  const pola =
    /(?:^|\t|\s{2,})(\*)?\s*(?:\(([A-Ea-e])\)|([A-Ea-e])\s*[.)])\s+/g;
  const kecocokan: Array<{
    indeksMulai: number;
    indeksIsi: number;
    kunci: HurufOpsiPg;
    bintang: boolean;
  }> = [];

  for (const m of baris.matchAll(pola)) {
    const huruf = hurufPgSah(m[2] ?? m[3] ?? "");
    if (!huruf) continue;
    kecocokan.push({
      indeksMulai: m.index ?? 0,
      indeksIsi: (m.index ?? 0) + m[0].length,
      kunci: huruf,
      bintang: Boolean(m[1]),
    });
  }

  if (kecocokan.length === 0) return null;

  // Pastikan opsi pertama berada di awal baris (setelah trim)
  const pertama = kecocokan[0];
  if (!pertama || baris.slice(0, pertama.indeksMulai).trim().length > 0) {
    return null;
  }

  // Pastikan huruf opsi tidak meloncat mundur (mis. B lalu A)
  const hasil: SegmenOpsi[] = [];
  let urutanTerakhir = -1;
  for (let i = 0; i < kecocokan.length; i++) {
    const cur = kecocokan[i];
    if (!cur) continue;
    const indeksHuruf = HURUF_OPSI_PG.indexOf(cur.kunci);
    if (indeksHuruf <= urutanTerakhir) return null;
    urutanTerakhir = indeksHuruf;
    const akhir = kecocokan[i + 1]?.indeksMulai ?? baris.length;
    const teks = baris.slice(cur.indeksIsi, akhir).trim();
    const ditandai = cur.bintang || teks.includes(PENANDA_KUNCI_INTERNAL);
    hasil.push({
      kunci: cur.kunci,
      teks: teks.replaceAll(PENANDA_KUNCI_INTERNAL, "").trim(),
      ditandaiKunci: ditandai,
    });
  }

  return hasil;
}

function pecahBarisOpsiMenempel(baris: string): string[] | null {
  // Tangani kasus salin-tempel Word saat opsi `a. ...b. ...c. ...d. ...` atau
  // `A. ...B. ...C. ...D. ...` menempel di akhir kalimat soal tanpa baris baru.
  for (const kapital of [false, true]) {
    const hurufUrut = kapital
      ? (["A", "B", "C", "D", "E"] as const)
      : (["a", "b", "c", "d", "e"] as const);
    const posisi: Array<{ mulai: number; setelahMarker: number }> = [];
    let cariDari = 0;

    for (let idx = 0; idx < hurufUrut.length; idx++) {
      const huruf = hurufUrut[idx];
      if (!huruf) break;
      const batasSebelumnya =
        idx === 0
          ? "(?:^|[^A-Za-z])"
          : kapital
            ? "(?:^|[^A-Z])"
            : "(?:^|[^a-z])";
      const re = new RegExp(
        `${batasSebelumnya}((?:\\*)?\\s*(?:\\(${huruf}\\)|${huruf}\\s*[.)])\\s+)`,
        "g",
      );
      re.lastIndex = cariDari;
      const cocok = re.exec(baris);
      if (!cocok || cocok[1] === undefined) {
        if (idx < 4) {
          posisi.length = 0;
        }
        break;
      }
      const mulaiMarker = cocok.index + cocok[0].length - cocok[1].length;
      const setelahMarker = cocok.index + cocok[0].length;
      if (idx > 0) {
        const prev = posisi[idx - 1];
        if (!prev || !baris.slice(prev.setelahMarker, mulaiMarker).trim()) {
          if (idx < 4) posisi.length = 0;
          break;
        }
      }
      posisi.push({ mulai: mulaiMarker, setelahMarker });
      cariDari = setelahMarker;
    }

    if (posisi.length >= 4) {
      const terakhir = posisi[posisi.length - 1];
      if (!terakhir || !baris.slice(terakhir.setelahMarker).trim()) continue;
      const hasil: string[] = [];
      const prefix = baris.slice(0, posisi[0]?.mulai ?? 0).trim();
      if (prefix) hasil.push(prefix);
      for (let i = 0; i < posisi.length; i++) {
        const cur = posisi[i];
        if (!cur) continue;
        const akhir = posisi[i + 1]?.mulai ?? baris.length;
        const potongan = baris.slice(cur.mulai, akhir).trim();
        if (potongan) hasil.push(potongan);
      }
      if (hasil.length >= 4) return hasil;
    }
  }
  return null;
}

function parseSatuBlokSoal(
  nomorAsli: number | null,
  barisBlok: string[],
  tipeDefault: TipeButirUjian,
  idSementara: string,
  kunciEksternal: HurufOpsiPg | null,
  gambarMap?: Map<string, GambarLokalImpor>,
): DrafButirImpor | null {
  const mentahGabung = barisBlok.join("\n").trim();
  if (!mentahGabung) return null;

  let tipeAktif: TipeButirUjian = tipeDefault;
  let teksKerja = mentahGabung;

  // Tag eksplisit di awal soal
  const tagCocok =
    /^\[(URAIAN|ESAI|ISIAN|ISIAN_SINGKAT|ANGKA|ISIAN_ANGKA|PG)\]\s*/i.exec(
      teksKerja,
    );
  if (tagCocok) {
    const tag = (tagCocok[1] ?? "").toUpperCase();
    if (tag === "URAIAN" || tag === "ESAI") tipeAktif = "uraian";
    else if (tag === "ISIAN" || tag === "ISIAN_SINGKAT")
      tipeAktif = "isian_singkat";
    else if (tag === "ANGKA" || tag === "ISIAN_ANGKA")
      tipeAktif = "isian_angka";
    else if (tag === "PG") tipeAktif = "pg";
    teksKerja = teksKerja.slice(tagCocok[0].length).trim();
  }

  const barisList: string[] = [];
  for (const b of teksKerja.split("\n")) {
    const terpecah = pecahBarisOpsiMenempel(b);
    if (terpecah) {
      barisList.push(...terpecah);
    } else {
      barisList.push(b);
    }
  }
  const barisPertanyaan: string[] = [];
  const opsiTerkumpul = new Map<
    HurufOpsiPg,
    { teksBaris: string[]; ditandai: boolean }
  >();
  let opsiAktif: HurufOpsiPg | null = null;
  let kunciInline: HurufOpsiPg | null = null;
  let pembahasanTeks = "";
  let bobotPoin = 1;
  let sedangPembahasan = false;

  for (const barisMentah of barisList) {
    const baris = barisMentah.trimEnd();
    const rapi = baris.trim();

    if (!rapi) {
      if (sedangPembahasan) pembahasanTeks += "\n";
      else if (opsiAktif === null && barisPertanyaan.length > 0) {
        barisPertanyaan.push("");
      }
      continue;
    }

    // Metadata inline: Bobot / Skor
    const bobotCocok =
      /^(?:Bobot|Skor|Poin)\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(rapi);
    if (bobotCocok) {
      const nilaiBobot = Number((bobotCocok[1] ?? "1").replace(",", "."));
      if (Number.isFinite(nilaiBobot) && nilaiBobot > 0 && nilaiBobot <= 1000) {
        bobotPoin = nilaiBobot;
      }
      sedangPembahasan = false;
      continue;
    }

    // Metadata inline: Kunci / Jawaban
    const kunciCocok =
      /^(?:Kunci(?:\s+Jawaban)?|Jawaban(?:\s+Benar)?)\s*[:=]\s*([A-Ea-e])(?:\s*[.)].*)?$/i.exec(
        rapi,
      );
    if (kunciCocok) {
      kunciInline = hurufPgSah(kunciCocok[1] ?? "");
      sedangPembahasan = false;
      continue;
    }

    // Metadata inline: Pembahasan
    const bahasCocok = /^(?:Pembahasan|Penjelasan)\s*[:=]\s*(.*)$/i.exec(rapi);
    if (bahasCocok) {
      pembahasanTeks = (bahasCocok[1] ?? "").trim();
      sedangPembahasan = true;
      continue;
    }

    if (sedangPembahasan) {
      pembahasanTeks = pembahasanTeks ? `${pembahasanTeks}\n${rapi}` : rapi;
      continue;
    }

    // Coba deteksi opsi PG di baris ini
    const segmenOpsi = pecahOpsiSatuBaris(rapi);
    if (segmenOpsi && segmenOpsi.length > 0) {
      for (const seg of segmenOpsi) {
        opsiTerkumpul.set(seg.kunci, {
          teksBaris: seg.teks ? [seg.teks] : [],
          ditandai: seg.ditandaiKunci,
        });
        opsiAktif = seg.kunci;
      }
      continue;
    }

    if (opsiAktif !== null) {
      const target = opsiTerkumpul.get(opsiAktif);
      if (target) {
        if (rapi.includes(PENANDA_KUNCI_INTERNAL)) target.ditandai = true;
        target.teksBaris.push(
          rapi.replaceAll(PENANDA_KUNCI_INTERNAL, "").trim(),
        );
      }
      continue;
    }

    barisPertanyaan.push(rapi.replaceAll(PENANDA_KUNCI_INTERNAL, ""));
  }

  const { teksBersih: pertanyaanTeks, gambarPertama: gambarSoal } =
    ekstrakGambarDariTeks(barisPertanyaan.join("\n"), gambarMap);

  const jumlahOpsi = opsiTerkumpul.size;
  const punyaMin4Opsi =
    jumlahOpsi >= 4 &&
    (["A", "B", "C", "D"] as const).every((h) => opsiTerkumpul.has(h));

  if (!pertanyaanTeks && !gambarSoal) return null;

  const peringatan: string[] = [];

  if (punyaMin4Opsi && (tipeAktif === "pg" || !tagCocok)) {
    const hurufDipakai = opsiTerkumpul.has("E")
      ? HURUF_OPSI_PG
      : HURUF_OPSI_PG.slice(0, 4);
    const opsi: OpsiDrafImpor[] = hurufDipakai.map((huruf) => {
      const data = opsiTerkumpul.get(huruf);
      const { teksBersih, gambarPertama } = ekstrakGambarDariTeks(
        (data?.teksBaris ?? []).join(" "),
        gambarMap,
      );
      return {
        kunci: huruf,
        teks: teksBersih,
        gambarLokal: gambarPertama,
      };
    });

    const ditandaiList = hurufDipakai.filter(
      (h) => opsiTerkumpul.get(h)?.ditandai,
    );
    const kunciDariTanda =
      ditandaiList.length === 1 ? (ditandaiList[0] ?? null) : null;

    // Prioritas kunci: 1. Terpisah (kotak / akhir dokumen), 2. Inline, 3. Tanda bold/highlight/bintang tunggal
    const kunciPg = kunciEksternal ?? kunciInline ?? kunciDariTanda ?? null;
    if (!kunciPg) {
      peringatan.push("Kunci jawaban belum terdeteksi.");
    }
    if (opsi.some((o) => !o.teks && !o.gambarLokal)) {
      peringatan.push("Ada opsi pilihan ganda yang masih kosong.");
    }

    return {
      idSementara,
      nomorAsli,
      tipe: "pg",
      pertanyaanTeks,
      gambarSoal,
      opsi,
      kunciPg,
      kunciAngkaTeks: "",
      toleransiTeks: "0",
      satuanAngka: "",
      variasiSingkatTeks: "",
      pedomanUraian: "",
      izinkanFotoJawaban: false,
      pembahasanTeks: pembahasanTeks.trim(),
      bobotPoin,
      peringatan,
    };
  }

  // Jika tipe PG namun opsi < 4, tetap beri opsi kosong atau ubah ke uraian sesuai konteks
  if (jumlahOpsi > 0 && !punyaMin4Opsi && tipeDefault === "pg") {
    const opsi = buatOpsiKosong(4).map((item) => {
      const data = opsiTerkumpul.get(item.kunci);
      if (!data) return item;
      const { teksBersih, gambarPertama } = ekstrakGambarDariTeks(
        data.teksBaris.join(" "),
        gambarMap,
      );
      return {
        kunci: item.kunci,
        teks: teksBersih,
        gambarLokal: gambarPertama,
      };
    });
    peringatan.push("Opsi pilihan ganda kurang dari 4 (A–D).");
    if (!kunciEksternal && !kunciInline) {
      peringatan.push("Kunci jawaban belum terdeteksi.");
    }
    return {
      idSementara,
      nomorAsli,
      tipe: "pg",
      pertanyaanTeks,
      gambarSoal,
      opsi,
      kunciPg: kunciEksternal ?? kunciInline ?? null,
      kunciAngkaTeks: "",
      toleransiTeks: "0",
      satuanAngka: "",
      variasiSingkatTeks: "",
      pedomanUraian: "",
      izinkanFotoJawaban: false,
      pembahasanTeks: pembahasanTeks.trim(),
      bobotPoin,
      peringatan,
    };
  }

  // Non-PG (default uraian bila tanpa opsi A-D)
  const tipeNonPg: TipeButirUjian = tipeAktif === "pg" ? "uraian" : tipeAktif;

  return {
    idSementara,
    nomorAsli,
    tipe: tipeNonPg,
    pertanyaanTeks,
    gambarSoal,
    opsi: buatOpsiKosong(4),
    kunciPg: null,
    kunciAngkaTeks: "",
    toleransiTeks: "0",
    satuanAngka: "",
    variasiSingkatTeks: "",
    pedomanUraian: "",
    izinkanFotoJawaban: false,
    pembahasanTeks: pembahasanTeks.trim(),
    bobotPoin,
    peringatan,
  };
}

/**
 * Mengurai teks/markdown soal (dari Word, Google Docs, atau `.docx`) menjadi
 * daftar draf terstruktur, lengkap dengan deteksi kunci jawaban terpisah.
 */
export function parseImporSoalDariTeks(
  teks: string,
  opsi?: {
    kunciTerpisah?: string;
    gambarMap?: Map<string, GambarLokalImpor>;
  },
): HasilParseImporSoal {
  const peringatanGlobal: string[] = [];
  const bersih = teks.replace(/\r\n/g, "\n").trim();
  if (!bersih) {
    return { draf: [], jumlahKunciTerpisahTerdeteksi: 0, peringatanGlobal };
  }

  const kunciManual = opsi?.kunciTerpisah
    ? parseDaftarKunciJawaban(opsi.kunciTerpisah)
    : new Map<number, HurufOpsiPg>();

  const { teksSoal, kunciAkhir } = pisahkanBagianKunciAkhir(bersih);

  // Gabungkan kunci: manual dari kotak khusus menimpa kunci akhir dokumen
  const petaKunci = new Map<number, HurufOpsiPg>(kunciAkhir);
  for (const [nomor, huruf] of kunciManual) {
    petaKunci.set(nomor, huruf);
  }

  const barisList = teksSoal.split("\n");
  interface BlokMentah {
    nomorAsli: number | null;
    baris: string[];
    tipeDefault: TipeButirUjian;
  }

  const blokList: BlokMentah[] = [];
  let blokAktif: BlokMentah | null = null;
  let tipeBagian: TipeButirUjian = "pg";
  let nomorSoalTerakhir = 0;
  let pemisahNomorUtama: string | null = null;
  let dalamSubDaftar = false;
  let nomorSubTerakhir = 0;

  const tutupBlok = () => {
    if (blokAktif?.baris.some((b) => b.trim() !== "")) {
      blokList.push(blokAktif);
    }
    blokAktif = null;
    dalamSubDaftar = false;
    nomorSubTerakhir = 0;
  };

  for (let i = 0; i < barisList.length; i++) {
    const baris = barisList[i] ?? "";
    const rapi = baris.trim();

    if (rapi) {
      const tipeBaru = deteksiJudulTipeBagian(rapi);
      if (tipeBaru) {
        tutupBlok();
        tipeBagian = tipeBaru;
        nomorSoalTerakhir = 0;
        pemisahNomorUtama = null;
        continue;
      }
    }

    const cocokNomor = /^(?:(?:No\.?|Soal)\s*)?(\d{1,3})\s*([.)])\s*(.*)$/.exec(
      rapi,
    );

    if (cocokNomor) {
      const nomor = Number(cocokNomor[1]);
      const pemisah = cocokNomor[2] ?? ".";
      const sisa = (cocokNomor[3] ?? "").trim();

      if (blokAktif === null) {
        nomorSoalTerakhir = nomor;
        pemisahNomorUtama = pemisah;
        blokAktif = {
          nomorAsli: nomor,
          baris: sisa ? [sisa] : [],
          tipeDefault: tipeBagian,
        };
        continue;
      }

      // Lindungi sub-daftar bernomor di dalam wacana soal PG (mis. `1. ... 2. ...`
      // atau `1) ... 2) ...` sebelum opsi A-D). Pada bagian uraian atau jika blok
      // aktif sudah punya opsi PG, nomor baru selalu memulai soal baru.
      const adalahBlokPg = blokAktif.tipeDefault === "pg";
      const belumPunyaOpsi = adalahBlokPg && !punyaOpsiPg(blokAktif.baris);
      const adalahResetKeSatu =
        belumPunyaOpsi && nomor === 1 && nomorSoalTerakhir >= 1;
      const pemisahBerbedaDalamStem =
        belumPunyaOpsi &&
        pemisahNomorUtama !== null &&
        pemisah !== pemisahNomorUtama &&
        nomor <= 10;
      const lanjutSubDaftar =
        dalamSubDaftar &&
        belumPunyaOpsi &&
        nomor <= 10 &&
        (pemisah !== pemisahNomorUtama || nomor === nomorSubTerakhir + 1);

      if (adalahResetKeSatu || pemisahBerbedaDalamStem || lanjutSubDaftar) {
        dalamSubDaftar = true;
        nomorSubTerakhir = nomor;
        blokAktif.baris.push(rapi);
        continue;
      }

      // Nomor baru dianggap soal baru
      tutupBlok();
      nomorSoalTerakhir = nomor;
      if (pemisahNomorUtama === null) pemisahNomorUtama = pemisah;
      blokAktif = {
        nomorAsli: nomor,
        baris: sisa ? [sisa] : [],
        tipeDefault: tipeBagian,
      };
      continue;
    }

    if (blokAktif === null) {
      if (!rapi) continue;
      blokAktif = {
        nomorAsli: null,
        baris: [baris],
        tipeDefault: tipeBagian,
      };
    } else {
      blokAktif.baris.push(baris);
    }
  }
  tutupBlok();

  // Abaikan kop surat / petunjuk pembuka tanpa nomor sebelum soal bernomor pertama
  const indeksBernomorPertama = blokList.findIndex((b) => b.nomorAsli !== null);
  const blokTersaring =
    indeksBernomorPertama > 0
      ? blokList.filter(
          (b, idx) =>
            idx >= indeksBernomorPertama ||
            b.nomorAsli !== null ||
            punyaOpsiPg(b.baris),
        )
      : blokList;

  // Jika bagian uraian berisi beberapa pertanyaan tanpa nomor (mis. memakai
  // bullet/paragraf polos setelah instruksi "Jawablah pertanyaan di bawah ini"),
  // pecah menjadi butir uraian terpisah per baris pertanyaan.
  const blokFinal: BlokMentah[] = [];
  for (const blok of blokTersaring) {
    if (blok.nomorAsli === null && blok.tipeDefault === "uraian") {
      const barisNonKosong = blok.baris.map((b) => b.trim()).filter(Boolean);
      const adalahKalimatTanya = (teksBaris: string) =>
        /(?:\?|…|\.{3,}|!)\s*$/.test(teksBaris) &&
        !/^(?:Bobot|Skor|Poin|Kunci|Jawaban|Pembahasan|Penjelasan)\s*[:=]/i.test(
          teksBaris,
        );
      const jumlahTanya = barisNonKosong.filter(adalahKalimatTanya).length;
      if (jumlahTanya >= 2) {
        let buf: string[] = [];
        let urutUraian = 0;
        for (const b of barisNonKosong) {
          buf.push(b);
          if (adalahKalimatTanya(b)) {
            urutUraian++;
            blokFinal.push({
              nomorAsli: urutUraian,
              baris: buf,
              tipeDefault: "uraian",
            });
            buf = [];
          }
        }
        if (buf.length > 0) {
          if (blokFinal.length > 0) {
            blokFinal[blokFinal.length - 1]?.baris.push(...buf);
          } else {
            blokFinal.push({
              nomorAsli: 1,
              baris: buf,
              tipeDefault: "uraian",
            });
          }
        }
        continue;
      }
    }
    blokFinal.push(blok);
  }

  const draf: DrafButirImpor[] = [];
  for (let idx = 0; idx < blokFinal.length; idx++) {
    const blok = blokFinal[idx];
    if (!blok) continue;
    const kunciDariPeta =
      (blok.nomorAsli !== null ? petaKunci.get(blok.nomorAsli) : undefined) ??
      petaKunci.get(idx + 1) ??
      null;

    const item = parseSatuBlokSoal(
      blok.nomorAsli,
      blok.baris,
      blok.tipeDefault,
      `draf-${idx + 1}`,
      kunciDariPeta,
      opsi?.gambarMap,
    );
    if (item) draf.push(item);
  }

  return {
    draf,
    jumlahKunciTerpisahTerdeteksi: petaKunci.size,
    peringatanGlobal,
  };
}

/**
 * Menerapkan daftar kunci jawaban terpisah ke daftar draf secara langsung.
 */
export function terapkanKunciTerpisahKeDraf(
  drafList: ReadonlyArray<DrafButirImpor>,
  teksKunci: string,
): { draf: DrafButirImpor[]; jumlahCocok: number } {
  const peta = parseDaftarKunciJawaban(teksKunci);
  if (peta.size === 0) {
    return { draf: [...drafList], jumlahCocok: 0 };
  }

  let jumlahCocok = 0;
  const baru = drafList.map((item, idx) => {
    if (item.tipe !== "pg") return item;
    const kunciBaru =
      (item.nomorAsli !== null ? peta.get(item.nomorAsli) : undefined) ??
      peta.get(idx + 1);
    if (!kunciBaru) return item;
    jumlahCocok++;
    const opsiValid = item.opsi.some((o) => o.kunci === kunciBaru);
    if (!opsiValid) return item;

    return {
      ...item,
      kunciPg: kunciBaru,
      peringatan: item.peringatan.filter(
        (p) => p !== "Kunci jawaban belum terdeteksi.",
      ),
    };
  });

  return { draf: baru, jumlahCocok };
}

/**
 * Auto-pecah 1 soal PG dari kotak pertanyaan EditorButirSoal.
 * Mengembalikan hasil hanya jika pertanyaan terisi dan minimal 4 opsi valid (A–D/E) ditemukan.
 */
export function pecahSatuSoalPg(teks: string): {
  pertanyaanTeks: string;
  opsi: Array<{ kunci: HurufOpsiPg; teks: string }>;
  kunciJawaban: HurufOpsiPg | null;
} | null {
  const bersih = teks.replace(/\r\n/g, "\n").trim();
  if (!bersih) return null;

  // Hilangkan nomor soal di awal bila ikut tertempel (`1. ...`)
  const tanpaNomor = bersih.replace(
    /^(?:(?:No\.?|Soal)\s*)?\d{1,3}\s*[.)]\s+/,
    "",
  );
  const draf = parseSatuBlokSoal(
    1,
    tanpaNomor.split("\n"),
    "pg",
    "pecah-1",
    null,
  );
  if (!draf || draf.tipe !== "pg" || !draf.pertanyaanTeks.trim()) {
    return null;
  }

  const opsiTerisi = draf.opsi.filter((o) => o.teks.trim().length > 0);
  if (opsiTerisi.length < 4) return null;

  return {
    pertanyaanTeks: draf.pertanyaanTeks,
    opsi: draf.opsi.map((o) => ({ kunci: o.kunci, teks: o.teks })),
    kunciJawaban: draf.kunciPg,
  };
}

function dekodeEntitasHtml(teks: string): string {
  const peta: Record<string, string> = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&ndash;": "-",
    "&mdash;": "-",
    "&minus;": "-",
    "&times;": "×",
    "&divide;": "÷",
    "&plusmn;": "±",
    "&le;": "≤",
    "&ge;": "≥",
    "&ne;": "≠",
    "&deg;": "°",
  };
  return teks
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|#39|apos|ndash|mdash|minus|times|divide|plusmn|le|ge|ne|deg);/gi,
      (m) => peta[m.toLowerCase()] ?? m,
    )
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    });
}

function indeksKeHuruf(indeks: number, besar: boolean): string {
  const kode = (besar ? 65 : 97) + (indeks % 26);
  return String.fromCharCode(kode);
}

function konversiTabelHtmlKeMarkdown(tabelHtml: string): string {
  const barisMatches = Array.from(
    tabelHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi),
  );
  const barisSel: string[][] = [];

  for (const m of barisMatches) {
    const selMatches = Array.from(
      (m[1] ?? "").matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi),
    );
    if (selMatches.length === 0) continue;
    const selList = selMatches.map((s) =>
      dekodeEntitasHtml(
        (s[1] ?? "")
          .replace(/<br\s*\/?>/gi, " ")
          .replace(/<\/p>\s*<p[^>]*>/gi, " ")
          .replace(/<[^>]+>/g, ""),
      )
        .replace(/\|/g, "\\|")
        .replace(/\s+/g, " ")
        .trim(),
    );
    barisSel.push(selList);
  }

  if (barisSel.length === 0) return "";
  const maksKolom = Math.max(...barisSel.map((b) => b.length));
  if (maksKolom < 2) {
    // Tabel 1 kolom dirender sebagai paragraf biasa agar kompatibel dengan parse-teks-soal.ts
    return `\n${barisSel
      .map((b) => b[0] ?? "")
      .filter(Boolean)
      .join("\n")}\n`;
  }

  const normalisasiBaris = (sel: string[]) =>
    Array.from({ length: maksKolom }, (_, idx) => sel[idx] ?? "");

  const header = normalisasiBaris(barisSel[0] ?? []);
  const pemisah = Array.from({ length: maksKolom }, () => "---");
  const isi = barisSel.slice(1).map(normalisasiBaris);

  const barisMd = [
    `| ${header.join(" | ")} |`,
    `| ${pemisah.join(" | ")} |`,
    ...isi.map((r) => `| ${r.join(" | ")} |`),
  ];

  return `\n\n${barisMd.join("\n")}\n\n`;
}

/**
 * Mengekstrak teks terstruktur dari clipboard HTML Microsoft Word / Google Docs.
 * Menjaga auto-numbering `<ol>/<li>`, mengonversi `<table>` ke Markdown, dan
 * menandai opsi yang seluruhnya ditebalkan/disorot sebagai kandidat kunci.
 */
export function ekstrakTeksDariHtmlWord(html: string): string {
  if (!html.trim()) return "";

  let kerja = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");

  // Konversi tabel terlebih dahulu
  kerja = kerja.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) =>
    konversiTabelHtmlKeMarkdown(tbl),
  );

  // Konversi daftar <ol> / <ul> secara rekursif dari bagian terdalam ke luar
  let berubah = true;
  let iterasi = 0;
  while (berubah && iterasi < 10) {
    berubah = false;
    iterasi++;
    kerja = kerja.replace(
      /<(ol|ul)\b([^>]*)>((?:(?!<(?:ol|ul)\b)[\s\S])*?)<\/\1>/gi,
      (_, tag: string, attr: string, isi: string) => {
        berubah = true;
        const typeCocok = /type=["']?([1aAiI])["']?/i.exec(attr);
        const listStyle = /list-style-type\s*:\s*([a-z-]+)/i.exec(attr);
        const jenis = (typeCocok?.[1] ?? listStyle?.[1] ?? "").toLowerCase();
        const startCocok = /start=["']?(\d+)["']?/i.exec(attr);
        let counter = startCocok ? Math.max(1, Number(startCocok[1])) : 1;

        const diganti = isi.replace(
          /<li\b([^>]*)>([\s\S]*?)<\/li>/gi,
          (__, liAttr: string, liIsi: string) => {
            let awalan = "";
            if (tag.toLowerCase() === "ol") {
              if (jenis === "a" && typeCocok?.[1] === "A") {
                awalan = `${indeksKeHuruf(counter - 1, true)}. `;
              } else if (
                jenis === "a" ||
                jenis === "lower-alpha" ||
                jenis === "lower-latin"
              ) {
                awalan = `${indeksKeHuruf(counter - 1, false)}. `;
              } else if (jenis === "upper-alpha" || jenis === "upper-latin") {
                awalan = `${indeksKeHuruf(counter - 1, true)}. `;
              } else {
                awalan = `${counter}. `;
              }
              counter++;
            }
            const isiBersih = tandaiBoldHighlightOpsiHtml(
              `${liAttr.includes("font-weight:bold") ? `<b>${liIsi}</b>` : liIsi}`,
            );
            const polosLi = dekodeEntitasHtml(
              isiBersih.replace(/<[^>]+>/g, ""),
            ).trim();
            const sudahPunyaNomor =
              /^(?:\([A-Ea-e]\)|[A-Ea-e]\s*[.)]|\d{1,3}\s*[.)])\s+/.test(
                polosLi,
              );
            return `${sudahPunyaNomor ? "" : awalan}${isiBersih}\n`;
          },
        );
        return `\n${diganti}\n`;
      },
    );
  }

  // Tandai paragraf opsi yang seluruhnya ditebalkan atau disorot
  kerja = kerja.replace(
    /<(p|div)\b([^>]*)>([\s\S]*?)<\/\1>/gi,
    (_, _tag: string, attr: string, isi: string) => {
      const gayaSorot =
        /background(?:-color)?\s*:\s*(?!transparent|none|inherit|initial|#fff|#ffffff|white|rgb\(255,\s*255,\s*255\))/i.test(
          attr,
        ) || /mso-highlight/i.test(attr);
      const diproses = tandaiBoldHighlightOpsiHtml(
        gayaSorot ? `<b>${isi}</b>` : isi,
      );
      return `${diproses}\n`;
    },
  );

  kerja = kerja
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const terdekode = dekodeEntitasHtml(kerja)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return terdekode;
}

function tandaiBoldHighlightOpsiHtml(isiHtml: string): string {
  const polos = dekodeEntitasHtml(
    isiHtml.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .trim();

  // Hanya beri tanda jika teks terlihat seperti opsi PG (`A. ...` atau teks pendek) dan seluruh isi dibungkus bold/highlight
  const cocokOpsi = /^(?:\([A-Ea-e]\)|[A-Ea-e]\s*[.)])\s+\S/.test(polos);
  if (!cocokOpsi) return isiHtml;

  const tanpaSpan = isiHtml
    .replace(/<\/?(?:p|div|span|font|o:p)\b[^>]*>/gi, "")
    .trim();
  const seluruhBold =
    /^<(?:b|strong|mark)\b[^>]*>[\s\S]*<\/(?:b|strong|mark)>$/i.test(
      tanpaSpan,
    ) ||
    /^(?:<span\b[^>]*(?:font-weight\s*:\s*(?:bold|700)|background(?:-color)?\s*:|mso-highlight)[^>]*>[\s\S]*<\/span>)$/i.test(
      isiHtml.trim(),
    );

  if (seluruhBold) {
    return `${polos} ${PENANDA_KUNCI_INTERNAL}`;
  }
  return isiHtml;
}
