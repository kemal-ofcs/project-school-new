"use client";

import { PersonnelPortrait } from "@/components/personnel/PersonnelPortrait";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { formatDisplayDate } from "@/lib/utils/date-display";
import { PESAN_HAPUS_GURU_KELUAR } from "@/lib/validations/hr-keluar";
import { shiftLabel } from "@/lib/validations/personnel";

interface DrawerDetailGuruProps {
  guru: Record<string, unknown> | null;
  shiftList: Record<string, unknown>[];
  canManage: boolean;
  onClose: () => void;
  onShowQr: (row: Record<string, unknown>) => void;
  onEdit: (row: Record<string, unknown>) => void;
  onDelete: (row: Record<string, unknown>) => void;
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

export function DrawerDetailGuru({
  guru,
  shiftList,
  canManage,
  onClose,
  onShowQr,
  onEdit,
  onDelete,
}: DrawerDetailGuruProps) {
  if (!guru) return null;

  const idGuru = String(guru.id_guru || "");
  const nama = String(guru.nama || "-");
  const gelar = guru.gelar ? `, ${String(guru.gelar)}` : "";
  const namaLengkap = `${nama}${gelar}`;
  const mapel = String(guru.spesialisasi_mapel || "Umum");
  const statusKepegawaian = String(guru.status_kepegawaian || "Honorer");
  const statusAktif = String(guru.status_aktif || "Aktif");
  const isAktif = statusAktif === "Aktif";
  const sudahKeluar = Boolean(guru.id_keluar);
  const qrSiap =
    String(guru.status_qr || "Belum") === "Generated" ||
    Boolean(guru.token_absensi);
  const lpLabel = guru.lp === "P" ? "Perempuan" : "Laki-laki";

  const shiftObj = shiftList.find(
    (s) => Number(s.id_shift) === Number(guru.id_shift),
  );
  const shiftText = shiftObj
    ? shiftLabel(shiftObj)
    : `Shift #${String(guru.id_shift || 1)}`;

  return (
    <Modal
      variant="drawer"
      isOpen={Boolean(guru)}
      onClose={onClose}
      title={namaLengkap}
      subtitle={`${mapel} · ${statusKepegawaian}`}
      titleId="detail-guru-title"
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onShowQr(guru)}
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
                    onEdit(guru);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-700/60 bg-sky-950 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-900"
                >
                  <Icon name="edit" className="size-3.5" />
                  <span>Edit Data</span>
                </button>
                <button
                  type="button"
                  disabled={sudahKeluar}
                  title={sudahKeluar ? PESAN_HAPUS_GURU_KELUAR : undefined}
                  onClick={() => onDelete(guru)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-700/60 bg-rose-950 px-3 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-900 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Icon name="trash" className="size-3.5" />
                  <span>Hapus</span>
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
            <PersonnelPortrait idUnik={idGuru} nama={nama} />
            <div className="min-w-0">
              <h4 className="truncate text-sm font-bold text-white">
                {namaLengkap}
              </h4>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {mapel} · {statusKepegawaian}
              </p>
              <p className="mt-1 font-mono text-[11px] text-sky-400">
                {idGuru} · {String(guru.kode_karyawan || "-")}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {sudahKeluar ? (
              <span
                title={PESAN_HAPUS_GURU_KELUAR}
                className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300"
              >
                Keluar {formatDisplayDate(guru.tanggal_selesai_aktif)}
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
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <DetailField label="ID Guru / Unik" value={idGuru} mono />
          <DetailField
            label="Kode Karyawan / PTK"
            value={String(guru.kode_karyawan || "-")}
            mono
          />
          <DetailField label="NIP" value={String(guru.nip || "-")} mono />
          <DetailField label="NUPTK" value={String(guru.nuptk || "-")} mono />
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Jenis Kelamin
            </span>
            <span
              className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                guru.lp === "P"
                  ? "border-fuchsia-700/60 bg-fuchsia-950/80 text-fuchsia-300"
                  : "border-blue-700/60 bg-blue-950/80 text-blue-300"
              }`}
            >
              {lpLabel}
            </span>
          </div>
          <DetailField label="Gelar" value={String(guru.gelar || "-")} />
          <DetailField label="Spesialisasi Mapel" value={mapel} />
          <DetailField label="Status Kepegawaian" value={statusKepegawaian} />
          <DetailField label="Unit" value={String(guru.unit || "-")} />
          <DetailField label="Shift / Jam Scan" value={shiftText} />
          <DetailField label="No. HP" value={String(guru.no_hp || "-")} mono />
          <DetailField label="Email" value={String(guru.email || "-")} />
          <DetailField
            label="Status QR"
            value={qrSiap ? "QR Siap" : "Belum QR"}
            toneClass={qrSiap ? "text-emerald-400" : "text-amber-400"}
          />
          <DetailField
            label="TMT (Mulai Aktif)"
            value={formatDisplayDate(guru.tanggal_mulai_aktif)}
            mono
            toneClass="text-emerald-400"
          />
          <DetailField
            label="Selesai Aktif"
            value={formatDisplayDate(guru.tanggal_selesai_aktif)}
            mono
            toneClass="text-amber-400"
          />
        </div>
      </div>
    </Modal>
  );
}
