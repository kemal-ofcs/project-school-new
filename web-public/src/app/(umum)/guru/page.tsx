import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  FileText,
  GraduationCap,
  Layers,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { PortalAuthShell } from "@/components/portal/PortalAuthShell";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { ambilSesiGuru } from "@/lib/server/guru-session";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { muatKonteksAkademikGuru } from "@/lib/services/guru-data";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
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
    const hasilProfil = await muatProfilSekolah();
    const profil =
      hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();

    return (
      <PortalAuthShell
        peran="guru"
        judul="Portal Guru"
        deskripsi="Masuk menggunakan akun guru yang diterbitkan operator sekolah untuk mengelola bank soal, jadwal ujian, dan penilaian."
        namaSekolah={namaTampil(profil)}
        logoUrl={profil.logoUrl}
      >
        <FormMasukGuru />
      </PortalAuthShell>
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
    // Skema pelaksanaan ujian v83 belum tentu sudah terpasang saat beranda dibuka.
    console.warn("[web-public] ringkasan jadwal ujian belum tersedia:", error);
  }

  return (
    <main className="space-y-7">
      {/* Header Selamat Datang & Tahun Ajaran */}
      <section className="portal-card relative overflow-hidden p-6 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-blue-500/8 blur-3xl dark:bg-blue-400/10"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
              Tahun Ajaran Aktif
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
              {konteks.tahunAktif
                ? `${konteks.tahunAktif.namaTahun} · Semester ${konteks.tahunAktif.semester}`
                : "Belum ada tahun ajaran aktif"}
            </h1>
            <p className="text-sm text-muted-foreground">
              Selamat bekerja,{" "}
              <span className="font-medium text-foreground">
                {sesi.namaGuru}
              </span>
              . Semua data dibatasi otomatis sesuai penugasan mengajar Anda.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-600/15 dark:text-blue-300 dark:ring-blue-400/20">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Cakupan Terkunci Penugasan</span>
          </span>
        </div>
      </section>

      {/* Ringkasan KPI 3 Kolom */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="portal-card flex items-center gap-4 p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-500/12 text-blue-700 dark:text-blue-300">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Mata Pelajaran
            </p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-foreground tabular-nums">
              {konteks.ringkasan.totalMapelAktif}
            </p>
          </div>
        </div>

        <div className="portal-card flex items-center gap-4 p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Rombongan Belajar
            </p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-foreground tabular-nums">
              {konteks.ringkasan.totalRombelAktif}
            </p>
          </div>
        </div>

        <div className="portal-card flex items-center gap-4 p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Peserta Didik Aktif
            </p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-foreground tabular-nums">
              {konteks.ringkasan.totalSiswaAktif}
            </p>
          </div>
        </div>
      </section>

      {/* Akses Cepat 2 Kolom Bento */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Link
          href="/guru/bank-soal"
          className="portal-card-interactive group flex flex-col justify-between gap-5 p-5 sm:p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
              <FileText className="h-5 w-5" />
            </div>
            {ringkasanBankSoal ? (
              <span className="rounded-full bg-[var(--portal-subtle)] px-2.5 py-1 text-xs font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                {ringkasanBankSoal.totalPaket} paket ·{" "}
                {ringkasanBankSoal.totalButir} butir
              </span>
            ) : null}
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground transition-colors group-hover:text-blue-700 dark:group-hover:text-blue-300">
              Bank Soal &amp; Editor Eksakta
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Susun paket soal PG, Isian Angka, Isian Singkat, rumus matematika,
              dan soal uraian.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
            <span>Buka Bank Soal</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>

        <Link
          href="/guru/ujian"
          className="portal-card-interactive group flex flex-col justify-between gap-5 p-5 sm:p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/25">
              <CalendarClock className="h-5 w-5" />
            </div>
            {ringkasanJadwal ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[var(--portal-subtle)] px-2.5 py-1 text-xs font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                  {ringkasanJadwal.totalTerbit} jadwal aktif
                </span>
                {ringkasanJadwal.antreanUraian > 0 ? (
                  <span className="rounded-full bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
                    {ringkasanJadwal.antreanUraian} perlu koreksi
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground transition-colors group-hover:text-indigo-700 dark:group-hover:text-indigo-300">
              Jadwal Ujian, Pengawasan &amp; Koreksi
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Terbitkan ujian ke rombel, pantau ruang ujian secara langsung, dan
              sinkronkan skor ke buku nilai.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <span>Kelola Jadwal Ujian</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>
      </section>

      {/* Penugasan Mengajar */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              Penugasan Mengajar Anda
            </h2>
            <p className="text-xs text-muted-foreground">
              Daftar mata pelajaran dan rombel yang terhubung dengan akun ini.
            </p>
          </div>
          <span className="rounded-full bg-[var(--portal-surface)] px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
            {konteks.penugasanAktif.length} penugasan aktif
          </span>
        </div>

        {konteks.penugasanAktif.length === 0 ? (
          <div className="portal-card border-dashed p-8 text-center">
            <GraduationCap className="mx-auto h-9 w-9 text-muted-foreground/70" />
            <h3 className="mt-3 text-base font-semibold text-foreground">
              Belum Ada Penugasan Mengajar Aktif
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
              Akun Anda sudah terhubung ke profil guru, tetapi belum memiliki
              pemetaan mata pelajaran dan rombel pada tahun ajaran aktif.
              Hubungi operator akademik untuk menambahkan penugasan di menu
              Akademik.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {konteks.penugasanAktif.map((tugas) => (
              <div
                key={tugas.idPenugasan}
                className="portal-card-interactive flex flex-col justify-between p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block rounded-md bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                      {tugas.kodeMapel}
                    </span>
                    <h3 className="mt-2 text-base font-bold leading-snug text-foreground">
                      {tugas.namaMapel}
                    </h3>
                  </div>
                  <span className="shrink-0 rounded-lg bg-[var(--portal-subtle)] px-2.5 py-1 text-xs font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                    Kelas {tugas.tingkat} · {tugas.namaRombel}
                  </span>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-[var(--portal-border)] pt-3 text-xs text-muted-foreground">
                  <span className="font-medium">
                    KKTP/KKM:{" "}
                    <strong className="text-foreground">{tugas.kkm}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Users className="h-3.5 w-3.5 text-muted-foreground/80" />
                    <strong className="text-foreground">
                      {tugas.jumlahSiswa}
                    </strong>{" "}
                    siswa
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Komponen Jenis Penilaian */}
      <section className="portal-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--portal-subtle)] text-blue-700 ring-1 ring-inset ring-[var(--portal-border)] dark:text-blue-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">
              Komponen Jenis Penilaian Sekolah
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Disinkronkan langsung dari Pengaturan Nilai sekolah untuk
              penjadwalan ujian.
            </p>
          </div>
        </div>
        {konteks.jenisNilai.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Belum ada jenis penilaian aktif yang terdaftar.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {konteks.jenisNilai.map((jenis) => (
              <span
                key={jenis.idJenis}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--portal-subtle)] px-3.5 py-2 text-xs font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]"
              >
                <span>{jenis.nama}</span>
                <span className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-blue-700 dark:text-blue-300">
                  {jenis.bobot}%
                </span>
              </span>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
