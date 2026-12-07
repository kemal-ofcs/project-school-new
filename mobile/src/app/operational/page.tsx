"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import {
  BATAS_IMPORT_MASSAL,
  BATAS_KOREKSI_MASSAL,
  denganShift,
  jalankanBerurutan,
  jenisPersonil,
  ringkasHasil,
} from "@/components/operational/aturanPilihPersonil";
import { PilihPersonil } from "@/components/operational/PilihPersonil";
import { BackHeader } from "@/components/ui/HubRow";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { useAuth } from "@/lib/context/AuthContext";
import {
  batalkanPenugasanBackup,
  buatPenugasanBackup,
  getDaftarBackup,
  hapusPenugasanBackup,
} from "@/lib/gateways/backup";
import {
  getDaftarKoreksi,
  hapusKoreksiAdmin,
  prosesKoreksiAdmin,
} from "@/lib/gateways/correction";
import { getDaftarKaryawan } from "@/lib/gateways/employee";
import {
  getDaftarImport,
  hapusImportOffline,
  prosesImportOffline,
} from "@/lib/gateways/offline-import";
import { getDaftarShift } from "@/lib/gateways/shift";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { eventImportKembar } from "@/lib/validations/operational";

type OperationalTab = "koreksi" | "backup" | "manual";

const JENIS_KOREKSI_OPTIONS = [
  "Sakit",
  "Izin",
  "Dispen",
  "Alfa",
  "Lupa Absen Masuk",
  "Lupa Absen Pulang",
  "Kendala Sistem - Jam Masuk",
  "Kendala Sistem - Jam Pulang",
  "Terlambat",
] as const;

const STATUS_ABSEN_MANUAL_OPTIONS = [
  { value: "", label: "✨ Otomatis (Generate Sistem Sesuai Jam)" },
  { value: "Lengkap", label: "Lengkap (Masuk & Pulang)" },
  { value: "Belum Pulang", label: "Belum Pulang (Hanya Masuk)" },
  { value: "Perlu Verifikasi", label: "Perlu Verifikasi (Hanya Pulang)" },
  { value: "Tidak Hadir", label: "Tidak Hadir (Sakit/Izin/Alfa)" },
  { value: "Tepat Waktu", label: "Tepat Waktu" },
  { value: "Terlambat", label: "Terlambat" },
  { value: "Datang Lebih Awal", label: "Datang Lebih Awal" },
] as const;

export default function OperationalPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<OperationalTab>("koreksi");
  const [date, setDate] = useState<string>(() =>
    formatTanggalOperasional(Date.now()),
  );

  // Data Masters
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);
  // Nama dan jam shift master tampil di samping divisi pada pemilih personil.
  // Di sini, bukan di dekat `personilBackup`: hook wajib di atas setiap
  // `return` awal (penjaga akses di bawah).
  const personilShift = useMemo(
    () => denganShift(employees, shifts),
    [employees, shifts],
  );
  const [loadingMaster, setLoadingMaster] = useState<boolean>(true);

  // Lists for selected date
  const [corrections, setCorrections] = useState<Record<string, unknown>[]>([]);
  const [backups, setBackups] = useState<Record<string, unknown>[]>([]);
  const [imports, setImports] = useState<Record<string, unknown>[]>([]);
  const importKembar = eventImportKembar(imports);
  const [loadingList, setLoadingList] = useState<boolean>(false);

  // Feedback State
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  // Konfirmasi aksi merusak memakai dialog APLIKASI, bukan `confirm()` bawaan
  // WebView. Ketiga pemakaian lamanya lolos `audit:confirm` karena auditnya
  // hanya mencari `window.confirm(`, sementara `confirm(` telanjang adalah
  // pemanggilan global yang sama persis.
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  // Penjaga klik ganda (aturan 5). Keempat handler yang menulis di halaman ini
  // sebelumnya tanpa penjaga karena nama gatewaynya berbahasa Indonesia dan
  // lolos dari daftar kata kerja audit yang saat itu hanya berbahasa Inggris.
  // State penanda sibuk tidak cukup: ia baru terlihat setelah render berikutnya,
  // sehingga dua ketukan cepat sama-sama membacanya `false`.
  const isSubmittingRef = useRef(false);
  const loadSeqRef = useRef(0);

  // Form State: Koreksi Admin
  const [korIds, setKorIds] = useState<string[]>([]);
  const [korJenis, setKorJenis] =
    useState<(typeof JENIS_KOREKSI_OPTIONS)[number]>("Sakit");
  const [korJam, setKorJam] = useState<string>("08:00");
  const [korKeterangan, setKorKeterangan] = useState<string>("");

  // Form State: Backup Personil
  const [bckAsalId, setBckAsalId] = useState<string>("");
  const [bckPenggantiId, setBckPenggantiId] = useState<string>("");
  const [bckShiftId, setBckShiftId] = useState<number>(1);
  const [bckAlasan, setBckAlasan] = useState<string>("Sakit");

  // Form State: Entri Manual
  const [manIds, setManIds] = useState<string[]>([]);
  const [manJamMasuk, setManJamMasuk] = useState<string>("08:00");
  const [manJamPulang, setManJamPulang] = useState<string>("16:00");
  const [manStatusKehadiran, setManStatusKehadiran] = useState<string>("Hadir");
  const [manStatusAbsen, setManStatusAbsen] = useState<string>("");
  const [manKeterangan, setManKeterangan] = useState<string>("");

  const isOperational = canAccessArea(user, "operational");
  const canViewCorrections = hasPermission(user, "corrections.view");
  const canManageCorrections = hasPermission(user, "corrections.manage");
  const canViewBackups = hasPermission(user, "backups.view");
  const canManageBackups = hasPermission(user, "backups.manage");
  const canDeleteOperational = hasPermission(user, "operational.delete");

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
      return;
    }
    // Otorisasi, bukan sekadar autentikasi. Mobile memakai static export dan
    // tidak punya rute `/forbidden`, jadi pengguna tanpa hak dipulangkan.
    if (!authLoading && isAuthenticated && !isOperational) {
      router.replace("/operasional-hub");
    }
  }, [authLoading, isAuthenticated, isOperational, router]);

  useEffect(() => {
    if (
      (activeTab === "koreksi" || activeTab === "manual") &&
      !canViewCorrections &&
      canViewBackups
    ) {
      setActiveTab("backup");
    } else if (
      activeTab === "backup" &&
      !canViewBackups &&
      canViewCorrections
    ) {
      setActiveTab("koreksi");
    }
  }, [activeTab, canViewCorrections, canViewBackups]);

  // Load master data once
  useEffect(() => {
    let cancelled = false;
    async function loadMasters() {
      try {
        const [empData, shiftData] = await Promise.all([
          getDaftarKaryawan({ status_aktif: "Aktif" }),
          getDaftarShift(),
        ]);
        if (!cancelled) {
          setEmployees(empData || []);
          setShifts(shiftData || []);
          // Sengaja tanpa pilihan awal: orang pertama yang terpilih otomatis
          // membuat koreksi tersimpan untuk orang yang salah bila lupa diganti.
          if (shiftData && shiftData.length > 0) {
            setBckShiftId(Number(shiftData[0].id_shift || 1));
          }
        }
      } catch (err) {
        // Diam berarti formulir tampil tanpa daftar shift, dan operator tidak pernah tahu kenapa pilihannya kosong.
        setFeedback({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Data master gagal dimuat. Coba muat ulang.",
        });
      } finally {
        if (!cancelled) setLoadingMaster(false);
      }
    }
    if (isAuthenticated && isOperational) {
      void loadMasters();
    }
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isOperational]);

  // Load tab-specific records on date or tab change
  const loadTabRecords = useCallback(
    async (targetDate: string, tab: OperationalTab) => {
      if (
        (tab === "backup" && !canViewBackups) ||
        ((tab === "koreksi" || tab === "manual") && !canViewCorrections)
      ) {
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoadingList(true);
      try {
        if (tab === "koreksi") {
          const data = await getDaftarKoreksi({ tanggal: targetDate });
          if (seq !== loadSeqRef.current) return;
          setCorrections(data || []);
        } else if (tab === "backup") {
          const data = await getDaftarBackup({ tanggal: targetDate });
          if (seq !== loadSeqRef.current) return;
          setBackups(data || []);
        } else if (tab === "manual") {
          const data = await getDaftarImport({ tanggal: targetDate });
          if (seq !== loadSeqRef.current) return;
          setImports(data || []);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        // Diam berarti daftar tab tampil kosong seolah memang tidak ada datanya, padahal permintaannya yang gagal.
        setFeedback({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Daftar gagal dimuat. Coba muat ulang.",
        });
      } finally {
        if (seq === loadSeqRef.current) setLoadingList(false);
      }
    },
    [canViewCorrections, canViewBackups],
  );

  useEffect(() => {
    if (isAuthenticated && isOperational) {
      void loadTabRecords(date, activeTab);
    }
  }, [date, activeTab, isAuthenticated, isOperational, loadTabRecords]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      if (isAuthenticated && isOperational) {
        void loadTabRecords(date, activeTab);
      }
    });
  }, [date, activeTab, isAuthenticated, isOperational, loadTabRecords]);

  if (authLoading || !isAuthenticated || !isOperational) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="size-8 rounded-full border-4 border-sky-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  const cariPersonil = (idPersonil: string) =>
    employees.find((row) => String(row.id_unik) === idPersonil);
  const namaPersonil = (idPersonil: string) =>
    String(cariPersonil(idPersonil)?.nama || idPersonil);
  const bolehPilihKelas =
    hasPermission(user, "academic.view") &&
    hasPermission(user, "students.view");
  // Backup adalah delegasi shift staf; siswa tidak pernah menggantikan siapa pun.
  const personilBackup = personilShift.filter(
    (row) => jenisPersonil(row) !== "siswa",
  );

  // Handle Form Submit: Koreksi Admin
  const handleSubmitKoreksi = async (e: React.FormEvent) => {
    e.preventDefault();
    const ids = korIds;
    if (ids.length === 0) {
      setFeedback({
        type: "error",
        message: "Pilih minimal satu personil terlebih dahulu.",
      });
      return;
    }
    const sudahAda = ids.filter((idPersonil) =>
      corrections.some((item) => String(item.id_karyawan) === idPersonil),
    );
    const jumlahSiswa = ids.filter((idPersonil) => {
      const row = cariPersonil(idPersonil);
      return row ? jenisPersonil(row) === "siswa" : false;
    }).length;
    if (ids.length > 1 || sudahAda.length > 0) {
      const lanjut = await konfirmasi({
        title:
          ids.length > 1
            ? `Simpan koreksi untuk ${ids.length} personil?`
            : "Timpa koreksi yang sudah ada?",
        description: `${korJenis} pada tanggal ${date} untuk ${ids.length} personil.${
          sudahAda.length > 0
            ? ` ${sudahAda.length} di antaranya sudah punya koreksi pada tanggal ini dan akan diperbarui.`
            : ""
        }`,
        preserved:
          jumlahSiswa > 0
            ? `Bila notifikasi WA koreksi admin aktif, wali dari ${jumlahSiswa} siswa akan menerima pesan.`
            : undefined,
        confirmLabel: "Ya, simpan",
        tone: "warning",
      });
      if (!lanjut) return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const needsTime = [
        "Lupa Absen Masuk",
        "Lupa Absen Pulang",
        "Kendala Sistem - Jam Masuk",
        "Kendala Sistem - Jam Pulang",
        "Terlambat",
      ].includes(korJenis);

      const hasil = await jalankanBerurutan(ids, (idPersonil) =>
        prosesKoreksiAdmin({
          tanggal: date,
          id_karyawan: idPersonil,
          jenis_koreksi: korJenis,
          jam_koreksi: needsTime ? korJam : undefined,
          keterangan_admin: korKeterangan || undefined,
        }),
      );

      triggerHaptic(hasil.gagal.length === 0 ? "success" : "error");
      setFeedback({
        type: hasil.gagal.length === 0 ? "success" : "error",
        message:
          ids.length === 1
            ? (hasil.gagal[0]?.pesan ?? "Koreksi admin berhasil disimpan.")
            : `Koreksi admin: ${ringkasHasil(hasil, namaPersonil)}`,
      });
      // Yang gagal tetap terpilih supaya bisa langsung dicoba lagi.
      setKorIds(hasil.gagal.map((item) => item.id));
      if (hasil.gagal.length === 0) setKorKeterangan("");
      if (hasil.berhasil.length > 0) void loadTabRecords(date, "koreksi");
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Terjadi kesalahan sistem.",
      });
    } finally {
      setBusy(false);
      isSubmittingRef.current = false;
    }
  };

  // Handle Form Submit: Penugasan Backup
  const handleSubmitBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bckAsalId || !bckPenggantiId) {
      setFeedback({
        type: "error",
        message: "Pilih personil asal dan pengganti.",
      });
      return;
    }
    if (bckAsalId === bckPenggantiId) {
      setFeedback({
        type: "error",
        message: "Personil asal dan pengganti tidak boleh sama.",
      });
      return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await buatPenugasanBackup({
        tanggal_tugas: date,
        id_karyawan_asal: bckAsalId,
        id_karyawan_pengganti: bckPenggantiId,
        id_shift_backup: bckShiftId,
        alasan_backup: bckAlasan,
      });

      if (result.sukses) {
        triggerHaptic("success");
        setFeedback({
          type: "success",
          message: result.pesan || "Penugasan backup berhasil dibuat.",
        });
        setBckAsalId("");
        setBckPenggantiId("");
        void loadTabRecords(date, "backup");
      } else {
        triggerHaptic("error");
        setFeedback({
          type: "error",
          message: result.pesan || "Gagal membuat penugasan backup.",
        });
      }
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Terjadi kesalahan sistem.",
      });
    } finally {
      setBusy(false);
      isSubmittingRef.current = false;
    }
  };

  // Handle Form Submit: Entri Manual
  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const ids = manIds;
    if (ids.length === 0) {
      setFeedback({
        type: "error",
        message: "Pilih minimal satu personil terlebih dahulu.",
      });
      return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const hadir = manStatusKehadiran === "Hadir";
      const result = await prosesImportOffline(
        ids.map((idPersonil) => {
          const targetEmp = cariPersonil(idPersonil);
          return {
            tanggal: date,
            id_unik: idPersonil,
            nama: targetEmp?.nama ? String(targetEmp.nama) : undefined,
            divisi: targetEmp?.divisi ? String(targetEmp.divisi) : undefined,
            jam_masuk: (hadir && manJamMasuk) || undefined,
            jam_pulang: (hadir && manJamPulang) || undefined,
            status_kehadiran: manStatusKehadiran,
            status_absen: (hadir && manStatusAbsen) || undefined,
            keterangan: manKeterangan || undefined,
          };
        }),
      );
      // `results` berurutan sama dengan baris yang dikirim.
      const hasil = {
        berhasil: ids.filter((_, index) => result.results[index]?.sukses),
        gagal: ids.flatMap((idPersonil, index) =>
          result.results[index]?.sukses
            ? []
            : [
                {
                  id: idPersonil,
                  pesan:
                    result.results[index]?.pesan ||
                    "Gagal menyimpan entri manual.",
                },
              ],
        ),
      };

      triggerHaptic(hasil.gagal.length === 0 ? "success" : "error");
      setFeedback({
        type: hasil.gagal.length === 0 ? "success" : "error",
        message:
          ids.length === 1
            ? hasil.gagal.length === 0
              ? `Entri manual berhasil disimpan.${result.catatanNotifikasi ?? ""}`
              : hasil.gagal[0].pesan
            : `Entri manual: ${ringkasHasil(hasil, namaPersonil)}${result.catatanNotifikasi ?? ""}`,
      });
      setManIds(hasil.gagal.map((item) => item.id));
      if (hasil.gagal.length === 0) setManKeterangan("");
      if (hasil.berhasil.length > 0) void loadTabRecords(date, "manual");
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Terjadi kesalahan sistem.",
      });
    } finally {
      setBusy(false);
      isSubmittingRef.current = false;
    }
  };

  // Delete Action Handlers
  const handleDeleteKoreksi = async (idReferensi: string) => {
    if (
      !(await konfirmasi({
        title: "Hapus koreksi admin ini?",
        description:
          "Baris koreksi dibatalkan dan dihapus; absensi yang dikoreksinya kembali ke nilai sebelum koreksi.",
        preserved: "Riwayat absensi hari lain tidak terpengaruh.",
        confirmLabel: "Ya, hapus",
      }))
    )
      return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setFeedback(null);
    try {
      const res = await hapusKoreksiAdmin(idReferensi);
      if (res.sukses) {
        triggerHaptic("light");
        setFeedback({
          type: "success",
          message: res.pesan || "Koreksi admin berhasil dihapus.",
        });
        void loadTabRecords(date, "koreksi");
      } else {
        triggerHaptic("error");
        setFeedback({
          type: "error",
          message: res.pesan || "Koreksi admin gagal dihapus.",
        });
      }
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Koreksi admin gagal dihapus.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleCancelBackup = async (idBackup: string) => {
    if (
      !(await konfirmasi({
        title: "Batalkan penugasan backup ini?",
        description:
          "Personil pengganti tidak lagi terdaftar menggantikan siapa pun pada tanggal itu.",
        preserved:
          "Absensi yang sudah tercatat atas penugasan ini tetap tersimpan.",
        confirmLabel: "Ya, batalkan",
      }))
    )
      return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setFeedback(null);
    try {
      const res = await batalkanPenugasanBackup(idBackup);
      if (res.sukses) {
        triggerHaptic("light");
        setFeedback({
          type: "success",
          message: res.pesan || "Penugasan backup berhasil dibatalkan.",
        });
        void loadTabRecords(date, "backup");
      } else {
        triggerHaptic("error");
        setFeedback({
          type: "error",
          message: res.pesan || "Penugasan backup gagal dibatalkan.",
        });
      }
    } catch (err: unknown) {
      // Kegagalan yang ditelan diam-diam membuat tombolnya tampak mati tanpa
      // alasan. Izin yang kurang (`backups.manage`) muncul di sini, bukan di
      // layar mana pun.
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Penugasan backup gagal dibatalkan.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteBackup = async (idBackup: string) => {
    if (
      !(await konfirmasi({
        title: "Hapus penugasan backup ini?",
        description:
          "Baris penugasan backup akan dihapus permanen dari riwayat dan status backup personil akan diselaraskan kembali.",
        preserved:
          "Penugasan yang sudah dipakai absensi tidak bisa dihapus; batalkan saja.",
        confirmLabel: "Ya, hapus",
      }))
    )
      return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setFeedback(null);
    try {
      const res = await hapusPenugasanBackup(idBackup);
      if (res.sukses) {
        triggerHaptic("light");
        setFeedback({
          type: "success",
          message: res.pesan || "Penugasan backup berhasil dihapus.",
        });
        void loadTabRecords(date, "backup");
      } else {
        triggerHaptic("error");
        setFeedback({
          type: "error",
          message: res.pesan || "Penugasan backup gagal dihapus.",
        });
      }
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Penugasan backup gagal dihapus.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteImport = async (eventKey: string) => {
    if (
      !(await konfirmasi({
        title: "Hapus entri manual ini?",
        description: "Baris impor manual ini dihapus permanen dari antrean.",
        preserved:
          "Log impor terkait ikut dihapus dan absensi pada tanggal tersebut dibangun ulang dari log yang tersisa.",
        confirmLabel: "Ya, hapus",
      }))
    )
      return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setFeedback(null);
    try {
      const res = await hapusImportOffline(eventKey);
      if (res.sukses) {
        triggerHaptic("light");
        setFeedback({
          type: "success",
          message: res.pesan || "Entri manual berhasil dihapus.",
        });
        void loadTabRecords(date, "manual");
      } else {
        triggerHaptic("error");
        setFeedback({
          type: "error",
          message: res.pesan || "Entri manual gagal dihapus.",
        });
      }
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Entri manual gagal dihapus.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4">
        <BackHeader
          href="/operasional-hub"
          label="Operasional"
          title="Pusat Operasional"
        />

        {/* Header Card */}
        <div className="rounded-3xl border border-white/15 bg-slate-900/90 p-4 shadow-xl backdrop-blur-xl">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="grid size-9 place-items-center rounded-xl bg-sky-500/10 text-sky-300 border border-sky-400/20">
                <Icon name="tools" className="size-5" />
              </div>
              <h2 className="text-base font-black text-white">
                Operasional Lapangan
              </h2>
            </div>
            {isOperational && (
              <button
                type="button"
                onClick={() => loadTabRecords(date, activeTab)}
                aria-label="Muat ulang data"
                className="grid size-9 place-items-center rounded-xl bg-white/10 text-slate-300 hover:bg-white/20 active:scale-95 transition"
              >
                <Icon
                  name="reset"
                  className={`size-4 ${loadingList ? "animate-spin" : ""}`}
                />
              </button>
            )}
          </div>

          {isOperational && (
            <>
              {/* Date Picker */}
              <div className="mb-3">
                <input
                  aria-label="Tanggal absensi"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    triggerHaptic("light");
                    setDate(e.target.value);
                  }}
                  className="w-full rounded-2xl border border-white/15 bg-slate-950 px-4 py-2 text-xs font-semibold text-white focus:border-sky-400 focus:outline-none font-mono"
                />
              </div>

              {/* Segmented Control per izin */}
              <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-950/80 p-1 border border-white/10">
                {canViewCorrections && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setActiveTab("koreksi");
                      setFeedback(null);
                    }}
                    className={`rounded-xl py-2 text-[11px] font-bold transition active:scale-95 ${
                      activeTab === "koreksi"
                        ? "bg-sky-700 text-on-accent shadow-md"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Koreksi Admin
                  </button>
                )}
                {canViewBackups && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setActiveTab("backup");
                      setFeedback(null);
                    }}
                    className={`rounded-xl py-2 text-[11px] font-bold transition active:scale-95 ${
                      activeTab === "backup"
                        ? "bg-sky-700 text-on-accent shadow-md"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Backup
                  </button>
                )}
                {canViewCorrections && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setActiveTab("manual");
                      setFeedback(null);
                    }}
                    className={`rounded-xl py-2 text-[11px] font-bold transition active:scale-95 ${
                      activeTab === "manual"
                        ? "bg-sky-700 text-on-accent shadow-md"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Entri Manual
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`rounded-2xl p-3.5 text-xs font-medium backdrop-blur-md border ${
              feedback.type === "success"
                ? "bg-emerald-950/40 border-emerald-500/30 text-emerald-200"
                : "bg-rose-950/40 border-rose-500/30 text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              <Icon
                name={feedback.type === "success" ? "check" : "reset"}
                className="size-4 shrink-0"
              />
              <span>{feedback.message}</span>
            </div>
          </div>
        )}

        {/* TAB 1: KOREKSI ADMIN */}
        {isOperational && canViewCorrections && activeTab === "koreksi" && (
          <div className="flex flex-col gap-4">
            {canManageCorrections ? (
              <form
                onSubmit={handleSubmitKoreksi}
                className="rounded-3xl border border-white/15 bg-slate-900/90 p-4 shadow-xl backdrop-blur-xl space-y-3"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  Formulir Koreksi Absensi
                </h3>

                <PilihPersonil
                  id="kor-personil"
                  label="Pilih personil (bisa lebih dari satu)"
                  personil={personilShift}
                  terpilih={korIds}
                  onChange={setKorIds}
                  batas={BATAS_KOREKSI_MASSAL}
                  bolehPilihKelas={bolehPilihKelas}
                  disabled={loadingMaster || busy}
                />

                {/* Jenis Koreksi */}
                <div>
                  <label
                    htmlFor="kor-jenis"
                    className="block text-[11px] font-semibold text-slate-400 mb-1"
                  >
                    Jenis Koreksi
                  </label>
                  <select
                    id="kor-jenis"
                    value={korJenis}
                    onChange={(e) =>
                      setKorJenis(
                        e.target
                          .value as (typeof JENIS_KOREKSI_OPTIONS)[number],
                      )
                    }
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                  >
                    {JENIS_KOREKSI_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {["Sakit", "Izin", "Dispen"].includes(korJenis) ? (
                    <p className="mt-1 text-[11px] text-amber-200">
                      Untuk catatan baru, pakai Pengajuan di menu Cuti &amp;
                      Izin (Web/Desktop).
                    </p>
                  ) : null}
                </div>

                {/* Jam Koreksi (Kondisional) */}
                {[
                  "Lupa Absen Masuk",
                  "Lupa Absen Pulang",
                  "Kendala Sistem - Jam Masuk",
                  "Kendala Sistem - Jam Pulang",
                  "Terlambat",
                ].includes(korJenis) && (
                  <div>
                    <label
                      htmlFor="kor-jam"
                      className="block text-[11px] font-semibold text-slate-400 mb-1"
                    >
                      Jam Koreksi (HH:mm)
                    </label>
                    <input
                      id="kor-jam"
                      type="time"
                      value={korJam}
                      onChange={(e) => setKorJam(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-sky-400"
                    />
                  </div>
                )}

                {/* Keterangan */}
                <div>
                  <label
                    htmlFor="kor-keterangan"
                    className="block text-[11px] font-semibold text-slate-400 mb-1"
                  >
                    Keterangan / Alasan
                  </label>
                  <input
                    id="kor-keterangan"
                    type="text"
                    value={korKeterangan}
                    onChange={(e) => setKorKeterangan(e.target.value)}
                    placeholder="Contoh: Surat dokter terlampir..."
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-sky-700 py-3 text-xs font-black text-on-accent shadow-lg shadow-sky-950/40 hover:bg-sky-600 disabled:opacity-50 transition active:scale-[0.98]"
                >
                  {busy ? "Menyimpan..." : "Simpan Koreksi Admin"}
                </button>
              </form>
            ) : null}

            {/* Riwayat Koreksi Hari Ini */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">
                Koreksi Tanggal {date} ({corrections.length})
              </span>
              {loadingList ? (
                <div className="h-16 rounded-2xl bg-slate-900/40 animate-pulse border border-white/5" />
              ) : corrections.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
                  Belum ada koreksi admin pada tanggal ini.
                </div>
              ) : (
                corrections.map((item, idx) => {
                  const idRef = String(item.id_referensi || idx);
                  return (
                    <div
                      key={idRef}
                      className="flex items-center justify-between rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 backdrop-blur-md"
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <span className="text-xs font-bold text-white truncate">
                          {String(item.nama || item.id_karyawan)}
                        </span>
                        <span className="text-[11px] text-sky-300 font-semibold">
                          {String(item.jenis_koreksi)}
                        </span>
                        {item.keterangan_admin ? (
                          <span className="text-[10px] text-slate-400 italic mt-0.5">
                            {String(item.keterangan_admin)}
                          </span>
                        ) : null}
                      </div>
                      {canDeleteOperational ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteKoreksi(idRef)}
                          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20 active:scale-95 transition"
                        >
                          Hapus
                        </button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: BACKUP PERSONIL */}
        {isOperational && canViewBackups && activeTab === "backup" && (
          <div className="flex flex-col gap-4">
            {canManageBackups ? (
              <form
                onSubmit={handleSubmitBackup}
                className="rounded-3xl border border-white/15 bg-slate-900/90 p-4 shadow-xl backdrop-blur-xl space-y-3"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Formulir Penugasan Backup
                </h3>

                <PilihPersonil
                  id="bck-asal"
                  label="Personil asal (yang berhalangan)"
                  personil={personilBackup}
                  terpilih={bckAsalId ? [bckAsalId] : []}
                  onChange={(ids) => {
                    setBckAsalId(ids[0] ?? "");
                    const found = ids[0] ? cariPersonil(ids[0]) : undefined;
                    if (found?.id_shift) setBckShiftId(Number(found.id_shift));
                  }}
                  tanpaSaringanJenis
                  disabled={loadingMaster || busy}
                />

                <PilihPersonil
                  id="bck-pengganti"
                  label="Personil pengganti"
                  personil={personilBackup}
                  terpilih={bckPenggantiId ? [bckPenggantiId] : []}
                  onChange={(ids) => setBckPenggantiId(ids[0] ?? "")}
                  tanpaSaringanJenis
                  disabled={loadingMaster || busy}
                />

                {/* Shift Target */}
                <div>
                  <label
                    htmlFor="bck-shift"
                    className="block text-[11px] font-semibold text-slate-400 mb-1"
                  >
                    Shift Penugasan
                  </label>
                  <PilihCari
                    id="bck-shift"
                    value={bckShiftId}
                    onChange={(e) => setBckShiftId(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                  >
                    {shifts.map((s) => (
                      <option
                        key={Number(s.id_shift)}
                        value={Number(s.id_shift)}
                      >
                        {String(s.nama_shift)} ({String(s.jam_masuk)} -{" "}
                        {String(s.jam_pulang)})
                      </option>
                    ))}
                  </PilihCari>
                </div>

                {/* Alasan */}
                <div>
                  <label
                    htmlFor="bck-alasan"
                    className="block text-[11px] font-semibold text-slate-400 mb-1"
                  >
                    Alasan Backup
                  </label>
                  <select
                    id="bck-alasan"
                    value={bckAlasan}
                    onChange={(e) => setBckAlasan(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                  >
                    {[
                      "Sakit",
                      "Cuti",
                      "Izin",
                      "Tugas Luar",
                      "Lembur Tambahan",
                      "Lainnya",
                    ].map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-amber-400 py-3 text-xs font-black text-slate-950 shadow-lg shadow-amber-950/40 hover:bg-amber-300 disabled:opacity-50 transition active:scale-[0.98]"
                >
                  {busy ? "Menyimpan..." : "Tugaskan Personil Backup"}
                </button>
              </form>
            ) : null}

            {/* Riwayat Backup Hari Ini */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">
                Penugasan Backup Tanggal {date} ({backups.length})
              </span>
              {loadingList ? (
                <div className="h-16 rounded-2xl bg-slate-900/40 animate-pulse border border-white/5" />
              ) : backups.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
                  Belum ada penugasan backup pada tanggal ini.
                </div>
              ) : (
                backups.map((item, idx) => {
                  const idBck = String(item.id_backup || idx);
                  return (
                    <div
                      key={idBck}
                      className="flex items-center justify-between rounded-2xl border border-amber-400/20 bg-slate-900/80 p-3.5 backdrop-blur-md"
                    >
                      <div className="flex flex-col min-w-0 pr-2 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-bold text-white">
                          <span className="break-all">
                            {String(
                              item.nama_karyawan_pengganti ||
                                item.id_karyawan_pengganti,
                            )}
                          </span>
                          <span className="text-slate-400 font-normal">
                            menggantikan
                          </span>
                          <span className="text-amber-300 break-all">
                            {String(
                              item.nama_karyawan_asal || item.id_karyawan_asal,
                            )}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 mt-0.5">
                          Alasan: {String(item.alasan_backup || "-")} • Shift #
                          {String(item.id_shift_backup)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.status_tugas === "Aktif" && canManageBackups ? (
                          <button
                            type="button"
                            onClick={() => handleCancelBackup(idBck)}
                            className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold text-amber-300 hover:bg-amber-500/20 active:scale-95 transition shrink-0"
                          >
                            Batalkan
                          </button>
                        ) : null}
                        {canDeleteOperational ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteBackup(idBck)}
                            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20 active:scale-95 transition shrink-0"
                          >
                            Hapus
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ENTRI MANUAL / DARURAT */}
        {isOperational && canViewCorrections && activeTab === "manual" && (
          <div className="flex flex-col gap-4">
            {canManageCorrections ? (
              <form
                onSubmit={handleSubmitManual}
                className="rounded-3xl border border-white/15 bg-slate-900/90 p-4 shadow-xl backdrop-blur-xl space-y-3"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Formulir Entri Absensi Darurat / Manual
                </h3>

                <PilihPersonil
                  id="man-personil"
                  label="Pilih personil (bisa lebih dari satu)"
                  personil={personilShift}
                  terpilih={manIds}
                  onChange={setManIds}
                  batas={BATAS_IMPORT_MASSAL}
                  bolehPilihKelas={bolehPilihKelas}
                  disabled={loadingMaster || busy}
                />

                {/* Jam hanya untuk Hadir; status lain disimpan tanpa jam. */}
                {manStatusKehadiran === "Hadir" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="man-masuk"
                        className="block text-[11px] font-semibold text-slate-400 mb-1"
                      >
                        Jam Masuk
                      </label>
                      <input
                        id="man-masuk"
                        type="time"
                        value={manJamMasuk}
                        onChange={(e) => setManJamMasuk(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-sky-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="man-pulang"
                        className="block text-[11px] font-semibold text-slate-400 mb-1"
                      >
                        Jam Pulang
                      </label>
                      <input
                        id="man-pulang"
                        type="time"
                        value={manJamPulang}
                        onChange={(e) => setManJamPulang(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-sky-400"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    {manStatusKehadiran} disimpan tanpa jam masuk dan pulang,
                    sehingga tidak dihitung sebagai jam kerja.
                  </p>
                )}

                {/* Status Kehadiran */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="man-kehadiran"
                      className="block text-[11px] font-semibold text-slate-400 mb-1"
                    >
                      Status Kehadiran
                    </label>
                    <select
                      id="man-kehadiran"
                      value={manStatusKehadiran}
                      onChange={(e) => setManStatusKehadiran(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                    >
                      {["Hadir", "Izin", "Sakit", "Alfa", "Dispen"].map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                  {manStatusKehadiran === "Hadir" ? (
                    <div>
                      <label
                        htmlFor="man-absen"
                        className="block text-[11px] font-semibold text-slate-400 mb-1"
                      >
                        Status Absen
                      </label>
                      <select
                        id="man-absen"
                        value={manStatusAbsen}
                        onChange={(e) => setManStatusAbsen(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                      >
                        {STATUS_ABSEN_MANUAL_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>

                {/* Keterangan */}
                <div>
                  <label
                    htmlFor="man-keterangan"
                    className="block text-[11px] font-semibold text-slate-400 mb-1"
                  >
                    Keterangan
                  </label>
                  <input
                    id="man-keterangan"
                    type="text"
                    value={manKeterangan}
                    onChange={(e) => setManKeterangan(e.target.value)}
                    placeholder="Contoh: QR rusak / kendala scanner"
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-emerald-400 py-3 text-xs font-black text-slate-950 shadow-lg shadow-emerald-950/40 hover:bg-emerald-300 disabled:opacity-50 transition active:scale-[0.98]"
                >
                  {busy ? "Menyimpan..." : "Simpan Entri Manual"}
                </button>
              </form>
            ) : null}

            {/* Riwayat Import Manual Hari Ini */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">
                Entri Manual Tanggal {date} ({imports.length})
              </span>
              {loadingList ? (
                <div className="h-16 rounded-2xl bg-slate-900/40 animate-pulse border border-white/5" />
              ) : imports.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-6 text-center text-xs text-slate-500">
                  Belum ada entri manual pada tanggal ini.
                </div>
              ) : (
                imports.map((item, idx) => {
                  const evKey = String(item.event_key || idx);
                  return (
                    <div
                      key={evKey}
                      className="flex items-center justify-between rounded-2xl border border-emerald-400/20 bg-slate-900/80 p-3.5 backdrop-blur-md"
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <span className="text-xs font-bold text-white truncate">
                          {String(item.nama || item.id_unik)}
                        </span>
                        <span className="text-[11px] text-slate-300 mt-0.5">
                          {String(item.jam_masuk || "--:--")} -{" "}
                          {String(item.jam_pulang || "--:--")} •{" "}
                          {String(item.status_kehadiran || "Hadir")}
                        </span>
                        {importKembar.has(evKey) ? (
                          <span className="text-[11px] font-bold text-amber-300 mt-0.5">
                            Dobel dengan baris lain. Hapus salah satunya.
                          </span>
                        ) : null}
                      </div>
                      {canDeleteOperational ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteImport(evKey)}
                          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20 active:scale-95 transition shrink-0"
                        >
                          Hapus
                        </button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {dialogKonfirmasi}
    </MobileAppShell>
  );
}
