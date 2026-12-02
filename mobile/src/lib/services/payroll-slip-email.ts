import "server-only";

import { randomBytes } from "node:crypto";
import type { Client, InStatement } from "@libsql/client";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  type MailDeliveryResult,
  sendMail,
} from "@/lib/server/mail/mail-store";
import {
  type BahanSlipEmail,
  bersihkanDetailGalatEmail,
  emailPenerimaValid,
  idAntreanOtomatis,
  klasifikasiGalatEmail,
  PESAN_ITEM_TIDAK_DITEMUKAN,
  PESAN_MASIH_MENUNGGU,
  PESAN_RUN_BELUM_PAID,
  PESAN_RUN_TIDAK_DITEMUKAN,
  PESAN_TANPA_EMAIL,
  renderSlipEmail,
  SLIP_EMAIL_AMBIL_MENUNGGU_SQL,
  SLIP_EMAIL_AUDIT_MANUAL_SQL,
  SLIP_EMAIL_BACA_SETTING_SQL,
  SLIP_EMAIL_BAHAN_SLIP_SQL,
  SLIP_EMAIL_BATAL_SQL,
  SLIP_EMAIL_BATCH,
  SLIP_EMAIL_DETEKSI_PAID_SQL,
  SLIP_EMAIL_INSERT_ANTREAN_SQL,
  SLIP_EMAIL_INSTANSI_BAWAAN,
  SLIP_EMAIL_ITEM_RUN_SQL,
  SLIP_EMAIL_JEDA_MS,
  SLIP_EMAIL_KLAIM_SQL,
  SLIP_EMAIL_KOP_SQL,
  SLIP_EMAIL_KUNCI_AKTIF,
  SLIP_EMAIL_KUNCI_AKTIF_SEJAK,
  SLIP_EMAIL_KUNCI_PEMBUKA,
  SLIP_EMAIL_KUNCI_PENUTUP,
  SLIP_EMAIL_KUNCI_REPLY_TO,
  SLIP_EMAIL_KUNCI_SUBJEK,
  SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL,
  SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL,
  SLIP_EMAIL_RIWAYAT_RUN_SQL,
  SLIP_EMAIL_RUN_STATUS_SQL,
  SLIP_EMAIL_SET_AKTIF_SEJAK_SQL,
  SLIP_EMAIL_TANDAI_GAGAL_SQL,
  SLIP_EMAIL_TANDAI_TERKIRIM_SQL,
  SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL,
  SLIP_EMAIL_UPSERT_SETTING_SQL,
  type SlipEmailDrainResult,
  type SlipEmailEnqueueResult,
  type SlipEmailItemRingkas,
  type SlipEmailJenis,
  type SlipEmailRow,
  type SlipEmailRunStatus,
  type SlipEmailSettings,
  type SlipEmailSettingsDraft,
  type SlipEmailStatus,
  STATUS_RUN_SLIP_EMAIL,
  statusSetelahGagalSlip,
  validasiPengaturanSlipEmail,
} from "@/lib/validations/payroll-slip-email";

/**
 * Layanan pengiriman email slip gaji dari Web (khusus cloud).
 * Kembaran `desktop/payroll_slip_email.rs`: SQL, alur antrean, klaim atomik,
 * dan format HTML/teks wajib tetap sama.
 */

export type PengirimEmailSlip = (
  client: Client,
  to: string,
  subject: string,
  text: string,
  html: string,
  replyTo?: string,
  idempotencyKey?: string,
) => Promise<MailDeliveryResult>;

function idAcak(awalan: string): string {
  return `${awalan}-${randomBytes(10).toString("hex")}`;
}

function teks(value: unknown): string {
  return value == null ? "" : String(value);
}

function angka(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function tidakValid(pesan: string): never {
  throw new ApiRequestError(pesan, 400);
}

function tidakDitemukan(pesan: string): never {
  throw new ApiRequestError(pesan, 404);
}

interface SettingMentah {
  aktif: boolean;
  aktifSejak: string;
  replyTo: string;
  subjekTemplate: string;
  pesanPembuka: string;
  pesanPenutup: string;
  diubahOleh: string;
  diubahPada: string;
}

async function bacaSettingMentah(client: Client): Promise<SettingMentah> {
  const res = await client.execute(SLIP_EMAIL_BACA_SETTING_SQL);
  const map = new Map<string, string>();
  let diubahOleh = "";
  let diubahPada = "";
  for (const row of res.rows) {
    const kunci = teks(row.kunci);
    const nilai = teks(row.nilai);
    const oleh = teks(row.diubah_oleh);
    const pada = teks(row.updated_at);
    if (pada >= diubahPada && pada) {
      diubahPada = pada;
      diubahOleh = oleh;
    }
    map.set(kunci, nilai);
  }
  return {
    aktif: map.get(SLIP_EMAIL_KUNCI_AKTIF) === "1",
    aktifSejak: map.get(SLIP_EMAIL_KUNCI_AKTIF_SEJAK) ?? "",
    replyTo: map.get(SLIP_EMAIL_KUNCI_REPLY_TO) ?? "",
    subjekTemplate: map.get(SLIP_EMAIL_KUNCI_SUBJEK) ?? "",
    pesanPembuka: map.get(SLIP_EMAIL_KUNCI_PEMBUKA) ?? "",
    pesanPenutup: map.get(SLIP_EMAIL_KUNCI_PENUTUP) ?? "",
    diubahOleh,
    diubahPada,
  };
}

async function bacaMailRingkas(client: Client) {
  const res = await client.execute(SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL);
  const row = res.rows[0];
  if (!row) {
    return { mailSiap: false, mailProvider: "resend", mailSenderEmail: "" };
  }
  const isActive = angka(row.is_active) === 1;
  const hasApiKey = angka(row.has_api_key) === 1;
  const senderEmail = teks(row.sender_email);
  const provider = teks(row.provider) || "resend";
  return {
    mailSiap: isActive && hasApiKey && senderEmail.trim().length > 0,
    mailProvider: provider,
    mailSenderEmail: senderEmail,
  };
}

export async function getSlipEmailSettings(
  client: Client,
): Promise<SlipEmailSettings> {
  const s = await bacaSettingMentah(client);
  const mail = await bacaMailRingkas(client);
  return {
    ...s,
    ...mail,
  };
}

export async function saveSlipEmailSettings(
  client: Client,
  draft: SlipEmailSettingsDraft,
  actor: string,
): Promise<SlipEmailSettings> {
  const valid = validasiPengaturanSlipEmail(draft);
  if (!valid.ok) tidakValid(valid.galat);
  const clean = valid.nilai;
  const lama = await bacaSettingMentah(client);
  const statements: InStatement[] = [
    {
      sql: SLIP_EMAIL_UPSERT_SETTING_SQL,
      args: [SLIP_EMAIL_KUNCI_AKTIF, clean.aktif ? "1" : "0", actor],
    },
    {
      sql: SLIP_EMAIL_UPSERT_SETTING_SQL,
      args: [SLIP_EMAIL_KUNCI_REPLY_TO, clean.replyTo, actor],
    },
    {
      sql: SLIP_EMAIL_UPSERT_SETTING_SQL,
      args: [SLIP_EMAIL_KUNCI_SUBJEK, clean.subjekTemplate, actor],
    },
    {
      sql: SLIP_EMAIL_UPSERT_SETTING_SQL,
      args: [SLIP_EMAIL_KUNCI_PEMBUKA, clean.pesanPembuka, actor],
    },
    {
      sql: SLIP_EMAIL_UPSERT_SETTING_SQL,
      args: [SLIP_EMAIL_KUNCI_PENUTUP, clean.pesanPenutup, actor],
    },
  ];
  if (clean.aktif && (!lama.aktif || !lama.aktifSejak.trim())) {
    statements.push({ sql: SLIP_EMAIL_SET_AKTIF_SEJAK_SQL, args: [actor] });
  }
  await client.batch(statements, "write");
  return getSlipEmailSettings(client);
}

function mapRiwayatRow(row: Record<string, unknown>): SlipEmailRow {
  return {
    idKirim: teks(row.id_kirim),
    payrollRunId: teks(row.payroll_run_id),
    payrollItemId: teks(row.payroll_item_id),
    idKaryawan: teks(row.id_karyawan),
    namaKaryawan: teks(row.nama_karyawan),
    emailTujuan: teks(row.email_tujuan),
    jenis: (teks(row.jenis) as SlipEmailJenis) || "Otomatis",
    status: (teks(row.status) as SlipEmailStatus) || "Menunggu",
    attemptCount: Math.trunc(angka(row.attempt_count)),
    lastError: bersihkanDetailGalatEmail(teks(row.last_error)),
    dipicuOleh: teks(row.dipicu_oleh),
    dibuat: teks(row.dibuat),
    terkirim: teks(row.terkirim),
  };
}

export async function getSlipEmailRunStatus(
  client: Client,
  runId: string,
): Promise<SlipEmailRunStatus> {
  const cleanRun = runId.trim();
  const runRes = await client.execute({
    sql: SLIP_EMAIL_RUN_STATUS_SQL,
    args: [cleanRun],
  });
  const runRow = runRes.rows[0];
  if (!runRow) tidakDitemukan(PESAN_RUN_TIDAK_DITEMUKAN);

  const [setting, mail, itemRes, riwayatRes] = await Promise.all([
    bacaSettingMentah(client),
    bacaMailRingkas(client),
    client.execute({ sql: SLIP_EMAIL_ITEM_RUN_SQL, args: [cleanRun] }),
    client.execute({ sql: SLIP_EMAIL_RIWAYAT_RUN_SQL, args: [cleanRun] }),
  ]);

  const riwayat = riwayatRes.rows.map((r) =>
    mapRiwayatRow(r as Record<string, unknown>),
  );
  const terakhirPerItem = new Map<string, SlipEmailRow>();
  for (const r of riwayat) {
    if (!terakhirPerItem.has(r.payrollItemId)) {
      terakhirPerItem.set(r.payrollItemId, r);
    }
  }

  let terkirim = 0;
  let menunggu = 0;
  let gagal = 0;
  let tanpaEmail = 0;
  let dibatalkan = 0;
  let belumDikirim = 0;
  const items: SlipEmailItemRingkas[] = [];

  for (const row of itemRes.rows) {
    const payrollItemId = teks(row.payroll_item_id);
    const emailRaw = teks(row.email);
    const emailValid = emailPenerimaValid(emailRaw);
    const terakhir = terakhirPerItem.get(payrollItemId) ?? null;
    switch (terakhir?.status) {
      case "Terkirim":
        terkirim++;
        break;
      case "Menunggu":
        menunggu++;
        break;
      case "Gagal":
        gagal++;
        break;
      case "Tanpa Email":
        tanpaEmail++;
        break;
      case "Dibatalkan":
        dibatalkan++;
        break;
      default:
        if (!emailValid) tanpaEmail++;
        else belumDikirim++;
        break;
    }
    items.push({
      payrollItemId,
      idKaryawan: teks(row.id_karyawan),
      namaKaryawan: teks(row.nama_karyawan),
      emailSaatIni: emailValid ?? emailRaw.trim(),
      emailValid: emailValid !== null,
      terakhir,
    });
  }

  return {
    runId: cleanRun,
    runStatus: teks(runRow.status),
    mailSiap: mail.mailSiap,
    otomatisAktif: setting.aktif,
    ringkasan: {
      totalKaryawan: itemRes.rows.length,
      terkirim,
      menunggu,
      gagal,
      tanpaEmail,
      dibatalkan,
      belumDikirim,
    },
    items,
    riwayat,
  };
}

export async function enqueueManualSlipEmails(
  client: Client,
  input: {
    runId: string;
    payrollItemId?: string;
    hanyaBelumTerkirim?: boolean;
  },
  actor: string,
): Promise<SlipEmailEnqueueResult> {
  const cleanRun = input.runId.trim();
  const runRes = await client.execute({
    sql: SLIP_EMAIL_RUN_STATUS_SQL,
    args: [cleanRun],
  });
  const runRow = runRes.rows[0];
  if (!runRow) tidakDitemukan(PESAN_RUN_TIDAK_DITEMUKAN);
  if (teks(runRow.status) !== STATUS_RUN_SLIP_EMAIL) {
    tidakValid(PESAN_RUN_BELUM_PAID);
  }

  const [itemRes, riwayatRes] = await Promise.all([
    client.execute({ sql: SLIP_EMAIL_ITEM_RUN_SQL, args: [cleanRun] }),
    client.execute({ sql: SLIP_EMAIL_RIWAYAT_RUN_SQL, args: [cleanRun] }),
  ]);

  const targetItem = (input.payrollItemId ?? "").trim();
  const hanyaBelumTerkirim = input.hanyaBelumTerkirim ?? true;
  const sasaran = targetItem
    ? itemRes.rows.filter((r) => teks(r.payroll_item_id) === targetItem)
    : itemRes.rows;
  if (targetItem && sasaran.length === 0) {
    tidakDitemukan(PESAN_ITEM_TIDAK_DITEMUKAN);
  }

  const sudahTerkirim = new Set<string>();
  const sedangMenunggu = new Set<string>();
  for (const r of riwayatRes.rows) {
    const iid = teks(r.payroll_item_id);
    const st = teks(r.status);
    if (st === "Terkirim") sudahTerkirim.add(iid);
    if (st === "Menunggu") sedangMenunggu.add(iid);
  }

  let diantre = 0;
  let tanpaEmail = 0;
  let dilewatiMenunggu = 0;
  let dilewatiSudahTerkirim = 0;
  const statements: InStatement[] = [];

  for (const row of sasaran) {
    const itemId = teks(row.payroll_item_id);
    if (sedangMenunggu.has(itemId)) {
      if (targetItem) tidakValid(PESAN_MASIH_MENUNGGU);
      dilewatiMenunggu++;
      continue;
    }
    if (!targetItem && hanyaBelumTerkirim && sudahTerkirim.has(itemId)) {
      dilewatiSudahTerkirim++;
      continue;
    }
    const idKaryawan = teks(row.id_karyawan);
    const nama = teks(row.nama_karyawan);
    const emailValid = emailPenerimaValid(teks(row.email));
    const idKirim = idAcak("man");
    if (emailValid) {
      statements.push({
        sql: SLIP_EMAIL_INSERT_ANTREAN_SQL,
        args: [
          idKirim,
          cleanRun,
          itemId,
          idKaryawan,
          nama,
          emailValid,
          "Manual",
          "Menunggu",
          null,
          actor,
        ],
      });
      diantre++;
    } else {
      statements.push({
        sql: SLIP_EMAIL_INSERT_ANTREAN_SQL,
        args: [
          idKirim,
          cleanRun,
          itemId,
          idKaryawan,
          nama,
          "",
          "Manual",
          "Tanpa Email",
          PESAN_TANPA_EMAIL,
          actor,
        ],
      });
      tanpaEmail++;
    }
  }

  if (statements.length > 0) {
    const catatan = targetItem
      ? `Antre kirim manual slip ${targetItem} (siap: ${diantre}, tanpa email: ${tanpaEmail}).`
      : `Antre kirim manual batch (siap: ${diantre}, tanpa email: ${tanpaEmail}, dilewati: ${dilewatiSudahTerkirim + dilewatiMenunggu}).`;
    statements.push({
      sql: SLIP_EMAIL_AUDIT_MANUAL_SQL,
      args: [idAcak("aud-slip"), cleanRun, actor, catatan],
    });
    await client.batch(statements, "write");
  }

  return {
    runId: cleanRun,
    diantre,
    tanpaEmail,
    dilewatiMenunggu,
    dilewatiSudahTerkirim,
  };
}

export async function cancelQueuedSlipEmail(
  client: Client,
  idKirim: string,
  actor: string,
) {
  const cleanId = idKirim.trim();
  if (!cleanId) tidakValid("ID pengiriman wajib diisi.");
  const res = await client.execute({
    sql: SLIP_EMAIL_BATAL_SQL,
    args: [`Dibatalkan oleh ${actor}`, cleanId],
  });
  if (Number(res.rowsAffected ?? 0) === 0) {
    tidakValid(
      "Baris antrean tidak ditemukan, sedang dikirim, atau sudah selesai.",
    );
  }
  return { idKirim: cleanId, dibatalkan: true };
}

async function bacaKop(client: Client) {
  const res = await client.execute(SLIP_EMAIL_KOP_SQL);
  const row = res.rows[0];
  if (!row) {
    return {
      companyName: SLIP_EMAIL_INSTANSI_BAWAAN,
      branchName: "",
      address: "",
      phone: "",
    };
  }
  return {
    companyName: teks(row.company_name) || SLIP_EMAIL_INSTANSI_BAWAAN,
    branchName: teks(row.branch_name),
    address: teks(row.address),
    phone: teks(row.phone),
  };
}

export async function drainSlipEmailQueue(
  client: Client,
  options: {
    manualTrigger?: boolean;
    actor: string;
    jedaMs?: number;
    pengirim?: PengirimEmailSlip;
  },
): Promise<SlipEmailDrainResult> {
  const setting = await bacaSettingMentah(client);
  let terdeteksi = 0;
  let tanpaEmail = 0;

  if (setting.aktif && setting.aktifSejak.trim()) {
    const kandidat = await client.execute({
      sql: SLIP_EMAIL_DETEKSI_PAID_SQL,
      args: [setting.aktifSejak],
    });
    const stmts: InStatement[] = [];
    for (const row of kandidat.rows) {
      const itemId = teks(row.payroll_item_id);
      const runId = teks(row.payroll_run_id);
      const idKaryawan = teks(row.id_karyawan);
      const nama = teks(row.nama_karyawan);
      const idKirim = idAntreanOtomatis(itemId);
      const emailValid = emailPenerimaValid(teks(row.email));
      if (emailValid) {
        stmts.push({
          sql: SLIP_EMAIL_INSERT_ANTREAN_SQL,
          args: [
            idKirim,
            runId,
            itemId,
            idKaryawan,
            nama,
            emailValid,
            "Otomatis",
            "Menunggu",
            null,
            "otomatis",
          ],
        });
        terdeteksi++;
      } else {
        stmts.push({
          sql: SLIP_EMAIL_INSERT_ANTREAN_SQL,
          args: [
            idKirim,
            runId,
            itemId,
            idKaryawan,
            nama,
            "",
            "Otomatis",
            "Tanpa Email",
            PESAN_TANPA_EMAIL,
            "otomatis",
          ],
        });
        tanpaEmail++;
      }
    }
    if (stmts.length > 0) {
      await client.batch(stmts, "write");
    }
  }

  if (options.manualTrigger) {
    await client.execute(SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL);
  }

  const pending = await client.execute({
    sql: SLIP_EMAIL_AMBIL_MENUNGGU_SQL,
    args: [SLIP_EMAIL_BATCH],
  });
  if (pending.rows.length === 0) {
    return {
      terdeteksi,
      terkirim: 0,
      gagal: 0,
      tanpaEmail,
      dihentikanGlobal: false,
      pesanHenti: "",
    };
  }

  const kop = await bacaKop(client);
  const pengirimId = `web:${options.actor}:${idAcak("k")}`;
  const kirim = options.pengirim ?? sendMail;
  const jedaMs = options.jedaMs ?? SLIP_EMAIL_JEDA_MS;

  let terkirim = 0;
  let gagal = 0;
  let dihentikanGlobal = false;
  let pesanHenti = "";
  let sudahKirimDiSiklus = 0;

  for (const row of pending.rows) {
    const idKirim = teks(row.id_kirim);
    const itemId = teks(row.payroll_item_id);
    const emailTujuan = teks(row.email_tujuan);
    const attemptPrev = Math.trunc(angka(row.attempt_count));

    const klaim = await client.execute({
      sql: SLIP_EMAIL_KLAIM_SQL,
      args: [pengirimId, idKirim],
    });
    if (Number(klaim.rowsAffected ?? 0) === 0) continue;

    const bahanRes = await client.execute({
      sql: SLIP_EMAIL_BAHAN_SLIP_SQL,
      args: [itemId],
    });
    const bRow = bahanRes.rows[0];
    if (!bRow) {
      await client.execute({
        sql: SLIP_EMAIL_TANDAI_GAGAL_SQL,
        args: ["Gagal", PESAN_ITEM_TIDAK_DITEMUKAN, idKirim, pengirimId],
      });
      gagal++;
      continue;
    }
    if (teks(bRow.run_status) !== STATUS_RUN_SLIP_EMAIL) {
      await client.execute({
        sql: SLIP_EMAIL_TANDAI_GAGAL_SQL,
        args: ["Gagal", PESAN_RUN_BELUM_PAID, idKirim, pengirimId],
      });
      gagal++;
      continue;
    }

    const bahan: BahanSlipEmail = {
      runId: teks(bRow.payroll_run_id),
      periodStart: teks(bRow.period_start),
      periodEnd: teks(bRow.period_end),
      createdBy: teks(bRow.created_by),
      companyName: kop.companyName,
      branchName: kop.branchName,
      address: kop.address,
      phone: kop.phone,
      idKaryawan: teks(bRow.id_karyawan),
      namaKaryawan: teks(bRow.nama_karyawan),
      divisi: teks(bRow.divisi),
      ptkpStatus: teks(bRow.ptkp_status),
      totalRegularHours: angka(bRow.total_regular_hours),
      totalOvertimeHours: angka(bRow.total_overtime_hours),
      totalOvertimeIndex: angka(bRow.total_overtime_index),
      totalHolidayHours: angka(bRow.total_holiday_hours),
      totalHolidayOvertimeIndex: angka(bRow.total_holiday_overtime_index),
      totalTeachingJp: Math.trunc(angka(bRow.total_teaching_jp)),
      teachingSalary: Math.trunc(angka(bRow.teaching_salary)),
      basicSalary: Math.trunc(angka(bRow.basic_salary)),
      overtimeSalary: Math.trunc(angka(bRow.overtime_salary)),
      grossSalary: Math.trunc(angka(bRow.gross_salary)),
      totalDeductions: Math.trunc(angka(bRow.total_deductions)),
      bpjsEmployeeTotal: Math.trunc(angka(bRow.bpjs_employee_total)),
      pph21Amount: Math.trunc(angka(bRow.pph21_amount)),
      netSalary: Math.trunc(angka(bRow.net_salary)),
      breakdownSnapshot: teks(bRow.breakdown_snapshot),
      subjekTemplate: setting.subjekTemplate,
      pesanPembuka: setting.pesanPembuka,
      pesanPenutup: setting.pesanPenutup,
    };

    if (sudahKirimDiSiklus > 0 && jedaMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, jedaMs));
    }
    sudahKirimDiSiklus++;

    const rendered = renderSlipEmail(bahan);
    const result = await kirim(
      client,
      emailTujuan,
      rendered.subject,
      rendered.text,
      rendered.html,
      setting.replyTo || undefined,
      idKirim,
    );

    if (result.delivered) {
      await client.execute({
        sql: SLIP_EMAIL_TANDAI_TERKIRIM_SQL,
        args: [idKirim, pengirimId],
      });
      terkirim++;
    } else {
      const detail = bersihkanDetailGalatEmail(result.detail || result.message);
      const jenis = klasifikasiGalatEmail(result.statusCode ?? null, detail);
      const next = statusSetelahGagalSlip(attemptPrev, jenis);
      const ringkas = detail.slice(0, 500);
      if (next.hentikanBatch) {
        await client.execute({
          sql: SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL,
          args: [ringkas, idKirim, pengirimId],
        });
        dihentikanGlobal = true;
        pesanHenti = detail;
        break;
      }
      await client.execute({
        sql: SLIP_EMAIL_TANDAI_GAGAL_SQL,
        args: [next.status, ringkas, idKirim, pengirimId],
      });
      // A2-49: hanya hitung gagal bila status akhir benar-benar 'Gagal', bukan 'Menunggu' (coba lagi).
      if (next.status === "Gagal") {
        gagal++;
      }
    }
  }

  return {
    terdeteksi,
    terkirim,
    gagal,
    tanpaEmail,
    dihentikanGlobal,
    pesanHenti,
  };
}
