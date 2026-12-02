import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import { initDatabaseSchema } from "@/lib/db-schema";

mock.module("server-only", () => ({}));

const {
  catatPembayaranPayrollTx,
  decideLoan,
  deferLoan,
  listLoans,
  loanPeople,
  payOffLoan,
  pinjamanAktif,
  saveLoan,
  undeferLoan,
} = await import("@/lib/services/loan");
const { trialBalance } = await import("@/lib/services/accounting");
const { PESAN_BATAL_DIPOTONG_GAJI } = await import("@/lib/validations/loan");
const { computePayrollRecap } = await import("@/lib/services/payroll-recap");

// Berkas sungguhan, satu klien per berkas (pola `inventory.test.ts`).
let client: Client;
let testDirectory: string;

beforeAll(async () => {
  testDirectory = mkdtempSync(join(tmpdir(), "kos-loan-web-"));
  client = createClient({ url: `file:${join(testDirectory, "test.db")}` });
  await initDatabaseSchema(client);
  await client.batch(
    [
      `INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
       VALUES ('K-01', 'K-01', 'Budi', 'TU', 1, 'Pegawai', 'Aktif');`,
      // Tunjangan tetap memberi gaji bruto tanpa perlu data absensi.
      `INSERT INTO payroll_components (id, name, category, calc_type, default_value, applies_to, is_active)
       VALUES ('tunj-tetap', 'Tunjangan Tetap', 'ALLOWANCE', 'FIXED', 5000000, 'ALL', 1);`,
    ],
    "write",
  );
});

afterAll(async () => {
  client.close();
  await Bun.sleep(50);
  try {
    rmSync(testDirectory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "EBUSY"
    ) {
      throw error;
    }
  }
});

async function saldo(akun: string): Promise<number> {
  const neraca = await trialBalance(client, "2099-12-31");
  expect(neraca.total_debit).toBe(neraca.total_kredit);
  const baris = neraca.items.find((item) => item.id_akun === akun);
  return baris ? baris.debit - baris.kredit : 0;
}

// Cermin `siklus_kasbon_dan_pembayaran_gaji` di `desktop/loan.rs`, ditambah
// rekap payroll Web yang memotong cicilannya.
describe("kasbon Web terhadap skema cloud asli", () => {
  test("ajukan, cair, potong gaji, bayar, tunda, lunas", async () => {
    const { id_pinjaman: id } = await saveLoan(client, "bendahara", {
      id_karyawan: "K-01",
      pokok: 1_000_000,
      cicilan: 400_000,
      mulai_potong: "2026-01",
    });
    await expect(
      decideLoan(client, "kepala", id, "setujui", "akun-beban-gaji"),
    ).rejects.toThrow("Akun pembayaran harus akun aset yang aktif.");
    await decideLoan(client, "kepala", id, "setujui", "akun-bank");
    expect(await saldo("akun-piutang-karyawan")).toBe(1_000_000);
    expect(await saldo("akun-bank")).toBe(-1_000_000);

    // Rekap memotong cicilan TERAKHIR dan mencatatnya di rincian slip.
    const [baris] = await computePayrollRecap(
      client,
      "2026-02-01",
      "2026-02-28",
    );
    expect(baris?.est_kasbon).toBe(400_000);
    const breakdown = JSON.parse(String(baris?.breakdown_snapshot));
    expect(breakdown.kasbon).toEqual([
      { id_pinjaman: id, jumlah: 400_000, sebagian: false },
    ]);
    expect(
      breakdown.components.some(
        (item: { calc_type: string }) => item.calc_type === "KASBON",
      ),
    ).toBe(true);

    await client.batch(
      [
        {
          sql: `INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status,
                  total_gross_payout, total_net_payout, total_employees, created_by, created_at, updated_at)
                VALUES ('PR-1', 'k1', '2026-02-01', '2026-02-28', 'DRAFT', ?, ?, 1, 'a', 'x', 'x');`,
          args: [baris?.est_gross_salary ?? 0, baris?.est_net_salary ?? 0],
        },
        {
          sql: `INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi,
                  total_regular_hours, total_overtime_hours, total_overtime_index, rate_per_hour,
                  basic_salary, overtime_salary, gross_salary, total_allowances, total_deductions,
                  bpjs_employee_total, bpjs_company_total, pph21_amount, net_salary,
                  breakdown_snapshot, created_at)
                VALUES ('PR-1-K-01', 'PR-1', 'K-01', 'Budi', 'TU', 0, 0, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'x');`,
          args: [
            baris?.est_gross_salary ?? 0,
            baris?.est_total_allowance ?? 0,
            baris?.est_total_deduction ?? 0,
            baris?.est_bpjs_employee ?? 0,
            baris?.bpjs_company_total ?? 0,
            baris?.est_pph21 ?? 0,
            baris?.est_net_salary ?? 0,
            baris?.breakdown_snapshot ?? "{}",
          ],
        },
      ],
      "write",
    );

    // Penyetuju sendiri dilarang membatalkan (A2-69); pemutus lain tetap tertahan potongan draf.
    await expect(
      decideLoan(client, "kepala", id, "batalkan", null),
    ).rejects.toThrow("Pembatalan pencairan kasbon");
    await expect(
      decideLoan(client, "wakil", id, "batalkan", null),
    ).rejects.toThrow(PESAN_BATAL_DIPOTONG_GAJI);

    // Draf yang belum dibayar mengurangi sisa efektif.
    await expect(
      payOffLoan(client, "bendahara", id, 700_000, null),
    ).rejects.toThrow("Jumlah pelunasan melebihi sisa pinjaman Rp600.000.");
    expect(
      (await pinjamanAktif(client, "2026-02")).get("K-01")?.[0]?.sisa_efektif,
    ).toBe(600_000);

    const tx = await client.transaction("write");
    await tx.execute(
      "UPDATE payroll_runs SET status = 'PAID' WHERE id = 'PR-1';",
    );
    await catatPembayaranPayrollTx(tx, "PR-1", "akun-kas", "kepala");
    await catatPembayaranPayrollTx(tx, "PR-1", "akun-kas", "kepala");
    await tx.commit();
    tx.close();

    expect(await saldo("akun-piutang-karyawan")).toBe(600_000);
    expect(await saldo("akun-beban-gaji")).toBe(baris?.est_gross_salary ?? 0);
    expect(await saldo("akun-kas")).toBe(-(baris?.est_net_salary ?? 0));
    const { items } = await listLoans(client);
    expect(items[0]?.sisa).toBe(600_000);
    expect(items[0]?.potongan_tertunda).toBe(0);

    await expect(
      decideLoan(client, "wakil", id, "batalkan", null),
    ).rejects.toThrow("Pinjaman yang sudah diangsur tidak bisa dibatalkan.");

    await deferLoan(client, "bendahara", id, "2026-03", "Sakit");
    expect((await pinjamanAktif(client, "2026-03")).size).toBe(0);
    await undeferLoan(client, `tunda-${id}-2026-03`);
    expect((await pinjamanAktif(client, "2026-03")).size).toBe(1);

    await payOffLoan(client, "bendahara", id, 600_000, null);
    expect(await saldo("akun-piutang-karyawan")).toBe(0);
    expect((await pinjamanAktif(client, "2026-04")).size).toBe(0);
  });

  test("siswa tidak bisa menjadi peminjam", async () => {
    await client.execute(
      `INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
       VALUES ('S-01', 'S-01', 'Ani', 'Kelas 7', 1, 'SISWA', 'Aktif');`,
    );
    const { items } = await loanPeople(client);
    expect(items.map((item) => item.id_karyawan)).toEqual(["K-01"]);
    await expect(
      saveLoan(client, "bendahara", {
        id_karyawan: "S-01",
        pokok: 100_000,
        cicilan: 50_000,
        mulai_potong: "2026-01",
      }),
    ).rejects.toThrow("Karyawan tidak ditemukan.");
  });

  test("A2-68/A2-69/A2-72/A2-80/A2-81/A2-87: edit diajukan_oleh, SoD, nonaktif, JSON korup, PAID guard, ringkas detail", async () => {
    await client.execute(
      `INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
       VALUES ('K-NON', 'K-NON', 'Nonaktif', 'TU', 1, 'Pegawai', 'Nonaktif');`,
    );
    // A2-80: karyawan nonaktif ditolak saat pengajuan.
    await expect(
      saveLoan(client, "bendahara", {
        id_karyawan: "K-NON",
        pokok: 100_000,
        cicilan: 50_000,
        mulai_potong: "2026-01",
      }),
    ).rejects.toThrow("nonaktif");

    // A2-68: pengubah terakhir dicatat sebagai diajukan_oleh, tidak bisa self-approve.
    const { id_pinjaman: id } = await saveLoan(client, "admin_a", {
      id_karyawan: "K-01",
      pokok: 200_000,
      cicilan: 100_000,
      mulai_potong: "2026-05",
    });
    await saveLoan(client, "bendahara_b", {
      id_pinjaman: id,
      id_karyawan: "K-01",
      pokok: 500_000,
      cicilan: 250_000,
      mulai_potong: "2026-05",
    });
    await expect(
      decideLoan(client, "bendahara_b", id, "setujui", null),
    ).rejects.toThrow("disetujui orang lain");
    await decideLoan(client, "kepala", id, "setujui", null);

    // A2-87: loanDetail langsung membawa ringkas akurat.
    const { loanDetail } = await import("@/lib/services/loan");
    const detail = await loanDetail(client, id);
    expect(detail.ringkas).toEqual({
      terbayar: 0,
      sisa: 500_000,
      potongan_tertunda: 0,
      lebih_potong: false,
    });

    // A2-69: peminjam tidak boleh melunasi atau menunda kasbonnya sendiri.
    await expect(
      payOffLoan(client, "budi", id, 100_000, null, {
        idKaryawan: "K-01",
        isSuperadmin: false,
      }),
    ).rejects.toThrow("dikelola (pelunasan/penundaan) oleh orang lain");
    await expect(
      deferLoan(client, "budi", id, "2026-06", null, {
        idKaryawan: "K-01",
        isSuperadmin: false,
      }),
    ).rejects.toThrow("dikelola (pelunasan/penundaan) oleh orang lain");

    // A2-80: tunda sebelum mulai_potong atau duplikat ditolak.
    await expect(
      deferLoan(client, "bendahara", id, "2026-04", null),
    ).rejects.toThrow("sebelum bulan mulai potong");
    await deferLoan(client, "bendahara", id, "2026-06", "Izin");
    await expect(
      deferLoan(client, "bendahara", id, "2026-06", "Ulang"),
    ).rejects.toThrow("sudah ditunda");

    // A2-81: breakdown_snapshot rusak tidak meruntuhkan listLoans.
    await client.batch(
      [
        `INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status,
           total_gross_payout, total_net_payout, total_employees, created_by, created_at, updated_at)
         VALUES ('PR-KORUP', 'k-korup', '2026-07-01', '2026-07-31', 'DRAFT', 1000000, 1000000, 1, 'a', 'x', 'x');`,
        `INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi,
           total_regular_hours, total_overtime_hours, total_overtime_index, rate_per_hour,
           basic_salary, overtime_salary, gross_salary, total_allowances, total_deductions,
           bpjs_employee_total, bpjs_company_total, pph21_amount, net_salary, breakdown_snapshot, created_at)
         VALUES ('PR-KORUP-1', 'PR-KORUP', 'K-01', 'Budi', 'TU', 160, 0, 0, 10000,
           1000000, 0, 1000000, 0, 0, 0, 0, 0, 1000000, '{invalid-json', 'x');`,
      ],
      "write",
    );
    expect((await listLoans(client)).items.length).toBeGreaterThan(0);

    // A2-72: transisi PAID gagal jika kasbon sudah dilunasi melebihi sisa.
    await client.batch(
      [
        `INSERT INTO payroll_runs (id, idempotency_key, period_start, period_end, status,
           total_gross_payout, total_net_payout, total_employees, created_by, created_at, updated_at)
         VALUES ('PR-OVER', 'k-over', '2026-08-01', '2026-08-31', 'APPROVED', 5000000, 4400000, 1, 'a', 'x', 'x');`,
        `INSERT INTO payroll_items (id, payroll_run_id, id_karyawan, nama_karyawan, divisi,
           total_regular_hours, total_overtime_hours, total_overtime_index, rate_per_hour,
           basic_salary, overtime_salary, gross_salary, total_allowances, total_deductions,
           bpjs_employee_total, bpjs_company_total, pph21_amount, net_salary, breakdown_snapshot, created_at)
         VALUES ('PR-OVER-1', 'PR-OVER', 'K-01', 'Budi', 'TU', 160, 0, 0, 30000,
           5000000, 0, 5000000, 0, 600000, 0, 0, 0, 4400000,
           '{"kasbon":[{"id_pinjaman":"${id}","jumlah":600000}]}', 'x');`,
      ],
      "write",
    );
    const txOver = await client.transaction("write");
    await expect(
      catatPembayaranPayrollTx(txOver, "PR-OVER", "akun-kas", "kepala"),
    ).rejects.toThrow("lebih kecil daripada potongan gaji");
    await txOver.rollback();
    txOver.close();
  });
});
