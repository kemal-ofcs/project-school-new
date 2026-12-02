"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import {
  CONFIG_INPUT_CLASS,
  CONFIG_LABEL_CLASS,
  ConfigEmptyState,
  ConfigFormModal,
  ConfigRowActions,
  ConfigSkeletonList,
  ConfirmDeleteModal,
  FROZEN_RUN_NOTE,
  IDR,
  PayrollConfigHeader,
  todayLocal,
} from "@/components/payroll/ConfigShared";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import { hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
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
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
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

/*
 * Konfigurasi penggajian untuk Mobile — padanan
 * `web-desktop/src/app/payroll/config/page.tsx`: rate gaji per jam tiap
 * karyawan dan komponen tunjangan/potongan, plus pintu ke tiga sub-halaman
 * aturan (lembur, PPh 21, BPJS).
 *
 * Penyimpanannya memakai command `desktop_*` dari modul `payroll_admin`
 * (SALINAN modul Desktop), yang menuntut `payroll.config.manage` — izin yang
 * sama dipakai gerbang halaman ini.
 */

const PTKP_OPTIONS = [
  { value: "TK/0", label: "TK/0 (Lajang 0 Tanggungan)" },
  { value: "TK/1", label: "TK/1 (Lajang 1 Tanggungan)" },
  { value: "TK/2", label: "TK/2 (Lajang 2 Tanggungan)" },
  { value: "TK/3", label: "TK/3 (Lajang 3 Tanggungan)" },
  { value: "K/0", label: "K/0 (Kawin 0 Tanggungan)" },
  { value: "K/1", label: "K/1 (Kawin 1 Tanggungan)" },
  { value: "K/2", label: "K/2 (Kawin 2 Tanggungan)" },
  { value: "K/3", label: "K/3 (Kawin 3 Tanggungan)" },
];

const RULE_LINKS = [
  {
    href: "/payroll/config/overtime-rules",
    title: "Jenjang Lembur PP 35/2021",
    subtitle: "Pengali Hari Kerja vs Hari Libur",
  },
  {
    href: "/payroll/config/jp-rates",
    title: "Tarif Honor per Jam Pelajaran",
    subtitle: "Tarif per mapel, dan tarif khusus per guru",
  },
  {
    href: "/payroll/config/tax-rules",
    title: "PPh 21 (TER & Pasal 17)",
    subtitle: "Tarif Efektif PMK 168/2023 & UU HPP",
  },
  {
    href: "/payroll/config/bpjs-rules",
    title: "Aturan Iuran BPJS",
    subtitle: "JHT, JP, JKK, JKM, BPJS Kesehatan",
  },
];

interface SalaryDraft {
  id: string;
  id_karyawan: string;
  rate: string;
  /** Tarif bawaan per jam pelajaran; nol berarti tidak dibayar per JP. */
  rateJp: string;
  ptkp_status: string;
  effective_date: string;
}

interface ComponentDraft {
  id: string;
  name: string;
  category: "ALLOWANCE" | "DEDUCTION";
  calc_type: PayrollCalcType;
  basis_persen: PayrollPercentBase;
  value: string;
  applies_to: string;
  is_active: number;
  /** 1 = tunjangan tetap, ikut dasar BPJS (v67). */
  dasar_bpjs: number;
}

interface BulkSalaryDraft {
  scope: "ALL" | "PERSONIL" | "DIVISI" | "UNIT";
  scopeValue: string;
  rate: string;
  rateJp: string;
  ptkp_status: string;
  effective_date: string;
  onlyUnset: boolean;
}

type DeleteTarget =
  | { kind: "salary"; id: string; label: string }
  | { kind: "component"; id: string; label: string };

export default function MobilePayrollConfigPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "payroll.config.manage");

  const [activeTab, setActiveTab] = useState<"salary" | "components">("salary");
  const [salaryConfigs, setSalaryConfigs] = useState<SalaryConfigRow[]>([]);
  const [components, setComponents] = useState<PayrollComponentRow[]>([]);
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [salaryDraft, setSalaryDraft] = useState<SalaryDraft | null>(null);
  const [bulkDraft, setBulkDraft] = useState<BulkSalaryDraft | null>(null);
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [componentDraft, setComponentDraft] = useState<ComponentDraft | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    // Sama seperti Web: tanpa izin kelola, kembali ke dashboard Payroll.
    if (!hasPermission(user, "payroll.config.manage")) {
      router.replace("/payroll");
    }
  }, [authLoading, isAuthenticated, user, router]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [configs, comps, empList] = await Promise.all([
        getSalaryConfigs(),
        getPayrollComponents(),
        getDaftarKaryawan(),
      ]);
      setSalaryConfigs(configs);
      setComponents(comps);
      setEmployees(empList);
    } catch (err) {
      if (!silent) {
        setFeedback({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Gagal memuat konfigurasi penggajian.",
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && canManage) void loadData();
  }, [isAuthenticated, canManage, loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadData(true);
    });
  }, [loadData]);

  // Siswa tinggal di `master_data` yang sama dengan guru dan karyawan, dan
  // daftar personil mengambil tabel itu apa adanya. Tanpa saringan ini, daftar
  // penerima gaji dan penerima tunjangan memuat seluruh siswa sekolah.
  const payrollPersonnel = useMemo(
    () => employees.filter((emp) => !isStudentPersonnel(emp.jenis_personil)),
    [employees],
  );

  // Divisi diambil dari data personil yang ada, bukan daftar tetap: nama divisi
  // memang ditulis sekolahnya sendiri.
  const divisiList = useMemo(
    () =>
      Array.from(
        new Set(
          payrollPersonnel
            .map((emp) => String(emp.divisi ?? "").trim())
            .filter((divisi) => divisi !== ""),
        ),
      ).sort(),
    [payrollPersonnel],
  );

  const unitList = useMemo(
    () =>
      Array.from(
        new Set(
          payrollPersonnel
            .map((emp) => String(emp.unit ?? "").trim())
            .filter((unit) => unit !== ""),
        ),
      ).sort(),
    [payrollPersonnel],
  );

  const configuredEmployeeIds = useMemo(
    () => new Set(salaryConfigs.map((cfg) => cfg.id_karyawan)),
    [salaryConfigs],
  );

  const bulkMatchedPersonnel = useMemo(() => {
    if (!bulkDraft) return [];
    return payrollPersonnel.filter((emp) => {
      if (bulkDraft.scope === "ALL") return true;
      if (bulkDraft.scope === "PERSONIL") {
        const role = String(emp.jenis_personil ?? "")
          .trim()
          .toUpperCase();
        if (bulkDraft.scopeValue === "Guru") return role === "GURU";
        return role !== "GURU" && role !== "SISWA";
      }
      if (bulkDraft.scope === "DIVISI") {
        return String(emp.divisi ?? "").trim() === bulkDraft.scopeValue;
      }
      return String(emp.unit ?? "").trim() === bulkDraft.scopeValue;
    });
  }, [bulkDraft, payrollPersonnel]);

  const bulkUnsetCount = useMemo(
    () =>
      bulkMatchedPersonnel.filter(
        (emp) => !configuredEmployeeIds.has(String(emp.id_unik)),
      ).length,
    [bulkMatchedPersonnel, configuredEmployeeIds],
  );

  const bulkTargetCount = bulkDraft?.onlyUnset
    ? bulkUnsetCount
    : bulkMatchedPersonnel.length;

  // Sasaran `TUGAS:` (Q-29). Tanpa izin lihat pegawai daftarnya kosong.
  const [jenisTugas, setJenisTugas] = useState<JenisTugas[]>([]);
  useEffect(() => {
    if (authLoading || !isAuthenticated || !canManage) return;
    muatOrgKepegawaian()
      .then((org) => setJenisTugas(org.jenis_tugas))
      .catch(() => setJenisTugas([]));
  }, [authLoading, isAuthenticated, canManage]);

  const employeeNames = useMemo(() => {
    const map = new Map<string, { nama: string; divisi: string }>();
    for (const emp of payrollPersonnel) {
      map.set(String(emp.id_unik), {
        nama: String(emp.nama ?? ""),
        divisi: emp.divisi ? String(emp.divisi) : "",
      });
    }
    return map;
  }, [payrollPersonnel]);

  const today = todayLocal();

  const filteredConfigs = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return salaryConfigs;
    return salaryConfigs.filter((cfg) => {
      const nama = employeeNames.get(cfg.id_karyawan)?.nama ?? "";
      return (
        nama.toLowerCase().includes(keyword) ||
        cfg.id_karyawan.toLowerCase().includes(keyword)
      );
    });
  }, [salaryConfigs, search, employeeNames]);

  const pickerEmployees = useMemo(() => {
    const keyword = employeeFilter.trim().toLowerCase();
    if (!keyword) return payrollPersonnel;
    return payrollPersonnel.filter(
      (emp) =>
        String(emp.nama ?? "")
          .toLowerCase()
          .includes(keyword) ||
        String(emp.id_unik ?? "")
          .toLowerCase()
          .includes(keyword),
    );
  }, [payrollPersonnel, employeeFilter]);

  const openNewSalary = () => {
    triggerHaptic("light");
    setFormError(null);
    setEmployeeFilter("");
    setSalaryDraft({
      id: "",
      id_karyawan: "",
      rate: "25000",
      rateJp: "0",
      ptkp_status: "TK/0",
      effective_date: today,
    });
  };

  const openBulkSalary = () => {
    triggerHaptic("light");
    setFormError(null);
    setBulkDraft({
      scope: "ALL",
      scopeValue: "",
      rate: "25000",
      rateJp: "0",
      ptkp_status: "TK/0",
      effective_date: today,
      onlyUnset: true,
    });
  };

  const submitBulkSalary = async () => {
    if (!bulkDraft || isSubmittingRef.current) return;
    const rate = Number(bulkDraft.rate);
    if (!Number.isInteger(rate) || rate < 0) {
      setFormError("Rate per jam harus bilangan bulat, minimal 0.");
      return;
    }
    const rateJp = Number(bulkDraft.rateJp || 0);
    if (!Number.isInteger(rateJp) || rateJp < 0) {
      setFormError("Tarif per jam pelajaran harus bilangan bulat, minimal 0.");
      return;
    }
    if (!bulkDraft.effective_date) {
      setFormError("Tanggal berlaku wajib diisi.");
      return;
    }
    const targetIds = bulkMatchedPersonnel.map((emp) => String(emp.id_unik));
    if (targetIds.length === 0 || bulkTargetCount === 0) {
      setFormError("Tidak ada personil yang memenuhi kriteria simpan massal.");
      return;
    }
    isSubmittingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      const hasil = await saveSalaryConfigsBulk({
        id_karyawan_list: targetIds,
        rate_per_hour: rate,
        rate_per_jp: rateJp,
        ptkp_status: bulkDraft.ptkp_status,
        effective_date: bulkDraft.effective_date,
        overwrite_existing: !bulkDraft.onlyUnset,
      });
      triggerHaptic("success");
      setBulkDraft(null);
      setFeedback({
        type: "success",
        message: `Berhasil menyimpan rate untuk ${hasil.saved} personil${hasil.skipped > 0 ? ` (${hasil.skipped} dilewati karena sudah punya rate)` : ""}.`,
      });
      await loadData(true);
    } catch (err) {
      triggerHaptic("error");
      setFormError(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan rate gaji massal.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const openEditSalary = (cfg: SalaryConfigRow) => {
    setFormError(null);
    setEmployeeFilter("");
    setSalaryDraft({
      id: cfg.id,
      id_karyawan: cfg.id_karyawan,
      rate: String(cfg.rate_per_hour),
      rateJp: String(cfg.rate_per_jp ?? 0),
      ptkp_status: cfg.ptkp_status || "TK/0",
      effective_date: cfg.effective_date,
    });
  };

  const submitSalary = async () => {
    if (!salaryDraft || isSubmittingRef.current) return;
    const rate = Number(salaryDraft.rate);
    if (!salaryDraft.id_karyawan) {
      setFormError("Pilih karyawan terlebih dahulu.");
      return;
    }
    // Rust menyimpan `rate_per_hour` sebagai i64: angka pecahan akan ditolak
    // saat deserialisasi dengan pesan yang tidak bisa dipahami pengguna.
    if (!Number.isInteger(rate) || rate < 0) {
      setFormError("Rate per jam harus bilangan bulat, minimal 0.");
      return;
    }
    const rateJp = Number(salaryDraft.rateJp || 0);
    if (!Number.isInteger(rateJp) || rateJp < 0) {
      setFormError("Tarif per jam pelajaran harus bilangan bulat, minimal 0.");
      return;
    }
    if (!salaryDraft.effective_date) {
      setFormError("Tanggal berlaku wajib diisi.");
      return;
    }
    // Rate unik per (karyawan, tanggal berlaku). Backend menimpa baris lama
    // lewat ON CONFLICT tetapi tetap mengantrekan sinkronisasi dengan id BARU,
    // sehingga cloud dan perangkat bisa memegang id berbeda untuk rate yang
    // sama. Memakai ulang id baris yang sudah ada menghindari itu.
    const existing = salaryDraft.id
      ? null
      : salaryConfigs.find(
          (cfg) =>
            cfg.id_karyawan === salaryDraft.id_karyawan &&
            cfg.effective_date === salaryDraft.effective_date,
        );
    isSubmittingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await saveSalaryConfig({
        id: existing?.id ?? salaryDraft.id,
        id_karyawan: salaryDraft.id_karyawan,
        rate_per_hour: rate,
        rate_per_jp: rateJp,
        ptkp_status: salaryDraft.ptkp_status,
        effective_date: salaryDraft.effective_date,
      });
      triggerHaptic("success");
      setSalaryDraft(null);
      setFeedback({
        type: "success",
        message: existing
          ? "Rate pada tanggal berlaku yang sama sudah ada dan telah diperbarui."
          : "Rate gaji karyawan berhasil disimpan.",
      });
      await loadData(true);
    } catch (err) {
      triggerHaptic("error");
      setFormError(
        err instanceof Error ? err.message : "Gagal menyimpan rate gaji.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const openNewComponent = () => {
    triggerHaptic("light");
    setFormError(null);
    setComponentDraft({
      id: "",
      name: "",
      category: "ALLOWANCE",
      calc_type: "FIXED",
      basis_persen: "BASIC",
      value: "0",
      applies_to: "ALL",
      is_active: 1,
      dasar_bpjs: 0,
    });
  };

  const openEditComponent = (comp: PayrollComponentRow) => {
    setFormError(null);
    setComponentDraft({
      id: comp.id,
      name: comp.name,
      category: comp.category,
      calc_type: comp.calc_type,
      basis_persen: normalizePercentBasis(comp.basis_persen),
      value: String(comp.default_value),
      applies_to: comp.applies_to || "ALL",
      is_active: comp.is_active,
      dasar_bpjs: Number(comp.dasar_bpjs ?? 0),
    });
  };

  const submitComponent = async () => {
    if (!componentDraft || isSubmittingRef.current) return;
    const name = componentDraft.name.trim();
    const value = Number(componentDraft.value);
    if (!name) {
      setFormError("Nama komponen wajib diisi.");
      return;
    }
    if (
      componentDraft.value.trim() === "" ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      setFormError("Nilai komponen harus angka 0 atau lebih.");
      return;
    }
    if (componentDraft.calc_type === "PERCENTAGE" && value > 100) {
      setFormError("Persentase tidak boleh melebihi 100%.");
      return;
    }
    isSubmittingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await savePayrollComponent({
        id: componentDraft.id,
        name,
        category: componentDraft.category,
        calc_type: componentDraft.calc_type,
        basis_persen:
          componentDraft.calc_type === "PERCENTAGE"
            ? componentDraft.basis_persen
            : "BASIC",
        default_value: value,
        applies_to: componentDraft.applies_to,
        is_active: componentDraft.is_active,
        dasar_bpjs:
          componentDraft.category === "ALLOWANCE"
            ? componentDraft.dasar_bpjs
            : 0,
      });
      triggerHaptic("success");
      setComponentDraft(null);
      setFeedback({
        type: "success",
        message: "Komponen payroll berhasil disimpan.",
      });
      await loadData(true);
    } catch (err) {
      triggerHaptic("error");
      setFormError(
        err instanceof Error ? err.message : "Gagal menyimpan komponen.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      if (deleteTarget.kind === "salary") {
        await deleteSalaryConfig(deleteTarget.id);
      } else {
        await deletePayrollComponent(deleteTarget.id);
      }
      triggerHaptic("success");
      setFeedback({
        type: "success",
        message: `${deleteTarget.label} berhasil dihapus.`,
      });
      await loadData(true);
    } catch (err) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Gagal menghapus data.",
      });
    } finally {
      setDeleteTarget(null);
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  if (authLoading || !isAuthenticated || !canManage) {
    return <div className="min-h-dvh bg-slate-950" />;
  }

  const isEditingSalary = Boolean(salaryDraft?.id);

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4 text-slate-100">
        <PayrollConfigHeader
          title="Konfigurasi Penggajian"
          subtitle="Rate gaji per jam, komponen, dan aturan tarif"
          backHref="/payroll"
          backLabel="Kembali ke Payroll"
          loading={loading}
          onReload={() => void loadData()}
        />

        {feedback ? (
          <FeedbackBanner
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        <nav aria-label="Aturan tarif payroll" className="flex flex-col gap-2">
          {RULE_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => triggerHaptic("light")}
              className="flex min-h-14 items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 transition active:scale-[0.98]"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold text-slate-100">
                  {link.title}
                </span>
                <span className="block truncate text-[10px] text-slate-500">
                  {link.subtitle}
                </span>
              </span>
              <Icon
                name="chevron-right"
                className="size-4 shrink-0 text-slate-500"
              />
            </Link>
          ))}
        </nav>

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-slate-900/60 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("salary")}
            className={`min-h-10 rounded-xl text-xs font-bold transition ${
              activeTab === "salary"
                ? "bg-sky-700 text-on-accent"
                : "text-slate-400 hover:bg-white/5"
            }`}
          >
            Rate Gaji ({salaryConfigs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("components")}
            className={`min-h-10 rounded-xl text-xs font-bold transition ${
              activeTab === "components"
                ? "bg-sky-700 text-on-accent"
                : "text-slate-400 hover:bg-white/5"
            }`}
          >
            Komponen ({components.length})
          </button>
        </div>

        {activeTab === "salary" ? (
          <div className="flex flex-col gap-3">
            <div className="flex gap-2">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama / ID karyawan"
                aria-label="Cari rate gaji berdasarkan nama atau ID karyawan"
                className={CONFIG_INPUT_CLASS}
              />
              <button
                type="button"
                onClick={openBulkSalary}
                aria-label="Tambah rate gaji secara massal"
                className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/25 active:scale-95"
              >
                <Icon name="users" className="size-4" />
                Massal
              </button>
              <button
                type="button"
                onClick={openNewSalary}
                aria-label="Atur rate gaji karyawan"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-sky-700 text-on-accent shadow-lg transition hover:bg-sky-600 active:scale-95"
              >
                <Icon name="plus" className="size-5" />
              </button>
            </div>

            {loading ? (
              <ConfigSkeletonList />
            ) : filteredConfigs.length === 0 ? (
              <ConfigEmptyState>
                {search
                  ? "Tidak ada rate gaji yang cocok dengan pencarian."
                  : "Belum ada rate gaji karyawan yang diatur."}
              </ConfigEmptyState>
            ) : (
              <ul className="flex flex-col gap-2">
                {filteredConfigs.map((cfg) => {
                  const emp = employeeNames.get(cfg.id_karyawan);
                  const label = emp?.nama || cfg.id_karyawan;
                  return (
                    <li
                      key={cfg.id}
                      className="rounded-2xl border border-white/10 bg-slate-900/80 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">
                            {label}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {cfg.id_karyawan}
                            {emp?.divisi ? ` · ${emp.divisi}` : ""}
                          </p>
                        </div>
                        <p className="shrink-0 font-mono text-sm font-black text-sky-300">
                          {IDR.format(cfg.rate_per_hour)}
                          <span className="text-[10px] font-semibold text-slate-500">
                            /jam
                          </span>
                        </p>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono font-bold text-indigo-300">
                          {cfg.rate_per_jp > 0
                            ? `${IDR.format(cfg.rate_per_jp)}/JP`
                            : "Rate / JP: -"}
                        </span>
                        <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 font-bold text-slate-300">
                          PTKP {cfg.ptkp_status || "-"}
                        </span>
                        <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 font-mono text-slate-400">
                          Berlaku {cfg.effective_date}
                        </span>
                        {cfg.effective_date > today ? (
                          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-bold text-amber-300">
                            Mendatang
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <p className="truncate text-[10px] text-slate-500">
                          Diatur {cfg.created_by || "-"}
                        </p>
                        <ConfigRowActions
                          deleteLabel={`Hapus rate gaji ${label}`}
                          onEdit={() => openEditSalary(cfg)}
                          onDelete={() =>
                            setDeleteTarget({
                              kind: "salary",
                              id: cfg.id,
                              label: `Rate gaji ${label} (berlaku ${cfg.effective_date})`,
                            })
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] leading-4 text-slate-500">
                Tunjangan &amp; potongan tambahan per periode payroll.
              </p>
              <button
                type="button"
                onClick={openNewComponent}
                className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-sky-700 px-3 text-xs font-black text-on-accent shadow-lg transition hover:bg-sky-600 active:scale-95"
              >
                <Icon name="plus" className="size-4" />
                Tambah
              </button>
            </div>

            {loading ? (
              <ConfigSkeletonList />
            ) : components.length === 0 ? (
              <ConfigEmptyState>
                Belum ada komponen tunjangan atau potongan.
              </ConfigEmptyState>
            ) : (
              <ul className="flex flex-col gap-2">
                {components.map((comp) => {
                  const isAllowance = comp.category === "ALLOWANCE";
                  const recipient = labelAppliesTo(
                    comp.applies_to,
                    (id) => employeeNames.get(id)?.nama || id,
                    (id) =>
                      jenisTugas.find((j) => j.id_jenis === id)?.nama ?? id,
                  );
                  return (
                    <li
                      key={comp.id}
                      className="rounded-2xl border border-white/10 bg-slate-900/80 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">
                            {comp.name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {recipient}
                          </p>
                        </div>
                        <p
                          className={`shrink-0 font-mono text-sm font-black ${
                            isAllowance ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {isAllowance ? "+" : "−"}
                          {comp.calc_type === "PERCENTAGE"
                            ? `${comp.default_value}%`
                            : IDR.format(comp.default_value)}
                          {comp.calc_type === "PER_JP" ? " /JP" : ""}
                          {comp.calc_type === "PER_HADIR" ? " /hari" : ""}
                        </p>
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span
                            className={`rounded-md border px-2 py-0.5 font-bold ${
                              isAllowance
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                            }`}
                          >
                            {isAllowance ? "Tunjangan" : "Potongan"}
                          </span>
                          <span className="rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 text-slate-400">
                            {PAYROLL_CALC_TYPE_LABEL[
                              comp.calc_type as PayrollCalcType
                            ] ?? comp.calc_type}
                            {comp.calc_type === "PERCENTAGE"
                              ? ` (${normalizePercentBasis(comp.basis_persen) === "GROSS" ? "Bruto" : "Gaji Pokok"})`
                              : ""}
                          </span>
                          {comp.is_active === 0 ? (
                            <span className="rounded-md border border-white/15 bg-slate-500/15 px-2 py-0.5 font-bold text-slate-400">
                              Nonaktif
                            </span>
                          ) : null}
                        </div>
                        <ConfigRowActions
                          deleteLabel={`Hapus komponen ${comp.name}`}
                          onEdit={() => openEditComponent(comp)}
                          onDelete={() =>
                            setDeleteTarget({
                              kind: "component",
                              id: comp.id,
                              label: `Komponen "${comp.name}"`,
                            })
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      <ConfigFormModal
        isOpen={Boolean(salaryDraft)}
        title={isEditingSalary ? "Ubah Rate Gaji" : "Atur Rate Gaji Karyawan"}
        titleId="payroll-salary-config-title"
        error={formError}
        saving={saving}
        submitLabel="Simpan Rate"
        onDismissError={() => setFormError(null)}
        onClose={() => setSalaryDraft(null)}
        onSubmit={() => void submitSalary()}
      >
        {salaryDraft ? (
          <>
            {isEditingSalary ? (
              <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-500">Karyawan</p>
                <p className="text-sm font-bold text-white">
                  {employeeNames.get(salaryDraft.id_karyawan)?.nama ||
                    salaryDraft.id_karyawan}
                </p>
                <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
                  Karyawan dan tanggal berlaku dikunci. Untuk mengubah
                  tanggalnya, tambahkan rate baru — rate lama tetap tersimpan
                  sebagai riwayat.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="salary-employee-filter"
                  className="text-[11px] font-semibold text-slate-400"
                >
                  Karyawan
                </label>
                <input
                  id="salary-employee-filter"
                  type="search"
                  value={employeeFilter}
                  onChange={(event) => setEmployeeFilter(event.target.value)}
                  placeholder="Saring nama / ID..."
                  className={CONFIG_INPUT_CLASS}
                />
                <PilihCari
                  value={salaryDraft.id_karyawan}
                  onChange={(event) =>
                    setSalaryDraft((prev) =>
                      prev
                        ? { ...prev, id_karyawan: event.target.value }
                        : prev,
                    )
                  }
                  required
                  aria-label="Pilih karyawan"
                  className={CONFIG_INPUT_CLASS}
                >
                  <option value="">
                    -- Pilih karyawan ({pickerEmployees.length}) --
                  </option>
                  {pickerEmployees.map((emp) => (
                    <option
                      key={String(emp.id_unik)}
                      value={String(emp.id_unik)}
                    >
                      {String(emp.nama)} ·{" "}
                      {emp.divisi ? String(emp.divisi) : "Divisi -"}
                    </option>
                  ))}
                </PilihCari>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="salary-rate" className={CONFIG_LABEL_CLASS}>
                  Rate pokok (Rp/jam)
                </label>
                <input
                  id="salary-rate"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={salaryDraft.rate}
                  onChange={(event) =>
                    setSalaryDraft((prev) =>
                      prev ? { ...prev, rate: event.target.value } : prev,
                    )
                  }
                  required
                  className={`${CONFIG_INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label htmlFor="salary-rate-jp" className={CONFIG_LABEL_CLASS}>
                  Tarif bawaan (Rp/JP)
                </label>
                <input
                  id="salary-rate-jp"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={salaryDraft.rateJp}
                  onChange={(event) =>
                    setSalaryDraft((prev) =>
                      prev ? { ...prev, rateJp: event.target.value } : prev,
                    )
                  }
                  className={`${CONFIG_INPUT_CLASS} font-mono`}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Honor per jam pelajaran bila mapel yang diajar belum punya
                  tarif sendiri. Nol berarti tidak dibayar per JP.
                </p>
              </div>
              <div>
                <label htmlFor="salary-ptkp" className={CONFIG_LABEL_CLASS}>
                  Status PTKP
                </label>
                <select
                  id="salary-ptkp"
                  value={salaryDraft.ptkp_status}
                  onChange={(event) =>
                    setSalaryDraft((prev) =>
                      prev
                        ? { ...prev, ptkp_status: event.target.value }
                        : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  {PTKP_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="salary-effective-date"
                className={CONFIG_LABEL_CLASS}
              >
                Tanggal berlaku
              </label>
              <input
                id="salary-effective-date"
                type="date"
                value={salaryDraft.effective_date}
                onChange={(event) =>
                  setSalaryDraft((prev) =>
                    prev
                      ? { ...prev, effective_date: event.target.value }
                      : prev,
                  )
                }
                disabled={isEditingSalary}
                required
                className={`${CONFIG_INPUT_CLASS} font-mono`}
              />
            </div>
          </>
        ) : null}
      </ConfigFormModal>

      <ConfigFormModal
        isOpen={Boolean(componentDraft)}
        title={componentDraft?.id ? "Ubah Komponen" : "Tambah Komponen"}
        titleId="payroll-component-config-title"
        error={formError}
        saving={saving}
        submitLabel="Simpan Komponen"
        onDismissError={() => setFormError(null)}
        onClose={() => setComponentDraft(null)}
        onSubmit={() => void submitComponent()}
      >
        {componentDraft ? (
          <>
            <div>
              <label htmlFor="component-name" className={CONFIG_LABEL_CLASS}>
                Nama komponen
              </label>
              <input
                id="component-name"
                type="text"
                value={componentDraft.name}
                onChange={(event) =>
                  setComponentDraft((prev) =>
                    prev ? { ...prev, name: event.target.value } : prev,
                  )
                }
                placeholder="Misal: Tunjangan Jabatan"
                required
                className={CONFIG_INPUT_CLASS}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="component-category"
                  className={CONFIG_LABEL_CLASS}
                >
                  Kategori
                </label>
                <select
                  id="component-category"
                  value={componentDraft.category}
                  onChange={(event) =>
                    setComponentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            category: event.target.value as
                              | "ALLOWANCE"
                              | "DEDUCTION",
                          }
                        : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  <option value="ALLOWANCE">Tunjangan (+)</option>
                  <option value="DEDUCTION">Potongan (−)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="component-calc-type"
                  className={CONFIG_LABEL_CLASS}
                >
                  Tipe kalkulasi
                </label>
                <select
                  id="component-calc-type"
                  value={componentDraft.calc_type}
                  onChange={(event) =>
                    setComponentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            calc_type: event.target.value as PayrollCalcType,
                          }
                        : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  {PAYROLL_CALC_TYPES.map((calcType) => (
                    <option key={calcType} value={calcType}>
                      {PAYROLL_CALC_TYPE_LABEL[calcType]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="component-applies-to"
                className={CONFIG_LABEL_CLASS}
              >
                Berlaku untuk
              </label>
              <select
                id="component-applies-to"
                value={componentDraft.applies_to || APPLIES_TO_ALL}
                onChange={(event) =>
                  setComponentDraft((prev) =>
                    prev ? { ...prev, applies_to: event.target.value } : prev,
                  )
                }
                className={CONFIG_INPUT_CLASS}
              >
                <option value={APPLIES_TO_ALL}>Semua personil digaji</option>
                <optgroup label="Kelompok">
                  <option value="PERSONIL:Guru">Semua guru</option>
                  <option value="PERSONIL:Pegawai">
                    Semua karyawan (non-guru)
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
                          componentDraft?.applies_to === `TUGAS:${j.id_jenis}`,
                      )
                      .map((j) => (
                        <option key={j.id_jenis} value={`TUGAS:${j.id_jenis}`}>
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
                      {String(emp.nama)}
                      {emp.divisi ? ` (${String(emp.divisi)})` : ""}
                    </option>
                  ))}
                </optgroup>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Kelompok dinilai saat payroll dihitung, jadi guru yang baru
                masuk ikut terhitung tanpa disunting lagi. Pilih perorangan
                untuk tunjangan milik satu orang, misalnya tunjangan wali kelas.
                Siswa tidak pernah menerima komponen payroll.
              </p>
            </div>

            <div>
              <label htmlFor="component-value" className={CONFIG_LABEL_CLASS}>
                {componentDraft.calc_type === "PERCENTAGE"
                  ? "Persentase (%)"
                  : "Nominal (Rp)"}
              </label>
              <input
                id="component-value"
                type="number"
                inputMode="decimal"
                min={0}
                max={
                  componentDraft.calc_type === "PERCENTAGE" ? 100 : undefined
                }
                step="any"
                value={componentDraft.value}
                onChange={(event) =>
                  setComponentDraft((prev) =>
                    prev ? { ...prev, value: event.target.value } : prev,
                  )
                }
                required
                className={`${CONFIG_INPUT_CLASS} font-mono`}
              />
            </div>

            {componentDraft.calc_type === "PERCENTAGE" ? (
              <div>
                <label
                  htmlFor="component-basis-persen"
                  className={CONFIG_LABEL_CLASS}
                >
                  Dasar hitung persentase
                </label>
                <select
                  id="component-basis-persen"
                  value={componentDraft.basis_persen}
                  onChange={(event) =>
                    setComponentDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            basis_persen: normalizePercentBasis(
                              event.target.value,
                            ),
                          }
                        : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  {PAYROLL_PERCENT_BASES.map((basis) => (
                    <option key={basis} value={basis}>
                      {PAYROLL_PERCENT_BASIS_LABEL[basis]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Pilih &quot;Total Bruto&quot; jika persentase harus ikut
                  menghitung honor JP, lembur/hari libur, dan tunjangan.
                </p>
              </div>
            ) : null}

            {componentDraft.category === "ALLOWANCE" && (
              <label
                htmlFor="component-dasar-bpjs"
                className="flex min-h-11 items-start gap-2 text-xs text-slate-300"
              >
                <input
                  id="component-dasar-bpjs"
                  type="checkbox"
                  checked={componentDraft.dasar_bpjs === 1}
                  onChange={(event) =>
                    setComponentDraft((prev) =>
                      prev
                        ? { ...prev, dasar_bpjs: event.target.checked ? 1 : 0 }
                        : prev,
                    )
                  }
                  className="mt-0.5 h-5 w-5 accent-sky-500"
                />
                <span>
                  Tunjangan tetap (ikut dasar BPJS)
                  <span className="block text-[11px] text-slate-500">
                    Centang untuk tunjangan yang dibayar tetap setiap bulan.
                    Honor JP dan uang hadir jangan dicentang.
                  </span>
                </span>
              </label>
            )}
          </>
        ) : null}
      </ConfigFormModal>

      <ConfigFormModal
        isOpen={Boolean(bulkDraft)}
        title="Tambah Rate Gaji Massal"
        titleId="payroll-bulk-salary-title"
        error={formError}
        saving={saving}
        submitLabel={`Simpan (${bulkTargetCount})`}
        onDismissError={() => setFormError(null)}
        onClose={() => setBulkDraft(null)}
        onSubmit={() => void submitBulkSalary()}
      >
        {bulkDraft ? (
          <>
            <div>
              <label htmlFor="bulk-salary-scope" className={CONFIG_LABEL_CLASS}>
                Sasaran personil
              </label>
              <select
                id="bulk-salary-scope"
                value={bulkDraft.scope}
                onChange={(event) => {
                  const nextScope = event.target
                    .value as BulkSalaryDraft["scope"];
                  const nextVal =
                    nextScope === "PERSONIL"
                      ? "Pegawai"
                      : nextScope === "DIVISI"
                        ? (divisiList[0] ?? "")
                        : nextScope === "UNIT"
                          ? (unitList[0] ?? "")
                          : "";
                  setBulkDraft((prev) =>
                    prev
                      ? { ...prev, scope: nextScope, scopeValue: nextVal }
                      : prev,
                  );
                }}
                className={CONFIG_INPUT_CLASS}
              >
                <option value="ALL">Semua personil digaji (non-siswa)</option>
                <option value="PERSONIL">Menurut jenis personil</option>
                {divisiList.length > 0 ? (
                  <option value="DIVISI">Menurut divisi</option>
                ) : null}
                {unitList.length > 0 ? (
                  <option value="UNIT">Menurut unit</option>
                ) : null}
              </select>
            </div>

            {bulkDraft.scope !== "ALL" ? (
              <div>
                <label
                  htmlFor="bulk-salary-scope-val"
                  className={CONFIG_LABEL_CLASS}
                >
                  {bulkDraft.scope === "PERSONIL"
                    ? "Jenis personil"
                    : bulkDraft.scope === "DIVISI"
                      ? "Divisi"
                      : "Unit"}
                </label>
                <select
                  id="bulk-salary-scope-val"
                  value={bulkDraft.scopeValue}
                  onChange={(event) =>
                    setBulkDraft((prev) =>
                      prev ? { ...prev, scopeValue: event.target.value } : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  {bulkDraft.scope === "PERSONIL" ? (
                    <>
                      <option value="Pegawai">Semua Karyawan (Non-Guru)</option>
                      <option value="Guru">Semua Guru</option>
                    </>
                  ) : bulkDraft.scope === "DIVISI" ? (
                    divisiList.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))
                  ) : (
                    unitList.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="bulk-salary-rate"
                  className={CONFIG_LABEL_CLASS}
                >
                  Rate pokok (Rp/jam)
                </label>
                <input
                  id="bulk-salary-rate"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={bulkDraft.rate}
                  onChange={(event) =>
                    setBulkDraft((prev) =>
                      prev ? { ...prev, rate: event.target.value } : prev,
                    )
                  }
                  required
                  className={`${CONFIG_INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label
                  htmlFor="bulk-salary-rate-jp"
                  className={CONFIG_LABEL_CLASS}
                >
                  Tarif bawaan (Rp/JP)
                </label>
                <input
                  id="bulk-salary-rate-jp"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={bulkDraft.rateJp}
                  onChange={(event) =>
                    setBulkDraft((prev) =>
                      prev ? { ...prev, rateJp: event.target.value } : prev,
                    )
                  }
                  className={`${CONFIG_INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="bulk-salary-ptkp"
                  className={CONFIG_LABEL_CLASS}
                >
                  Status PTKP
                </label>
                <select
                  id="bulk-salary-ptkp"
                  value={bulkDraft.ptkp_status}
                  onChange={(event) =>
                    setBulkDraft((prev) =>
                      prev
                        ? { ...prev, ptkp_status: event.target.value }
                        : prev,
                    )
                  }
                  className={CONFIG_INPUT_CLASS}
                >
                  {PTKP_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="bulk-salary-date"
                  className={CONFIG_LABEL_CLASS}
                >
                  Tanggal berlaku
                </label>
                <input
                  id="bulk-salary-date"
                  type="date"
                  value={bulkDraft.effective_date}
                  onChange={(event) =>
                    setBulkDraft((prev) =>
                      prev
                        ? { ...prev, effective_date: event.target.value }
                        : prev,
                    )
                  }
                  required
                  className={`${CONFIG_INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <label
              htmlFor="bulk-salary-only-unset"
              className="flex min-h-11 items-start gap-2 text-xs text-slate-300"
            >
              <input
                id="bulk-salary-only-unset"
                type="checkbox"
                checked={bulkDraft.onlyUnset}
                onChange={(event) =>
                  setBulkDraft((prev) =>
                    prev ? { ...prev, onlyUnset: event.target.checked } : prev,
                  )
                }
                className="mt-0.5 h-5 w-5 accent-sky-500"
              />
              <span>
                Hanya personil yang belum punya rate
                <span className="block text-[11px] text-slate-500">
                  Rate khusus yang sudah diatur tidak tertimpa.
                </span>
              </span>
            </label>

            <div className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-3 text-[11px] text-sky-200">
              Cocok: <strong>{bulkMatchedPersonnel.length} personil</strong> ·
              Akan disimpan: <strong>{bulkTargetCount} personil</strong>
              {bulkDraft.onlyUnset &&
              bulkMatchedPersonnel.length > bulkUnsetCount
                ? ` (${bulkMatchedPersonnel.length - bulkUnsetCount} dilewati)`
                : ""}
              .
            </div>
          </>
        ) : null}
      </ConfigFormModal>

      <ConfirmDeleteModal
        label={deleteTarget?.label ?? null}
        note={FROZEN_RUN_NOTE}
        titleId="payroll-config-delete-title"
        busy={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </MobileAppShell>
  );
}
