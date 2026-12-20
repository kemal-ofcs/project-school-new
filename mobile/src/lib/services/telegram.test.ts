import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { type Client, createClient } from "@libsql/client";

mock.module("server-only", () => ({}));

const { initDatabaseSchema } = await import("@/lib/db-schema");
const { runDatabaseMigrations } = await import("@/lib/db-migrations");
const {
  catatKepegawaian,
  drainTelegram,
  getTelegramConfig,
  saveTelegramConfig,
} = await import("./telegram");
const { HARI_INI_SQL } = await import("@/lib/validations/hris");
const vektor = (await import("@/lib/validations/telegram.vektor.json")).default;
const vektorPengingat = (
  await import("@/lib/validations/hr-pengingat.vektor.json")
).default;
const {
  TELEGRAM_SQL_JAM_WIB,
  TELEGRAM_SQL_PEMBAYARAN,
  TELEGRAM_SQL_PEMBAYARAN_BATAL,
  TELEGRAM_SQL_STOK_MENIPIS,
} = await import("@/lib/validations/telegram");

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0";
const fetchAsli = globalThis.fetch;
// SATU klien untuk seluruh berkas, direset per tes (pola `wa-sender.test.ts`):
// di Bun Windows, klien libsql baru setelah klien lain ditutup bisa segfault.
const client: Client = createClient({ url: "file::memory:" });

type Kiriman = { url: string; body: Record<string, unknown> };
let kiriman: Kiriman[] = [];
let jawaban: () => Response = () =>
  new Response('{"ok":true,"result":{}}', { status: 200 });

beforeAll(async () => {
  await initDatabaseSchema(client);
  await runDatabaseMigrations(client);
}, 60_000);

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM app_telegram_setting;",
      "DELETE FROM notifikasi_telegram;",
      "DELETE FROM inventory_pengajuan;",
      "DELETE FROM inventory_pengajuan_baris;",
      "DELETE FROM inventory_barang;",
      "DELETE FROM keu_pinjaman;",
      "DELETE FROM keu_tutup_buku;",
      "DELETE FROM keu_pembayaran;",
      "DELETE FROM keu_pembayaran_batal;",
      "DELETE FROM payroll_audit_logs;",
      "DELETE FROM payroll_runs;",
    ],
    "write",
  );
  kiriman = [];
  jawaban = () => new Response('{"ok":true,"result":{}}', { status: 200 });
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    kiriman.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return jawaban();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = fetchAsli;
});

afterAll(() => {
  client.close();
});

async function aktifkan(kirim: Record<string, string> = {}) {
  const nilai: Record<string, string> = {
    bot_token: TOKEN,
    aktif: "1",
    "grup:inventaris": "-100111",
    "grup:keuangan": "-222",
    "grup:pimpinan": "-333",
    "kirim:pengajuan_baru": "1",
    "kirim:pengajuan_putus": "1",
    "kirim:stok_menipis": "0",
    ...kirim,
  };
  for (const [kunci, isi] of Object.entries(nilai)) {
    await client.execute({
      sql: "INSERT OR REPLACE INTO app_telegram_setting (kunci, nilai) VALUES (?, ?);",
      args: [kunci, isi],
    });
  }
  await client.execute(
    "INSERT OR REPLACE INTO app_telegram_setting (kunci, nilai) VALUES ('aktif_sejak', datetime('now', '-1 hour'));",
  );
}

async function pengajuan(
  id: string,
  dibuat: string,
  keputusan: { disetujuiOleh?: string } = {},
) {
  await client.execute({
    sql: `INSERT INTO inventory_pengajuan (id_pengajuan, tanggal, seri, nomor_urut, nomor, keperluan,
            sidik_baris, diajukan_oleh, disetujui_pada, disetujui_oleh, created_at)
          VALUES (?, '2026-11-08', 'W', 1, ?, 'Alat tulis', 'x', 'sarpras', ?, ?, datetime('now', ?));`,
    args: [
      id,
      `PB-${id}`,
      keputusan.disetujuiOleh ? "2026-11-08 09:00:00" : null,
      keputusan.disetujuiOleh ?? null,
      dibuat,
    ],
  });
  if (keputusan.disetujuiOleh) {
    await client.execute({
      sql: "UPDATE inventory_pengajuan SET disetujui_pada = datetime('now', '+7 hours', '-5 minutes') WHERE id_pengajuan = ?;",
      args: [id],
    });
  }
  await client.batch(
    [
      {
        sql: "INSERT INTO inventory_pengajuan_baris (id_baris, id_pengajuan, urutan, nama_barang, satuan, desimal, jumlah, harga_satuan) VALUES (?, ?, 1, 'Kertas', 'rim', 0, 2, 50000);",
        args: [`${id}-1`, id],
      },
      {
        sql: "INSERT INTO inventory_pengajuan_baris (id_baris, id_pengajuan, urutan, nama_barang, satuan, desimal, jumlah, harga_satuan) VALUES (?, ?, 2, 'Cairan', 'liter', 1, 150, 10000);",
        args: [`${id}-2`, id],
      },
    ],
    "write",
  );
}

describe("pengirim Telegram", () => {
  test("belum aktif: tidak mencatat dan tidak mengirim apa pun", async () => {
    await pengajuan("a", "-10 minutes");
    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.pesan).toBe("Notifikasi Telegram belum aktif.");
    expect(kiriman).toHaveLength(0);
    const antrean = await client.execute(
      "SELECT COUNT(*) AS n FROM notifikasi_telegram;",
    );
    expect(Number(antrean.rows[0]?.n)).toBe(0);
  });

  test("pengajuan baru ke grup Keuangan, sekali saja", async () => {
    await aktifkan();
    await pengajuan("a", "-10 minutes");
    // Dibuat sebelum Telegram diaktifkan: tidak dikirim.
    await pengajuan("lama", "-2 hours");

    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil).toMatchObject({ diproses: 1, terkirim: 1, gagal: 0 });
    expect(kiriman).toHaveLength(1);
    expect(kiriman[0]?.url).toBe(
      `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    );
    expect(kiriman[0]?.body).toEqual({
      chat_id: "-222",
      // 2 × 50.000 + 1,50 × 10.000
      text: "📦 Pengajuan pembelian baru: PB-a\nKeperluan: Alat tulis\nTotal: Rp115.000 (2 barang)\nDiajukan oleh: sarpras\nMenunggu ACC di aplikasi.",
      disable_web_page_preview: true,
    });

    await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(kiriman).toHaveLength(1);
  });

  test("keputusan ACC ke grup Inventaris; pengajuan yang sudah diputus tidak dikirim sebagai baru", async () => {
    await aktifkan();
    await pengajuan("b", "-10 minutes", { disetujuiOleh: "bendahara" });
    await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(kiriman).toHaveLength(1);
    expect(kiriman[0]?.body.chat_id).toBe("-100111");
    expect(String(kiriman[0]?.body.text)).toStartWith(
      "✅ Pengajuan PB-b disetujui\n",
    );
  });

  test("gagal kirim: dicoba ulang dan token tidak bocor ke pesan galat", async () => {
    await aktifkan();
    await pengajuan("c", "-10 minutes");
    jawaban = () => {
      throw new Error(`connect ECONNREFUSED /bot${TOKEN}/sendMessage`);
    };
    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.gagal).toBe(1);
    const baris = await client.execute(
      "SELECT status, attempt_count, last_error, klaim_oleh FROM notifikasi_telegram;",
    );
    expect(baris.rows[0]?.status).toBe("Menunggu");
    expect(Number(baris.rows[0]?.attempt_count)).toBe(1);
    expect(baris.rows[0]?.klaim_oleh).toBeNull();
    expect(String(baris.rows[0]?.last_error)).not.toContain(TOKEN);
    expect(String(baris.rows[0]?.last_error)).toContain("/bot***/");
  });

  // Data `asing` sama dengan `telegram_kejadian_asing_menunggu` (Rust).
  test("kejadian asing tetap Menunggu dan tidak menyumbat; yang dimatikan dibatalkan", async () => {
    await aktifkan({ "kirim:pengajuan_baru": "0" });
    const { jumlah_asing, kejadian_asing, dikenal, dibatalkan } = vektor.asing;
    for (let n = 1; n <= jumlah_asing; n++) {
      await client.execute({
        sql: "INSERT INTO notifikasi_telegram (id_notifikasi, kejadian, isi_pesan) VALUES (?, ?, 'x');",
        args: [`asing-${String(n).padStart(2, "0")}`, kejadian_asing],
      });
    }
    await client.execute({
      sql: "INSERT INTO notifikasi_telegram (id_notifikasi, kejadian, isi_pesan) VALUES (?, ?, 'y');",
      args: dikenal,
    });
    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.dibatalkan).toBe(dibatalkan);
    expect(kiriman).toHaveLength(0);
    const status = await client.execute(
      "SELECT kejadian, status, COUNT(*) AS n FROM notifikasi_telegram GROUP BY kejadian, status ORDER BY kejadian;",
    );
    expect(status.rows.map((r) => [r.kejadian, r.status, Number(r.n)])).toEqual(
      [
        [kejadian_asing, "Menunggu", jumlah_asing],
        [dikenal[1], "Dibatalkan", 1],
      ],
    );
  });

  test("SQL stok dan jam WIB berjalan pada skema nyata", async () => {
    await client.execute(
      "INSERT INTO inventory_barang (id_barang, kode_barang, nama_barang, tipe, satuan, stok_minimum) VALUES ('b1', 'BRG-1', 'Kertas A4', 'Habis Pakai', 'rim', 5), ('b2', 'BRG-2', 'Spidol', 'Habis Pakai', 'pcs', 0);",
    );
    const stok = await client.execute(TELEGRAM_SQL_STOK_MENIPIS);
    expect(stok.rows.map((row) => row.kode_barang)).toEqual(["BRG-1"]);
    expect(Number(stok.rows[0]?.stok_baik)).toBe(0);
    const jam = await client.execute(TELEGRAM_SQL_JAM_WIB);
    expect(String(jam.rows[0]?.tanggal)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("kejadian keuangan", () => {
  test("kasbon baru dan tutup/buka buku ke grup Keuangan, tanpa nama karyawan", async () => {
    await aktifkan({ "kirim:kasbon_baru": "1", "kirim:tutup_buku": "1" });
    await client.batch(
      [
        `INSERT INTO keu_pinjaman (id_pinjaman, id_karyawan, nama_karyawan, pokok, cicilan, mulai_potong,
           status, tanggal_pengajuan, diajukan_oleh, created_at)
         VALUES ('k1', 'kar-1', 'Siti Rahma', 2000000, 500000, '2026-12', 'Diajukan', '2026-11-08', 'siti', datetime('now', '-5 minutes')),
                ('k2', 'kar-2', 'Andi', 1000000, 250000, '2026-12', 'Disetujui', '2026-11-08', 'andi', datetime('now', '-5 minutes'));`,
        `INSERT INTO keu_tutup_buku (id_tutup, sampai_tanggal, dibuat_oleh, kode_perangkat, waktu_perangkat, saldo_json, status, created_at)
         VALUES ('t1', '2026-09-30', 'bendahara', 'web', '2026-11-08 08:00:00', '{}', 'Aktif', datetime('now', '-5 minutes')),
                ('t0', '2026-08-31', 'bendahara', 'web', '2026-09-01 08:00:00', '{}', 'Dibuka', datetime('now', '-60 days'));`,
        `UPDATE keu_tutup_buku SET alasan_buka = 'Salah input', dibuka_oleh = 'kepala',
           dibuka_pada = datetime('now', '+7 hours', '-2 minutes') WHERE id_tutup = 't0';`,
      ],
      "write",
    );
    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.terkirim).toBe(3);
    expect(kiriman.every((item) => item.body.chat_id === "-222")).toBe(true);
    const teks = kiriman.map((item) => String(item.body.text));
    expect(teks).toContain(
      "💰 Pengajuan kasbon baru\nPokok: Rp2.000.000\nCicilan: Rp500.000 per bulan, mulai potong gaji Desember 2026\nMenunggu keputusan di aplikasi.",
    );
    expect(teks.join("\n")).not.toContain("Siti");
    expect(teks).toContain(
      "🔒 Buku ditutup sampai 30/09/2026\nOleh: bendahara",
    );
    expect(teks).toContain(
      "🔓 Buku dibuka kembali (tutup sampai 31/08/2026)\nOleh: kepala\nAlasan: Salah input",
    );
  });

  test("SQL rekap pembayaran: kuitansi batal tidak dihitung masuk", async () => {
    await client.batch(
      [
        `INSERT INTO keu_pembayaran (id_pembayaran, id_siswa, nama_siswa, tanggal, seri, nomor_urut, nomor, metode, total, dibuat_oleh)
         VALUES ('p1', 's1', 'A', '2026-11-07', 'W', 1, 'KW-1', 'Tunai', 100000, 'kasir'),
                ('p2', 's2', 'B', '2026-11-07', 'W', 2, 'KW-2', 'Transfer', 250000, 'kasir'),
                ('p3', 's3', 'C', '2026-11-07', 'W', 3, 'KW-3', 'Tunai', 50000, 'kasir'),
                ('p4', 's4', 'D', '2026-11-06', 'W', 4, 'KW-4', 'Tunai', 75000, 'kasir');`,
        `INSERT INTO keu_pembayaran_batal (id_pembayaran, alasan, dibatalkan_oleh, created_at)
         VALUES ('p3', 'Salah siswa', 'kasir', '2026-11-07 03:00:00');`,
      ],
      "write",
    );
    const masuk = await client.execute({
      sql: TELEGRAM_SQL_PEMBAYARAN,
      args: ["2026-11-07"],
    });
    expect(
      masuk.rows.map((row) => [
        row.metode,
        Number(row.jumlah),
        Number(row.total),
      ]),
    ).toEqual([
      ["Tunai", 1, 100000],
      ["Transfer", 1, 250000],
    ]);
    const batal = await client.execute({
      sql: TELEGRAM_SQL_PEMBAYARAN_BATAL,
      args: ["2026-11-07"],
    });
    expect(Number(batal.rows[0]?.jumlah)).toBe(1);
    expect(Number(batal.rows[0]?.total)).toBe(50000);
  });
});

describe("kejadian pimpinan", () => {
  test("status gaji ke grup Pimpinan: DRAFT, SUBMITTED, REVIEWED, REJECTED terkirim tanpa nama pegawai", async () => {
    await aktifkan({ "kirim:gaji_status": "1" });
    await client.batch(
      [
        `INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status,
           total_gross_payout, total_net_payout, total_employees, created_by)
         VALUES ('run1', 'k-run1', '2026-10-01', '2026-10-31', 'REJECTED', 200000000, 187400000, 42, 'staf');`,
        `INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi, total_regular_hours,
           total_overtime_hours, total_overtime_index, rate_per_hour, basic_salary, overtime_salary,
           gross_salary, net_salary, breakdown_snapshot)
         VALUES ('it1', 'run1', 'kar-1', 'Siti Rahma', 'Guru', 160, 0, 0, 25000, 4000000, 0, 4000000, 3800000, '{}');`,
        `INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at)
         VALUES ('a-draft', 'run1', 'CREATE_RUN', NULL, 'DRAFT', 'staf', 'Batch payroll dibuat.', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 minutes')),
                ('a1', 'run1', 'TRANSITION_STATUS', 'DRAFT', 'SUBMITTED', 'staf', 'Mohon ditinjau', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 minutes')),
                ('a2', 'run1', 'TRANSITION_STATUS', 'SUBMITTED', 'REVIEWED', 'bendahara', '', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 minutes')),
                ('a3', 'run1', 'TRANSITION_STATUS', 'REVIEWED', 'REJECTED', 'kepala', 'Lembur belum cocok', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 minutes')),
                ('a0', 'run1', 'TRANSITION_STATUS', 'DRAFT', 'REVIEWED', 'bendahara', '', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-2 hours'));`,
      ],
      "write",
    );
    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.terkirim).toBe(4);
    const teks = kiriman.map((k) => String(k.body.text));
    expect(kiriman.every((k) => k.body.chat_id === "-333")).toBe(true);
    expect(teks).toContain(
      "💼 Proses gaji 01/10/2026–31/10/2026 dibuat (draft)\n42 pegawai · total bersih Rp187.400.000\nOleh: staf",
    );
    expect(teks).toContain(
      "💼 Proses gaji 01/10/2026–31/10/2026 diajukan untuk review\n42 pegawai · total bersih Rp187.400.000\nOleh: staf\nCatatan: Mohon ditinjau",
    );
    expect(teks).toContain(
      "💼 Proses gaji 01/10/2026–31/10/2026 menunggu persetujuan\n42 pegawai · total bersih Rp187.400.000\nOleh: bendahara",
    );
    expect(teks).toContain(
      "💼 Proses gaji 01/10/2026–31/10/2026 ditolak\n42 pegawai · total bersih Rp187.400.000\nOleh: kepala\nAlasan: Lembur belum cocok",
    );
    expect(teks.join("\n")).not.toContain("Siti");
  });

  test("buku dibuka kembali: satu pesan ke Keuangan dan satu ke Pimpinan", async () => {
    await aktifkan({
      "kirim:tutup_buku": "1",
      "kirim:buka_buku_pimpinan": "1",
    });
    await client.execute(
      `INSERT INTO keu_tutup_buku (id_tutup, sampai_tanggal, dibuat_oleh, kode_perangkat, waktu_perangkat, saldo_json,
         status, alasan_buka, dibuka_oleh, dibuka_pada, created_at)
       VALUES ('t9', '2026-08-31', 'bendahara', 'web', '2026-09-01 08:00:00', '{}', 'Dibuka', 'Salah input', 'kepala',
         datetime('now', '+7 hours', '-2 minutes'), datetime('now', '-60 days'));`,
    );
    await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(kiriman.map((item) => item.body.chat_id).sort()).toEqual([
      "-222",
      "-333",
    ]);
    const id = await client.execute(
      "SELECT id_notifikasi FROM notifikasi_telegram ORDER BY id_notifikasi;",
    );
    expect(id.rows.map((row) => row.id_notifikasi)).toEqual([
      "buka-pimpinan:t9",
      "buka:t9",
    ]);
  });

  test("kasus BK baru ke grup Pimpinan tanpa membocorkan kronologi", async () => {
    await aktifkan({ "kirim:bk_kasus_baru": "1" });
    await client.batch(
      [
        `INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
         VALUES ('ta-bk', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1, datetime('now'), datetime('now'));`,
        `INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
         VALUES ('r-bk', 'ta-bk', 7, '7.1');`,
        `INSERT INTO siswa_data (id_siswa, nis, nama_lengkap, id_rombel, angkatan, status, created_at, updated_at)
         VALUES ('s-bk', '1001', 'Ahmad Fauzi', 'r-bk', 2026, 'Aktif', datetime('now'), datetime('now'));`,
        `INSERT INTO bk_kasus (id_kasus, id_siswa, id_tahun_ajaran, kategori, ringkasan, kronologi, status, dibuat_oleh, created_at, updated_at)
         VALUES ('bk-baru', 's-bk', 'ta-bk', 'kedisiplinan', 'Terlambat upacara', 'RAHASIA-KRONOLOGI-SENSITIF', 'Terbuka', 'bk', datetime('now', '-2 minutes'), datetime('now')),
                ('bk-lama', 's-bk', 'ta-bk', 'akademik', 'Nilai turun', 'kronologi-lama', 'Terbuka', 'bk', datetime('now', '-2 hours'), datetime('now'));`,
      ],
      "write",
    );

    const hasil = await drainTelegram(client, "uji", { jedaMs: 0 });
    expect(hasil.terkirim).toBe(1);
    expect(kiriman[0]?.body.chat_id).toBe("-333");
    const teksPesan = String(kiriman[0]?.body.text ?? "");
    expect(teksPesan).toContain("Ahmad Fauzi (7.1)");
    expect(teksPesan).toContain("Kedisiplinan");
    expect(teksPesan).toContain("Terlambat upacara");
    expect(teksPesan).not.toContain("RAHASIA-KRONOLOGI-SENSITIF");

    const id = await client.execute(
      "SELECT id_notifikasi FROM notifikasi_telegram ORDER BY id_notifikasi;",
    );
    expect(id.rows.map((row) => row.id_notifikasi)).toEqual([
      "bk-kasus:bk-baru",
    ]);
  });
});

describe("konfigurasi Telegram", () => {
  const draft = {
    aktif: true,
    botToken: "",
    grup: {
      inventaris: " -100111 ",
      keuangan: "",
      pimpinan: "",
      kepegawaian: "",
      keamanan: "",
    },
    kirim: {
      pengajuan_baru: true,
      pengajuan_putus: true,
      stok_menipis: false,
      pembayaran_harian: false,
      kasbon_baru: false,
      tutup_buku: false,
      gaji_status: false,
      buka_buku_pimpinan: false,
      bk_kasus_baru: false,
      kontrak_berakhir: false,
      percobaan_berakhir: false,
      kgb: false,
      pensiun: false,
      dokumen_kedaluwarsa: false,
      sp_berakhir: false,
      pengajuan_menunggu: false,
      jp_tanpa_penanganan: false,
      sk_pembagian_tugas: true,
      keamanan_canary: false,
      keamanan_brute_force: false,
      keamanan_login_superadmin: false,
      keamanan_ubah_akses: false,
      keamanan_perangkat: false,
      keamanan_db_lisensi: false,
    },
  };

  test("aktif tanpa token ditolak", async () => {
    await expect(saveTelegramConfig(client, draft)).rejects.toThrow(
      "Isi token bot lebih dulu",
    );
  });

  test("token disimpan tetapi tidak pernah dikembalikan; aktif_sejak diisi", async () => {
    const config = await saveTelegramConfig(client, {
      ...draft,
      botToken: TOKEN,
    });
    expect(config).toMatchObject({
      aktif: true,
      tokenTersimpan: true,
      tokenAkhir: "saw0",
      grup: { inventaris: "-100111", keuangan: "", pimpinan: "" },
    });
    expect(JSON.stringify(config)).not.toContain(TOKEN);
    const sejak = await client.execute(
      "SELECT nilai FROM app_telegram_setting WHERE kunci = 'aktif_sejak';",
    );
    expect(String(sejak.rows[0]?.nilai)).toMatch(/^\d{4}-\d{2}-\d{2} /);

    // Simpan ulang tanpa token: token lama tetap.
    await saveTelegramConfig(client, draft);
    expect((await getTelegramConfig(client)).tokenTersimpan).toBe(true);
  });

  test("id grup yang bukan angka ditolak", async () => {
    await expect(
      saveTelegramConfig(client, {
        ...draft,
        botToken: TOKEN,
        grup: { ...draft.grup, inventaris: "t.me/abc" },
      }),
    ).rejects.toThrow("Id grup Inventaris tidak valid");
  });
});

// Pasangan Rust: `telegram_kepegawaian_siklus` dan `telegram_kepegawaian_muat`
// di `desktop/telegram.rs`, dengan data vektor yang sama.
describe("kejadian kepegawaian", () => {
  const hariIni = async () =>
    String((await client.execute(HARI_INI_SQL)).rows[0]?.hari_ini ?? "");
  const jalankan = async (daftar: readonly string[], hari: string) => {
    for (const sql of daftar) {
      await client.execute({ sql, args: sql.includes("?1") ? [hari] : [] });
    }
  };
  const semuaId = async () =>
    (
      await client.execute(
        "SELECT id_notifikasi FROM notifikasi_telegram ORDER BY id_notifikasi;",
      )
    ).rows.map((r) => String(r.id_notifikasi));

  beforeEach(async () => {
    await client.batch(
      [
        "DELETE FROM master_data;",
        "DELETE FROM hr_profil;",
        "DELETE FROM hr_kontrak;",
        "DELETE FROM hr_dokumen;",
        "DELETE FROM hr_sp;",
        "DELETE FROM hr_pengajuan;",
        "DELETE FROM hr_pengajuan_keputusan;",
        "DELETE FROM akademik_tahun_ajaran;",
        "DELETE FROM akademik_rombel;",
        "DELETE FROM jadwal_mengajar;",
        "DELETE FROM hr_jp_penanganan;",
      ],
      "write",
    );
  });

  test("siklus: jendela 30 lalu 7, tanpa ganda, runner mati, dinyalakan di H-5", async () => {
    const hari = await hariIni();
    await jalankan(vektor.siklus.sql, hari);
    for (const langkah of vektor.siklus.langkah) {
      await jalankan(langkah.sql, hari);
      await catatKepegawaian(client, () => langkah.kirim, 8);
      expect([langkah.nama, await semuaId()]).toEqual([
        langkah.nama,
        langkah.ids,
      ]);
    }
  });

  test("data pemuat kartu: semua pengingat tercatat, tanpa data terlarang", async () => {
    const hari = await hariIni();
    await jalankan(vektorPengingat.muat.sql, hari);
    await catatKepegawaian(client, () => true, 8);
    expect((await semuaId()).map((id) => id.split(":")[0])).toEqual(
      vektor.muat.awalan,
    );
    const isi = (
      await client.execute("SELECT isi_pesan FROM notifikasi_telegram;")
    ).rows.map((r) => String(r.isi_pesan));
    for (const teks of vektor.muat.terlarang) {
      expect(isi.filter((pesan) => pesan.includes(teks))).toEqual([]);
    }
  });
});
