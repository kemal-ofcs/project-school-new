"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  type TerapkanMassal,
  UbahMassal,
} from "@/components/personnel/UbahMassal";
import {
  ModalDapodikSiswa,
  useDapodikSiswa,
  useEksporDapodikSiswa,
  useImporDapodikSiswa,
} from "@/components/siswa/DapodikSiswa";
import { SiswaBulkActionsModal } from "@/components/siswa/SiswaBulkActionsModal";
import { SiswaCard } from "@/components/siswa/SiswaCard";
import { SiswaDetailModal } from "@/components/siswa/SiswaDetailModal";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { openWhatsAppChat } from "@/lib/client/open-url";
import {
  describeImportReport,
  downloadStudentTemplate,
  exportStudents,
  readStudentWorkbook,
  runPersonnelImport,
} from "@/lib/client/personnel-workbook";
import { employeeQrPayload } from "@/lib/client/qr-code";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getDaftarRombel,
  getDaftarTahunAjaran,
  getDaftarUnit,
} from "@/lib/gateways/academic";
import { simpanFotoPersonilBaru } from "@/lib/gateways/personnel-photo";
import { getDaftarShift } from "@/lib/gateways/shift";
import {
  getSiswaCredentialStatus,
  resetSiswaPassword,
  type SiswaCredentialStatus,
} from "@/lib/gateways/siswa-credential";
import {
  getDaftarSiswa,
  hapusSiswa,
  type SiswaInput,
  simpanSiswa,
} from "@/lib/gateways/student";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import {
  getWaliCredentialStatus,
  resetWaliPassword,
  type WaliCredentialStatus,
} from "@/lib/gateways/wali-credential";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import {
  BELUM_TAHUN_AKTIF,
  cocokFilterTahun,
  draftSiswaDariBaris,
  labelRombel,
  labelTahunAjaran,
  opsiFilterUnit,
  STATUS_SISWA,
  type StatusSiswa,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";

type FilterStatusTab =
  | "semua"
  | "aktif"
  | "lulus"
  | "pindah"
  | "keluar"
  | "drop-out";

type SortOrder = "terbaru" | "nama_asc" | "nama_desc";

const TAB_KE_STATUS: Record<FilterStatusTab, "" | StatusSiswa> = {
  semua: "",
  aktif: "Aktif",
  lulus: "Lulus",
  pindah: "Pindah",
  keluar: "Keluar",
  "drop-out": "Drop Out",
};

function emptyForm(idRombel = "", idShift?: number): SiswaInput {
  return {
    id_siswa: "",
    kode_karyawan: "",
    nama_lengkap: "",
    nis: "",
    nisn: "",
    jenis_kelamin: "L",
    id_rombel: idRombel,
    nama_wali: "",
    no_whatsapp_wali: "",
    alamat: "",
    angkatan: new Date().getFullYear(),
    status: "Aktif",
    id_shift: idShift,
    unit: "",
  };
}

/**
 * Direktori Peserta Didik (Mobile).
 *
 * Dua lapis RBAC seperti halaman Karyawan: `students.view` untuk membuka
 * halaman, `students.manage` untuk tombol tambah/ubah/hapus. Backend tetap
 * menegakkan keduanya — gerbang di sini hanya lapisan kedua.
 */
export default function SiswaMobilePage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const canView = canAccessArea(user, "siswa");
  const canManage = hasPermission(user, "students.manage");
  const canResetWali = hasPermission(user, "students.reset_wali_password");
  // Data DAPODIK memuat NIK dan penghasilan orang tua: izin PMB, bukan izin siswa.
  const canLihatDapodik = hasPermission(user, "pmb.view");
  const canUbahDapodik = canManage && hasPermission(user, "pmb.manage");
  const [dapodikSiswa, setDapodikSiswa] = useState<Record<
    string,
    unknown
  > | null>(null);

  const [siswa, setSiswa] = useState<Record<string, unknown>[]>([]);
  const [rombel, setRombel] = useState<Record<string, unknown>[]>([]);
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
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 250);
  const [filterRombel, setFilterRombel] = useState("");
  const [tahunList, setTahunList] = useState<Record<string, unknown>[]>([]);
  // null = belum dimuat; sesudahnya bawaan tahun aktif (atau semua bila tidak ada).
  const [filterTahun, setFilterTahun] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<FilterStatusTab>("semua");
  const [filterUnit, setFilterUnit] = useState("");
  const [filterShift, setFilterShift] = useState("");
  const [sortBy, setSortBy] = useState<SortOrder>("terbaru");
  const [terpilih, setTerpilih] = useState<string[]>([]);

  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SiswaInput>(emptyForm());
  // Berdiri sendiri, bukan diturunkan dari `form.id_siswa` — sejak ID bisa
  // diketik saat menambah, ID terisi tidak lagi berarti "sedang mengubah".
  const [isEditing, setIsEditing] = useState(false);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);

  const [waliModal, setWaliModal] = useState<{
    student: Record<string, unknown>;
    tab: "wali" | "siswa";
    statusInfo: WaliCredentialStatus | null;
    loading: boolean;
    resetting: boolean;
    /** Password sementara hasil reset; hanya ada sampai modal ditutup. */
    passwordBaru: string | null;
    siswaStatusInfo: SiswaCredentialStatus | null;
    siswaResetting: boolean;
    /** Password ujian sementara hasil reset; hanya ada sampai modal ditutup. */
    siswaPasswordBaru: string | null;
  } | null>(null);

  const isSubmittingRef = useRef(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  useEffect(() => {
    if (!authLoading && !isAuthenticated) router.replace("/login");
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (isHydrated && isAuthenticated && !canView) router.replace("/dashboard");
  }, [isHydrated, isAuthenticated, canView, router]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        if (!hasLoadedOnceRef.current) setLoading(true);
        else setIsRefreshing(true);
      }
      try {
        const [sData, rData, uData, tData] = await Promise.all([
          getDaftarSiswa(filterRombel || undefined, filterTahun || undefined),
          getDaftarRombel(),
          getDaftarUnit(),
          getDaftarTahunAjaran(),
        ]);
        setSiswa(sData);
        setRombel(rData);
        setTahunList(tData);
        setFilterTahun(
          (prev) =>
            prev ??
            String(
              tData.find((t) => Number(t.is_aktif) === 1)?.id_tahun_ajaran ??
                "",
            ),
        );
        // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
        // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
        setUnitList(uData.filter((u) => Number(u.status_aktif) === 1));
        setErrorMsg(null);
        hasLoadedOnceRef.current = true;
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Data peserta didik gagal dimuat.",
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
    },
    [filterRombel, filterTahun],
  );

  useEffect(() => {
    if (isHydrated && isAuthenticated && canView) void loadData();
  }, [isHydrated, isAuthenticated, canView, loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => void loadData(true));
  }, [loadData]);

  // Pencarian dan status disaring di klien: gateway hanya menerima filter
  // rombel, dan jumlah siswa per rombel selalu jauh di bawah seribu baris.
  const idTahunAktif = String(
    tahunList.find((t) => Number(t.is_aktif) === 1)?.id_tahun_ajaran ?? "",
  );
  const tahunById = (id: unknown) =>
    tahunList.find((t) => t.id_tahun_ajaran === id);

  const siswaWithoutStatus = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return siswa.filter((item) => {
      if (!cocokFilterTahun(item, filterTahun ?? "", idTahunAktif)) {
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
      if (!q) return true;
      return [item.nama_lengkap, item.nis, item.nisn, item.nama_wali].some(
        (field) =>
          String(field ?? "")
            .toLowerCase()
            .includes(q),
      );
    });
  }, [
    siswa,
    debouncedSearch,
    filterUnit,
    filterShift,
    filterTahun,
    idTahunAktif,
  ]);

  const tabCounts = useMemo(() => {
    const counts: Record<FilterStatusTab, number> = {
      semua: siswaWithoutStatus.length,
      aktif: 0,
      lulus: 0,
      pindah: 0,
      keluar: 0,
      "drop-out": 0,
    };
    for (const item of siswaWithoutStatus) {
      const s = String(item.status || "Aktif");
      if (s === "Aktif") counts.aktif++;
      else if (s === "Lulus") counts.lulus++;
      else if (s === "Pindah") counts.pindah++;
      else if (s === "Keluar") counts.keluar++;
      else if (s === "Drop Out") counts["drop-out"]++;
    }
    return counts;
  }, [siswaWithoutStatus]);

  const filtered = useMemo(() => {
    const targetStatus = TAB_KE_STATUS[filterStatus];
    const rows = targetStatus
      ? siswaWithoutStatus.filter(
          (item) => String(item.status) === targetStatus,
        )
      : siswaWithoutStatus;
    if (sortBy === "nama_asc") {
      return [...rows].sort((a, b) =>
        String(a.nama_lengkap ?? "").localeCompare(
          String(b.nama_lengkap ?? ""),
          "id",
          { sensitivity: "base" },
        ),
      );
    }
    if (sortBy === "nama_desc") {
      return [...rows].sort((a, b) =>
        String(b.nama_lengkap ?? "").localeCompare(
          String(a.nama_lengkap ?? ""),
          "id",
          { sensitivity: "base" },
        ),
      );
    }
    return rows;
  }, [siswaWithoutStatus, filterStatus, sortBy]);

  // Daftar hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idTampil = useMemo(
    () => filtered.map((item) => String(item.id_siswa)),
    [filtered],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idTampil);
  const dapodik = useDapodikSiswa(idTampil, canLihatDapodik);
  const dapodikTargetSiswa =
    terpilih.length > 0
      ? siswa.filter((item) => terpilih.includes(String(item.id_siswa)))
      : filtered;
  const eksporDapodik = useEksporDapodikSiswa({
    siswa: dapodikTargetSiswa,
    onSelesai: ({ tone, message }) =>
      tone === "success" ? setSuccessMsg(message) : setErrorMsg(message),
  });
  const imporDapodik = useImporDapodikSiswa({
    siswa,
    onSelesai: ({ tone, message }) =>
      tone === "success" ? setSuccessMsg(message) : setErrorMsg(message),
    onTersimpan: (ids) => void dapodik.muatUlangBanyak(ids),
  });
  // Foto yang dipilih saat Tambah, disimpan setelah siswanya tercipta.
  const [fotoBaru, setFotoBaru] = useState<string | null>(null);

  const unitOptions = useMemo(
    () => opsiFilterUnit(unitList, siswa),
    [unitList, siswa],
  );

  const handleOpenDetail = useCallback((item: Record<string, unknown>) => {
    setDetail(item);
    setDetailOpen(true);
  }, []);

  const handleEnsureQrPayload = useCallback(
    async (item: Record<string, unknown>): Promise<string> => {
      if (!canManage) {
        throw new Error(
          "Barcode QR peserta didik belum diterbitkan. Minta admin menyimpan ulang data peserta didik atau menjalankan Generate QR Token Massal.",
        );
      }
      const hasil = await simpanSiswa({
        ...draftSiswaDariBaris(item),
        is_edit: true,
      });
      const payload = employeeQrPayload({
        id_unik: item.id_siswa,
        token_absensi: hasil.token_absensi,
        qr_code: hasil.qr_code,
      });
      void loadData(true);
      return payload;
    },
    [canManage, loadData],
  );

  const handleEdit = useCallback((item: Record<string, unknown>) => {
    setForm(draftSiswaDariBaris(item));
    setIsEditing(true);
    setFormOpen(true);
  }, []);

  const kolomMassal = useMemo<KolomMassal[]>(
    () => [
      {
        key: "id_rombel",
        label: "Kelas / Rombel",
        opsi: rombel.map((r) => ({
          value: String(r.id_rombel),
          label: labelRombel(r, tahunList),
        })),
      },
      {
        key: "status",
        label: "Status",
        opsi: STATUS_SISWA.map((status) => ({ value: status, label: status })),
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
      { key: "angkatan", label: "Angkatan", jenis: "angka" },
    ],
    [rombel, unitList, shifts, tahunList],
  );

  const namaSiswa = (id: string) =>
    String(
      siswa.find((item) => String(item.id_siswa) === id)?.nama_lengkap || id,
    );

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
          const item = siswa.find((row) => String(row.id_siswa) === id);
          if (!item) return { sukses: false, pesan: "tidak ada di daftar" };
          await simpanSiswa(
            {
              ...terapkanKolomMassal(draftSiswaDariBaris(item), kolom, nilai),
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
      const ringkasan = `Ubah ${kolom.label}: ${ringkasHasil(hasil, namaSiswa)}${catatanSinkron}`;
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
      const hasil = await simpanSiswa({ ...form, is_edit: isEditing });
      const peringatanFoto = isEditing
        ? null
        : await simpanFotoPersonilBaru(hasil.id_siswa, fotoBaru);
      setFotoBaru(null);
      setSuccessMsg("Data peserta didik berhasil disimpan.");
      if (peringatanFoto) setErrorMsg(peringatanFoto);
      triggerHaptic("success");
      setFormOpen(false);
      await loadData(true);
      void muatUlangStatusFoto();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan data peserta didik.",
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
        title: "Hapus profil peserta didik ini?",
        description:
          "Profil peserta didik dinonaktifkan dan hilang dari daftar rombel. Penghapusannya ikut tersinkronisasi ke seluruh perangkat.",
        preserved:
          "Riwayat absensi gerbang, presensi kelas, dan leger kehadirannya tetap tersimpan.",
        confirmLabel: "Ya, hapus",
      });
      if (!setuju) return;
      isSubmittingRef.current = true;
      try {
        await hapusSiswa(id);
        setSuccessMsg("Profil peserta didik berhasil dihapus.");
        triggerHaptic("success");
        setDetailOpen(false);
        setDetail(null);
        await loadData(true);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal menghapus peserta didik.",
        );
        triggerHaptic("error");
      } finally {
        isSubmittingRef.current = false;
      }
    },
    [canManage, konfirmasi, loadData],
  );

  const handleOpenWali = useCallback(async (item: Record<string, unknown>) => {
    const idSiswa = String(item.id_siswa);
    setWaliModal({
      student: item,
      tab: "wali",
      statusInfo: null,
      loading: true,
      resetting: false,
      passwordBaru: null,
      siswaStatusInfo: null,
      siswaResetting: false,
      siswaPasswordBaru: null,
    });
    try {
      const [status, siswaStatus] = await Promise.all([
        getWaliCredentialStatus(idSiswa),
        getSiswaCredentialStatus(idSiswa).catch(() => null),
      ]);
      setWaliModal((prev) =>
        prev && String(prev.student.id_siswa) === idSiswa
          ? {
              ...prev,
              statusInfo: status,
              siswaStatusInfo: siswaStatus,
              loading: false,
            }
          : prev,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memeriksa status akun wali.",
      );
      setWaliModal(null);
    }
  }, []);

  const handleResetSiswa = useCallback(async () => {
    if (!waliModal || !canResetWali || isSubmittingRef.current) return;
    const idSiswa = String(waliModal.student.id_siswa);
    const nama = String(waliModal.student.nama_lengkap || "siswa ini");
    const setuju = await konfirmasi({
      title: `Terbitkan sandi ujian ${nama}?`,
      description:
        "Sistem membuat kata sandi ujian acak 10 karakter dan langsung mencabut sesi ujian siswa yang masih aktif.",
      confirmLabel: "Ya, terbitkan",
    });
    if (!setuju) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setWaliModal((prev) => (prev ? { ...prev, siswaResetting: true } : null));

    try {
      const res = await resetSiswaPassword(idSiswa);
      setSuccessMsg(`Kata sandi ujian untuk ${nama} sudah dibuat.`);
      triggerHaptic("success");
      const updatedSiswaStatus = await getSiswaCredentialStatus(idSiswa).catch(
        () => null,
      );
      setWaliModal((prev) =>
        prev && String(prev.student.id_siswa) === idSiswa
          ? {
              ...prev,
              siswaStatusInfo: updatedSiswaStatus,
              siswaResetting: false,
              siswaPasswordBaru: res.password,
            }
          : prev,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menerbitkan kata sandi ujian siswa.",
      );
      triggerHaptic("error");
      setWaliModal((prev) =>
        prev ? { ...prev, siswaResetting: false } : null,
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }, [waliModal, canResetWali, konfirmasi]);

  const handleResetWali = useCallback(async () => {
    if (!waliModal || !canResetWali || isSubmittingRef.current) return;
    const idSiswa = String(waliModal.student.id_siswa);
    const nama = String(waliModal.student.nama_lengkap || "siswa ini");
    const setuju = await konfirmasi({
      title: `Reset sandi wali ${nama}?`,
      description:
        "Sistem membuat kata sandi sementara yang acak dan mencabut sesi login wali yang aktif. Kata sandi itu hanya tampil sekali di jendela ini.",
      confirmLabel: "Ya, reset",
    });
    if (!setuju) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setWaliModal((prev) => (prev ? { ...prev, resetting: true } : null));

    try {
      const res = await resetWaliPassword(idSiswa);
      // Password-nya TIDAK ditaruh di pesan sukses: pesan itu hilang sendiri
      // dalam beberapa detik, sementara password ini tidak bisa dibaca ulang.
      setSuccessMsg(`Kata sandi sementara untuk wali ${nama} sudah dibuat.`);
      triggerHaptic("success");
      const updatedStatus = await getWaliCredentialStatus(idSiswa);
      setWaliModal((prev) =>
        prev && String(prev.student.id_siswa) === idSiswa
          ? {
              ...prev,
              statusInfo: updatedStatus,
              resetting: false,
              passwordBaru: res.password,
            }
          : prev,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mereset sandi wali.",
      );
      triggerHaptic("error");
      setWaliModal((prev) => (prev ? { ...prev, resetting: false } : null));
    } finally {
      isSubmittingRef.current = false;
    }
  }, [waliModal, canResetWali, konfirmasi]);

  const handleImport = async (file: File) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    try {
      const baris = await readStudentWorkbook(file, {
        rombel,
        shifts,
      });
      const report = await runPersonnelImport(baris, (draft) =>
        simpanSiswa(draft, { tundaSinkronisasi: true }),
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
      setSuccessMsg(
        describeImportReport(report, "peserta didik") + catatanSinkron,
      );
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
      reportSaved(await exportStudents(filtered, shifts), "Data peserta didik");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengekspor data.",
      );
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      reportSaved(
        await downloadStudentTemplate({
          rombel,
          shifts,
        }),
        "Template impor",
      );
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
              className="h-24 rounded-2xl border border-white/5 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      </MobileAppShell>
    );
  }

  const statusTabs: readonly TabItem<FilterStatusTab>[] = [
    {
      id: "semua",
      label: "Semua",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.semua})
        </span>
      ),
    },
    {
      id: "aktif",
      label: "Aktif",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.aktif})
        </span>
      ),
    },
    {
      id: "lulus",
      label: "Lulus",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.lulus})
        </span>
      ),
    },
    {
      id: "pindah",
      label: "Pindah",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.pindah})
        </span>
      ),
    },
    {
      id: "keluar",
      label: "Keluar",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts.keluar})
        </span>
      ),
    },
    {
      id: "drop-out",
      label: "Drop Out",
      badge: (
        <span className="ml-1 font-mono text-[11px] opacity-80">
          ({tabCounts["drop-out"]})
        </span>
      ),
    },
  ];

  const extraFilterCount = [
    filterTahun !== null && filterTahun !== idTahunAktif ? filterTahun : "",
    filterRombel,
    filterUnit,
    filterShift,
    sortBy !== "terbaru" ? sortBy : "",
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSearch("");
    setFilterStatus("semua");
    setFilterTahun(idTahunAktif);
    setFilterRombel("");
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
    ...(filterTahun !== null && filterTahun !== idTahunAktif
      ? [
          {
            id: "tahun",
            label: "Tahun Ajaran",
            value:
              filterTahun === ""
                ? "Semua Tahun"
                : filterTahun === BELUM_TAHUN_AKTIF
                  ? "Belum di tahun aktif"
                  : labelTahunAjaran(tahunById(filterTahun)) || filterTahun,
            onRemove: () => setFilterTahun(idTahunAktif),
          },
        ]
      : []),
    ...(filterRombel
      ? [
          {
            id: "rombel",
            label: "Rombel",
            value: (() => {
              const r = rombel.find(
                (item) => String(item.id_rombel) === filterRombel,
              );
              return r ? labelRombel(r, tahunList) : filterRombel;
            })(),
            onRemove: () => setFilterRombel(""),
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
            Peserta Didik
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            {loading ? "Memuat data..." : `${filtered.length} peserta didik`}
            {isRefreshing ? (
              <span className="inline-block size-2.5 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
            ) : null}
          </p>
        </div>
        {canManage || canLihatDapodik ? (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={bulkWorking || eksporDapodik.proses}
              onClick={() => {
                triggerHaptic("light");
                setBulkMenuOpen(true);
              }}
              aria-label="Menu aksi lainnya"
              className="grid size-10 place-items-center rounded-2xl border border-white/10 bg-slate-900/70 text-slate-200 transition active:scale-90 disabled:opacity-50"
            >
              <Icon name="more-vertical" className="size-5" />
            </button>
            {canManage ? (
              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => {
                  setForm(
                    emptyForm(
                      rombel[0] ? String(rombel[0].id_rombel) : "",
                      shifts[0] ? Number(shifts[0].id_shift) : undefined,
                    ),
                  );
                  setIsEditing(false);
                  setFotoBaru(null);
                  setFormOpen(true);
                  triggerHaptic("light");
                }}
                aria-label="Tambah peserta didik baru"
                className="grid size-10 place-items-center rounded-2xl bg-sky-600 text-on-accent shadow-lg shadow-sky-500/30 transition-all hover:brightness-110 active:scale-90 disabled:opacity-50"
              >
                <Icon
                  name={bulkWorking ? "refresh" : "plus"}
                  className={`size-5 ${bulkWorking ? "animate-spin" : ""}`}
                />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {canLihatDapodik && canUbahDapodik ? imporDapodik.elemenImpor : null}

      {canLihatDapodik && dapodik.galat ? (
        <p className="mb-3 text-[11px] text-amber-300">
          Data DAPODIK belum bisa dimuat: {dapodik.galat}
        </p>
      ) : null}

      {/* ── Aksi Massal dalam Modal Sheet ── */}
      {canManage || canLihatDapodik ? (
        <SiswaBulkActionsModal
          isOpen={bulkMenuOpen}
          onClose={() => setBulkMenuOpen(false)}
          bulkWorking={bulkWorking}
          canManage={canManage}
          canLihatDapodik={canLihatDapodik}
          canUbahDapodik={canUbahDapodik}
          exportCount={filtered.length}
          dapodikExportCount={dapodikTargetSiswa.length}
          dapodikBusy={eksporDapodik.proses || imporDapodik.membaca}
          onImportFile={(file) => void handleImport(file)}
          onDownloadTemplate={() => void handleDownloadTemplate()}
          onExport={() => void handleExport()}
          onExportDapodik={() => void eksporDapodik.ekspor()}
          onImportDapodik={() => imporDapodik.pilihBerkas()}
        />
      ) : null}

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

      {/* ── Tab Status Peserta Didik ── */}
      {filterTahun && idTahunAktif && filterTahun !== idTahunAktif ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-200">
          <span>
            <strong>Mode Arsip:</strong> Posisi rombel{" "}
            {String(tahunById(filterTahun)?.nama_tahun ?? filterTahun)}{" "}
            {String(tahunById(filterTahun)?.semester ?? "")} (baca-saja).
          </span>
          <button
            type="button"
            onClick={() => setFilterTahun(idTahunAktif)}
            className="rounded-lg border border-amber-400/50 bg-slate-900/70 px-2.5 py-1 font-semibold text-amber-200"
          >
            Tahun Aktif
          </button>
        </div>
      ) : null}
      <TabBar
        tabs={statusTabs}
        value={filterStatus}
        onChange={setFilterStatus}
        idPrefix="mobile-status-siswa"
        ariaLabel="Filter status peserta didik"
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
            aria-label="Cari peserta didik"
            id="search-siswa"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIPD, NISN, atau wali..."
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
          aria-label="Buka filter peserta didik"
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
        titleId="mobile-filter-siswa-title"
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
              htmlFor="mobile-filter-tahun-siswa"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Tahun Ajaran
            </label>
            <PilihCari
              id="mobile-filter-tahun-siswa"
              value={filterTahun ?? ""}
              onChange={(e) => setFilterTahun(e.target.value)}
              aria-label="Saring berdasarkan tahun ajaran"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Tahun Ajaran</option>
              <option value={BELUM_TAHUN_AKTIF}>Belum di tahun aktif</option>
              {tahunList.map((t) => (
                <option
                  key={String(t.id_tahun_ajaran)}
                  value={String(t.id_tahun_ajaran)}
                >
                  {labelTahunAjaran(t)}
                  {Number(t.is_aktif) === 1 ? " (aktif)" : ""}
                </option>
              ))}
            </PilihCari>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-rombel-siswa"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Kelas / Rombel
            </label>
            <PilihCari
              id="mobile-filter-rombel-siswa"
              value={filterRombel}
              onChange={(e) => setFilterRombel(e.target.value)}
              aria-label="Saring berdasarkan rombel"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Rombel</option>
              {rombel.map((r) => (
                <option key={String(r.id_rombel)} value={String(r.id_rombel)}>
                  {labelRombel(r, tahunList)}
                </option>
              ))}
            </PilihCari>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-filter-unit-siswa"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Unit
            </label>
            <PilihCari
              id="mobile-filter-unit-siswa"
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
              htmlFor="mobile-filter-shift-siswa"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Shift / Jam Scan
            </label>
            <select
              id="mobile-filter-shift-siswa"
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
              htmlFor="mobile-sort-siswa"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Urutkan
            </label>
            <select
              id="mobile-sort-siswa"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOrder)}
              aria-label="Urutkan daftar peserta didik"
              className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="terbaru">Urut: Terbaru</option>
              <option value="nama_asc">Urut: Nama A–Z</option>
              <option value="nama_desc">Urut: Nama Z–A</option>
            </select>
          </div>
        </div>
      </Modal>

      {canManage ? (
        <div className="mb-3">
          <UbahMassal
            id="massal-siswa"
            terpilih={terpilih}
            namaDari={namaSiswa}
            satuan="peserta didik"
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
              filterStatus !== "semua" ||
              filterRombel ||
              filterUnit ||
              filterShift ||
              (filterTahun !== null && filterTahun !== idTahunAktif)
                ? "Tidak ada peserta didik yang sesuai filter"
                : "Belum ada data peserta didik"}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {search ||
              filterStatus !== "semua" ||
              filterRombel ||
              filterUnit ||
              filterShift ||
              (filterTahun !== null && filterTahun !== idTahunAktif)
                ? "Coba ubah filter atau kata kunci pencarian"
                : canManage
                  ? "Tambah lewat tombol + atau impor dari berkas Excel/CSV"
                  : "Belum ada peserta didik yang terdaftar"}
            </p>
          </div>
          {search ||
          filterStatus !== "semua" ||
          filterRombel ||
          filterUnit ||
          filterShift ||
          (filterTahun !== null && filterTahun !== idTahunAktif) ? (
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
            const id = String(item.id_siswa);
            const kartu = (
              <SiswaCard
                key={id}
                siswa={item}
                tahunList={tahunList}
                onOpenDetail={handleOpenDetail}
                punyaFoto={punyaFoto.has(id)}
                canLihatDapodik={canLihatDapodik}
                dapodikBaris={dapodik.peta.get(id)}
              />
            );
            return canManage ? (
              <div key={id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Pilih ${String(item.nama_lengkap)}`}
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

      {/* ── Modal Detail Peserta Didik ── */}
      <SiswaDetailModal
        siswa={detail}
        tahunList={tahunList}
        shifts={shifts}
        canManage={canManage}
        canResetWali={canResetWali}
        canLihatDapodik={canLihatDapodik}
        dapodikBaris={
          detail ? dapodik.peta.get(String(detail.id_siswa)) : undefined
        }
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
        onEdit={handleEdit}
        onDelete={(id) => void handleDelete(id)}
        onOpenWali={(item) => void handleOpenWali(item)}
        onOpenDapodik={(item) => setDapodikSiswa(item)}
        onEnsureQrPayload={handleEnsureQrPayload}
        onPhotoChanged={() => void muatUlangStatusFoto()}
      />

      {formOpen ? (
        <Modal
          isOpen
          onClose={() => setFormOpen(false)}
          title={isEditing ? "Ubah Data Peserta Didik" : "Tambah Peserta Didik"}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit();
            }}
            className="flex flex-col gap-3 py-1"
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-slate-300">
                ID Unik
                <input
                  value={form.id_siswa ?? ""}
                  readOnly={isEditing}
                  disabled={isEditing}
                  placeholder="Kosongkan untuk otomatis"
                  onChange={(e) =>
                    setForm((p) => ({ ...p, id_siswa: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 font-mono text-sm text-white outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:text-slate-400"
                />
                <span className="mt-1 block text-[10px] font-normal text-slate-500">
                  {isEditing
                    ? "ID tidak dapat diubah; kunci absensi & QR."
                    : "Boleh diisi sendiri. Kosongkan untuk otomatis."}
                </span>
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                Kode Personil
                <input
                  value={form.kode_karyawan ?? ""}
                  placeholder="Kosongkan untuk otomatis (NIS/ID)"
                  onChange={(e) =>
                    setForm((p) => ({ ...p, kode_karyawan: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 font-mono text-sm text-white outline-none focus:border-sky-500"
                />
                <span className="mt-1 block text-[10px] font-normal text-slate-500">
                  Kode personil di data induk & kartu.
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
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              >
                <option value="">Tidak ditentukan</option>
                {unitList.map((u) => (
                  <option key={String(u.id_unit)} value={String(u.nama_unit)}>
                    {String(u.nama_unit)}
                  </option>
                ))}
              </PilihCari>
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Nama Lengkap
              <input
                required
                value={form.nama_lengkap}
                onChange={(e) =>
                  setForm((p) => ({ ...p, nama_lengkap: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-slate-300">
                NIS
                <input
                  value={form.nis ?? ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nis: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
                />
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                NISN
                <input
                  value={form.nisn ?? ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nisn: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
                />
              </label>
            </div>
            <label className="text-[11px] font-semibold text-slate-300">
              Rombel
              <PilihCari
                required
                value={form.id_rombel}
                onChange={(e) =>
                  setForm((p) => ({ ...p, id_rombel: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              >
                <option value="">Pilih rombel...</option>
                {rombel.map((r) => (
                  <option key={String(r.id_rombel)} value={String(r.id_rombel)}>
                    {labelRombel(r, tahunList)}
                  </option>
                ))}
              </PilihCari>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-semibold text-slate-300">
                Jenis Kelamin
                <select
                  value={form.jenis_kelamin ?? "L"}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      jenis_kelamin: e.target.value === "P" ? "P" : "L",
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
                >
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </label>
              <label className="text-[11px] font-semibold text-slate-300">
                Angkatan
                <input
                  type="number"
                  value={form.angkatan ?? new Date().getFullYear()}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, angkatan: Number(e.target.value) }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
                />
              </label>
            </div>
            <label className="text-[11px] font-semibold text-slate-300">
              Nama Wali
              <input
                value={form.nama_wali ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, nama_wali: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              WhatsApp Wali
              <input
                inputMode="tel"
                placeholder="08xxxxxxxxxx"
                value={form.no_whatsapp_wali ?? ""}
                onChange={(e) =>
                  setForm((p) => ({ ...p, no_whatsapp_wali: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-300">
              Status
              <select
                value={form.status ?? "Aktif"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              >
                {STATUS_SISWA.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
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
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-sky-500 disabled:opacity-60"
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
                    ? "Belum ada shift. Buat shift khusus peserta didik di menu Shift."
                    : "Scan masuk hanya diterima di sekitar jam masuk shift ini.")}
              </span>
            </label>
            <div className="mt-1 border-t border-white/10 pt-3 text-xs">
              <PersonnelPhotoField
                idUnik={isEditing ? (form.id_siswa ?? "") : ""}
                nama={form.nama_lengkap || "siswa ini"}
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
                className="flex-1 rounded-xl bg-sky-700 py-2.5 text-sm font-black text-on-accent active:scale-95"
              >
                Simpan
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
      {dialogKonfirmasi}
      {waliModal ? (
        <Modal
          isOpen
          onClose={() => setWaliModal(null)}
          title="Akun Portal Wali & Ujian"
          subtitle={String(waliModal.student.nama_lengkap ?? "")}
        >
          <div className="flex flex-col gap-3 py-2 text-xs">
            <div className="flex gap-1.5 rounded-xl border border-white/10 bg-slate-900/60 p-1">
              <button
                type="button"
                onClick={() =>
                  setWaliModal((prev) =>
                    prev ? { ...prev, tab: "wali" } : null,
                  )
                }
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  waliModal.tab === "wali"
                    ? "bg-sky-600 text-on-accent"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                Akun Wali
              </button>
              <button
                type="button"
                onClick={() =>
                  setWaliModal((prev) =>
                    prev ? { ...prev, tab: "siswa" } : null,
                  )
                }
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  waliModal.tab === "siswa"
                    ? "bg-sky-600 text-on-accent"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                Akun Ujian Siswa
              </button>
            </div>
            {waliModal.loading ? (
              <div className="flex flex-col items-center justify-center py-6 text-slate-400">
                <div className="size-6 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                <p className="mt-2 text-[11px]">Memeriksa status...</p>
              </div>
            ) : waliModal.tab === "siswa" ? (
              <>
                <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3">
                  <div className="text-[11px] text-slate-400">
                    Status Akun Ujian (/siswa)
                  </div>
                  <div className="mt-1 font-semibold text-white">
                    {waliModal.siswaStatusInfo?.status === "terbit" ? (
                      <span className="text-emerald-400">Sudah Terbit</span>
                    ) : (
                      <span className="text-amber-400">Belum Diterbitkan</span>
                    )}
                  </div>
                </div>

                {waliModal.siswaPasswordBaru ? (
                  <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-400">
                      Kata Sandi Ujian Siswa
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-sky-300 select-all">
                      {waliModal.siswaPasswordBaru}
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400">
                      Siswa masuk di /siswa memakai NIPD/NISN dan sandi ini.
                      Sesi ujian lama otomatis dicabut.
                    </p>
                  </div>
                ) : (
                  <p className="rounded-xl border border-white/10 bg-slate-900/60 p-3 text-[11px] text-slate-400">
                    Kata sandi ujian disimpan terenkripsi. Tekan Terbitkan /
                    Reset Sandi untuk membuat kata sandi baru (10 karakter
                    acak).
                  </p>
                )}

                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setWaliModal(null)}
                    className="flex-1 rounded-xl border border-white/10 bg-slate-800 py-2 text-xs font-semibold text-slate-300"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    disabled={waliModal.siswaResetting}
                    onClick={() => void handleResetSiswa()}
                    className="flex-1 rounded-xl bg-amber-500 py-2 text-xs font-bold text-slate-950 shadow-md transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    {waliModal.siswaResetting
                      ? "Menerbitkan..."
                      : waliModal.siswaStatusInfo?.status === "terbit"
                        ? "Reset Sandi Ujian"
                        : "Terbitkan Sandi Ujian"}
                  </button>
                </div>
              </>
            ) : waliModal.statusInfo ? (
              <>
                <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3">
                  <div className="text-[11px] text-slate-400">Status Akun</div>
                  <div className="mt-1 font-semibold text-white">
                    {waliModal.statusInfo.status === "diubah" ? (
                      <span className="text-emerald-400">
                        Sandi Sudah Diubah Wali
                      </span>
                    ) : waliModal.statusInfo.status === "bawaan" ? (
                      <span className="text-amber-400">
                        Masih Kata Sandi Sementara
                      </span>
                    ) : (
                      <span className="text-sky-400">Belum Diterbitkan</span>
                    )}
                  </div>
                </div>

                {waliModal.passwordBaru ? (
                  <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-400">
                      Kata Sandi Sementara
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-sky-300 select-all">
                      {waliModal.passwordBaru}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        const siswa = waliModal.student;
                        void openWhatsAppChat(
                          String(siswa.no_whatsapp_wali ?? ""),
                          `Kata sandi sementara portal wali untuk ${String(siswa.nama_lengkap ?? "ananda")}: ${waliModal.passwordBaru}\n\nMasuk dengan NIS/NISN anak dan kata sandi ini, lalu buat kata sandi Anda sendiri.`,
                        ).then((terbuka) => {
                          if (!terbuka) {
                            setErrorMsg(
                              "WhatsApp tidak bisa dibuka. Periksa nomor WhatsApp wali di data peserta didik.",
                            );
                          }
                        });
                      }}
                      className="mt-2 min-h-11 w-full rounded-xl bg-emerald-600 px-3 text-xs font-bold text-on-accent"
                    >
                      Kirim ke WhatsApp wali
                    </button>
                    <p className="mt-1 text-[10px] text-slate-400">
                      Hanya tampil sampai jendela ditutup. Wali wajib
                      menggantinya saat pertama kali masuk portal.
                    </p>
                  </div>
                ) : (
                  <p className="rounded-xl border border-white/10 bg-slate-900/60 p-3 text-[11px] text-slate-400">
                    Kata sandi wali tidak bisa dilihat. Bila wali lupa dan tidak
                    bisa masuk dengan kode WhatsApp, tekan Reset Sandi untuk
                    membuat kata sandi sementara.
                  </p>
                )}

                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setWaliModal(null)}
                    className="flex-1 rounded-xl border border-white/10 bg-slate-800 py-2 text-xs font-semibold text-slate-300"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    disabled={waliModal.resetting}
                    onClick={() => void handleResetWali()}
                    className="flex-1 rounded-xl bg-amber-500 py-2 text-xs font-bold text-slate-950 shadow-md transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    {waliModal.resetting ? "Mereset..." : "Reset Sandi"}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </Modal>
      ) : null}
      {dapodikSiswa ? (
        <ModalDapodikSiswa
          baris={dapodik.peta.get(String(dapodikSiswa.id_siswa))}
          bisaUbah={canUbahDapodik}
          onClose={() => setDapodikSiswa(null)}
          onTersimpan={(message) => {
            void dapodik.muatUlang(String(dapodikSiswa.id_siswa));
            setDapodikSiswa(null);
            setSuccessMsg(message);
          }}
          siswa={dapodikSiswa}
        />
      ) : null}
    </MobileAppShell>
  );
}
