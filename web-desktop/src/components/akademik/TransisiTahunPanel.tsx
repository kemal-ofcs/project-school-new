"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { exportToExcel } from "@/lib/client/excel-export";
import { aktifkanTahunAjaran } from "@/lib/gateways/academic";
import {
  batalkanTransisiTahun,
  eksekusiTransisiTahun,
  getRiwayatBatchTransisi,
  type PreviewTransitionResponse,
  type PreviewTransitionStudent,
  previewTransisiTahun,
  salinStrukturTransisi,
  type TransitionBatchRow,
} from "@/lib/gateways/academic-transition";
import {
  bangunFrasaBatal,
  cocokkanRombelTujuan,
  deteksiModeTransisi,
  hitungRingkasanBatch,
  type RombelRingkas,
  type TransitionMode,
  type TransitionStudentAction,
} from "@/lib/validations/academic-transition";

interface TransisiTahunPanelProps {
  tahunAjaranList: Record<string, unknown>[];
  canTransition: boolean;
  onRefreshAcademic?: () => Promise<void> | void;
}

interface MappedStudent extends PreviewTransitionStudent {
  aksi: TransitionStudentAction;
  id_rombel_tujuan: string | null;
  alasan: string;
  isOverride?: boolean;
}

const AKSI_LABEL: Record<TransitionStudentAction, string> = {
  naik_kelas: "Naik Kelas",
  tetap_semester: "Lanjut Semester",
  tinggal_kelas: "Tinggal Kelas",
  lulus: "Lulus / Alumni",
  pindah: "Pindah",
  keluar: "Keluar",
  drop_out: "Drop Out",
  lewati_arsip: "Arsip Lama",
};

const AKSI_BADGE: Record<TransitionStudentAction, string> = {
  naik_kelas: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  tetap_semester: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  tinggal_kelas: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  lulus: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  pindah: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  keluar: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  drop_out: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  lewati_arsip: "bg-slate-700/60 text-slate-300 border-slate-600/50",
};

type KpiFilter = "semua" | "lanjut" | "lulus" | "tinjau" | "arsip";

const INPUT_CLASS =
  "w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none";

const PILIH_CARI_CLASS =
  "w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white";

const PILIH_CARI_COMPACT_CLASS =
  "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white";

function labelTahun(row?: Record<string, unknown>) {
  if (!row) return "—";
  const nama = String(row.nama_tahun ?? "");
  const sem = String(row.semester ?? "");
  const aktif = Number(row.is_aktif) === 1 ? " (Aktif)" : "";
  return `${nama} · ${sem}${aktif}`;
}

function isAksiAktif(aksi: TransitionStudentAction) {
  return (
    aksi === "naik_kelas" ||
    aksi === "tetap_semester" ||
    aksi === "tinggal_kelas"
  );
}

export function TransisiTahunPanel({
  tahunAjaranList,
  canTransition,
  onRefreshAcademic,
}: TransisiTahunPanelProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [idTahunAsal, setIdTahunAsal] = useState("");
  const [idTahunTujuan, setIdTahunTujuan] = useState("");
  const [salinWaliKelas, setSalinWaliKelas] = useState(true);
  const [salinGuruMapel, setSalinGuruMapel] = useState(false);
  const [salinJadwal, setSalinJadwal] = useState(false);

  const [preview, setPreview] = useState<PreviewTransitionResponse | null>(
    null,
  );
  const [mapped, setMapped] = useState<MappedStudent[]>([]);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    message: string;
  } | null>(null);

  // Step 2 filter & selection
  const [kpiFilter, setKpiFilter] = useState<KpiFilter>("semua");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [openRombels, setOpenRombels] = useState<Set<string>>(new Set());
  const [bulkRombelId, setBulkRombelId] = useState("");

  // Step 3 security & confirmation
  const [ackPreflight, setAckPreflight] = useState(false);
  const [aktifkanSetelah, setAktifkanSetelah] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthTotp, setReauthTotp] = useState("");
  const [konfirmasiFrasa, setKonfirmasiFrasa] = useState("");

  // Step 4 & batch history
  const [lastResult, setLastResult] = useState<{
    id_batch: string;
    ringkasan: Record<string, number>;
  } | null>(null);
  const [batches, setBatches] = useState<TransitionBatchRow[]>([]);
  const [rollbackTarget, setRollbackTarget] =
    useState<TransitionBatchRow | null>(null);
  const [rollbackAlasan, setRollbackAlasan] = useState("");
  const [rollbackFrasa, setRollbackFrasa] = useState("");
  const [rollbackPassword, setRollbackPassword] = useState("");
  const [rollbackTotp, setRollbackTotp] = useState("");

  const loadBatches = useCallback(async () => {
    try {
      const data = await getRiwayatBatchTransisi(50);
      setBatches(data);
    } catch {
      // Abaikan jika belum tersedia offline
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (!idTahunAsal && tahunAjaranList.length > 0) {
      const aktif = tahunAjaranList.find((t) => Number(t.is_aktif) === 1);
      setIdTahunAsal(
        String(
          aktif?.id_tahun_ajaran ?? tahunAjaranList[0].id_tahun_ajaran ?? "",
        ),
      );
    }
  }, [idTahunAsal, tahunAjaranList]);

  const tahunAsalRow = useMemo(
    () =>
      tahunAjaranList.find((t) => String(t.id_tahun_ajaran) === idTahunAsal),
    [tahunAjaranList, idTahunAsal],
  );
  const tahunTujuanRow = useMemo(
    () =>
      tahunAjaranList.find((t) => String(t.id_tahun_ajaran) === idTahunTujuan),
    [tahunAjaranList, idTahunTujuan],
  );

  const detectedMode: TransitionMode = useMemo(() => {
    if (!tahunAsalRow || !tahunTujuanRow) return "ganti_tahun";
    return deteksiModeTransisi(
      {
        nama_tahun: String(tahunAsalRow.nama_tahun ?? ""),
        semester: String(tahunAsalRow.semester ?? ""),
      },
      {
        nama_tahun: String(tahunTujuanRow.nama_tahun ?? ""),
        semester: String(tahunTujuanRow.semester ?? ""),
      },
    );
  }, [tahunAsalRow, tahunTujuanRow]);

  const rombelAsalMap = useMemo(() => {
    const map = new Map<string, RombelRingkas>();
    for (const r of preview?.rombel_asal ?? []) {
      map.set(r.id_rombel, r);
    }
    return map;
  }, [preview]);

  const rombelTujuanMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of preview?.rombel_tujuan ?? []) {
      map.set(r.id_rombel, r.nama_rombel);
    }
    return map;
  }, [preview]);

  const ringkasan = useMemo(
    () => hitungRingkasanBatch(mapped.map((m) => ({ aksi: m.aksi }))),
    [mapped],
  );

  const handleLoadPreview = useCallback(
    async (options?: { goToStep2?: boolean; preserveFeedback?: boolean }) => {
      const goToStep2 = options?.goToStep2 ?? false;
      const preserveFeedback = options?.preserveFeedback ?? false;

      if (!idTahunAsal || !idTahunTujuan) {
        if (goToStep2) {
          setFeedback({
            tone: "warning",
            message: "Pilih tahun ajaran asal dan tujuan terlebih dahulu.",
          });
        }
        return;
      }
      if (idTahunAsal === idTahunTujuan) {
        setFeedback({
          tone: "warning",
          message: "Tahun ajaran asal dan tujuan tidak boleh sama.",
        });
        return;
      }
      setLoading(true);
      if (!preserveFeedback) setFeedback(null);
      try {
        const res = await previewTransisiTahun({
          id_tahun_asal: idTahunAsal,
          id_tahun_tujuan: idTahunTujuan,
          mode: detectedMode,
        });
        setPreview(res);
        setMapped(
          res.items.map((item) => ({
            ...item,
            aksi: item.aksi_default,
            id_rombel_tujuan: item.id_rombel_tujuan_default,
            alasan: "",
            isOverride: false,
          })),
        );
        setSelectedIds(new Set());
        const firstRombels = new Set(
          res.rombel_asal.slice(0, 2).map((r) => r.id_rombel),
        );
        setOpenRombels(firstRombels);
        if (goToStep2) setStep(2);
      } catch (err) {
        setFeedback({
          tone: "error",
          message:
            err instanceof Error
              ? err.message
              : "Gagal memuat pratinjau transisi.",
        });
      } finally {
        setLoading(false);
      }
    },
    [idTahunAsal, idTahunTujuan, detectedMode],
  );

  // Muat pratinjau rombel asal vs tujuan secara otomatis di Langkah 1 begitu kedua periode dipilih
  useEffect(() => {
    if (
      canTransition &&
      idTahunAsal &&
      idTahunTujuan &&
      idTahunAsal !== idTahunTujuan
    ) {
      void handleLoadPreview({ goToStep2: false, preserveFeedback: true });
    } else {
      setPreview(null);
      setMapped([]);
    }
  }, [canTransition, idTahunAsal, idTahunTujuan, handleLoadPreview]);

  const handleCloneStructure = async () => {
    if (!idTahunAsal || !idTahunTujuan || idTahunAsal === idTahunTujuan) {
      setFeedback({
        tone: "warning",
        message: "Pilih tahun ajaran asal dan tujuan yang berbeda lebih dulu.",
      });
      return;
    }
    setWorking(true);
    setFeedback(null);
    try {
      const res = await salinStrukturTransisi({
        id_tahun_asal: idTahunAsal,
        id_tahun_tujuan: idTahunTujuan,
        mode: detectedMode,
        salin_wali_kelas: salinWaliKelas,
        salin_guru_mapel: salinGuruMapel,
        salin_jadwal: salinJadwal,
      });
      const pesan =
        res.rombel_dibuat === 0 &&
        res.penugasan_disalin === 0 &&
        res.jadwal_disalin === 0
          ? `Semua rombel (${res.rombel_dilewati} kelas) sudah tersedia di periode tujuan. Anda bisa langsung lanjut ke Peta Siswa.`
          : `Struktur berhasil disalin: ${res.rombel_dibuat} rombel baru (${res.rombel_dilewati} sudah ada), ${res.penugasan_disalin} penugasan guru, ${res.jadwal_disalin} slot jadwal.`;
      setFeedback({
        tone: res.rombel_dibuat > 0 ? "success" : "warning",
        message: pesan,
      });
      await onRefreshAcademic?.();
      await handleLoadPreview({ goToStep2: false, preserveFeedback: true });
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menyalin struktur rombel.",
      });
    } finally {
      setWorking(false);
    }
  };

  const resolveSameGradeTarget = useCallback(
    (item: MappedStudent): string | null => {
      if (!preview) return null;
      const asalObj: RombelRingkas = rombelAsalMap.get(item.id_rombel_asal) ?? {
        id_rombel: item.id_rombel_asal,
        id_tahun_ajaran: idTahunAsal,
        tingkat: item.tingkat_asal,
        nama_rombel: item.nama_rombel_asal,
        id_jurusan: null,
        id_unit: null,
      };
      return cocokkanRombelTujuan(
        asalObj,
        item.tingkat_asal,
        preview.rombel_tujuan,
      );
    },
    [preview, rombelAsalMap, idTahunAsal],
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mapped.filter((s) => {
      if (kpiFilter === "lanjut") {
        if (s.aksi !== "naik_kelas" && s.aksi !== "tetap_semester")
          return false;
      } else if (kpiFilter === "lulus") {
        if (s.aksi !== "lulus") return false;
      } else if (kpiFilter === "tinjau") {
        const perluTinjau =
          s.aksi === "tinggal_kelas" ||
          s.aksi === "pindah" ||
          s.aksi === "keluar" ||
          s.aksi === "drop_out" ||
          (isAksiAktif(s.aksi) && !s.id_rombel_tujuan);
        if (!perluTinjau) return false;
      } else if (kpiFilter === "arsip") {
        if (s.aksi !== "lewati_arsip") return false;
      }
      if (!q) return true;
      return (
        s.nama_lengkap.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        s.nama_rombel_asal.toLowerCase().includes(q)
      );
    });
  }, [mapped, kpiFilter, searchQuery]);

  const groupedByRombel = useMemo(() => {
    const groups = new Map<
      string,
      { id: string; nama: string; tingkat: number; rows: MappedStudent[] }
    >();
    for (const s of filteredStudents) {
      const existing = groups.get(s.id_rombel_asal);
      if (existing) {
        existing.rows.push(s);
      } else {
        groups.set(s.id_rombel_asal, {
          id: s.id_rombel_asal,
          nama: s.nama_rombel_asal,
          tingkat: s.tingkat_asal,
          rows: [s],
        });
      }
    }
    return [...groups.values()];
  }, [filteredStudents]);

  const handleRowRombelChange = (idSiswa: string, newRombelId: string) => {
    setMapped((prev) =>
      prev.map((item) => {
        if (item.id_siswa !== idSiswa) return item;
        const cleanId = newRombelId || null;
        return {
          ...item,
          id_rombel_tujuan: cleanId,
          isOverride: true,
        };
      }),
    );
  };

  const applyBulkAction = (
    aksi: TransitionStudentAction,
    explicitRombelId?: string | null,
  ) => {
    if (selectedIds.size === 0) return;

    let changedCount = 0;
    let missingSameGradeCount = 0;
    const totalSelected = selectedIds.size;

    setMapped((prev) =>
      prev.map((item) => {
        if (!selectedIds.has(item.id_siswa)) return item;

        let nextRombel: string | null = null;
        if (aksi === "tinggal_kelas") {
          // Otomatis arahkan ke kelas/tingkat yang sama di tahun tujuan jika user tidak memilih rombel khusus
          nextRombel = explicitRombelId
            ? explicitRombelId
            : resolveSameGradeTarget(item);
          if (!nextRombel) missingSameGradeCount += 1;
        } else if (isAksiAktif(aksi)) {
          nextRombel =
            explicitRombelId !== undefined
              ? explicitRombelId
              : item.id_rombel_tujuan;
        } else {
          nextRombel = null;
        }

        if (item.aksi !== aksi || item.id_rombel_tujuan !== nextRombel) {
          changedCount += 1;
        }

        return {
          ...item,
          aksi,
          id_rombel_tujuan: nextRombel,
          isOverride: true,
        };
      }),
    );

    const namaRombelTarget = explicitRombelId
      ? (rombelTujuanMap.get(explicitRombelId) ?? explicitRombelId)
      : null;

    if (aksi === "tinggal_kelas") {
      if (missingSameGradeCount > 0) {
        setFeedback({
          tone: "warning",
          message: `${totalSelected} siswa ditandai Tinggal Kelas. ${missingSameGradeCount} siswa belum memiliki rombel tingkat yang sama di periode tujuan — pilih manual atau salin rombel di Langkah 1.`,
        });
      } else {
        setFeedback({
          tone: "success",
          message: `${totalSelected} siswa ditandai Tinggal Kelas dan otomatis diarahkan ke rombel tingkat yang sama di periode tujuan.`,
        });
      }
    } else if (namaRombelTarget && isAksiAktif(aksi)) {
      if (changedCount === 0) {
        setFeedback({
          tone: "warning",
          message: `${totalSelected} siswa terpilih sudah dipetakan ke ${namaRombelTarget}. Pilih rombel lain jika ingin memindahkan kelasnya.`,
        });
      } else {
        setFeedback({
          tone: "success",
          message: `${changedCount} siswa berhasil dipetakan ke rombel ${namaRombelTarget}.`,
        });
      }
    } else {
      setFeedback({
        tone: "success",
        message: `Status ${totalSelected} siswa diperbarui menjadi "${AKSI_LABEL[aksi]}".`,
      });
    }

    setSelectedIds(new Set());
    setBulkRombelId("");
  };

  const handleExportDraft = async () => {
    if (!preview) return;
    const headers = [
      "NIS",
      "NISN",
      "Nama Lengkap",
      "Rombel Asal",
      "Tingkat Asal",
      "Status Saat Ini",
      "Aksi Transisi",
      "Rombel Tujuan",
      "Tunggakan SPP (Rp)",
      "Rapor Beku",
      "Alasan / Catatan",
    ];
    const rows = mapped.map((s) => [
      s.nis,
      s.nisn,
      s.nama_lengkap,
      s.nama_rombel_asal,
      s.tingkat_asal,
      s.status_saat_ini,
      AKSI_LABEL[s.aksi],
      s.id_rombel_tujuan
        ? (rombelTujuanMap.get(s.id_rombel_tujuan) ?? s.id_rombel_tujuan)
        : "—",
      s.total_tunggakan,
      s.rapor_beku ? "Sudah" : "Belum",
      s.alasan,
    ]);
    const labelAsal = String(preview.tahun_asal.nama_tahun ?? "asal").replace(
      /[^a-zA-Z0-9-]/g,
      "-",
    );
    const labelTujuan = String(
      preview.tahun_tujuan.nama_tahun ?? "tujuan",
    ).replace(/[^a-zA-Z0-9-]/g, "-");
    await exportToExcel(
      `draf-transisi-${labelAsal}-ke-${labelTujuan}.xlsx`,
      "Draf Transisi",
      headers,
      rows,
    );
  };

  const handleExecute = async () => {
    if (!preview) return;
    setWorking(true);
    setFeedback(null);
    const batchId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    try {
      const res = await eksekusiTransisiTahun({
        id_batch: batchId,
        mode: preview.mode,
        id_tahun_asal: idTahunAsal,
        id_tahun_tujuan: idTahunTujuan,
        items: mapped.map((m) => ({
          id_siswa: m.id_siswa,
          aksi: m.aksi,
          id_rombel_tujuan: m.id_rombel_tujuan,
          alasan: m.alasan.trim() || null,
        })),
        konfirmasi_frasa: konfirmasiFrasa,
        ack_preflight_warnings: ackPreflight,
        reauth_password: reauthPassword,
        reauth_totp: reauthTotp.trim() || null,
        aktifkan_tahun_tujuan: aktifkanSetelah,
      });
      setLastResult({
        id_batch: res.id_batch,
        ringkasan: res.ringkasan as unknown as Record<string, number>,
      });
      setReauthPassword("");
      setReauthTotp("");
      setKonfirmasiFrasa("");
      setStep(4);
      setFeedback({
        tone: "success",
        message:
          "Transisi tahun ajaran berhasil dijalankan tanpa menghapus data lama.",
      });
      await onRefreshAcademic?.();
      await loadBatches();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Eksekusi transisi gagal. Periksa kembali koneksi & kredensial.",
      });
    } finally {
      setWorking(false);
    }
  };

  const handleActivateTargetYear = async () => {
    if (!idTahunTujuan) return;
    setWorking(true);
    try {
      await aktifkanTahunAjaran(idTahunTujuan);
      setFeedback({
        tone: "success",
        message: "Tahun ajaran tujuan berhasil diaktifkan.",
      });
      await onRefreshAcademic?.();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal mengaktifkan tahun ajaran.",
      });
    } finally {
      setWorking(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackTarget) return;
    setWorking(true);
    setFeedback(null);
    try {
      await batalkanTransisiTahun({
        id_batch: rollbackTarget.id_batch,
        alasan_batal: rollbackAlasan,
        konfirmasi_frasa: rollbackFrasa,
        reauth_password: rollbackPassword,
        reauth_totp: rollbackTotp.trim() || null,
      });
      setFeedback({
        tone: "success",
        message: `Batch ${rollbackTarget.id_batch} berhasil dibatalkan. Data peserta didik dipulihkan.`,
      });
      setRollbackTarget(null);
      setRollbackAlasan("");
      setRollbackFrasa("");
      setRollbackPassword("");
      setRollbackTotp("");
      await onRefreshAcademic?.();
      await loadBatches();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal membatalkan transisi.",
      });
    } finally {
      setWorking(false);
    }
  };

  const tahunOptions = useMemo(
    () =>
      tahunAjaranList.map((t) => ({
        value: String(t.id_tahun_ajaran),
        label: labelTahun(t),
      })),
    [tahunAjaranList],
  );

  const rombelTujuanOptions = useMemo(
    () =>
      (preview?.rombel_tujuan ?? []).map((r) => ({
        value: r.id_rombel,
        label: `${r.nama_rombel} (Tingkat ${r.tingkat})`,
      })),
    [preview],
  );

  const stepsDef = [
    { n: 1 as const, label: "Siapkan Rombel" },
    { n: 2 as const, label: "Peta Siswa" },
    { n: 3 as const, label: "Simulasi & Cek" },
    { n: 4 as const, label: "Selesai" },
  ];

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          tone={feedback.tone}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.message}
        </FeedbackBanner>
      ) : null}

      {!canTransition ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          Anda memiliki akses baca riwayat transisi. Eksekusi kenaikan kelas &
          transisi tahun ajaran membutuhkan izin{" "}
          <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs">
            academic.transition
          </code>
          .
        </div>
      ) : (
        <>
          {/* Stepper Horizontal Terhubung — Jelas Terpisah dari KPI Filter */}
          <nav
            aria-label="Alur langkah transisi"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3.5"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Alur Langkah Transisi (Langkah {step} dari 4)
              </span>
              <span className="text-[11px] text-slate-400">
                {stepsDef.find((s) => s.n === step)?.label}
              </span>
            </div>
            <ol className="flex items-center justify-between gap-1 overflow-x-auto pb-1">
              {stepsDef.map((s, idx) => {
                const active = step === s.n;
                const done = step > s.n;
                const clickable = s.n === 1 || s.n === 4 || Boolean(preview);
                return (
                  <Fragment key={s.n}>
                    <li className="shrink-0">
                      <button
                        type="button"
                        disabled={!clickable}
                        onClick={() => {
                          if (clickable) setStep(s.n);
                        }}
                        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-sky-500 text-slate-950 shadow-sm"
                            : done
                              ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                              : "bg-slate-800/80 text-slate-400 hover:text-slate-200 disabled:opacity-50"
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                            active
                              ? "bg-slate-950/20 text-slate-950"
                              : done
                                ? "bg-emerald-500 text-slate-950"
                                : "bg-slate-950 text-slate-300"
                          }`}
                        >
                          {done ? "✓" : s.n}
                        </span>
                        <span>{s.label}</span>
                      </button>
                    </li>
                    {idx < stepsDef.length - 1 ? (
                      <li
                        aria-hidden="true"
                        className={`h-0.5 min-w-[20px] flex-1 rounded-full ${
                          step > s.n ? "bg-emerald-500/60" : "bg-slate-800"
                        }`}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
            </ol>
          </nav>

          {/* Langkah 1: Siapkan Tahun & Rombel */}
          {step === 1 ? (
            <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-white">
                    1. Pilih Periode Asal & Tujuan
                  </h3>
                  <p className="text-sm text-slate-400">
                    Mode otomatis terdeteksi: lanjut semester (tingkat tetap)
                    atau ganti tahun ajaran (naik tingkat & kelulusan).
                  </p>
                </div>
                {tahunAsalRow && tahunTujuanRow ? (
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                      detectedMode === "lanjut_semester"
                        ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                        : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    Mode:{" "}
                    {detectedMode === "lanjut_semester"
                      ? "Lanjut Semester (Tingkat Tetap)"
                      : "Ganti Tahun Ajaran (Naik Kelas & Lulus)"}
                  </span>
                ) : null}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="transisi-tahun-asal"
                    className="text-xs font-medium text-slate-300"
                  >
                    Tahun Ajaran Asal
                  </label>
                  <PilihCari
                    id="transisi-tahun-asal"
                    value={idTahunAsal}
                    onChange={(e) => setIdTahunAsal(e.target.value)}
                    aria-label="Tahun ajaran asal"
                    className={PILIH_CARI_CLASS}
                  >
                    <option value="">-- Pilih Periode Asal --</option>
                    {tahunOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </PilihCari>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="transisi-tahun-tujuan"
                    className="text-xs font-medium text-slate-300"
                  >
                    Tahun Ajaran Tujuan
                  </label>
                  <PilihCari
                    id="transisi-tahun-tujuan"
                    value={idTahunTujuan}
                    onChange={(e) => setIdTahunTujuan(e.target.value)}
                    aria-label="Tahun ajaran tujuan"
                    className={PILIH_CARI_CLASS}
                  >
                    <option value="">-- Pilih Periode Tujuan --</option>
                    {tahunOptions
                      .filter((o) => o.value !== idTahunAsal)
                      .map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                  </PilihCari>
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div>
                  <p className="text-sm font-semibold text-white">
                    Salin Struktur Rombel ke Periode Tujuan (Opsional)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Menggandakan daftar kelas (mis. 7 A, 8 A, 9 A) dari periode
                    asal ke periode tujuan secara otomatis agar Anda tidak perlu
                    membuat rombel satu per satu. Rombel yang sudah ada tidak
                    akan diduplikasi.
                  </p>
                </div>

                {/* Status Rombel Live Asal vs Tujuan */}
                {preview ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                      <p className="text-xs font-semibold text-slate-300">
                        Rombel Periode Asal ({preview.rombel_asal.length} kelas)
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {preview.rombel_asal.length === 0 ? (
                          <span className="text-xs text-slate-500">
                            Belum ada rombel
                          </span>
                        ) : (
                          preview.rombel_asal.map((r) => (
                            <span
                              key={r.id_rombel}
                              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-300"
                            >
                              {r.nama_rombel}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                      <p className="text-xs font-semibold text-slate-300">
                        Rombel Periode Tujuan ({preview.rombel_tujuan.length}{" "}
                        kelas)
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {preview.rombel_tujuan.length === 0 ? (
                          <span className="text-xs text-amber-300">
                            Masih kosong — klik &ldquo;Salin Struktur Rombel
                            Otomatis&rdquo; di bawah
                          </span>
                        ) : (
                          preview.rombel_tujuan.map((r) => (
                            <span
                              key={r.id_rombel}
                              className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-300"
                            >
                              {r.nama_rombel}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-5 text-sm text-slate-300">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={salinWaliKelas}
                      onChange={(e) => setSalinWaliKelas(e.target.checked)}
                    />
                    Salin Wali Kelas
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={salinGuruMapel}
                      onChange={(e) => setSalinGuruMapel(e.target.checked)}
                    />
                    Salin Penugasan Guru Mapel
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={salinJadwal}
                      onChange={(e) => setSalinJadwal(e.target.checked)}
                    />
                    Salin Jadwal Mengajar (Draf)
                  </label>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={working || !idTahunAsal || !idTahunTujuan}
                    onClick={handleCloneStructure}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon name="document" className="h-4 w-4" />
                    {working
                      ? "Menyalin Struktur..."
                      : "Salin Struktur Rombel Otomatis"}
                  </button>
                  <button
                    type="button"
                    disabled={loading || !idTahunAsal || !idTahunTujuan}
                    onClick={() => handleLoadPreview({ goToStep2: true })}
                    className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? "Memuat Pratinjau..." : "Lanjut ke Peta Siswa →"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Langkah 2: Peta Kenaikan & Kelulusan */}
          {step === 2 && preview ? (
            <div className="space-y-4">
              {/* Ringkasan & Filter Cepat (Dipisah jelas dari Stepper) */}
              <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Ringkasan Pemetaan & Filter Cepat
                    </h3>
                    <p className="text-xs text-slate-400">
                      Klik salah satu kategori untuk menyaring daftar siswa di
                      bawah.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setKpiFilter("semua")}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      kpiFilter === "semua"
                        ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
                        : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    Tampilkan Semua ({ringkasan.total})
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {(
                    [
                      {
                        key: "lanjut",
                        label:
                          preview.mode === "lanjut_semester"
                            ? "Lanjut Semester"
                            : "Naik Kelas",
                        count: ringkasan.naik_kelas + ringkasan.tetap_semester,
                        accent: "border-l-emerald-500",
                        numClass: "text-emerald-300",
                      },
                      {
                        key: "lulus",
                        label: "Lulus / Alumni",
                        count: ringkasan.lulus,
                        accent: "border-l-indigo-500",
                        numClass: "text-indigo-300",
                      },
                      {
                        key: "tinjau",
                        label: "Tinggal / Mutasi / Tinjau",
                        count:
                          ringkasan.tinggal_kelas +
                          ringkasan.pindah +
                          ringkasan.keluar +
                          ringkasan.drop_out,
                        accent: "border-l-amber-500",
                        numClass: "text-amber-300",
                      },
                      {
                        key: "arsip",
                        label: "Arsip Lama Dilewati",
                        count: ringkasan.lewati_arsip,
                        accent: "border-l-slate-500",
                        numClass: "text-slate-300",
                      },
                    ] as const
                  ).map((card) => (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() =>
                        setKpiFilter((prev) =>
                          prev === card.key ? "semua" : card.key,
                        )
                      }
                      className={`rounded-xl border border-slate-800 border-l-4 ${card.accent} bg-slate-950/70 px-3.5 py-3 text-left transition hover:bg-slate-900 ${
                        kpiFilter === card.key
                          ? "ring-2 ring-sky-400"
                          : "opacity-95"
                      }`}
                    >
                      <p className="text-xs text-slate-400">{card.label}</p>
                      <div className="mt-1 flex items-baseline justify-between">
                        <p className={`text-2xl font-bold ${card.numClass}`}>
                          {card.count}
                        </p>
                        {kpiFilter === card.key ? (
                          <span className="text-[10px] font-semibold uppercase text-sky-400">
                            Aktif
                          </span>
                        ) : null}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Search & actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                <form
                  data-tanpa-konfirmasi
                  onSubmit={(e) => e.preventDefault()}
                  className="min-w-[220px] flex-1"
                >
                  <input
                    type="text"
                    aria-label="Cari siswa berdasarkan nama, NIS, NISN, atau rombel"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama, NIS, NISN, atau rombel asal..."
                    className={INPUT_CLASS}
                  />
                </form>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-700"
                  >
                    ← Kembali
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    Lanjut Simulasi →
                  </button>
                </div>
              </div>

              {/* Grouped Accordions */}
              <div className="space-y-3">
                {groupedByRombel.map((grp) => {
                  const isOpen = openRombels.has(grp.id);
                  const allChecked =
                    grp.rows.length > 0 &&
                    grp.rows.every((r) => selectedIds.has(r.id_siswa));
                  return (
                    <div
                      key={grp.id}
                      className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80"
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            aria-label={`Pilih semua siswa rombel ${grp.nama}`}
                            checked={allChecked}
                            onChange={(e) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                for (const r of grp.rows) {
                                  if (e.target.checked) next.add(r.id_siswa);
                                  else next.delete(r.id_siswa);
                                }
                                return next;
                              });
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setOpenRombels((prev) => {
                                const next = new Set(prev);
                                if (next.has(grp.id)) next.delete(grp.id);
                                else next.add(grp.id);
                                return next;
                              })
                            }
                            className="text-left"
                          >
                            <span className="font-semibold text-white">
                              {grp.nama}
                            </span>
                            <span className="ml-2 text-xs text-slate-400">
                              Tingkat {grp.tingkat} · {grp.rows.length} siswa
                            </span>
                          </button>
                        </div>
                      </div>
                      {isOpen ? (
                        <div className="overflow-x-auto border-t border-slate-800">
                          <table className="min-w-full text-sm">
                            <thead className="bg-slate-950/60 text-xs text-slate-400">
                              <tr>
                                <th className="w-10 px-3 py-2 text-left" />
                                <th className="px-3 py-2 text-left">Siswa</th>
                                <th className="px-3 py-2 text-left">Aksi</th>
                                <th className="px-3 py-2 text-left">
                                  Rombel Tujuan
                                </th>
                                <th className="px-3 py-2 text-left">
                                  Pre-Flight
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {grp.rows.map((s) => (
                                <tr
                                  key={s.id_siswa}
                                  className="hover:bg-slate-800/40"
                                >
                                  <td className="px-3 py-2">
                                    <input
                                      type="checkbox"
                                      aria-label={`Pilih siswa ${s.nama_lengkap}`}
                                      checked={selectedIds.has(s.id_siswa)}
                                      onChange={(e) => {
                                        setSelectedIds((prev) => {
                                          const next = new Set(prev);
                                          if (e.target.checked)
                                            next.add(s.id_siswa);
                                          else next.delete(s.id_siswa);
                                          return next;
                                        });
                                      }}
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <p className="font-medium text-white">
                                      {s.nama_lengkap}
                                    </p>
                                    <p className="text-xs text-slate-400">
                                      {s.nis || s.nisn || s.id_siswa}
                                    </p>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${AKSI_BADGE[s.aksi]}`}
                                      >
                                        {AKSI_LABEL[s.aksi]}
                                      </span>
                                      {s.isOverride ? (
                                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                          Diubah
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2 text-slate-300">
                                    {isAksiAktif(s.aksi) ? (
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs text-slate-400">
                                          {s.nama_rombel_asal} →
                                        </span>
                                        <select
                                          aria-label={`Rombel tujuan ${s.nama_lengkap}`}
                                          value={s.id_rombel_tujuan ?? ""}
                                          onChange={(e) =>
                                            handleRowRombelChange(
                                              s.id_siswa,
                                              e.target.value,
                                            )
                                          }
                                          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-sky-500 focus:outline-none"
                                        >
                                          <option value="">
                                            ⚠ Belum dipilih
                                          </option>
                                          {rombelTujuanOptions.map((o) => (
                                            <option
                                              key={o.value}
                                              value={o.value}
                                            >
                                              {o.label}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    ) : (
                                      <span className="text-xs text-slate-500">
                                        —
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-xs">
                                    <div className="flex flex-wrap gap-1.5">
                                      {s.total_tunggakan > 0 ? (
                                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-300">
                                          Tunggakan Rp{" "}
                                          {s.total_tunggakan.toLocaleString(
                                            "id-ID",
                                          )}
                                        </span>
                                      ) : null}
                                      {!s.rapor_beku &&
                                      s.status_saat_ini === "Aktif" ? (
                                        <span className="rounded bg-rose-500/15 px-2 py-0.5 text-rose-300">
                                          Rapor belum beku
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Floating Bulk Action Bar */}
              {selectedIds.size > 0 ? (
                <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/40 bg-slate-900/95 p-3.5 shadow-xl backdrop-blur">
                  <span className="text-sm font-semibold text-white">
                    {selectedIds.size} siswa dipilih
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-[210px]">
                      <PilihCari
                        value={bulkRombelId}
                        onChange={(e) => setBulkRombelId(e.target.value)}
                        aria-label="Pilih rombel tujuan massal"
                        className={PILIH_CARI_COMPACT_CLASS}
                      >
                        <option value="">Pindah ke Rombel...</option>
                        {rombelTujuanOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <button
                      type="button"
                      disabled={!bulkRombelId}
                      onClick={() =>
                        applyBulkAction(
                          preview.mode === "lanjut_semester"
                            ? "tetap_semester"
                            : "naik_kelas",
                          bulkRombelId,
                        )
                      }
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Terapkan Rombel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyBulkAction(
                          "tinggal_kelas",
                          bulkRombelId || undefined,
                        )
                      }
                      className="rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      Tinggal Kelas
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBulkAction("lulus", null)}
                      className="rounded-xl border border-indigo-500/30 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
                    >
                      Lulus
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBulkAction("pindah", null)}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                    >
                      Pindah
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBulkAction("drop_out", null)}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                    >
                      DO / Keluar
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Langkah 3: Simulasi Dry-Run, Pre-Flight & Pengaman */}
          {step === 3 && preview ? (
            <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <div>
                <h3 className="text-lg font-semibold text-white">
                  3. Simulasi & Pengaman Eksekusi
                </h3>
                <p className="text-sm text-slate-400">
                  Ringkasan dampak:{" "}
                  <strong className="text-emerald-300">
                    {ringkasan.naik_kelas + ringkasan.tetap_semester}{" "}
                    lanjut/naik
                  </strong>
                  ,{" "}
                  <strong className="text-indigo-300">
                    {ringkasan.lulus} lulus/alumni
                  </strong>
                  ,{" "}
                  <strong className="text-amber-300">
                    {ringkasan.tinggal_kelas} tinggal kelas
                  </strong>
                  ,{" "}
                  <strong className="text-rose-300">
                    {ringkasan.pindah + ringkasan.keluar + ringkasan.drop_out}{" "}
                    non-aktif
                  </strong>
                  , dan <strong>0 data lama dihapus</strong>.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportDraft}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700"
                >
                  <Icon name="download" className="h-4 w-4" />
                  Unduh Draf Rapat Pleno (Excel)
                </button>
                <Link
                  href="/settings"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700"
                >
                  Cadangkan Database (.sppgbak)
                </Link>
              </div>

              {preview.preflight.total_warnings > 0 ? (
                <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                  <p className="font-semibold">
                    Peringatan Pre-Flight ({preview.preflight.total_warnings})
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-xs">
                    {preview.preflight.tunggakan_count > 0 ? (
                      <li>
                        {preview.preflight.tunggakan_count} siswa aktif masih
                        memiliki tunggakan tagihan (tetap utuh untuk ditagih).
                      </li>
                    ) : null}
                    {preview.preflight.rapor_belum_beku_count > 0 ? (
                      <li>
                        {preview.preflight.rapor_belum_beku_count} siswa belum
                        memiliki snapshot rapor beku di periode asal.
                      </li>
                    ) : null}
                    {preview.preflight.kapasitas_lebih_rombel.map((k) => (
                      <li key={k.id_rombel}>
                        Rombel {k.nama_rombel} diproyeksikan melebihi kapasitas
                        ({k.proyeksi}/{k.kapasitas}).
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex items-center gap-2 pt-2 text-xs text-white">
                    <input
                      type="checkbox"
                      checked={ackPreflight}
                      onChange={(e) => setAckPreflight(e.target.checked)}
                    />
                    Saya memahami peringatan di atas dan tetap ingin melanjutkan
                    transisi.
                  </label>
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="transisi-reauth-password"
                    className="text-xs font-medium text-slate-300"
                  >
                    Password Akun Anda (Re-Autentikasi)
                  </label>
                  <input
                    id="transisi-reauth-password"
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Masukkan password akun..."
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="transisi-reauth-totp"
                    className="text-xs font-medium text-slate-300"
                  >
                    Kode 2FA TOTP (wajib bila 2FA aktif)
                  </label>
                  <input
                    id="transisi-reauth-totp"
                    type="text"
                    value={reauthTotp}
                    onChange={(e) => setReauthTotp(e.target.value)}
                    placeholder="6 digit kode autentikator"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="transisi-konfirmasi-frasa"
                  className="text-xs font-medium text-slate-300"
                >
                  Ketik frasa konfirmasi:{" "}
                  <code className="rounded bg-slate-950 px-1.5 py-0.5 text-sky-300">
                    {preview.frasa_konfirmasi}
                  </code>
                </label>
                <input
                  id="transisi-konfirmasi-frasa"
                  type="text"
                  value={konfirmasiFrasa}
                  onChange={(e) => setKonfirmasiFrasa(e.target.value)}
                  placeholder={preview.frasa_konfirmasi}
                  className={INPUT_CLASS}
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-200">
                <input
                  type="checkbox"
                  checked={aktifkanSetelah}
                  onChange={(e) => setAktifkanSetelah(e.target.checked)}
                />
                Langsung aktifkan periode tujuan setelah transisi selesai
              </label>

              <div className="flex flex-wrap justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm text-slate-200 hover:bg-slate-700"
                >
                  ← Kembali ke Peta
                </button>
                <button
                  type="button"
                  disabled={working || !reauthPassword || !konfirmasiFrasa}
                  onClick={handleExecute}
                  className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {working ? "Memproses..." : "Eksekusi Transisi Sekarang"}
                </button>
              </div>
            </div>
          ) : null}

          {/* Langkah 4: Selesai */}
          {step === 4 && lastResult ? (
            <div className="space-y-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-6">
              <h3 className="text-xl font-bold text-white">
                Transisi Selesai — ID Batch: {lastResult.id_batch}
              </h3>
              <p className="text-sm text-emerald-100">
                Seluruh riwayat kelas lama tersimpan utuh. Anda dapat
                mengaktifkan periode tujuan atau lanjut menerima siswa baru dari
                PMB.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleActivateTargetYear}
                  disabled={working || !idTahunTujuan}
                  className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Aktifkan Tahun Ajaran Tujuan
                </button>
                <Link
                  href="/pmb"
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                >
                  Masukkan Siswa Baru dari PMB
                </Link>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                >
                  Buat Transisi Baru
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* Riwayat Batch Transisi (Tampil juga untuk read-only academic.view) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-base font-semibold text-white">
            Riwayat Batch Transisi
          </h4>
          <button
            type="button"
            onClick={loadBatches}
            className="text-xs text-sky-400 hover:underline"
          >
            Muat ulang
          </button>
        </div>
        {batches.length === 0 ? (
          <p className="text-sm text-slate-400">
            Belum ada riwayat eksekusi transisi tahun ajaran.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left">Batch</th>
                  <th className="px-3 py-2 text-left">Periode</th>
                  <th className="px-3 py-2 text-left">Ringkasan</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {batches.map((b) => (
                  <tr key={b.id_batch}>
                    <td className="px-3 py-2">
                      <p className="font-mono text-xs text-white">
                        {b.id_batch}
                      </p>
                      <p className="text-xs text-slate-400">
                        {b.dieksekusi_oleh} · {b.created_at}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-300">
                      {b.nama_tahun_asal ?? b.id_tahun_asal} {b.semester_asal} →{" "}
                      {b.nama_tahun_tujuan ?? b.id_tahun_tujuan}{" "}
                      {b.semester_tujuan}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-300">
                      Naik: {b.ringkasan?.naik_kelas ?? 0} · Lanjut:{" "}
                      {b.ringkasan?.tetap_semester ?? 0} · Lulus:{" "}
                      {b.ringkasan?.lulus ?? 0}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          b.status === "Selesai"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canTransition && b.status === "Selesai" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRollbackTarget(b);
                            setRollbackFrasa("");
                            setRollbackAlasan("");
                            setRollbackPassword("");
                            setRollbackTotp("");
                          }}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                        >
                          Batalkan (Rollback)
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Rollback */}
      <Modal
        isOpen={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        title="Batalkan Transisi (Rollback)"
        subtitle={
          rollbackTarget
            ? `Batch ${rollbackTarget.id_batch} — hanya berhasil jika belum ada absensi/nilai/tagihan baru di periode tujuan.`
            : undefined
        }
      >
        {rollbackTarget ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <label
                htmlFor="transisi-rollback-alasan"
                className="text-xs text-slate-300"
              >
                Alasan Pembatalan
              </label>
              <input
                id="transisi-rollback-alasan"
                type="text"
                value={rollbackAlasan}
                onChange={(e) => setRollbackAlasan(e.target.value)}
                placeholder="Contoh: Salah memetakan rombel XI RPL 2"
                className={INPUT_CLASS}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="transisi-rollback-frasa"
                className="text-xs text-slate-300"
              >
                Ketik frasa batal:{" "}
                <code className="text-rose-300">
                  {bangunFrasaBatal(rollbackTarget.id_batch)}
                </code>
              </label>
              <input
                id="transisi-rollback-frasa"
                type="text"
                value={rollbackFrasa}
                onChange={(e) => setRollbackFrasa(e.target.value)}
                placeholder={bangunFrasaBatal(rollbackTarget.id_batch)}
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <input
                type="password"
                aria-label="Password akun untuk pembatalan"
                value={rollbackPassword}
                onChange={(e) => setRollbackPassword(e.target.value)}
                placeholder="Password akun Anda"
                className={INPUT_CLASS}
              />
              <input
                type="text"
                aria-label="Kode 2FA TOTP untuk pembatalan"
                value={rollbackTotp}
                onChange={(e) => setRollbackTotp(e.target.value)}
                placeholder="Kode 2FA (bila aktif)"
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRollbackTarget(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={
                  working ||
                  !rollbackAlasan.trim() ||
                  !rollbackFrasa.trim() ||
                  !rollbackPassword
                }
                onClick={handleConfirmRollback}
                className="rounded-xl bg-rose-500 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {working ? "Membatalkan..." : "Konfirmasi Rollback"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
