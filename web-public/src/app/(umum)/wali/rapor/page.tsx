import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import { bacaLeger } from "@/lib/services/wali-data";
import { PesanGagal } from "../PesanGagal";

export default async function HalamanRapor() {
  const sesi = await wajibSesiWaliSiap();

  let baris: Awaited<ReturnType<typeof bacaLeger>>;
  try {
    baris = await bacaLeger(await getReadyPublicDatabase(), sesi.idSiswa);
  } catch (error) {
    console.error("[web-public] gagal membaca leger kehadiran:", error);
    return <PesanGagal konteks="Rekap kehadiran rapor" />;
  }

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Arsip Semester Resmi
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Rekap Kehadiran Rapor
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Angka yang sudah dibekukan sekolah untuk rapor. Nilainya sama persis
          dengan yang tercetak di rapor anak Anda.
        </p>
      </header>

      {baris.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada rekap yang dibekukan untuk anak Anda.
        </div>
      ) : (
        <ul className="grid gap-4">
          {baris.map((item, urutan) => {
            const persen = Math.max(0, Math.min(100, item.persenKehadiran));
            const warnaPersen =
              persen >= 90
                ? "text-emerald-700 dark:text-emerald-300"
                : persen >= 75
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-rose-700 dark:text-rose-300";
            const warnaBar =
              persen >= 90
                ? "bg-emerald-600 dark:bg-emerald-400"
                : persen >= 75
                  ? "bg-amber-500 dark:bg-amber-400"
                  : "bg-rose-600 dark:bg-rose-400";

            return (
              <li
                className="portal-card p-5 sm:p-6"
                key={`${item.namaTahun}-${item.semester}-${urutan}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      {item.namaTahun} · Semester {item.semester}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Dari {item.totalHariEfektif} hari efektif sekolah
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-2xl font-bold tabular-nums ${warnaPersen}`}
                    >
                      {item.persenKehadiran.toFixed(1)}%
                    </p>
                    <p className="text-[11px] font-medium text-muted-foreground">
                      Tingkat Kehadiran
                    </p>
                  </div>
                </div>

                {/* Progress Bar Kehadiran */}
                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[var(--portal-subtle)] ring-1 ring-inset ring-[var(--portal-border)]">
                  <div
                    className={`h-full rounded-full transition-all ${warnaBar}`}
                    style={{ width: `${persen}%` }}
                  />
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div className="portal-panel p-3">
                    <dt className="text-[11px] font-medium text-muted-foreground">
                      Hadir
                    </dt>
                    <dd className="mt-1 text-lg font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                      {item.hadir}
                    </dd>
                  </div>
                  <div className="portal-panel p-3">
                    <dt className="text-[11px] font-medium text-muted-foreground">
                      Izin
                    </dt>
                    <dd className="mt-1 text-lg font-bold text-blue-700 tabular-nums dark:text-blue-300">
                      {item.izin}
                    </dd>
                  </div>
                  <div className="portal-panel p-3">
                    <dt className="text-[11px] font-medium text-muted-foreground">
                      Sakit
                    </dt>
                    <dd className="mt-1 text-lg font-bold text-amber-700 tabular-nums dark:text-amber-300">
                      {item.sakit}
                    </dd>
                  </div>
                  <div className="portal-panel p-3">
                    <dt className="text-[11px] font-medium text-muted-foreground">
                      Alfa
                    </dt>
                    <dd className="mt-1 text-lg font-bold text-rose-700 tabular-nums dark:text-rose-300">
                      {item.alfa}
                    </dd>
                  </div>
                  <div className="portal-panel p-3">
                    <dt className="text-[11px] font-medium text-muted-foreground">
                      Dispensasi
                    </dt>
                    <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                      {item.dispensasi}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
