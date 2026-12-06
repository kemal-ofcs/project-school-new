import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  FileText,
  GraduationCap,
  Layers,
  Users,
} from "lucide-react";
import Link from "next/link";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { ambilSesiGuru } from "@/lib/server/guru-session";
import { muatKonteksAkademikGuru } from "@/lib/services/guru-data";
import {
  cekSkemaBankSoal,
  daftarPaketUjianGuru,
} from "@/lib/services/ujian-bank-soal";
import {
  cekSkemaPelaksanaanUjian,
  daftarJadwalUjianGuru,
} from "@/lib/services/ujian-jadwal";
import { FormMasukGuru } from "./FormMasukGuru";

export default async function HalamanPortalGuru() {
  const sesi = await ambilSesiGuru();

  if (!sesi) {
    return (
      <main className="mx-auto max-w-md py-4">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold text-foreground">Portal Guru</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Masuk menggunakan akun guru yang diterbitkan operator sekolah untuk
            melihat penugasan mengajar, bank soal, dan penilaian.
          </p>
          <div className="mt-6">
            <FormMasukGuru />
          </div>
        </div>
      </main>
    );
  }

  const client = await getReadyPublicDatabase();
  const konteks = await muatKonteksAkademikGuru(client, sesi.idGuru);

  let ringkasanBankSoal: { totalPaket: number; totalButir: number } | null =
    null;
  try {
    await cekSkemaBankSoal(client);
    const paket = await daftarPaketUjianGuru(client, sesi.idGuru);
    ringkasanBankSoal = {
      totalPaket: paket.length,
      totalButir: paket.reduce((acc, item) => acc + item.jumlahButir, 0),
    };
  } catch (error) {
    // Skema bank soal v82 belum tentu sudah terpasang saat beranda dibuka.
    console.warn("[web-public] ringkasan bank soal belum tersedia:", error);
  }

  let ringkasanJadwal: {
    totalTerbit: number;
    antreanUraian: number;
  } | null = null;
  try {
    await cekSkemaPelaksanaanUjian(client);
    const jadwal = await daftarJadwalUjianGuru(client, sesi.idGuru);
    ringkasanJadwal = {
      totalTerbit: jadwal.filter((j) => j.status === "Terbit").length,
      antreanUraian: jadwal.reduce((acc, j) => acc + j.jumlahMenungguUraian, 0),
    };
  } catch (error) {
    // Skema pelaksanaan ujian v83 belum tentu terpasang saat beranda dibuka.
    console.warn("[web-public] ringkasan jadwal ujian belum tersedia:", error);
  }

  return (
    <main className="space-y-8">
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Tahun Ajaran Aktif
            </p>
            <h1 className="mt-1 text-xl font-bold text-foreground">
              {konteks.tahunAktif
                ? `${konteks.tahunAktif.namaTahun} · Semester ${konteks.tahunAktif.semester}`
                : "Belum ada tahun ajaran aktif"}
            </h1>
          </div>
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            Cakupan Terkunci Penugasan
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <BookOpen className="h-4 w-4 text-primary" />
              <span>Mata Pelajaran</span>
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {konteks.ringkasan.totalMapelAktif}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Layers className="h-4 w-4 text-primary" />
              <span>Rombongan Belajar</span>
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {konteks.ringkasan.totalRombelAktif}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Users className="h-4 w-4 text-primary" />
              <span>Peserta Didik Aktif</span>
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {konteks.ringkasan.totalSiswaAktif}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Bank Soal & Editor Eksakta
              </p>
              <p className="text-xs text-muted-foreground">
                {ringkasanBankSoal
                  ? `${ringkasanBankSoal.totalPaket} paket soal aktif · ${ringkasanBankSoal.totalButir} butir soal`
                  : "Susun paket soal PG, Isian Angka, Isian Singkat, dan Uraian"}
              </p>
            </div>
          </div>
          <Link
            href="/guru/bank-soal"
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-95"
          >
            <span>Buka Bank Soal</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-foreground">
              <CalendarClock className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Jadwal Ujian &amp; Koreksi
              </p>
              <p className="text-xs text-muted-foreground">
                {ringkasanJadwal
                  ? `${ringkasanJadwal.totalTerbit} jadwal aktif · ${ringkasanJadwal.antreanUraian} jawaban uraian menunggu koreksi`
                  : "Terbitkan ujian ke rombel, koreksi uraian, dan sinkronkan ke buku nilai"}
              </p>
            </div>
          </div>
          <Link
            href="/guru/ujian"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
          >
            <span>Kelola Ujian</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">
            Penugasan Mengajar Anda
          </h2>
          <span className="text-xs text-muted-foreground">
            {konteks.penugasanAktif.length} penugasan aktif
          </span>
        </div>

        {konteks.penugasanAktif.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center">
            <GraduationCap className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 text-base font-semibold text-foreground">
              Belum Ada Penugasan Mengajar Aktif
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Akun Anda sudah terhubung ke profil guru, tetapi belum memiliki
              pemetaan mata pelajaran dan rombel pada tahun ajaran aktif.
              Hubungi operator akademik untuk menambahkan penugasan di menu
              Akademik.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {konteks.penugasanAktif.map((tugas) => (
              <div
                key={tugas.idPenugasan}
                className="rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                      {tugas.kodeMapel}
                    </span>
                    <h3 className="mt-0.5 text-base font-semibold text-foreground">
                      {tugas.namaMapel}
                    </h3>
                  </div>
                  <span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                    Kelas {tugas.tingkat} · {tugas.namaRombel}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span>KKTP/KKM: {tugas.kkm}</span>
                  <span>{tugas.jumlahSiswa} siswa aktif</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-base font-semibold text-foreground">
          Komponen Jenis Penilaian Sekolah
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Disinkronkan langsung dari Pengaturan Nilai sekolah untuk penjadwalan
          ujian.
        </p>
        {konteks.jenisNilai.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Belum ada jenis penilaian aktif yang terdaftar.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {konteks.jenisNilai.map((jenis) => (
              <span
                key={jenis.idJenis}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground"
              >
                <span>{jenis.nama}</span>
                <span className="text-muted-foreground">({jenis.bobot}%)</span>
              </span>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
