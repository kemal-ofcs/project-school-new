"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { PayrollNavTabs } from "@/components/payroll/PayrollNavTabs";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar } from "@/components/ui/TabBar";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import { getDaftarKaryawan } from "@/lib/gateways/employee";
import { type JenisTugas, muatOrgKepegawaian } from "@/lib/gateways/hris";
import {
  deletePayrollComponent,
  deleteSalaryConfig,
  getPayrollComponents,
  getSalaryConfigs,
  type PayrollComponentRow,
  type SalaryConfigRow,
  savePayrollComponent,
  saveSalaryConfig,
  saveSalaryConfigsBulk,
} from "@/lib/gateways/payroll";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { useHydrated } from "@/lib/hooks/useHydrated";
import {
  APPLIES_TO_ALL,
  isStudentPersonnel,
  labelAppliesTo,
  normalizePercentBasis,
  PAYROLL_CALC_TYPE_LABEL,
  PAYROLL_CALC_TYPES,
  PAYROLL_PERCENT_BASES,
  PAYROLL_PERCENT_BASIS_LABEL,
  type PayrollCalcType,
  type PayrollPercentBase,
  TEACHER_EMPLOYMENT_STATUSES,
} from "@/lib/validations/payroll-policy";

const IDR = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

export default function PayrollConfigPage() {
  // Penjaga anti klik ganda (Aturan 5). `useState` tidak cukup: pembaruannya
  // dijadwalkan, sehingga dua klik dalam satu tick React sama-sama membaca
  // nilai lama dan keduanya lolos. Dideklarasikan di ATAS, sebelum setiap
  // early return, supaya urutan hook tidak pernah berubah antar-render.
  // Konfirmasi aksi merusak memakai dialog APLIKASI, bukan dialog bawaan peramban.
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const isSubmittingRef = useRef(false);

  const isHydrated = useHydrated();
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<"salary" | "components">("salary");

  // Salary configs state
  const [salaryConfigs, setSalaryConfigs] = useState<SalaryConfigRow[]>([]);
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [salarySearch, setSalarySearch] = useState("");
  const [loadingSalary, setLoadingSalary] = useState(true);
  const [modalSalaryOpen, setModalSalaryOpen] = useState(false);
  const [modalBulkSalaryOpen, setModalBulkSalaryOpen] = useState(false);
  const [bulkScope, setBulkScope] = useState<
    "ALL" | "PERSONIL" | "DIVISI" | "UNIT"
  >("ALL");
  const [bulkScopeValue, setBulkScopeValue] = useState("Guru");
  const [bulkOnlyUnset, setBulkOnlyUnset] = useState(true);
  const [bulkRateHour, setBulkRateHour] = useState(25000);
  const [bulkRateJp, setBulkRateJp] = useState(0);
  const [bulkPtkp, setBulkPtkp] = useState("TK/0");
  const [bulkEffectiveDate, setBulkEffectiveDate] = useState(() =>
    formatTanggalOperasional(Date.now()),
  );
  const [savingBulk, setSavingBulk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftSalary, setDraftSalary] = useState<Partial<SalaryConfigRow>>({
    id_karyawan: "",
    rate_per_hour: 25000,
    rate_per_jp: 0,
    ptkp_status: "TK/0",
    effective_date: formatTanggalOperasional(Date.now()),
  });

  // Components state
  const [components, setComponents] = useState<PayrollComponentRow[]>([]);
  const [loadingComponents, setLoadingComponents] = useState(true);
  const [modalCompOpen, setModalCompOpen] = useState(false);
  const [draftComp, setDraftComp] = useState<Partial<PayrollComponentRow>>({
    name: "",
    category: "ALLOWANCE",
    calc_type: "FIXED",
    default_value: 0,
    applies_to: "ALL",
    is_active: 1,
    dasar_bpjs: 0,
    basis_persen: "BASIC",
  });

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Siswa tinggal di `master_data` yang sama dengan guru dan karyawan, dan
  // daftar personil mengambil tabel itu apa adanya. Tanpa saringan ini, daftar
  // penerima gaji dan penerima tunjangan memuat seluruh siswa sekolah.
  const payrollPersonnel = employees.filter(
    (emp) => !isStudentPersonnel(emp.jenis_personil),
  );

  const namaPersonil = (id: string): string => {
    const found = payrollPersonnel.find((emp) => String(emp.id_unik) === id);
    return found ? String(found.nama) : id;
  };

  // Sasaran `TUGAS:` (Q-29). Tanpa izin lihat pegawai daftarnya kosong; nilai
  // yang sudah tersimpan tetap tampil lewat labelnya.
  const [jenisTugas, setJenisTugas] = useState<JenisTugas[]>([]);
  useEffect(() => {
    if (
      !isHydrated ||
      authLoading ||
      !isAuthenticated ||
      !hasPermission(user, "payroll.config.manage")
    ) {
      return;
    }
    muatOrgKepegawaian()
      .then((org) => setJenisTugas(org.jenis_tugas))
      .catch(() => setJenisTugas([]));
  }, [isHydrated, authLoading, isAuthenticated, user]);
  const namaTugas = (id: string) =>
    jenisTugas.find((j) => j.id_jenis === id)?.nama ?? id;

  // Divisi diambil dari data personil yang ada, bukan daftar tetap: nama divisi
  // memang ditulis sekolahnya sendiri.
  const divisiList = Array.from(
    new Set(
      payrollPersonnel
        .map((emp) => String(emp.divisi ?? "").trim())
        .filter((divisi) => divisi !== ""),
    ),
  ).sort();

  const unitList = Array.from(
    new Set(
      payrollPersonnel
        .map((emp) => String(emp.unit ?? "").trim())
        .filter((unit) => unit !== ""),
    ),
  ).sort();

  const configuredEmployeeIds = new Set(
    salaryConfigs.map((cfg) => cfg.id_karyawan),
  );

  const bulkMatchedPersonnel = payrollPersonnel.filter((emp) => {
    if (bulkScope === "ALL") return true;
    if (bulkScope === "PERSONIL") {
      const role = String(emp.jenis_personil ?? "")
        .trim()
        .toUpperCase();
      if (bulkScopeValue === "Guru") return role === "GURU";
      return role !== "GURU" && role !== "SISWA";
    }
    if (bulkScope === "DIVISI") {
      return String(emp.divisi ?? "").trim() === bulkScopeValue;
    }
    return String(emp.unit ?? "").trim() === bulkScopeValue;
  });

  const bulkUnsetCount = bulkMatchedPersonnel.filter(
    (emp) => !configuredEmployeeIds.has(String(emp.id_unik)),
  ).length;
  const bulkTargetCount = bulkOnlyUnset
    ? bulkUnsetCount
    : bulkMatchedPersonnel.length;

  const loadSalaryData = useCallback(async () => {
    setLoadingSalary(true);
    try {
      const [configs, empList] = await Promise.all([
        getSalaryConfigs(salarySearch),
        getDaftarKaryawan(),
      ]);
      setSalaryConfigs(configs);
      setEmployees(empList);
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat data rate gaji.",
      });
    } finally {
      setLoadingSalary(false);
    }
  }, [salarySearch]);

  const loadComponentsData = useCallback(async () => {
    setLoadingComponents(true);
    try {
      const data = await getPayrollComponents();
      setComponents(data);
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat komponen payroll.",
      });
    } finally {
      setLoadingComponents(false);
    }
  }, []);

  useEffect(() => {
    if (!isHydrated || authLoading) return;
    if (!isAuthenticated) {
      router.push("/login");
      return;
    }
    if (!hasPermission(user, "payroll.config.manage")) {
      router.push("/payroll");
      return;
    }
    void loadSalaryData();
    void loadComponentsData();
  }, [
    isHydrated,
    authLoading,
    isAuthenticated,
    user,
    router,
    loadSalaryData,
    loadComponentsData,
  ]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadSalaryData();
      void loadComponentsData();
    });
  }, [loadSalaryData, loadComponentsData]);

  const [isSyncing, setIsSyncing] = useState(false);

  const handleReload = async () => {
    setIsSyncing(true);
    try {
      await syncNow();
    } catch {
      // Sengaja diam: kegagalan sinkronisasi TIDAK boleh menghalangi pemuatan
      // data lokal di blok finally. Aplikasi ini offline-first — jaringan yang
      // putus adalah keadaan normal, bukan kesalahan yang perlu dilaporkan.
    } finally {
      await Promise.all([loadSalaryData(), loadComponentsData()]);
      setIsSyncing(false);
    }
  };

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      await saveSalaryConfig(draftSalary);
      setModalSalaryOpen(false);
      setFeedback({
        type: "success",
        message: "Rate gaji karyawan berhasil disimpan.",
      });
      await loadSalaryData();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal menyimpan rate gaji.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const handleSaveBulkSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const targetIds = bulkMatchedPersonnel.map((emp) => String(emp.id_unik));
    if (targetIds.length === 0 || bulkTargetCount === 0) {
      setFeedback({
        type: "error",
        message: "Tidak ada personil yang memenuhi kriteria simpan massal.",
      });
      return;
    }
    isSubmittingRef.current = true;
    setSavingBulk(true);
    try {
      const hasil = await saveSalaryConfigsBulk({
        id_karyawan_list: targetIds,
        rate_per_hour: bulkRateHour,
        rate_per_jp: bulkRateJp,
        ptkp_status: bulkPtkp,
        effective_date: bulkEffectiveDate,
        overwrite_existing: !bulkOnlyUnset,
      });
      setModalBulkSalaryOpen(false);
      setFeedback({
        type: "success",
        message: `Rate massal tersimpan untuk ${hasil.saved} personil${hasil.skipped > 0 ? ` (${hasil.skipped} dilewati)` : ""}.`,
      });
      await loadSalaryData();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan rate gaji massal.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSavingBulk(false);
    }
  };

  const handleDeleteSalary = async (id: string, name: string) => {
    if (isSubmittingRef.current) return;
    if (
      !(await konfirmasi({
        title: "Hapus rate gaji ini?",
        description: `Konfigurasi gaji untuk ${name} dihapus permanen.`,
        preserved:
          "Slip gaji yang sudah terbit tetap memakai angka yang tersimpan di dalamnya.",
        confirmLabel: "Ya, hapus",
      }))
    )
      return;
    isSubmittingRef.current = true;
    try {
      await deleteSalaryConfig(id);
      setFeedback({
        type: "success",
        message: `Rate gaji untuk "${name}" berhasil dihapus.`,
      });
      await loadSalaryData();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus rate gaji.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleSaveComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      await savePayrollComponent(draftComp);
      setModalCompOpen(false);
      setFeedback({
        type: "success",
        message: "Komponen payroll berhasil disimpan.",
      });
      await loadComponentsData();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal menyimpan komponen.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const handleDeleteComponent = async (id: string) => {
    if (isSubmittingRef.current) return;
    if (
      !(await konfirmasi({
        title: "Hapus komponen payroll ini?",
        description:
          "Komponen ini tidak lagi ikut diperhitungkan pada batch payroll berikutnya.",
        preserved: "Batch yang sudah dijalankan tidak berubah.",
        confirmLabel: "Ya, hapus",
      }))
    )
      return;
    isSubmittingRef.current = true;
    try {
      await deletePayrollComponent(id);
      setFeedback({ type: "success", message: "Komponen berhasil dihapus." });
      await loadComponentsData();
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus komponen.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  if (!isHydrated || authLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated || !hasPermission(user, "payroll.config.manage")) {
    return null;
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Konfigurasi"
          title="Konfigurasi Penggajian"
          description="Pengaturan rate gaji per jam karyawan, komponen tunjangan/potongan, aturan lembur & pajak."
          actions={
            <button
              type="button"
              onClick={() => void handleReload()}
              disabled={isSyncing || loadingSalary || loadingComponents}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 transition flex items-center gap-2 border border-slate-700 disabled:opacity-50"
            >
              <Icon
                name="refresh"
                className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`}
              />
              {isSyncing ? "Menyinkronkan..." : "Muat Ulang"}
            </button>
          }
        />

        <PayrollNavTabs active="config" />

        {feedback ? (
          <FeedbackBanner
            tone={feedback.type}
            onDismiss={() => setFeedback(null)}
          >
            {feedback.message}
          </FeedbackBanner>
        ) : null}

        {/* Strip tautan aturan tarif kompak */}
        <nav
          aria-label="Aturan tarif penggajian"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5"
        >
          {[
            {
              href: "/payroll/config/overtime-rules",
              icon: "clock" as const,
              label: "Tarif Lembur",
            },
            {
              href: "/payroll/config/jp-rates",
              icon: "calendar" as const,
              label: "Tarif JP",
            },
            {
              href: "/payroll/config/tax-rules",
              icon: "document" as const,
              label: "Tarif PPh 21",
            },
            {
              href: "/payroll/config/bpjs-rules",
              icon: "users" as const,
              label: "Tarif BPJS",
            },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="payroll-preset-btn inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/60 px-3 text-xs font-semibold text-slate-200 whitespace-nowrap transition hover:border-sky-500/40 hover:bg-slate-800"
            >
              <Icon name={item.icon} className="size-3.5 shrink-0" />
              <span>{item.label}</span>
              <Icon
                name="chevron-right"
                className="size-3 shrink-0 opacity-60"
              />
            </Link>
          ))}
        </nav>

        <TabBar
          ariaLabel="Data konfigurasi gaji"
          idPrefix="konfigurasi-gaji"
          value={activeTab}
          onChange={setActiveTab}
          tabs={[
            {
              id: "salary",
              label: `Rate Gaji Karyawan (${salaryConfigs.length})`,
            },
            {
              id: "components",
              label: `Komponen Tunjangan & Potongan (${components.length})`,
            },
          ]}
        />

        {/* Tab Content: Salary */}
        {activeTab === "salary" && (
          <div
            role="tabpanel"
            id="panel-konfigurasi-gaji-salary"
            aria-labelledby="tab-konfigurasi-gaji-salary"
            className="space-y-4"
          >
            <div className="flex flex-wrap justify-between items-center gap-2">
              <input
                aria-label="Cari karyawan"
                type="text"
                placeholder="Cari nama karyawan..."
                value={salarySearch}
                onChange={(e) => setSalarySearch(e.target.value)}
                className="px-3 py-1.5 text-sm bg-slate-800 border border-slate-700 rounded-lg text-slate-200 w-64 focus:outline-none focus:border-sky-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBulkScope("ALL");
                    setBulkScopeValue("Guru");
                    setBulkOnlyUnset(true);
                    setBulkRateHour(25000);
                    setBulkRateJp(0);
                    setBulkPtkp("TK/0");
                    setBulkEffectiveDate(formatTanggalOperasional(Date.now()));
                    setModalBulkSalaryOpen(true);
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                >
                  <Icon name="users" className="w-3.5 h-3.5" />
                  Tambah Massal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftSalary({
                      id_karyawan: payrollPersonnel[0]?.id_unik
                        ? String(payrollPersonnel[0].id_unik)
                        : "",
                      rate_per_hour: 25000,
                      rate_per_jp: 0,
                      ptkp_status: "TK/0",
                      effective_date: formatTanggalOperasional(Date.now()),
                    });
                    setModalSalaryOpen(true);
                  }}
                  className="px-3 py-1.5 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
                >
                  <Icon name="plus" className="w-3.5 h-3.5" />
                  Atur Rate Karyawan
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-800/80 text-xs font-semibold uppercase text-slate-400 border-b border-slate-700/60">
                  <tr>
                    <th className="py-3 px-4">Karyawan / ID</th>
                    <th className="py-3 px-4 text-right">Rate / Jam</th>
                    <th className="py-3 px-4 text-right">Rate / JP</th>
                    <th className="py-3 px-4 text-center">Status PTKP</th>
                    <th className="py-3 px-4">Tanggal Efektif</th>
                    <th className="py-3 px-4">Diatur Oleh</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {loadingSalary ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-8 text-center text-slate-500"
                      >
                        Memuat data rate gaji...
                      </td>
                    </tr>
                  ) : salaryConfigs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-8 text-center text-slate-500"
                      >
                        Belum ada rate gaji karyawan yang diatur.
                      </td>
                    </tr>
                  ) : (
                    salaryConfigs.map((cfg) => {
                      const emp = employees.find(
                        (e) => String(e.id_unik) === cfg.id_karyawan,
                      );
                      return (
                        <tr
                          key={cfg.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3 px-4 font-medium text-slate-200">
                            <div>
                              {emp ? String(emp.nama) : cfg.id_karyawan}
                            </div>
                            <div className="text-xs text-slate-500">
                              {cfg.id_karyawan}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-sky-400">
                            {IDR.format(cfg.rate_per_hour)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-200">
                            {cfg.rate_per_jp > 0 ? (
                              IDR.format(cfg.rate_per_jp)
                            ) : (
                              <span className="text-slate-500">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center font-semibold text-slate-300">
                            <span className="px-2 py-0.5 bg-slate-800 border border-slate-700 rounded text-xs">
                              {cfg.ptkp_status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-400 text-xs font-mono">
                            {cfg.effective_date}
                          </td>
                          <td className="py-3 px-4 text-slate-400 text-xs">
                            {cfg.created_by}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setDraftSalary(cfg);
                                  setModalSalaryOpen(true);
                                }}
                                className="px-2 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-sky-400 rounded border border-slate-700 transition"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const name = emp
                                    ? String(emp.nama)
                                    : cfg.id_karyawan;
                                  handleDeleteSalary(cfg.id, name);
                                }}
                                className="px-2 py-1 text-xs bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 rounded border border-rose-800/40 transition"
                              >
                                Hapus
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab Content: Components */}
        {activeTab === "components" && (
          <div
            role="tabpanel"
            id="panel-konfigurasi-gaji-components"
            aria-labelledby="tab-konfigurasi-gaji-components"
            className="space-y-4"
          >
            <div className="flex justify-between items-center">
              <div className="text-xs text-slate-500">
                Komponen tunjangan dan potongan tambahan per periode payroll.
              </div>
              <button
                type="button"
                onClick={() => {
                  setDraftComp({
                    name: "",
                    category: "ALLOWANCE",
                    calc_type: "FIXED",
                    default_value: 0,
                    applies_to: "ALL",
                    is_active: 1,
                    dasar_bpjs: 0,
                    basis_persen: "BASIC",
                  });
                  setModalCompOpen(true);
                }}
                className="px-3 py-1.5 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Icon name="plus" className="w-3.5 h-3.5" />
                Tambah Komponen
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-800/80 text-xs font-semibold uppercase text-slate-400 border-b border-slate-700/60">
                  <tr>
                    <th className="py-3 px-4">Nama Komponen</th>
                    <th className="py-3 px-4 text-center">Kategori</th>
                    <th className="py-3 px-4 text-center">Tipe Kalkulasi</th>
                    <th className="py-3 px-4 text-right">Nilai Default</th>
                    <th className="py-3 px-4">Penerima</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {loadingComponents ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-slate-500"
                      >
                        Memuat data komponen...
                      </td>
                    </tr>
                  ) : components.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-slate-500"
                      >
                        Belum ada komponen tunjangan atau potongan.
                      </td>
                    </tr>
                  ) : (
                    components.map((comp) => (
                      <tr
                        key={comp.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 font-semibold text-slate-200">
                          {comp.name}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              comp.category === "ALLOWANCE"
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                                : "bg-rose-500/10 text-rose-400 border-rose-500/30"
                            }`}
                          >
                            {comp.category === "ALLOWANCE"
                              ? "Tunjangan"
                              : "Potongan"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center text-xs font-mono text-slate-400">
                          {comp.calc_type === "PERCENTAGE"
                            ? `Persentase (${PAYROLL_PERCENT_BASIS_LABEL[normalizePercentBasis(comp.basis_persen)]})`
                            : (PAYROLL_CALC_TYPE_LABEL[
                                comp.calc_type as PayrollCalcType
                              ] ?? comp.calc_type)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-200">
                          {comp.calc_type === "PERCENTAGE"
                            ? `${comp.default_value}%`
                            : IDR.format(comp.default_value)}
                          {comp.calc_type === "PER_JP" ? " / JP" : ""}
                          {comp.calc_type === "PER_HADIR" ? " / hari" : ""}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">
                          {labelAppliesTo(
                            comp.applies_to,
                            namaPersonil,
                            namaTugas,
                          )}
                        </td>
                        <td className="py-3 px-4 text-center space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftComp({
                                ...comp,
                                basis_persen: normalizePercentBasis(
                                  comp.basis_persen,
                                ),
                              });
                              setModalCompOpen(true);
                            }}
                            className="px-2 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-sky-400 rounded border border-slate-700"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteComponent(comp.id)}
                            className="px-2 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-rose-400 rounded border border-slate-700"
                          >
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modal Form Salary Config */}
        {modalSalaryOpen ? (
          <Modal
            title="Atur Rate Gaji Karyawan"
            titleId="modal-salary-config"
            onClose={() => setModalSalaryOpen(false)}
          >
            <form
              onSubmit={handleSaveSalary}
              className="space-y-4 text-sm text-slate-300"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  <span>Pilih Karyawan</span>
                  <PilihCari
                    value={draftSalary.id_karyawan}
                    onChange={(e) =>
                      setDraftSalary((prev) => ({
                        ...prev,
                        id_karyawan: e.target.value,
                      }))
                    }
                    // Rate unik per (karyawan, tanggal berlaku) dan kedua
                    // backend meng-upsert lewat kunci itu: mengganti salah
                    // satunya pada baris yang sudah ada selalu gagal (bentrok
                    // PK). Rate baru untuk tanggal lain = tambah rate baru.
                    disabled={Boolean(draftSalary.id)}
                    required
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  >
                    <option value="">-- Pilih Karyawan --</option>
                    {payrollPersonnel.map((emp) => (
                      <option
                        key={String(emp.id_unik)}
                        value={String(emp.id_unik)}
                      >
                        {String(emp.nama)} (
                        {emp.divisi ? String(emp.divisi) : "Divisi -"} |{" "}
                        {String(emp.id_unik)})
                      </option>
                    ))}
                  </PilihCari>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Rate Gaji Pokok (Rp / Jam)</span>
                    <input
                      type="number"
                      min={0}
                      value={draftSalary.rate_per_hour}
                      onChange={(e) =>
                        setDraftSalary((prev) => ({
                          ...prev,
                          rate_per_hour: Number(e.target.value),
                        }))
                      }
                      required
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-mono font-normal"
                    />
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Tarif Bawaan (Rp / JP)</span>
                    <input
                      type="number"
                      min={0}
                      value={draftSalary.rate_per_jp ?? 0}
                      onChange={(e) =>
                        setDraftSalary((prev) => ({
                          ...prev,
                          rate_per_jp: Number(e.target.value),
                        }))
                      }
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-mono font-normal"
                    />
                  </label>
                  <p className="mt-1 text-xs text-slate-500">
                    Honor per jam pelajaran yang dipakai bila mapel yang diajar
                    belum punya tarif sendiri. Nol berarti tidak dibayar per JP.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Status PTKP (Pajak)</span>
                    <select
                      value={draftSalary.ptkp_status}
                      onChange={(e) =>
                        setDraftSalary((prev) => ({
                          ...prev,
                          ptkp_status: e.target.value,
                        }))
                      }
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      <option value="TK/0">TK/0 (Lajang 0 Tanggungan)</option>
                      <option value="TK/1">TK/1 (Lajang 1 Tanggungan)</option>
                      <option value="TK/2">TK/2 (Lajang 2 Tanggungan)</option>
                      <option value="TK/3">TK/3 (Lajang 3 Tanggungan)</option>
                      <option value="K/0">K/0 (Kawin 0 Tanggungan)</option>
                      <option value="K/1">K/1 (Kawin 1 Tanggungan)</option>
                      <option value="K/2">K/2 (Kawin 2 Tanggungan)</option>
                      <option value="K/3">K/3 (Kawin 3 Tanggungan)</option>
                    </select>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  <span>Tanggal Berlaku Efektif</span>
                  <input
                    type="date"
                    value={draftSalary.effective_date}
                    onChange={(e) =>
                      setDraftSalary((prev) => ({
                        ...prev,
                        effective_date: e.target.value,
                      }))
                    }
                    disabled={Boolean(draftSalary.id)}
                    required
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal disabled:opacity-60"
                  />
                </label>
                {draftSalary.id ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Karyawan dan tanggal berlaku dikunci. Untuk tanggal lain,
                    tambahkan rate baru — rate lama tetap tersimpan sebagai
                    riwayat.
                  </p>
                ) : null}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setModalSalaryOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Rate"}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}

        {/* Modal Tambah Massal Rate Gaji */}
        {modalBulkSalaryOpen ? (
          <Modal
            title="Tambah Massal Rate Gaji Karyawan"
            titleId="modal-bulk-salary-config"
            onClose={() => setModalBulkSalaryOpen(false)}
          >
            <form
              onSubmit={handleSaveBulkSalary}
              className="space-y-4 text-sm text-slate-300"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-400 uppercase">
                  <span>Kelompok Target</span>
                  <select
                    value={bulkScope}
                    onChange={(e) => {
                      const next = e.target.value as
                        | "ALL"
                        | "PERSONIL"
                        | "DIVISI"
                        | "UNIT";
                      setBulkScope(next);
                      if (next === "PERSONIL") setBulkScopeValue("Guru");
                      if (next === "DIVISI")
                        setBulkScopeValue(divisiList[0] ?? "");
                      if (next === "UNIT") setBulkScopeValue(unitList[0] ?? "");
                    }}
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  >
                    <option value="ALL">Semua Personil Digaji</option>
                    <option value="PERSONIL">Menurut Jenis Personil</option>
                    {divisiList.length > 0 ? (
                      <option value="DIVISI">Menurut Divisi</option>
                    ) : null}
                    {unitList.length > 0 ? (
                      <option value="UNIT">Menurut Unit</option>
                    ) : null}
                  </select>
                </label>

                {bulkScope === "PERSONIL" ? (
                  <label className="block text-xs font-semibold text-slate-400 uppercase">
                    <span>Jenis Personil</span>
                    <select
                      value={bulkScopeValue}
                      onChange={(e) => setBulkScopeValue(e.target.value)}
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      <option value="Guru">Guru</option>
                      <option value="Pegawai">Pegawai / Staf</option>
                    </select>
                  </label>
                ) : bulkScope === "DIVISI" ? (
                  <label className="block text-xs font-semibold text-slate-400 uppercase">
                    <span>Pilih Divisi</span>
                    <select
                      value={bulkScopeValue}
                      onChange={(e) => setBulkScopeValue(e.target.value)}
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      {divisiList.map((div) => (
                        <option key={div} value={div}>
                          {div}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : bulkScope === "UNIT" ? (
                  <label className="block text-xs font-semibold text-slate-400 uppercase">
                    <span>Pilih Unit</span>
                    <select
                      value={bulkScopeValue}
                      onChange={(e) => setBulkScopeValue(e.target.value)}
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      {unitList.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>

              <div className="rounded-xl border border-slate-700 bg-slate-950/60 px-3.5 py-2.5 text-xs text-slate-300">
                Cocok dengan filter:{" "}
                <strong className="text-sky-400">
                  {bulkMatchedPersonnel.length} personil
                </strong>{" "}
                ({bulkUnsetCount} belum punya rate,{" "}
                {bulkMatchedPersonnel.length - bulkUnsetCount} sudah punya
                rate). Akan diterapkan ke{" "}
                <strong className="text-emerald-400">
                  {bulkTargetCount} personil
                </strong>
                .
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={bulkOnlyUnset}
                  onChange={(e) => setBulkOnlyUnset(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-sky-600"
                />
                <span>
                  Hanya terapkan ke personil yang belum punya rate
                  <span className="block text-slate-500">
                    Hilangkan centang bila ingin menimpa rate yang sudah ada
                    pada tanggal efektif yang sama atau menambahkan tanggal
                    berlaku baru untuk semuanya.
                  </span>
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-400 uppercase">
                  <span>Rate Gaji Pokok (Rp / Jam)</span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={bulkRateHour}
                    onChange={(e) => setBulkRateHour(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-mono font-normal"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-400 uppercase">
                  <span>Tarif Bawaan (Rp / JP)</span>
                  <input
                    type="number"
                    min={0}
                    value={bulkRateJp}
                    onChange={(e) => setBulkRateJp(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-mono font-normal"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-400 uppercase">
                  <span>Status PTKP</span>
                  <select
                    value={bulkPtkp}
                    onChange={(e) => setBulkPtkp(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  >
                    <option value="TK/0">TK/0 (Lajang 0 Tanggungan)</option>
                    <option value="TK/1">TK/1 (Lajang 1 Tanggungan)</option>
                    <option value="TK/2">TK/2 (Lajang 2 Tanggungan)</option>
                    <option value="TK/3">TK/3 (Lajang 3 Tanggungan)</option>
                    <option value="K/0">K/0 (Kawin 0 Tanggungan)</option>
                    <option value="K/1">K/1 (Kawin 1 Tanggungan)</option>
                    <option value="K/2">K/2 (Kawin 2 Tanggungan)</option>
                    <option value="K/3">K/3 (Kawin 3 Tanggungan)</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-400 uppercase">
                  <span>Tanggal Berlaku Efektif</span>
                  <input
                    type="date"
                    required
                    value={bulkEffectiveDate}
                    onChange={(e) => setBulkEffectiveDate(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setModalBulkSalaryOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingBulk || bulkTargetCount === 0}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {savingBulk
                    ? "Menyimpan..."
                    : `Terapkan ke ${bulkTargetCount} Personil`}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}

        {/* Modal Form Component */}
        {modalCompOpen ? (
          <Modal
            title="Pengaturan Komponen Payroll"
            titleId="modal-component-config"
            onClose={() => setModalCompOpen(false)}
          >
            <form
              onSubmit={handleSaveComponent}
              className="space-y-4 text-sm text-slate-300"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  <span>Nama Komponen</span>
                  <input
                    type="text"
                    placeholder="Misal: Tunjangan Jabatan, Iuran Koperasi..."
                    value={draftComp.name}
                    onChange={(e) =>
                      setDraftComp((prev) => ({
                        ...prev,
                        name: e.target.value,
                      }))
                    }
                    required
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Kategori</span>
                    <select
                      value={draftComp.category}
                      onChange={(e) =>
                        setDraftComp((prev) => ({
                          ...prev,
                          category: e.target.value as "ALLOWANCE" | "DEDUCTION",
                        }))
                      }
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      <option value="ALLOWANCE">
                        Tunjangan (Penambah Gaji)
                      </option>
                      <option value="DEDUCTION">
                        Potongan (Pengurang Gaji)
                      </option>
                    </select>
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Tipe Kalkulasi</span>
                    <select
                      value={draftComp.calc_type}
                      onChange={(e) =>
                        setDraftComp((prev) => ({
                          ...prev,
                          calc_type: e.target.value as PayrollCalcType,
                        }))
                      }
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      {PAYROLL_CALC_TYPES.map((calcType) => (
                        <option key={calcType} value={calcType}>
                          {PAYROLL_CALC_TYPE_LABEL[calcType]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {draftComp.calc_type === "PERCENTAGE" ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                    <span>Basis Persentase</span>
                    <select
                      value={normalizePercentBasis(draftComp.basis_persen)}
                      onChange={(e) =>
                        setDraftComp((prev) => ({
                          ...prev,
                          basis_persen: e.target.value as PayrollPercentBase,
                        }))
                      }
                      className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                    >
                      {PAYROLL_PERCENT_BASES.map((basis) => (
                        <option key={basis} value={basis}>
                          {PAYROLL_PERCENT_BASIS_LABEL[basis]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="mt-1 text-xs text-slate-500">
                    Pilih <strong>Penghasilan Kotor (Bruto)</strong> agar
                    persentase tetap menghitung dari lembur, honor JP, dan
                    tunjangan meskipun gaji pokok reguler Rp 0.
                  </p>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  <span>Berlaku Untuk</span>
                  <select
                    value={draftComp.applies_to ?? APPLIES_TO_ALL}
                    onChange={(e) =>
                      setDraftComp((prev) => ({
                        ...prev,
                        applies_to: e.target.value,
                      }))
                    }
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-normal"
                  >
                    <option value={APPLIES_TO_ALL}>
                      Semua Personil Digaji
                    </option>
                    <optgroup label="Kelompok">
                      <option value="PERSONIL:Guru">Semua Guru</option>
                      <option value="PERSONIL:Pegawai">
                        Semua Karyawan (non-guru)
                      </option>
                      {TEACHER_EMPLOYMENT_STATUSES.map((status) => (
                        <option key={status} value={`STATUS:${status}`}>
                          Berstatus {status}
                        </option>
                      ))}
                      {divisiList.map((divisi) => (
                        <option key={divisi} value={`DIVISI:${divisi}`}>
                          Divisi {divisi}
                        </option>
                      ))}
                    </optgroup>
                    {jenisTugas.length > 0 ? (
                      <optgroup label="Tugas tambahan">
                        {jenisTugas
                          .filter(
                            (j) =>
                              j.is_aktif === 1 ||
                              draftComp.applies_to === `TUGAS:${j.id_jenis}`,
                          )
                          .map((j) => (
                            <option
                              key={j.id_jenis}
                              value={`TUGAS:${j.id_jenis}`}
                            >
                              Tugas {j.nama}
                            </option>
                          ))}
                      </optgroup>
                    ) : null}
                    <optgroup label="Perorangan">
                      {payrollPersonnel.map((emp) => (
                        <option
                          key={String(emp.id_unik)}
                          value={String(emp.id_unik)}
                        >
                          {String(emp.nama)} (
                          {emp.divisi ? String(emp.divisi) : "Divisi -"})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  Kelompok dinilai saat payroll dihitung, jadi guru yang baru
                  masuk ikut terhitung tanpa komponennya disunting lagi. Pilih
                  perorangan untuk tunjangan yang memang milik satu orang,
                  misalnya gaji pokok tetap seorang guru. Tunjangan jabatan
                  seperti wali kelas memakai kelompok Tugas tambahan. Siswa
                  tidak pernah menerima komponen payroll.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  <span>Nilai Nominal / Persentase</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={draftComp.default_value}
                    onChange={(e) =>
                      setDraftComp((prev) => ({
                        ...prev,
                        default_value: Number(e.target.value),
                      }))
                    }
                    required
                    className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 font-mono font-normal"
                  />
                </label>
              </div>

              {draftComp.category === "ALLOWANCE" && (
                <label className="flex items-start gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={draftComp.dasar_bpjs === 1}
                    onChange={(e) =>
                      setDraftComp((prev) => ({
                        ...prev,
                        dasar_bpjs: e.target.checked ? 1 : 0,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 accent-sky-600"
                  />
                  <span>
                    Tunjangan tetap (ikut dasar BPJS)
                    <span className="block text-xs text-slate-500">
                      Centang untuk tunjangan yang dibayar tetap setiap bulan,
                      misalnya tunjangan jabatan. Honor JP dan uang hadir jangan
                      dicentang.
                    </span>
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setModalCompOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Komponen"}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}
      </div>

      {dialogKonfirmasi}
    </AppShell>
  );
}
