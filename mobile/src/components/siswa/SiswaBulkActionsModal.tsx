"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";

interface SiswaBulkActionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  bulkWorking: boolean;
  canManage: boolean;
  canLihatDapodik: boolean;
  canUbahDapodik: boolean;
  exportCount: number;
  dapodikExportCount: number;
  dapodikBusy?: boolean;
  onImportFile: (file: File) => void;
  onDownloadTemplate: () => void;
  onExport: () => void;
  onExportDapodik: () => void;
  onImportDapodik: () => void;
}

export function SiswaBulkActionsModal({
  isOpen,
  onClose,
  bulkWorking,
  canManage,
  canLihatDapodik,
  canUbahDapodik,
  exportCount,
  dapodikExportCount,
  dapodikBusy = false,
  onImportFile,
  onDownloadTemplate,
  onExport,
  onExportDapodik,
  onImportDapodik,
}: SiswaBulkActionsModalProps) {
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
        title="Aksi Massal Peserta Didik"
        titleId="siswa-bulk-actions-title"
        maxWidth="max-w-md"
        hideFooter
      >
        <div className="space-y-3 text-xs">
          {canManage ? (
            <>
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
                    <span className="font-mono text-sky-300">
                      nama_lengkap, nama_rombel
                    </span>{" "}
                    (atau{" "}
                    <span className="font-mono text-sky-300">id_rombel</span>).
                  </p>
                  <p className="text-slate-400">
                    Kolom opsional:{" "}
                    <span className="font-mono">
                      id_siswa, kode_personil, nis, nisn, jenis_kelamin,
                      kode_shift, nama_wali, no_whatsapp_wali, alamat, angkatan,
                      status, unit
                    </span>
                    .
                  </p>
                </div>
              ) : null}
            </>
          ) : null}

          {canLihatDapodik ? (
            <div
              className={
                canManage
                  ? "space-y-2 border-t border-white/10 pt-3"
                  : "space-y-2"
              }
            >
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Data DAPODIK
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={dapodikBusy || dapodikExportCount === 0}
                  onClick={() => {
                    onClose();
                    onExportDapodik();
                  }}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 text-[11px] font-bold text-sky-300 transition active:scale-95 disabled:opacity-50"
                >
                  <Icon name="download" className="size-4" />
                  <span>Ekspor DAPODIK ({dapodikExportCount})</span>
                </button>
                {canUbahDapodik ? (
                  <button
                    type="button"
                    disabled={dapodikBusy}
                    onClick={() => {
                      onClose();
                      onImportDapodik();
                    }}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-[11px] font-bold text-emerald-300 transition active:scale-95 disabled:opacity-50"
                  >
                    <Icon name="upload" className="size-4" />
                    <span>Impor DAPODIK</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
