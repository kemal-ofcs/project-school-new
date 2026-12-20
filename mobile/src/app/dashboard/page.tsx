"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardInsights } from "@/components/dashboard/DashboardInsights";
import { EksporLaporanKehadiran } from "@/components/dashboard/EksporLaporanKehadiran";
import { MobileAppShell } from "@/components/MobileAppShell";
import { HubGroupLabel, HubRow } from "@/components/ui/HubRow";
import { Icon } from "@/components/ui/Icon";
import { StatusBadgePill } from "@/components/ui/StatusBadgePill";
import { StatusHeroCard } from "@/components/ui/StatusHeroCard";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type DashboardMetrics,
  getDashboardMetrics,
  getRiwayatScan,
} from "@/lib/gateways/report";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import {
  KELOMPOK_PERSONIL_FILTER,
  KELOMPOK_PERSONIL_LABELS,
  type KelompokPersonilFilter,
  kelompokKeJenisLaporan,
} from "@/lib/validations/kelompok-personil";

export default function DashboardPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const canViewMetrics = hasPermission(user, "dashboard.view");
  const canExport = canViewMetrics && hasPermission(user, "dashboard.export");
  const canViewHome = canAccessArea(user, "home");
  const canDasborEksekutif = canAccessArea(user, "dasbor_eksekutif");
  const canViewScanner = canAccessArea(user, "scanner");
  const canViewHistory = canAccessArea(user, "history");
  const canViewKaryawan = canAccessArea(user, "karyawan");
  const canPresensiKelas = canAccessArea(user, "presensi_kelas");
  const canAudit = canAccessArea(user, "audit");
  const canJurnalMengajar = canAccessArea(user, "jurnal_mengajar");
  const canLegerKehadiran = canAccessArea(user, "leger_kehadiran");
  const canPayroll = canAccessArea(user, "payroll");
  const canInventaris = canAccessArea(user, "inventaris");
  const canUks = canAccessArea(user, "uks");
  const canKeuangan = canAccessArea(user, "keuangan");
  const canKasbon = canAccessArea(user, "kasbon");
  const canTagihan = canAccessArea(user, "tagihan");
  const hasAnyHubItem =
    canDasborEksekutif ||
    canPresensiKelas ||
    canAudit ||
    canJurnalMengajar ||
    canLegerKehadiran ||
    canPayroll ||
    canInventaris ||
    canUks ||
    canKeuangan ||
    canKasbon ||
    canTagihan;

  const [kelompok, setKelompok] = useState<KelompokPersonilFilter>("SEMUA");
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentScans, setRecentScans] = useState<Record<string, unknown>[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [eksporTerbuka, setEksporTerbuka] = useState(false);
  const [pesanEkspor, setPesanEkspor] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const [metricData, scansData] = await Promise.all([
        canViewMetrics
          ? getDashboardMetrics({ kelompok })
          : Promise.resolve(null),
        canViewHome
          ? getRiwayatScan({ limit: 5 })
          : Promise.resolve([] as Record<string, unknown>[]),
      ]);
      if (seq !== loadSeqRef.current) return;
      setMetrics(metricData);
      setRecentScans(scansData || []);
      setLoadError(null);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setLoadError(
        err instanceof Error
          ? err.message
          : "Data dasbor gagal dimuat. Tarik ke bawah untuk mencoba lagi.",
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [canViewMetrics, canViewHome, kelompok]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadData();
    }
  }, [isAuthenticated, loadData]);

  useEffect(() => {
    if (!isAuthenticated) return;
    return subscribeSyncCompleted(() => {
      void loadData();
    });
  }, [isAuthenticated, loadData]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa sesi...
      </div>
    );
  }
  if (!isAuthenticated) {
    return null;
  }

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4 pb-20">
        {loadError ? (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 p-3 text-xs text-rose-200">
            {loadError}
          </div>
        ) : null}

        {canViewMetrics ? (
          <fieldset
            aria-label="Filter kelompok personil"
            className="grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-slate-900/80 p-1"
          >
            {KELOMPOK_PERSONIL_FILTER.map((item) => {
              const aktif = kelompok === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={aktif}
                  onClick={() => setKelompok(item)}
                  className={`min-h-10 rounded-xl px-1.5 text-[11px] font-bold transition active:scale-95 ${
                    aktif
                      ? "bg-sky-700 text-on-accent shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {item === "PESERTA_DIDIK"
                    ? "Siswa"
                    : KELOMPOK_PERSONIL_LABELS[item]}
                </button>
              );
            })}
          </fieldset>
        ) : null}

        {/* 1. Hero Balance Card ala m-BCA */}
        {canViewMetrics ? (
          <StatusHeroCard
            hadir={metrics?.hadirHariIni ?? 0}
            total={metrics?.wajibAbsenHariIni ?? metrics?.totalKaryawan ?? 0}
            belumAbsen={metrics?.belumAbsenHariIni}
            libur={metrics?.liburHariIni}
            terlambat={metrics?.terlambatHariIni ?? 0}
            persentase={metrics?.persentaseKehadiran ?? 0}
            isLoading={isLoading}
            onRefresh={loadData}
          />
        ) : null}

        {canExport ? (
          <button
            type="button"
            onClick={() => {
              setPesanEkspor(null);
              setEksporTerbuka(true);
            }}
            className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm font-semibold text-emerald-100"
          >
            <Icon name="document" className="size-4" />
            Ekspor Laporan Kehadiran (Excel)
          </button>
        ) : null}
        {pesanEkspor ? (
          <output className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-xs text-emerald-100">
            {pesanEkspor}
          </output>
        ) : null}
        {eksporTerbuka ? (
          <EksporLaporanKehadiran
            onClose={() => setEksporTerbuka(false)}
            onTersimpan={(namaBerkas) => {
              setEksporTerbuka(false);
              setPesanEkspor(`Laporan Excel tersimpan: ${namaBerkas}`);
            }}
            defaultJenis={kelompokKeJenisLaporan(kelompok)}
          />
        ) : null}

        {/* 2. Modul harian: lima tujuan yang dipakai tiap hari, bukan seluruh
            fitur aplikasi. Cetak ID Card sengaja tidak di sini — rumahnya
            Karyawan & PD, karena itu aksi personil, bukan pintasan harian. */}
        {hasAnyHubItem ? (
          <section aria-labelledby="judul-modul-harian">
            <HubGroupLabel>Modul Harian</HubGroupLabel>
            <div id="judul-modul-harian" className="flex flex-col gap-2">
              {canDasborEksekutif && (
                <HubRow
                  href="/dasbor-eksekutif"
                  icon="dashboard"
                  title="Dasbor Eksekutif"
                  subtitle="Analitik kehadiran, keuangan & inventaris"
                />
              )}
              {canPresensiKelas && (
                <HubRow
                  href="/presensi-kelas"
                  icon="check"
                  title="Presensi Mapel & Anomali"
                  subtitle="Jurnal kelas, rekonsiliasi & deteksi bolos"
                />
              )}
              {canAudit && (
                <HubRow
                  href="/audit-absensi"
                  icon="alert"
                  title="Live Audit Presensi"
                  subtitle="Belum absen, sesi menggantung & perlu verifikasi"
                />
              )}
              {canJurnalMengajar && (
                <HubRow
                  href="/jurnal-mengajar"
                  icon="document"
                  title="Jurnal Mengajar"
                  subtitle="Catatan materi, kendala KBM & paraf guru"
                />
              )}
              {canLegerKehadiran && (
                <HubRow
                  href="/leger-kehadiran"
                  icon="calendar"
                  title="Leger Kehadiran"
                  subtitle="Rekapitulasi semester & pembekuan rapor"
                />
              )}
              {canInventaris && (
                <HubRow
                  href="/inventaris"
                  icon="box"
                  title="Inventaris"
                  subtitle="Stok barang, obat UKS & kartu stok"
                />
              )}
              {canUks && (
                <HubRow
                  href="/uks"
                  icon="document"
                  title="Kunjungan UKS"
                  subtitle="Catat siswa sakit, obat, dan tindak lanjut"
                />
              )}
              {canKeuangan && (
                <HubRow
                  href="/keuangan"
                  icon="document"
                  title="Pembukuan"
                  subtitle="Jurnal, buku besar & neraca saldo"
                />
              )}
              {canTagihan && (
                <HubRow
                  href="/tagihan"
                  icon="document"
                  title="Tagihan Siswa"
                  subtitle="SPP, keringanan & tunggakan"
                />
              )}
              {canKasbon && (
                <HubRow
                  href="/kasbon"
                  icon="document"
                  title="Kasbon Karyawan"
                  subtitle="Pinjaman yang dicicil lewat potong gaji"
                />
              )}
              {canPayroll && (
                <HubRow
                  href="/payroll"
                  icon="document"
                  title="Penggajian & Slip Gaji"
                  subtitle="Kalkulasi upah harian & arsip pembayaran"
                />
              )}
            </div>
          </section>
        ) : null}

        {/* Akses Cepat Area Berizin */}
        {(canViewScanner || canViewHistory || canViewKaryawan) && (
          <div className="flex flex-wrap items-center gap-2 px-0.5">
            {canViewScanner && (
              <Link
                href="/scanner"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600/15 text-sky-300 border border-blue-500/20 text-xs font-bold"
              >
                <Icon name="scanner" className="size-3.5" />
                <span>Pindai QR</span>
              </Link>
            )}
            {canViewHistory && (
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 text-slate-300 border border-slate-700 text-xs font-bold"
              >
                <Icon name="clock" className="size-3.5" />
                <span>Riwayat</span>
              </Link>
            )}
            {canViewKaryawan && (
              <Link
                href="/karyawan"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 text-slate-300 border border-slate-700 text-xs font-bold"
              >
                <Icon name="users" className="size-3.5" />
                <span>Karyawan</span>
              </Link>
            )}
          </div>
        )}

        {/* 3. Smart Insights */}
        {canViewMetrics && <DashboardInsights kelompok={kelompok} />}

        {/* 4. Riwayat Scan Terkini */}
        {canViewHome && (
          <section className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="size-6 rounded-lg bg-blue-500/20 text-sky-400 flex items-center justify-center">
                  <Icon name="clock" className="size-3.5" />
                </div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Scan Terakhir Hari Ini
                </h3>
              </div>
              {canViewHistory && (
                <Link
                  href="/history"
                  className="text-xs font-bold text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  <span>Semua</span>
                  <Icon name="arrow-right" className="size-3" />
                </Link>
              )}
            </div>

            {recentScans.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500">
                Belum ada aktivitas presensi hari ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {recentScans.map((scan, idx) => {
                  const namaScan = String(
                    scan.nama || scan.nama_karyawan || "Personil",
                  );
                  const jamScan = String(
                    scan.jam_scan ||
                      (typeof scan.timestamp_scan === "string"
                        ? scan.timestamp_scan.slice(11, 16)
                        : "") ||
                      scan.waktu_scan ||
                      scan.jam ||
                      "--:--",
                  );
                  return (
                    <div
                      key={String(scan.id_log || scan.id_karyawan || idx)}
                      className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="size-7 rounded-full bg-slate-800 flex items-center justify-center font-bold text-[10px] text-slate-300 shrink-0">
                          {namaScan.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">
                            {namaScan}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {String(scan.kelas_divisi || scan.divisi || "Umum")}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] font-mono-data text-slate-400">
                          {jamScan}
                        </span>
                        <StatusBadgePill
                          status={String(
                            scan.status_proses ||
                              scan.status_kehadiran ||
                              scan.jenis_scan ||
                              "Hadir",
                          )}
                          showIcon={false}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </MobileAppShell>
  );
}
