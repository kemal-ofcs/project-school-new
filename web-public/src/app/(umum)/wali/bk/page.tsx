import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  type BkAnakData,
  bacaBkAnak,
  type KasusBkAnak,
  labelKategoriBk,
  portalBkAktif,
} from "@/lib/services/wali-bk";
import { tanggalTampil } from "@/lib/services/wali-tagihan";
import { PesanGagal } from "../PesanGagal";

function warnaStatusBk(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === "selesai") {
    return "bg-emerald-500/12 text-emerald-800 ring-1 ring-inset ring-emerald-600/20 dark:text-emerald-300";
  }
  if (s.includes("bimbingan")) {
    return "bg-amber-500/12 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300";
  }
  return "bg-indigo-500/12 text-indigo-800 ring-1 ring-inset ring-indigo-600/20 dark:text-indigo-300";
}

function KartuKasusBk({
  kasus,
  tampilkanTahun = false,
}: {
  kasus: KasusBkAnak;
  tampilkanTahun?: boolean;
}) {
  return (
    <li className="portal-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-[var(--portal-subtle)] px-2.5 py-0.5 font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
            {labelKategoriBk(kasus.kategori)}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-semibold ${warnaStatusBk(kasus.status)}`}
          >
            {kasus.status}
          </span>
          {kasus.semester ? (
            <span className="text-muted-foreground">
              Semester {kasus.semester}
            </span>
          ) : null}
          {tampilkanTahun ? (
            <span className="text-muted-foreground">TA {kasus.namaTahun}</span>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {kasus.tanggal ? tanggalTampil(kasus.tanggal) : "—"}
        </span>
      </div>

      <p className="mt-3 text-sm font-semibold leading-relaxed text-foreground">
        {kasus.ringkasan}
      </p>

      {kasus.konselor.length > 0 ? (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Konselor: {kasus.konselor.join(", ")}
        </p>
      ) : null}

      {kasus.sesi.length > 0 ? (
        <div className="mt-4 border-t border-[var(--portal-border)] pt-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Sesi Pertemuan ({kasus.sesi.length})
          </p>
          <ul className="mt-2.5 space-y-2.5 text-sm">
            {kasus.sesi.map((sesi) => (
              <li className="portal-panel px-3.5 py-2.5" key={sesi.idSesi}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-medium tabular-nums">
                    {sesi.tanggal ? tanggalTampil(sesi.tanggal) : "—"}
                  </span>
                  {sesi.konselor ? <span>Oleh {sesi.konselor}</span> : null}
                </div>
                <p className="mt-1 text-sm text-foreground">
                  {sesi.tindakLanjut ? (
                    <>
                      <span className="font-medium text-muted-foreground">
                        Tindak lanjut:{" "}
                      </span>
                      {sesi.tindakLanjut}
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      Belum ada catatan tindak lanjut untuk orang tua.
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Belum ada jadwal sesi pertemuan tercatat.
        </p>
      )}
    </li>
  );
}

/**
 * Ringkasan & riwayat Bimbingan Konseling anak untuk Portal Wali (Fase 1).
 * Hanya menampilkan statistik, kategori, status, ringkasan, dan tindak lanjut;
 * kronologi dan catatan konseling internal tetap disembunyikan.
 */
export default async function HalamanBkWali() {
  const sesi = await wajibSesiWaliSiap();

  let aktif = false;
  let data: BkAnakData | null = null;

  try {
    const client = await getReadyPublicDatabase();
    aktif = await portalBkAktif(client);
    // `idSiswa` selalu dari SESI, tidak pernah dari permintaan.
    if (aktif) data = await bacaBkAnak(client, sesi.idSiswa);
  } catch (error) {
    console.error("[web-public] gagal membaca BK anak:", error);
    return <PesanGagal konteks="Informasi Bimbingan Konseling" />;
  }

  if (!aktif || !data) {
    return (
      <main className="space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Pendampingan Siswa
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Bimbingan Konseling
          </h1>
        </header>
        <div className="portal-card border-dashed p-8 text-center text-sm leading-relaxed text-muted-foreground">
          Informasi Bimbingan Konseling belum dibuka sekolah di portal ini.
          Untuk keterangan pembinaan anak, silakan hubungi wali kelas atau guru
          BK sekolah.
        </div>
      </main>
    );
  }

  const { ringkasan, kasusAktif, kasusRiwayat } = data;

  return (
    <main className="space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Pendampingan Siswa
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Bimbingan Konseling
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Ringkasan pembinaan dan tindak lanjut untuk kerja sama sekolah dengan
          orang tua. Catatan konseling internal tetap dijaga kerahasiaannya.
        </p>
      </header>

      <section className="portal-card p-5 sm:p-6">
        <p className="text-sm font-semibold text-foreground">
          {ringkasan.totalKasus === 0
            ? "Tidak ada catatan pembinaan khusus pada tahun ajaran ini."
            : `Tercatat ${ringkasan.totalKasus} kasus dengan ${ringkasan.totalSesi} sesi pembinaan${
                ringkasan.namaTahunAktif
                  ? ` pada Tahun Ajaran ${ringkasan.namaTahunAktif}`
                  : ""
              }.`}
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="portal-panel p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Per Kategori
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Kedisiplinan</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
                  {ringkasan.perKategori.kedisiplinan}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Akademik</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
                  {ringkasan.perKategori.akademik}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Kehadiran</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
                  {ringkasan.perKategori.kehadiran}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Sosial</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
                  {ringkasan.perKategori.sosial}
                </dd>
              </div>
            </dl>
          </div>

          <div className="portal-panel p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Per Status
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Terbuka</dt>
                <dd className="mt-0.5 text-lg font-bold text-indigo-700 tabular-nums dark:text-indigo-300">
                  {ringkasan.perStatus.terbuka}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Bimbingan</dt>
                <dd className="mt-0.5 text-lg font-bold text-amber-700 tabular-nums dark:text-amber-300">
                  {ringkasan.perStatus.dalamBimbingan}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Selesai</dt>
                <dd className="mt-0.5 text-lg font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                  {ringkasan.perStatus.selesai}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-foreground">
          Riwayat Pembinaan
          {ringkasan.namaTahunAktif ? ` (${ringkasan.namaTahunAktif})` : ""}
        </h2>
        {kasusAktif.length === 0 ? (
          <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
            Tidak ada catatan pembinaan khusus pada tahun ajaran ini.
          </div>
        ) : (
          <ul className="grid gap-4">
            {kasusAktif.map((kasus) => (
              <KartuKasusBk kasus={kasus} key={kasus.idKasus} />
            ))}
          </ul>
        )}
      </section>

      {kasusRiwayat.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-foreground">
            Riwayat Tahun Ajaran Sebelumnya
          </h2>
          <ul className="grid gap-4">
            {kasusRiwayat.map((kasus) => (
              <KartuKasusBk
                kasus={kasus}
                key={kasus.idKasus}
                tampilkanTahun={true}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
