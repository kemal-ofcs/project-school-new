import { describe, expect, it } from "bun:test";
import type {
  BelumDinilai,
  DaftarKinerja,
  PenilaianDaftar,
} from "@/lib/validations/hr-kinerja";
import {
  hitungRingkasanKinerja,
  statusPillTerlihat,
  susunCatatanBelumDinilai,
} from "./kinerjaHelper";

function penilaian(
  id: string,
  nama: string,
  status: PenilaianDaftar["status"],
  opsi: Partial<PenilaianDaftar> = {},
): PenilaianDaftar {
  return {
    id_penilaian: id,
    id_ref: "",
    alasan_koreksi: "",
    id_karyawan: `k-${id}`,
    nama,
    periode_jenis: "Semester",
    periode_kunci: "ta-1",
    periode_nama: "2026/2027 Ganjil",
    periode_mulai: "2026-07-01",
    periode_selesai: "2026-12-31",
    id_template: "tpl-1",
    template_nama: "Guru",
    kelompok: "Guru",
    unit: "SD",
    jabatan: "Guru Kelas",
    status_kepegawaian: "GTY",
    id_penilai: "p1",
    penilai_nama: "Kepsek",
    penilai_oleh: "Kepsek",
    catatan: "",
    dihitung_sampai: "2026-12-01",
    dibuat_oleh: "u1",
    created_at: "2026-12-01",
    updated_at: "2026-12-01",
    status,
    tanda: [],
    nilai_akhir: 8500,
    predikat: "Baik",
    perlu_saya: false,
    penilai_bawaan: null,
    ...opsi,
  };
}

function belum(
  id: string,
  nama: string,
  opsi: Partial<BelumDinilai> = {},
): BelumDinilai {
  return {
    id_karyawan: id,
    nama,
    unit: "SD",
    kelompok: "Guru",
    jabatan: "Guru Mapel",
    status_kepegawaian: "GTT",
    perlu_saya: false,
    penilai_bawaan: null,
    periode_tidak_penuh: false,
    ...opsi,
  };
}

describe("kinerjaHelper", () => {
  it("menghitung progres periode, mengecualikan Dibatalkan dari sudahDinilai, dan menyortir alami", () => {
    const data: DaftarKinerja = {
      periode: {
        jenis: "Semester",
        kunci: "ta-1",
        nama: "2026/2027 Ganjil",
        mulai: "2026-07-01",
        selesai: "2026-12-31",
      },
      hari_ini: "2026-12-19",
      penilaian: [
        penilaian("1", "Guru 10", "Final"),
        penilaian("2", "Guru 2", "Draf", { perlu_saya: true }),
        penilaian("3", "Guru 3", "Dibatalkan"),
      ],
      belum_dinilai: [
        belum("b10", "Staf 10", { kelompok: "Tendik", unit: "SMP" }),
        belum("b2", "Staf 2", {
          kelompok: "Tendik",
          unit: "SMP",
          perlu_saya: true,
        }),
      ],
      sesi: { id_karyawan: "p1", unit: "SD", lingkup_semua: true },
    };

    const ringkas = hitungRingkasanKinerja(data, false, "");
    expect(ringkas.totalPegawai).toBe(5);
    expect(ringkas.sudahDinilai).toBe(2);
    expect(ringkas.persen).toBe(40);
    expect(ringkas.penilaianTersaring.map((p) => p.nama)).toEqual([
      "Guru 2",
      "Guru 3",
      "Guru 10",
    ]);
    expect(ringkas.belumTersaring.map((b) => b.nama)).toEqual([
      "Staf 2",
      "Staf 10",
    ]);
    expect(ringkas.hitungan).toEqual({
      Semua: 5,
      "Belum dinilai": 2,
      Draf: 1,
      Diajukan: 0,
      Final: 1,
      Dibatalkan: 1,
    });

    const perlu = hitungRingkasanKinerja(data, true, "");
    expect(perlu.hitungan.Semua).toBe(2);
    expect(perlu.hitungan.Draf).toBe(1);
    expect(perlu.hitungan["Belum dinilai"]).toBe(1);

    const cariUnit = hitungRingkasanKinerja(data, false, "smp");
    expect(cariUnit.hitungan.Semua).toBe(2);
    expect(cariUnit.hitungan["Belum dinilai"]).toBe(2);
  });

  it("mengatur visibilitas status pill secara dinamis", () => {
    const pill = statusPillTerlihat(
      {
        Semua: 4,
        "Belum dinilai": 2,
        Draf: 0,
        Diajukan: 1,
        Final: 1,
        Dibatalkan: 0,
      },
      "Draf",
    );
    expect(pill).toEqual([
      "Semua",
      "Belum dinilai",
      "Draf",
      "Diajukan",
      "Final",
    ]);
  });

  it("menyusun ringkasan dan daftar catatan pegawai belum dinilai", () => {
    expect(
      susunCatatanBelumDinilai(
        belum("1", "A", {
          penilai_bawaan: null,
          periode_tidak_penuh: true,
          perlu_saya: true,
        }),
      ),
    ).toEqual({
      ringkas: "Tanpa penilai",
      daftar: [
        "Belum ada penilai bawaan",
        "Tidak aktif sepanjang periode",
        "Perlu Anda nilai",
      ],
    });
  });
});
