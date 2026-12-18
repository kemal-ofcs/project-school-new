"use client";

import Image from "next/image";
import { redirect } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DrawerDetailKaryawan } from "@/components/karyawan/DrawerDetailKaryawan";
import { ModalImportKaryawan } from "@/components/karyawan/ModalImportKaryawan";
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
import { IsianKaryawan } from "@/components/personnel/IsianKaryawan";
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
import { saveFileWithPicker } from "@/lib/client/download";
import {
  downloadEmployeeTemplate,
  exportEmployees,
  readEmployeeWorkbook,
} from "@/lib/client/employee-workbook";
import { describeImportReport } from "@/lib/client/personnel-workbook";
import { createQrPng, employeeQrPayload } from "@/lib/client/qr-code";
import { useAuth } from "@/lib/context/AuthContext";
import { getDaftarUnit } from "@/lib/gateways/academic";
import {
  gantiTokenKartu,
  generateTokenMassal,
  getDaftarKaryawan,
  importKaryawanMassal,
  type KaryawanInput,
  tambahKaryawan,
  toggleStatusKaryawan,
  updateKaryawan,
} from "@/lib/gateways/employee";
import { muatOrgKepegawaian, type OrgKepegawaian } from "@/lib/gateways/hris";
import { getDaftarIdCard } from "@/lib/gateways/id-card";
import { simpanFotoPersonilBaru } from "@/lib/gateways/personnel-photo";
import { getDaftarShift } from "@/lib/gateways/shift";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import { formatDisplayDate } from "@/lib/utils/date-display";
import { PESAN_SUDAH_KELUAR } from "@/lib/validations/hr-keluar";
import {
  draftKaryawanDariBaris,
  opsiFilterUnit,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";
import {
  createEmployeeIdentifiers,
  firstValidationMessage,
  validateEmployeeDraft,
} from "@/lib/validations/stabilization";

export default function KaryawanPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "employees.manage");

  const [karyawanList, setKaryawanList] = useState<Record<string, unknown>[]>(
    [],
  );
  const [shiftList, setShiftList] = useState<Record<string, unknown>[]>([]);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const [search, setSearch] = useState<string>("");
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [instantSearch, setInstantSearch] = useState<string | null>(null);
  const effectiveSearch =
    instantSearch !== null ? instantSearch : debouncedSearch;
  const [filterStatus, setFilterStatus] = useState<"" | "Aktif" | "Nonaktif">(
    "",
  );
  const [filterBackup, setFilterBackup] = useState<string>("");
  const [filterDivisi, setFilterDivisi] = useState<string>("");
  const [allDivisions, setAllDivisions] = useState<string[]>([]);
  const [filterUnit, setFilterUnit] = useState<string>("");
  const [filterJenis, setFilterJenis] = useState<string>("");
  const [filterShift, setFilterShift] = useState<string>("");
  const [sortBy, setSortBy] = useState<"terbaru" | "nama_asc" | "nama_desc">(
    "terbaru",
  );
  const [terpilih, setTerpilih] = useState<string[]>([]);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);

  const [konfirmasiGantiToken, setKonfirmasiGantiToken] = useState(false);
  const [qrPreview, setQrPreview] = useState<{
    id: string;
    nama: string;
    png: string;
  } | null>(null);
  const [detailKaryawan, setDetailKaryawan] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [bulkWorking, setBulkWorking] = useState(false);

  // Modal State
  const [showModal, setShowModal] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editId, setEditId] = useState<string | null>(null);
  const editKeluar = karyawanList.some(
    (k) => isEditing && k.id_unik === editId && Boolean(k.id_keluar),
  );
  const [formData, setFormData] = useState<KaryawanInput>({
    id_unik: "",
    kode_karyawan: "",
    nama: "",
    divisi: "",
    jabatan_status: "",
    no_hp: "",
    lp: "L",
    id_shift: 1,
    status_aktif: "Aktif",
    tanggal_daftar: new Date().toLocaleDateString("en-CA"),
    catatan: "",
    jenis_personil: "Pegawai",
    tanggal_mulai_aktif: new Date().toLocaleDateString("en-CA"),
    tanggal_selesai_aktif: "",
    email: "",
    id_bagian: "",
    id_jabatan: "",
    id_atasan: "",
  });
  // Master bagian/jabatan untuk suntingan massal (HRIS Fase 1a).
  const [orgMaster, setOrgMaster] = useState<OrgKepegawaian | null>(null);
  useEffect(() => {
    muatOrgKepegawaian()
      .then(setOrgMaster)
      .catch(() => setOrgMaster(null));
  }, []);
  const [alertMsg, setAlertMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const loadMaster = useCallback(async () => {
    try {
      const [shifts, units] = await Promise.all([
        getDaftarShift(),
        getDaftarUnit(),
      ]);
      setShiftList(shifts);
      // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
      // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
      setUnitList(units.filter((u) => Number(u.status_aktif) === 1));
    } catch {
      // Master shift/unit ditangani bersama saat data karyawan dimuat.
    }
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        if (!hasLoadedOnceRef.current) setLoading(true);
        else setIsRefreshing(true);
      }
      try {
        const data = await getDaftarKaryawan({
          search: effectiveSearch || undefined,
          divisi: filterDivisi || undefined,
          hanya_pegawai: true,
        });
        setKaryawanList(data);
        const divSet = Array.from(
          new Set(
            data
              .map((k) => String(k.divisi || "").trim())
              .filter((d) => d && d !== "-"),
          ),
        ).sort();
        if (!filterDivisi && !effectiveSearch) {
          setAllDivisions(divSet);
        } else if (divSet.length > 0) {
          setAllDivisions((prev) =>
            Array.from(new Set([...prev, ...divSet])).sort(),
          );
        }
        hasLoadedOnceRef.current = true;
        setErrorMsg(null);
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Data karyawan belum dapat dimuat.",
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [effectiveSearch, filterDivisi],
  );

  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      void loadMaster();
    }
  }, [isHydrated, isAuthenticated, loadMaster]);

  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      void loadData();
    }
  }, [isHydrated, isAuthenticated, loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadMaster();
      void loadData(true);
    });
  }, [loadData, loadMaster]);

  // Saring filter non-status lebih dulu agar counter tab Semua/Aktif/Nonaktif
  // selalu sinkron dengan pencarian & filter aktif.
  const karyawanTanpaStatus = useMemo(() => {
    return karyawanList.filter((row) => {
      if (
        filterBackup &&
        String(row.status_backup ?? "NORMAL") !== filterBackup
      ) {
        return false;
      }
      if (filterUnit) {
        const unitBaris = String(row.unit || "").trim();
        if (
          filterUnit === TANPA_UNIT
            ? unitBaris !== ""
            : unitBaris !== filterUnit
        ) {
          return false;
        }
      }
      if (
        filterJenis &&
        String(row.jenis_personil || "Pegawai")
          .trim()
          .toLowerCase() !== filterJenis.toLowerCase()
      ) {
        return false;
      }
      if (filterShift && String(row.id_shift ?? "") !== filterShift) {
        return false;
      }
      return true;
    });
  }, [karyawanList, filterBackup, filterUnit, filterJenis, filterShift]);

  const tabCounts = useMemo(() => {
    let aktif = 0;
    let nonaktif = 0;
    for (const row of karyawanTanpaStatus) {
      if (String(row.status_aktif || "Aktif") === "Aktif") aktif++;
      else nonaktif++;
    }
    return {
      semua: karyawanTanpaStatus.length,
      aktif,
      nonaktif,
    };
  }, [karyawanTanpaStatus]);

  const karyawanTampil = useMemo(() => {
    const filtered = filterStatus
      ? karyawanTanpaStatus.filter(
          (row) => String(row.status_aktif || "Aktif") === filterStatus,
        )
      : karyawanTanpaStatus;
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
  }, [karyawanTanpaStatus, filterStatus, sortBy]);

  // Kolom Foto hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idKaryawanTampil = useMemo(
    () => karyawanTampil.map((row) => String(row.id_unik)),
    [karyawanTampil],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idKaryawanTampil);
  // Foto yang dipilih di form Tambah, disimpan setelah karyawannya tercipta.
  const [fotoBaru, setFotoBaru] = useState<string | null>(null);

  const unitOptions = useMemo(
    () => opsiFilterUnit(unitList, karyawanList),
    [unitList, karyawanList],
  );

  const divisions = allDivisions;

  const openAddModal = () => {
    setIsEditing(false);
    setEditId(null);
    const identifiers = createEmployeeIdentifiers(crypto.randomUUID());
    const todayStr = new Date().toLocaleDateString("en-CA");
    setFormData({
      id_unik: identifiers.idUnik,
      kode_karyawan: identifiers.kodeKaryawan,
      nama: "",
      divisi: "",
      jabatan_status: "",
      id_bagian: "",
      id_jabatan: "",
      id_atasan: "",
      no_hp: "",
      lp: "L",
      id_shift: Number(shiftList[0]?.id_shift || 1),
      status_aktif: "Aktif",
      tanggal_daftar: todayStr,
      catatan: "",
      jenis_personil: "Pegawai",
      tanggal_mulai_aktif: todayStr,
      tanggal_selesai_aktif: "",
      unit: "",
      email: "",
    });
    setFormErrors({});
    setErrorMsg(null);
    setFotoBaru(null);
    setShowModal(true);
  };

  const openEditModal = (row: Record<string, unknown>) => {
    setIsEditing(true);
    const id = String(row.id_unik);
    setEditId(id);
    setFormData(draftKaryawanDariBaris(row));
    setFormErrors({});
    setErrorMsg(null);
    setShowModal(true);
  };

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
        opsi: unitList.map((u) => ({
          value: String(u.nama_unit),
          label: String(u.nama_unit),
        })),
      },
      {
        key: "id_shift",
        label: "Shift",
        jenis: "angka",
        opsi: shiftList.map((shift) => ({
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
    [unitList, shiftList, orgMaster],
  );

  const namaKaryawan = (id: string) =>
    String(karyawanList.find((row) => String(row.id_unik) === id)?.nama || id);

  const handleUbahMassal: TerapkanMassal = async (kolom, nilai, onProgres) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    setAlertMsg(null);
    setErrorMsg(null);
    try {
      const hasil = await jalankanBerurutan(
        terpilih,
        async (id) => {
          const row = karyawanList.find((item) => String(item.id_unik) === id);
          if (!row) return { sukses: false, pesan: "tidak ada di daftar" };
          if (kolom.key === "status_aktif") {
            // Jalur yang sama dengan tombol Aktif/Nonaktif per baris.
            await toggleStatusKaryawan(id, nilai as "Aktif" | "Nonaktif");
            return { sukses: true, pesan: "" };
          }
          const draft = terapkanKolomMassal(
            draftKaryawanDariBaris(row),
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
      else setAlertMsg(ringkasan);
      // Yang gagal tetap terpilih supaya bisa langsung dicoba lagi.
      setTerpilih(hasil.gagal.map((item) => item.id));
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Ubah massal gagal.");
    } finally {
      isSubmittingRef.current = false;
      setBulkWorking(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const validationErrors = validateEmployeeDraft(formData);
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      setErrorMsg(firstValidationMessage(validationErrors));
      return;
    }

    isSubmittingRef.current = true;
    try {
      if (isEditing && editId) {
        await updateKaryawan(editId, formData);
        setAlertMsg(`Data karyawan ${formData.nama} berhasil diperbarui.`);
      } else {
        await tambahKaryawan(formData);
        const peringatanFoto = await simpanFotoPersonilBaru(
          formData.id_unik,
          fotoBaru,
        );
        setFotoBaru(null);
        setAlertMsg(`Karyawan baru ${formData.nama} berhasil ditambahkan.`);
        if (peringatanFoto) setErrorMsg(peringatanFoto);
      }
      setShowModal(false);
      await loadData();
      void muatUlangStatusFoto();
      setFormErrors({});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan data.";
      setErrorMsg(msg);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleToggleStatus = async (id_unik: string, currentStatus: string) => {
    // Pegawai keluar (HRIS 4b) diaktifkan lagi hanya lewat Batalkan di
    // Kepegawaian; backend juga menolak/mempertahankan statusnya.
    if (karyawanList.some((k) => k.id_unik === id_unik && k.id_keluar)) {
      setErrorMsg(PESAN_SUDAH_KELUAR);
      return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    const nextStatus = currentStatus === "Aktif" ? "Nonaktif" : "Aktif";
    try {
      await toggleStatusKaryawan(id_unik, nextStatus);
      await loadData();
      if (detailKaryawan && detailKaryawan.id_unik === id_unik) {
        setDetailKaryawan({ ...detailKaryawan, status_aktif: nextStatus });
      }
      setAlertMsg(`Status karyawan berhasil diubah menjadi ${nextStatus}.`);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah status karyawan.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleGenerateMassal = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      const res = await generateTokenMassal();
      setAlertMsg(
        `Berhasil me-generate ${res.total_generated} token QR karyawan.`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal membuat token QR massal.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleImport = async (file: File) => {
    if (isSubmittingRef.current) return;
    setBulkWorking(true);
    isSubmittingRef.current = true;
    try {
      const baris = await readEmployeeWorkbook(file, shiftList);
      const result = await importKaryawanMassal(baris.map((b) => b.draft));
      const laporan = describeImportReport(
        {
          berhasil: result.berhasil,
          gagal: result.gagal.map((g) => ({
            baris: baris[g.index]?.baris ?? 0,
            pesan: g.pesan,
          })),
        },
        "karyawan",
      );
      if (result.gagal.length > 0) setErrorMsg(laporan);
      else setAlertMsg(laporan);
      setShowImportModal(false);
      await loadData();
    } catch (cause) {
      setErrorMsg(
        cause instanceof Error ? cause.message : "Import Excel gagal.",
      );
    } finally {
      isSubmittingRef.current = false;
      setBulkWorking(false);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const res = await downloadEmployeeTemplate(shiftList);
      if (res.cancelled) return;
      if (res.path) {
        setAlertMsg(`Template Excel berhasil disimpan di: ${res.path}`);
      } else {
        setAlertMsg("Template Excel berhasil diunduh.");
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengunduh template Excel.",
      );
    }
  };

  const handleExportEmployees = async () => {
    try {
      const res = await exportEmployees(karyawanTampil, shiftList);
      if (res.cancelled) return;
      if (res.path) {
        setAlertMsg(`Data karyawan berhasil diekspor ke: ${res.path}`);
      } else {
        setAlertMsg("Data karyawan berhasil diekspor.");
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengekspor data Excel.",
      );
    }
  };

  const handleSaveQrPng = async () => {
    if (!qrPreview) return;
    try {
      const safeNama = qrPreview.nama.replace(/[/\\?%*:|"<>]/g, "-").trim();
      const res = await saveFileWithPicker(
        qrPreview.png,
        `qr-${safeNama || qrPreview.id}.png`,
        {
          description: "Gambar QR Absensi (PNG)",
          accept: { "image/png": [".png"] },
        },
      );
      if (res.cancelled) return;
      if (res.path) {
        setAlertMsg(`QR ${qrPreview.nama} berhasil disimpan di: ${res.path}`);
      } else {
        setAlertMsg(`QR ${qrPreview.nama} berhasil disimpan.`);
      }
      setQrPreview(null);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan QR PNG.",
      );
    }
  };

  // Kartu hilang atau terfoto orang lain (T-08/T-16): token baru membuat
  // kartu lama langsung tidak bisa di-scan.
  const handleGantiToken = async () => {
    if (!qrPreview || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      const hasil = await gantiTokenKartu(qrPreview.id);
      setQrPreview({ ...qrPreview, png: await createQrPng(hasil.qr_code) });
      setKonfirmasiGantiToken(false);
      setAlertMsg(
        `Token kartu ${qrPreview.nama} sudah diganti. Kartu lama tidak berlaku lagi, cetak ulang kartunya.`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Token kartu gagal diganti.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleShowQr = async (row: Record<string, unknown>) => {
    try {
      let payload = employeeQrPayload(row);
      if (!payload) {
        const cards = await getDaftarIdCard({ search: String(row.id_unik) });
        const card = cards.find(
          (item) => String(item.id_unik) === String(row.id_unik),
        );
        payload = employeeQrPayload(card ?? {});
      }
      if (!payload) {
        throw new Error(
          "Token QR karyawan belum tersedia. Jalankan Generate QR Token Massal lalu coba lagi.",
        );
      }
      setQrPreview({
        id: String(row.id_unik),
        nama: String(row.nama),
        png: await createQrPng(payload),
      });
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "QR gagal dibuat.");
    }
  };

  if (!isHydrated || authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-slate-400 font-mono animate-pulse">
            Memuat Data Karyawan...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "karyawan")) redirect("/forbidden");

  const statusTabs: readonly TabItem<"" | "Aktif" | "Nonaktif">[] = [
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

  const extraFilterCount = [
    filterUnit,
    filterShift,
    filterJenis,
    filterBackup,
  ].filter(Boolean).length;

  const resetExtraFilters = () => {
    setFilterUnit("");
    setFilterShift("");
    setFilterJenis("");
    setFilterBackup("");
  };

  const resetAllFilters = () => {
    setSearch("");
    setInstantSearch("");
    setFilterDivisi("");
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
    ...(filterDivisi
      ? [
          {
            id: "divisi",
            label: "Divisi",
            value: filterDivisi,
            onRemove: () => setFilterDivisi(""),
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

  const importExportItems: MenuDropdownItem[] = [
    {
      id: "import-excel",
      label: bulkWorking ? "Memproses Impor…" : "Import Excel",
      subtitle: "Impor data & unduh template .xlsx",
      icon: "upload",
      disabled: bulkWorking,
      onClick: () => setShowImportModal(true),
    },
    {
      id: "export-excel",
      label: "Export Excel",
      subtitle: `Ekspor ${karyawanTampil.length} baris yang tampil`,
      icon: "download",
      onClick: () => void handleExportEmployees(),
    },
  ];

  const aksiLainnyaItems: MenuDropdownItem[] = [
    {
      id: "generate-qr",
      label: "Generate QR Massal",
      subtitle: "Buat token untuk yang belum punya",
      icon: "scanner",
      onClick: () => void handleGenerateMassal(),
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
      <PageHeader
        eyebrow="Master Data Management"
        title="Data Karyawan"
        description="Direktori pegawai dan staf kantor, penugasan shift, serta status keaktifan."
        actions={
          canManage ? (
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
              <button
                type="button"
                onClick={openAddModal}
                className="flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent shadow-lg shadow-sky-950/60 transition hover:bg-sky-600 active:scale-95"
              >
                <span>+ Tambah Karyawan</span>
              </button>
            </div>
          ) : null
        }
      />

      {/* Alert Feedback */}
      {alertMsg ? (
        <FeedbackBanner tone="success" onDismiss={() => setAlertMsg(null)}>
          {alertMsg}
        </FeedbackBanner>
      ) : null}
      {errorMsg && !showModal ? (
        <FeedbackBanner tone="error" onDismiss={() => setErrorMsg(null)}>
          {errorMsg}
        </FeedbackBanner>
      ) : null}

      {/* Tab Status Keaktifan */}
      <TabBar
        tabs={statusTabs}
        value={filterStatus}
        onChange={setFilterStatus}
        idPrefix="status-karyawan"
        ariaLabel="Filter status keaktifan karyawan"
        panelId="panel-karyawan-table"
      />

      {/* Bar Filter 1 Baris + Chip Filter Aktif */}
      <div className="space-y-2.5">
        <form
          data-tanpa-konfirmasi
          onSubmit={(event) => {
            event.preventDefault();
            setInstantSearch(search.trim());
          }}
          className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 shadow-md font-sans text-xs"
        >
          <div className="relative min-w-[220px] flex-1">
            <Icon
              name="search"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400"
            />
            <input
              aria-label="Cari karyawan"
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setInstantSearch(null);
              }}
              placeholder="Cari ID, Kode, Nama, Divisi, Email..."
              className="min-h-10 w-full rounded-xl border border-slate-800 bg-slate-950 pl-10 pr-9 text-xs text-white outline-none transition focus:border-sky-500 placeholder:text-slate-400"
            />
            {search ? (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => {
                  setSearch("");
                  setInstantSearch("");
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 grid size-6 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <Icon name="x" className="size-3.5" />
              </button>
            ) : null}
          </div>

          <PilihCari
            aria-label="Filter divisi"
            value={filterDivisi}
            onChange={(e) => setFilterDivisi(e.target.value)}
            className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
          >
            <option value="">Semua Divisi</option>
            {divisions.map((div) => (
              <option key={div} value={div}>
                {div}
              </option>
            ))}
          </PilihCari>

          <select
            aria-label="Urutkan daftar karyawan"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "terbaru" | "nama_asc" | "nama_desc")
            }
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
                htmlFor="filter-unit-karyawan"
                className="block text-[11px] font-semibold text-slate-300"
              >
                Unit
              </label>
              <PilihCari
                id="filter-unit-karyawan"
                aria-label="Filter berdasarkan unit"
                value={filterUnit}
                onChange={(e) => setFilterUnit(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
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
                htmlFor="filter-shift-karyawan"
                className="block text-[11px] font-semibold text-slate-300"
              >
                Shift Kerja
              </label>
              <select
                id="filter-shift-karyawan"
                aria-label="Filter shift kerja"
                value={filterShift}
                onChange={(e) => setFilterShift(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
              >
                <option value="">Semua Shift</option>
                {shiftList.map((s) => (
                  <option key={String(s.id_shift)} value={String(s.id_shift)}>
                    {String(s.nama_shift)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="filter-jenis-karyawan"
                className="block text-[11px] font-semibold text-slate-300"
              >
                Jenis Personil
              </label>
              <select
                id="filter-jenis-karyawan"
                aria-label="Filter jenis personil"
                value={filterJenis}
                onChange={(e) => setFilterJenis(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
              >
                <option value="">Semua Jenis Personil</option>
                <option value="Pegawai">Pegawai</option>
                <option value="Kontrak">Kontrak</option>
                <option value="Magang">Magang</option>
                <option value="Harian">Harian</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="filter-backup-karyawan"
                className="block text-[11px] font-semibold text-slate-300"
              >
                Mode Penugasan
              </label>
              <select
                id="filter-backup-karyawan"
                aria-label="Filter mode penugasan"
                value={filterBackup}
                onChange={(e) => setFilterBackup(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
              >
                <option value="">Semua Mode Penugasan</option>
                <option value="NORMAL">Karyawan Utama</option>
                <option value="BACKUP">Sedang Jadi Backup</option>
              </select>
            </div>
          </PopoverFilter>
        </form>

        <ChipFilterAktif chips={filterChips} onResetAll={resetAllFilters} />
      </div>

      {canManage ? (
        <UbahMassal
          id="massal-karyawan"
          terpilih={terpilih}
          namaDari={namaKaryawan}
          satuan="karyawan"
          kolom={kolomMassal}
          onTerapkan={handleUbahMassal}
          onKosongkan={() => setTerpilih([])}
          sibuk={bulkWorking}
        />
      ) : null}

      {/* Main Compact 6-Column Table Container */}
      <div
        id="panel-karyawan-table"
        className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3 text-xs font-sans text-slate-400 bg-slate-950/40">
          <span>
            Menampilkan{" "}
            <strong className="font-mono text-slate-200">
              {karyawanTampil.length}
            </strong>{" "}
            karyawan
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
          <div className="py-20 flex flex-col items-center justify-center space-y-3">
            <div className="w-8 h-8 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs text-slate-400 font-mono">
              Memuat data karyawan...
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[65vh]">
            <table className="w-full min-w-[920px] text-left text-xs font-sans border-collapse">
              <thead className="sticky-col-header text-slate-400 sticky top-0 z-20 border-b border-slate-800 shadow-md">
                <tr>
                  {canManage ? (
                    <th className="w-10 p-3.5 sticky-col-header">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua karyawan yang tampil"
                        className="size-4 accent-sky-400"
                        checked={
                          idKaryawanTampil.length > 0 &&
                          idKaryawanTampil.every((id) => terpilih.includes(id))
                        }
                        onChange={() =>
                          setTerpilih((prev) =>
                            alihkanSemuaTampil(prev, idKaryawanTampil),
                          )
                        }
                      />
                    </th>
                  ) : null}
                  <th className="p-3.5 sticky top-0 left-0 z-30 sticky-col-header border-r border-slate-800/70">
                    Karyawan
                  </th>
                  <th className="p-3.5 sticky-col-header">Penempatan</th>
                  <th className="p-3.5 sticky-col-header">Shift Kerja</th>
                  <th className="p-3.5 sticky-col-header">Kontak</th>
                  <th className="p-3.5 sticky-col-header">Status &amp; QR</th>
                  <th className="p-3.5 text-center sticky top-0 right-0 sticky-col-header z-30 border-l border-slate-800/70 shadow-md">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {karyawanTampil.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManage ? 7 : 6}
                      className="p-12 text-center text-slate-500"
                    >
                      Tidak ada data karyawan yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  karyawanTampil.map((row) => {
                    const idUnik = String(row.id_unik);
                    const nama = String(row.nama || "-");
                    const qrSiap =
                      String(row.status_qr || "Belum") === "Generated" ||
                      Boolean(row.token_absensi);
                    const isAktif =
                      String(row.status_aktif || "Aktif") === "Aktif";
                    const isBackup =
                      String(row.status_backup || "NORMAL") === "BACKUP";

                    return (
                      <tr
                        key={idUnik}
                        className="hover:bg-slate-800/40 transition"
                      >
                        {canManage ? (
                          <td className="w-10 p-3.5">
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${nama}`}
                              className="size-4 accent-sky-400"
                              checked={terpilih.includes(idUnik)}
                              onChange={() =>
                                setTerpilih((prev) => alihkanSatu(prev, idUnik))
                              }
                            />
                          </td>
                        ) : null}

                        {/* 1. Karyawan (sticky left) */}
                        <td className="p-3.5 sticky left-0 z-10 sticky-col-surface border-r border-slate-800/60">
                          <div className="flex items-center gap-3 min-w-[210px]">
                            <PersonnelAvatar
                              idUnik={idUnik}
                              nama={nama}
                              punyaFoto={punyaFoto.has(idUnik)}
                            />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setDetailKaryawan(row)}
                                className="block max-w-[220px] truncate text-left text-xs font-bold text-white transition hover:text-sky-400 hover:underline focus-visible:outline-none focus-visible:underline"
                              >
                                {nama}
                              </button>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                {idUnik} · {String(row.kode_karyawan || "-")}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Penempatan */}
                        <td className="p-3.5">
                          <div className="font-semibold text-slate-200 whitespace-nowrap">
                            {String(row.divisi || "-")}
                            {row.unit ? (
                              <span className="text-slate-400 font-normal">
                                {" "}
                                · {String(row.unit)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400 whitespace-nowrap">
                            {String(row.jabatan_status || "Staff")} ·{" "}
                            {String(row.jenis_personil || "Pegawai")}
                          </div>
                        </td>

                        {/* 3. Shift Kerja */}
                        <td className="p-3.5 font-medium text-slate-200 whitespace-nowrap">
                          {String(row.nama_shift || "Shift 1 Pagi")}
                        </td>

                        {/* 4. Kontak */}
                        <td className="p-3.5 font-mono text-slate-300 whitespace-nowrap">
                          {String(row.no_hp || "-")}
                        </td>

                        {/* 5. Status & QR */}
                        <td className="p-3.5 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            {row.id_keluar ? (
                              <span
                                title={PESAN_SUDAH_KELUAR}
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-rose-500/30 bg-rose-500/10 text-rose-300"
                              >
                                Keluar{" "}
                                {formatDisplayDate(row.tanggal_selesai_aktif)}
                              </span>
                            ) : canManage ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleStatus(
                                    idUnik,
                                    String(row.status_aktif),
                                  )
                                }
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition ${
                                  isAktif
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30"
                                    : "bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30"
                                }`}
                              >
                                {String(row.status_aktif || "Aktif")}
                              </button>
                            ) : (
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isAktif
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                    : "bg-rose-500/20 text-rose-300 border-rose-500/40"
                                }`}
                              >
                                {String(row.status_aktif || "Aktif")}
                              </span>
                            )}
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  qrSiap ? "text-emerald-400" : "text-amber-400"
                                }`}
                              >
                                {qrSiap ? (
                                  <Icon name="check" className="size-3" />
                                ) : null}
                                {qrSiap ? "QR Siap" : "Belum QR"}
                              </span>
                              {isBackup ? (
                                <span className="text-amber-300 font-semibold">
                                  · Backup
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </td>

                        {/* 6. Aksi (sticky right) */}
                        <td className="p-3.5 text-center whitespace-nowrap sticky right-0 z-10 sticky-col-surface border-l border-slate-800/60">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleShowQr(row)}
                              aria-label={`Lihat QR ${nama}`}
                              title="Lihat QR"
                              className="grid size-8 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-emerald-300 transition hover:bg-slate-700"
                            >
                              <Icon name="scanner" className="size-4" />
                            </button>
                            {canManage ? (
                              <button
                                type="button"
                                onClick={() => openEditModal(row)}
                                aria-label={`Edit ${nama}`}
                                title="Edit data"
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
                                  onClick: () => setDetailKaryawan(row),
                                },
                                ...(canManage && !row.id_keluar
                                  ? [
                                      {
                                        id: "toggle-status",
                                        label: isAktif
                                          ? "Nonaktifkan"
                                          : "Aktifkan",
                                        icon: isAktif
                                          ? ("x" as const)
                                          : ("check" as const),
                                        tone: isAktif
                                          ? ("danger" as const)
                                          : ("accent" as const),
                                        onClick: () =>
                                          void handleToggleStatus(
                                            idUnik,
                                            String(row.status_aktif),
                                          ),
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

      {/* DRAWER DETAIL KARYAWAN */}
      <DrawerDetailKaryawan
        karyawan={detailKaryawan}
        canManage={canManage}
        onClose={() => setDetailKaryawan(null)}
        onShowQr={(row) => void handleShowQr(row)}
        onEdit={(row) => openEditModal(row)}
        onToggleStatus={(idUnik, status) =>
          void handleToggleStatus(idUnik, status)
        }
      />

      {/* MODAL IMPORT EXCEL */}
      <ModalImportKaryawan
        isOpen={showImportModal}
        bulkWorking={bulkWorking}
        onClose={() => setShowImportModal(false)}
        onDownloadTemplate={() => void handleDownloadTemplate()}
        onSelectFile={(file) => void handleImport(file)}
      />

      {/* QR PREVIEW MODAL */}
      {qrPreview ? (
        <Modal
          title={`QR Token Absensi: ${qrPreview.nama}`}
          titleId="qr-preview-title"
          onClose={() => {
            setQrPreview(null);
            setKonfirmasiGantiToken(false);
          }}
        >
          <div className="flex flex-col items-center gap-4 text-center">
            {errorMsg ? (
              <FeedbackBanner tone="error" onDismiss={() => setErrorMsg(null)}>
                {errorMsg}
              </FeedbackBanner>
            ) : null}
            <Image
              unoptimized
              src={qrPreview.png}
              alt={`QR absensi ${qrPreview.nama}`}
              width={320}
              height={320}
              className="rounded-xl bg-white p-3 shadow-2xl"
            />
            <p className="font-mono text-xs text-slate-400 font-bold">
              NIK: {qrPreview.id}
            </p>
            <button
              type="button"
              onClick={handleSaveQrPng}
              className="rounded-xl bg-sky-700 hover:bg-sky-600 px-5 py-2.5 text-xs font-bold text-on-accent shadow-lg shadow-sky-950 transition"
            >
              Simpan QR sebagai PNG
            </button>
            {canManage ? (
              konfirmasiGantiToken ? (
                <div className="w-full space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-left">
                  <p className="text-xs leading-5 text-rose-200">
                    Kartu yang sudah dicetak untuk {qrPreview.nama} langsung
                    tidak bisa dipakai scan. Lanjutkan hanya bila kartunya
                    hilang atau terfoto orang lain, lalu cetak ulang kartunya.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGantiToken()}
                      className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-on-accent transition hover:bg-rose-400"
                    >
                      Ganti token
                    </button>
                    <button
                      type="button"
                      onClick={() => setKonfirmasiGantiToken(false)}
                      className="rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-slate-300"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setKonfirmasiGantiToken(true)}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/20"
                >
                  Ganti token kartu
                </button>
              )
            ) : null}
          </div>
        </Modal>
      ) : null}

      {/* ADD / EDIT EMPLOYEE MODAL (ALL 14 FIELDS) */}
      {showModal && canManage ? (
        <Modal
          title={
            isEditing
              ? `Edit Karyawan: ${formData.nama}`
              : "Tambah Karyawan Baru"
          }
          titleId="employee-modal-title"
          descriptionId="employee-modal-description"
          onClose={() => setShowModal(false)}
        >
          <p
            id="employee-modal-description"
            className="mb-4 text-xs leading-5 text-slate-400"
          >
            Lengkapi 14 parameter identitas kerja, kontak, shift, dan masa aktif
            karyawan.
          </p>
          {errorMsg ? (
            <FeedbackBanner tone="error" onDismiss={() => setErrorMsg(null)}>
              {errorMsg}
            </FeedbackBanner>
          ) : null}
          <form
            onSubmit={handleFormSubmit}
            className="space-y-3.5 text-xs font-mono"
          >
            <IsianKaryawan
              formData={formData}
              setFormData={setFormData}
              formErrors={formErrors}
              unitList={unitList}
              shiftList={shiftList}
              isEditing={isEditing}
              editId={editId}
              editKeluar={editKeluar}
            />

            <div className="pt-3 border-t border-slate-800">
              <PersonnelPhotoField
                idUnik={isEditing && editId ? editId : ""}
                nama={formData.nama || "karyawan ini"}
                onChanged={() => void muatUlangStatusFoto()}
                onPendingChange={isEditing ? undefined : setFotoBaru}
              />
            </div>

            <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl font-semibold hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-sky-700 text-on-accent rounded-xl font-bold hover:bg-sky-800 shadow-md shadow-sky-950 transition"
              >
                {isEditing ? "Simpan Perubahan" : "Tambah Karyawan"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
