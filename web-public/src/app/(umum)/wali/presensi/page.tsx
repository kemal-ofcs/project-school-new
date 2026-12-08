import {
  kelasBadgeStatus,
  nadaStatusKehadiran,
} from "@/components/portal/PortalStatusBadge";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  bacaPresensiMapel,
  RENTANG_BAWAAN_HARI,
} from "@/lib/services/wali-data";
import { PesanGagal } from "../PesanGagal";

export default async function HalamanPresensiMapel() {
  const sesi = await wajibSesiWaliSiap();

  let baris: Awaited<ReturnType<typeof bacaPresensiMapel>>;
  try {
    baris = await bacaPresensiMapel(
      await getReadyPublicDatabase(),
      sesi.idSiswa,
    );
  } catch (error) {
    console.error("[web-public] gagal membaca presensi mapel:", error);
    return <PesanGagal konteks="Presensi mata pelajaran" />;
  }

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Kegiatan Belajar Mengajar
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Presensi Mata Pelajaran
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Kehadiran anak di setiap sesi pelajaran selama {RENTANG_BAWAAN_HARI}{" "}
          hari terakhir.
        </p>
      </header>

      {baris.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada presensi mata pelajaran pada rentang ini.
        </div>
      ) : (
        <div className="portal-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-5 py-3.5">Tanggal</th>
                  <th className="px-5 py-3.5">Jam</th>
                  <th className="px-5 py-3.5">Mata Pelajaran</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--portal-border)]">
                {baris.map((item, urutan) => (
                  <tr
                    className="transition-colors hover:bg-[var(--portal-subtle)]/70"
                    key={`${item.tanggal}-${item.jamKe}-${urutan}`}
                  >
                    <td className="px-5 py-3.5 font-medium text-foreground">
                      {item.tanggal}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 font-mono text-xs font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                        Jam {item.jamKe}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-foreground">
                      {item.namaMapel}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={kelasBadgeStatus(
                            nadaStatusKehadiran(item.status),
                          )}
                        >
                          {item.status}
                        </span>
                        {item.catatan ? (
                          <span className="text-xs text-muted-foreground">
                            {item.catatan}
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
