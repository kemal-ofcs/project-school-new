"use client";

import { useEffect, useState } from "react";
import { PersonnelPhotoField } from "@/components/PersonnelPhotoField";
import { PersonnelPortrait } from "@/components/personnel/PersonnelPortrait";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import {
  normalizeWhatsAppNumber,
  openPhoneDialer,
  openWhatsAppChat,
} from "@/lib/client/open-url";
import { createQrPng, employeeQrPayload } from "@/lib/client/qr-code";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getRiwayatKelasSiswa,
  type StudentClassHistoryRow,
} from "@/lib/gateways/academic-transition";
import { labelTahunAjaran, shiftLabel } from "@/lib/validations/personnel";
import {
  izinKelolaFoto,
  jenisDariLabel,
} from "@/lib/validations/personnel-photo";
import {
  type BarisDapodikSiswa,
  isianKurangDapodik,
} from "@/lib/validations/siswa-dapodik";

type DetailTab = "qr" | "info" | "aksi";

interface SiswaDetailModalProps {
  siswa: Record<string, unknown> | null;
  tahunList: Record<string, unknown>[];
  shifts: Record<string, unknown>[];
  canManage: boolean;
  canResetWali: boolean;
  canLihatDapodik: boolean;
  dapodikBaris?: BarisDapodikSiswa | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (item: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
  onOpenWali: (item: Record<string, unknown>) => void;
  onOpenDapodik: (item: Record<string, unknown>) => void;
  onEnsureQrPayload: (item: Record<string, unknown>) => Promise<string>;
  onPhotoChanged?: () => void;
}

function InfoRow({
  label,
  value,
  mono = false,
  onCopy,
  copyTooltip,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
  copyTooltip?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2 last:border-0">
      <span className="max-w-[120px] shrink-0 text-[11px] font-medium text-slate-400">
        {label}
      </span>
      <div className="flex min-w-0 items-center justify-end gap-1.5">
        <span
          className={`min-w-0 break-words text-right text-[12px] font-semibold text-slate-200 ${
            mono ? "font-mono" : "font-sans"
          }`}
        >
          {value || "-"}
        </span>
        {onCopy && value && value !== "-" ? (
          <button
            type="button"
            onClick={onCopy}
            title={copyTooltip || "Salin"}
            aria-label={copyTooltip || `Salin ${label}`}
            className="grid size-6 shrink-0 place-items-center rounded-lg bg-white/5 text-slate-400 transition hover:bg-white/15 hover:text-slate-200 active:scale-90"
          >
            <Icon name="document" className="size-3" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SiswaDetailModal({
  siswa,
  tahunList,
  shifts,
  canManage,
  canResetWali,
  canLihatDapodik,
  dapodikBaris,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onOpenWali,
  onOpenDapodik,
  onEnsureQrPayload,
  onPhotoChanged,
}: SiswaDetailModalProps) {
  const { user } = useAuth();
  const [versiFoto, setVersiFoto] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>("qr");
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const idSiswa = String(siswa?.id_siswa ?? "");
  const [riwayatKelas, setRiwayatKelas] = useState<StudentClassHistoryRow[]>(
    [],
  );
  const [riwayatLoading, setRiwayatLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !idSiswa) {
      setRiwayatKelas([]);
      return;
    }
    let cancelled = false;
    setRiwayatLoading(true);
    getRiwayatKelasSiswa(idSiswa)
      .then((rows) => {
        if (!cancelled) setRiwayatKelas(rows);
      })
      .catch(() => {
        if (!cancelled) setRiwayatKelas([]);
      })
      .finally(() => {
        if (!cancelled) setRiwayatLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, idSiswa]);

  useEffect(() => {
    if (!isOpen || !siswa || !idSiswa) return;
    let cancelled = false;
    setQrPng(null);
    setQrError(null);

    const loadQr = async () => {
      try {
        let payload = employeeQrPayload({ ...siswa, id_unik: idSiswa });
        if (!payload) {
          payload = await onEnsureQrPayload(siswa);
        }
        const png = await createQrPng(payload, 360);
        if (!cancelled) setQrPng(png);
      } catch (err) {
        if (!cancelled) {
          setQrError(
            err instanceof Error
              ? err.message
              : "Barcode belum tersedia. Simpan ulang data peserta didik untuk menerbitkan token absensinya.",
          );
        }
      }
    };

    void loadQr();
    return () => {
      cancelled = true;
    };
  }, [isOpen, siswa, idSiswa, onEnsureQrPayload]);

  if (!siswa) return null;

  const nama = String(siswa.nama_lengkap ?? "-");
  const kodePersonil = String(siswa.kode_karyawan ?? siswa.nis ?? "-");
  const nis = String(siswa.nis ?? "");
  const nisn = String(siswa.nisn ?? "");
  const rombelText = siswa.tingkat
    ? `Kelas ${String(siswa.tingkat)}${siswa.nama_rombel ? ` - ${String(siswa.nama_rombel)}` : ""}`
    : String(siswa.nama_rombel || "-");
  const tahunObj = tahunList.find(
    (t) => t.id_tahun_ajaran === siswa.id_tahun_ajaran,
  );
  const tahunText = labelTahunAjaran(tahunObj) || "-";
  const unit = String(siswa.unit ?? "").trim();
  const status = String(siswa.status ?? "Aktif");
  const lp = String(siswa.jenis_kelamin ?? "L");
  const namaWali = String(siswa.nama_wali ?? "").trim();
  const rawNoWa = String(siswa.no_whatsapp_wali ?? "").trim();

  const shiftObj = shifts.find(
    (s) => Number(s.id_shift) === Number(siswa.id_shift),
  );
  const shiftText = shiftObj
    ? shiftLabel(shiftObj)
    : `Shift #${String(siswa.id_shift ?? "-")}`;

  const bolehKelolaFoto = hasPermission(
    user,
    izinKelolaFoto(jenisDariLabel("SISWA")),
  );

  const phoneDigits = rawNoWa.replace(/\D/g, "");
  const isValidPhone = Boolean(
    rawNoWa &&
      rawNoWa !== "-" &&
      rawNoWa.toLowerCase() !== "null" &&
      rawNoWa.toLowerCase() !== "undefined" &&
      rawNoWa.toLowerCase() !== "tidak ada" &&
      phoneDigits.length >= 5,
  );
  const bolehTelepon = isValidPhone;
  const waDigits = normalizeWhatsAppNumber(rawNoWa);
  const bolehWhatsApp = isValidPhone && waDigits.length >= 8;

  const dapodikKurang =
    canLihatDapodik && dapodikBaris !== undefined
      ? isianKurangDapodik(dapodikBaris).length
      : null;

  const handleOpenContact = async (
    buka: () => Promise<boolean>,
    label: string,
  ) => {
    triggerHaptic("light");
    const sukses = await buka();
    if (!sukses) {
      setContactError(
        `Tidak ada aplikasi ${label} yang bisa membuka nomor ini.`,
      );
      triggerHaptic("error");
      window.setTimeout(() => setContactError(null), 4000);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    if (!text || text === "-") return;
    try {
      await navigator.clipboard.writeText(text);
      triggerHaptic("success");
      setCopyToast(`${label} disalin`);
      setTimeout(() => setCopyToast(null), 2500);
    } catch {
      triggerHaptic("error");
    }
  };

  const showAksiTab = canManage || canResetWali || canLihatDapodik;
  const tabs: Array<{ key: DetailTab; label: string }> = [
    { key: "qr", label: "Barcode QR" },
    { key: "info", label: "Info" },
    ...(showAksiTab ? ([{ key: "aksi", label: "Aksi" }] as const) : []),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={nama}
      subtitle={`${rombelText} • ${tahunText}`}
      titleId="siswa-detail-modal-title"
      maxWidth="max-w-md"
    >
      {copyToast ? (
        <div className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/20 p-2 text-xs font-bold text-sky-300">
          <Icon name="check" className="size-3.5" />
          <span>{copyToast}</span>
        </div>
      ) : null}

      {/* Hero Profile Header */}
      <div className="mb-4 rounded-2xl border border-white/10 bg-gradient-to-b from-slate-800/80 to-slate-900/80 p-3.5 shadow-lg backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <PersonnelPortrait
              key={`${idSiswa}-${versiFoto}`}
              idUnik={idSiswa}
              nama={nama}
              className="size-12 rounded-2xl shadow-md"
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-slate-900 ${
                status === "Aktif"
                  ? "bg-emerald-400 shadow-sm shadow-emerald-500/50"
                  : "bg-slate-500"
              }`}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-black leading-tight text-white">
              {nama}
            </span>
            <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-sky-400">
              <span className="truncate">{idSiswa}</span>
              <button
                type="button"
                onClick={() => void handleCopyText(idSiswa, "ID Siswa")}
                title="Salin ID Siswa"
                aria-label="Salin ID Siswa"
                className="p-0.5 text-slate-400 transition hover:text-sky-300"
              >
                <Icon name="document" className="size-3" />
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-medium text-slate-300">
                {rombelText}
              </span>
              <StatusBadge status={status} />
            </div>
          </div>
        </div>
      </div>

      {/* Tab Segmented Control */}
      <div className="mb-4 flex gap-1.5 rounded-2xl border border-white/10 bg-slate-950/70 p-1">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setActiveTab(tab.key);
              }}
              className={`min-w-0 flex-1 truncate rounded-xl px-2 py-2 text-center text-xs font-bold transition-all ${
                isActive
                  ? "bg-sky-600 text-on-accent shadow-md shadow-sky-500/25"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <span className="block truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Barcode QR */}
      {activeTab === "qr" ? (
        <div className="flex flex-col items-center gap-3 py-2">
          {qrError ? (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-center text-xs text-amber-200">
              {qrError}
            </div>
          ) : qrPng ? (
            // biome-ignore lint/performance/noImgElement: data URI QR, bukan aset terkelola
            <img
              src={qrPng}
              alt={`Barcode absensi ${nama}`}
              className="size-56 rounded-2xl bg-white p-2"
            />
          ) : (
            <div className="grid size-56 place-items-center rounded-2xl border border-white/10 bg-slate-900/60 text-xs text-slate-400">
              Menyiapkan barcode...
            </div>
          )}
          <div className="space-y-0.5 text-center font-mono text-xs">
            <p className="text-sky-400">ID Unik: {idSiswa || "-"}</p>
            <p className="text-slate-400">Kode Personil: {kodePersonil}</p>
            <p className="text-slate-400">NIPD: {nis || "-"}</p>
          </div>
          <p className="text-center text-[11px] text-slate-400">
            Pindai barcode ini di scanner gerbang saat masuk dan pulang.
          </p>
        </div>
      ) : null}

      {/* Tab 2: Info Lengkap */}
      {activeTab === "info" ? (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            {bolehKelolaFoto ? (
              <PersonnelPhotoField
                idUnik={idSiswa}
                nama={nama}
                onChanged={() => {
                  setVersiFoto((versi) => versi + 1);
                  onPhotoChanged?.();
                }}
              />
            ) : (
              <div className="flex items-center gap-3">
                <PersonnelPortrait
                  key={`${idSiswa}-${versiFoto}`}
                  idUnik={idSiswa}
                  nama={nama}
                  className="h-28 w-24 rounded-xl"
                />
                <p className="text-[10px] text-slate-500">
                  Foto hanya bisa diubah pemegang izin kelola data ini.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5">
              <Icon name="user" className="size-3.5 text-sky-400" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Identitas Peserta Didik
              </p>
            </div>
            <InfoRow
              label="ID Unik"
              value={idSiswa}
              mono
              onCopy={() => void handleCopyText(idSiswa, "ID Unik")}
              copyTooltip="Salin ID Unik"
            />
            <InfoRow
              label="Kode Personil"
              value={kodePersonil}
              mono
              onCopy={() => void handleCopyText(kodePersonil, "Kode Personil")}
              copyTooltip="Salin Kode Personil"
            />
            <InfoRow
              label="NIPD / NIS"
              value={nis || "-"}
              mono
              onCopy={() => void handleCopyText(nis, "NIPD")}
              copyTooltip="Salin NIPD"
            />
            <InfoRow
              label="NISN"
              value={nisn || "-"}
              mono
              onCopy={() => void handleCopyText(nisn, "NISN")}
              copyTooltip="Salin NISN"
            />
            <InfoRow label="Nama Lengkap" value={nama} />
            <InfoRow
              label="Jenis Kelamin"
              value={lp === "P" ? "Perempuan" : "Laki-laki"}
            />
            <InfoRow
              label="Angkatan"
              value={String(siswa.angkatan || "-")}
              mono
            />
            <InfoRow label="Alamat" value={String(siswa.alamat || "-")} />
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5">
              <Icon name="clock" className="size-3.5 text-sky-400" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Akademik &amp; Penempatan
              </p>
            </div>
            <InfoRow label="Kelas / Rombel" value={rombelText} />
            <InfoRow label="Tahun Ajaran" value={tahunText} />
            <InfoRow label="Unit" value={unit || "-"} />
            <InfoRow label="Shift / Jam Scan" value={shiftText} />
            <div className="flex items-center justify-between gap-4 pt-2">
              <span className="text-[11px] font-medium text-slate-400">
                Status
              </span>
              <StatusBadge status={status} />
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5">
              <Icon name="phone" className="size-3.5 text-sky-400" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Orang Tua / Wali
              </p>
            </div>
            <InfoRow label="Nama Wali" value={namaWali || "Belum dicatat"} />
            <div className="flex items-center justify-between gap-2 pt-2">
              <span className="shrink-0 text-[11px] font-medium text-slate-400">
                WhatsApp Wali
              </span>
              {isValidPhone ? (
                <div className="flex min-w-0 items-center justify-end gap-2">
                  <span
                    className="max-w-[120px] truncate font-mono text-[12px] font-semibold text-slate-200"
                    title={rawNoWa}
                  >
                    {rawNoWa}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {bolehWhatsApp ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenContact(
                            () => openWhatsAppChat(rawNoWa),
                            "WhatsApp",
                          )
                        }
                        title="Chat WhatsApp"
                        aria-label={`Chat WhatsApp wali ${nama}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2 py-1 text-emerald-400 shadow-sm transition-all hover:bg-emerald-500/25 active:scale-95"
                      >
                        <Icon name="whatsapp" className="size-3.5 shrink-0" />
                        <span className="text-[10px] font-bold tracking-tight">
                          WA
                        </span>
                      </button>
                    ) : null}
                    {bolehTelepon ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenContact(
                            () => openPhoneDialer(rawNoWa),
                            "Telepon",
                          )
                        }
                        title="Panggil Telepon"
                        aria-label={`Panggil Telepon wali ${nama}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2 py-1 text-sky-400 shadow-sm transition-all hover:bg-sky-500/25 active:scale-95"
                      >
                        <Icon name="phone" className="size-3.5 shrink-0" />
                        <span className="text-[10px] font-bold tracking-tight">
                          Telp
                        </span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <span className="text-[12px] font-semibold text-slate-500">
                  -
                </span>
              )}
            </div>
            {contactError ? (
              <p
                role="alert"
                className="mt-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300"
              >
                {contactError}
              </p>
            ) : null}
          </div>

          {canLihatDapodik ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
              <div>
                <p className="text-xs font-bold text-white">Data DAPODIK</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {dapodikKurang === null
                    ? "Memeriksa status…"
                    : dapodikKurang === 0
                      ? "Semua isian wajib lengkap"
                      : `Kurang ${dapodikKurang} isian`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onClose();
                  onOpenDapodik(siswa);
                }}
                className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-300 active:scale-95"
              >
                Buka DAPODIK
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Tab 3: Aksi Manajemen */}
      {activeTab === "aksi" && showAksiTab ? (
        <div className="flex flex-col gap-3">
          {canResetWali ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onClose();
                onOpenWali(siswa);
              }}
              className="flex w-full items-center justify-between rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-left shadow-sm transition-all hover:bg-amber-500/15 active:scale-[0.99]"
            >
              <div>
                <p className="text-sm font-bold text-amber-300">
                  Akun Portal Wali &amp; Ujian
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Periksa status &amp; terbitkan kata sandi portal
                </p>
              </div>
              <Icon name="lock" className="size-5 shrink-0 text-amber-400" />
            </button>
          ) : null}

          {canLihatDapodik ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onClose();
                onOpenDapodik(siswa);
              }}
              className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-slate-800/60 p-4 text-left shadow-sm transition-all hover:bg-slate-800/90 active:scale-[0.99]"
            >
              <div>
                <p className="text-sm font-bold text-white">Data DAPODIK</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Lihat atau lengkapi berkas &amp; isian DAPODIK siswa
                </p>
              </div>
              <Icon name="document" className="size-5 shrink-0 text-sky-400" />
            </button>
          ) : null}

          {canManage ? (
            <>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onClose();
                  onEdit(siswa);
                }}
                className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-slate-800/60 p-4 text-left shadow-sm transition-all hover:bg-slate-800/90 active:scale-[0.99]"
              >
                <div>
                  <p className="text-sm font-bold text-white">
                    Edit Data Peserta Didik
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Ubah identitas, NIS/NISN, rombel, kontak wali, dan shift
                  </p>
                </div>
                <Icon
                  name="chevron-right"
                  className="size-5 shrink-0 text-slate-400"
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("warning");
                  onDelete(idSiswa);
                }}
                className="flex w-full items-center justify-between rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-left shadow-sm transition-all hover:bg-rose-500/15 active:scale-[0.99]"
              >
                <div>
                  <p className="text-sm font-bold text-rose-300">
                    Hapus Profil Peserta Didik
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Nonaktifkan peserta didik dari daftar rombel
                  </p>
                </div>
                <Icon name="trash" className="size-5 shrink-0 text-rose-400" />
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {siswa ? (
        <div className="mt-4 space-y-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-white">
              Jejak Kelas & Riwayat
            </p>
            <span className="text-[11px] text-slate-400">
              {riwayatKelas.length} periode
            </span>
          </div>
          {riwayatLoading ? (
            <p className="text-[11px] text-slate-400">Memuat riwayat kelas…</p>
          ) : riwayatKelas.length === 0 ? (
            <p className="text-[11px] text-slate-400">
              Belum ada catatan riwayat rombel lintas tahun ajaran.
            </p>
          ) : (
            <ol className="space-y-2 border-l border-slate-700 pl-3">
              {riwayatKelas.map((rw) => (
                <li key={rw.id_riwayat} className="relative text-[11px]">
                  <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-sky-400" />
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-white">
                      {rw.nama_rombel_snapshot} (Tingkat {rw.tingkat})
                    </span>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                      {rw.status_akhir}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {rw.nama_tahun ?? rw.id_tahun_ajaran}
                    {rw.semester ? ` · ${rw.semester}` : ""}
                    {rw.tanggal_selesai
                      ? ` · s.d. ${rw.tanggal_selesai}`
                      : rw.tanggal_mulai
                        ? ` · mulai ${rw.tanggal_mulai}`
                        : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
