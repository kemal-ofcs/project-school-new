import { describe, expect, test } from "bun:test";
import {
  ekstrakTeksDariHtmlWord,
  parseDaftarKunciJawaban,
  parseImporSoalDariTeks,
  pecahSatuSoalPg,
  terapkanKunciTerpisahKeDraf,
} from "./impor-soal-parser";

describe("parseDaftarKunciJawaban", () => {
  test("mengurai kunci per baris, berjejer, dan huruf polos", () => {
    const perBaris = parseDaftarKunciJawaban(
      "1. B\n2) A\n3 - C\n4: D\n5. E (penjelasan singkat)",
    );
    expect(perBaris.get(1)).toBe("B");
    expect(perBaris.get(2)).toBe("A");
    expect(perBaris.get(3)).toBe("C");
    expect(perBaris.get(4)).toBe("D");
    expect(perBaris.get(5)).toBe("E");

    const berjejer = parseDaftarKunciJawaban(
      "1. B   2. A   3. D   4. C\n5.E, 6.A; 7) B",
    );
    expect(berjejer.get(1)).toBe("B");
    expect(berjejer.get(2)).toBe("A");
    expect(berjejer.get(3)).toBe("D");
    expect(berjejer.get(4)).toBe("C");
    expect(berjejer.get(5)).toBe("E");
    expect(berjejer.get(6)).toBe("A");
    expect(berjejer.get(7)).toBe("B");

    const polos = parseDaftarKunciJawaban("B\nA\nD\nC");
    expect(polos.get(1)).toBe("B");
    expect(polos.get(2)).toBe("A");
    expect(polos.get(3)).toBe("D");
    expect(polos.get(4)).toBe("C");
  });
});

describe("parseImporSoalDariTeks", () => {
  test("mengurai PG 4 & 5 opsi, opsi 2 kolom, dan kunci terpisah di akhir dokumen", () => {
    const teks = `
1. Ibu kota Provinsi Jawa Tengah adalah...
A. Surabaya    B. Semarang
C. Bandung     D. Yogyakarta

2. Planet terdekat dengan Matahari adalah...
a) Venus
b) Bumi
c) Merkurius
d) Mars
e) Jupiter

KUNCI JAWABAN
1. B   2. C
`;
    const hasil = parseImporSoalDariTeks(teks);
    expect(hasil.draf).toHaveLength(2);
    expect(hasil.jumlahKunciTerpisahTerdeteksi).toBe(2);

    const s1 = hasil.draf[0];
    expect(s1?.tipe).toBe("pg");
    expect(s1?.opsi.map((o) => o.teks)).toEqual([
      "Surabaya",
      "Semarang",
      "Bandung",
      "Yogyakarta",
    ]);
    expect(s1?.kunciPg).toBe("B");
    expect(s1?.peringatan).toEqual([]);

    const s2 = hasil.draf[1];
    expect(s2?.opsi).toHaveLength(5);
    expect(s2?.opsi[2]?.teks).toBe("Merkurius");
    expect(s2?.kunciPg).toBe("C");
  });

  test("mengenali kunci akhir tanpa judul dan prioritas kotak kunci manual", () => {
    const teks = `
1. Hasil 2 + 3 adalah...
(A) 4
(B) 5
(C) 6
(D) 7
Kunci: A

2. Hasil 5 x 2 adalah...
(A) 8
(B) 9
(C) 10
(D) 11

1. B
2. C
`;
    const tanpaManual = parseImporSoalDariTeks(teks);
    expect(tanpaManual.draf).toHaveLength(2);
    // Kunci akhir dokumen memprioritaskan kunci terpisah di atas inline
    expect(tanpaManual.draf[0]?.kunciPg).toBe("B");
    expect(tanpaManual.draf[1]?.kunciPg).toBe("C");

    // Kotak kunci manual menang di atas segalanya
    const denganManual = parseImporSoalDariTeks(teks, {
      kunciTerpisah: "1. D\n2. A",
    });
    expect(denganManual.draf[0]?.kunciPg).toBe("D");
    expect(denganManual.draf[1]?.kunciPg).toBe("A");
  });

  test("melindungi sub-daftar bernomor di dalam wacana soal PG", () => {
    const teks = `
1. Perhatikan pernyataan berikut:
1) Matahari terbit di timur
2) Air mendidih pada suhu 100 derajat C
3) Bumi berbentuk kubus
Pernyataan yang benar ditunjukkan oleh nomor...
A. 1 dan 2
B. 1 dan 3
C. 2 dan 3
D. Semua benar

2. Ibu kota Indonesia adalah...
A. Bandung
B. Jakarta
C. Medan
D. Surabaya
`;
    const hasil = parseImporSoalDariTeks(teks);
    expect(hasil.draf).toHaveLength(2);
    expect(hasil.draf[0]?.pertanyaanTeks).toContain(
      "1) Matahari terbit di timur",
    );
    expect(hasil.draf[0]?.pertanyaanTeks).toContain("3) Bumi berbentuk kubus");
    expect(hasil.draf[0]?.opsi).toHaveLength(4);
    expect(hasil.draf[0]?.peringatan).toContain(
      "Kunci jawaban belum terdeteksi.",
    );
    expect(hasil.draf[1]?.pertanyaanTeks).toBe("Ibu kota Indonesia adalah...");
  });

  test("mengurai campuran PG dan Uraian dalam satu dokumen", () => {
    const teks = `
1. Warna daun disebabkan oleh zat...
A. Klorofil
B. Hemoglobin
C. Melanin
D. Karoten
Kunci: A
Pembahasan: Klorofil adalah zat hijau daun.
Bobot: 2

URAIAN
2. Jelaskan secara singkat proses terjadinya hujan!
Bobot: 10
`;
    const hasil = parseImporSoalDariTeks(teks);
    expect(hasil.draf).toHaveLength(2);
    expect(hasil.draf[0]?.tipe).toBe("pg");
    expect(hasil.draf[0]?.kunciPg).toBe("A");
    expect(hasil.draf[0]?.pembahasanTeks).toBe(
      "Klorofil adalah zat hijau daun.",
    );
    expect(hasil.draf[0]?.bobotPoin).toBe(2);

    expect(hasil.draf[1]?.tipe).toBe("uraian");
    expect(hasil.draf[1]?.bobotPoin).toBe(10);
  });

  test("terapkanKunciTerpisahKeDraf memperbarui kunci secara langsung", () => {
    const awal = parseImporSoalDariTeks(
      "1. Soal A\nA. 1\nB. 2\nC. 3\nD. 4\n2. Soal B\nA. 5\nB. 6\nC. 7\nD. 8",
    );
    expect(awal.draf[0]?.kunciPg).toBeNull();
    const diperbarui = terapkanKunciTerpisahKeDraf(awal.draf, "1. B\n2. D");
    expect(diperbarui.jumlahCocok).toBe(2);
    expect(diperbarui.draf[0]?.kunciPg).toBe("B");
    expect(diperbarui.draf[1]?.kunciPg).toBe("D");
    expect(diperbarui.draf[0]?.peringatan).toEqual([]);
  });
});

describe("ekstrakTeksDariHtmlWord & pecahSatuSoalPg", () => {
  test("mengonversi HTML Word (<ol>/<li>, <table>, opsi bold tunggal) menjadi teks terstruktur", () => {
    const html = `
      <html><body>
        <ol type="1">
          <li>Perhatikan tabel berikut:
            <table>
              <tr><th>Hari</th><th>Suhu</th></tr>
              <tr><td>Senin</td><td>30</td></tr>
            </table>
            <ol type="a">
              <li>28 derajat</li>
              <li><b>B. 30 derajat</b></li>
              <li>32 derajat</li>
              <li>34 derajat</li>
            </ol>
          </li>
        </ol>
      </body></html>
    `;
    const teks = ekstrakTeksDariHtmlWord(html);
    expect(teks).toContain("| Hari | Suhu |");
    expect(teks).toContain("| --- | --- |");
    expect(teks).toContain("| Senin | 30 |");

    const parsed = parseImporSoalDariTeks(teks);
    expect(parsed.draf).toHaveLength(1);
    expect(parsed.draf[0]?.kunciPg).toBe("B");
    expect(parsed.draf[0]?.opsi[1]?.teks).toBe("30 derajat");
  });

  test("tidak salah mendeteksi kunci jika semua opsi ditebalkan", () => {
    const html = `
      <p>1. Contoh soal?</p>
      <p><b>A. Satu</b></p>
      <p><b>B. Dua</b></p>
      <p><b>C. Tiga</b></p>
      <p><b>D. Empat</b></p>
    `;
    const teks = ekstrakTeksDariHtmlWord(html);
    const parsed = parseImporSoalDariTeks(teks);
    expect(parsed.draf[0]?.kunciPg).toBeNull();
  });

  test("pecahSatuSoalPg memecah 1 soal PG valid dan menolak teks tanpa 4 opsi", () => {
    const valid = pecahSatuSoalPg(
      "1. Siapa presiden pertama RI?\nA. Hatta\nB. Soekarno\nC. Habibie\nD. Gus Dur\nKunci: B",
    );
    expect(valid).not.toBeNull();
    expect(valid?.pertanyaanTeks).toBe("Siapa presiden pertama RI?");
    expect(valid?.opsi).toHaveLength(4);
    expect(valid?.kunciJawaban).toBe("B");

    const invalid = pecahSatuSoalPg("Hanya pertanyaan uraian tanpa opsi.");
    expect(invalid).toBeNull();
  });

  test("mengabaikan kop surat, memecah opsi menempel, melindungi sub-daftar titik, dan memisahkan bagian uraian naskah ujian nyata", () => {
    const teks = `
| [[GAMBAR:img-1]] | YAYASAN PENDIDIKAN MEKARSARI SMP MEKARSARI 01 |
| --- | --- |

Pilihlah a, b, c, atau d pada soal di bawah ini dengan tepat!
1. PLDV adalah…
a. Persamaan linear satu variable
b. Persamaan linear dua variabel
c. Persamaan linear tiga variabel
d. Semua salah

2. Perhatikan persamaan-persamaan berikut !(i) 3p + 5q = 10(II) 2x² - 3y = 6Yang bukan merupakan persamaan linear dua variabel adalah ....a. (i)b. (II)c. (III)d. (IV)

3. Penyelesaian dari sistem persamaan 2x−3y=−13 dan x+2y=4 adalah ⋯⋅A. x=−2 dan y=−3B. x=−2 dan y=3C. x=2 dan y=−3D. x=2 dan y=3

4. Perhatikan pernyataan berikut ini!
1. Rusuk kubus berukuran sama panjang
2. Diagonal bidang/sisi sama panjang
3. Sisi kubus berbentuk persegi panjang
4. Diagonal bidang sama besar dengan diagonal ruang
Berdasarkan pernyataan di atas, sifat kubus ditunjukkan oleh pernyataan nomor...
a. 1 dan 2\t\tC.   1 dan 3
b. 2 dan 4\t\tD.   3 dan 4

Jawablah pertanyaan di bawah ini dengan benar!
1. Harga 1 kg jeruk adalah Rp18.000,00. Berapakah harga 1 kg apel?
2. Sebuah kolam renang berbentuk balok. Berapa liter air yang diperlukan?
`;
    const hasil = parseImporSoalDariTeks(teks);
    expect(hasil.draf).toHaveLength(6);

    // Kop surat + petunjuk tidak jadi soal hantu
    expect(hasil.draf[0]?.tipe).toBe("pg");
    expect(hasil.draf[0]?.pertanyaanTeks).toBe("PLDV adalah…");

    // Opsi menempel huruf kecil terpecah rapi
    expect(hasil.draf[1]?.tipe).toBe("pg");
    expect(hasil.draf[1]?.opsi.map((o) => o.teks)).toEqual([
      "(i)",
      "(II)",
      "(III)",
      "(IV)",
    ]);

    // Opsi menempel huruf besar terpecah rapi
    expect(hasil.draf[2]?.tipe).toBe("pg");
    expect(hasil.draf[2]?.opsi.map((o) => o.teks)).toEqual([
      "x=−2 dan y=−3",
      "x=−2 dan y=3",
      "x=2 dan y=−3",
      "x=2 dan y=3",
    ]);

    // Sub-daftar bernomor titik (1..4) utuh di dalam soal + opsi 2 kolom tab
    expect(hasil.draf[3]?.tipe).toBe("pg");
    expect(hasil.draf[3]?.pertanyaanTeks).toContain(
      "4. Diagonal bidang sama besar dengan diagonal ruang",
    );
    expect(hasil.draf[3]?.opsi.map((o) => o.teks)).toEqual([
      "1 dan 2",
      "2 dan 4",
      "1 dan 3",
      "3 dan 4",
    ]);

    // Bagian uraian terpisah bersih dan tidak menempel ke opsi D soal sebelumnya
    expect(hasil.draf[4]?.tipe).toBe("uraian");
    expect(hasil.draf[4]?.pertanyaanTeks).toContain("Harga 1 kg jeruk");
    expect(hasil.draf[5]?.tipe).toBe("uraian");
    expect(hasil.draf[5]?.pertanyaanTeks).toContain("Sebuah kolam renang");
  });

  test("memecah 5 soal uraian menjadi 5 butir terpisah baik saat bernomor maupun tanpa nomor/bullet di bawah instruksi uraian", () => {
    const teksTanpaNomor = `
1. PLDV adalah…
a. Satu variabel
b. Dua variabel
c. Tiga variabel
d. Semua salah

II. Jawablah pertanyaan di bawah ini dengan benar!
Harga 1 kg jeruk adalah Rp18.000,00. Berapakah harga 1 kg apel?
Harga 5 kg gula pasir dan 30 kg beras adalah Rp410.000,00. Harga 2 kg gula pasir dan 5 kg beras adalah…
Suatu batu bata berukuran 10 cm x 7,5 cm x 4 cm. Berapakah banyak batu bata yang muat?
Sebuah kolam renang berbentuk balok. Berapa liter air yang diperlukan hingga penuh?
Sebuah kotak berbentuk kubus akan dicat. Berapa biaya total yang diperlukan?
`;
    const hasilTanpaNomor = parseImporSoalDariTeks(teksTanpaNomor);
    expect(hasilTanpaNomor.draf).toHaveLength(6);
    expect(hasilTanpaNomor.draf[0]?.tipe).toBe("pg");
    expect(
      hasilTanpaNomor.draf.slice(1).every((d) => d.tipe === "uraian"),
    ).toBe(true);
    expect(hasilTanpaNomor.draf[1]?.pertanyaanTeks).toContain(
      "Harga 1 kg jeruk",
    );
    expect(hasilTanpaNomor.draf[2]?.pertanyaanTeks).toContain("gula pasir");
    expect(hasilTanpaNomor.draf[3]?.pertanyaanTeks).toContain("batu bata");
    expect(hasilTanpaNomor.draf[4]?.pertanyaanTeks).toContain("kolam renang");
    expect(hasilTanpaNomor.draf[5]?.pertanyaanTeks).toContain("dicat");

    const teksDenganNomorBagian = `
1. PLDV adalah…
a. Satu variabel
b. Dua variabel
c. Tiga variabel
d. Semua salah

2. Jawablah pertanyaan di bawah ini dengan benar!
1. Uraian pertama?
2. Uraian kedua?
3. Uraian ketiga?
4. Uraian keempat?
5. Uraian kelima?
`;
    const hasilBernomor = parseImporSoalDariTeks(teksDenganNomorBagian);
    expect(hasilBernomor.draf).toHaveLength(6);
    expect(hasilBernomor.draf.slice(1).every((d) => d.tipe === "uraian")).toBe(
      true,
    );
  });
});
