"use client";

import { PersonnelPortrait } from "@/components/personnel/PersonnelPortrait";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { formatDisplayDate } from "@/lib/utils/date-display";
import { PESAN_SUDAH_KELUAR } from "@/lib/validations/hr-keluar";

interface DrawerDetailKaryawanProps {
  karyawan: Record<string, unknown> | null;
  canManage: boolean;
  onClose: () => void;
  onShowQr: (row: Record<string, unknown>) => void;
  onEdit: (row: Record<string, unknown>) => void;
  onToggleStatus: (idUnik: string, currentStatus: string) => void;
}

function DetailField({
  label,
  value,
  mono = false,
  toneClass = "text-slate-100",
}: {
  label: string;
  value: string;
  mono?: boolean;
  toneClass?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </span>
      <span
        className={`mt-1 block break-words text-xs font-semibold ${mono ? "font-mono" : "font-sans"} ${toneClass}`}
      >
        {value || "-"}
      </span>
    </div>
  );
}

export function DrawerDetailKaryawan({
  karyawan,
  canManage,
  onClose,
  onShowQr,
  onEdit,
  onToggleStatus,
}: DrawerDetailKaryawanProps) {
  if (!karyawan) return null;

  const idUnik = String(karyawan.id_unik || "");
  const nama = String(karyawan.nama || "-");
  const divisi = String(karyawan.divisi || "-");
  const jabatan = String(karyawan.jabatan_status || "Staff");
  const statusAktif = String(karyawan.status_aktif || "Aktif");
  const isAktif = statusAktif === "Aktif";
  const sudahKeluar = Boolean(karyawan.id_keluar);
  const isBackup = String(karyawan.status_backup || "NORMAL") === "BACKUP";
  const qrSiap =
    String(karyawan.status_qr || "Belum") === "Generated" ||
    Boolean(karyawan.token_absensi);
  const lpLabel = karyawan.lp === "P" ? "Perempuan" : "Laki-laki";

  return (
    <Modal
      variant="drawer"
      isOpen={Boolean(karyawan)}
      onClose={onClose}
      title={nama}
      subtitle={`${divisi} · ${jabatan}`}
      titleId="detail-employee-title"
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onShowQr(karyawan)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700/60 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-900"
            >
              <Icon name="scanner" className="size-3.5" />
              <span>Lihat QR</span>
            </button>
            {canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(karyawan);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-700/60 bg-sky-950 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-900"
                >
                  <Icon name="edit" className="size-3.5" />
                  <span>Edit Data</span>
                </button>
                <button
                  type="button"
                  disabled={sudahKeluar}
                  title={sudahKeluar ? PESAN_SUDAH_KELUAR : undefined}
                  onClick={() => onToggleStatus(idUnik, statusAktif)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    isAktif
                      ? "border-rose-700/60 bg-rose-950 text-rose-300 hover:bg-rose-900"
                      : "border-emerald-700/60 bg-emerald-950 text-emerald-300 hover:bg-emerald-900"
                  }`}
                >
                  <span>{isAktif ? "Nonaktifkan" : "Aktifkan"}</span>
                </button>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 transition hover:bg-slate-700"
          >
            Tutup
          </button>
        </div>
      }
    >
      <div className="space-y-4 font-sans text-xs">
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <PersonnelPortrait idUnik={idUnik} nama={nama} />
            <div className="min-w-0">
              <h4 className="truncate text-sm font-bold text-white">{nama}</h4>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {divisi} · {jabatan}
              </p>
              <p className="mt-1 font-mono text-[11px] text-sky-400">
                {idUnik} · {String(karyawan.kode_karyawan || "-")}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {sudahKeluar ? (
              <span
                title={PESAN_SUDAH_KELUAR}
                className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300"
              >
                Keluar {formatDisplayDate(karyawan.tanggal_selesai_aktif)}
              </span>
            ) : (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  isAktif
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                }`}
              >
                {statusAktif}
              </span>
            )}
            {isBackup ? (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                Backup
              </span>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <DetailField label="ID Unik / NIK" value={idUnik} mono />
          <DetailField
            label="Kode Karyawan"
            value={String(karyawan.kode_karyawan || "-")}
            mono
          />
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Jenis Kelamin
            </span>
            <span
              className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                karyawan.lp === "P"
                  ? "border-fuchsia-700/60 bg-fuchsia-950/80 text-fuchsia-300"
                  : "border-blue-700/60 bg-blue-950/80 text-blue-300"
              }`}
            >
              {lpLabel}
            </span>
          </div>
          <DetailField
            label="Jenis Personil"
            value={String(karyawan.jenis_personil || "Pegawai")}
          />
          <DetailField
            label="Mode Penugasan"
            value={isBackup ? "Sedang Jadi Backup" : "Karyawan Utama"}
            toneClass={isBackup ? "text-amber-300" : "text-slate-100"}
          />
          <DetailField label="Unit" value={String(karyawan.unit || "-")} />
          <DetailField label="Divisi" value={divisi} />
          <DetailField label="Jabatan" value={jabatan} />
          <DetailField
            label="Shift Kerja"
            value={String(karyawan.nama_shift || "Shift 1 Pagi")}
          />
          <DetailField
            label="No. HP"
            value={String(karyawan.no_hp || "-")}
            mono
          />
          <DetailField label="Email" value={String(karyawan.email || "-")} />
          <DetailField
            label="Status QR"
            value={qrSiap ? "QR Siap" : "Belum QR"}
            toneClass={qrSiap ? "text-emerald-400" : "text-amber-400"}
          />
          <DetailField
            label="Tanggal Daftar"
            value={formatDisplayDate(karyawan.tanggal_daftar)}
            mono
          />
          <DetailField
            label="Mulai Aktif"
            value={formatDisplayDate(karyawan.tanggal_mulai_aktif)}
            mono
            toneClass="text-emerald-400"
          />
          <DetailField
            label="Selesai Aktif"
            value={formatDisplayDate(karyawan.tanggal_selesai_aktif)}
            mono
            toneClass="text-amber-400"
          />
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Catatan
          </span>
          <p className="leading-relaxed text-slate-300">
            {String(karyawan.catatan || "Tidak ada catatan khusus.")}
          </p>
        </div>
      </div>
    </Modal>
  );
}
