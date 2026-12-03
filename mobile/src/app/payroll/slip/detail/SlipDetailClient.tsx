"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LicenseHolderLabel } from "@/components/license/LicenseNotice";
import { MobileAppShell } from "@/components/MobileAppShell";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { shareText } from "@/lib/client/share";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getPayrollSlipDetail,
  type MobileSlipDetail,
} from "@/lib/gateways/payroll";
import { useCompanyName } from "@/lib/hooks/useCompanyName";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { bacaPajakSnapshot, labelPph } from "@/lib/validations/pajak";

interface ComponentItem {
  id: string;
  name: string;
  category: "ALLOWANCE" | "DEDUCTION";
  calc_type: string;
  rate: number;
  nominal: number;
}

interface BpjsItem {
  code: string;
  name: string;
  rate: number;
  wage_cap: number | null;
  nominal: number;
  is_employee: boolean;
}

interface BreakdownSnapshot {
  rate_per_hour?: number;
  regular_hours?: number;
  overtime_hours?: number;
  overtime_index?: number;
  holiday_hours?: number;
  holiday_overtime_index?: number;
  basic_salary?: number;
  overtime_salary?: number;
  components?: ComponentItem[];
  bpjs?: BpjsItem[];
  /** HRIS v69: menitnya sudah ikut gaji pokok. Slip lama tanpa kunci ini. */
  cuti_dibayar?: { hari: number; menit: number };
  tax?: {
    method?: string;
    category?: string;
    ptkp_status?: string;
    rate_percentage?: number;
    pph21_amount?: number;
  };
}

const IDR = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function formatPotongan(nominal: number): string {
  if (nominal < 0) return `+${IDR.format(Math.abs(nominal))}`;
  if (nominal > 0) return `-${IDR.format(nominal)}`;
  return IDR.format(0);
}

function infoStatusRun(status?: string): {
  badge: string;
  shareLabel: string;
  footer: string;
  badgeClass: string;
} {
  switch ((status || "").toUpperCase()) {
    case "PAID":
      return {
        badge: "LUNAS",
        shareLabel: "LUNAS / DIBAYAR",
        footer: "Telah dibayarkan ke rekening karyawan terdaftar",
        badgeClass:
          "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30",
      };
    case "APPROVED":
      return {
        badge: "DISETUJUI",
        shareLabel: "DISETUJUI (MENUNGGU PEMBAYARAN)",
        footer: "Batch disetujui, menunggu pencairan pembayaran",
        badgeClass: "bg-sky-500/10 text-sky-400 border border-sky-500/30",
      };
    case "REVIEWED":
      return {
        badge: "DITINJAU",
        shareLabel: "DITINJAU",
        footer: "Batch sedang ditinjau sebelum persetujuan",
        badgeClass:
          "bg-indigo-500/10 text-indigo-300 border border-indigo-500/30",
      };
    case "SUBMITTED":
      return {
        badge: "DIAJUKAN",
        shareLabel: "DIAJUKAN",
        footer: "Batch telah diajukan untuk peninjauan",
        badgeClass: "bg-amber-500/10 text-amber-300 border border-amber-500/30",
      };
    case "REJECTED":
      return {
        badge: "DITOLAK",
        shareLabel: "DITOLAK",
        footer: "Batch ditolak dan tidak dibayarkan",
        badgeClass: "bg-rose-500/10 text-rose-400 border border-rose-500/30",
      };
    default:
      return {
        badge: "DRAF",
        shareLabel: "DRAF (BELUM DIBAYAR)",
        footer: "Masih berupa draf, belum dicairkan",
        badgeClass: "bg-slate-700/60 text-slate-300 border border-slate-600/60",
      };
  }
}

export default function SlipDetailClient() {
  const isHydrated = useHydrated();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slipId = (searchParams.get("id") || "").trim();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const companyName = useCompanyName();

  const [slip, setSlip] = useState<MobileSlipDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const loadSlip = useCallback(async () => {
    if (!slipId) {
      setLoading(false);
      setFeedback({
        type: "error",
        message: "ID slip gaji tidak ditemukan di tautan.",
      });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const data = await getPayrollSlipDetail(slipId);
      setSlip(data);
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat rincian slip gaji.",
      });
    } finally {
      setLoading(false);
    }
  }, [slipId]);

  useEffect(() => {
    if (!isHydrated || authLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (!canAccessArea(user, "payroll")) {
      router.replace("/dashboard");
      return;
    }
    void loadSlip();
  }, [isHydrated, authLoading, isAuthenticated, user, loadSlip, router]);

  if (!isHydrated || authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-slate-400">
        Memuat otorisasi...
      </div>
    );
  }
  if (!isAuthenticated || !canAccessArea(user, "payroll")) {
    return null;
  }

  let breakdown: BreakdownSnapshot = {};
  if (slip) {
    try {
      breakdown = JSON.parse(
        slip.breakdown_snapshot || "{}",
      ) as BreakdownSnapshot;
    } catch {
      breakdown = {};
    }
  }

  const components: ComponentItem[] = breakdown.components || [];
  const allowances = components.filter((c) => c.category === "ALLOWANCE");
  const deductions = components.filter((c) => c.category === "DEDUCTION");
  const bpjsList: BpjsItem[] = (breakdown.bpjs || []).filter(
    (b) => b.is_employee,
  );
  const totalPotongan = slip
    ? slip.total_deductions + slip.bpjs_employee_total + slip.pph21_amount
    : 0;
  const holidayHours =
    slip?.total_holiday_hours ?? breakdown.holiday_hours ?? 0;
  const holidayIndex =
    slip?.total_holiday_overtime_index ?? breakdown.holiday_overtime_index ?? 0;
  const statusInfo = infoStatusRun(slip?.status);

  const handleShare = async () => {
    if (!slip) return;
    triggerHaptic();
    setSharing(true);
    try {
      const textSummary = `*SLIP GAJI ${companyName.toUpperCase()}*
Nama: ${slip.nama_karyawan} (${slip.id_karyawan})
Divisi: ${slip.divisi}
Periode: ${slip.period_start} s.d. ${slip.period_end}
----------------------------------------
Gaji Pokok: ${IDR.format(slip.basic_salary)}
Upah Lembur: ${IDR.format(slip.overtime_salary)}${
        (slip.teaching_salary ?? 0) > 0
          ? `\nHonor Mengajar (${slip.total_teaching_jp ?? 0} JP): ${IDR.format(slip.teaching_salary ?? 0)}`
          : ""
      }
Total Potongan: ${formatPotongan(totalPotongan)}
----------------------------------------
*TAKE HOME PAY: ${IDR.format(slip.net_salary)}*
Status: ${statusInfo.shareLabel}`;

      await shareText(
        textSummary,
        `Slip_Gaji_${slip.nama_karyawan.replace(/\s+/g, "_")}`,
      );
      setFeedback({ type: "success", message: "Slip berhasil dibagikan." });
    } catch {
      // User cancelled or share dismissed
    } finally {
      setSharing(false);
    }
  };

  return (
    <MobileAppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto pb-12">
        {/* Header Bar */}
        <div className="flex items-center justify-between">
          <Link
            href="/payroll"
            onClick={() => triggerHaptic()}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700 flex items-center gap-1.5 text-xs font-semibold"
          >
            <Icon name="arrow-left" className="w-4 h-4" />
            <span>Kembali</span>
          </Link>
          {hasPermission(user, "payroll.export") ? (
            <button
              type="button"
              onClick={handleShare}
              disabled={sharing || !slip}
              className="px-3 py-2 bg-sky-600 hover:bg-sky-500 text-on-accent rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <Icon name="share" className="w-4 h-4" />
              <span>{sharing ? "Membagikan..." : "Bagikan"}</span>
            </button>
          ) : null}
        </div>

        {feedback && (
          <FeedbackBanner
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        )}

        {loading || !slip ? (
          <div className="py-16 text-center text-slate-500 text-sm">
            {loading ? "Memuat rincian slip..." : "Slip gaji tidak tersedia."}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Header Info Card */}
            <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="text-[10px] text-sky-400 font-bold uppercase tracking-wider">
                    {companyName} BUKTI GAJI RESMI
                  </span>
                  <h2 className="text-lg font-bold text-slate-100 mt-0.5">
                    {slip.nama_karyawan}
                  </h2>
                  <p className="text-xs text-slate-400 font-mono">
                    {slip.id_karyawan} • {slip.divisi}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${statusInfo.badgeClass}`}
                >
                  {statusInfo.badge}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-500">Periode:</span>
                  <div className="font-semibold text-slate-300">
                    {slip.period_start} s.d. {slip.period_end}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Jam Kerja:</span>
                  <div className="font-mono text-slate-300">
                    {Number(slip.total_regular_hours.toFixed(2))}j (Lembur:{" "}
                    {Number(slip.total_overtime_hours.toFixed(2))}j
                    {holidayHours > 0
                      ? `, Libur: ${Number(holidayHours.toFixed(2))}j`
                      : ""}
                    )
                  </div>
                </div>
              </div>
            </div>

            {/* Card Penghasilan */}
            <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
              <h3 className="text-xs font-bold uppercase text-emerald-400 flex items-center gap-1.5">
                <Icon name="check" className="w-3.5 h-3.5" />
                Penghasilan
              </h3>
              <div className="space-y-2 text-xs divide-y divide-slate-800/80">
                <div className="flex justify-between items-center pt-1.5">
                  <span className="text-slate-400">
                    Gaji Pokok ({Number(slip.total_regular_hours.toFixed(2))}{" "}
                    Jam)
                  </span>
                  <span className="font-mono font-semibold text-slate-200">
                    {IDR.format(slip.basic_salary)}
                  </span>
                </div>
                {(breakdown.cuti_dibayar?.hari ?? 0) > 0 ||
                (breakdown.cuti_dibayar?.menit ?? 0) > 0 ? (
                  <div className="flex justify-between items-center pt-1.5">
                    <span className="pl-3 text-slate-500">
                      Cuti dibayar ({breakdown.cuti_dibayar?.hari ?? 0} hari)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      termasuk gaji pokok
                    </span>
                  </div>
                ) : null}
                {slip.overtime_salary > 0 && (
                  <div className="flex justify-between items-center pt-1.5">
                    <span className="text-slate-400">
                      Upah Lembur (
                      {Number(slip.total_overtime_index.toFixed(2))} idx kerja
                      {holidayIndex > 0
                        ? ` + ${Number(holidayIndex.toFixed(2))} idx libur`
                        : ""}
                      )
                    </span>
                    <span className="font-mono font-semibold text-amber-400">
                      {IDR.format(slip.overtime_salary)}
                    </span>
                  </div>
                )}
                {(slip.teaching_salary ?? 0) > 0 && (
                  <div className="flex justify-between items-center pt-1.5">
                    <span className="text-slate-400">
                      Honor Mengajar ({slip.total_teaching_jp ?? 0} JP)
                    </span>
                    <span className="font-mono font-semibold text-sky-400">
                      {IDR.format(slip.teaching_salary ?? 0)}
                    </span>
                  </div>
                )}
                {allowances.map((a) => (
                  <div
                    key={a.id}
                    className="flex justify-between items-center pt-1.5"
                  >
                    <span className="text-slate-400">{a.name}</span>
                    <span className="font-mono font-semibold text-slate-200">
                      {IDR.format(a.nominal)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between items-center pt-2 font-bold text-sm">
                  <span className="text-slate-200">
                    Total Penghasilan Kotor
                  </span>
                  <span className="font-mono text-emerald-400">
                    {IDR.format(slip.gross_salary)}
                  </span>
                </div>
              </div>
            </div>

            {/* Card Potongan */}
            <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
              <h3 className="text-xs font-bold uppercase text-rose-400 flex items-center gap-1.5">
                <Icon name="x" className="w-3.5 h-3.5" />
                Potongan & Pajak
              </h3>
              <div className="space-y-2 text-xs divide-y divide-slate-800/80">
                {bpjsList.map((b) => (
                  <div
                    key={b.code}
                    className="flex justify-between items-center pt-1.5"
                  >
                    <span className="text-slate-400">{b.name}</span>
                    <span className="font-mono font-semibold text-rose-400">
                      -{IDR.format(b.nominal)}
                    </span>
                  </div>
                ))}
                {bpjsList.length === 0 && slip.bpjs_employee_total > 0 && (
                  <div className="flex justify-between items-center pt-1.5">
                    <span className="text-slate-400">Iuran BPJS Pekerja</span>
                    <span className="font-mono font-semibold text-rose-400">
                      -{IDR.format(slip.bpjs_employee_total)}
                    </span>
                  </div>
                )}
                {slip.pph21_amount !== 0 && (
                  <div className="flex justify-between items-center pt-1.5">
                    <span className="text-slate-400">
                      {labelPph(
                        bacaPajakSnapshot(slip.breakdown_snapshot || "{}"),
                        slip.pph21_amount,
                        slip.ptkp_status,
                      )}
                    </span>
                    <span
                      className={`font-mono font-semibold ${slip.pph21_amount < 0 ? "text-emerald-400" : "text-rose-400"}`}
                    >
                      {formatPotongan(slip.pph21_amount)}
                    </span>
                  </div>
                )}
                {deductions.map((d) => (
                  <div
                    key={d.id}
                    className="flex justify-between items-center pt-1.5"
                  >
                    <span className="text-slate-400">{d.name}</span>
                    <span className="font-mono font-semibold text-rose-400">
                      -{IDR.format(d.nominal)}
                    </span>
                  </div>
                ))}
                {bpjsList.length === 0 &&
                  slip.bpjs_employee_total === 0 &&
                  slip.pph21_amount === 0 &&
                  deductions.length === 0 && (
                    <div className="text-slate-500 py-1 text-center italic">
                      Tidak ada potongan.
                    </div>
                  )}
                <div className="flex justify-between items-center pt-2 font-bold text-sm">
                  <span className="text-slate-200">Total Pemotongan</span>
                  <span
                    className={`font-mono ${totalPotongan < 0 ? "text-emerald-400" : "text-rose-400"}`}
                  >
                    {formatPotongan(totalPotongan)}
                  </span>
                </div>
              </div>
            </div>

            {/* Total Take Home Pay Card */}
            <div className="p-6 bg-gradient-to-br from-emerald-950/60 to-slate-900 border-2 border-emerald-500/40 rounded-2xl text-center space-y-1 shadow-xl">
              <span className="text-xs uppercase font-bold text-emerald-400 tracking-wider">
                GAJI BERSIH DITERIMA (TAKE HOME PAY)
              </span>
              <div className="text-3xl font-extrabold font-mono text-emerald-300">
                {IDR.format(slip.net_salary)}
              </div>
              <p className="text-[11px] text-slate-400 pt-1">
                {statusInfo.footer}
              </p>
            </div>
            <LicenseHolderLabel className="block text-center text-[10px] text-slate-500" />
          </div>
        )}
      </div>
    </MobileAppShell>
  );
}
