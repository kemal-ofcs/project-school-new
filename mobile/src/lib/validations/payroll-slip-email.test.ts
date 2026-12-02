import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as S from "./payroll-slip-email";
import vektor from "./slip-email.vektor.json";

// Vektor yang sama dengan `mod tests` di `desktop/payroll_slip_email.rs`.

function rustDi(berkas: string): string[] {
  const hasil: string[] = [];
  for (const dir of ["desktop", "mobile"]) {
    const lokasi = [
      join(import.meta.dir, `../../../src-tauri/src/${dir}/${berkas}`),
      join(
        import.meta.dir,
        `../../../../mobile/src-tauri/src/${dir}/${berkas}`,
      ),
    ].find(existsSync);
    if (lokasi) hasil.push(readFileSync(lokasi, "utf8").replace(/\s+/g, ""));
  }
  return hasil;
}

const harfiah = (t: string) => JSON.stringify(t).replace(/\s+/g, "");

describe("payroll-slip-email: SQL, konstanta, pesan kembar TS ↔ Rust", () => {
  test("disalin harfiah ke payroll_slip_email.rs (Desktop dan Mobile)", () => {
    const teks = [
      S.IZIN_SLIP_EMAIL_KIRIM,
      S.IZIN_SLIP_EMAIL_PENGATURAN,
      S.IZIN_SLIP_EMAIL_LIHAT,
      S.STATUS_RUN_SLIP_EMAIL,
      S.SLIP_EMAIL_KUNCI_AKTIF,
      S.SLIP_EMAIL_KUNCI_AKTIF_SEJAK,
      S.SLIP_EMAIL_KUNCI_REPLY_TO,
      S.SLIP_EMAIL_KUNCI_SUBJEK,
      S.SLIP_EMAIL_KUNCI_PEMBUKA,
      S.SLIP_EMAIL_KUNCI_PENUTUP,
      S.SLIP_EMAIL_SUBJEK_BAWAAN,
      S.SLIP_EMAIL_PEMBUKA_BAWAAN,
      S.SLIP_EMAIL_PENUTUP_BAWAAN,
      S.SLIP_EMAIL_INSTANSI_BAWAAN,
      S.PESAN_RUN_BELUM_PAID,
      S.PESAN_RUN_TIDAK_DITEMUKAN,
      S.PESAN_ITEM_TIDAK_DITEMUKAN,
      S.PESAN_MASIH_MENUNGGU,
      S.PESAN_TANPA_EMAIL,
      S.PESAN_REPLY_TO_TIDAK_VALID,
      S.PESAN_SUBJEK_BARIS_BARU,
      S.PESAN_KURUNG_TIDAK_TUTUP,
      S.SLIP_EMAIL_BACA_SETTING_SQL,
      S.SLIP_EMAIL_UPSERT_SETTING_SQL,
      S.SLIP_EMAIL_SET_AKTIF_SEJAK_SQL,
      S.SLIP_EMAIL_DETEKSI_PAID_SQL,
      S.SLIP_EMAIL_INSERT_ANTREAN_SQL,
      S.SLIP_EMAIL_AMBIL_MENUNGGU_SQL,
      S.SLIP_EMAIL_KLAIM_SQL,
      S.SLIP_EMAIL_LEPAS_TUNDA_GLOBAL_SQL,
      S.SLIP_EMAIL_TANDAI_TERKIRIM_SQL,
      S.SLIP_EMAIL_TANDAI_GAGAL_SQL,
      S.SLIP_EMAIL_TANDAI_TUNDA_GLOBAL_SQL,
      S.SLIP_EMAIL_BATAL_SQL,
      S.SLIP_EMAIL_BAHAN_SLIP_SQL,
      S.SLIP_EMAIL_KOP_SQL,
      S.SLIP_EMAIL_RIWAYAT_RUN_SQL,
      S.SLIP_EMAIL_ITEM_RUN_SQL,
      S.SLIP_EMAIL_RUN_STATUS_SQL,
      S.SLIP_EMAIL_MAIL_CONFIG_RINGKAS_SQL,
      S.SLIP_EMAIL_CEK_MENUNGGU_ITEM_SQL,
      S.SLIP_EMAIL_AUDIT_MANUAL_SQL,
    ];
    const rust = rustDi("payroll_slip_email.rs");
    expect(rust.length).toBeGreaterThan(0);
    for (const isi of rust) {
      for (const t of teks) expect(isi).toContain(harfiah(t));
      for (const [nama, daftar] of [
        ["SLIP_EMAIL_STATUSES", S.SLIP_EMAIL_STATUSES],
        ["SLIP_EMAIL_JENIS", S.SLIP_EMAIL_JENIS],
        ["SLIP_EMAIL_PLACEHOLDERS", S.SLIP_EMAIL_PLACEHOLDERS],
      ] as const) {
        expect(isi.replaceAll(",]", "]")).toContain(
          `pubconst${nama}:[&str;${daftar.length}]=[${daftar.map((t) => harfiah(t)).join(",")}];`,
        );
      }
      expect(isi).toContain(
        `pubconstSLIP_EMAIL_BATCH:usize=${S.SLIP_EMAIL_BATCH};`,
      );
      expect(isi).toContain(
        `pubconstSLIP_EMAIL_BATAS_PERCOBAAN:i64=${S.SLIP_EMAIL_BATAS_PERCOBAAN};`,
      );
      expect(isi).toContain(
        `pubconstSLIP_EMAIL_MAKS_SUBJEK:usize=${S.SLIP_EMAIL_MAKS_SUBJEK};`,
      );
      expect(isi).toContain(
        `pubconstSLIP_EMAIL_MAKS_PESAN:usize=${S.SLIP_EMAIL_MAKS_PESAN};`,
      );
    }
  });
});

describe("payroll-slip-email: vektor bersama TS ↔ Rust", () => {
  test("validasi pengaturan dan template", () => {
    for (const k of vektor.pengaturan) {
      const res = S.validasiPengaturanSlipEmail(k.draft);
      if ("galat" in k && k.galat) {
        expect(res.ok ? null : res.galat, k.nama).toBe(k.galat);
      } else {
        if (!res.ok) throw new Error(`${k.nama}: ${res.galat}`);
        expect(res.nilai as unknown, k.nama).toEqual(k.hasil);
      }
    }
  });

  test("klasifikasi galat dan transisi status gagal", () => {
    for (const k of vektor.galat) {
      const jenis = S.klasifikasiGalatEmail(k.statusCode, k.detail);
      expect(jenis as string, k.nama).toBe(k.jenis);
      const st = S.statusSetelahGagalSlip(k.percobaanSebelumnya, jenis);
      expect(st as unknown, k.nama).toEqual({
        status: k.status,
        percobaan: k.percobaan,
        hentikanBatch: k.hentikanBatch,
      });
    }
  });

  test("format rupiah dan jam deterministik", () => {
    for (const [n, harapan] of vektor.rupiah as [number, string][]) {
      expect(S.formatRupiahSlip(n)).toBe(harapan);
    }
    for (const [n, harapan] of vektor.jam as [number, string][]) {
      expect(S.formatJamSlip(n)).toBe(harapan);
    }
  });

  test("render email slip HTML dan teks polos", () => {
    const out = S.renderSlipEmail(vektor.render.bahan);
    expect(out.subject).toBe(vektor.render.subjekHarapan);
    for (const frag of vektor.render.teksHarusMemuat) {
      expect(out.text).toContain(frag);
    }
    for (const frag of vektor.render.teksTidakBolehMemuat) {
      expect(out.text).not.toContain(frag);
    }
    for (const frag of vektor.render.htmlHarusMemuat) {
      expect(out.html).toContain(frag);
    }
    for (const frag of vektor.render.htmlTidakBolehMemuat) {
      expect(out.html).not.toContain(frag);
    }
  });

  test("sanitasi baris tunggal membersihkan CR/LF di subjek (A2-57) dan scrubber menyaring token/IP (A2-64)", () => {
    const out = S.renderSlipEmail({
      ...vektor.render.bahan,
      namaKaryawan: "Siti\r\nBcc: jahat@contoh.com",
      companyName: "SMP\nNusantara",
    });
    expect(out.subject).not.toContain("\r");
    expect(out.subject).not.toContain("\n");
    expect(out.subject).toContain("Siti Bcc: jahat@contoh.com");

    const disaring = S.bersihkanDetailGalatEmail(
      "Authorization: Bearer rahasia123 key=re_AbCdEf1234567890 xkeysib-abcdef1234567890 dari 192.168.10.25",
    );
    expect(disaring).not.toContain("rahasia123");
    expect(disaring).not.toContain("re_AbCdEf1234567890");
    expect(disaring).not.toContain("xkeysib-abcdef1234567890");
    expect(disaring).not.toContain("192.168.10.25");
  });
});
