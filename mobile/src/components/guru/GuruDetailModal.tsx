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
import { formatDisplayDate } from "@/lib/utils/date-display";
import { PESAN_HAPUS_GURU_KELUAR } from "@/lib/validations/hr-keluar";
import { shiftLabel } from "@/lib/validations/personnel";
import {
  izinKelolaFoto,
  jenisDariLabel,
} from "@/lib/validations/personnel-photo";

type DetailTab = "qr" | "info" | "aksi";

interface GuruDetailModalProps {
  guru: Record<string, unknown> | null;
  shifts: Record<string, unknown>[];
  canManage: boolean;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (item: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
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

export function GuruDetailModal({
  guru,
  shifts,
  canManage,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onPhotoChanged,
}: GuruDetailModalProps) {
  const { user } = useAuth();
  const [versiFoto, setVersiFoto] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>("qr");
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const idGuru = String(guru?.id_guru ?? "");

  useEffect(() => {
    if (!isOpen || !guru || !idGuru) return;
    let cancelled = false;
    setQrPng(null);
    setQrError(null);
    const payload = employeeQrPayload({ ...guru, id_unik: idGuru });
    if (!payload) {
      setQrError(
        "Barcode belum tersedia. Simpan ulang data guru untuk menerbitkan token absensinya.",
      );
      return;
    }
    createQrPng(payload, 360)
      .then((png) => {
        if (!cancelled) setQrPng(png);
      })
      .catch(() => {
        if (!cancelled) {
          setQrError(
            "Barcode belum tersedia. Simpan ulang data guru untuk menerbitkan token absensinya.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, guru, idGuru]);

  if (!guru) return null;

  const nama = String(guru.nama ?? "-");
  const gelar = guru.gelar ? `, ${String(guru.gelar)}` : "";
  const namaLengkap = `${nama}${gelar}`;
  const kodeKaryawan = String(guru.kode_karyawan ?? "-");
  const nip = String(guru.nip ?? "");
  const nuptk = String(guru.nuptk ?? "");
  const mapel = String(guru.spesialisasi_mapel || "Umum");
  const kepegawaian = String(guru.status_kepegawaian || "Honorer");
  const unit = String(guru.unit ?? "").trim();
  const noHp = String(guru.no_hp ?? "");
  const email = String(guru.email ?? "");
  const lp = String(guru.lp ?? "L");
  const statusAktif = String(guru.status_aktif ?? "Aktif");
  const statusQr = String(guru.status_qr ?? "Belum");
  const sudahKeluar = Boolean(guru.id_keluar);
  const isAktif = statusAktif === "Aktif";
  const tmt = formatDisplayDate(guru.tanggal_mulai_aktif);

  const shiftObj = shifts.find(
    (s) => Number(s.id_shift) === Number(guru.id_shift),
  );
  const shiftText = shiftObj
    ? shiftLabel(shiftObj)
    : `Shift #${String(guru.id_shift || 1)}`;

  const bolehKelolaFoto = hasPermission(
    user,
    izinKelolaFoto(jenisDariLabel("GURU")),
  );

  const rawNoHp = noHp.trim();
  const phoneDigits = rawNoHp.replace(/\D/g, "");
  const isValidPhone = Boolean(
    rawNoHp &&
      rawNoHp !== "-" &&
      rawNoHp.toLowerCase() !== "null" &&
      rawNoHp.toLowerCase() !== "undefined" &&
      rawNoHp.toLowerCase() !== "tidak ada" &&
      phoneDigits.length >= 5,
  );
  const bolehTelepon = isValidPhone;
  const waDigits = normalizeWhatsAppNumber(rawNoHp);
  const bolehWhatsApp = isValidPhone && waDigits.length >= 8;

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

  const tabs: Array<{ key: DetailTab; label: string }> = [
    { key: "qr", label: "Barcode QR" },
    { key: "info", label: "Info" },
    ...(canManage ? ([{ key: "aksi", label: "Aksi" }] as const) : []),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={namaLengkap}
      subtitle={`${mapel} • ${kepegawaian}`}
      titleId="guru-detail-modal-title"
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
              key={`${idGuru}-${versiFoto}`}
              idUnik={idGuru}
              nama={nama}
              className="size-12 rounded-2xl shadow-md"
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-slate-900 ${
                isAktif && !sudahKeluar
                  ? "bg-emerald-400 shadow-sm shadow-emerald-500/50"
                  : "bg-slate-500"
              }`}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-black leading-tight text-white">
              {namaLengkap}
            </span>
            <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-sky-400">
              <span className="truncate">{idGuru}</span>
              <button
                type="button"
                onClick={() => void handleCopyText(idGuru, "ID Guru")}
                title="Salin ID Guru"
                aria-label="Salin ID Guru"
                className="p-0.5 text-slate-400 transition hover:text-sky-300"
              >
                <Icon name="document" className="size-3" />
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-medium text-slate-300">
                {mapel} &bull; {kepegawaian}
              </span>
              {sudahKeluar ? (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                  Keluar {formatDisplayDate(guru.tanggal_selesai_aktif)}
                </span>
              ) : (
                <StatusBadge status={statusAktif} />
              )}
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
            <p className="text-sky-400">ID Unik: {idGuru || "-"}</p>
            <p className="text-slate-400">
              Kode Karyawan: {kodeKaryawan || nip || "-"}
            </p>
          </div>
          <p className="text-center text-[11px] text-slate-400">
            Arahkan barcode ini ke kamera terminal pemindai saat tiba dan
            pulang.
          </p>
        </div>
      ) : null}

      {/* Tab 2: Info Lengkap */}
      {activeTab === "info" ? (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            {bolehKelolaFoto ? (
              <PersonnelPhotoField
                idUnik={idGuru}
                nama={nama}
                onChanged={() => {
                  setVersiFoto((versi) => versi + 1);
                  onPhotoChanged?.();
                }}
              />
            ) : (
              <div className="flex items-center gap-3">
                <PersonnelPortrait
                  key={`${idGuru}-${versiFoto}`}
                  idUnik={idGuru}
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
                Identitas PTK
              </p>
            </div>
            <InfoRow
              label="ID Guru"
              value={idGuru}
              mono
              onCopy={() => void handleCopyText(idGuru, "ID Guru")}
              copyTooltip="Salin ID Guru"
            />
            <InfoRow
              label="Kode Karyawan"
              value={kodeKaryawan}
              mono
              onCopy={() => void handleCopyText(kodeKaryawan, "Kode Karyawan")}
              copyTooltip="Salin Kode"
            />
            <InfoRow label="NIP" value={nip || "-"} mono />
            <InfoRow label="NUPTK" value={nuptk || "-"} mono />
            <InfoRow label="Nama" value={nama} />
            <InfoRow label="Gelar" value={String(guru.gelar || "-")} />
            <InfoRow
              label="Jenis Kelamin"
              value={lp === "P" ? "Perempuan" : "Laki-laki"}
            />
            <InfoRow label="Email" value={email || "-"} />
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5">
              <Icon name="clock" className="size-3.5 text-sky-400" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Penugasan
              </p>
            </div>
            <InfoRow label="Spesialisasi Mapel" value={mapel} />
            <InfoRow label="Status Kepegawaian" value={kepegawaian} />
            <InfoRow label="Unit" value={unit || "-"} />
            <InfoRow label="Shift / Jam Scan" value={shiftText} />
            <InfoRow label="TMT" value={tmt} mono />
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-3.5 shadow-sm">
            <div className="mb-2 flex items-center gap-1.5">
              <Icon name="phone" className="size-3.5 text-sky-400" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Kontak &amp; QR
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] py-2">
              <span className="shrink-0 text-[11px] font-medium text-slate-400">
                No. HP
              </span>
              {isValidPhone ? (
                <div className="flex min-w-0 items-center justify-end gap-2">
                  <span
                    className="max-w-[120px] truncate font-mono text-[12px] font-semibold text-slate-200"
                    title={rawNoHp}
                  >
                    {rawNoHp}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {bolehWhatsApp ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenContact(
                            () => openWhatsAppChat(rawNoHp),
                            "WhatsApp",
                          )
                        }
                        title="Chat WhatsApp"
                        aria-label={`Chat WhatsApp ${nama}`}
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
                            () => openPhoneDialer(rawNoHp),
                            "Telepon",
                          )
                        }
                        title="Panggil Telepon"
                        aria-label={`Panggil Telepon ${nama}`}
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
            <div className="flex items-center justify-between gap-4 pt-2">
              <span className="text-[11px] font-medium text-slate-400">
                Status Token QR
              </span>
              <StatusBadge status={statusQr} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Tab 3: Aksi Manajemen */}
      {activeTab === "aksi" && canManage ? (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              onClose();
              onEdit(guru);
            }}
            className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-slate-800/60 p-4 text-left shadow-sm transition-all hover:bg-slate-800/90 active:scale-[0.99]"
          >
            <div>
              <p className="text-sm font-bold text-white">Edit Data Guru</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Ubah identitas, NIP/NUPTK, mapel, kepegawaian, dan shift
              </p>
            </div>
            <Icon
              name="chevron-right"
              className="size-5 shrink-0 text-slate-400"
            />
          </button>

          <button
            type="button"
            disabled={sudahKeluar}
            title={sudahKeluar ? PESAN_HAPUS_GURU_KELUAR : undefined}
            onClick={() => {
              triggerHaptic("warning");
              onDelete(idGuru);
            }}
            className="flex w-full items-center justify-between rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-left shadow-sm transition-all hover:bg-rose-500/15 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <div>
              <p className="text-sm font-bold text-rose-300">
                Hapus Profil Guru
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {sudahKeluar
                  ? PESAN_HAPUS_GURU_KELUAR
                  : "Hapus data salah input dari daftar PTK"}
              </p>
            </div>
            <Icon name="trash" className="size-5 shrink-0 text-rose-400" />
          </button>
        </div>
      ) : null}
    </Modal>
  );
}
