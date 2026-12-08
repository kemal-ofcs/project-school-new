import { CalendarClock, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { headers } from "next/headers";
import { PortalAuthShell } from "@/components/portal/PortalAuthShell";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { ambilSesiSiswa } from "@/lib/server/siswa-session";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
import {
  cekSkemaPelaksanaanUjian,
  daftarUjianSiswa,
} from "@/lib/services/ujian-siswa";
import { DaftarUjianSiswa } from "./DaftarUjianSiswa";
import { FormMasukSiswa } from "./FormMasukSiswa";

export default async function HalamanPortalSiswa() {
  const sesi = await ambilSesiSiswa();

  if (!sesi) {
    const hasilProfil = await muatProfilSekolah();
    const profil =
      hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();

    return (
      <PortalAuthShell
        peran="siswa"
        judul="Portal Ujian Siswa"
        deskripsi="Masuk menggunakan NIPD/NISN dan kata sandi dari Kartu Peserta Ujian Anda untuk mengikuti kuis atau ulangan sekolah."
        namaSekolah={namaTampil(profil)}
        logoUrl={profil.logoUrl}
      >
        <FormMasukSiswa />
      </PortalAuthShell>
    );
  }

  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";
  const taRes = await client.execute(
    `SELECT nama_tahun, semester
       FROM akademik_tahun_ajaran
      WHERE is_aktif = 1
      LIMIT 1;`,
  );
  const ta = taRes.rows[0];

  let daftarUjian = null;
  let skemaSiap = true;
  try {
    await cekSkemaPelaksanaanUjian(client);
    daftarUjian = await daftarUjianSiswa(client, sesi.idSiswa, sesi.idRombel);
  } catch (error) {
    if (error instanceof SchemaNotReadyError) {
      skemaSiap = false;
    } else {
      throw error;
    }
  }

  return (
    <main className="space-y-6">
      {/* Header Identitas Peserta */}
      <section className="portal-card relative overflow-hidden p-6 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-teal-500/8 blur-3xl dark:bg-teal-400/10"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              Identitas Peserta Ujian
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {sesi.namaSiswa}
            </h1>
            <p className="text-sm text-muted-foreground">
              {sesi.rombel || "Rombel aktif"}
              {ta
                ? ` · ${String(ta.nama_tahun ?? "")} (${String(ta.semester ?? "")})`
                : ""}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/12 px-3 py-1.5 text-xs font-semibold text-teal-800 ring-1 ring-inset ring-teal-600/20 dark:text-teal-300 dark:ring-teal-400/25">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Akun Ujian Aktif</span>
          </span>
        </div>

        {daftarUjian ? (
          <div className="relative mt-5 grid grid-cols-3 gap-3 border-t border-[var(--portal-border)] pt-5">
            <div className="portal-panel flex items-center gap-3 p-3.5">
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-300 sm:flex">
                <Clock className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Berlangsung
                </p>
                <p className="text-lg font-bold text-foreground tabular-nums">
                  {daftarUjian.sedangBerlangsung.length}
                </p>
              </div>
            </div>
            <div className="portal-panel flex items-center gap-3 p-3.5">
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/12 text-blue-700 dark:text-blue-300 sm:flex">
                <CalendarClock className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Akan Datang
                </p>
                <p className="text-lg font-bold text-foreground tabular-nums">
                  {daftarUjian.akanDatang.length}
                </p>
              </div>
            </div>
            <div className="portal-panel flex items-center gap-3 p-3.5">
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 sm:flex">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Selesai
                </p>
                <p className="text-lg font-bold text-foreground tabular-nums">
                  {daftarUjian.selesai.length}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {!skemaSiap || !daftarUjian ? (
        <section className="portal-card border-dashed p-8 text-center">
          <h2 className="text-base font-semibold text-foreground">
            Jadwal Ujian Belum Tersedia
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
            Modul pelaksanaan ujian sekolah sedang disiapkan. Silakan coba lagi
            beberapa saat lagi.
          </p>
        </section>
      ) : (
        <DaftarUjianSiswa dataAwal={daftarUjian} modeBacaSaja={modeBacaSaja} />
      )}
    </main>
  );
}
