"use client";

import { useEffect, useState } from "react";
import { PersonnelPortrait } from "@/components/personnel/PersonnelPortrait";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  getRiwayatKelasSiswa,
  type StudentClassHistoryRow,
} from "@/lib/gateways/academic-transition";
import { normalizeOperatorPhone } from "@/lib/operators/contact";
import { labelTahunAjaran, shiftLabel } from "@/lib/validations/personnel";
import {
  type BarisDapodikSiswa,
  isianKurangDapodik,
} from "@/lib/validations/siswa-dapodik";

interface DrawerDetailSiswaProps {
  siswa: Record<string, unknown> | null;
  tahunList: Record<string, unknown>[];
  shiftList: Record<string, unknown>[];
  canManage: boolean;
  canResetWali: boolean;
  canLihatDapodik: boolean;
  dapodikBaris?: BarisDapodikSiswa | null;
  onClose: () => void;
  onShowQr: (row: Record<string, unknown>) => void;
  onEdit: (row: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
  onOpenWali: (row: Record<string, unknown>) => void;
  onOpenDapodik: (row: Record<string, unknown>) => void;
}

export function statusSiswaBadgeClass(status: string): string {
  switch (status) {
    case "Aktif":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
    case "Lulus":
      return "border-sky-500/40 bg-sky-500/15 text-sky-300";
    case "Pindah":
      return "border-amber-500/40 bg-amber-500/15 text-amber-300";
    default:
      return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  }
}

function DetailField({
  label,
  value,
  mono = false,
  toneClass = "text-slate-100",
  colSpan = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  toneClass?: string;
  colSpan?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 ${colSpan ? "col-span-2" : ""}`}
    >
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

export function DrawerDetailSiswa({
  siswa,
  tahunList,
  shiftList,
  canManage,
  canResetWali,
  canLihatDapodik,
  dapodikBaris,
  onClose,
  onShowQr,
  onEdit,
  onDelete,
  onOpenWali,
  onOpenDapodik,
}: DrawerDetailSiswaProps) {
  const idSiswaAktif = String(siswa?.id_siswa ?? "");
  const [riwayatKelas, setRiwayatKelas] = useState<StudentClassHistoryRow[]>(
    [],
  );
  const [riwayatLoading, setRiwayatLoading] = useState(false);

  useEffect(() => {
    if (!idSiswaAktif) {
      setRiwayatKelas([]);
      return;
    }
    let cancelled = false;
    setRiwayatLoading(true);
    getRiwayatKelasSiswa(idSiswaAktif)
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
  }, [idSiswaAktif]);

  if (!siswa) return null;

  const idSiswa = String(siswa.id_siswa || "");
  const namaLengkap = String(siswa.nama_lengkap || "-");
  const kodePersonil = String(siswa.kode_karyawan || siswa.nis || "-");
  const nis = String(siswa.nis || "-");
  const nisn = String(siswa.nisn || "-");
  const rombelLabel = siswa.tingkat
    ? `Kelas ${String(siswa.tingkat)}${siswa.nama_rombel ? ` - ${String(siswa.nama_rombel)}` : ""}`
    : String(siswa.nama_rombel || "-");
  const tahunObj = tahunList.find(
    (t) => t.id_tahun_ajaran === siswa.id_tahun_ajaran,
  );
  const tahunText = labelTahunAjaran(tahunObj) || "-";
  const shiftObj = shiftList.find(
    (s) => Number(s.id_shift) === Number(siswa.id_shift),
  );
  const shiftText = shiftObj
    ? shiftLabel(shiftObj)
    : `Shift #${String(siswa.id_shift ?? "-")}`;
  const status = String(siswa.status || "Aktif");
  const qrSiap =
    Boolean(siswa.token_absensi) ||
    Boolean(siswa.qr_code) ||
    String(siswa.status_qr || "") === "Generated";
  const lpLabel = siswa.jenis_kelamin === "P" ? "Perempuan" : "Laki-laki";

  const rawWa = String(siswa.no_whatsapp_wali || "").trim();
  const waNumber = normalizeOperatorPhone(rawWa).replace(/^\+/, "");
  const dapodikKurang =
    dapodikBaris !== undefined ? isianKurangDapodik(dapodikBaris).length : null;

  return (
    <Modal
      variant="drawer"
      isOpen={Boolean(siswa)}
      onClose={onClose}
      title={namaLengkap}
      subtitle={`${rombelLabel} · ${tahunText}`}
      titleId="detail-siswa-title"
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onShowQr(siswa)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700/60 bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-900"
            >
              <Icon name="scanner" className="size-3.5" />
              <span>Lihat QR</span>
            </button>
            {canResetWali ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWali(siswa);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-700/60 bg-amber-950 px-3 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-900"
              >
                <Icon name="lock" className="size-3.5" />
                <span>Akun Portal</span>
              </button>
            ) : null}
            {canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(siswa);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-700/60 bg-sky-950 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-900"
                >
                  <Icon name="edit" className="size-3.5" />
                  <span>Edit Data</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(idSiswa)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-700/60 bg-rose-950 px-3 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-900"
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
            <PersonnelPortrait idUnik={idSiswa} nama={namaLengkap} />
            <div className="min-w-0">
              <h4 className="truncate text-sm font-bold text-white">
                {namaLengkap}
              </h4>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {rombelLabel} · {tahunText}
              </p>
              <p className="mt-1 font-mono text-[11px] text-sky-400">
                ID {idSiswa} · NIPD {nis}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusSiswaBadgeClass(status)}`}
          >
            {status}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <DetailField label="ID Unik" value={idSiswa} mono />
          <DetailField label="Kode Personil" value={kodePersonil} mono />
          <DetailField label="NIPD / NIS" value={nis} mono />
          <DetailField label="NISN" value={nisn} mono />
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Jenis Kelamin
            </span>
            <span
              className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                siswa.jenis_kelamin === "P"
                  ? "border-fuchsia-700/60 bg-fuchsia-950/80 text-fuchsia-300"
                  : "border-blue-700/60 bg-blue-950/80 text-blue-300"
              }`}
            >
              {lpLabel}
            </span>
          </div>
          <DetailField
            label="Angkatan"
            value={String(siswa.angkatan || "-")}
            mono
          />
          <DetailField label="Kelas / Rombel" value={rombelLabel} />
          <DetailField label="Tahun Ajaran" value={tahunText} />
          <DetailField label="Unit" value={String(siswa.unit || "-")} />
          <DetailField label="Shift / Jam Scan" value={shiftText} />
          <DetailField
            label="Orang Tua / Wali"
            value={String(siswa.nama_wali || "Belum dicatat")}
          />
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              WhatsApp Wali
            </span>
            {rawWa ? (
              <a
                href={`https://wa.me/${waNumber}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 break-all font-mono text-xs font-semibold text-emerald-400 hover:underline"
              >
                <Icon name="whatsapp" className="size-3.5 shrink-0" />
                <span>{rawWa}</span>
              </a>
            ) : (
              <span className="mt-1 block text-xs font-semibold text-slate-400">
                Belum ada
              </span>
            )}
          </div>
          <DetailField
            label="Status QR"
            value={qrSiap ? "QR Siap" : "Belum QR"}
            toneClass={qrSiap ? "text-emerald-400" : "text-amber-400"}
          />
          <DetailField
            label="Alamat"
            value={String(siswa.alamat || "-")}
            colSpan
          />
        </div>

        {canLihatDapodik ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div>
              <p className="font-semibold text-white">Kelengkapan DAPODIK</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {dapodikKurang === null
                  ? "Memeriksa status data DAPODIK…"
                  : dapodikKurang === 0
                    ? "Semua isian wajib DAPODIK sudah lengkap."
                    : `Kurang ${dapodikKurang} isian wajib DAPODIK.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDapodik(siswa);
              }}
              className="shrink-0 rounded-xl border border-sky-700/60 bg-sky-950 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-900"
            >
              Buka Data DAPODIK
            </button>
          </div>
        ) : null}

        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-white">Jejak Kelas & Riwayat</p>
            <span className="text-[11px] text-slate-400">
              {riwayatKelas.length} periode
            </span>
          </div>
          {riwayatLoading ? (
            <p className="text-xs text-slate-400">Memuat riwayat kelas…</p>
          ) : riwayatKelas.length === 0 ? (
            <p className="text-xs text-slate-400">
              Belum ada catatan riwayat rombel lintas tahun ajaran.
            </p>
          ) : (
            <ol className="space-y-2 border-l border-slate-700 pl-3">
              {riwayatKelas.map((rw) => (
                <li key={rw.id_riwayat} className="relative text-xs">
                  <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-sky-400" />
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-white">
                      {rw.nama_rombel_snapshot} (Tingkat {rw.tingkat})
                    </span>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                      {rw.status_akhir}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {rw.nama_tahun ?? rw.id_tahun_ajaran}
                    {rw.semester ? ` · ${rw.semester}` : ""}
                    {rw.tanggal_selesai
                      ? ` · s.d. ${rw.tanggal_selesai}`
                      : rw.tanggal_mulai
                        ? ` · mulai ${rw.tanggal_mulai}`
                        : ""}
                  </p>
                  {rw.alasan ? (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {rw.alasan}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Modal>
  );
}
