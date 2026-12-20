import { describe, expect, test } from "bun:test";
import type { RadarItem } from "@/lib/gateways/agenda";
import { buildIcsCalendar } from "./ics-export";

const sampleItems: RadarItem[] = [
  {
    id: "agenda:1",
    refId: "1",
    sumber: "agenda_kegiatan",
    grupKategori: "Kegiatan",
    subKategori: "Rapat",
    judul: "Rapat Guru, Kurikulum; Semester 2",
    ringkasan: "Bahas jadwal\nujian",
    tanggal: "2026-12-20",
    tanggalSelesai: "2026-12-20",
    jamMulai: "08:30",
    jamSelesai: "10:00",
    prioritas: "Normal",
    status: "HARI_INI",
    selisihHari: 0,
    urgensi: "KRITIS",
    agingBucket: null,
    href: "/kalender",
    aksiLabel: "Buka",
    meta: { lokasi: "Aula Utama" },
  },
  {
    id: "libur:2",
    refId: "2",
    sumber: "tbl_hari_libur",
    grupKategori: "Akademik",
    subKategori: "Libur",
    judul: "Libur Semester",
    ringkasan: "",
    tanggal: "2026-12-25",
    tanggalSelesai: "2026-12-26",
    prioritas: "Rendah",
    status: "SEGERA",
    selisihHari: 5,
    urgensi: "INFO",
    agingBucket: null,
    href: "/holidays",
    aksiLabel: "Lihat",
  },
  {
    id: "kasbon:secret",
    refId: "k1",
    sumber: "keu_pinjaman",
    grupKategori: "Keuangan",
    subKategori: "Kasbon Karyawan",
    judul: "Kasbon Aktif — Pegawai Rahasia",
    ringkasan: "PII tidak boleh ikut",
    tanggal: "2026-12-20",
    prioritas: "Normal",
    status: "TERJADWAL",
    selisihHari: 0,
    urgensi: "INFO",
    agingBucket: null,
    href: "/kasbon",
    aksiLabel: "Lihat",
  },
  {
    id: "agenda:batal",
    refId: "batal",
    sumber: "agenda_kegiatan",
    grupKategori: "Kegiatan",
    subKategori: "Kegiatan",
    judul: "Acara Dibatalkan",
    ringkasan: "",
    tanggal: "2026-12-22",
    prioritas: "Normal",
    status: "DIBATALKAN",
    selisihHari: 2,
    urgensi: "INFO",
    agingBucket: null,
    href: "/kalender",
    aksiLabel: "Buka",
  },
];

describe("ics-export RFC 5545 & bebas PII", () => {
  test("menghasilkan VCALENDAR valid dan menyingkirkan PII serta item batal", () => {
    const ics = buildIcsCalendar(sampleItems, "SMK Harapan");
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics).toContain("SUMMARY:Rapat Guru\\, Kurikulum\\; Semester 2");
    expect(ics).toContain("DTSTART;TZID=Asia/Jakarta:20261220T083000");
    expect(ics).toContain("DTEND;TZID=Asia/Jakarta:20261220T100000");
    expect(ics).toContain("LOCATION:Aula Utama");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261225");
    expect(ics).toContain("DTEND;VALUE=DATE:20261227");
    expect(ics).not.toContain("Kasbon Aktif");
    expect(ics).not.toContain("Pegawai Rahasia");
    expect(ics).not.toContain("Acara Dibatalkan");
  });
});
