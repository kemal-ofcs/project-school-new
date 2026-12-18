"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GuruBulkActionsModal } from "@/components/guru/GuruBulkActionsModal";
import { GuruCard } from "@/components/guru/GuruCard";
import { GuruDetailModal } from "@/components/guru/GuruDetailModal";
import { MobileAppShell } from "@/components/MobileAppShell";
import {
  jalankanBerurutan,
  ringkasHasil,
} from "@/components/operational/aturanPilihPersonil";
import { PersonnelPhotoField } from "@/components/PersonnelPhotoField";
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
import { IsianOrganisasi } from "@/components/personnel/IsianOrganisasi";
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
import {
  describeImportReport,
  downloadTeacherTemplate,
  exportTeachers,
  readTeacherWorkbook,
  runPersonnelImport,
} from "@/lib/client/personnel-workbook";
import { useAuth } from "@/lib/context/AuthContext";
import { getDaftarUnit } from "@/lib/gateways/academic";
import { simpanFotoPersonilBaru } from "@/lib/gateways/personnel-photo";
import { getDaftarShift } from "@/lib/gateways/shift";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import {
  type GuruInput,
  getDaftarGuru,
  hapusGuru,
  simpanGuru,
} from "@/lib/gateways/teacher";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import { PESAN_SUDAH_KELUAR } from "@/lib/validations/hr-keluar";
import {
  draftGuruDariBaris,
  opsiFilterUnit,
  STATUS_KEPEGAWAIAN_GURU as STATUS_KEPEGAWAIAN,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";

type FilterStatusAktif = "" | "Aktif" | "Nonaktif";
type SortOrder = "terbaru" | "nama_asc" | "nama_desc";

function emptyForm(idShift?: number): GuruInput {
  return {
    id_guru: "",
    nama: "",
    kode_karyawan: "",
    nip: "",
    nuptk: "",
    gelar: "",
    spesialisasi_mapel: "",
    status_kepegawaian: "Honorer",
    no_hp: "",
    email: "",
    lp: "L",
    id_shift: idShift,
    status_aktif: "Aktif",
    unit: "",
    id_bagian: "",
    id_jabatan: "",
    id_atasan: "",
    tanggal_mulai_aktif: "",
  };
}

/**
 * Direktori Pendidik & Tenaga Kependidikan (Mobile).
 *
 * `teachers.view` untuk membuka halaman, `teachers.manage` untuk mengubahnya.
 */
export default function GuruMobilePage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const canView = canAccessArea(user, "guru");
  const canManage = hasPermission(user, "teachers.manage");

  const [guru, setGuru] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);
  // Daftar shift menuntut `shifts.view`; tanpa izin itu halaman tetap jalan,
  // tetapi pemilih jam scan menjelaskan kenapa ia kosong.
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [bulkWorking, setBulkWorking] = useState(false);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [filterStatusAktif, setFilterStatusAktif] =
    useState<FilterStatusAktif>("");
  const [filterKepegawaian, setFilterKepegawaian] = useState("");
  const [filterUnit, setFilterUnit] = useState("");
  const [filterShift, setFilterShift] = useState("");
  const [sortBy, setSortBy] = useState<SortOrder>("terbaru");
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [terpilih, setTerpilih] = useState<string[]>([]);

  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<GuruInput>(emptyForm());
  // Berdiri sendiri, bukan diturunkan dari `form.id_guru` — sejak ID bisa
  // diketik saat menambah, ID terisi tidak lagi berarti "sedang mengubah".
  const [isEditing, setIsEditing] = useState(false);
  // Guru berkontrak: status mengikuti kontrak (dicatat di Web/Desktop).
  const [statusTerkunci, setStatusTerkunci] = useState(false);
  // Pegawai keluar (HRIS 4b): status keaktifan diurus di Kepegawaian → Keluar.
  const [sudahKeluar, setSudahKeluar] = useState(false);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);

  const isSubmittingRef = useRef(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  useEffect(() => {
    if (!authLoading && !isAuthenticated) router.replace("/login");
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (isHydrated && isAuthenticated && !canView) router.replace("/dashboard");
  }, [isHydrated, isAuthenticated, canView, router]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) {
      if (!hasLoadedOnceRef.current) setLoading(true);
      else setIsRefreshing(true);
    }
    try {
      const [gData, uData] = await Promise.all([
        getDaftarGuru(),
        getDaftarUnit(),
      ]);
      setGuru(gData);
      // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
      // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
      setUnitList(uData.filter((u) => Number(u.status_aktif) === 1));
      hasLoadedOnceRef.current = true;
      setErrorMsg(null);
    } catch (err: unknown) {
      if (!silent) {
        setErrorMsg(
          err instanceof Error ? err.message : "Data guru gagal dimuat.",
        );
      }
    } finally {
      if (!silent) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
    try {
      setShifts(await getDaftarShift());
      setShiftError(null);
    } catch (err: unknown) {
      setShifts([]);
      setShiftError(
        err instanceof Error
          ? `Daftar shift tidak bisa dimuat: ${err.message}`
          : "Daftar shift tidak bisa dimuat.",
      );
    }
  }, []);

  useEffect(() => {
    if (isHydrated && isAuthenticated && canView) void loadData();
  }, [isHydrated, isAuthenticated, canView, loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => void loadData(true));
  }, [loadData]);

  // Filter klien non-status agar counter tab Semua/Aktif/Nonaktif selalu akurat.
  const guruWithoutStatus = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    return guru.filter((item) => {
      if (filterUnit) {
        const unitBaris = String(item.unit || "").trim();
        if (
          filterUnit === TANPA_UNIT
            ? unitBaris !== ""
            : unitBaris !== filterUnit
        ) {
          return false;
        }
      }
      if (
        filterKepegawaian &&
        String(item.status_kepegawaian) !== filterKepegawaian
      ) {
        return false;
      }
      if (filterShift && String(item.id_shift ?? "") !== filterShift) {
        return false;
      }
      if (!q) return true;
      return [
        item.nama,
        item.gelar,
        item.nip,
        item.nuptk,
        item.spesialisasi_mapel,
        item.email,
        item.id_guru,
        item.kode_karyawan,
      ].some((field) =>
        String(field ?? "")
          .toLowerCase()
          .includes(q),
      );
    });
  }, [guru, debouncedSearch, filterUnit, filterKepegawaian, filterShift]);

  const tabCounts = useMemo(() => {
    let aktif = 0;
    let nonaktif = 0;
    for (const item of guruWithoutStatus) {
      if (String(item.status_aktif ?? "Aktif") === "Aktif") aktif++;
      else nonaktif++;
    }
    return {
      semua: guruWithoutStatus.length,
      aktif,
      nonaktif,
    };
  }, [guruWithoutStatus]);

  const filtered = useMemo(() => {
    const rows = filterStatusAktif
      ? guruWithoutStatus.filter(
          (item) => String(item.status_aktif ?? "Aktif") === filterStatusAktif,
        )
      : guruWithoutStatus;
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
  }, [guruWithoutStatus, filterStatusAktif, sortBy]);

  // Daftar hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idTampil = useMemo(
    () => filtered.map((item) => String(item.id_guru)),
    [filtered],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idTampil);
  // Foto yang dipilih saat Tambah, disimpan setelah gurunya tercipta.
  const [fotoBaru, setFotoBaru] = useState<string | null>(null);

  const unitOptions = useMemo(
    () => opsiFilterUnit(unitList, guru),
    [unitList, guru],
  );

  const handleOpenDetail = useCallback((item: Record<string, unknown>) => {
    setDetail(item);
    setDetailOpen(true);
  }, []);

  const handleEdit = useCallback((item: Record<string, unknown>) => {
    setForm(draftGuruDariBaris(item));
    setIsEditing(true);
    setStatusTerkunci(Boolean(Number(item.berkontrak ?? 0)));
    setSudahKeluar(String(item.id_keluar ?? "") !== "");
    setDetailOpen(false);
    setFormOpen(true);
  }, []);

  const kolomMassal = useMemo<KolomMassal[]>(
    () => [
      {
        key: "status_aktif",
        label: "Status aktif",
        opsi: [
          { value: "Aktif", label: "Aktif" },
          { value: "Nonaktif", label: "Nonaktif" },
        ],
      },
      {
        key: "status_kepegawaian",
        label: "Status kepegawaian",
        opsi: STATUS_KEPEGAWAIAN.map((status) => ({
          value: status,
          label: status,
        })),
      },
      {
        key: "unit",
        label: "Unit",
        opsi: unitList.map((u) => ({
          value: String(u.nama_unit),
          label: String(u.nama_unit),
        })),
      },
      ...(shifts.length > 0
        ? [
            {
              key: "id_shift",
              label: "Shift",
              jenis: "angka" as const,
              opsi: shifts.map((shift) => ({
                value: String(shift.id_shift),
                label: shiftLabel(shift),
              })),
            },
          ]
        : []),
    ],
    [unitList, shifts],
  );

  const namaGuru = (id: string) =>
    String(guru.find((item) => String(item.id_guru) === id)?.nama || id);

  const handleUbahMassal: TerapkanMassal = async (kolom, nilai, onProgres) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const hasil = await jalankanBerurutan(
        terpilih,
        async (id) => {
          const item = guru.find((row) => String(row.id_guru) === id);
          if (!item) return { sukses: false, pesan: "tidak ada di daftar" };
          await simpanGuru(
            {
              ...terapkanKolomMassal(draftGuruDariBaris(item), kolom, nilai),
              is_edit: true,
            },
            { tundaSinkronisasi: true },
          );
          return { sukses: true, pesan: "" };
        },
        onProgres,
      );
      let catatanSinkron = "";
      if (hasil.berhasil.length > 0) {
        try {
          await syncNow();
        } catch (err) {
          catatanSinkron = ` Data tersimpan; sinkronisasi otomatis akan dicoba (${
            err instanceof Error ? err.message : "gagal menghubungi database"
          }).`;
        }
      }
      const ringkasan = `Ubah ${kolom.label}: ${ringkasHasil(hasil, namaGuru)}${catatanSinkron}`;
      if (hasil.gagal.length > 0) setErrorMsg(ringkasan);
      else setSuccessMsg(ringkasan);
      triggerHaptic(hasil.gagal.length > 0 ? "error" : "success");
      // Yang gagal tetap terpilih supaya bisa langsung dicoba lagi.
      setTerpilih(hasil.gagal.map((item) => item.id));
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ubah massal gagal.");
    } finally {
      isSubmittingRef.current = false;
      setBulkWorking(false);
    }
  };

  const handleSubmit = useCallback(async () => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      const hasil = await simpanGuru({
        ...form,
        is_edit: isEditing,
      });
      const peringatanFoto = isEditing
        ? null
        : await simpanFotoPersonilBaru(hasil.id_guru, fotoBaru);
      setFotoBaru(null);
      setSuccessMsg("Data guru berhasil disimpan.");
      if (peringatanFoto) setErrorMsg(peringatanFoto);
      triggerHaptic("success");
      setFormOpen(false);
      await loadData(true);
      void muatUlangStatusFoto();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan data guru.",
      );
      triggerHaptic("error");
    } finally {
      isSubmittingRef.current = false;
    }
  }, [canManage, form, loadData, isEditing, fotoBaru, muatUlangStatusFoto]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (!canManage || isSubmittingRef.current) return;
      const setuju = await konfirmasi({
        title: "Hapus profil guru ini?",
        description:
          "Profil guru dinonaktifkan dan hilang dari daftar. Penghapusannya ikut tersinkronisasi ke seluruh perangkat.",
        preserved:
          "Riwayat absensi, jurnal mengajar, dan presensi kelas yang pernah ia catat tetap tersimpan.",
        confirmLabel: "Ya, hapus",
      });
      if (!setuju) return;
      isSubmittingRef.current = true;
      try {
        await hapusGuru(id);
        setSuccessMsg("Profil guru berhasil dihapus.");
        triggerHaptic("success");
        setDetailOpen(false);
        setDetail(null);
        await loadData(true);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal menghapus guru.",
        );
        triggerHaptic("error");
      } finally {
        isSubmittingRef.current = false;
      }
    },
    [canManage, konfirmasi, loadData],
  );

  const handleImport = async (file: File) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    try {
      const baris = await readTeacherWorkbook(file, { shifts });
      const report = await runPersonnelImport(baris, (draft) =>
        simpanGuru(draft, { tundaSinkronisasi: true }),
      );
      let catatanSinkron = "";
      if (report.berhasil > 0) {
        try {
          await syncNow();
        } catch (err) {
          catatanSinkron = ` Data tersimpan; sinkronisasi otomatis akan dicoba (${
            err instanceof Error ? err.message : "gagal menghubungi database"
          }).`;
        }
      }
      setSuccessMsg(describeImportReport(report, "guru") + catatanSinkron);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impor Excel gagal.");
    } finally {
      isSubmittingRef.current = false;
      setBulkWorking(false);
    }
  };

  const reportSaved = (
    result: { cancelled?: boolean; path?: string | null },
    label: string,
  ) => {
    if (result.cancelled) return;
    setSuccessMsg(
      result.path
        ? `${label} berhasil disimpan di: ${result.path}`
        : `${label} berhasil diunduh.`,
    );
  };

  const handleExport = async () => {
    try {
      reportSaved(await exportTeachers(filtered, shifts), "Data guru");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengekspor data.",
      );
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      reportSaved(await downloadTeacherTemplate(shifts), "Template impor");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengunduh template.",
      );
    }
  };

  if (authLoading || !isHydrated) {
    return (
      <MobileAppShell>
        <div className="flex flex-col gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl border border-white/5 bg-slate-900/40"
            />
          ))}
        </div>
      </MobileAppShell>
    );
  }

  const statusTabs: readonly TabItem<FilterStatusAktif>[] = [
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
    filterKepegawaian,
    filterShift,
    sortBy !== "terbaru" ? sortBy : "",
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSearch("");
    setFilterStatusAktif("");
    setFilterKepegawaian("");
    setFilterUnit("");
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
    ...(filterKepegawaian
      ? [
          {
            id: "kepegawaian",
            label: "Kepegawaian",
            value: filterKepegawaian,
            onRemove: () => setFilterKepegawaian(""),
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
  ];

  return (
    <MobileAppShell>
      {/* ── Header Halaman ── */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-black leading-tight text-white">
            Guru &amp; PTK
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            {loading ? "Memuat data..." : `${filtered.length} PTK`}
            {isRefreshing ? (
              <span className="inline-block size-2.5 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
            ) : null}
          </p>
        </div>
        {canManage ? (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={bulkWorking}
              onClick={() => {
                triggerHaptic("light");
                setBulkMenuOpen(true);
              }}
              aria-label="Menu aksi lainnya"
              className="grid size-10 place-items-center rounded-2xl border border-white/10 bg-slate-900/70 text-slate-200 transition active:scale-90 disabled:opacity-50"
            >
              <Icon name="more-vertical" className="size-5" />
            </button>
            <button
              type="button"
              disabled={bulkWorking}
              onClick={() => {
                setForm(
                  emptyForm(shifts[0] ? Number(shifts[0].id_shift) : undefined),
                );
                setIsEditing(false);
                setStatusTerkunci(false);
                setSudahKeluar(false);
                setFotoBaru(null);
                setFormOpen(true);
                triggerHaptic("light");
              }}
              aria-label="Tambah guru baru"
              className="grid size-10 place-items-center rounded-2xl bg-sky-600 text-on-accent shadow-lg shadow-sky-500/30 transition-all hover:brightness-110 active:scale-90 disabled:opacity-50"
            >
              <Icon
                name={bulkWorking ? "refresh" : "plus"}
                className={`size-5 ${bulkWorking ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        ) : null}
      </div>

      {/* ── Aksi Massal dalam Modal Sheet ── */}
      {canManage ? (
        <GuruBulkActionsModal
          isOpen={bulkMenuOpen}
          onClose={() => setBulkMenuOpen(false)}
          bulkWorking={bulkWorking}
          exportCount={filtered.length}
          onImportFile={(file) => void handleImport(file)}
          onDownloadTemplate={() => void handleDownloadTemplate()}
          onExport={() => void handleExport()}
        />
      ) : null}

      {/* ── Tab Status Keaktifan ── */}
      <TabBar
        tabs={statusTabs}
        value={filterStatusAktif}
        onChange={setFilterStatusAktif}
        idPrefix="mobile-status-guru"
        ariaLabel="Filter status keaktifan guru"
        className="mb-3"
      />

      {/* ── Baris Pencarian + Tombol Filter ── */}
      <div className="mb-3 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            aria-label="Cari guru"
            id="search-guru"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIP, NUPTK, mapel, atau email..."
            className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-800/60 py-2 pl-9 pr-8 text-xs text-white placeholder-slate-400 outline-none transition focus:border-sky-500"
          />
          {search ? (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:text-white"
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
          aria-label="Buka filter guru"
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
        titleId="mobile-filter-guru-title"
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
              htmlFor="mobile-filter-unit-guru"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Unit
            </label>
            <PilihCari
              id="mobile-filter-unit-guru"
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
              htmlFor="mobile-filter-kepegawaian-guru"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Status Kepegawaian
            </label>
            <select
              id="mobile-filter-kepegawaian-guru"
              value={filterKepegawaian}
              onChange={(e) => setFilterKepegawaian(e.target.value)}
              aria-label="Saring berdasarkan status kepegawaian"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Kepegawaian</option>
              {STATUS_KEPEGAWAIAN.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-shift-guru"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Shift Kerja
            </label>
            <select
              id="mobile-filter-shift-guru"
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
              htmlFor="mobile-sort-guru"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Urutkan
            </label>
            <select
              id="mobile-sort-guru"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOrder)}
              aria-label="Urutkan daftar guru"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="terbaru">Urut: Terbaru</option>
              <option value="nama_asc">Urut: Nama A–Z</option>
              <option value="nama_desc">Urut: Nama Z–A</option>
            </select>
          </div>
        </div>
      </Modal>

      {errorMsg ? (
        <FeedbackBanner
          type="error"
          message={errorMsg}
          className="mb-3"
          onClose={() => setErrorMsg(null)}
        />
      ) : null}
      {successMsg ? (
        <FeedbackBanner
          type="success"
          message={successMsg}
          className="mb-3"
          onClose={() => setSuccessMsg(null)}
        />
      ) : null}

      {canManage ? (
        <div className="mb-3">
          <UbahMassal
            id="massal-guru"
            terpilih={terpilih}
            namaDari={namaGuru}
            satuan="guru"
            kolom={kolomMassal}
            onTerapkan={handleUbahMassal}
            onKosongkan={() => setTerpilih([])}
            sibuk={bulkWorking}
          />
        </div>
      ) : null}

      {canManage && !loading && filtered.length > 0 ? (
        <label className="mb-3 flex min-h-11 items-center gap-3 rounded-xl border border-white/10 bg-slate-900/60 px-3.5 text-xs font-semibold text-slate-300">
          <input
            type="checkbox"
            className="size-4 accent-sky-400"
            checked={idTampil.every((id) => terpilih.includes(id))}
            onChange={() =>
              setTerpilih((prev) => alihkanSemuaTampil(prev, idTampil))
            }
          />
          Pilih semua yang tampil ({filtered.length}) untuk diubah sekaligus
        </label>
      ) : null}

      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl border border-white/5 bg-slate-900/40"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-white/10 bg-slate-900/40 py-12 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-slate-800/60 text-slate-500">
            <Icon name="users" className="size-7" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-300">
              {search ||
              filterStatusAktif ||
              filterKepegawaian ||
              filterUnit ||
              filterShift
                ? "Tidak ada guru yang sesuai filter"
                : "Belum ada data guru"}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {search ||
              filterStatusAktif ||
              filterKepegawaian ||
              filterUnit ||
              filterShift
                ? "Coba ubah filter atau kata kunci pencarian"
                : canManage
                  ? "Tambah lewat tombol + atau impor dari berkas Excel/CSV"
                  : "Belum ada PTK yang terdaftar"}
            </p>
          </div>
          {search ||
          filterStatusAktif ||
          filterKepegawaian ||
          filterUnit ||
          filterShift ? (
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/10 active:scale-95"
            >
              Reset Filter
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((item) => {
            const id = String(item.id_guru);
            const kartu = (
              <GuruCard
                key={id}
                guru={item}
                shifts={shifts}
                onOpenDetail={handleOpenDetail}
                punyaFoto={punyaFoto.has(id)}
              />
            );
            return canManage ? (
              <div key={id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Pilih ${String(item.nama)}`}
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

      {/* ── Modal Detail Guru ── */}
      <GuruDetailModal
        guru={detail}
        shifts={shifts}
        canManage={canManage}
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
        onEdit={handleEdit}
        onDelete={(id) => void handleDelete(id)}
        onPhotoChanged={() => void muatUlangStatusFoto()}
      />

      {formOpen ? (
        <Modal
          isOpen
          onClose={() => setFormOpen(false)}
          title={isEditing ? "Ubah Data Guru" : "Tambah Guru"}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit();
            }}
            className="flex flex-col gap-3 py-1"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="text-[11px] font-semibold text-slate-300">
                ID Unik
                <input
                  value={form.id_guru ?? ""}
                  readOnly={isEditing}
                  disabled={isEditing}
                  placeholder="Kosongkan untuk dibuatkan otomatis"
                  onChange={(e) =>
                    setForm((p) => ({ ...p, id_guru: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 font-mono text-sm text-white outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:text-slate-400"
                />
                <span className="mt-1 block text-[10px] font-normal text-slate-500">
                  {isEditing
                    ? "ID tidak dapat diubah; kunci absensi & QR."
                    : "Boleh diisi sendiri. Kosongkan untuk otomatis."}
                </span>
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                Kode Karyawan / PTK
                <input
                  value={form.kode_karyawan ?? ""}
                  placeholder="Kosongkan untuk otomatis (NIP/ID)"
                  onChange={(e) =>
                    setForm((p) => ({ ...p, kode_karyawan: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 font-mono text-sm text-white outline-none focus:border-indigo-500"
                />
                <span className="mt-1 block text-[10px] font-normal text-slate-500">
                  Kode personil di data induk &amp; kartu.
                </span>
              </label>
            </div>
            <label className="text-[11px] font-semibold text-slate-300">
              Unit
              <PilihCari
                value={form.unit ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, unit: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              >
                <option value="">Tidak ditentukan</option>
                {unitList.map((u) => (
                  <option key={String(u.id_unit)} value={String(u.nama_unit)}>
                    {String(u.nama_unit)}
                  </option>
                ))}
              </PilihCari>
            </label>
            <IsianOrganisasi
              idAwalan="guru"
              idKaryawan={form.id_guru ?? ""}
              nilai={{
                id_bagian: form.id_bagian ?? "",
                id_jabatan: form.id_jabatan ?? "",
                id_atasan: form.id_atasan ?? "",
              }}
              onChange={({ id_bagian, id_jabatan, id_atasan }) =>
                setForm((p) => ({ ...p, id_bagian, id_jabatan, id_atasan }))
              }
              bawaanGuru={!isEditing}
              className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              labelClassName="text-[11px] font-semibold text-slate-300"
            />
            <label className="text-[11px] font-semibold text-slate-300">
              TMT (Tanggal Mulai Tugas)
              <input
                type="date"
                value={form.tanggal_mulai_aktif ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    tanggal_mulai_aktif: e.target.value,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Nama Lengkap
              <input
                required
                value={form.nama}
                onChange={(e) =>
                  setForm((p) => ({ ...p, nama: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-slate-300">
                NIP
                <input
                  value={form.nip ?? ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nip: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                NUPTK
                <input
                  value={form.nuptk ?? ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nuptk: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-slate-300">
                Gelar
                <input
                  value={form.gelar ?? ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, gelar: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                Kepegawaian
                <select
                  disabled={statusTerkunci}
                  value={form.status_kepegawaian ?? "Honorer"}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      status_kepegawaian: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                >
                  {STATUS_KEPEGAWAIAN.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {statusTerkunci ? (
                  <span className="mt-1 block font-normal text-slate-400">
                    Mengikuti kontrak terakhir.
                  </span>
                ) : null}
              </label>
            </div>
            <label className="text-[11px] font-semibold text-slate-300">
              Spesialisasi Mapel
              <input
                value={form.spesialisasi_mapel ?? ""}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    spesialisasi_mapel: e.target.value,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Nomor HP
              <input
                inputMode="tel"
                placeholder="08xxxxxxxxxx"
                value={form.no_hp ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, no_hp: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Email
              <input
                type="email"
                inputMode="email"
                autoComplete="off"
                placeholder="nama@sekolah.sch.id"
                value={form.email ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, email: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Status Keaktifan
              <select
                disabled={sudahKeluar}
                title={sudahKeluar ? PESAN_SUDAH_KELUAR : undefined}
                value={form.status_aktif ?? "Aktif"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status_aktif: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
              {sudahKeluar ? (
                <span className="mt-1 block font-normal text-amber-300">
                  {PESAN_SUDAH_KELUAR}
                </span>
              ) : null}
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Shift / Jam Scan
              <PilihCari
                value={form.id_shift ?? ""}
                disabled={shifts.length === 0}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    id_shift: e.target.value
                      ? Number(e.target.value)
                      : undefined,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                {form.id_shift === undefined ? (
                  <option value="">
                    {isEditing
                      ? "Pertahankan shift saat ini"
                      : "Shift bawaan (shift 1)"}
                  </option>
                ) : null}
                {shifts.map((s) => (
                  <option key={Number(s.id_shift)} value={Number(s.id_shift)}>
                    {shiftLabel(s)}
                  </option>
                ))}
              </PilihCari>
              <span className="mt-1 block text-[10px] font-normal text-slate-400">
                {shiftError ??
                  (shifts.length === 0
                    ? "Belum ada shift. Buat shift di menu Shift."
                    : "Scan masuk hanya diterima di sekitar jam masuk shift ini.")}
              </span>
            </label>
            <div className="mt-1 border-t border-white/10 pt-3 text-xs">
              <PersonnelPhotoField
                idUnik={isEditing ? (form.id_guru ?? "") : ""}
                nama={form.nama || "guru ini"}
                onChanged={() => void muatUlangStatusFoto()}
                onPendingChange={isEditing ? undefined : setFotoBaru}
              />
            </div>

            <div className="mt-1 flex gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="flex-1 rounded-xl border border-white/10 bg-slate-800 py-2.5 text-sm font-bold text-slate-200 active:scale-95"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-indigo-500 py-2.5 text-sm font-black text-on-accent active:scale-95"
              >
                Simpan
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
      {dialogKonfirmasi}
    </MobileAppShell>
  );
}
