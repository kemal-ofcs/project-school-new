"use client";

import { useRef } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";

interface ModalImportKaryawanProps {
  isOpen: boolean;
  bulkWorking: boolean;
  onClose: () => void;
  onDownloadTemplate: () => void;
  onSelectFile: (file: File) => void;
}

export function ModalImportKaryawan({
  isOpen,
  bulkWorking,
  onClose,
  onDownloadTemplate,
  onSelectFile,
}: ModalImportKaryawanProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!bulkWorking) onClose();
      }}
      title="Import Data Karyawan (Excel)"
      titleId="import-karyawan-title"
      maxWidth="max-w-md"
    >
      <div className="space-y-4 font-sans text-xs">
        <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 text-slate-300 leading-relaxed space-y-2">
          <p className="font-semibold text-white">Panduan Singkat Impor</p>
          <p>
            Kolom wajib pada baris pertama:{" "}
            <span className="font-mono text-sky-300">
              id_unik, kode_karyawan, nama, divisi, kode_shift
            </span>
            .
          </p>
          <p className="text-slate-400">
            Data dengan ID unik atau kode karyawan yang sudah terdaftar akan
            dilewati dan tidak menimpa data lama.
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-3.5">
          <div>
            <p className="font-semibold text-white">Belum punya formatnya?</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Unduh template Excel dengan daftar shift terbaru.
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadTemplate}
            disabled={bulkWorking}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            <Icon name="document" className="size-3.5" />
            <span>Download Template Excel</span>
          </button>
        </div>

        <input
          ref={inputRef}
          aria-label="Berkas Excel untuk impor karyawan"
          type="file"
          accept=".xlsx"
          disabled={bulkWorking}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onSelectFile(file);
          }}
          className="sr-only"
        />

        <button
          type="button"
          disabled={bulkWorking}
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-500/40 bg-emerald-500/10 px-4 py-6 text-center transition hover:bg-emerald-500/15 disabled:opacity-50"
        >
          <Icon name="upload" className="size-6 text-emerald-400" />
          <span className="text-sm font-bold text-emerald-300">
            {bulkWorking ? "Memproses…" : "Pilih Berkas Excel (.xlsx)"}
          </span>
          <span className="text-[11px] text-slate-400">
            Klik untuk memilih file dari komputer Anda
          </span>
        </button>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="button"
            disabled={bulkWorking}
            onClick={onClose}
            className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </Modal>
  );
}
