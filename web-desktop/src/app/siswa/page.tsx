"use client";

import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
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
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { PopoverFilter } from "@/components/personnel/PopoverFilter";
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
import {
  DrawerDetailSiswa,
  statusSiswaBadgeClass,
} from "@/components/siswa/DrawerDetailSiswa";
import { ModalImportSiswa } from "@/components/siswa/ModalImportSiswa";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { openWhatsAppChat } from "@/lib/client/open-url";
import {
  describeImportReport,
  downloadStudentTemplate,
  exportStudents,
  readStudentWorkbook,
  runPersonnelImport,
} from "@/lib/client/personnel-workbook";
import { createQrPng, employeeQrPayload } from "@/lib/client/qr-code";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getDaftarRombel,
  getDaftarTahunAjaran,
  getDaftarUnit,
} from "@/lib/gateways/academic";
import { simpanFotoPersonilBaru } from "@/lib/gateways/personnel-photo";
import { getDaftarShift } from "@/lib/gateways/shift";
import {
  bulkIssueSiswaPasswords,
  getSiswaCredentialStatus,
  getSiswaCredentialsForPrinting,
  resetSiswaPassword,
  type SiswaCredentialStatus,
  type SiswaSlipCredential,
} from "@/lib/gateways/siswa-credential";
import {
  getDaftarSiswa,
  hapusSiswa,
  type SiswaInput,
  simpanSiswa,
} from "@/lib/gateways/student";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import {
  bulkIssueWaliPasswords,
  getWaliCredentialStatus,
  getWaliCredentialsForPrinting,
  resetWaliPassword,
  type WaliCredentialStatus,
  type WaliSlipCredential,
} from "@/lib/gateways/wali-credential";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import { normalizeOperatorPhone } from "@/lib/operators/contact";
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
import { isianKurangDapodik } from "@/lib/validations/siswa-dapodik";

type FilterStatusTab =
  | "semua"
  | "aktif"
  | "lulus"
  | "pindah"
  | "keluar"
  | "drop-out";

const TAB_KE_STATUS: Record<FilterStatusTab, "" | StatusSiswa> = {
  semua: "",
  aktif: "Aktif",
  lulus: "Lulus",
  pindah: "Pindah",
  keluar: "Keluar",
  "drop-out": "Drop Out",
};

export default function SiswaPage() {
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "students.manage");
  const canResetWali = hasPermission(user, "students.reset_wali_password");
  // Data DAPODIK memuat NIK dan penghasilan orang tua: izin PMB, bukan izin siswa.
  const canLihatDapodik = hasPermission(user, "pmb.view");
  const canUbahDapodik = canManage && hasPermission(user, "pmb.manage");
  const [dapodikSiswa, setDapodikSiswa] = useState<Record<
    string,
    unknown
  > | null>(null);

  const [siswaList, setSiswaList] = useState<Record<string, unknown>[]>([]);
  const [rombelList, setRombelList] = useState<Record<string, unknown>[]>([]);
  const [tahunList, setTahunList] = useState<Record<string, unknown>[]>([]);
  const [shiftList, setShiftList] = useState<Record<string, unknown>[]>([]);
  // Daftar shift menuntut `shifts.view`; tanpa izin itu halaman siswa tetap
  // jalan, tetapi pemilih jam scan WAJIB menjelaskan kenapa ia kosong.
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const [bulkWorking, setBulkWorking] = useState(false);
  const isSubmittingRef = useRef(false);

  // Filters
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 250);
  const [instantSearch, setInstantSearch] = useState<string | null>(null);
  const [filterRombel, setFilterRombel] = useState("");
  // null = belum dimuat; sesudahnya bawaan tahun aktif (atau semua bila tidak ada).
  const [filterTahun, setFilterTahun] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<FilterStatusTab>("semua");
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
  const [detailSiswa, setDetailSiswa] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  // Penanda mode edit BERDIRI SENDIRI, tidak diturunkan dari `formData.id_siswa`.
  // Sejak ID bisa diketik saat menambah, `id_siswa` yang terisi tidak lagi
  // berarti "sedang mengedit" — judul modal dan penguncian field ikut salah
  // begitu operator mengetik karakter pertama ID-nya.
  const [isEditing, setIsEditing] = useState(false);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);
  const [formData, setFormData] = useState<SiswaInput>({
    id_siswa: "",
    kode_karyawan: "",
    nama_lengkap: "",
    nis: "",
    nisn: "",
    jenis_kelamin: "L",
    id_rombel: "",
    nama_wali: "",
    no_whatsapp_wali: "",
    alamat: "",
    angkatan: new Date().getFullYear(),
    status: "Aktif",
  });

  // QR Modal State
  const [qrModalData, setQrModalData] = useState<{
    id_siswa: string;
    kode_karyawan: string;
    nama: string;
    nis: string;
    rombel: string;
    qrPng: string;
  } | null>(null);

  // Wali & Siswa Exam Credential Modal State
  const [waliModalData, setWaliModalData] = useState<{
    student: Record<string, unknown>;
    activeTab: "wali" | "siswa";
    statusInfo: WaliCredentialStatus | null;
    loading: boolean;
    resetting: boolean;
    /** Password sementara hasil reset; hanya ada sampai modal ditutup. */
    passwordBaru: string | null;
    siswaStatusInfo: SiswaCredentialStatus | null;
    siswaLoading: boolean;
    siswaResetting: boolean;
    siswaPasswordBaru: string | null;
  } | null>(null);

  // Bulk Slips Modal State
  const [showBulkSlipModal, setShowBulkSlipModal] = useState(false);
  const [bulkSlipTab, setBulkSlipTab] = useState<"wali" | "siswa">("wali");
  const [bulkSlips, setBulkSlips] = useState<WaliSlipCredential[]>([]);
  const [bulkSlipLoading, setBulkSlipLoading] = useState(false);
  const [bulkIssuing, setBulkIssuing] = useState(false);
  const [bulkSiswaSlips, setBulkSiswaSlips] = useState<SiswaSlipCredential[]>(
    [],
  );
  const [bulkSiswaLoading, setBulkSiswaLoading] = useState(false);
  const [bulkSiswaIssuing, setBulkSiswaIssuing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
        setSiswaList(sData);
        setRombelList(rData);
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
        hasLoadedOnceRef.current = true;
      } catch (err) {
        setFeedback({
          tone: "error",
          message:
            err instanceof Error
              ? err.message
              : "Gagal memuat data peserta didik.",
        });
      } finally {
        if (!silent) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
      try {
        setShiftList(await getDaftarShift());
        setShiftError(null);
      } catch (err) {
        setShiftList([]);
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
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadData(true);
    });
  }, [loadData]);

  const idTahunAktif = String(
    tahunList.find((t) => Number(t.is_aktif) === 1)?.id_tahun_ajaran ?? "",
  );
  const tahunById = (id: unknown) =>
    tahunList.find((t) => t.id_tahun_ajaran === id);

  const effectiveSearch = (instantSearch ?? debouncedSearch).trim();

  // Saring semua kriteria selain status agar counter tab Semua/Aktif/Lulus/dst akurat.
  const studentsWithoutStatus = useMemo(() => {
    const q = effectiveSearch.toLowerCase();
    return siswaList.filter((item) => {
      if (!cocokFilterTahun(item, filterTahun ?? "", idTahunAktif)) {
        return false;
      }
      const nama = String(item.nama_lengkap || "").toLowerCase();
      const nis = String(item.nis || "").toLowerCase();
      const nisn = String(item.nisn || "").toLowerCase();
      const wali = String(item.nama_wali || "").toLowerCase();

      if (
        q &&
        !nama.includes(q) &&
        !nis.includes(q) &&
        !nisn.includes(q) &&
        !wali.includes(q)
      ) {
        return false;
      }
      // "(Tanpa unit)" memang perlu bisa dipilih: tanpa itu baris yang unitnya
      // belum diisi tidak punya satu pun filter yang menampilkannya, dan justru
      // baris itulah yang perlu ditemukan untuk dilengkapi.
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
  }, [
    siswaList,
    effectiveSearch,
    filterUnit,
    filterShift,
    filterTahun,
    idTahunAktif,
  ]);

  const tabCounts = useMemo(() => {
    const counts: Record<FilterStatusTab, number> = {
      semua: studentsWithoutStatus.length,
      aktif: 0,
      lulus: 0,
      pindah: 0,
      keluar: 0,
      "drop-out": 0,
    };
    for (const item of studentsWithoutStatus) {
      const s = String(item.status || "Aktif");
      if (s === "Aktif") counts.aktif++;
      else if (s === "Lulus") counts.lulus++;
      else if (s === "Pindah") counts.pindah++;
      else if (s === "Keluar") counts.keluar++;
      else if (s === "Drop Out") counts["drop-out"]++;
    }
    return counts;
  }, [studentsWithoutStatus]);

  const filteredStudents = useMemo(() => {
    const targetStatus = TAB_KE_STATUS[filterStatus];
    const filtered = targetStatus
      ? studentsWithoutStatus.filter(
          (item) => String(item.status) === targetStatus,
        )
      : studentsWithoutStatus;
    if (sortBy === "nama_asc") {
      return [...filtered].sort((a, b) =>
        String(a.nama_lengkap || "").localeCompare(
          String(b.nama_lengkap || ""),
          "id",
        ),
      );
    }
    if (sortBy === "nama_desc") {
      return [...filtered].sort((a, b) =>
        String(b.nama_lengkap || "").localeCompare(
          String(a.nama_lengkap || ""),
          "id",
        ),
      );
    }
    return filtered;
  }, [studentsWithoutStatus, filterStatus, sortBy]);

  // Kolom Foto hanya butuh status "punya foto"; fotonya dimuat saat dibuka.
  const idSiswaTampil = useMemo(
    () => filteredStudents.map((item) => String(item.id_siswa)),
    [filteredStudents],
  );
  const { punyaFoto, muatUlang: muatUlangStatusFoto } =
    useStatusFotoPersonil(idSiswaTampil);
  const dapodik = useDapodikSiswa(idSiswaTampil, canLihatDapodik);
  const eksporDapodik = useEksporDapodikSiswa({
    siswa:
      terpilih.length > 0
        ? siswaList.filter((item) => terpilih.includes(String(item.id_siswa)))
        : filteredStudents,
    onSelesai: setFeedback,
  });
  const imporDapodik = useImporDapodikSiswa({
    siswa: siswaList,
    onSelesai: setFeedback,
    onTersimpan: (ids) => void dapodik.muatUlangBanyak(ids),
  });
  // Foto yang dipilih di form Tambah, disimpan setelah siswanya tercipta.
  const [fotoBaru, setFotoBaru] = useState<string | null>(null);

  const unitOptions = useMemo(
    () => opsiFilterUnit(unitList, siswaList),
    [unitList, siswaList],
  );

  const handleOpenAdd = () => {
    setFormData({
      id_siswa: "",
      kode_karyawan: "",
      nama_lengkap: "",
      nis: "",
      nisn: "",
      jenis_kelamin: "L",
      id_rombel: rombelList[0] ? String(rombelList[0].id_rombel) : "",
      nama_wali: "",
      no_whatsapp_wali: "",
      alamat: "",
      angkatan: new Date().getFullYear(),
      status: "Aktif",
      id_shift: shiftList[0] ? Number(shiftList[0].id_shift) : undefined,
      unit: "",
    });
    setIsEditing(false);
    setFotoBaru(null);
    setShowModal(true);
  };

  const handleOpenEdit = (item: Record<string, unknown>) => {
    setIsEditing(true);
    setFormData(draftSiswaDariBaris(item));
    setShowModal(true);
  };

  const kolomMassal = useMemo<KolomMassal[]>(
    () => [
      {
        key: "id_rombel",
        label: "Kelas / Rombel",
        opsi: rombelList.map((r) => ({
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
      { key: "angkatan", label: "Angkatan", jenis: "angka" },
    ],
    [rombelList, unitList, shiftList, tahunList],
  );

  const namaSiswa = (id: string) =>
    String(
      siswaList.find((item) => String(item.id_siswa) === id)?.nama_lengkap ||
        id,
    );

  const handleUbahMassal: TerapkanMassal = async (kolom, nilai, onProgres) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkWorking(true);
    setFeedback(null);
    try {
      const hasil = await jalankanBerurutan(
        terpilih,
        async (id) => {
          const item = siswaList.find((row) => String(row.id_siswa) === id);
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
          catatanSinkron = ` Data sudah tersimpan di perangkat ini; sinkronisasi akan dicoba otomatis (${
            err instanceof Error ? err.message : "gagal menghubungi database"
          }).`;
        }
      }
      setFeedback({
        tone: hasil.gagal.length > 0 || catatanSinkron ? "warning" : "success",
        message: `Ubah ${kolom.label}: ${ringkasHasil(hasil, namaSiswa)}${catatanSinkron}`,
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
      title: "Hapus profil peserta didik ini?",
      description:
        "Profil peserta didik dinonaktifkan dan hilang dari daftar rombel. Penghapusannya ikut tersinkronisasi ke seluruh perangkat.",
      preserved:
        "Riwayat absensi gerbang, presensi kelas, dan leger kehadirannya tetap tersimpan.",
      confirmLabel: "Ya, hapus",
    });
    if (!ok) return;

    // Penjaga klik ganda: state penanda proses baru terlihat setelah
    // render berikutnya, sehingga dua klik cepat sama-sama melewatinya.
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    try {
      await hapusSiswa(id);
      setFeedback({
        tone: "success",
        message: "Profil peserta didik berhasil dihapus.",
      });
      setDetailSiswa((prev) =>
        prev && String(prev.id_siswa) === id ? null : prev,
      );
      void loadData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus peserta didik.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleShowQr = async (item: Record<string, unknown>) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    // Isi QR dibangun helper kanonik yang sama dengan kartu karyawan dan
    // Mobile — jangan menyusunnya sendiri. Ia mengembalikan "" ketika token
    // belum ada, sehingga `createQrPng` melempar pesan jelas alih-alih
    // menghasilkan QR berisi id telanjang yang PASTI ditolak scanner (formatnya
    // wajib `id|token`).
    try {
      let payload = employeeQrPayload({ ...item, id_unik: item.id_siswa });
      if (!payload) {
        if (!canManage) {
          throw new Error(
            "Barcode QR peserta didik belum diterbitkan. Minta admin menyimpan ulang data peserta didik atau menjalankan Generate QR Token Massal.",
          );
        }
        const hasil = await simpanSiswa({
          ...draftSiswaDariBaris(item),
          is_edit: true,
        });
        payload = employeeQrPayload({
          id_unik: item.id_siswa,
          token_absensi: hasil.token_absensi,
          qr_code: hasil.qr_code,
        });
        void loadData();
      }
      const png = await createQrPng(payload, 400);
      setQrModalData({
        id_siswa: String(item.id_siswa || ""),
        kode_karyawan: String(item.kode_karyawan || item.nis || "-"),
        nama: String(item.nama_lengkap),
        nis: String(item.nis || item.nisn || "-"),
        rombel: item.tingkat
          ? `Kelas ${item.tingkat}${item.nama_rombel ? ` - ${item.nama_rombel}` : ""}`
          : String(item.nama_rombel || "-"),
        qrPng: png,
      });
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal membuat barcode QR absensi peserta didik.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      const hasil = await simpanSiswa({ ...formData, is_edit: isEditing });
      const peringatanFoto = isEditing
        ? null
        : await simpanFotoPersonilBaru(hasil.id_siswa, fotoBaru);
      setFotoBaru(null);
      setFeedback(
        peringatanFoto
          ? { tone: "warning", message: peringatanFoto }
          : {
              tone: "success",
              message: "Data profil peserta didik berhasil disimpan.",
            },
      );
      setShowModal(false);
      void loadData();
      void muatUlangStatusFoto();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan data peserta didik.",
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
      const baris = await readStudentWorkbook(file, {
        rombel: rombelList,
        shifts: shiftList,
      });
      const report = await runPersonnelImport(baris, (draft) =>
        simpanSiswa(draft, { tundaSinkronisasi: true }),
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
        message: describeImportReport(report, "peserta didik") + catatanSinkron,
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
        await exportStudents(filteredStudents, shiftList),
        "Data peserta didik",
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
      reportSaved(
        await downloadStudentTemplate({
          rombel: rombelList,
          shifts: shiftList,
        }),
        "Template impor",
      );
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal mengunduh template.",
      });
    }
  };

  const shiftById = (idShift: unknown) =>
    shiftList.find((s) => Number(s.id_shift) === Number(idShift));

  const handleCopyPassword = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Abaikan jika clipboard API tidak tersedia
    }
  };

  const handleOpenWaliCredential = async (student: Record<string, unknown>) => {
    const idSiswa = String(student.id_siswa);
    setWaliModalData({
      student,
      activeTab: "wali",
      statusInfo: null,
      loading: true,
      resetting: false,
      passwordBaru: null,
      siswaStatusInfo: null,
      siswaLoading: true,
      siswaResetting: false,
      siswaPasswordBaru: null,
    });
    try {
      const [status, siswaStatus] = await Promise.all([
        getWaliCredentialStatus(idSiswa),
        getSiswaCredentialStatus(idSiswa).catch(() => null),
      ]);
      setWaliModalData((prev) =>
        prev && String(prev.student.id_siswa) === idSiswa
          ? {
              ...prev,
              statusInfo: status,
              loading: false,
              siswaStatusInfo: siswaStatus,
              siswaLoading: false,
            }
          : prev,
      );
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memeriksa status akun portal.",
      });
      setWaliModalData(null);
    }
  };

  const handleResetSingleSiswa = async () => {
    if (!waliModalData || !canResetWali || isSubmittingRef.current) return;
    const idSiswa = String(waliModalData.student.id_siswa);
    const nama = String(waliModalData.student.nama_lengkap || "siswa ini");
    const ok = await konfirmasi({
      title: `Buat/reset kata sandi ujian untuk ${nama}?`,
      description:
        "Sistem membuat kata sandi ujian acak 10 karakter, dan seluruh sesi ujian siswa ini yang sedang aktif langsung dicabut. Kata sandi hanya tampil sekali di jendela ini.",
      preserved:
        "Akun Portal Wali Murid dan data nilai peserta didik tidak terpengaruh.",
      confirmLabel: "Ya, buat kata sandi ujian",
    });
    if (!ok) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setWaliModalData((prev) =>
      prev ? { ...prev, siswaResetting: true } : null,
    );

    try {
      const res = await resetSiswaPassword(idSiswa);
      setFeedback({
        tone: "success",
        message: `Kata sandi ujian untuk ${nama} sudah dibuat.`,
      });
      const updatedStatus = await getSiswaCredentialStatus(idSiswa);
      setWaliModalData((prev) =>
        prev && String(prev.student.id_siswa) === idSiswa
          ? {
              ...prev,
              siswaStatusInfo: updatedStatus,
              siswaResetting: false,
              siswaPasswordBaru: res.password,
            }
          : prev,
      );
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal mereset kata sandi ujian siswa.",
      });
      setWaliModalData((prev) =>
        prev ? { ...prev, siswaResetting: false } : null,
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleResetSingleWali = async () => {
    if (!waliModalData || !canResetWali || isSubmittingRef.current) return;
    const idSiswa = String(waliModalData.student.id_siswa);
    const nama = String(waliModalData.student.nama_lengkap || "siswa ini");
    const ok = await konfirmasi({
      title: `Reset kata sandi akun wali untuk ${nama}?`,
      description:
        "Sistem membuat kata sandi sementara yang acak, dan seluruh sesi login wali murid yang sedang aktif langsung dicabut. Kata sandi itu hanya tampil sekali di jendela ini.",
      preserved:
        "Data riwayat kehadiran, rekap, dan nilai peserta didik tidak terpengaruh.",
      confirmLabel: "Ya, reset kata sandi",
    });
    if (!ok) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setWaliModalData((prev) => (prev ? { ...prev, resetting: true } : null));

    try {
      const res = await resetWaliPassword(idSiswa);
      // Password-nya TIDAK ditaruh di pesan sukses: pesan itu hilang sendiri
      // dalam beberapa detik, sementara password ini tidak bisa dibaca ulang.
      setFeedback({
        tone: "success",
        message: `Kata sandi sementara untuk wali ${nama} sudah dibuat.`,
      });
      const updatedStatus = await getWaliCredentialStatus(idSiswa);
      setWaliModalData((prev) =>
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
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal mereset kata sandi akun wali.",
      });
      setWaliModalData((prev) => (prev ? { ...prev, resetting: false } : null));
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const kirimPasswordKeWali = async (
    student: Record<string, unknown>,
    password: string,
  ) => {
    const nomor = String(student.no_whatsapp_wali || "");
    const pesan = `Kata sandi sementara portal wali untuk ${String(student.nama_lengkap || "ananda")}: ${password}\n\nMasuk dengan NIPD/NISN anak dan kata sandi ini, lalu buat kata sandi Anda sendiri.`;
    if (!nomor || !(await openWhatsAppChat(nomor, pesan))) {
      setFeedback({
        tone: "error",
        message:
          "WhatsApp tidak bisa dibuka. Periksa nomor WhatsApp wali di data peserta didik.",
      });
    }
  };

  const handleOpenBulkSlips = async (tab: "wali" | "siswa" = "wali") => {
    const ids = filteredStudents.map((s) => String(s.id_siswa));
    if (ids.length === 0) {
      setFeedback({
        tone: "error",
        message: "Tidak ada peserta didik pada filter saat ini.",
      });
      return;
    }
    setBulkSlipTab(tab);
    setShowBulkSlipModal(true);
    setBulkSlipLoading(true);
    setBulkSiswaLoading(true);
    try {
      const [slips, siswaSlips] = await Promise.all([
        getWaliCredentialsForPrinting(ids),
        getSiswaCredentialsForPrinting(ids).catch(() => []),
      ]);
      setBulkSlips(slips);
      setBulkSiswaSlips(siswaSlips);
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat daftar kredensial portal.",
      });
      setShowBulkSlipModal(false);
    } finally {
      setBulkSlipLoading(false);
      setBulkSiswaLoading(false);
    }
  };

  const handleExecuteBulkIssueSiswa = async (terbitkanUlang: boolean) => {
    if (!canResetWali || isSubmittingRef.current) return;
    const ok = await konfirmasi({
      title: terbitkanUlang
        ? "Terbitkan Ulang Semua Akun Ujian Siswa?"
        : "Terbitkan Akun Ujian Siswa yang Belum Punya?",
      description: terbitkanUlang
        ? "Sistem membuat kata sandi ujian baru untuk seluruh peserta didik terpilih dan seketika mencabut sesi ujian yang masih aktif. Kartu ujian lama tidak berlaku lagi."
        : "Sistem membuat kata sandi ujian acak 10 karakter hanya untuk peserta didik terpilih yang belum memiliki akun ujian.",
      preserved: "Akun Portal Wali Murid tidak terpengaruh.",
      confirmLabel: terbitkanUlang
        ? "Ya, terbitkan ulang semua"
        : "Ya, terbitkan akun baru",
    });
    if (!ok) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkSiswaIssuing(true);

    try {
      const ids = filteredStudents.map((s) => String(s.id_siswa));
      if (ids.length === 0) {
        setFeedback({
          tone: "error",
          message: "Tidak ada peserta didik pada filter saat ini.",
        });
        return;
      }
      const res = await bulkIssueSiswaPasswords(ids, terbitkanUlang);
      setFeedback({
        tone: "success",
        message: `Kata sandi ujian dibuat untuk ${res.count} peserta didik. Cetak kartu ujian sekarang.`,
      });
      setBulkSiswaSlips(res.credentials);
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menerbitkan akun ujian siswa massal.",
      });
    } finally {
      isSubmittingRef.current = false;
      setBulkSiswaIssuing(false);
    }
  };

  const handleExecuteBulkIssue = async () => {
    if (!canResetWali || isSubmittingRef.current) return;
    const ok = await konfirmasi({
      title: "Terbitkan Kredensial Wali Massal?",
      description:
        "Sistem membuat kata sandi sementara yang acak bagi setiap peserta didik terpilih yang walinya belum mengganti kata sandi sendiri. Kata sandi hanya bisa dicetak sekarang; slip lama tidak berlaku lagi.",
      preserved:
        "Akun wali yang sudah mengganti kata sandi sendiri tidak diubah.",
      confirmLabel: "Ya, terbitkan massal",
    });
    if (!ok) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBulkIssuing(true);

    try {
      const ids = filteredStudents.map((s) => String(s.id_siswa));
      if (ids.length === 0) {
        setFeedback({
          tone: "error",
          message: "Tidak ada peserta didik pada filter saat ini.",
        });
        return;
      }
      const res = await bulkIssueWaliPasswords(ids);
      setFeedback({
        tone: "success",
        message: `Kata sandi sementara dibuat untuk ${res.count} akun wali murid. Cetak slipnya sekarang.`,
      });
      // Hanya balasan penerbitan yang membawa password; daftar cetak biasa
      // tidak bisa, karena database memegang hash-nya saja.
      setBulkSlips(res.credentials);
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menerbitkan kredensial massal.",
      });
    } finally {
      isSubmittingRef.current = false;
      setBulkIssuing(false);
    }
  };

  // Gerbang area: setiap halaman lain melakukan hal yang sama. Backend sudah
  // menegakkan izinnya lewat require_permission/requireWebPermission, tetapi
  // tanpa ini halaman data siswa tetap terbuka lewat URL bagi role yang tidak
  // berhak dan hanya menampilkan banner error.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-slate-400 font-mono animate-pulse">
            Memuat Data Peserta Didik...
          </p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "siswa")) redirect("/forbidden");

  const statusTabs: readonly TabItem<FilterStatusTab>[] = [
    {
      id: "semua",
      label: "Semua",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.semua})
        </span>
      ),
    },
    {
      id: "aktif",
      label: "Aktif",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.aktif})
        </span>
      ),
    },
    {
      id: "lulus",
      label: "Lulus",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.lulus})
        </span>
      ),
    },
    {
      id: "pindah",
      label: "Pindah",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.pindah})
        </span>
      ),
    },
    {
      id: "keluar",
      label: "Keluar",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts.keluar})
        </span>
      ),
    },
    {
      id: "drop-out",
      label: "Drop Out",
      badge: (
        <span className="ml-1.5 font-mono text-[11px] opacity-80">
          ({tabCounts["drop-out"]})
        </span>
      ),
    },
  ];

  const extraFilterCount = [filterUnit, filterShift].filter(Boolean).length;

  const resetExtraFilters = () => {
    setFilterUnit("");
    setFilterShift("");
  };

  const resetAllFilters = () => {
    setSearch("");
    setInstantSearch(null);
    setFilterRombel("");
    setFilterTahun(idTahunAktif);
    setFilterStatus("semua");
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
              const r = rombelList.find(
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
      subtitle: `Ekspor ${filteredStudents.length} baris yang tampil`,
      icon: "download",
      onClick: () => void handleExport(),
    },
    ...(canLihatDapodik && canUbahDapodik
      ? [
          {
            id: "import-dapodik",
            label: imporDapodik.membaca ? "Membaca DAPODIK…" : "Impor DAPODIK",
            subtitle: "Unggah daftar_pd atau format DAPODIK",
            icon: "upload" as const,
            disabled: imporDapodik.membaca,
            onClick: () => imporDapodik.pilihBerkas(),
          },
        ]
      : []),
    ...(canLihatDapodik
      ? [
          {
            id: "export-dapodik",
            label: eksporDapodik.proses
              ? "Menyiapkan DAPODIK…"
              : "Ekspor DAPODIK",
            subtitle:
              terpilih.length > 0
                ? `Ekspor ${terpilih.length} siswa terpilih`
                : `Ekspor ${filteredStudents.length} baris yang tampil`,
            icon: "download" as const,
            disabled: eksporDapodik.proses,
            onClick: () => void eksporDapodik.ekspor(),
          },
        ]
      : []),
  ];

  const aksiLainnyaItems: MenuDropdownItem[] = [
    ...(canResetWali
      ? [
          {
            id: "akun-portal",
            label: "Akun Portal & Cetak Slip",
            subtitle: "Kelola & cetak slip akun wali serta kartu ujian",
            icon: "lock" as const,
            onClick: () => void handleOpenBulkSlips("wali"),
          },
        ]
      : []),
    {
      id: "muat-ulang",
      label: "Muat Ulang",
      subtitle: "Segarkan daftar peserta didik dari database",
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
          eyebrow="Kesiswaan"
          title="Peserta Didik"
          description="Direktori peserta didik, rombel/kelas, kontak wali, dan penerbitan token QR."
          actions={
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <MenuDropdown
                triggerLabel="Import / Export"
                triggerAriaLabel="Menu Import dan Export"
                triggerIcon="upload"
                items={importExportItems}
              />
              <MenuDropdown
                triggerLabel="Aksi Lainnya"
                triggerAriaLabel="Menu Aksi Lainnya"
                triggerIcon="more-vertical"
                items={aksiLainnyaItems}
              />
              {hasPermission(user, "academic.transition") ? (
                <Link
                  href="/akademik?tab=transisi"
                  className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                  <span>Transisi / Naik Kelas</span>
                </Link>
              ) : null}
              {canManage ? (
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent shadow-lg shadow-sky-950/60 transition hover:bg-sky-600 active:scale-95"
                >
                  <span>+ Tambah Peserta Didik</span>
                </button>
              ) : null}
            </div>
          }
        />

        {canLihatDapodik && canUbahDapodik ? imporDapodik.elemenImpor : null}

        {filterTahun && idTahunAktif && filterTahun !== idTahunAktif ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <Icon name="calendar" className="h-4 w-4 shrink-0" />
              <span>
                <strong>Mode Arsip:</strong> Menampilkan posisi rombel historis
                untuk{" "}
                <strong className="text-white">
                  {String(tahunById(filterTahun)?.nama_tahun ?? filterTahun)}{" "}
                  {String(tahunById(filterTahun)?.semester ?? "")}
                </strong>
                . Data asli tetap tersimpan utuh.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFilterTahun(idTahunAktif)}
              className="rounded-lg border border-amber-400/50 bg-slate-900/70 px-3 py-1.5 font-semibold text-amber-200 transition hover:bg-slate-800"
            >
              Kembali ke Tahun Aktif
            </button>
          </div>
        ) : null}

        {canLihatDapodik && dapodik.galat ? (
          <p className="text-xs text-amber-300">
            Data DAPODIK belum bisa dimuat: {dapodik.galat}
          </p>
        ) : null}

        {feedback ? (
          <FeedbackBanner
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          >
            {feedback.message}
          </FeedbackBanner>
        ) : null}

        {/* Tab Status Peserta Didik */}
        <TabBar
          tabs={statusTabs}
          value={filterStatus}
          onChange={setFilterStatus}
          idPrefix="status-siswa"
          ariaLabel="Filter status peserta didik"
          panelId="panel-siswa-table"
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
                aria-label="Cari peserta didik"
                type="text"
                placeholder="Cari nama, NIPD, NISN, atau nama wali..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setInstantSearch(null);
                }}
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
              value={filterTahun ?? ""}
              onChange={(e) => setFilterTahun(e.target.value)}
              aria-label="Filter berdasarkan tahun ajaran"
              className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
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

            <PilihCari
              value={filterRombel}
              onChange={(e) => setFilterRombel(e.target.value)}
              aria-label="Filter berdasarkan rombel"
              className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-200 outline-none focus:border-sky-500"
            >
              <option value="">Semua Rombel</option>
              {rombelList.map((r) => (
                <option key={String(r.id_rombel)} value={String(r.id_rombel)}>
                  {labelRombel(r, tahunList)}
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
              aria-label="Urutkan daftar peserta didik"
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
                  htmlFor="filter-unit-siswa"
                  className="block text-[11px] font-semibold text-slate-300"
                >
                  Unit
                </label>
                <PilihCari
                  id="filter-unit-siswa"
                  value={filterUnit}
                  onChange={(e) => setFilterUnit(e.target.value)}
                  aria-label="Filter berdasarkan unit"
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
                  htmlFor="filter-shift-siswa"
                  className="block text-[11px] font-semibold text-slate-300"
                >
                  Shift / Jam Scan
                </label>
                <select
                  id="filter-shift-siswa"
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
            id="massal-siswa"
            terpilih={terpilih}
            namaDari={namaSiswa}
            satuan="peserta didik"
            kolom={kolomMassal}
            onTerapkan={handleUbahMassal}
            onKosongkan={() => setTerpilih([])}
            sibuk={bulkWorking}
          />
        ) : null}

        {/* Directory Table (Compact 5 Columns + Checkbox) */}
        <div
          id="panel-siswa-table"
          className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/40 px-5 py-3 font-sans text-xs text-slate-400">
            <span>
              Menampilkan{" "}
              <strong className="font-mono text-slate-200">
                {filteredStudents.length}
              </strong>{" "}
              peserta didik
              {TAB_KE_STATUS[filterStatus]
                ? ` (${TAB_KE_STATUS[filterStatus]})`
                : ""}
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
                Memuat direktori peserta didik...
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
                          aria-label="Pilih semua peserta didik yang tampil"
                          className="size-4 accent-sky-400"
                          checked={
                            idSiswaTampil.length > 0 &&
                            idSiswaTampil.every((id) => terpilih.includes(id))
                          }
                          onChange={() =>
                            setTerpilih((prev) =>
                              alihkanSemuaTampil(prev, idSiswaTampil),
                            )
                          }
                        />
                      </th>
                    ) : null}
                    <th className="sticky-col-header sticky left-0 top-0 z-30 border-r border-slate-800/70 p-3.5">
                      Peserta Didik
                    </th>
                    <th className="sticky-col-header p-3.5">
                      Kelas &amp; Unit
                    </th>
                    <th className="sticky-col-header p-3.5">
                      Orang Tua / Wali
                    </th>
                    <th className="sticky-col-header p-3.5">Status</th>
                    <th className="sticky-col-header sticky right-0 top-0 z-30 border-l border-slate-800/70 p-3.5 text-center shadow-md">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManage ? 6 : 5}
                        className="p-12 text-center text-slate-500"
                      >
                        Tidak ada data peserta didik yang cocok dengan filter
                        pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((item) => {
                      const id = String(item.id_siswa);
                      const nama = String(item.nama_lengkap || "-");
                      const status = String(item.status || "Aktif");
                      const waNumber = normalizeOperatorPhone(
                        String(item.no_whatsapp_wali || ""),
                      ).replace(/^\+/, "");
                      const shift = shiftById(item.id_shift);
                      const shiftText = shift
                        ? shiftLabel(shift)
                        : `Shift #${String(item.id_shift ?? "-")}`;
                      const tahunText =
                        labelTahunAjaran(tahunById(item.id_tahun_ajaran)) ||
                        "-";
                      const dapodikBaris = dapodik.peta.get(id);
                      const dapodikKurang =
                        dapodikBaris !== undefined
                          ? isianKurangDapodik(dapodikBaris).length
                          : null;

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

                          {/* 1. Peserta Didik (sticky left) */}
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
                                  onClick={() => setDetailSiswa(item)}
                                  className="block max-w-[220px] truncate text-left text-xs font-bold text-white transition hover:text-sky-400 hover:underline focus-visible:underline focus-visible:outline-none"
                                >
                                  {nama}
                                </button>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                  NIPD {String(item.nis || "-")} · NISN{" "}
                                  {String(item.nisn || "-")}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* 2. Kelas & Unit */}
                          <td className="p-3.5">
                            <div className="whitespace-nowrap font-semibold text-slate-200">
                              Kelas {String(item.tingkat || 10)} -{" "}
                              {String(item.nama_rombel || "-")}
                              {item.unit ? ` · ${String(item.unit)}` : ""}
                            </div>
                            <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-400">
                              {tahunText} · {shiftText}
                            </div>
                          </td>

                          {/* 3. Orang Tua / Wali */}
                          <td className="p-3.5">
                            <div className="max-w-[190px] truncate font-semibold text-slate-200">
                              {String(item.nama_wali || "Belum dicatat")}
                            </div>
                            {item.no_whatsapp_wali ? (
                              <a
                                href={`https://wa.me/${waNumber}`}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
                              >
                                <Icon name="whatsapp" className="size-3" />
                                <span>{String(item.no_whatsapp_wali)}</span>
                              </a>
                            ) : (
                              <span className="mt-0.5 block text-[11px] text-slate-400">
                                No WA belum ada
                              </span>
                            )}
                          </td>

                          {/* 4. Status */}
                          <td className="whitespace-nowrap p-3.5">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusSiswaBadgeClass(status)}`}
                              >
                                {status}
                              </span>
                              {canLihatDapodik && dapodikKurang !== null ? (
                                <button
                                  type="button"
                                  onClick={() => setDapodikSiswa(item)}
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold hover:underline ${
                                    dapodikKurang === 0
                                      ? "text-emerald-400"
                                      : "text-amber-400"
                                  }`}
                                >
                                  {dapodikKurang === 0 ? (
                                    <>
                                      <Icon name="check" className="size-3" />
                                      <span>DAPODIK</span>
                                    </>
                                  ) : (
                                    <span>DAPODIK -{dapodikKurang}</span>
                                  )}
                                </button>
                              ) : null}
                            </div>
                          </td>

                          {/* 5. Aksi (sticky right) */}
                          <td className="sticky-col-surface sticky right-0 z-10 whitespace-nowrap border-l border-slate-800/60 p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleShowQr(item)}
                                aria-label={`Lihat QR ${nama}`}
                                title="Tampilkan Barcode QR Absensi"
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
                                    onClick: () => setDetailSiswa(item),
                                  },
                                  ...(canResetWali
                                    ? [
                                        {
                                          id: "wali",
                                          label: "Akun Portal Wali & Ujian",
                                          icon: "lock" as const,
                                          onClick: () =>
                                            void handleOpenWaliCredential(item),
                                        },
                                      ]
                                    : []),
                                  ...(canLihatDapodik
                                    ? [
                                        {
                                          id: "dapodik",
                                          label: "Data DAPODIK",
                                          icon: "document" as const,
                                          onClick: () => setDapodikSiswa(item),
                                        },
                                      ]
                                    : []),
                                  ...(canManage
                                    ? [
                                        {
                                          id: "hapus",
                                          label: "Hapus Peserta Didik",
                                          icon: "trash" as const,
                                          tone: "danger" as const,
                                          onClick: () => void handleDelete(id),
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

        {/* Modal Form Tambah/Edit Siswa */}
        {showModal ? (
          <Modal
            isOpen={true}
            onClose={() => setShowModal(false)}
            title={
              isEditing
                ? "Edit Data Peserta Didik"
                : "Tambah Peserta Didik Baru"
            }
            maxWidth="max-w-xl"
          >
            <form
              onSubmit={(e) => void handleSave(e)}
              className="flex flex-col gap-4 py-2"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="siswa-id"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    ID Unik
                  </label>
                  <input
                    id="siswa-id"
                    type="text"
                    value={formData.id_siswa || ""}
                    readOnly={isEditing}
                    disabled={isEditing}
                    placeholder="Kosongkan untuk otomatis"
                    onChange={(e) =>
                      setFormData({ ...formData, id_siswa: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm text-slate-100 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed disabled:text-slate-400"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    {isEditing
                      ? "ID unik kunci absensi, kartu, dan QR."
                      : "Boleh diisi sendiri. Dikosongkan berarti dibuatkan sistem."}
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="siswa-kode"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Kode Personil / Karyawan
                  </label>
                  <input
                    id="siswa-kode"
                    type="text"
                    value={formData.kode_karyawan || ""}
                    placeholder="Kosongkan untuk otomatis (NIS/ID)"
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        kode_karyawan: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Kode personil di data induk & kartu nama.
                  </p>
                </div>
              </div>
              <div>
                <label
                  htmlFor="siswa-unit"
                  className="block text-xs font-semibold text-slate-300"
                >
                  Unit
                </label>
                <PilihCari
                  id="siswa-unit"
                  value={formData.unit || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, unit: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Tidak ditentukan</option>
                  {unitList.map((u) => (
                    <option
                      key={String(u.id_unit)}
                      value={String(u.nama_unit)}
                      className="bg-slate-900"
                    >
                      {String(u.nama_unit)}
                    </option>
                  ))}
                </PilihCari>
                {unitList.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Belum ada unit. Tambahkan lewat menu Akademik → Unit.
                  </p>
                ) : null}
              </div>
              <div>
                <label
                  htmlFor="siswa-nama"
                  className="block text-xs font-semibold text-slate-300"
                >
                  Nama Lengkap Peserta Didik
                </label>
                <input
                  id="siswa-nama"
                  type="text"
                  required
                  value={formData.nama_lengkap}
                  onChange={(e) =>
                    setFormData({ ...formData, nama_lengkap: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="siswa-nis"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    NIPD (Nomor Induk Peserta Didik)
                  </label>
                  <input
                    id="siswa-nis"
                    type="text"
                    value={formData.nis || ""}
                    onChange={(e) =>
                      setFormData({ ...formData, nis: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="siswa-nisn"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    NISN (Nomor Induk Siswa Nasional)
                  </label>
                  <input
                    id="siswa-nisn"
                    type="text"
                    value={formData.nisn || ""}
                    onChange={(e) =>
                      setFormData({ ...formData, nisn: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="siswa-jk"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Jenis Kelamin
                  </label>
                  <select
                    id="siswa-jk"
                    value={formData.jenis_kelamin || "L"}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        jenis_kelamin: e.target.value as "L" | "P",
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="L" className="bg-slate-900 text-slate-100">
                      Laki-laki
                    </option>
                    <option value="P" className="bg-slate-900 text-slate-100">
                      Perempuan
                    </option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label
                    htmlFor="siswa-rombel"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Kelas / Rombel
                  </label>
                  <PilihCari
                    id="siswa-rombel"
                    required
                    value={formData.id_rombel}
                    onChange={(e) =>
                      setFormData({ ...formData, id_rombel: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    {rombelList.map((r) => (
                      <option
                        key={String(r.id_rombel)}
                        value={String(r.id_rombel)}
                        className="bg-slate-900 text-slate-100"
                      >
                        {labelRombel(r, tahunList)}
                      </option>
                    ))}
                  </PilihCari>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="siswa-wali"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Nama Orang Tua / Wali
                  </label>
                  <input
                    id="siswa-wali"
                    type="text"
                    value={formData.nama_wali || ""}
                    onChange={(e) =>
                      setFormData({ ...formData, nama_wali: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="siswa-wa-wali"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    No. WhatsApp Wali Murid
                  </label>
                  <input
                    id="siswa-wa-wali"
                    type="text"
                    placeholder="08123456789"
                    value={formData.no_whatsapp_wali || ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        no_whatsapp_wali: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="siswa-angkatan"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Tahun Angkatan Masuk
                  </label>
                  <input
                    id="siswa-angkatan"
                    type="number"
                    min={2000}
                    max={2100}
                    value={formData.angkatan || 2026}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        angkatan: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="siswa-status"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Status Peserta Didik
                  </label>
                  <select
                    id="siswa-status"
                    value={formData.status || "Aktif"}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    {STATUS_SISWA.map((status) => (
                      <option
                        key={status}
                        value={status}
                        className="bg-slate-900 text-slate-100"
                      >
                        {status}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="siswa-shift"
                  className="block text-xs font-semibold text-slate-300"
                >
                  Shift / Jam Scan
                </label>
                <PilihCari
                  id="siswa-shift"
                  value={formData.id_shift ?? ""}
                  disabled={shiftList.length === 0}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      id_shift: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none disabled:opacity-60"
                >
                  {formData.id_shift === undefined ? (
                    <option value="" className="bg-slate-900 text-slate-100">
                      {formData.id_siswa
                        ? "Pertahankan shift saat ini"
                        : "Shift bawaan (shift 1)"}
                    </option>
                  ) : null}
                  {shiftList.map((s) => (
                    <option
                      key={Number(s.id_shift)}
                      value={Number(s.id_shift)}
                      className="bg-slate-900 text-slate-100"
                    >
                      {shiftLabel(s)}
                    </option>
                  ))}
                </PilihCari>
                <p className="mt-1 text-[11px] text-slate-400">
                  {shiftError ??
                    (shiftList.length === 0
                      ? "Belum ada shift. Buat shift khusus peserta didik di menu Shift agar jam scan-nya sesuai jadwal sekolah."
                      : "Scan masuk hanya diterima di sekitar jam masuk shift ini. Jam dan toleransinya diatur di menu Shift.")}
                </p>
              </div>

              <div>
                <label
                  htmlFor="siswa-alamat"
                  className="block text-xs font-semibold text-slate-300"
                >
                  Alamat Tempat Tinggal
                </label>
                <textarea
                  id="siswa-alamat"
                  rows={2}
                  value={formData.alamat || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, alamat: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="border-t border-white/10 pt-4">
                <PersonnelPhotoField
                  idUnik={isEditing ? (formData.id_siswa ?? "") : ""}
                  nama={formData.nama_lengkap || "siswa ini"}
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
                  {saving ? "Menyimpan..." : "Simpan Peserta Didik"}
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
            title="Kartu Barcode QR Peserta Didik"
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
                <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 text-xs">
                  <span className="font-mono text-slate-400">
                    ID:{" "}
                    <span className="text-slate-200">
                      {qrModalData.id_siswa}
                    </span>
                  </span>
                  <span className="font-mono text-slate-400">
                    Kode:{" "}
                    <span className="text-slate-200">
                      {qrModalData.kode_karyawan}
                    </span>
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-sky-400">
                  NIPD: {qrModalData.nis}
                </p>
                <p className="text-xs text-slate-400">{qrModalData.rombel}</p>
              </div>
              <p className="text-xs text-slate-400">
                Pindai barcode ini di scanner gerbang saat masuk dan pulang
                sekolah.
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
        {/* Modal Status & Reset Kredensial Wali + Akun Ujian Siswa */}
        {waliModalData ? (
          <Modal
            isOpen={true}
            onClose={() => setWaliModalData(null)}
            title="Kelola Akun Portal Siswa & Wali"
            subtitle={String(waliModalData.student.nama_lengkap || "")}
            maxWidth="max-w-md"
          >
            <div className="flex flex-col gap-4 py-2 text-sm">
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-slate-950/60 p-1">
                <button
                  type="button"
                  onClick={() =>
                    setWaliModalData((prev) =>
                      prev ? { ...prev, activeTab: "wali" } : null,
                    )
                  }
                  className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    waliModalData.activeTab === "wali"
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Akun Wali
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWaliModalData((prev) =>
                      prev ? { ...prev, activeTab: "siswa" } : null,
                    )
                  }
                  className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    waliModalData.activeTab === "siswa"
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Akun Ujian Siswa
                </button>
              </div>

              {waliModalData.activeTab === "wali" ? (
                waliModalData.loading ? (
                  <div className="flex flex-col items-center justify-center py-8 text-slate-400">
                    <div className="size-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                    <p className="mt-2 text-xs">
                      Memeriksa status akun wali...
                    </p>
                  </div>
                ) : waliModalData.statusInfo ? (
                  <>
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                      <div className="text-xs text-slate-400">
                        Status Akun Portal
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        {waliModalData.statusInfo.status === "diubah" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-400">
                            <span className="size-1.5 rounded-full bg-emerald-400" />
                            Kata Sandi Sudah Diubah Wali
                          </span>
                        ) : waliModalData.statusInfo.status === "bawaan" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-400">
                            <span className="size-1.5 rounded-full bg-amber-400" />
                            Masih Kata Sandi Sementara
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-400">
                            <span className="size-1.5 rounded-full bg-sky-400" />
                            Belum Diterbitkan
                          </span>
                        )}
                      </div>
                      {waliModalData.statusInfo.changedAt ? (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Terakhir diubah: {waliModalData.statusInfo.changedAt}
                        </p>
                      ) : null}
                    </div>

                    {waliModalData.passwordBaru ? (
                      <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-400">
                            Kata Sandi Sementara
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyPassword(
                                waliModalData.passwordBaru || "",
                                "single",
                              )
                            }
                            className="min-h-11 px-2 text-xs font-medium text-sky-400 hover:underline"
                          >
                            {copiedId === "single" ? "Tersalin!" : "Salin"}
                          </button>
                        </div>
                        <div className="mt-2 rounded-xl border border-white/5 bg-slate-900 px-3 py-2 font-mono text-base font-bold text-sky-300 select-all">
                          {waliModalData.passwordBaru}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void kirimPasswordKeWali(
                              waliModalData.student,
                              waliModalData.passwordBaru || "",
                            )
                          }
                          className="mt-3 min-h-11 w-full rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-500"
                        >
                          Kirim ke WhatsApp wali
                        </button>
                        <p className="mt-2 text-[11px] text-slate-400">
                          Kata sandi ini hanya tampil sampai jendela ditutup.
                          Wali wajib menggantinya saat pertama kali masuk
                          portal.
                        </p>
                      </div>
                    ) : (
                      <p className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-xs text-slate-400">
                        Kata sandi wali tidak bisa dilihat, karena sistem hanya
                        menyimpan sidik kriptografisnya. Bila wali lupa dan
                        tidak bisa masuk dengan kode WhatsApp, buat kata sandi
                        sementara dengan tombol di bawah.
                      </p>
                    )}

                    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-xs text-amber-200/90">
                      <div className="flex items-start gap-2">
                        <Icon
                          name="alert"
                          className="mt-0.5 size-4 shrink-0 text-amber-400"
                        />
                        <div>
                          <span className="font-bold text-amber-300">
                            Peringatan Reset:
                          </span>{" "}
                          Mereset membuat kata sandi sementara baru dan{" "}
                          <strong>
                            seketika mengeluarkan (revoke) semua sesi login wali
                            murid
                          </strong>{" "}
                          yang sedang aktif di perangkat lain.
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-end gap-2 border-t border-white/10 pt-4">
                      <button
                        type="button"
                        onClick={() => setWaliModalData(null)}
                        className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                      >
                        Tutup
                      </button>
                      <button
                        type="button"
                        disabled={waliModalData.resetting}
                        onClick={() => void handleResetSingleWali()}
                        className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-50"
                      >
                        <Icon name="reset" className="size-4" />
                        <span>
                          {waliModalData.resetting
                            ? "Mereset..."
                            : "Buat Kata Sandi Sementara"}
                        </span>
                      </button>
                    </div>
                  </>
                ) : null
              ) : waliModalData.siswaLoading ? (
                <div className="flex flex-col items-center justify-center py-8 text-slate-400">
                  <div className="size-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                  <p className="mt-2 text-xs">
                    Memeriksa status akun ujian siswa...
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                    <div className="text-xs text-slate-400">
                      Status Akun Ujian Siswa (/siswa)
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      {waliModalData.siswaStatusInfo?.status === "terbit" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-400">
                          <span className="size-1.5 rounded-full bg-emerald-400" />
                          Sudah Diterbitkan
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-400">
                          <span className="size-1.5 rounded-full bg-sky-400" />
                          Belum Diterbitkan
                        </span>
                      )}
                    </div>
                    {waliModalData.siswaStatusInfo?.updatedAt ? (
                      <p className="mt-2 text-[11px] text-slate-400">
                        Terakhir diperbarui:{" "}
                        {waliModalData.siswaStatusInfo.updatedAt}
                      </p>
                    ) : null}
                  </div>

                  {waliModalData.siswaPasswordBaru ? (
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400">
                          Kata Sandi Ujian Siswa
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPassword(
                              waliModalData.siswaPasswordBaru || "",
                              "single-siswa",
                            )
                          }
                          className="min-h-11 px-2 text-xs font-medium text-sky-400 hover:underline"
                        >
                          {copiedId === "single-siswa" ? "Tersalin!" : "Salin"}
                        </button>
                      </div>
                      <div className="mt-2 rounded-xl border border-white/5 bg-slate-900 px-3 py-2 font-mono text-base font-bold text-sky-300 select-all">
                        {waliModalData.siswaPasswordBaru}
                      </div>
                      <p className="mt-2 text-[11px] text-slate-400">
                        Siswa masuk di halaman <code>/siswa</code> dengan
                        NIS/NISN dan kata sandi ini. Kata sandi hanya tampil
                        sampai jendela ini ditutup.
                      </p>
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-xs text-slate-400">
                      Kata sandi ujian tidak bisa dibaca ulang. Jika siswa lupa
                      saat ujian berlangsung, buat kata sandi baru dengan tombol
                      di bawah.
                    </p>
                  )}

                  <div className="mt-2 flex items-center justify-end gap-2 border-t border-white/10 pt-4">
                    <button
                      type="button"
                      onClick={() => setWaliModalData(null)}
                      className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      disabled={waliModalData.siswaResetting}
                      onClick={() => void handleResetSingleSiswa()}
                      className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-50"
                    >
                      <Icon name="reset" className="size-4" />
                      <span>
                        {waliModalData.siswaResetting
                          ? "Memproses..."
                          : "Buat / Reset Sandi Ujian"}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </Modal>
        ) : null}

        {/* Modal Cetak Slip Kredensial Wali & Kartu Ujian Siswa */}
        {showBulkSlipModal ? (
          <Modal
            isOpen={true}
            onClose={() => setShowBulkSlipModal(false)}
            title={
              bulkSlipTab === "wali"
                ? "Slip Kredensial Portal Wali Murid"
                : "Kartu Peserta Ujian Siswa"
            }
            subtitle={
              bulkSlipTab === "wali"
                ? `${bulkSlips.length} peserta didik siap dicetak`
                : `${bulkSiswaSlips.length} peserta didik siap dicetak`
            }
            maxWidth="max-w-4xl"
          >
            <div className="flex flex-col gap-4 py-2 print:block print:p-0">
              <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3 print:hidden">
                <button
                  type="button"
                  onClick={() => setBulkSlipTab("wali")}
                  className={`min-h-10 rounded-xl px-4 py-1.5 text-xs font-semibold transition ${
                    bulkSlipTab === "wali"
                      ? "bg-sky-600 text-white"
                      : "border border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  Akun Wali Murid
                </button>
                <button
                  type="button"
                  onClick={() => setBulkSlipTab("siswa")}
                  className={`min-h-10 rounded-xl px-4 py-1.5 text-xs font-semibold transition ${
                    bulkSlipTab === "siswa"
                      ? "bg-sky-600 text-white"
                      : "border border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  Akun Ujian Siswa
                </button>
              </div>

              {bulkSlipTab === "wali" ? (
                <>
                  {/* Toolbar Aksi Atas */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4 print:hidden">
                    <div className="text-xs text-slate-300">
                      Menampilkan{" "}
                      <strong className="text-white">{bulkSlips.length}</strong>{" "}
                      peserta didik sesuai filter yang aktif.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkIssuing || bulkSlipLoading}
                        onClick={() => void handleExecuteBulkIssue()}
                        className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-900/50 disabled:opacity-50"
                        title="Buatkan baris kredensial awal bagi peserta didik yang belum punya"
                      >
                        <Icon name="add" className="size-3.5" />
                        <span>
                          {bulkIssuing ? "Menerbitkan..." : "Terbitkan Massal"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          !bulkSlips.some((slip) => slip.password) ||
                          bulkSlipLoading
                        }
                        title="Slip hanya bisa dicetak tepat setelah Terbitkan Massal"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-bold text-on-accent shadow-md shadow-sky-500/20 transition hover:bg-sky-600 disabled:opacity-50"
                      >
                        <Icon name="document" className="size-3.5" />
                        <span>Cetak Slip (PDF / Printer)</span>
                      </button>
                    </div>
                  </div>

                  {/* Status Loading */}
                  {bulkSlipLoading ? (
                    <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                      <div className="size-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                      <p className="mt-2 text-xs">
                        Memuat daftar kredensial peserta didik...
                      </p>
                    </div>
                  ) : bulkSlips.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-8 text-center text-sm text-slate-400">
                      Tidak ada data peserta didik untuk dicetak. Sesuaikan
                      filter rombel atau pencarian.
                    </div>
                  ) : (
                    <>
                      {/* Container Cetak */}
                      <div
                        id="printable-wali-slips"
                        className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto p-1"
                      >
                        {bulkSlips.map((slip) => {
                          const id = slip.idSiswa;
                          return (
                            <div
                              key={id}
                              className="slip-card flex flex-col justify-between rounded-2xl border border-dashed border-white/20 bg-slate-950/80 p-4 transition"
                            >
                              <div>
                                <div className="flex items-start justify-between border-b border-white/10 pb-2.5">
                                  <div>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                                      Kredensial Portal Wali Murid
                                    </span>
                                    <h5 className="font-bold text-white text-sm">
                                      {slip.namaSiswa}
                                    </h5>
                                  </div>
                                  <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                                    {slip.unit || "Umum"}
                                  </span>
                                </div>

                                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                                  <div>
                                    <span className="text-slate-400 text-[11px]">
                                      NIPD / NISN:
                                    </span>
                                    <p className="font-mono font-medium text-slate-200">
                                      {slip.nis || "-"}
                                      {slip.nisn ? ` / ${slip.nisn}` : ""}
                                    </p>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 text-[11px]">
                                      Kelas / Rombel:
                                    </span>
                                    <p className="font-medium text-slate-200">
                                      {slip.rombel || "-"}
                                    </p>
                                  </div>
                                </div>

                                <div className="mt-3">
                                  <span className="text-slate-400 text-[11px]">
                                    Alamat Portal:
                                  </span>
                                  <p className="font-mono text-xs text-sky-300">
                                    /wali{" "}
                                    <span className="text-[10px] text-slate-400">
                                      (Menu Masuk dengan Sandi)
                                    </span>
                                  </p>
                                </div>

                                <div className="slip-password-box mt-3 rounded-xl border border-white/10 bg-slate-900/90 p-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-semibold text-slate-400">
                                      Kata Sandi Awal:
                                    </span>
                                    <span className="text-[10px] text-amber-400">
                                      {slip.status === "diubah"
                                        ? "(Sudah diganti wali)"
                                        : "(Sementara)"}
                                    </span>
                                  </div>
                                  {slip.password ? (
                                    <div className="mt-1 font-mono text-sm font-black text-amber-300 select-all tracking-wider">
                                      {slip.password}
                                    </div>
                                  ) : (
                                    <p className="mt-1 text-[11px] text-slate-400">
                                      {slip.status === "diubah"
                                        ? "Wali sudah memakai kata sandinya sendiri."
                                        : "Tekan Terbitkan Massal untuk membuat kata sandi yang bisa dicetak."}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="mt-3 border-t border-dashed border-white/10 pt-2 text-[10px] text-slate-400">
                                * Wali murid wajib mengganti kata sandi saat
                                pertama kali masuk ke portal. Harap jaga
                                kerahasiaan slip ini.
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  <div className="mt-2 flex items-center justify-end border-t border-white/10 pt-4 print:hidden">
                    <button
                      type="button"
                      onClick={() => setShowBulkSlipModal(false)}
                      className="rounded-xl border border-white/10 px-5 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                    >
                      Tutup
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4 print:hidden">
                    <div className="text-xs text-slate-300">
                      Menampilkan{" "}
                      <strong className="text-white">
                        {bulkSiswaSlips.length}
                      </strong>{" "}
                      peserta didik (
                      <span className="text-emerald-300">
                        {
                          bulkSiswaSlips.filter((s) => s.status === "terbit")
                            .length
                        }{" "}
                        sudah terbit
                      </span>
                      ,{" "}
                      <span className="text-amber-300">
                        {
                          bulkSiswaSlips.filter((s) => s.status === "belum_ada")
                            .length
                        }{" "}
                        belum punya
                      </span>
                      ).
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          bulkSiswaIssuing ||
                          bulkSiswaLoading ||
                          filteredStudents.length === 0
                        }
                        onClick={() => void handleExecuteBulkIssueSiswa(false)}
                        className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-900/50 disabled:opacity-50"
                      >
                        <Icon name="add" className="size-3.5" />
                        <span>
                          {bulkSiswaIssuing
                            ? "Menerbitkan..."
                            : "Terbitkan Belum Punya"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={bulkSiswaIssuing || bulkSiswaLoading}
                        onClick={() => void handleExecuteBulkIssueSiswa(true)}
                        className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-900/50 disabled:opacity-50"
                      >
                        <Icon name="reset" className="size-3.5" />
                        <span>Terbitkan Ulang Semua</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          !bulkSiswaSlips.some((slip) => slip.password) ||
                          bulkSiswaLoading
                        }
                        title="Kartu ujian hanya bisa dicetak tepat setelah penerbitan"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-bold text-on-accent shadow-md shadow-sky-500/20 transition hover:bg-sky-600 disabled:opacity-50"
                      >
                        <Icon name="document" className="size-3.5" />
                        <span>Cetak Kartu Ujian (PDF / Printer)</span>
                      </button>
                    </div>
                  </div>

                  {bulkSiswaLoading ? (
                    <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                      <div className="size-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                      <p className="mt-2 text-xs">
                        Memuat daftar akun ujian peserta didik...
                      </p>
                    </div>
                  ) : bulkSiswaSlips.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-8 text-center text-sm text-slate-400">
                      Tidak ada data peserta didik untuk dicetak. Sesuaikan
                      filter rombel atau pencarian.
                    </div>
                  ) : (
                    <div
                      id="printable-wali-slips"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto p-1"
                    >
                      {bulkSiswaSlips.map((slip) => (
                        <div
                          key={slip.idSiswa}
                          className="slip-card flex flex-col justify-between rounded-2xl border border-dashed border-white/20 bg-slate-950/80 p-4 transition"
                        >
                          <div>
                            <div className="flex items-start justify-between border-b border-white/10 pb-2.5">
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                                  KARTU PESERTA UJIAN
                                </span>
                                <h5 className="font-bold text-white text-sm">
                                  {slip.namaSiswa}
                                </h5>
                              </div>
                              <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                                {slip.unit || "Umum"}
                              </span>
                            </div>

                            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <span className="text-slate-400 text-[11px]">
                                  NIPD / NISN:
                                </span>
                                <p className="font-mono font-medium text-slate-200">
                                  {slip.nis || "-"}
                                  {slip.nisn ? ` / ${slip.nisn}` : ""}
                                </p>
                              </div>
                              <div>
                                <span className="text-slate-400 text-[11px]">
                                  Kelas / Rombel:
                                </span>
                                <p className="font-medium text-slate-200">
                                  {slip.rombel || "-"}
                                </p>
                              </div>
                            </div>

                            <div className="mt-3">
                              <span className="text-slate-400 text-[11px]">
                                Alamat Portal Ujian:
                              </span>
                              <p className="font-mono text-xs text-sky-300">
                                /siswa
                              </p>
                            </div>

                            <div className="slip-password-box mt-3 rounded-xl border border-white/10 bg-slate-900/90 p-2.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-semibold text-slate-400">
                                  Kata Sandi Ujian:
                                </span>
                                <span className="text-[10px] text-amber-400">
                                  {slip.status === "terbit"
                                    ? "(Sudah terbit)"
                                    : "(Belum ada)"}
                                </span>
                              </div>
                              {slip.password ? (
                                <div className="mt-1 font-mono text-sm font-black text-amber-300 select-all tracking-wider">
                                  {slip.password}
                                </div>
                              ) : (
                                <p className="mt-1 text-[11px] text-slate-400">
                                  {slip.status === "terbit"
                                    ? "Kata sandi tersimpan aman. Gunakan Terbitkan Ulang Semua bila perlu mencetak ulang."
                                    : "Tekan Terbitkan Belum Punya untuk membuat kata sandi ujian."}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 border-t border-dashed border-white/10 pt-2 text-[10px] text-slate-400">
                            * Masuk menggunakan NIPD/NISN dan kata sandi di
                            atas. Simpan kartu ini untuk mengikuti ujian
                            sekolah.
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-2 flex items-center justify-end border-t border-white/10 pt-4 print:hidden">
                    <button
                      type="button"
                      onClick={() => setShowBulkSlipModal(false)}
                      className="rounded-xl border border-white/10 px-5 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                    >
                      Tutup
                    </button>
                  </div>
                </>
              )}
              <style>{`
                @media print {
                  @page {
                    margin: 8mm;
                  }
                  #printable-wali-slips {
                    position: static !important;
                    width: 100% !important;
                    max-height: none !important;
                    overflow: visible !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #ffffff !important;
                    color: #0f172a !important;
                    display: grid !important;
                    grid-template-columns: repeat(auto-fill, minmax(76mm, 1fr)) !important;
                    gap: 4mm !important;
                    page-break-inside: auto !important;
                    break-inside: auto !important;
                  }
                  #printable-wali-slips .slip-card {
                    border: 1px dashed #475569 !important;
                    border-radius: 8px !important;
                    background: #ffffff !important;
                    color: #0f172a !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                    box-shadow: none !important;
                    padding: 8px 10px !important;
                    font-size: 10px !important;
                    line-height: 1.3 !important;
                  }
                  #printable-wali-slips .slip-card .mt-3 {
                    margin-top: 6px !important;
                  }
                  #printable-wali-slips .slip-card .pb-2\\.5 {
                    padding-bottom: 5px !important;
                  }
                  #printable-wali-slips .slip-card .pt-2 {
                    padding-top: 5px !important;
                  }
                  #printable-wali-slips .slip-card h5 {
                    color: #0f172a !important;
                    font-size: 12px !important;
                    line-height: 1.25 !important;
                  }
                  #printable-wali-slips .slip-card p,
                  #printable-wali-slips .slip-card span,
                  #printable-wali-slips .slip-card div {
                    color: #334155 !important;
                  }
                  #printable-wali-slips .slip-password-box {
                    background: #f1f5f9 !important;
                    border: 1px solid #cbd5e1 !important;
                    border-radius: 6px !important;
                    padding: 5px 8px !important;
                    margin-top: 6px !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                  }
                  #printable-wali-slips .slip-password-box > div:last-child {
                    color: #0f172a !important;
                    font-size: 13px !important;
                  }
                }
              `}</style>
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
              setFeedback({ tone: "success", message });
            }}
            siswa={dapodikSiswa}
          />
        ) : null}
        <DrawerDetailSiswa
          siswa={detailSiswa}
          tahunList={tahunList}
          shiftList={shiftList}
          canManage={canManage}
          canResetWali={canResetWali}
          canLihatDapodik={canLihatDapodik}
          dapodikBaris={
            detailSiswa
              ? dapodik.peta.get(String(detailSiswa.id_siswa))
              : undefined
          }
          onClose={() => setDetailSiswa(null)}
          onShowQr={(row) => void handleShowQr(row)}
          onEdit={handleOpenEdit}
          onDelete={(id) => void handleDelete(id)}
          onOpenWali={(row) => void handleOpenWaliCredential(row)}
          onOpenDapodik={(row) => setDapodikSiswa(row)}
        />
        <ModalImportSiswa
          isOpen={showImportModal}
          bulkWorking={bulkWorking}
          onClose={() => setShowImportModal(false)}
          onDownloadTemplate={() => void handleDownloadTemplate()}
          onSelectFile={(file) => void handleImport(file)}
        />
      </div>
      {dialogKonfirmasi}
    </AppShell>
  );
}
