import {
  afterAll,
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
  cancelQueuedSlipEmail,
  drainSlipEmailQueue,
  enqueueManualSlipEmails,
  getSlipEmailRunStatus,
  getSlipEmailSettings,
  saveSlipEmailSettings,
} = await import("@/lib/services/payroll-slip-email");
const { PESAN_MASIH_MENUNGGU, PESAN_RUN_BELUM_PAID } = await import(
  "@/lib/validations/payroll-slip-email"
);

// Pola satu klien per berkas tes agar modul native libsql di Windows tidak segfault.
let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await initDatabaseSchema(client);
});

afterAll(() => client.close());

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM payroll_slip_email;",
      "DELETE FROM app_payroll_slip_setting;",
      "DELETE FROM payroll_audit_logs;",
      "DELETE FROM payroll_items;",
      "DELETE FROM payroll_runs;",
      "DELETE FROM master_data;",
      "UPDATE app_mail_config SET is_active = 1, api_key = 're_test', sender_email = 'no-reply@sekolah.id', sender_name = 'SMP Nusantara' WHERE id = 'default';",
    ],
    "write",
  );
  await client.execute({
    sql: `INSERT INTO master_data (id_unik, nama, divisi, id_shift, email) VALUES
      ('E1', 'Siti Aminah', 'Guru', 1, 'siti@sekolah.id'),
      ('E2', 'Budi Santoso', 'Tata Usaha', 1, ''),
      ('E3', 'Rina Wati', 'Guru', 1, 'rina@sekolah.id');`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status, total_gross_payout, total_net_payout, total_employees, created_by) VALUES
      ('RUN-DRAFT', 'k-draft', '2026-11-01', '2026-11-30', 'DRAFT', 1000000, 1000000, 1, 'bendahara'),
      ('RUN-OLD', 'k-old', '2026-10-01', '2026-10-31', 'PAID', 3000000, 3000000, 2, 'bendahara'),
      ('RUN-NEW', 'k-new', '2026-11-01', '2026-11-30', 'PAID', 4000000, 3900000, 3, 'bendahara');`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi, ptkp_status, total_regular_hours, total_overtime_hours, total_overtime_index, rate_per_hour, basic_salary, overtime_salary, gross_salary, net_salary, breakdown_snapshot) VALUES
      ('I-D1', 'RUN-DRAFT', 'E1', 'Siti Aminah', 'Guru', 'TK/0', 100, 0, 0, 10000, 1000000, 0, 1000000, 1000000, '{}'),
      ('I-O1', 'RUN-OLD', 'E1', 'Siti Aminah', 'Guru', 'TK/0', 100, 0, 0, 15000, 1500000, 0, 1500000, 1500000, '{}'),
      ('I-N1', 'RUN-NEW', 'E1', 'Siti Aminah', 'Guru', 'TK/0', 100, 0, 0, 20000, 2000000, 0, 2000000, 1950000, '{}'),
      ('I-N2', 'RUN-NEW', 'E2', 'Budi Santoso', 'Tata Usaha', 'TK/0', 100, 0, 0, 10000, 1000000, 0, 1000000, 950000, '{}'),
      ('I-N3', 'RUN-NEW', 'E3', 'Rina Wati', 'Guru', 'TK/0', 100, 0, 0, 10000, 1000000, 0, 1000000, 1000000, '{}');`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at) VALUES
      ('A-OLD', 'RUN-OLD', 'TRANSITION_STATUS', 'APPROVED', 'PAID', 'bendahara', '', datetime('now', '-2 days'));`,
    args: [],
  });
});

describe("services/payroll-slip-email (integrasi LibSQL)", () => {
  test("bawaan mati tidak mengantre otomatis dan menolak run non-PAID", async () => {
    const awal = await getSlipEmailSettings(client);
    expect(awal.aktif).toBe(false);
    expect(awal.mailSiap).toBe(true);

    const drainMati = await drainSlipEmailQueue(client, {
      actor: "admin",
      jedaMs: 0,
    });
    expect(drainMati.terdeteksi).toBe(0);
    expect(drainMati.terkirim).toBe(0);

    await expect(
      enqueueManualSlipEmails(client, { runId: "RUN-DRAFT" }, "admin"),
    ).rejects.toThrow(PESAN_RUN_BELUM_PAID);
  });

  test("sakelar aktif + aktif_sejak melewati run lama, mengirim HTML/teks dengan template kustom, dan menandai tanpa email", async () => {
    await saveSlipEmailSettings(
      client,
      {
        aktif: true,
        replyTo: "bendahara@sekolah.id",
        subjekTemplate: "Gaji {periode} - {nama}",
        pesanPembuka: "Yth. {nama}, gaji bersih {gaji_bersih}.",
        pesanPenutup: "Salam hangat dari {instansi}.",
      },
      "superadmin",
    );
    await client.execute({
      sql: `INSERT INTO payroll_audit_logs (id, payroll_run_id, action, old_status, new_status, performed_by, notes, created_at)
            VALUES ('A-NEW', 'RUN-NEW', 'TRANSITION_STATUS', 'APPROVED', 'PAID', 'bendahara', '', datetime('now', '+1 second'));`,
      args: [],
    });

    const terkirimKe: Array<{
      to: string;
      subject: string;
      replyTo?: string;
      html: string;
    }> = [];
    const hasil = await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async (_c, to, subject, _text, html, replyTo) => {
        terkirimKe.push({ to, subject, replyTo, html });
        return { delivered: true, message: "ok", detail: "" };
      },
    });

    expect(hasil.terdeteksi).toBe(2);
    expect(hasil.tanpaEmail).toBe(1);
    expect(hasil.terkirim).toBe(2);
    expect(hasil.dihentikanGlobal).toBe(false);
    expect(terkirimKe.map((x) => x.to).sort()).toEqual([
      "rina@sekolah.id",
      "siti@sekolah.id",
    ]);
    expect(terkirimKe[0]?.replyTo).toBe("bendahara@sekolah.id");
    expect(terkirimKe[0]?.subject).toContain("2026-11-01 s.d. 2026-11-30");
    expect(terkirimKe[0]?.html).toContain("Salam hangat dari");

    // Run lama pra-aktif_sejak tetap belum pernah dikirim otomatis.
    const oldStatus = await getSlipEmailRunStatus(client, "RUN-OLD");
    expect(oldStatus.riwayat).toHaveLength(0);

    // Run baru: 2 Terkirim, 1 Tanpa Email.
    const newStatus = await getSlipEmailRunStatus(client, "RUN-NEW");
    expect(newStatus.ringkasan.terkirim).toBe(2);
    expect(newStatus.ringkasan.tanpaEmail).toBe(1);

    // TU melengkapi email E2, lalu kirim ulang manual memakai email baru.
    await client.execute({
      sql: "UPDATE master_data SET email = 'budi.baru@sekolah.id' WHERE id_unik = 'E2';",
      args: [],
    });
    const enq = await enqueueManualSlipEmails(
      client,
      { runId: "RUN-NEW", payrollItemId: "I-N2" },
      "bendahara",
    );
    expect(enq.diantre).toBe(1);

    // Klik ganda saat masih Menunggu ditolak.
    await expect(
      enqueueManualSlipEmails(
        client,
        { runId: "RUN-NEW", payrollItemId: "I-N2" },
        "bendahara",
      ),
    ).rejects.toThrow(PESAN_MASIH_MENUNGGU);

    const hasil2 = await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async (_c, to) => {
        expect(to).toBe("budi.baru@sekolah.id");
        return { delivered: true, message: "ok", detail: "" };
      },
    });
    expect(hasil2.terkirim).toBe(1);
  });

  test("HTTP 429 menghentikan batch tanpa membakar percobaan, manual trigger melepas tunda, dan batal bekerja", async () => {
    const enq = await enqueueManualSlipEmails(
      client,
      { runId: "RUN-NEW", hanyaBelumTerkirim: true },
      "bendahara",
    );
    expect(enq.diantre).toBe(2);
    expect(enq.tanpaEmail).toBe(1);

    let dipanggil = 0;
    const kena429 = await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => {
        dipanggil++;
        return {
          delivered: false,
          statusCode: 429,
          message: "Kuota habis",
          detail: "HTTP 429 dari brevo: daily limit",
        };
      },
    });
    expect(dipanggil).toBe(1);
    expect(kena429.dihentikanGlobal).toBe(true);
    expect(kena429.gagal).toBe(0);

    // Kedua baris tetap Menunggu (tidak hangus Gagal).
    const st = await getSlipEmailRunStatus(client, "RUN-NEW");
    expect(st.ringkasan.menunggu).toBe(2);
    expect(st.ringkasan.gagal).toBe(0);

    // A2-48: drain non-manual kedua TIDAK boleh menembak baris ke-2 selama tunda-global aktif.
    let dipanggilLagi = 0;
    const tahan = await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => {
        dipanggilLagi++;
        return { delivered: true, message: "ok", detail: "" };
      },
    });
    expect(dipanggilLagi).toBe(0);
    expect(tahan.terkirim).toBe(0);

    // Batalkan salah satu baris yang sedang tunda-global.
    const satuMenunggu = st.riwayat.find((r) => r.status === "Menunggu");
    if (!satuMenunggu) throw new Error("Seharusnya ada baris Menunggu.");
    await cancelQueuedSlipEmail(client, satuMenunggu.idKirim, "bendahara");

    // Manual trigger melepas tunda-global dan mengirim baris tersisa.
    const lanjut = await drainSlipEmailQueue(client, {
      manualTrigger: true,
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => ({ delivered: true, message: "ok", detail: "" }),
    });
    expect(lanjut.terkirim).toBe(1);
  });

  test("A2-49 backoff coba-lagi, A2-50 partial unique index, dan A2-64 sanitasi error", async () => {
    const enq = await enqueueManualSlipEmails(
      client,
      { runId: "RUN-NEW", payrollItemId: "I-N1" },
      "bendahara",
    );
    expect(enq.diantre).toBe(1);

    // A2-50: partial unique index menolak baris Menunggu ganda untuk payroll_item_id yang sama.
    await expect(
      client.execute({
        sql: `INSERT INTO payroll_slip_email (id_kirim, payroll_run_id, payroll_item_id, id_karyawan, email_tujuan, status, jenis, dipicu_oleh)
              VALUES ('dup-menunggu', 'RUN-NEW', 'I-N1', 'E1', 'siti@sekolah.id', 'Menunggu', 'Manual', 'bendahara');`,
        args: [],
      }),
    ).rejects.toThrow();

    // A2-49 & A2-64: HTTP 500 menandai tunda-coba-lagi (bukan Gagal permanen) & menyaring token di last_error.
    let dipanggil = 0;
    const coba1 = await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => {
        dipanggil++;
        return {
          delivered: false,
          statusCode: 500,
          message: "Server error",
          detail:
            "HTTP 500 Bearer rahasia999 re_SecretKey12345678 dari 10.0.0.5",
        };
      },
    });
    expect(dipanggil).toBe(1);
    expect(coba1.gagal).toBe(0);
    expect(coba1.terkirim).toBe(0);

    const rowSetelah = await client.execute({
      sql: "SELECT status, attempt_count, klaim_oleh, last_error FROM payroll_slip_email WHERE payroll_item_id = 'I-N1' LIMIT 1;",
      args: [],
    });
    expect(String(rowSetelah.rows[0]?.status)).toBe("Menunggu");
    expect(Number(rowSetelah.rows[0]?.attempt_count)).toBe(1);
    expect(String(rowSetelah.rows[0]?.klaim_oleh)).toBe("tunda-coba-lagi");
    const lastErr = String(rowSetelah.rows[0]?.last_error ?? "");
    expect(lastErr).not.toContain("rahasia999");
    expect(lastErr).not.toContain("re_SecretKey12345678");
    expect(lastErr).not.toContain("10.0.0.5");

    // Drain non-manual segera tidak membakar percobaan ke-2 selama backoff aktif.
    let dipanggil2 = 0;
    await drainSlipEmailQueue(client, {
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => {
        dipanggil2++;
        return { delivered: true, message: "ok", detail: "" };
      },
    });
    expect(dipanggil2).toBe(0);

    // Manual trigger melepas tunda-coba-lagi dan berhasil mengirim.
    const manual = await drainSlipEmailQueue(client, {
      manualTrigger: true,
      actor: "bendahara",
      jedaMs: 0,
      pengirim: async () => ({ delivered: true, message: "ok", detail: "" }),
    });
    expect(manual.terkirim).toBe(1);
  });
});
