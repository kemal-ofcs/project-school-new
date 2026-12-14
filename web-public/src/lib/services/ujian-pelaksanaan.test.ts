import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { MAKS_BYTE_FOTO_JAWABAN_UJIAN } from "@/lib/validations/ujian-bank-soal";
import {
  buatButirUjian,
  buatPaketUjian,
  mulaiUnggahVideoUjian,
  selesaikanUnggahVideoUjian,
  simpanGambarUjian,
  simpanPotonganVideoUjian,
} from "./ujian-bank-soal";
import {
  bacaGambarUjianTerotorisasi,
  bacaMetaVideoUjianTerotorisasi,
  bacaPotonganRentangVideo,
  buatJadwalUjianGuru,
  buatRemedialUjianGuru,
  muatWorkspaceKoreksiGuru,
  ralatButirDanHitungUlangGuru,
  simpanKoreksiButirGuru,
  sinkronSemuaNilaiJadwalGuru,
} from "./ujian-jadwal";
import {
  daftarUjianSiswa,
  kumpulUjianSiswa,
  muatRuangUjianSiswa,
  mulaiUjianSiswa,
  simpanGambarJawabanSiswa,
  simpanJawabanSiswa,
} from "./ujian-siswa";

let client: Client;

// PNG 1x1 valid (89 50 4E 47)
const PNG_1X1_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_tahun_ajaran (
      id_tahun_ajaran TEXT PRIMARY KEY,
      nama_tahun TEXT NOT NULL,
      semester TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      nama_rombel TEXT NOT NULL,
      tingkat INTEGER NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_mapel (
      id_mapel TEXT PRIMARY KEY,
      kode_mapel TEXT NOT NULL,
      nama_mapel TEXT NOT NULL,
      kkm INTEGER NOT NULL DEFAULT 75,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_guru_mapel (
      id_penugasan TEXT PRIMARY KEY,
      id_guru TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL
    );
    CREATE TABLE master_data (
      id_unik TEXT PRIMARY KEY,
      nama TEXT NOT NULL
    );
    CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
      nis TEXT,
      nisn TEXT,
      nama_lengkap TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif'
    );
    CREATE TABLE nilai_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 0,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE nilai_penilaian (
      id_penilaian TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      jenis TEXT NOT NULL,
      id_jenis TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 1,
      kkm INTEGER NOT NULL DEFAULT 75,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      catatan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE nilai_siswa (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      skor REAL,
      keterangan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE setting_gex_system (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE ujian_gambar (
      id_gambar TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_video (
      id_video TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      jumlah_potongan INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'unggah',
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_video_chunk (
      id_video TEXT NOT NULL,
      indeks INTEGER NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      data_blob BLOB NOT NULL,
      PRIMARY KEY (id_video, indeks)
    );
    CREATE TABLE ujian_paket (
      id_paket TEXT PRIMARY KEY,
      id_guru TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      judul TEXT NOT NULL,
      deskripsi TEXT,
      tingkat INTEGER,
      is_arsip INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_butir (
      id_butir TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 1,
      tipe TEXT NOT NULL,
      pertanyaan_teks TEXT NOT NULL,
      id_gambar_soal TEXT,
      id_video_soal TEXT,
      opsi_json TEXT,
      kunci_json TEXT,
      pembahasan_teks TEXT,
      bobot_poin REAL NOT NULL DEFAULT 1,
      izinkan_foto_jawaban INTEGER NOT NULL DEFAULT 0,
      is_anulir INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_jadwal (
      id_jadwal TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      id_penilaian TEXT,
      id_jadwal_induk TEXT,
      kebijakan_remedial TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal_nilai TEXT NOT NULL,
      bobot_penilaian INTEGER NOT NULL DEFAULT 10,
      mulai_at TEXT NOT NULL,
      selesai_at TEXT NOT NULL,
      durasi_menit INTEGER NOT NULL,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      kkm INTEGER NOT NULL DEFAULT 75,
      acak_soal INTEGER NOT NULL DEFAULT 1,
      acak_opsi INTEGER NOT NULL DEFAULT 1,
      token_ruang TEXT,
      mode_hasil TEXT NOT NULL DEFAULT 'skor_saja',
      status TEXT NOT NULL DEFAULT 'Draf',
      mode_keamanan TEXT NOT NULL DEFAULT 'standar',
      batas_pelanggaran INTEGER NOT NULL DEFAULT 3,
      aksi_pelanggaran TEXT NOT NULL DEFAULT 'peringatan',
      wajib_fullscreen INTEGER NOT NULL DEFAULT 0,
      kunci_perangkat INTEGER NOT NULL DEFAULT 0,
      blokir_salin_tempel INTEGER NOT NULL DEFAULT 0,
      watermark_layar INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_peserta (
      id_peserta TEXT PRIMARY KEY,
      id_jadwal TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      mulai_at TEXT,
      kumpul_at TEXT,
      batas_at TEXT,
      jumlah_pindah_tab INTEGER NOT NULL DEFAULT 0,
      pelanggaran_efektif INTEGER NOT NULL DEFAULT 0,
      is_terkunci INTEGER NOT NULL DEFAULT 0,
      terkunci_at TEXT,
      alasan_terkunci TEXT,
      jumlah_buka_kunci INTEGER NOT NULL DEFAULT 0,
      token_perangkat_hash TEXT,
      jumlah_reset_perangkat INTEGER NOT NULL DEFAULT 0,
      status_koreksi TEXT NOT NULL DEFAULT 'Belum_Mulai',
      skor_akhir REAL,
      disinkron_nilai_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_pelanggaran (
      id_pelanggaran TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_jadwal TEXT NOT NULL,
      jenis TEXT NOT NULL,
      tingkat TEXT NOT NULL DEFAULT 'berat',
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_jawaban (
      id_jawaban TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_butir TEXT NOT NULL,
      jawaban_json TEXT,
      id_gambar_jawaban TEXT,
      skor_poin REAL,
      dinilai_otomatis INTEGER NOT NULL DEFAULT 0,
      catatan_guru TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT INTO akademik_tahun_ajaran VALUES ('ta-1', '2026/2027', 'Ganjil', 1);
    INSERT INTO akademik_rombel VALUES ('rmb-7a', 'VII-A', 7, 1), ('rmb-7b', 'VII-B', 7, 1), ('rmb-8a', 'VIII-A', 8, 1);
    INSERT INTO akademik_mapel VALUES ('map-mat', 'MAT', 'Matematika', 75, 1);
    INSERT INTO akademik_guru_mapel VALUES ('gm-1', 'guru-1', 'map-mat', 'rmb-7a', 'ta-1'), ('gm-2', 'guru-1', 'map-mat', 'rmb-7b', 'ta-1');
    INSERT INTO master_data VALUES ('guru-1', 'Budi Santoso'), ('guru-2', 'Ani Wijaya');
    INSERT INTO siswa_data VALUES
      ('sis-1', '1001', '001', 'Andi Pratama', 'rmb-7a', 'Aktif'),
      ('sis-2', '1002', '002', 'Siti Rahma', 'rmb-7a', 'Aktif'),
      ('sis-3', '1003', '003', 'Doni Kusuma', 'rmb-7b', 'Aktif');
    INSERT INTO nilai_jenis VALUES ('jns-uh', 'Ulangan Harian', 30, 2, 1), ('jns-kuis', 'Kuis Cepat', 10, 6, 1);
  `);
});

afterAll(() => client.close());

describe("Pelaksanaan ujian, koreksi, remedial, & jembatan buku nilai (Fase 4)", () => {
  test("alur lengkap: jadwal multi-rombel -> ujian siswa -> tunggu uraian -> koreksi -> ralat kunci -> remedial -> otorisasi gambar", async () => {
    // 1. Buat paket soal dengan 4 tipe butir + gambar soal
    const imgSoal = await simpanGambarUjian(client, "guru-1", PNG_1X1_DATA_URL);
    const { idPaket } = await buatPaketUjian(client, "guru-1", {
      idMapel: "map-mat",
      judul: "UH Aljabar & Pecahan",
      tingkat: 7,
    });

    const bPg = await buatButirUjian(client, "guru-1", idPaket, {
      tipe: "pg",
      pertanyaanTeks: "Hasil $2 + 3 = \\dots$",
      idGambarSoal: imgSoal.idGambar,
      opsi: [
        { kunci: "A", teks: "4" },
        { kunci: "B", teks: "5" },
        { kunci: "C", teks: "6" },
        { kunci: "D", teks: "7" },
      ],
      kunci: { jawaban: "B" },
      bobotPoin: 2,
    });
    const bAngka = await buatButirUjian(client, "guru-1", idPaket, {
      tipe: "isian_angka",
      pertanyaanTeks: "Nilai dari $3/4$ dalam desimal adalah...",
      kunci: {
        nilai: 0.75,
        toleransi: 0.01,
        izinkanPecahan: true,
        satuan: "cm",
      },
      bobotPoin: 2,
    });
    const bSingkat = await buatButirUjian(client, "guru-1", idPaket, {
      tipe: "isian_singkat",
      pertanyaanTeks: "Satuan SI untuk panjang?",
      kunci: { jawabanBenar: ["meter", "m"] },
      bobotPoin: 2,
    });
    const bUraian = await buatButirUjian(client, "guru-1", idPaket, {
      tipe: "uraian",
      pertanyaanTeks: "Jelaskan langkah menyelesaikan $2x + 4 = 10$!",
      izinkanFotoJawaban: true,
      kunci: { pedomanPenskoran: "2x = 6 -> x = 3" },
      bobotPoin: 4,
    });

    // Tolak rombel di luar penugasan guru
    await expect(
      buatJadwalUjianGuru(client, "guru-1", {
        idPaket,
        rombelIds: ["rmb-8a"],
        idJenis: "jns-kuis",
        namaPenilaian: "UH Luar Cakupan",
        tanggalNilai: "2026-12-07",
        bobotPenilaian: 20,
        mulaiWib: "2025-01-01T00:00",
        selesaiWib: "2030-12-31T23:59",
        durasiMenit: 60,
        nilaiMaks: 100,
        kkm: 75,
        acakSoal: true,
        acakOpsi: true,
        pakaiToken: false,
        modeHasil: "skor_saja",
        terbitkanLangsung: true,
      }),
    ).rejects.toThrow();

    // 2. Jadwalkan multi-rombel (7A & 7B) dengan token ruang dan jenis kustom
    const { jadwalIds } = await buatJadwalUjianGuru(client, "guru-1", {
      idPaket,
      rombelIds: ["rmb-7a", "rmb-7b"],
      idJenis: "jns-kuis",
      namaPenilaian: "Kuis Aljabar",
      tanggalNilai: "2026-12-07",
      bobotPenilaian: 50,
      mulaiWib: "2025-01-01T00:00",
      selesaiWib: "2030-12-31T23:59",
      durasiMenit: 60,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: true,
      acakOpsi: true,
      pakaiToken: true,
      tokenRuang: "MAT777",
      modeHasil: "skor_saja",
      terbitkanLangsung: true,
    });
    expect(jadwalIds).toHaveLength(2);
    const idJadwal7a = jadwalIds[0] ?? "";

    // Verifikasi header nilai_penilaian terbentuk dengan jenisWarisan("jns-kuis") = "Tugas" & id_jenis = "jns-kuis"
    const pnlRes = await client.execute({
      sql: "SELECT id_penilaian, jenis, id_jenis, kkm FROM nilai_penilaian WHERE id_penilaian = ?;",
      args: [`pnl-ujn-${idJadwal7a}`],
    });
    expect(pnlRes.rows[0]?.jenis).toBe("Tugas");
    expect(pnlRes.rows[0]?.id_jenis).toBe("jns-kuis");
    expect(Number(pnlRes.rows[0]?.kkm)).toBe(75);

    // 3. Daftar ujian siswa TIDAK membocorkan token ruang
    const daftarSis1 = await daftarUjianSiswa(client, "sis-1", "rmb-7a");
    expect(daftarSis1.sedangBerlangsung).toHaveLength(1);
    expect(daftarSis1.sedangBerlangsung[0]?.perluToken).toBe(true);

    // Token salah ditolak
    await expect(
      mulaiUjianSiswa(client, "sis-1", "rmb-7a", idJadwal7a, "SALAH1"),
    ).rejects.toThrow();

    // Token benar sukses
    const mulai1 = await mulaiUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwal7a,
      "mat777",
    );
    expect(mulai1.statusKoreksi).toBe("Mengerjakan");

    // Muat ruang ujian: pastikan kunci TIDAK dikirim ke siswa
    const ruang1 = await muatRuangUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwal7a,
    );
    expect(ruang1.butir).toHaveLength(4);
    for (const b of ruang1.butir) {
      expect("kunci" in b).toBe(false);
      expect("pembahasanTeks" in b).toBe(false);
    }

    // Otorisasi gambar: sis-1 boleh akses gambar soal, sis-3 (belum mulai) TIDAK boleh
    expect(
      await bacaGambarUjianTerotorisasi(
        client,
        { peran: "siswa", idSiswa: "sis-1", idRombel: "rmb-7a" },
        imgSoal.idGambar,
      ),
    ).not.toBeNull();
    expect(
      await bacaGambarUjianTerotorisasi(
        client,
        { peran: "siswa", idSiswa: "sis-3", idRombel: "rmb-7b" },
        imgSoal.idGambar,
      ),
    ).toBeNull();

    // 4. Siswa 1 menjawab semua benar + unggah foto uraian; Siswa 2 menjawab salah semua
    const fotoJwb1 = await simpanGambarJawabanSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwal7a,
      bUraian.idButir,
      PNG_1X1_DATA_URL,
    );
    // Guru-1 boleh lihat foto jawaban sis-1; Guru-2 TIDAK boleh
    expect(
      await bacaGambarUjianTerotorisasi(
        client,
        { peran: "guru", idGuru: "guru-1" },
        fotoJwb1.idGambar,
      ),
    ).not.toBeNull();
    expect(
      await bacaGambarUjianTerotorisasi(
        client,
        { peran: "guru", idGuru: "guru-2" },
        fotoJwb1.idGambar,
      ),
    ).toBeNull();

    await simpanJawabanSiswa(client, "sis-1", "rmb-7a", idJadwal7a, {
      items: [
        { idButir: bPg.idButir, pilihanPg: "B" },
        { idButir: bAngka.idButir, jawabanTeks: "0,75" },
        { idButir: bSingkat.idButir, jawabanTeks: "Meter" },
        {
          idButir: bUraian.idButir,
          jawabanTeks: "2x = 6 jadi x = 3",
          idGambarJawaban: fotoJwb1.idGambar,
        },
      ],
      tambahPindahTab: 2,
    });

    const kumpul1 = await kumpulUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwal7a,
      1,
    );
    // Karena ada uraian, status harus Menunggu_Uraian & nilai_siswa BELUM ditulis (aturan R-5)
    expect(kumpul1.statusKoreksi).toBe("Menunggu_Uraian");
    expect(kumpul1.skorAkhir).toBeNull();
    const nilaiSebelumKoreksi = await client.execute({
      sql: "SELECT skor FROM nilai_siswa WHERE id_penilaian = ? AND id_siswa = ?;",
      args: [`pnl-ujn-${idJadwal7a}`, "sis-1"],
    });
    expect(nilaiSebelumKoreksi.rows).toHaveLength(0);

    // Siswa 2 ikut ujian & salah pada PG/Angka/Singkat
    await mulaiUjianSiswa(client, "sis-2", "rmb-7a", idJadwal7a, "MAT777");
    await simpanJawabanSiswa(client, "sis-2", "rmb-7a", idJadwal7a, {
      items: [
        { idButir: bPg.idButir, pilihanPg: "A" },
        { idButir: bAngka.idButir, jawabanTeks: "9" },
        { idButir: bSingkat.idButir, jawabanTeks: "gram" },
        { idButir: bUraian.idButir, jawabanTeks: "tidak tahu" },
      ],
    });
    await kumpulUjianSiswa(client, "sis-2", "rmb-7a", idJadwal7a);

    // 5. Guru koreksi uraian sis-1 (4 poin -> skor 100) & sis-2 (1 poin -> skor 10)
    const ws = await muatWorkspaceKoreksiGuru(client, "guru-1", idJadwal7a);
    const p1 = ws.peserta.find((p) => p.idSiswa === "sis-1");
    const p2 = ws.peserta.find((p) => p.idSiswa === "sis-2");
    expect(p1?.jumlahPindahTab).toBe(3);

    const kor1 = await simpanKoreksiButirGuru(client, "guru-1", idJadwal7a, {
      idPeserta: p1?.idPeserta ?? "",
      idButir: bUraian.idButir,
      skorPoin: 4,
      catatanGuru: "Lengkap dan tepat",
    });
    expect(kor1.statusKoreksi).toBe("Selesai");
    expect(kor1.skorAkhir).toBe(100);
    expect(kor1.tersinkronNilai).toBe(true);

    const kor2 = await simpanKoreksiButirGuru(client, "guru-1", idJadwal7a, {
      idPeserta: p2?.idPeserta ?? "",
      idButir: bUraian.idButir,
      skorPoin: 1,
    });
    expect(kor2.skorAkhir).toBe(10);

    // Override manual isian singkat sis-2 menjadi 2 poin (sehingga total awal 3)
    await simpanKoreksiButirGuru(client, "guru-1", idJadwal7a, {
      idPeserta: p2?.idPeserta ?? "",
      idButir: bSingkat.idButir,
      skorPoin: 2,
    });

    // 6. Ralat kunci PG menjadi A -> sis-1 jadi 80 (6+2-2=8/10*100), sis-2 jadi 50 (2 PG + 2 override isian + 1 uraian = 5/10*100)
    // Override manual pada bSingkat TIDAK boleh tertimpa saat bPg diralat!
    const ralat = await ralatButirDanHitungUlangGuru(
      client,
      "guru-1",
      idJadwal7a,
      {
        idButir: bPg.idButir,
        kunciPg: { jawaban: "A" },
      },
    );
    expect(ralat.jumlahPesertaDihitungUlang).toBe(2);
    expect(ralat.jumlahJadwalTersinkron).toBe(1);

    const overrideTerjaga = await client.execute({
      sql: "SELECT skor_poin, dinilai_otomatis FROM ujian_jawaban WHERE id_peserta = ? AND id_butir = ?;",
      args: [p2?.idPeserta ?? "", bSingkat.idButir],
    });
    expect(Number(overrideTerjaga.rows[0]?.skor_poin)).toBe(2);
    expect(Number(overrideTerjaga.rows[0]?.dinilai_otomatis)).toBe(0);

    const nilaiSetelahRalat = await client.execute({
      sql: "SELECT id_siswa, skor FROM nilai_siswa WHERE id_penilaian = ? ORDER BY id_siswa;",
      args: [`pnl-ujn-${idJadwal7a}`],
    });
    expect(Number(nilaiSetelahRalat.rows[0]?.skor)).toBe(80);
    expect(Number(nilaiSetelahRalat.rows[1]?.skor)).toBe(50);

    // 7. Sesi Remedial (K-8): kebijakan maks_kkm (75)
    const { idJadwal: idRemedial } = await buatRemedialUjianGuru(
      client,
      "guru-1",
      {
        idJadwalInduk: idJadwal7a,
        idPaket,
        kebijakanRemedial: "maks_kkm",
        mulaiWib: "2025-01-01T00:00",
        selesaiWib: "2030-12-31T23:59",
        durasiMenit: 45,
        acakSoal: false,
        acakOpsi: false,
        pakaiToken: false,
        modeHasil: "skor_saja",
        terbitkanLangsung: true,
      },
    );

    // sis-1 (skor 80 >= KKM 75) tidak melihat remedial dan ditolak mulai
    const daftarSis1Rem = await daftarUjianSiswa(client, "sis-1", "rmb-7a");
    expect(
      daftarSis1Rem.sedangBerlangsung.some((j) => j.idJadwal === idRemedial),
    ).toBe(false);
    await expect(
      mulaiUjianSiswa(client, "sis-1", "rmb-7a", idRemedial),
    ).rejects.toThrow();

    // sis-2 (skor 30 < 75) mengerjakan remedial dan mendapat skor 100 -> dibatasi KKM = 75 di buku nilai
    await mulaiUjianSiswa(client, "sis-2", "rmb-7a", idRemedial);
    await simpanJawabanSiswa(client, "sis-2", "rmb-7a", idRemedial, {
      items: [
        { idButir: bPg.idButir, pilihanPg: "A" },
        { idButir: bAngka.idButir, jawabanTeks: "3/4" },
        { idButir: bSingkat.idButir, jawabanTeks: "m" },
      ],
    });
    await kumpulUjianSiswa(client, "sis-2", "rmb-7a", idRemedial);
    const wsRem = await muatWorkspaceKoreksiGuru(client, "guru-1", idRemedial);
    const p2Rem = wsRem.peserta.find((p) => p.idSiswa === "sis-2");
    await simpanKoreksiButirGuru(client, "guru-1", idRemedial, {
      idPeserta: p2Rem?.idPeserta ?? "",
      idButir: bUraian.idButir,
      skorPoin: 4,
    });

    const nilaiSis2AfterRem = await client.execute({
      sql: "SELECT skor, keterangan FROM nilai_siswa WHERE id_penilaian = ? AND id_siswa = 'sis-2';",
      args: [`pnl-ujn-${idJadwal7a}`],
    });
    expect(Number(nilaiSis2AfterRem.rows[0]?.skor)).toBe(75);
    expect(String(nilaiSis2AfterRem.rows[0]?.keterangan)).toContain("Remedial");

    // Sinkron ulang jadwal induk TIDAK boleh menimpa skor remedial sis-2
    await sinkronSemuaNilaiJadwalGuru(client, "guru-1", idJadwal7a);
    const nilaiSis2Still75 = await client.execute({
      sql: "SELECT skor FROM nilai_siswa WHERE id_penilaian = ? AND id_siswa = 'sis-2';",
      args: [`pnl-ujn-${idJadwal7a}`],
    });
    expect(Number(nilaiSis2Still75.rows[0]?.skor)).toBe(75);

    // 8. Semester terkunci menolak sinkron manual ke buku nilai
    await client.execute({
      sql: "INSERT INTO setting_gex_system VALUES ('nilai_semester_terkunci', ?);",
      args: [JSON.stringify(["ta-1|Ganjil"])],
    });
    await expect(
      sinkronSemuaNilaiJadwalGuru(client, "guru-1", idJadwal7a),
    ).rejects.toThrow();

    // 9. Guru lain ditolak muatWorkspaceKoreksiGuru tanpa memicu autoFinalisasi
    await client.execute({
      sql: `INSERT INTO ujian_peserta (id_peserta, id_jadwal, id_siswa, mulai_at, batas_at, status_koreksi)
            VALUES ('ups-telat-lain', ?, 'sis-3', '2020-01-01 00:00:00', '2020-01-01 01:00:00', 'Mengerjakan');`,
      args: [idJadwal7a],
    });
    await expect(
      muatWorkspaceKoreksiGuru(client, "guru-2", idJadwal7a),
    ).rejects.toThrow();
    const cekBelumDifinalisasi = await client.execute({
      sql: "SELECT status_koreksi FROM ujian_peserta WHERE id_peserta = 'ups-telat-lain';",
    });
    expect(String(cekBelumDifinalisasi.rows[0]?.status_koreksi)).toBe(
      "Mengerjakan",
    );

    // 10. simpanGambarJawabanSiswa menolak > 300 KB dan menolak bila batas_at sudah lewat
    const besarBuf = Buffer.alloc(MAKS_BYTE_FOTO_JAWABAN_UJIAN + 64, 0xff);
    besarBuf[0] = 0xff;
    besarBuf[1] = 0xd8;
    besarBuf[2] = 0xff;
    const besarUrl = `data:image/jpeg;base64,${besarBuf.toString("base64")}`;
    await client.execute({
      sql: `UPDATE ujian_peserta SET batas_at = '2099-12-31 23:59:59' WHERE id_peserta = 'ups-telat-lain';`,
    });
    await expect(
      simpanGambarJawabanSiswa(
        client,
        "sis-3",
        "rmb-7a",
        idJadwal7a,
        bUraian.idButir,
        besarUrl,
      ),
    ).rejects.toThrow("300 KB");

    await client.execute({
      sql: `UPDATE ujian_peserta SET batas_at = '2020-01-01 01:00:00' WHERE id_peserta = 'ups-telat-lain';`,
    });
    await expect(
      simpanGambarJawabanSiswa(
        client,
        "sis-3",
        "rmb-7a",
        idJadwal7a,
        bUraian.idButir,
        PNG_1X1_DATA_URL,
      ),
    ).rejects.toThrow("habis");

    // 11. Siswa dengan ujian utama masih Menunggu_Uraian ditolak mulai remedial
    await client.execute({
      sql: "UPDATE ujian_peserta SET status_koreksi = 'Menunggu_Uraian' WHERE id_jadwal = ? AND id_siswa = 'sis-3';",
      args: [idJadwal7a],
    });
    await expect(
      mulaiUjianSiswa(client, "sis-3", "rmb-7a", idRemedial),
    ).rejects.toThrow("menunggu koreksi uraian");

    // 12. Paket yang sudah diterbitkan tidak boleh ditambah butir soal baru
    await expect(
      buatButirUjian(client, "guru-1", idPaket, {
        tipe: "isian_singkat",
        pertanyaanTeks: "Tambahan ilegal?",
        bobotPoin: 1,
        kunci: { jawabanBenar: ["tidak"] },
      }),
    ).rejects.toThrow("diterbitkan");
  });

  test("otorisasi video ujian dan pembacaan rentang byte lintas potongan", async () => {
    await client.execute("DELETE FROM setting_gex_system;");
    const { idPaket } = await buatPaketUjian(client, "guru-1", {
      idMapel: "map-mat",
      judul: "Paket Video Otorisasi",
    });

    const chunk0 = new Uint8Array(1024 * 1024);
    chunk0.set([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    chunk0[1024 * 1024 - 1] = 0x5a;
    const chunk1 = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
    const totalByte = chunk0.byteLength + chunk1.byteLength;

    const sesi = await mulaiUnggahVideoUjian(client, "guru-1", {
      mimeType: "video/mp4",
      ukuranByte: totalByte,
      jumlahPotongan: 2,
    });
    await simpanPotonganVideoUjian(client, "guru-1", sesi.idVideo, 0, chunk0);
    await simpanPotonganVideoUjian(client, "guru-1", sesi.idVideo, 1, chunk1);
    const { idVideo } = await selesaikanUnggahVideoUjian(
      client,
      "guru-1",
      sesi.idVideo,
    );

    await buatButirUjian(client, "guru-1", idPaket, {
      tipe: "isian_singkat",
      pertanyaanTeks: "Sebutkan gejala dalam video!",
      idVideoSoal: idVideo,
      bobotPoin: 2,
      kunci: { jawabanBenar: ["resonansi"] },
    });

    const { jadwalIds } = await buatJadwalUjianGuru(client, "guru-1", {
      idPaket,
      rombelIds: ["rmb-7a"],
      idJenis: "jns-kuis",
      namaPenilaian: "UH Video",
      tanggalNilai: "2026-12-10",
      bobotPenilaian: 10,
      mulaiWib: "2020-01-01T00:00",
      selesaiWib: "2099-12-31T23:59",
      durasiMenit: 60,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: false,
      acakOpsi: false,
      pakaiToken: false,
      modeHasil: "skor_pembahasan",
      terbitkanLangsung: true,
    });
    const idJadwal = jadwalIds[0] ?? "";

    // Guru pemilik boleh akses; guru lain ditolak
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "guru", idGuru: "guru-1" },
        idVideo,
      ),
    ).not.toBeNull();
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "guru", idGuru: "guru-2" },
        idVideo,
      ),
    ).toBeNull();

    // Siswa belum mulai -> ditolak; setelah mulai -> boleh
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "siswa", idSiswa: "sis-1", idRombel: "rmb-7a" },
        idVideo,
      ),
    ).toBeNull();
    await mulaiUjianSiswa(client, "sis-1", "rmb-7a", idJadwal);
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "siswa", idSiswa: "sis-1", idRombel: "rmb-7a" },
        idVideo,
      ),
    ).not.toBeNull();

    // Wali ditolak selama ujian masih berlangsung/belum selesai
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "wali", idSiswa: "sis-1" },
        idVideo,
      ),
    ).toBeNull();

    // Baca rentang byte yang melintasi batas chunk 0 dan chunk 1
    const irisan = await bacaPotonganRentangVideo(
      client,
      idVideo,
      1024 * 1024 - 1,
      1024 * 1024 + 2,
    );
    expect(irisan).toEqual(new Uint8Array([0x5a, 0x11, 0x22, 0x33]));

    // Setelah siswa mengumpulkan dan jadwal ditutup, wali diizinkan mengakses video
    await kumpulUjianSiswa(client, "sis-1", "rmb-7a", idJadwal);
    await client.execute({
      sql: "UPDATE ujian_jadwal SET status = 'Ditutup' WHERE id_jadwal = ?;",
      args: [idJadwal],
    });
    expect(
      await bacaMetaVideoUjianTerotorisasi(
        client,
        { peran: "wali", idSiswa: "sis-1" },
        idVideo,
      ),
    ).not.toBeNull();
  });
});
