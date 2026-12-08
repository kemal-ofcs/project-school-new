"use client";

import { Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import {
  AKSI_PELANGGARAN_UJIAN,
  type AksiPelanggaranUjian,
  BATAS_PELANGGARAN_MAKS,
  BATAS_PELANGGARAN_MIN,
  type KonfigurasiKeamananUjian,
  LABEL_AKSI_PELANGGARAN_UJIAN,
  LABEL_MODE_KEAMANAN_UJIAN,
  type ModeKeamananUjian,
  PRESET_KEAMANAN_UJIAN,
} from "@/lib/validations/ujian-pelaksanaan";

const PERINGKAT_AKSI: Record<AksiPelanggaranUjian, number> = {
  peringatan: 0,
  kunci_pengawas: 1,
  auto_kumpul: 2,
};

export function BagianKeamananJadwal({
  nilai,
  onChange,
  batasMinimal = null,
  idPrefix,
}: {
  nilai: KonfigurasiKeamananUjian;
  onChange: (baru: KonfigurasiKeamananUjian) => void;
  batasMinimal?: KonfigurasiKeamananUjian | null;
  idPrefix: string;
}) {
  const hanyaLonggar = Boolean(batasMinimal);
  const batasMin = batasMinimal
    ? batasMinimal.batasPelanggaran
    : BATAS_PELANGGARAN_MIN;
  const [teksBatas, setTeksBatas] = useState(String(nilai.batasPelanggaran));

  useEffect(() => {
    setTeksBatas(String(nilai.batasPelanggaran));
  }, [nilai.batasPelanggaran]);

  function terapkanPreset(mode: ModeKeamananUjian) {
    const preset = PRESET_KEAMANAN_UJIAN[mode];
    if (!batasMinimal) {
      onChange({ ...preset });
      return;
    }
    if (batasMinimal.modeKeamanan === "standar" && mode === "ketat") {
      return;
    }
    onChange({
      modeKeamanan: mode,
      batasPelanggaran: Math.max(
        preset.batasPelanggaran,
        batasMinimal.batasPelanggaran,
      ),
      aksiPelanggaran:
        PERINGKAT_AKSI[preset.aksiPelanggaran] >
        PERINGKAT_AKSI[batasMinimal.aksiPelanggaran]
          ? batasMinimal.aksiPelanggaran
          : preset.aksiPelanggaran,
      wajibFullscreen: preset.wajibFullscreen && batasMinimal.wajibFullscreen,
      kunciPerangkat: preset.kunciPerangkat && batasMinimal.kunciPerangkat,
      blokirSalinTempel:
        preset.blokirSalinTempel && batasMinimal.blokirSalinTempel,
      watermarkLayar: preset.watermarkLayar && batasMinimal.watermarkLayar,
    });
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {nilai.modeKeamanan === "ketat" ? (
            <ShieldAlert className="h-4 w-4 text-primary" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
          )}
          <span className="text-xs font-bold text-foreground">
            Keamanan Ruang Ujian
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {(["ketat", "standar"] as const).map((mode) => {
            const aktif = nilai.modeKeamanan === mode;
            const dilarang =
              hanyaLonggar &&
              batasMinimal?.modeKeamanan === "standar" &&
              mode === "ketat";
            return (
              <button
                key={mode}
                type="button"
                disabled={dilarang}
                onClick={() => terapkanPreset(mode)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  aktif
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:text-foreground"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {LABEL_MODE_KEAMANAN_UJIAN[mode]}
              </button>
            );
          })}
        </div>
      </div>

      {hanyaLonggar ? (
        <p className="flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:text-amber-200">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
          <span>
            Ujian sudah dimulai peserta — hanya pelonggaran yang diizinkan.
          </span>
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-batas-pelanggaran`}
            className="text-xs font-medium text-foreground"
          >
            Batas Pelanggaran Berat
          </label>
          <input
            id={`${idPrefix}-batas-pelanggaran`}
            type="number"
            min={batasMin}
            max={BATAS_PELANGGARAN_MAKS}
            value={teksBatas}
            onChange={(e) => {
              const mentah = e.target.value;
              setTeksBatas(mentah);
              if (mentah.trim() === "") return;
              const angka = Math.trunc(Number(mentah));
              if (
                Number.isFinite(angka) &&
                angka >= batasMin &&
                angka <= BATAS_PELANGGARAN_MAKS
              ) {
                onChange({ ...nilai, batasPelanggaran: angka });
              }
            }}
            onBlur={() => {
              const mentah = Math.trunc(Number(teksBatas));
              const terjepit = Number.isFinite(mentah)
                ? Math.max(batasMin, Math.min(BATAS_PELANGGARAN_MAKS, mentah))
                : batasMin;
              setTeksBatas(String(terjepit));
              if (terjepit !== nilai.batasPelanggaran) {
                onChange({ ...nilai, batasPelanggaran: terjepit });
              }
            }}
            className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-aksi-pelanggaran`}
            className="text-xs font-medium text-foreground"
          >
            Tindakan Saat Batas Tercapai
          </label>
          <select
            id={`${idPrefix}-aksi-pelanggaran`}
            value={nilai.aksiPelanggaran}
            onChange={(e) =>
              onChange({
                ...nilai,
                aksiPelanggaran: e.target.value as AksiPelanggaranUjian,
              })
            }
            className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
          >
            {AKSI_PELANGGARAN_UJIAN.map((aksi) => {
              const lebihKetat =
                batasMinimal !== null &&
                PERINGKAT_AKSI[aksi] >
                  PERINGKAT_AKSI[batasMinimal.aksiPelanggaran];
              return (
                <option key={aksi} value={aksi} disabled={lebihKetat}>
                  {LABEL_AKSI_PELANGGARAN_UJIAN[aksi]}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
        {(
          [
            ["wajibFullscreen", "Wajib layar penuh & deteksi split-screen"],
            ["kunciPerangkat", "Kunci 1 perangkat aktif (anti-joki)"],
            ["blokirSalinTempel", "Blokir salin-tempel, klik kanan & cetak"],
            ["watermarkLayar", "Tampilkan watermark identitas di soal"],
          ] as const
        ).map(([kunci, label]) => {
          const tidakBolehNyalakan =
            hanyaLonggar && batasMinimal !== null && !batasMinimal[kunci];
          return (
            <label
              key={kunci}
              className={`flex items-center gap-2 text-foreground ${
                tidakBolehNyalakan
                  ? "cursor-not-allowed opacity-50"
                  : "cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                checked={nilai[kunci]}
                disabled={tidakBolehNyalakan}
                onChange={(e) =>
                  onChange({ ...nilai, [kunci]: e.target.checked })
                }
              />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
