"use client";

// Ikut disalin ke Mobile lewat `filesToCopy`.

import { useRef, useState } from "react";
import {
  INPUT,
  LABEL,
  TOMBOL_KEDUA,
  TOMBOL_UTAMA,
} from "@/components/inventory/gaya";
import { Modal } from "@/components/ui/Modal";
import {
  JENIS_LAPORAN,
  type JenisLaporan,
  MAKS_HARI_LAPORAN,
  validateRentangLaporan,
} from "@/lib/validations/laporan-kehadiran";
import { eksporLaporanKehadiran } from "./laporanKehadiranExcel";

/** Nilai awal isian saja; backend menilai rentangnya dengan jam database. */
function hariIniWib(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
    new Date(),
  );
}

export function EksporLaporanKehadiran({
  onClose,
  onTersimpan,
  defaultMulai,
  defaultSelesai,
  defaultJenis,
  defaultDivisi,
  opsiDivisi,
}: {
  onClose: () => void;
  onTersimpan: (namaBerkas: string) => void;
  defaultMulai?: string;
  defaultSelesai?: string;
  defaultJenis?: JenisLaporan | "";
  defaultDivisi?: string;
  opsiDivisi?: string[];
}) {
  const [selesai, setSelesai] = useState(() => defaultSelesai || hariIniWib());
  const [mulai, setMulai] = useState(
    () => defaultMulai || `${hariIniWib().slice(0, 8)}01`,
  );
  const [jenis, setJenis] = useState<JenisLaporan | "">(defaultJenis ?? "");
  const [divisi, setDivisi] = useState<string>(defaultDivisi ?? "");
  const [galat, setGalat] = useState("");
  const [menyimpan, setMenyimpan] = useState(false);
  const menyimpanRef = useRef(false);

  const daftarDivisi = Array.from(
    new Set([...(opsiDivisi ?? []), ...(defaultDivisi ? [defaultDivisi] : [])]),
  )
    .map((d) => d.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "id"));

  const ekspor = async () => {
    if (menyimpanRef.current) return;
    const rentang = validateRentangLaporan(mulai, selesai);
    if (!rentang.ok) {
      setGalat(rentang.error);
      return;
    }
    menyimpanRef.current = true;
    setMenyimpan(true);
    setGalat("");
    try {
      const hasil = await eksporLaporanKehadiran(mulai, selesai, jenis, divisi);
      if (hasil.sukses) onTersimpan(hasil.filename || "Laporan kehadiran");
    } catch (error) {
      setGalat(
        error instanceof Error
          ? error.message
          : "Laporan kehadiran tidak bisa dibuat.",
      );
    } finally {
      menyimpanRef.current = false;
      setMenyimpan(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Ekspor Laporan Kehadiran"
      titleId="laporan-kehadiran-judul"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={TOMBOL_KEDUA}>
            Batal
          </button>
          <button
            type="button"
            disabled={menyimpan}
            onClick={() => void ekspor()}
            className={TOMBOL_UTAMA}
          >
            {menyimpan ? "Menyusun..." : "Ekspor Excel"}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-300">
          Satu baris per orang dan satu kolom per tanggal (H, T, S, I, D, A,
          atau alasan libur), lalu total hadir, sakit, izin, dan seterusnya.
          Paling panjang {MAKS_HARI_LAPORAN} hari.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="laporan-mulai" className={LABEL}>
              Dari tanggal
            </label>
            <input
              id="laporan-mulai"
              type="date"
              value={mulai}
              max={selesai}
              onChange={(e) => setMulai(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="laporan-selesai" className={LABEL}>
              Sampai tanggal
            </label>
            <input
              id="laporan-selesai"
              type="date"
              value={selesai}
              min={mulai}
              onChange={(e) => setSelesai(e.target.value)}
              className={INPUT}
            />
          </div>
        </div>
        <div>
          <label htmlFor="laporan-jenis" className={LABEL}>
            Personil
          </label>
          <select
            id="laporan-jenis"
            value={jenis}
            onChange={(e) => {
              setJenis(e.target.value as JenisLaporan | "");
              setDivisi("");
            }}
            className={INPUT}
          >
            <option value="">Semua</option>
            {JENIS_LAPORAN.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        {daftarDivisi.length > 0 ? (
          <div>
            <label htmlFor="laporan-divisi" className={LABEL}>
              Divisi / Kelas
            </label>
            <select
              id="laporan-divisi"
              value={divisi}
              onChange={(e) => setDivisi(e.target.value)}
              className={INPUT}
            >
              <option value="">Semua Divisi / Kelas</option>
              {daftarDivisi.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {galat ? (
          <p
            role="alert"
            className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/20 text-sm text-rose-100"
          >
            {galat}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
