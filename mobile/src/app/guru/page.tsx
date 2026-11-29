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
import { IsianOrganisasi } from "@/components/personnel/IsianOrganisasi";
import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import {
  type TerapkanMassal,
  UbahMassal,
} from "@/components/personnel/UbahMassal";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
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
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import {
  draftGuruDariBaris,
  opsiFilterUnit,
  STATUS_KEPEGAWAIAN_GURU as STATUS_KEPEGAWAIAN,
  shiftLabel,
  TANPA_UNIT,
} from "@/lib/validations/personnel";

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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [bulkWorking, setBulkWorking] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 200);
  const [filterStatus, setFilterStatus] = useState("");
  const [filterUnit, setFilterUnit] = useState("");
  const [sortBy, setSortBy] = useState<"terbaru" | "nama_asc" | "nama_desc">(
    "terbaru",
  );
  const [terpilih, setTerpilih] = useState<string[]>([]);

  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<GuruInput>(emptyForm());
  // Berdiri sendiri, bukan diturunkan dari `form.id_guru` — sejak ID bisa
  // diketik saat menambah, ID terisi tidak lagi berarti "sedang mengubah".
  const [isEditing, setIsEditing] = useState(false);
  // Guru berkontrak: status mengikuti kontrak (dicatat di Web/Desktop).
  const [statusTerkunci, setStatusTerkunci] = useState(false);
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
    if (!silent) setLoading(true);
    try {
      const [gData, uData] = await Promise.all([
        getDaftarGuru(),
        getDaftarUnit(),
      ]);
      setGuru(gData);
      // Hanya unit aktif yang masuk dropdown; unit nonaktif tetap tersimpan
      // pada personil lama supaya datanya tidak hilang saat dipensiunkan.
      setUnitList(uData.filter((u) => Number(u.status_aktif) === 1));
      setErrorMsg(null);
    } catch (err: unknown) {
      if (!silent) {
        setErrorMsg(
          err instanceof Error ? err.message : "Data guru gagal dimuat.",
        );
      }
    } finally {
      if (!silent) setLoading(false);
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

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const rows = guru.filter((item) => {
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
      if (filterStatus && String(item.status_kepegawaian) !== filterStatus) {
        return false;
      }
      if (!q) return true;
      return [
        item.nama,
        item.nip,
        item.nuptk,
        item.spesialisasi_mapel,
        item.email,
      ].some((field) =>
        String(field ?? "")
          .toLowerCase()
          .includes(q),
      );
    });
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
  }, [guru, debouncedSearch, filterStatus, filterUnit, sortBy]);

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

  const handleShowQr = useCallback(async (item: Record<string, unknown>) => {
    setDetail(item);
    setQrPng(null);
    try {
      const png = await createQrPng(
        employeeQrPayload({ ...item, id_unik: item.id_guru }),
        360,
      );
      setQrPng(png);
    } catch {
      setErrorMsg(
        "Barcode belum tersedia. Simpan ulang data guru untuk menerbitkan token absensinya.",
      );
    }
  }, []);

  const handleEdit = useCallback((item: Record<string, unknown>) => {
    setForm(draftGuruDariBaris(item));
    setIsEditing(true);
    setStatusTerkunci(Boolean(Number(item.berkontrak ?? 0)));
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
      if (importInputRef.current) importInputRef.current.value = "";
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
              className="h-24 rounded-2xl border border-white/5 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      </MobileAppShell>
    );
  }

  return (
    <MobileAppShell>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-black leading-tight text-white">
            Guru &amp; Tenaga Kependidikan
          </h1>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {loading
              ? "Memuat data..."
              : `${filtered.length} dari ${guru.length} PTK`}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              aria-label="Pilih berkas Excel untuk diimpor"
              ref={importInputRef}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImport(file);
              }}
            />
            <button
              type="button"
              disabled={bulkWorking}
              onClick={handleDownloadTemplate}
              aria-label="Unduh Template Excel"
              className="grid size-10 place-items-center rounded-2xl bg-slate-800 text-slate-300 shadow-sm transition-all hover:bg-slate-700 active:scale-90 disabled:opacity-50"
            >
              <Icon name="document" className="size-5" />
            </button>
            <button
              type="button"
              disabled={bulkWorking}
              onClick={() => importInputRef.current?.click()}
              aria-label="Impor dari Excel"
              className="grid size-10 place-items-center rounded-2xl bg-slate-800 text-slate-300 shadow-sm transition-all hover:bg-slate-700 active:scale-90 disabled:opacity-50"
            >
              <Icon name="upload" className="size-5" />
            </button>
            <button
              type="button"
              disabled={bulkWorking}
              onClick={handleExport}
              aria-label="Ekspor ke Excel"
              className="grid size-10 place-items-center rounded-2xl bg-slate-800 text-slate-300 shadow-sm transition-all hover:bg-slate-700 active:scale-90 disabled:opacity-50"
            >
              <Icon name="download" className="size-5" />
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
                setFotoBaru(null);
                setFormOpen(true);
                triggerHaptic("light");
              }}
              aria-label="Tambah guru baru"
              className="grid size-10 place-items-center rounded-2xl bg-gradient-to-tr from-indigo-500 to-violet-600 text-on-accent shadow-lg shadow-indigo-500/30 transition-all hover:brightness-110 active:scale-90 disabled:opacity-50"
            >
              <Icon
                name={bulkWorking ? "refresh" : "plus"}
                className={`size-5 ${bulkWorking ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        ) : null}
      </div>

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

      <div className="relative mb-3">
        <Icon
          name="user"
          className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
        />
        <input
          aria-label="Cari guru"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama, NIP, NUPTK, mapel, atau email..."
          className="w-full rounded-xl border border-white/10 bg-slate-800/60 py-2.5 pl-9 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
        />
      </div>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-2 scrollbar-none">
        <PilihCari
          value={filterUnit}
          onChange={(e) => setFilterUnit(e.target.value)}
          aria-label="Saring berdasarkan unit"
          className="shrink-0 rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-500"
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
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          aria-label="Saring berdasarkan status kepegawaian"
          className="shrink-0 rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-500"
        >
          <option value="">Semua Kepegawaian</option>
          {STATUS_KEPEGAWAIAN.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as "terbaru" | "nama_asc" | "nama_desc")
          }
          aria-label="Urutkan daftar guru"
          className="shrink-0 rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-500"
        >
          <option value="terbaru">Urut: Terbaru</option>
          <option value="nama_asc">Urut: Nama A–Z</option>
          <option value="nama_desc">Urut: Nama Z–A</option>
        </select>
      </div>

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
              className="h-24 rounded-2xl border border-white/5 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center">
          <p className="text-sm text-slate-300">Belum ada PTK yang cocok.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((item) => {
            const id = String(item.id_guru);
            return (
              <li
                key={id}
                className="rounded-2xl border border-white/10 bg-slate-900/60 p-3.5"
              >
                <div className="flex items-start gap-3">
                  {canManage ? (
                    <input
                      type="checkbox"
                      aria-label={`Pilih ${String(item.nama)}`}
                      className="mt-3 size-5 shrink-0 accent-sky-400"
                      checked={terpilih.includes(id)}
                      onChange={() =>
                        setTerpilih((prev) => alihkanSatu(prev, id))
                      }
                    />
                  ) : null}
                  <PersonnelAvatar
                    idUnik={id}
                    nama={String(item.nama ?? "")}
                    punyaFoto={punyaFoto.has(id)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-white">
                      {String(item.nama)}
                      {item.gelar ? `, ${String(item.gelar)}` : ""}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                      NIP {String(item.nip || "-")} &middot;{" "}
                      {String(item.spesialisasi_mapel || "Umum")}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {item.unit ? (
                        <span className="rounded-lg border border-violet-500/20 bg-violet-500/10 px-2 py-0.5 text-[10px] font-bold text-violet-300">
                          {String(item.unit)}
                        </span>
                      ) : null}
                      <span className="rounded-lg border border-white/10 bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                        {String(item.status_kepegawaian || "Honorer")}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleShowQr(item)}
                        className="rounded-lg border border-white/10 bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-200 active:scale-95"
                      >
                        Barcode
                      </button>
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            className="rounded-lg border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-300 active:scale-95"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(id)}
                            className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300 active:scale-95"
                          >
                            Hapus
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {detail ? (
        <Modal
          isOpen
          onClose={() => setDetail(null)}
          title="Barcode Absensi Guru"
          subtitle={String(detail.nama ?? "")}
        >
          <div className="flex flex-col items-center gap-3 py-2">
            {qrPng ? (
              // biome-ignore lint/performance/noImgElement: data URI QR, bukan aset terkelola
              <img
                src={qrPng}
                alt={`Barcode absensi ${String(detail.nama ?? "")}`}
                className="size-56 rounded-2xl bg-white p-2"
              />
            ) : (
              <div className="grid size-56 place-items-center rounded-2xl border border-white/10 bg-slate-900/60 text-xs text-slate-400">
                Menyiapkan barcode...
              </div>
            )}
            <div className="text-center font-mono text-xs space-y-0.5">
              <p className="text-sky-400">
                ID Unik: {String(detail.id_guru ?? "-")}
              </p>
              <p className="text-slate-400">
                Kode Karyawan:{" "}
                {String(detail.kode_karyawan ?? detail.nip ?? "-")}
              </p>
            </div>
            <p className="text-center text-[11px] text-slate-400">
              Arahkan barcode ini ke kamera terminal pemindai saat tiba dan
              pulang.
            </p>
          </div>
        </Modal>
      ) : null}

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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                value={form.status_aktif ?? "Aktif"}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status_aktif: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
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
