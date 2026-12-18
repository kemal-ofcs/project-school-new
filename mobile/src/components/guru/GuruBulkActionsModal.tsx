"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";

interface GuruBulkActionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  bulkWorking: boolean;
  exportCount: number;
  onImportFile: (file: File) => void;
  onDownloadTemplate: () => void;
  onExport: () => void;
}

export function GuruBulkActionsModal({
  isOpen,
  onClose,
  bulkWorking,
  exportCount,
  onImportFile,
  onDownloadTemplate,
  onExport,
}: GuruBulkActionsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showHint, setShowHint] = useState(false);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.csv"
        aria-label="Pilih berkas Excel untuk diimpor"
        disabled={bulkWorking}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            onClose();
            onImportFile(file);
          }
        }}
        className="sr-only"
      />

      <Modal
        isOpen={isOpen}
        onClose={() => {
          if (!bulkWorking) onClose();
        }}
        title="Aksi Massal Guru"
        titleId="guru-bulk-actions-title"
        maxWidth="max-w-md"
        hideFooter
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={bulkWorking}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-[11px] font-bold text-emerald-300 transition active:scale-95 disabled:opacity-50"
            >
              <Icon name="upload" className="size-4" />
              <span>{bulkWorking ? "Memproses…" : "Impor Excel/CSV"}</span>
            </button>
            <button
              type="button"
              disabled={bulkWorking}
              onClick={() => {
                onClose();
                onDownloadTemplate();
              }}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-[11px] font-bold text-slate-300 transition active:scale-95 disabled:opacity-50"
            >
              <Icon name="document" className="size-4" />
              <span>Unduh Template</span>
            </button>
          </div>

          <button
            type="button"
            disabled={bulkWorking || exportCount === 0}
            onClick={() => {
              onClose();
              onExport();
            }}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 text-[11px] font-bold text-sky-300 transition active:scale-95 disabled:opacity-50"
          >
            <Icon name="download" className="size-4" />
            <span>Ekspor Excel ({exportCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHint((prev) => !prev)}
            className="w-full py-1 text-center text-[11px] font-semibold text-slate-400 hover:text-slate-200"
          >
            {showHint
              ? "Sembunyikan panduan impor"
              : "Lihat panduan kolom impor Excel"}
          </button>

          {showHint ? (
            <div className="space-y-1.5 rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-[11px] leading-relaxed text-slate-300">
              <p>
                Kolom wajib:{" "}
                <span className="font-mono text-sky-300">nama</span>.
              </p>
              <p className="text-slate-400">
                Kolom opsional:{" "}
                <span className="font-mono">
                  id_guru, kode_karyawan, gelar, nip, nuptk, spesialisasi_mapel,
                  status_kepegawaian, lp, no_hp, email, kode_shift,
                  status_aktif, unit
                </span>
                .
              </p>
            </div>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
