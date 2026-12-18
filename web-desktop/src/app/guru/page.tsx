"use client";

import Image from "next/image";
import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DrawerDetailGuru } from "@/components/guru/DrawerDetailGuru";
import { ModalImportGuru } from "@/components/guru/ModalImportGuru";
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
import { IsianGuru } from "@/components/personnel/IsianGuru";
import {
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { PopoverFilter } from "@/components/personnel/PopoverFilter";
import {
  type TerapkanMassal,
  UbahMassal,
} from "@/components/personnel/UbahMassal";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import {
  describeImportReport,
  downloadTeacherTemplate,
  exportTeachers,
  readTeacherWorkbook,
  runPersonnelImport,
} from "@/lib/client/personnel-workbook";
import { createQrPng, employeeQrPayload } from "@/lib/client/qr-code";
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
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import { formatDisplayDate } from "@/lib/utils/date-display";
import { PESAN_HAPUS_GURU_KELUAR } from "@/lib/validations/hr-keluar";
import {
  draftGuruDariBaris,
  opsiFilterUnit,
  STATUS_KEPEGAWAIAN_GURU,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";

type FilterStatus = "" | "Aktif" | "Nonaktif";

export default function GuruPage() {
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "teachers.manage");

  const [guruList, setGuruList] = useState<Record<string, unknown>[]>([]);
  const [shiftList, setShiftList] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [bulkWorking, setBulkWorking] = useState(false);
  const isSubmittingRef = useRef(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 250);
  const [instantSearch, setInstantSearch] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("");
  const [filterKepegawaian, setFilterKepegawaian] = useState("");
  const [filterUnit, setFilterUnit] = useState("");
  const [filterShift, setFilterShift] = useState("");
  const [sortBy, setSortBy] = useState<"terbaru" | "nama_asc" | "nama_desc">(
    "terbaru",
  );
  const [terpilih, setTerpilih] = useState<string[]>([]);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    message: string;
  } | null>(null);

  // Modal & Drawer State
  const [detailGuru, setDetailGuru] = useState<Record<string, unknown> | null>(
    null,
  );
  const [showImportModal, setShowImportModal] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  // Berdiri sendiri, bukan diturunkan dari `formData.id_guru` — sejak ID bisa
  // diketik saat menambah, ID terisi tidak lagi berarti "sedang mengedit".
  const [isEditing, setIsEditing] = useState(false);
  // Guru berkontrak: status mengikuti kontrak (Kepegawaian → Kontrak).
  const [statusTerkunci, setStatusTerkunci] = useState(false);
  // Pegawai keluar (HRIS 4b): status keaktifan diurus di Kepegawaian → Keluar.
  const [sudahKeluar, setSudahKeluar] = useState(false);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);
  const [formData, setFormData] = useState<GuruInput>({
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
    id_shift: 1,
    status_aktif: "Aktif",
    id_bagian: "",
    id_jabatan: "",
    id_atasan: "",
    tanggal_mulai_aktif: "",
  });

  // QR Modal State
  const [qrModalData, setQrModalData] = useState<{
    id_guru: string;
    kode_karyawan: string;
    nama: string;
    nip: string;
    qrPng: string;
  } | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) {
      if (!hasLoadedOnceRef.current) setLoading(true);
      else setIsRefreshing(true);
    }
    try {
      const [gData, sData, uData] = await Promise.all([
        getDaftarGuru(),
        getDaftarShift(),
        getDaftarUnit(),
      ]);
      setGuruList(gData);
      setShiftList(sData);
      // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
      // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
      setUnitList(uData.filter((u) => Number(u.status_aktif) === 1));
      hasLoadedOnceRef.current = true;
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Gagal memuat data guru.",
      });
    } finally {
      if (!silent) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadData(true);
    });
  }, [loadData]);

  const effectiveSearch = (instantSearch ?? debouncedSearch).trim();

  // Saring semua kriteria selain status agar counter tab Semua/Aktif/Nonaktif akurat.
  const teachersWithoutStatus = useMemo(() => {
    const q = effectiveSearch.toLowerCase();
    return guruList.filter((item) => {
      if (q) {
        const matched = [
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
        if (!matched) return false;
      }
      if (
        filterKepegawaian &&
        String(item.status_kepegawaian) !== filterKepegawaian
      ) {
        return false;
      }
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
      if (filterShift && String(item.id_shift ?? "") !== filterShift) {
        return false;
      }
      return true;
    });
  }, [guruList, effectiveSearch, filterKepegawaian, filterUnit, filterShift]);

  const tabCounts = useMemo(() => {
    let aktif = 0;
    let nonaktif = 0;
    for (const item of teachersWithoutStatus) {
      if (String(item.status_aktif || "Aktif") === "Aktif") aktif++;
      else nonaktif++;
    }
    return {
      semua: teachersWithoutStatus.length,
      aktif,
      nonaktif,
    };
  }, [teachersWithoutStatus]);

  const filteredTeachers = useMemo(() => {
    const filtered = filterStatus
      ? teachersWithoutStatus.filter(
          (item) => String(item.status_aktif || "Aktif") === filterStatus,
        )
      : teachersWithoutStatus;
    if (sortBy === "nama_asc") {
      return [...filtered].sort((a, b) =>
        String(a.nama || "").localeCompare(String(b.nama || ""), "id"),
      );
    }
    if (sortBy === "nama_desc") {
      return [...filtered].sort((a, b) =>
        String(b.nama || "").localeCompare(String(a.nama || ""), "id"),
      );
    }
    return filtered;
  }, [teachersWithoutStatus, filterStatus, sortBy]);

  // Kolom Foto hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idGuruTampil = useMemo(
    () => filteredTeachers.map((item) => String(item.id_guru)),
    [filteredTeachers],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idGuruTampil);
  // Foto yang dipilih di form Tambah, disimpan setelah gurunya tercipta.
  const [fotoBaru, setFotoBaru] = useState<string | null>(null);

  const unitOptions = useMemo(
    () => opsiFilterUnit(unitList, guruList),
    [unitList, guruList],
  );

  const handleOpenAdd = () => {
    setFormData({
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
      id_shift: shiftList[0] ? Number(shiftList[0].id_shift) : 1,
      status_aktif: "Aktif",
      unit: "",
      id_bagian: "",
      id_jabatan: "",
      id_atasan: "",
      tanggal_mulai_aktif: "",
    });
    setIsEditing(false);
    setStatusTerkunci(false);
    setSudahKeluar(false);
    setFotoBaru(null);
    setShowModal(true);
  };

  const handleOpenEdit = (item: Record<string, unknown>) => {
    setIsEditing(true);
    setStatusTerkunci(Boolean(Number(item.berkontrak ?? 0)));
    setSudahKeluar(String(item.id_keluar ?? "") !== "");
    setFormData(draftGuruDariBaris(item));
    setShowModal(true);
  };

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
        opsi: STATUS_KEPEGAWAIAN_GURU.map((status) => ({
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
      ...(shiftList.length > 0
        ? [
            {
              key: "id_shift",
              label: "Shift",
              jenis: "angka" as const,
              opsi: shiftList.map((shift) => ({
                value: String(shift.id_shift),
                label: shiftLabel(shift),
              })),
            },
          ]
        : []),
    ],
    [unitList, shiftList],
  );

  const namaGuru = (id: string) =>
    String(guruList.find((item) => String(item.id_guru) === id)?.nama || id);

  const handleUbahMassal: TerapkanMassal = async (kolom, nilai, onProgres) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    setFeedback(null);
    try {
      const hasil = await jalankanBerurutan(
        terpilih,
        async (id) => {
          const item = guruList.find((row) => String(row.id_guru) === id);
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
          catatanSinkron = ` Data sudah tersimpan di perangkat ini; sinkronisasi akan dicoba otomatis (${
            err instanceof Error ? err.message : "gagal menghubungi database"
          }).`;
        }
      }
      setFeedback({
        tone: hasil.gagal.length > 0 || catatanSinkron ? "warning" : "success",
        message: `Ubah ${kolom.label}: ${ringkasHasil(hasil, namaGuru)}${catatanSinkron}`,
      });
      // Yang gagal tetap terpilih supaya bisa langsung dicoba lagi.
      setTerpilih(hasil.gagal.map((item) => item.id));
      await loadData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Ubah massal gagal.",
      });
    } finally {
      isSubmittingRef.current = false;
      setBulkWorking(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canManage) return;
    const ok = await konfirmasi({
      title: "Hapus profil guru ini?",
      description:
        "Hapus hanya untuk data yang salah input. Guru yang berhenti bekerja dicatat di Kepegawaian → tab Keluar supaya datanya tetap ada untuk surat keterangan. Profil yang dihapus hilang dari daftar dan penghapusannya tersinkron ke seluruh perangkat.",
      preserved:
        "Riwayat absensi, jurnal mengajar, dan presensi kelas yang pernah ia catat tetap tersimpan.",
      confirmLabel: "Ya, hapus",
    });
    if (!ok) return;

    // Penjaga klik ganda dipasang SETELAH konfirmasi: dialognya sendiri sudah
    // menahan klik kedua, dan mengunci sebelum itu membuat pembatalan
    // meninggalkan penjaga yang tidak pernah dilepas.
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    try {
      await hapusGuru(id);
      setFeedback({
        tone: "success",
        message: "Profil guru berhasil dihapus.",
      });
      setDetailGuru((prev) =>
        prev && String(prev.id_guru) === id ? null : prev,
      );
      void loadData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus profil guru.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteRow = (row: Record<string, unknown>) => {
    if (row.id_keluar) {
      setFeedback({
        tone: "error",
        message: PESAN_HAPUS_GURU_KELUAR,
      });
      return;
    }
    void handleDelete(String(row.id_guru));
  };

  const handleShowQr = async (item: Record<string, unknown>) => {
    // Isi QR dibangun helper kanonik yang sama dengan kartu karyawan dan
    // Mobile — jangan menyusunnya sendiri. Ia mengembalikan "" ketika token
    // belum ada, sehingga `createQrPng` melempar pesan jelas alih-alih
    // menghasilkan QR berisi id telanjang yang PASTI ditolak scanner (formatnya
    // wajib `id|token`).
    const payload = employeeQrPayload({ ...item, id_unik: item.id_guru });

    try {
      const png = await createQrPng(payload, 400);
      setQrModalData({
        id_guru: String(item.id_guru || ""),
        kode_karyawan: String(item.kode_karyawan || item.nip || "-"),
        nama: String(item.nama) + (item.gelar ? `, ${String(item.gelar)}` : ""),
        nip: String(item.nip || item.nuptk || item.kode_karyawan || "-"),
        qrPng: png,
      });
    } catch {
      setFeedback({
        tone: "error",
        message: "Gagal membuat barcode QR absensi guru.",
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      const hasil = await simpanGuru({
        ...formData,
        is_edit: isEditing,
      });
      const peringatanFoto = isEditing
        ? null
        : await simpanFotoPersonilBaru(hasil.id_guru, fotoBaru);
      setFotoBaru(null);
      setFeedback(
        peringatanFoto
          ? { tone: "warning", message: peringatanFoto }
          : { tone: "success", message: "Data guru berhasil disimpan." },
      );
      setShowModal(false);
      void loadData();
      void muatUlangStatusFoto();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menyimpan data guru.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const handleImport = async (file: File) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    try {
      const baris = await readTeacherWorkbook(file, { shifts: shiftList });
      const report = await runPersonnelImport(baris, (draft) =>
        simpanGuru(draft, { tundaSinkronisasi: true }),
      );
      let catatanSinkron = "";
      if (report.berhasil > 0) {
        try {
          await syncNow();
        } catch (err) {
          catatanSinkron = ` Data sudah tersimpan di perangkat ini; sinkronisasi akan dicoba otomatis (${
            err instanceof Error ? err.message : "gagal menghubungi database"
          }).`;
        }
      }
      setFeedback({
        tone: report.gagal.length > 0 || catatanSinkron ? "warning" : "success",
        message: describeImportReport(report, "guru") + catatanSinkron,
      });
      setShowImportModal(false);
      await loadData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Impor Excel gagal.",
      });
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
    setFeedback({
      tone: "success",
      message: result.path
        ? `${label} berhasil disimpan di: ${result.path}`
        : `${label} berhasil diunduh.`,
    });
  };

  const handleExport = async () => {
    try {
      reportSaved(
        await exportTeachers(filteredTeachers, shiftList),
        "Data guru",
      );
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Gagal mengekspor data.",
      });
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      reportSaved(await downloadTeacherTemplate(shiftList), "Template impor");
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal mengunduh template.",
      });
    }
  };

  // Gerbang area: setiap halaman lain melakukan hal yang sama. Backend sudah
  // menegakkan izinnya lewat require_permission/requireWebPermission, tetapi
  // tanpa ini halaman data guru tetap terbuka lewat URL bagi role yang tidak
  // berhak dan hanya menampilkan banner error.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-slate-400 font-mono animate-pulse">
            Memuat Data Guru &amp; PTK...
          </p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "guru")) redirect("/forbidden");

  const statusTabs: readonly TabItem<FilterStatus>[] = [
    {
      id: "",
      label: "Semua",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.semua})
        </span>
      ),
    },
    {
      id: "Aktif",
      label: "Aktif",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.aktif})
        </span>
      ),
    },
    {
      id: "Nonaktif",
      label: "Nonaktif",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.nonaktif})
        </span>
      ),
    },
  ];

  const extraFilterCount = [filterKepegawaian, filterShift].filter(
    Boolean,
  ).length;

  const resetExtraFilters = () => {
    setFilterKepegawaian("");
    setFilterShift("");
  };

  const resetAllFilters = () => {
    setSearch("");
    setInstantSearch(null);
    setFilterUnit("");
    setFilterStatus("");
    resetExtraFilters();
    setSortBy("terbaru");
  };

  const filterChips: FilterChipItem[] = [
    ...(effectiveSearch
      ? [
          {
            id: "search",
            label: "Cari",
            value: effectiveSearch,
            onRemove: () => {
              setSearch("");
              setInstantSearch("");
            },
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
              shiftList.find((s) => String(s.id_shift) === filterShift)
                ?.nama_shift || filterShift,
            ),
            onRemove: () => setFilterShift(""),
          },
        ]
      : []),
  ];

  const importExportItems: MenuDropdownItem[] = [
    ...(canManage
      ? [
          {
            id: "import-excel",
            label: bulkWorking ? "Memproses Impor…" : "Import Excel",
            subtitle: "Impor data & unduh template .xlsx",
            icon: "upload" as const,
            disabled: bulkWorking,
            onClick: () => setShowImportModal(true),
          },
        ]
      : []),
    {
      id: "export-excel",
      label: "Export Excel",
      subtitle: `Ekspor ${filteredTeachers.length} baris yang tampil`,
      icon: "download",
      onClick: () => void handleExport(),
    },
  ];

  const aksiLainnyaItems: MenuDropdownItem[] = [
    {
      id: "muat-ulang",
      label: "Muat Ulang",
      subtitle: "Segarkan daftar guru dari database",
      icon: "refresh",
      onClick: () => void loadData(),
    },
    {
      id: "cetak-id-card",
      label: "Cetak ID Card",
      subtitle: "Buka halaman cetak kartu personil",
      icon: "document",
      href: "/id-cards",
    },
  ];

  return (
    <AppShell>
      <div className="flex w-full flex-1 flex-col gap-5">
        <PageHeader
          eyebrow="PTK"
          title="Guru & PTK"
          description="Direktori tenaga pendidik, nomor telepon, dan pemetaan mata pelajaran."
          actions={
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <MenuDropdown
                triggerLabel="Import / Export"
                triggerAriaLabel="Menu Import dan Export Excel"
                triggerIcon="upload"
                items={importExportItems}
              />
              <MenuDropdown
                triggerLabel="Aksi Lainnya"
                triggerAriaLabel="Menu Aksi Lainnya"
                triggerIcon="more-vertical"
                items={aksiLainnyaItems}
              />
              {canManage ? (
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent shadow-lg shadow-sky-950/60 transition hover:bg-sky-600 active:scale-95"
                >
                  <span>+ Tambah Guru</span>
                </button>
              ) : null}
            </div>
          }
        />

        {feedback ? (
          <FeedbackBanner
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          >
            {feedback.message}
          </FeedbackBanner>
        ) : null}

        {/* Tab Status Keaktifan */}
        <TabBar
          tabs={statusTabs}
          value={filterStatus}
          onChange={setFilterStatus}
          idPrefix="status-guru"
          ariaLabel="Filter status keaktifan guru"
          panelId="panel-guru-table"
        />

        {/* Bar Filter 1 Baris + Chip Filter Aktif */}
        <div className="space-y-2.5">
          <form
            data-tanpa-konfirmasi
            onSubmit={(event) => {
              event.preventDefault();
              setInstantSearch(search.trim());
            }}
            className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 font-sans text-xs shadow-md"
          >
            <div className="relative min-w-[220px] flex-1">
              <Icon
                name="search"
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              />
              <input
                aria-label="Cari guru"
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setInstantSearch(null);
                }}
                placeholder="Cari nama, NIP, NUPTK, mapel, atau email..."
                className="min-h-10 w-full rounded-xl border border-slate-800 bg-slate-950 pl-10 pr-9 text-xs text-white outline-none transition placeholder:text-slate-400 focus:border-sky-500"
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Hapus pencarian"
                  onClick={() => {
                    setSearch("");
                    setInstantSearch("");
                  }}
                  className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <Icon name="x" className="size-3.5" />
                </button>
              ) : null}
            </div>

            <PilihCari
              value={filterUnit}
              onChange={(e) => setFilterUnit(e.target.value)}
              aria-label="Filter berdasarkan unit"
              className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Unit</option>
              <option value={TANPA_UNIT}>(Tanpa unit)</option>
              {unitOptions.map((nama) => (
                <option key={nama} value={nama}>
                  {nama}
                </option>
              ))}
            </PilihCari>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as "terbaru" | "nama_asc" | "nama_desc",
                )
              }
              aria-label="Urutkan daftar guru"
              className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="terbaru">Urut: Terbaru</option>
              <option value="nama_asc">Urut: Nama A–Z</option>
              <option value="nama_desc">Urut: Nama Z–A</option>
            </select>

            <PopoverFilter
              activeCount={extraFilterCount}
              onReset={resetExtraFilters}
            >
              <div className="space-y-1">
                <label
                  htmlFor="filter-kepegawaian-guru"
                  className="block text-[11px] font-semibold text-slate-300"
                >
                  Status Kepegawaian
                </label>
                <select
                  id="filter-kepegawaian-guru"
                  aria-label="Filter status kepegawaian"
                  value={filterKepegawaian}
                  onChange={(e) => setFilterKepegawaian(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
                >
                  <option value="">Semua Kepegawaian</option>
                  <option value="PNS">PNS</option>
                  <option value="PPPK">PPPK</option>
                  <option value="GTY">GTY (Tetap Yayasan)</option>
                  <option value="GTT">GTT (Tidak Tetap)</option>
                  <option value="Honorer">Honorer</option>
                  <option value="Kontrak">Kontrak</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-shift-guru"
                  className="block text-[11px] font-semibold text-slate-300"
                >
                  Shift Kerja
                </label>
                <select
                  id="filter-shift-guru"
                  aria-label="Filter shift kerja"
                  value={filterShift}
                  onChange={(e) => setFilterShift(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
                >
                  <option value="">Semua Shift</option>
                  {shiftList.map((s) => (
                    <option key={String(s.id_shift)} value={String(s.id_shift)}>
                      {shiftLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </PopoverFilter>
          </form>

          <ChipFilterAktif chips={filterChips} onResetAll={resetAllFilters} />
        </div>

        {canManage ? (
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
        ) : null}

        {/* Directory Table (Compact 6 Columns + Checkbox) */}
        <div
          id="panel-guru-table"
          className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/40 px-5 py-3 font-sans text-xs text-slate-400">
            <span>
              Menampilkan{" "}
              <strong className="font-mono text-slate-200">
                {filteredTeachers.length}
              </strong>{" "}
              guru
              {filterStatus ? ` (${filterStatus})` : ""}
            </span>
            {isRefreshing ? (
              <span className="inline-flex items-center gap-1.5 text-sky-400">
                <span className="size-2.5 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                Memperbarui…
              </span>
            ) : effectiveSearch ? (
              <span className="text-sky-400">
                Pencarian: &quot;{effectiveSearch}&quot;
              </span>
            ) : null}
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center space-y-3 py-20">
              <div className="size-8 animate-spin rounded-full border-4 border-sky-500 border-t-transparent" />
              <p className="font-mono text-xs text-slate-400">
                Memuat direktori guru...
              </p>
            </div>
          ) : (
            <div className="max-h-[65vh] overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left font-sans text-xs">
                <thead className="sticky-col-header sticky top-0 z-20 border-b border-slate-800 text-slate-400 shadow-md">
                  <tr>
                    {canManage ? (
                      <th className="sticky-col-header w-10 p-3.5">
                        <input
                          type="checkbox"
                          aria-label="Pilih semua guru yang tampil"
                          className="size-4 accent-sky-400"
                          checked={
                            idGuruTampil.length > 0 &&
                            idGuruTampil.every((id) => terpilih.includes(id))
                          }
                          onChange={() =>
                            setTerpilih((prev) =>
                              alihkanSemuaTampil(prev, idGuruTampil),
                            )
                          }
                        />
                      </th>
                    ) : null}
                    <th className="sticky-col-header sticky left-0 top-0 z-30 border-r border-slate-800/70 p-3.5">
                      Guru
                    </th>
                    <th className="sticky-col-header p-3.5">
                      Mapel &amp; Penempatan
                    </th>
                    <th className="sticky-col-header p-3.5">Shift Kerja</th>
                    <th className="sticky-col-header p-3.5">Kontak</th>
                    <th className="sticky-col-header p-3.5">Status &amp; QR</th>
                    <th className="sticky-col-header sticky right-0 top-0 z-30 border-l border-slate-800/70 p-3.5 text-center shadow-md">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManage ? 7 : 6}
                        className="p-12 text-center text-slate-500"
                      >
                        Tidak ada data guru yang cocok dengan filter pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((item) => {
                      const id = String(item.id_guru);
                      const nama = String(item.nama || "-");
                      const gelar = item.gelar ? `, ${String(item.gelar)}` : "";
                      const isAktif =
                        String(item.status_aktif || "Aktif") === "Aktif";
                      const qrSiap =
                        String(item.status_qr || "Belum") === "Generated" ||
                        Boolean(item.token_absensi);
                      const shiftObj = shiftList.find(
                        (s) => Number(s.id_shift) === Number(item.id_shift),
                      );
                      const shiftText = shiftObj
                        ? shiftLabel(shiftObj)
                        : `Shift #${String(item.id_shift || 1)}`;
                      const nipText = String(item.nip || "").trim();
                      const nuptkText = String(item.nuptk || "").trim();
                      const subIdText =
                        nipText || nuptkText
                          ? `NIP ${nipText || "-"} · NUPTK ${nuptkText || "-"}`
                          : `ID ${id}`;

                      return (
                        <tr
                          key={id}
                          className="transition hover:bg-slate-800/40"
                        >
                          {canManage ? (
                            <td className="w-10 p-3.5">
                              <input
                                type="checkbox"
                                aria-label={`Pilih ${nama}`}
                                className="size-4 accent-sky-400"
                                checked={terpilih.includes(id)}
                                onChange={() =>
                                  setTerpilih((prev) => alihkanSatu(prev, id))
                                }
                              />
                            </td>
                          ) : null}

                          {/* 1. Guru (sticky left) */}
                          <td className="sticky-col-surface sticky left-0 z-10 border-r border-slate-800/60 p-3.5">
                            <div className="flex min-w-[210px] items-center gap-3">
                              <PersonnelAvatar
                                idUnik={id}
                                nama={nama}
                                punyaFoto={punyaFoto.has(id)}
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setDetailGuru(item)}
                                  className="block max-w-[220px] truncate text-left text-xs font-bold text-white transition hover:text-sky-400 hover:underline focus-visible:underline focus-visible:outline-none"
                                >
                                  {nama}
                                  {gelar}
                                </button>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                  {subIdText}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* 2. Mapel & Penempatan */}
                          <td className="p-3.5">
                            <div className="whitespace-nowrap font-semibold text-slate-200">
                              {String(item.spesialisasi_mapel || "Umum")}
                            </div>
                            <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-400">
                              {String(item.status_kepegawaian || "Honorer")}
                              {item.unit ? ` · ${String(item.unit)}` : ""}
                            </div>
                          </td>

                          {/* 3. Shift Kerja */}
                          <td className="whitespace-nowrap p-3.5 font-medium text-slate-200">
                            {shiftText}
                          </td>

                          {/* 4. Kontak */}
                          <td className="p-3.5">
                            <div className="whitespace-nowrap font-mono text-slate-300">
                              {String(item.no_hp || "-")}
                            </div>
                            {item.email ? (
                              <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-400">
                                {String(item.email)}
                              </div>
                            ) : null}
                          </td>

                          {/* 5. Status & QR */}
                          <td className="whitespace-nowrap p-3.5">
                            <div className="flex flex-col items-start gap-1">
                              {item.id_keluar ? (
                                <span
                                  title={PESAN_HAPUS_GURU_KELUAR}
                                  className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300"
                                >
                                  Keluar{" "}
                                  {formatDisplayDate(
                                    item.tanggal_selesai_aktif,
                                  )}
                                </span>
                              ) : (
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                    isAktif
                                      ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                                      : "border-rose-500/40 bg-rose-500/20 text-rose-300"
                                  }`}
                                >
                                  {String(item.status_aktif || "Aktif")}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] ${
                                  qrSiap ? "text-emerald-400" : "text-amber-400"
                                }`}
                              >
                                {qrSiap ? (
                                  <Icon name="check" className="size-3" />
                                ) : null}
                                {qrSiap ? "QR Siap" : "Belum QR"}
                              </span>
                            </div>
                          </td>

                          {/* 6. Aksi (sticky right) */}
                          <td className="sticky-col-surface sticky right-0 z-10 whitespace-nowrap border-l border-slate-800/60 p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleShowQr(item)}
                                aria-label={`Lihat QR ${nama}`}
                                title="Tampilkan Barcode QR"
                                className="grid size-8 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-emerald-300 transition hover:bg-slate-700"
                              >
                                <Icon name="scanner" className="size-4" />
                              </button>
                              {canManage ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(item)}
                                  aria-label={`Edit ${nama}`}
                                  title="Edit Profil"
                                  className="grid size-8 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-amber-300 transition hover:bg-slate-700"
                                >
                                  <Icon name="edit" className="size-4" />
                                </button>
                              ) : null}
                              <MenuDropdown
                                triggerAriaLabel={`Aksi lainnya untuk ${nama}`}
                                triggerIcon="more-vertical"
                                showChevron={false}
                                triggerClassName="grid size-8 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 transition hover:bg-slate-700"
                                items={[
                                  {
                                    id: "detail",
                                    label: "Lihat Detail",
                                    icon: "eye",
                                    onClick: () => setDetailGuru(item),
                                  },
                                  ...(canManage
                                    ? [
                                        {
                                          id: "hapus",
                                          label: "Hapus Guru",
                                          subtitle: item.id_keluar
                                            ? "Tercatat keluar — kelola di Kepegawaian"
                                            : undefined,
                                          icon: "trash" as const,
                                          tone: "danger" as const,
                                          disabled: Boolean(item.id_keluar),
                                          onClick: () => handleDeleteRow(item),
                                        },
                                      ]
                                    : []),
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Drawer Detail Guru */}
        <DrawerDetailGuru
          guru={detailGuru}
          shiftList={shiftList}
          canManage={canManage}
          onClose={() => setDetailGuru(null)}
          onShowQr={(row) => void handleShowQr(row)}
          onEdit={handleOpenEdit}
          onDelete={handleDeleteRow}
        />

        {/* Modal Import Excel Guru */}
        <ModalImportGuru
          isOpen={showImportModal}
          bulkWorking={bulkWorking}
          onClose={() => setShowImportModal(false)}
          onDownloadTemplate={() => void handleDownloadTemplate()}
          onSelectFile={(file) => void handleImport(file)}
        />

        {/* Modal Form Tambah/Edit Guru */}
        {showModal ? (
          <Modal
            isOpen={true}
            onClose={() => setShowModal(false)}
            title={
              isEditing ? "Edit Data Guru / PTK" : "Tambah Guru / PTK Baru"
            }
            maxWidth="max-w-xl"
          >
            <form
              onSubmit={(e) => void handleSave(e)}
              className="flex flex-col gap-4 py-2"
            >
              <IsianGuru
                formData={formData}
                setFormData={setFormData}
                unitList={unitList}
                shiftList={shiftList}
                isEditing={isEditing}
                statusTerkunci={statusTerkunci}
                sudahKeluar={sudahKeluar}
              />

              <div className="border-t border-white/10 pt-4">
                <PersonnelPhotoField
                  idUnik={isEditing ? (formData.id_guru ?? "") : ""}
                  nama={formData.nama || "guru ini"}
                  onChanged={() => void muatUlangStatusFoto()}
                  onPendingChange={isEditing ? undefined : setFotoBaru}
                />
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-sky-700 px-5 py-2 text-sm font-bold text-on-accent shadow-lg shadow-sky-500/20 hover:bg-sky-600 disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Profil"}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}

        {/* QR Code Preview Modal */}
        {qrModalData ? (
          <Modal
            isOpen={true}
            onClose={() => setQrModalData(null)}
            title="Kartu Barcode QR Guru"
            maxWidth="max-w-sm"
          >
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <div className="relative size-64 overflow-hidden rounded-2xl bg-white p-3 shadow-2xl">
                <Image
                  src={qrModalData.qrPng}
                  alt={`QR Absensi ${qrModalData.nama}`}
                  fill
                  unoptimized
                  className="object-contain p-2"
                />
              </div>
              <div>
                <h4 className="text-base font-black text-white">
                  {qrModalData.nama}
                </h4>
                <div className="mt-1.5 flex flex-col gap-0.5 font-mono text-xs">
                  <span className="text-sky-400">
                    ID Unik: {qrModalData.id_guru}
                  </span>
                  <span className="text-slate-400">
                    Kode Karyawan: {qrModalData.kode_karyawan}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Arahkan barcode ini ke kamera terminal pemindai saat tiba atau
                pulang sekolah.
              </p>
              <button
                type="button"
                onClick={() => setQrModalData(null)}
                className="mt-2 w-full rounded-xl bg-slate-800 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
              >
                Tutup
              </button>
            </div>
          </Modal>
        ) : null}
      </div>
      {dialogKonfirmasi}
    </AppShell>
  );
}
