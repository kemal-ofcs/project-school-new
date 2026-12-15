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
const {
  aksiBarisAntrean,
  drainWaQueue,
  sendWaTestMessage,
  statusSetelahGagal,
} = await import("./wa-sender");

// Vektor yang sama diuji di `wa_sender.rs` (`keputusan_baris_antrean`,
// `status_setelah_gagal`).
describe("aturan murni antrean", () => {
  test("keputusan per baris", () => {
    const sakelar = { scan_masuk: true, bolos: false };
    const dilihat = new Set<string>();
    expect(aksiBarisAntrean("scan_masuk", sakelar, dilihat, "d1")).toBe(
      "kirim",
    );
    expect(aksiBarisAntrean("scan_masuk", sakelar, dilihat, "d1")).toBe(
      "batal_duplikat",
    );
    expect(aksiBarisAntrean("bolos", sakelar, dilihat, "d2")).toBe(
      "batal_nonaktif",
    );
    // Jenis yang tidak dikenal peta sakelar: dibatalkan, tidak pernah dikirim.
    expect(aksiBarisAntrean("jenis_baru", sakelar, dilihat, "d3")).toBe(
      "batal_nonaktif",
    );
  });

  test("status setelah gagal", () => {
    expect(statusSetelahGagal(0)).toEqual({ status: "Menunggu", percobaan: 1 });
    expect(statusSetelahGagal(1)).toEqual({ status: "Menunggu", percobaan: 2 });
    expect(statusSetelahGagal(2)).toEqual({ status: "Gagal", percobaan: 3 });
  });
});

const fetchAsli = globalThis.fetch;
// SATU klien untuk seluruh berkas, direset per tes. Di Bun Windows, membuka
// klien libsql baru setelah klien lain ditutup membuat modul native-nya
// segfault — pola yang sama dengan `attendance-dashboard.test.ts`.
const client: Client = createClient({ url: "file::memory:" });

beforeAll(async () => {
  await initDatabaseSchema(client);
});

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM notifikasi_wa;",
      "DELETE FROM app_wa_config;",
      "DELETE FROM setting_gex_system WHERE key IN ('wa_kirim_otomatis', 'wa_interval_aktif', 'wa_interval_min_detik', 'wa_interval_max_detik', 'wa_istirahat_tiap', 'wa_istirahat_menit', 'wa_jam_aktif_nyala', 'wa_jam_mulai_wib', 'wa_jam_selesai_wib', 'wa_kirim_berikutnya_pada', 'wa_kirim_beruntun', 'wa_gagal_beruntun', 'wa_beruntun_tanggal');",
    ],
    "write",
  );
});

afterEach(() => {
  globalThis.fetch = fetchAsli;
});

afterAll(() => client.close());

describe("klaim pengirim", () => {
  test("baris yang diklaim pengirim lain tidak disentuh; klaim basi diambil alih", async () => {
    await client.execute(
      `INSERT OR REPLACE INTO app_wa_config (id, provider, api_key, is_active, created_at, updated_at)
       VALUES ('default', 'fonnte', 'KUNCI', 1, datetime('now'), datetime('now'));`,
    );
    const baris = [
      ["bebas", "bolos", null, null],
      ["diklaim", "bolos", "hp-1", "datetime('now', '+5 minutes')"],
      ["basi", "bolos", "hp-2", "datetime('now', '-1 minutes')"],
      ["nonaktif", "scan_masuk", null, null],
    ] as const;
    for (const [id, jenis, oleh, sampai] of baris) {
      await client.execute({
        sql: `INSERT INTO notifikasi_wa (id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, created_at, updated_at, klaim_oleh, klaim_sampai)
              VALUES (?, ?, ?, '62812', 'Halo', datetime('now'), datetime('now'), ?, ${sampai ?? "NULL"});`,
        args: [id, `dedupe-${id}`, jenis, oleh],
      });
    }
    const terkirim: string[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      terkirim.push(String(init.body));
      return new Response(JSON.stringify({ status: true }));
    }) as unknown as typeof fetch;

    const hasil = await drainWaQueue(client, 25);

    expect(hasil.sent).toBe(2);
    expect(hasil.cancelled_disabled).toBe(1);
    expect(terkirim).toHaveLength(2);
    const status = await client.execute(
      "SELECT id_notifikasi, status, klaim_oleh FROM notifikasi_wa ORDER BY id_notifikasi;",
    );
    expect(
      status.rows.map((row) => [row.id_notifikasi, row.status, row.klaim_oleh]),
    ).toEqual([
      ["basi", "Terkirim", null],
      ["bebas", "Terkirim", null],
      ["diklaim", "Menunggu", "hp-1"],
      ["nonaktif", "Dibatalkan", null],
    ]);
  });
});

describe("kirim otomatis", () => {
  test("runner tidak mengirim apa pun selama sakelarnya mati; tombol manual tetap jalan", async () => {
    await client.execute(
      `INSERT OR REPLACE INTO app_wa_config (id, provider, api_key, is_active, created_at, updated_at)
       VALUES ('default', 'fonnte', 'KUNCI', 1, datetime('now'), datetime('now'));`,
    );
    const antre = (id: string) =>
      client.execute({
        sql: `INSERT INTO notifikasi_wa (id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, created_at, updated_at)
              VALUES (?, ?, 'bolos', '62812', 'Halo', datetime('now'), datetime('now'));`,
        args: [id, `dedupe-${id}`],
      });
    let panggilan = 0;
    globalThis.fetch = (async () => {
      panggilan++;
      return new Response(JSON.stringify({ status: true }));
    }) as unknown as typeof fetch;

    await antre("a");
    const mati = await drainWaQueue(client, 25, { otomatis: true });
    expect(mati.message).toBe("Kirim otomatis dimatikan.");
    expect(panggilan).toBe(0);

    const manual = await drainWaQueue(client, 25);
    expect(manual.sent).toBe(1);

    await client.execute(
      "INSERT INTO setting_gex_system (key, value) VALUES ('wa_kirim_otomatis', 'true');",
    );
    await antre("b");
    const hidup = await drainWaQueue(client, 25, { otomatis: true });
    expect(hidup.sent).toBe(1);
    expect(panggilan).toBe(2);
  });
});

describe("pacemaker interval anti-ban & GOWA", () => {
  const seedGowa = async () => {
    await client.execute(
      `INSERT OR REPLACE INTO app_wa_config (id, provider, api_key, api_url, is_active, created_at, updated_at)
       VALUES ('default', 'gowa', 'admin:rahasia', 'http://192.168.1.50:3000', 1, datetime('now'), datetime('now'));`,
    );
    await client.execute(
      `INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_jam_aktif_nyala', 'false');`,
    );
  };

  const antre = (id: string) =>
    client.execute({
      sql: `INSERT INTO notifikasi_wa (id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, created_at, updated_at)
            VALUES (?, ?, 'bolos', '628123456', 'Halo GOWA', datetime('now'), datetime('now'));`,
      args: [id, `dedupe-${id}`],
    });

  test("mode GOWA mengirim tepat 1 pesan lalu menahan panggilan kedua", async () => {
    await seedGowa();
    await antre("g1");
    await antre("g2");
    let panggilan = 0;
    globalThis.fetch = (async () => {
      panggilan++;
      return new Response(JSON.stringify({ code: "SUCCESS", message: "ok" }));
    }) as unknown as typeof fetch;

    const pertama = await drainWaQueue(client, 25);
    expect(pertama.sent).toBe(1);
    expect(pertama.skipped_interval).toBe(false);
    expect(pertama.next_send_after_sec).toBeGreaterThanOrEqual(15);
    expect(panggilan).toBe(1);

    const kedua = await drainWaQueue(client, 25);
    expect(kedua.sent).toBe(0);
    expect(kedua.skipped_interval).toBe(true);
    expect(kedua.next_send_after_sec).toBeGreaterThan(0);
    expect(panggilan).toBe(1);
  });

  test("di luar jam aktif WIB pesan tetap Menunggu dan tidak dibatalkan", async () => {
    await seedGowa();
    await antre("jam-1");
    const jamRes = await client.execute(
      "SELECT CAST(strftime('%H', 'now', '+7 hours') AS INTEGER) AS jam_wib;",
    );
    const jamSekarang = Number(jamRes.rows[0]?.jam_wib ?? 12);
    const start = jamSekarang === 0 ? 2 : 0;
    const end = jamSekarang === 0 ? 3 : 1;
    await client.batch(
      [
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_jam_aktif_nyala', 'true');",
          args: [],
        },
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_jam_mulai_wib', ?);",
          args: [String(start)],
        },
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_jam_selesai_wib', ?);",
          args: [String(end)],
        },
      ],
      "write",
    );
    let panggilan = 0;
    globalThis.fetch = (async () => {
      panggilan++;
      return new Response(JSON.stringify({ code: "SUCCESS" }));
    }) as unknown as typeof fetch;

    const hasil = await drainWaQueue(client, 25);
    expect(hasil.skipped_interval).toBe(true);
    expect(hasil.wait_reason).toBe("outside_active_hours");
    expect(panggilan).toBe(0);

    const row = await client.execute(
      "SELECT status FROM notifikasi_wa WHERE id_notifikasi = 'jam-1';",
    );
    expect(row.rows[0]?.status).toBe("Menunggu");
  });

  test("mencapai cooldownEvery memicu istirahat dan reset streak ke 0", async () => {
    await seedGowa();
    await antre("cd-1");
    const todayRes = await client.execute(
      "SELECT date('now', '+7 hours') AS today;",
    );
    const today = String(todayRes.rows[0]?.today ?? "");
    await client.batch(
      [
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_istirahat_tiap', '3');",
          args: [],
        },
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_istirahat_menit', '4');",
          args: [],
        },
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_kirim_beruntun', '2');",
          args: [],
        },
        {
          sql: "INSERT OR REPLACE INTO setting_gex_system (key, value) VALUES ('wa_beruntun_tanggal', ?);",
          args: [today],
        },
      ],
      "write",
    );
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ code: "SUCCESS" }),
      )) as unknown as typeof fetch;

    const hasil = await drainWaQueue(client, 25);
    expect(hasil.sent).toBe(1);
    expect(hasil.next_send_after_sec).toBe(240);
    expect(hasil.wait_reason).toBe("cooldown");

    const streak = await client.execute(
      "SELECT value FROM setting_gex_system WHERE key = 'wa_kirim_beruntun';",
    );
    expect(streak.rows[0]?.value).toBe("0");
  });

  test("error GOWA memicu backoff bertingkat dan reset saat sukses lagi", async () => {
    await seedGowa();
    await antre("err-1");
    let gagal = true;
    globalThis.fetch = (async () => {
      if (gagal) {
        return new Response(
          JSON.stringify({ code: "ERR", message: "WA disconnected" }),
          { status: 500 },
        );
      }
      return new Response(JSON.stringify({ code: "SUCCESS" }));
    }) as unknown as typeof fetch;

    const fail1 = await drainWaQueue(client, 25);
    expect(fail1.failed).toBe(1);
    expect(fail1.next_send_after_sec).toBe(60);

    await client.execute(
      "UPDATE setting_gex_system SET value = '' WHERE key = 'wa_kirim_berikutnya_pada';",
    );
    const fail2 = await drainWaQueue(client, 25);
    expect(fail2.failed).toBe(1);
    expect(fail2.next_send_after_sec).toBe(180);

    await client.execute(
      "UPDATE setting_gex_system SET value = '' WHERE key = 'wa_kirim_berikutnya_pada';",
    );
    gagal = false;
    const ok = await drainWaQueue(client, 25);
    expect(ok.sent).toBe(1);
    const failStreak = await client.execute(
      "SELECT value FROM setting_gex_system WHERE key = 'wa_gagal_beruntun';",
    );
    expect(failStreak.rows[0]?.value).toBe("0");
  });

  test("sendWaTestMessage mengirim 1 pesan uji tanpa menyentuh tabel notifikasi_wa", async () => {
    await seedGowa();
    let lastUrl = "";
    globalThis.fetch = (async (url: string) => {
      lastUrl = url;
      return new Response(JSON.stringify({ code: "SUCCESS" }));
    }) as unknown as typeof fetch;

    const res = await sendWaTestMessage(client, { phone: "081234567890" });
    expect(res.sukses).toBe(true);
    expect(lastUrl).toBe("http://192.168.1.50:3000/send/message");

    const countRes = await client.execute(
      "SELECT COUNT(*) AS total FROM notifikasi_wa;",
    );
    expect(Number(countRes.rows[0]?.total ?? 0)).toBe(0);
  });
});
