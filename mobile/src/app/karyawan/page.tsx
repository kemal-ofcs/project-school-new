"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EmployeeBulkActions } from "@/components/karyawan/EmployeeBulkActions";
import { EmployeeCard } from "@/components/karyawan/EmployeeCard";
import { EmployeeDetailModal } from "@/components/karyawan/EmployeeDetailModal";
import { EmployeeFormModal } from "@/components/karyawan/EmployeeFormModal";
import { MobileAppShell } from "@/components/MobileAppShell";
import {
  jalankanBerurutan,
  ringkasHasil,
} from "@/components/operational/aturanPilihPersonil";
import {
  alihkanSatu,
  alihkanSemuaTampil,
  type KolomMassal,
  terapkanKolomMassal,
} from "@/components/personnel/aturanUbahMassal";
import {
  ChipFilterAktif,
  type FilterChipItem,
} from "@/components/personnel/ChipFilterAktif";
import {
  type TerapkanMassal,
  UbahMassal,
} from "@/components/personnel/UbahMassal";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { useAuth } from "@/lib/context/AuthContext";
import { getDaftarUnit } from "@/lib/gateways/academic";
import {
  getDaftarKaryawan,
  type KaryawanInput,
  toggleStatusKaryawan,
  updateKaryawan,
} from "@/lib/gateways/employee";
import { muatOrgKepegawaian, type OrgKepegawaian } from "@/lib/gateways/hris";
import { getDaftarShift } from "@/lib/gateways/shift";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import {
  draftKaryawanDariBaris,
  opsiFilterUnit,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";
import {
  firstValidationMessage,
  validateEmployeeDraft,
} from "@/lib/validations/stabilization";

type FilterStatus = "" | "Aktif" | "Nonaktif";
type FilterBackup = "" | "BACKUP" | "NORMAL";
type SortOrder = "terbaru" | "nama_asc" | "nama_desc";

/**
 * Halaman Master Karyawan Mobile.
 *
 * Dilindungi oleh dua lapis RBAC:
 * - Mengakses halaman: membutuhkan employees.view
 * - Tombol Tambah/Edit/Toggle: membutuhkan employees.manage
 *
 * Data dibaca langsung dari SQLite lokal (0ms response).
 * Reaktif terhadap event 'sppg:sync-completed' untuk pembaruan otomatis.
 */
export default function KaryawanPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const canView = canAccessArea(user, "karyawan");
  const canManage = hasPermission(user, "employees.manage");

  // ─── Data & Loading State ───────────────────────────────────────────────────
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);
  const [units, setUnits] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // ─── Filter & Pencarian ─────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("");
  const [filterBackup, setFilterBackup] = useState<FilterBackup>("");
  const [filterUnit, setFilterUnit] = useState<string>("");
  const [filterJenis, setFilterJenis] = useState<string>("");
  const [filterShift, setFilterShift] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortOrder>("terbaru");
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  // ─── Modal State ────────────────────────────────────────────────────────────
  const [detailEmployee, setDetailEmployee] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [formMode, setFormMode] = useState<"add" | "edit">("add");
  const [formInitialData, setFormInitialData] = useState<KaryawanInput | null>(
    null,
  );
  const [formOpen, setFormOpen] = useState(false);

  // ─── Busy Guard ─────────────────────────────────────────────────────────────
  const isSubmittingRef = useRef(false);
  const [terpilih, setTerpilih] = useState<string[]>([]);
  const [bulkEditing, setBulkEditing] = useState(false);

  // ─── Auth Guard ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  // ─── RBAC Guard ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (isHydrated && isAuthenticated && !canView) {
      router.replace("/dashboard");
    }
  }, [isHydrated, isAuthenticated, canView, router]);

  // ─── Load Data ───────────────────────────────────────────────────────────────
  const loadMaster = useCallback(async () => {
    try {
      const [shiftData, unitData] = await Promise.all([
        getDaftarShift(),
        getDaftarUnit(),
      ]);
      setShifts(shiftData);
      // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
      // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
      setUnits(unitData.filter((u) => Number(u.status_aktif) === 1));
    } catch {
      // Ditangani bersama saat data karyawan dimuat.
    }
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        if (!hasLoadedOnceRef.current) setLoading(true);
        else setIsRefreshing(true);
      }
      try {
        const empData = await getDaftarKaryawan({
          search: debouncedSearch || undefined,
          hanya_pegawai: true,
        });
        setEmployees(empData);
        hasLoadedOnceRef.current = true;
        setErrorMsg(null);
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Data karyawan gagal dimuat. Pastikan koneksi ke database aktif.",
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [debouncedSearch],
  );

  // Load awal saat hydrated & terautentikasi
  useEffect(() => {
    if (isHydrated && isAuthenticated && canView) {
      void loadMaster();
    }
  }, [isHydrated, isAuthenticated, canView, loadMaster]);

  useEffect(() => {
    if (isHydrated && isAuthenticated && canView) {
      void loadData();
    }
  }, [isHydrated, isAuthenticated, canView, loadData]);

  // Reaktivitas sinkronisasi real-time (Rule 4.16)
  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadMaster();
      void loadData(true);
    });
  }, [loadData, loadMaster]);

  const jenisOptions = useMemo(() => {
    const set = new Set<string>(["Pegawai", "Kontrak", "Magang", "Harian"]);
    for (const emp of employees) {
      const jenis = String(emp.jenis_personil ?? "").trim();
      if (jenis) set.add(jenis);
    }
    return Array.from(set);
  }, [employees]);

  // Filter klien non-status agar counter tab Semua/Aktif/Nonaktif selalu akurat.
  const employeesWithoutStatus = useMemo(() => {
    return employees.filter((emp) => {
      if (
        filterBackup &&
        String(emp.status_backup ?? "NORMAL") !== filterBackup
      ) {
        return false;
      }
      if (filterUnit) {
        const unitBaris = String(emp.unit || "").trim();
        if (
          filterUnit === TANPA_UNIT
            ? unitBaris !== ""
            : unitBaris !== filterUnit
        ) {
          return false;
        }
      }
      if (filterJenis) {
        const jenis = String(emp.jenis_personil || "Pegawai").trim();
        if (jenis.toLowerCase() !== filterJenis.toLowerCase()) {
          return false;
        }
      }
      if (filterShift && String(emp.id_shift ?? "") !== filterShift) {
        return false;
      }
      return true;
    });
  }, [employees, filterBackup, filterUnit, filterJenis, filterShift]);

  const tabCounts = useMemo(() => {
    let aktif = 0;
    let nonaktif = 0;
    for (const emp of employeesWithoutStatus) {
      if (String(emp.status_aktif ?? "Aktif") === "Aktif") aktif++;
      else nonaktif++;
    }
    return {
      semua: employeesWithoutStatus.length,
      aktif,
      nonaktif,
    };
  }, [employeesWithoutStatus]);

  const filteredEmployees = useMemo(() => {
    const rows = filterStatus
      ? employeesWithoutStatus.filter(
          (emp) => String(emp.status_aktif ?? "Aktif") === filterStatus,
        )
      : employeesWithoutStatus;
    if (sortBy === "nama_asc") {
      return [...rows].sort((a, b) =>
        String(a.nama ?? "").localeCompare(String(b.nama ?? ""), "id", {
          sensitivity: "base",
        }),
      );
    }
    if (sortBy === "nama_desc") {
      return [...rows].sort((a, b) =>
        String(b.nama ?? "").localeCompare(String(a.nama ?? ""), "id", {
          sensitivity: "base",
        }),
      );
    }
    return rows;
  }, [employeesWithoutStatus, filterStatus, sortBy]);

  // Kartu hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idKaryawanTampil = useMemo(
    () => filteredEmployees.map((emp) => String(emp.id_unik ?? "")),
    [filteredEmployees],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idKaryawanTampil);

  const unitOptions = useMemo(
    () => opsiFilterUnit(units, employees),
    [units, employees],
  );

  // ─── Handler: Toggle Status ─────────────────────────────────────────────────
  const handleToggleStatus = useCallback(
    async (idUnik: string, currentStatus: string) => {
      if (isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      const nextStatus: "Aktif" | "Nonaktif" =
        currentStatus === "Aktif" ? "Nonaktif" : "Aktif";
      try {
        await toggleStatusKaryawan(idUnik, nextStatus);
        setSuccessMsg(`Status karyawan berhasil diubah menjadi ${nextStatus}.`);
        triggerHaptic("success");
        await loadData(true);
        // Perbarui selectedEmployee jika modal detail masih terbuka
        setDetailEmployee((prev) =>
          prev && String(prev.id_unik) === idUnik
            ? { ...prev, status_aktif: nextStatus }
            : prev,
        );
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal mengubah status karyawan.",
        );
        triggerHaptic("error");
      } finally {
        isSubmittingRef.current = false;
      }
    },
    [loadData],
  );

  // ─── Handler: Buka Detail Modal ─────────────────────────────────────────────
  const handleOpenDetail = useCallback((emp: Record<string, unknown>) => {
    setDetailEmployee(emp);
    setDetailOpen(true);
  }, []);

  // ─── Handler: Buka Form Edit dari dalam modal detail ────────────────────────
  const handleEditRequest = useCallback(
    (emp: Record<string, unknown>) => {
      if (!canManage) return;
      const initData: KaryawanInput = draftKaryawanDariBaris(emp);
      setFormMode("edit");
      setFormInitialData(initData);
      setDetailOpen(false);
      setFormOpen(true);
    },
    [canManage],
  );

  // ─── Ubah massal ───────────────────────────────────────────────────────────
  // Bagian/jabatan dari master Kepegawaian (HRIS Fase 1a), bukan teks bebas.
  const [orgMaster, setOrgMaster] = useState<OrgKepegawaian | null>(null);
  useEffect(() => {
    muatOrgKepegawaian()
      .then(setOrgMaster)
      .catch(() => setOrgMaster(null));
  }, []);
  const kolomMassal = useMemo<KolomMassal[]>(
    () => [
      {
        key: "id_bagian",
        label: "Bagian",
        opsi: (orgMaster?.bagian ?? [])
          .filter((b) => b.is_aktif === 1)
          .map((b) => ({ value: b.id_bagian, label: b.nama })),
      },
      {
        key: "id_jabatan",
        label: "Jabatan",
        opsi: (orgMaster?.jabatan ?? [])
          .filter((j) => j.is_aktif === 1)
          .map((j) => ({ value: j.id_jabatan, label: j.nama })),
      },
      {
        key: "unit",
        label: "Unit",
        opsi: units.map((u) => ({
          value: String(u.nama_unit),
          label: String(u.nama_unit),
        })),
      },
      {
        key: "id_shift",
        label: "Shift",
        jenis: "angka",
        opsi: shifts.map((shift) => ({
          value: String(shift.id_shift),
          label: shiftLabel(shift),
        })),
      },
      {
        key: "status_aktif",
        label: "Status aktif",
        opsi: [
          { value: "Aktif", label: "Aktif" },
          { value: "Nonaktif", label: "Nonaktif" },
        ],
      },
      { key: "tanggal_mulai_aktif", label: "Mulai aktif", jenis: "tanggal" },
      {
        key: "tanggal_selesai_aktif",
        label: "Selesai aktif",
        jenis: "tanggal",
      },
    ],
    [units, shifts, orgMaster],
  );

  const namaKaryawan = (id: string) =>
    String(employees.find((emp) => String(emp.id_unik) === id)?.nama || id);

  const handleUbahMassal: TerapkanMassal = async (kolom, nilai, onProgres) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkEditing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const hasil = await jalankanBerurutan(
        terpilih,
        async (id) => {
          const emp = employees.find((row) => String(row.id_unik) === id);
          if (!emp) return { sukses: false, pesan: "tidak ada di daftar" };
          if (kolom.key === "status_aktif") {
            // Jalur yang sama dengan tombol Aktif/Nonaktif per karyawan.
            await toggleStatusKaryawan(id, nilai as "Aktif" | "Nonaktif");
            return { sukses: true, pesan: "" };
          }
          const draft = terapkanKolomMassal(
            draftKaryawanDariBaris(emp),
            kolom,
            nilai,
          );
          const galat = validateEmployeeDraft(draft);
          if (Object.keys(galat).length > 0) {
            return { sukses: false, pesan: firstValidationMessage(galat) };
          }
          await updateKaryawan(id, draft);
          return { sukses: true, pesan: "" };
        },
        onProgres,
      );
      const ringkasan = `Ubah ${kolom.label}: ${ringkasHasil(hasil, namaKaryawan)}`;
      if (hasil.gagal.length > 0) setErrorMsg(ringkasan);
      else setSuccessMsg(ringkasan);
      triggerHaptic(hasil.gagal.length > 0 ? "error" : "success");
      // Yang gagal tetap terpilih supaya bisa langsung dicoba lagi.
      setTerpilih(hasil.gagal.map((item) => item.id));
      await loadData(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ubah massal gagal.");
    } finally {
      isSubmittingRef.current = false;
      setBulkEditing(false);
    }
  };

  // ─── Handler: Tambah Karyawan Baru ─────────────────────────────────────────
  const handleAddNew = () => {
    if (!canManage) return;
    triggerHaptic("light");
    setFormMode("add");
    setFormInitialData(null);
    setFormOpen(true);
  };

  // ─── Handler: Sukses Form ───────────────────────────────────────────────────
  const handleFormSuccess = useCallback(
    (message: string) => {
      setSuccessMsg(message);
      void loadData(true);
      void muatUlangStatusFoto();
    },
    [loadData, muatUlangStatusFoto],
  );

  // ─── Render ─────────────────────────────────────────────────────────────────

  // State saat autentikasi masih loading
  if (authLoading || !isHydrated) {
    return (
      <MobileAppShell>
        <div className="flex flex-col gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-white/5 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      </MobileAppShell>
    );
  }

  const statusTabs: readonly TabItem<FilterStatus>[] = [
    {
      id: "",
      label: "Semua",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.semua})
        </span>
      ),
    },
    {
      id: "Aktif",
      label: "Aktif",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.aktif})
        </span>
      ),
    },
    {
      id: "Nonaktif",
      label: "Nonaktif",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.nonaktif})
        </span>
      ),
    },
  ];

  const extraFilterCount = [
    filterUnit,
    filterJenis,
    filterShift,
    filterBackup,
    sortBy !== "terbaru" ? sortBy : "",
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSearch("");
    setFilterStatus("");
    setFilterBackup("");
    setFilterUnit("");
    setFilterJenis("");
    setFilterShift("");
    setSortBy("terbaru");
  };

  const filterChips: FilterChipItem[] = [
    ...(debouncedSearch
      ? [
          {
            id: "search",
            label: "Cari",
            value: debouncedSearch,
            onRemove: () => setSearch(""),
          },
        ]
      : []),
    ...(filterUnit
      ? [
          {
            id: "unit",
            label: "Unit",
            value: filterUnit === TANPA_UNIT ? "(Tanpa unit)" : filterUnit,
            onRemove: () => setFilterUnit(""),
          },
        ]
      : []),
    ...(filterJenis
      ? [
          {
            id: "jenis",
            label: "Jenis Personil",
            value: filterJenis,
            onRemove: () => setFilterJenis(""),
          },
        ]
      : []),
    ...(filterShift
      ? [
          {
            id: "shift",
            label: "Shift Kerja",
            value: String(
              shifts.find((s) => String(s.id_shift) === filterShift)
                ?.nama_shift || filterShift,
            ),
            onRemove: () => setFilterShift(""),
          },
        ]
      : []),
    ...(filterBackup
      ? [
          {
            id: "backup",
            label: "Mode Penugasan",
            value:
              filterBackup === "BACKUP"
                ? "Sedang Jadi Backup"
                : "Karyawan Utama",
            onRemove: () => setFilterBackup(""),
          },
        ]
      : []),
  ];

  return (
    <MobileAppShell>
      {/* ── Header Halaman ── */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-lg font-black text-white leading-tight">
            Data Karyawan
          </h1>
          <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
            {loading
              ? "Memuat data..."
              : `${filteredEmployees.length} karyawan`}
            {isRefreshing ? (
              <span className="inline-block size-2.5 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
            ) : null}
          </p>
        </div>
        {canManage ? (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setBulkMenuOpen(true);
              }}
              aria-label="Menu aksi lainnya"
              className="grid size-10 place-items-center rounded-2xl border border-white/10 bg-slate-900/70 text-slate-200 transition active:scale-90"
            >
              <Icon name="more-vertical" className="size-5" />
            </button>
            <button
              type="button"
              id="btn-tambah-karyawan"
              onClick={handleAddNew}
              aria-label="Tambah karyawan baru"
              className="grid size-10 place-items-center rounded-2xl bg-sky-600 text-on-accent shadow-lg shadow-sky-500/30 hover:brightness-110 active:scale-90 transition-all"
            >
              <Icon name="plus" className="size-5" />
            </button>
          </div>
        ) : null}
      </div>

      {/* ── Aksi Massal dalam Modal Sheet ── */}
      {canManage ? (
        <EmployeeBulkActions
          isOpen={bulkMenuOpen}
          onClose={() => setBulkMenuOpen(false)}
          exportRows={filteredEmployees}
          shifts={shifts}
          onCompleted={(message) => {
            setErrorMsg(null);
            setSuccessMsg(message);
            void loadData(true);
          }}
          onInfo={(message) => {
            setErrorMsg(null);
            setSuccessMsg(message);
          }}
          onError={(message) => {
            setSuccessMsg(null);
            setErrorMsg(message);
          }}
        />
      ) : null}

      {/* ── Tab Status Keaktifan ── */}
      <TabBar
        tabs={statusTabs}
        value={filterStatus}
        onChange={setFilterStatus}
        idPrefix="mobile-status-karyawan"
        ariaLabel="Filter status keaktifan karyawan"
        className="mb-3"
      />

      {/* ── Baris Pencarian + Tombol Filter ── */}
      <div className="flex items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-0">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400"
          />
          <input
            aria-label="Cari karyawan"
            id="search-karyawan"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari ID, Kode, Nama, Divisi, Email..."
            className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-800/60 py-2 pl-9 pr-8 text-xs text-white placeholder-slate-400 outline-none focus:border-sky-500 transition"
          />
          {search ? (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 grid size-6 place-items-center rounded-lg text-slate-400 hover:text-white"
            >
              <Icon name="x" className="size-3.5" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            setFilterModalOpen(true);
          }}
          aria-label="Buka filter karyawan"
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-95 ${
            extraFilterCount > 0
              ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
              : "border-white/10 bg-slate-900/70 text-slate-200"
          }`}
        >
          <Icon name="filter" className="size-3.5" />
          <span>Filter</span>
          {extraFilterCount > 0 ? (
            <span className="inline-grid size-5 place-items-center rounded-full bg-sky-600 text-[10px] font-bold text-on-accent">
              {extraFilterCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* ── Chip Filter Aktif ── */}
      <ChipFilterAktif
        chips={filterChips}
        onResetAll={resetAllFilters}
        className="mb-3"
      />

      {/* ── Modal Filter & Urutkan ── */}
      <Modal
        isOpen={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        title="Filter & Urutkan"
        titleId="mobile-filter-karyawan-title"
        maxWidth="max-w-md"
        footer={
          <div className="flex w-full items-center gap-2">
            <button
              type="button"
              onClick={() => {
                resetAllFilters();
                setFilterModalOpen(false);
              }}
              className="min-h-10 flex-1 rounded-xl border border-white/10 bg-white/5 text-xs font-bold text-slate-300 transition active:scale-95"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => setFilterModalOpen(false)}
              className="min-h-10 flex-1 rounded-xl bg-sky-600 text-xs font-bold text-on-accent transition active:scale-95"
            >
              Terapkan
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-unit"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Unit
            </label>
            <PilihCari
              id="mobile-filter-unit"
              value={filterUnit}
              onChange={(e) => setFilterUnit(e.target.value)}
              aria-label="Saring berdasarkan unit"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Unit</option>
              <option value={TANPA_UNIT}>(Tanpa unit)</option>
              {unitOptions.map((nama) => (
                <option key={nama} value={nama}>
                  {nama}
                </option>
              ))}
            </PilihCari>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-jenis"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Jenis Personil
            </label>
            <select
              id="mobile-filter-jenis"
              value={filterJenis}
              onChange={(e) => setFilterJenis(e.target.value)}
              aria-label="Saring berdasarkan jenis personil"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Jenis Personil</option>
              {jenisOptions.map((jenis) => (
                <option key={jenis} value={jenis}>
                  {jenis}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-shift"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Shift Kerja
            </label>
            <select
              id="mobile-filter-shift"
              value={filterShift}
              onChange={(e) => setFilterShift(e.target.value)}
              aria-label="Saring berdasarkan shift kerja"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Shift</option>
              {shifts.map((s) => (
                <option key={String(s.id_shift)} value={String(s.id_shift)}>
                  {shiftLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-backup"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Mode Penugasan
            </label>
            <select
              id="mobile-filter-backup"
              value={filterBackup}
              onChange={(e) => setFilterBackup(e.target.value as FilterBackup)}
              aria-label="Saring berdasarkan mode penugasan"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Mode Penugasan</option>
              <option value="NORMAL">Karyawan Utama</option>
              <option value="BACKUP">Sedang Jadi Backup</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-sort-karyawan"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Urutkan
            </label>
            <select
              id="mobile-sort-karyawan"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOrder)}
              aria-label="Urutkan daftar karyawan"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="terbaru">Urut: Terbaru</option>
              <option value="nama_asc">Urut: Nama A–Z</option>
              <option value="nama_desc">Urut: Nama Z–A</option>
            </select>
          </div>
        </div>
      </Modal>

      {/* ── Feedback Banners ── */}
      {successMsg ? (
        <FeedbackBanner
          type="success"
          message={successMsg}
          onClose={() => setSuccessMsg(null)}
          className="mb-3"
        />
      ) : null}
      {errorMsg ? (
        <FeedbackBanner
          type="error"
          message={errorMsg}
          onClose={() => setErrorMsg(null)}
          className="mb-3"
        />
      ) : null}

      {canManage ? (
        <div className="mb-3">
          <UbahMassal
            id="massal-karyawan"
            terpilih={terpilih}
            namaDari={namaKaryawan}
            satuan="karyawan"
            kolom={kolomMassal}
            onTerapkan={handleUbahMassal}
            onKosongkan={() => setTerpilih([])}
            sibuk={bulkEditing}
          />
        </div>
      ) : null}

      {canManage && !loading && filteredEmployees.length > 0 ? (
        <label className="mb-3 flex min-h-11 items-center gap-3 rounded-xl border border-white/10 bg-slate-900/60 px-3.5 text-xs font-semibold text-slate-300">
          <input
            type="checkbox"
            className="size-4 accent-sky-400"
            checked={idKaryawanTampil.every((id) => terpilih.includes(id))}
            onChange={() =>
              setTerpilih((prev) => alihkanSemuaTampil(prev, idKaryawanTampil))
            }
          />
          Pilih semua yang tampil ({filteredEmployees.length}) untuk diubah
          sekaligus
        </label>
      ) : null}

      {/* ── Daftar Karyawan ── */}
      {loading ? (
        /* Skeleton Loading */
        <div className="flex flex-col gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-white/5 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      ) : filteredEmployees.length === 0 ? (
        /* Empty State */
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-white/10 bg-slate-900/40 py-12 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-slate-800/60 text-slate-500">
            <Icon name="users" className="size-7" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-300">
              {search ||
              filterStatus ||
              filterBackup ||
              filterUnit ||
              filterJenis ||
              filterShift
                ? "Tidak ada karyawan yang sesuai filter"
                : "Belum ada data karyawan"}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {search ||
              filterStatus ||
              filterBackup ||
              filterUnit ||
              filterJenis ||
              filterShift
                ? "Coba ubah filter atau kata kunci pencarian"
                : canManage
                  ? "Tambah lewat tombol + atau impor dari berkas Excel/CSV"
                  : "Belum ada karyawan yang terdaftar"}
            </p>
          </div>
          {search ||
          filterStatus ||
          filterBackup ||
          filterUnit ||
          filterJenis ||
          filterShift ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFilterStatus("");
                setFilterBackup("");
                setFilterUnit("");
                setFilterJenis("");
                setFilterShift("");
              }}
              className="mt-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 active:scale-95 transition"
            >
              Reset Filter
            </button>
          ) : null}
        </div>
      ) : (
        /* Daftar Kartu Karyawan */
        <div className="flex flex-col gap-3">
          {filteredEmployees.map((emp) => {
            const id = String(emp.id_unik ?? "");
            const kartu = (
              <EmployeeCard
                key={id}
                employee={emp}
                canManage={canManage}
                onOpenDetail={handleOpenDetail}
                punyaFoto={punyaFoto.has(id)}
              />
            );
            return canManage ? (
              <div key={id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Pilih ${String(emp.nama || id)}`}
                  className="mt-5 size-5 shrink-0 accent-sky-400"
                  checked={terpilih.includes(id)}
                  onChange={() => setTerpilih((prev) => alihkanSatu(prev, id))}
                />
                <div className="min-w-0 flex-1">{kartu}</div>
              </div>
            ) : (
              <div key={id}>{kartu}</div>
            );
          })}
        </div>
      )}

      {/* ── Modal Detail Karyawan ── */}
      <EmployeeDetailModal
        employee={detailEmployee}
        shifts={shifts}
        canManage={canManage}
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
        onEditRequest={handleEditRequest}
        onToggleStatus={handleToggleStatus}
        onPhotoChanged={() => void muatUlangStatusFoto()}
      />

      {/* ── Modal Form Tambah / Edit (hanya render jika canManage) ── */}
      {canManage ? (
        <EmployeeFormModal
          isOpen={formOpen}
          mode={formMode}
          initialData={formInitialData}
          shifts={shifts}
          units={units}
          onClose={() => setFormOpen(false)}
          onSuccess={handleFormSuccess}
          onWarning={setErrorMsg}
        />
      ) : null}
    </MobileAppShell>
  );
}
