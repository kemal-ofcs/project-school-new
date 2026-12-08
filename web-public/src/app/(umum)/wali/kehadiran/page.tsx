import {
  AlertCircle,
  CalendarCheck,
  CheckCircle2,
  Clock,
  HeartHandshake,
} from "lucide-react";
import Link from "next/link";
import {
  kelasBadgeStatus,
  nadaStatusKehadiran,
} from "@/components/portal/PortalStatusBadge";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  bacaRingkasanBkSingkat,
  portalBkAktif,
  type RingkasanBkSingkat,
} from "@/lib/services/wali-bk";
import { bacaKehadiran, RENTANG_BAWAAN_HARI } from "@/lib/services/wali-data";
import { PesanGagal } from "../PesanGagal";

export default async function HalamanKehadiran() {
  const sesi = await wajibSesiWaliSiap();

  let baris: Awaited<ReturnType<typeof bacaKehadiran>>;
  let ringkasanBk: RingkasanBkSingkat | null = null;
  try {
    const client = await getReadyPublicDatabase();
    // `idSiswa` datang dari SESI, tidak pernah dari permintaan. Tidak ada satu
    // pun halaman portal yang menerimanya sebagai parameter.
    baris = await bacaKehadiran(client, sesi.idSiswa);
    try {
      if (await portalBkAktif(client)) {
        ringkasanBk = await bacaRingkasanBkSingkat(client, sesi.idSiswa);
      }
    } catch (error) {
      console.error("[web-public] gagal membaca ringkasan BK:", error);
    }
  } catch (error) {
    console.error("[web-public] gagal membaca kehadiran:", error);
    return <PesanGagal konteks="Riwayat kehadiran" />;
  }

  const totalHadir = baris.filter(
    (h) => h.status.trim().toLowerCase() === "hadir",
  ).length;
  const totalTerlambat = baris.filter(
    (h) =>
      h.menitTerlambat > 0 || h.status.trim().toLowerCase() === "terlambat",
  ).length;
  const totalLainnya = baris.filter((h) => {
    const s = h.status.trim().toLowerCase();
    return s !== "hadir" && s !== "terlambat";
  }).length;

  return (
    <main className="space-y-6">
      {/* Header Halaman */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Pemantauan Harian
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Kehadiran Gerbang
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Catatan presensi masuk dan pulang anak selama {RENTANG_BAWAAN_HARI}{" "}
            hari terakhir.
          </p>
        </div>
      </header>

      {/* Ringkasan BK bila aktif */}
      {ringkasanBk ? (
        <div className="portal-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
              <HeartHandshake className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground">
                Bimbingan Konseling
                {ringkasanBk.namaTahunAktif
                  ? ` · TA ${ringkasanBk.namaTahunAktif}`
                  : ""}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {ringkasanBk.kasusBerjalan > 0
                  ? `${ringkasanBk.kasusBerjalan} pembinaan sedang berjalan (${ringkasanBk.totalKasus} kasus, ${ringkasanBk.totalSesi} sesi).`
                  : ringkasanBk.totalKasus > 0
                    ? `${ringkasanBk.totalKasus} catatan pembinaan (${ringkasanBk.totalSesi} sesi), seluruhnya selesai.`
                    : "Tidak ada catatan pembinaan khusus pada tahun ajaran ini."}
              </p>
            </div>
          </div>
          <Link
            className="inline-flex min-h-9 items-center rounded-xl bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-500/15 dark:text-indigo-300"
            href="/wali/bk"
          >
            Lihat rincian →
          </Link>
        </div>
      ) : null}

      {/* Kartu Ringkasan KPI */}
      {baris.length > 0 ? (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="portal-card flex items-center gap-3.5 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
              <CalendarCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Hari
              </p>
              <p className="text-xl font-bold text-foreground tabular-nums">
                {baris.length}
              </p>
            </div>
          </div>
          <div className="portal-card flex items-center gap-3.5 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Hadir</p>
              <p className="text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                {totalHadir}
              </p>
            </div>
          </div>
          <div className="portal-card flex items-center gap-3.5 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-300">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Terlambat
              </p>
              <p className="text-xl font-bold text-amber-700 tabular-nums dark:text-amber-300">
                {totalTerlambat}
              </p>
            </div>
          </div>
          <div className="portal-card flex items-center gap-3.5 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-700 dark:text-rose-300">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Izin / Sakit / Alfa
              </p>
              <p className="text-xl font-bold text-foreground tabular-nums">
                {totalLainnya}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Daftar Kehadiran */}
      {baris.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada catatan kehadiran pada rentang {RENTANG_BAWAAN_HARI} hari
          terakhir.
        </div>
      ) : (
        <div className="portal-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-5 py-3.5">Tanggal</th>
                  <th className="px-5 py-3.5">Masuk</th>
                  <th className="px-5 py-3.5">Pulang</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--portal-border)]">
                {baris.map((hari) => (
                  <tr
                    className="transition-colors hover:bg-[var(--portal-subtle)]/70"
                    key={hari.tanggal}
                  >
                    <td className="px-5 py-3.5 font-medium text-foreground">
                      {hari.tanggal}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-foreground">
                      {hari.jamMasuk ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-foreground">
                      {hari.jamPulang ?? "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={kelasBadgeStatus(
                            nadaStatusKehadiran(hari.status),
                          )}
                        >
                          {hari.status}
                        </span>
                        {hari.menitTerlambat > 0 ? (
                          <span className="rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            +{hari.menitTerlambat} menit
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
