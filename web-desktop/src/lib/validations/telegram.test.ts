import { describe, expect, test } from "bun:test";
import { type ItemPengingat, KEJADIAN_PENGINGAT } from "./hr-pengingat";
import {
  antreanKepegawaian,
  antreanTutupBerubah,
  type BarisStokMenipis,
  BIDANG_KEJADIAN,
  galatTelegram,
  grupDariUpdates,
  normalisasiChatId,
  permintaanKirim,
  pesanBkKasusBaru,
  pesanBukaBuku,
  pesanGajiStatus,
  pesanKasbonBaru,
  pesanPengajuanBaru,
  pesanPengajuanPutus,
  pesanRekapPembayaran,
  pesanStokMenipis,
  pesanTutupBuku,
  potong,
  samarkanToken,
  TELEGRAM_BIDANG,
  TELEGRAM_KEJADIAN,
  TELEGRAM_SQL_BK_KASUS_BARU,
  tokenBotValid,
} from "./telegram";
import vektor from "./telegram.vektor.json";

// Vektor yang sama diuji di `desktop/telegram.rs` (modul `tests`).
describe("aturan murni Telegram", () => {
  test("token dan chat id", () => {
    expect(tokenBotValid("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0")).toBe(
      true,
    );
    expect(tokenBotValid("123456789AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0")).toBe(
      false,
    );
    expect(tokenBotValid("12:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0")).toBe(false);
    expect(tokenBotValid("123456789:pendek")).toBe(false);
    expect(
      tokenBotValid("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PAL Dsaw0"),
    ).toBe(false);

    expect(normalisasiChatId("  ")).toBe("");
    expect(normalisasiChatId(" -1001234567890 ")).toBe("-1001234567890");
    expect(normalisasiChatId("12345")).toBe("12345");
    expect(normalisasiChatId("-")).toBeNull();
    expect(normalisasiChatId("https://t.me/+abc")).toBeNull();
    expect(normalisasiChatId("@grupku")).toBeNull();
  });

  test("samarkan dan potong", () => {
    expect(
      samarkanToken("gagal ke /bot123:ABC/sendMessage dan 123:ABC", "123:ABC"),
    ).toBe("gagal ke /bot***/sendMessage dan ***");
    expect(samarkanToken("apa adanya", "")).toBe("apa adanya");
    expect(potong("  pendek  ", 10)).toBe("pendek");
    expect(potong("ééééé", 5)).toBe("ééééé");
    expect(potong("ééééééé", 5)).toBe("éééé…");
  });

  test("isi pesan pengajuan", () => {
    expect(
      pesanPengajuanBaru({
        nomor: "PB-2026-0012",
        keperluan: "Alat tulis",
        total: 2_450_000,
        jumlahBaris: 6,
        pengaju: "Sarpras",
        caraBayar: "Tunai",
      }),
    ).toBe(
      "📦 Pengajuan pembelian baru: PB-2026-0012\nKeperluan: Alat tulis\nTotal: Rp2.450.000 (6 barang)\nDiajukan oleh: Sarpras\nMenunggu ACC di aplikasi.",
    );
    expect(
      pesanPengajuanBaru({
        nomor: "PB-1",
        keperluan: "Laptop",
        total: 9_000_000,
        jumlahBaris: 1,
        pengaju: "Budi",
        caraBayar: "Cicilan",
      }),
    ).toBe(
      "📦 Pengajuan pembelian baru: PB-1\nKeperluan: Laptop\nTotal: Rp9.000.000 (1 barang)\nCara bayar: Cicilan\nDiajukan oleh: Budi\nMenunggu ACC di aplikasi.",
    );
    expect(
      pesanPengajuanPutus({
        nomor: "PB-1",
        keperluan: "Laptop",
        total: 9_000_000,
        disetujui: true,
        pemutus: "Bendahara",
        catatan: "",
      }),
    ).toBe(
      "✅ Pengajuan PB-1 disetujui\nKeperluan: Laptop\nTotal: Rp9.000.000\nDisetujui oleh: Bendahara",
    );
    expect(
      pesanPengajuanPutus({
        nomor: "PB-1",
        keperluan: "Laptop",
        total: 9_000_000,
        disetujui: false,
        pemutus: "Bendahara",
        catatan: "Anggaran habis",
      }),
    ).toBe(
      "❌ Pengajuan PB-1 ditolak\nKeperluan: Laptop\nTotal: Rp9.000.000\nDitolak oleh: Bendahara\nAlasan: Anggaran habis",
    );
  });

  test("isi pesan stok", () => {
    expect(pesanStokMenipis([])).toBeNull();
    const barang = (i: number): BarisStokMenipis => ({
      kode: `BRG-${i}`,
      nama: "Kertas A4",
      satuan: "rim",
      desimal: false,
      stok: 3,
      minimum: 10,
    });
    expect(
      pesanStokMenipis([
        barang(1),
        {
          kode: "BRG-2",
          nama: "Cairan pel",
          satuan: "liter",
          desimal: true,
          stok: 150,
          minimum: 500,
        },
      ]),
    ).toBe(
      "⚠️ 2 barang di bawah stok minimum\n• Kertas A4 (BRG-1): 3 dari minimum 10 rim\n• Cairan pel (BRG-2): 1,50 dari minimum 5 liter",
    );
    const pesan =
      pesanStokMenipis(Array.from({ length: 32 }, (_, i) => barang(i + 1))) ??
      "";
    expect(pesan.startsWith("⚠️ 32 barang di bawah stok minimum\n")).toBe(true);
    expect(
      pesan.endsWith(
        "• Kertas A4 (BRG-30): 3 dari minimum 10 rim\ndan 2 barang lainnya.",
      ),
    ).toBe(true);
  });

  test("permintaan dan galat", () => {
    expect(permintaanKirim("1:A", "-100", "Halo")).toEqual({
      url: "https://api.telegram.org/bot1:A/sendMessage",
      body: { chat_id: "-100", text: "Halo", disable_web_page_preview: true },
    });
    expect(galatTelegram(200, '{"ok":true,"result":{}}')).toBeNull();
    expect(
      galatTelegram(
        400,
        '{"ok":false,"error_code":400,"description":"Bad Request: chat not found"}',
      ),
    ).toBe("Telegram: Bad Request: chat not found");
    expect(galatTelegram(502, "<html>")).toBe("Telegram: HTTP 502");
    expect(galatTelegram(200, '{"ok":false}')).toBe("Telegram: HTTP 200");
  });

  test("grup dari getUpdates", () => {
    const respons = {
      ok: true,
      result: [
        {
          update_id: 1,
          my_chat_member: {
            chat: { id: -100111, title: "Inventaris", type: "supergroup" },
            new_chat_member: { status: "member" },
          },
        },
        {
          update_id: 2,
          message: {
            chat: { id: 555, first_name: "Budi", type: "private" },
            text: "/start",
          },
        },
        {
          update_id: 3,
          message: {
            chat: { id: -222, title: "Keuangan", type: "group" },
            text: "/start",
          },
        },
        {
          update_id: 4,
          edited_message: {
            chat: {
              id: -100111,
              title: "Inventaris Sekolah",
              type: "supergroup",
            },
          },
        },
        {
          update_id: 5,
          my_chat_member: {
            chat: { id: -333, title: "Lama", type: "group" },
            new_chat_member: { status: "member" },
          },
        },
        {
          update_id: 6,
          my_chat_member: {
            chat: { id: -333, title: "Lama", type: "group" },
            new_chat_member: { status: "kicked" },
          },
        },
        { update_id: 7, message: { chat: { id: "-444", type: "group" } } },
      ],
    };
    expect(grupDariUpdates(respons)).toEqual([
      { id: "-100111", judul: "Inventaris Sekolah" },
      { id: "-222", judul: "Keuangan" },
    ]);
    expect(grupDariUpdates({ ok: false })).toEqual([]);
  });

  test("isi pesan keuangan", () => {
    const metode = (nama: string, jumlah: number, total: number) => ({
      metode: nama,
      jumlah,
      total,
    });
    expect(
      pesanRekapPembayaran("2026-11-07", [], { jumlah: 0, total: 0 }),
    ).toBeNull();
    expect(
      pesanRekapPembayaran(
        "2026-11-07",
        [
          metode("Tunai", 20, 6_000_000),
          metode("Transfer", 15, 6_000_000),
          metode("Titipan", 2, 450_000),
        ],
        { jumlah: 1, total: 300_000 },
      ),
    ).toBe(
      "🧾 Rekap pembayaran 07/11/2026\nMasuk: 37 kuitansi, Rp12.450.000\n• Tunai: 20 kuitansi, Rp6.000.000\n• Transfer: 15 kuitansi, Rp6.000.000\n• Titipan: 2 kuitansi, Rp450.000\nDibatalkan: 1 kuitansi, Rp300.000",
    );
    expect(
      pesanRekapPembayaran("2026-11-07", [], { jumlah: 2, total: 500_000 }),
    ).toBe(
      "🧾 Rekap pembayaran 07/11/2026\nMasuk: 0 kuitansi, Rp0\nDibatalkan: 2 kuitansi, Rp500.000",
    );
    expect(pesanKasbonBaru(2_000_000, 500_000, "2026-12")).toBe(
      "💰 Pengajuan kasbon baru\nPokok: Rp2.000.000\nCicilan: Rp500.000 per bulan, mulai potong gaji Desember 2026\nMenunggu keputusan di aplikasi.",
    );
    expect(pesanTutupBuku("2026-09-30", "Bendahara", false)).toBe(
      "🔒 Buku ditutup sampai 30/09/2026\nOleh: Bendahara",
    );
    expect(pesanTutupBuku("2026-09-30", "Bendahara", true)).toBe(
      "🔒 Buku ditutup sampai 30/09/2026\nOleh: Bendahara\nBentrok dengan tutup buku lain, menunggu keputusan di aplikasi.",
    );
    expect(pesanBukaBuku("2026-09-30", "Kepala TU", "Salah input jurnal")).toBe(
      "🔓 Buku dibuka kembali (tutup sampai 30/09/2026)\nOleh: Kepala TU\nAlasan: Salah input jurnal",
    );
    expect(pesanBukaBuku("2026-09-30", "Kepala TU", " ")).toBe(
      "🔓 Buku dibuka kembali (tutup sampai 30/09/2026)\nOleh: Kepala TU",
    );
  });

  // Kembar `tutup_berubah_kembar` di `desktop/telegram.rs`.
  test("saldo tutup buku berubah", () => {
    const riwayat = [
      {
        id_tutup: "tb-1",
        status: "Menunggu",
        sampai_tanggal: "2026-09-30",
        dibuat_oleh: "bendahara",
        perlu_ditinjau: false,
      },
      {
        id_tutup: "tb-2",
        status: "Aktif",
        sampai_tanggal: "2026-08-31",
        dibuat_oleh: "kepala",
        perlu_ditinjau: true,
      },
      {
        id_tutup: "tb-3",
        status: "Aktif",
        sampai_tanggal: "2026-07-31",
        dibuat_oleh: "kepala",
        perlu_ditinjau: false,
      },
      {
        id_tutup: "tb-4",
        status: "Dibuka",
        sampai_tanggal: "2026-06-30",
        dibuat_oleh: "kepala",
        perlu_ditinjau: true,
      },
    ];
    expect(antreanTutupBerubah(riwayat)).toEqual([
      [
        "tutup-berubah:tb-2",
        "⚠️ Saldo berubah sesudah tutup buku sampai 31/08/2026\nDitutup oleh: kepala\nAda transaksi baru di periode yang sudah ditutup. Tinjau di Keuangan, tab Tutup Buku.",
      ],
    ]);
  });

  test("isi pesan gaji", () => {
    const isi = {
      status: "REVIEWED",
      periodeAwal: "2026-10-01",
      periodeAkhir: "2026-10-31",
      pegawai: 42,
      totalBersih: 187_400_000,
      oleh: "Bendahara",
      catatan: "",
    };
    expect(
      pesanGajiStatus({
        ...isi,
        status: "DRAFT",
        oleh: "Admin Payroll",
        catatan: "Batch payroll dibuat.",
      }),
    ).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 dibuat (draft)\n42 pegawai · total bersih Rp187.400.000\nOleh: Admin Payroll",
    );
    expect(
      pesanGajiStatus({
        ...isi,
        status: "SUBMITTED",
        oleh: "Admin Payroll",
        catatan: "Siap direview",
      }),
    ).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 diajukan untuk review\n42 pegawai · total bersih Rp187.400.000\nOleh: Admin Payroll\nCatatan: Siap direview",
    );
    expect(pesanGajiStatus(isi)).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 menunggu persetujuan\n42 pegawai · total bersih Rp187.400.000\nOleh: Bendahara",
    );
    expect(
      pesanGajiStatus({
        ...isi,
        status: "PAID",
        periodeAwal: "2026-09-26",
        periodeAkhir: "2026-10-25",
        pegawai: 40,
        totalBersih: 150_000_000,
        catatan: "transfer",
      }),
    ).toBe(
      "💼 Proses gaji 26/09/2026–25/10/2026 sudah dibayar\n40 pegawai · total bersih Rp150.000.000\nOleh: Bendahara\nCatatan: transfer",
    );
    expect(
      pesanGajiStatus({
        ...isi,
        status: "REJECTED",
        oleh: "Kepala Sekolah",
        catatan: "Lembur belum diverifikasi",
      }),
    ).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 ditolak\n42 pegawai · total bersih Rp187.400.000\nOleh: Kepala Sekolah\nAlasan: Lembur belum diverifikasi",
    );
    expect(
      pesanGajiStatus({
        ...isi,
        status: "UNKNOWN",
        totalBersih: 1,
        oleh: "x",
      }),
    ).toBeNull();
    const kecil = {
      ...isi,
      status: "APPROVED",
      totalBersih: 9_000_000,
      oleh: "Kepala Sekolah",
    };
    expect(pesanGajiStatus({ ...kecil, pegawai: 2 })).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 disetujui\n2 pegawai\nOleh: Kepala Sekolah",
    );
    expect(pesanGajiStatus({ ...kecil, pegawai: 3 })).toBe(
      "💼 Proses gaji 01/10/2026–31/10/2026 disetujui\n3 pegawai · total bersih Rp9.000.000\nOleh: Kepala Sekolah",
    );
  });

  test("pemetaan kejadian", () => {
    expect(BIDANG_KEJADIAN.gaji_status).toBe("pimpinan");
    expect(BIDANG_KEJADIAN.buka_buku_pimpinan).toBe("pimpinan");
    expect(BIDANG_KEJADIAN.bk_kasus_baru).toBe("pimpinan");
    expect(BIDANG_KEJADIAN.pembayaran_harian).toBe("keuangan");
    expect(BIDANG_KEJADIAN.kasbon_baru).toBe("keuangan");
    expect(BIDANG_KEJADIAN.tutup_buku).toBe("keuangan");
    expect(BIDANG_KEJADIAN.pengajuan_baru).toBe("keuangan");
    expect(BIDANG_KEJADIAN.pengajuan_putus).toBe("inventaris");
    expect(BIDANG_KEJADIAN.stok_menipis).toBe("inventaris");
    expect(TELEGRAM_BIDANG).toEqual([
      "inventaris",
      "keuangan",
      "pimpinan",
      "kepegawaian",
      "keamanan",
    ]);
    expect(TELEGRAM_KEJADIAN).toHaveLength(24);
    expect(TELEGRAM_KEJADIAN.slice(9, 18)).toEqual([...KEJADIAN_PENGINGAT]);
    for (const kejadian of KEJADIAN_PENGINGAT) {
      expect(BIDANG_KEJADIAN[kejadian]).toBe("kepegawaian");
    }
    expect(TELEGRAM_KEJADIAN.slice(18)).toEqual([
      "keamanan_canary",
      "keamanan_brute_force",
      "keamanan_login_superadmin",
      "keamanan_ubah_akses",
      "keamanan_perangkat",
      "keamanan_db_lisensi",
    ]);
    for (const kejadian of TELEGRAM_KEJADIAN.slice(18)) {
      expect(BIDANG_KEJADIAN[kejadian]).toBe("keamanan");
    }
  });

  // Vektor yang sama diuji di `desktop/telegram.rs` (`pesan_bk_kasus_baru_kembar`).
  test("pesanBkKasusBaru (vektor kembar tanpa kronologi)", () => {
    expect(TELEGRAM_SQL_BK_KASUS_BARU.toLowerCase()).not.toContain("kronologi");
    expect(
      pesanBkKasusBaru({
        kategori: "kedisiplinan",
        namaSiswa: "Ahmad Fauzi",
        namaRombel: "7.1",
        ringkasan: "Terlambat 3 kali berturut-turut",
        status: "Terbuka",
        oleh: "Guru BK",
      }),
    ).toBe(
      "🛡️ Kasus BK baru (Kedisiplinan)\nSiswa: Ahmad Fauzi (7.1)\nRingkasan: Terlambat 3 kali berturut-turut\nStatus: Terbuka · Dicatat oleh: Guru BK\nBuka menu Bimbingan Konseling di aplikasi untuk rincian lengkap.",
    );

    const panjang = "x".repeat(210);
    expect(
      pesanBkKasusBaru({
        kategori: "sosial",
        namaSiswa: "Siti Aminah",
        namaRombel: "",
        ringkasan: panjang,
        status: "Dalam Bimbingan",
        oleh: "",
      }),
    ).toBe(
      `🛡️ Kasus BK baru (Sosial)\nSiswa: Siti Aminah\nRingkasan: ${"x".repeat(199)}…\nStatus: Dalam Bimbingan · Dicatat oleh: -\nBuka menu Bimbingan Konseling di aplikasi untuk rincian lengkap.`,
    );
  });
});

// Vektor yang sama diuji di `desktop/telegram.rs` (`telegram_vektor_kepegawaian`).
describe("pesan Telegram kepegawaian", () => {
  const items = vektor.items as ItemPengingat[];

  test.each(
    vektor.kepegawaian.map((k) => [k.nama, k] as const),
  )("%s", (_, kasus) => {
    const hasil = antreanKepegawaian(items, kasus.hari_ini, kasus.jam, (k) =>
      kasus.siap.includes(k),
    ).map((a) => [a.id, a.kejadian, a.isi]);
    expect(hasil).toEqual(kasus.hasil);
  });

  test("tanpa NIK, gaji, tingkat SP, jenis pengajuan; pensiun hanya bulan", () => {
    const semua = vektor.kepegawaian[0]?.hasil ?? [];
    const pensiun = semua.find(([id]) => id?.startsWith("pensiun:"));
    expect(pensiun?.[2]).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    for (const [, , isi] of semua) {
      expect(isi).not.toMatch(/SP\d|Sakit|Izin|Cuti|Rp|NIK/);
    }
  });

  test("daftar dipotong 30 baris", () => {
    const hasil = antreanKepegawaian(
      Array.from(
        { length: vektor.banyak.jumlah },
        () => vektor.banyak.item as ItemPengingat,
      ),
      "2026-11-19",
      8,
      () => true,
    );
    expect(hasil.map((a) => a.isi)).toEqual([vektor.banyak.isi]);
    expect(hasil[0]?.isi.split("\n")).toHaveLength(32);
  });
});
