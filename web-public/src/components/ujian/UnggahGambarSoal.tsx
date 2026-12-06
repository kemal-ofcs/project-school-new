"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { siapkanGambarUjian } from "@/lib/client/siapkan-gambar-ujian";

export function UnggahGambarSoal({
  label,
  idGambar,
  onChange,
  disabled = false,
  compact = false,
}: {
  label: string;
  idGambar: string | null | undefined;
  onChange: (idBaru: string | null) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);
  const [mengunggah, setMengunggah] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setMengunggah(true);
    setGalat(null);

    try {
      const disiapkan = await siapkanGambarUjian(file);
      if (!disiapkan.ok) {
        setGalat(disiapkan.pesan);
        return;
      }

      const res = await fetch("/api/guru/bank-soal/gambar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataUrl: disiapkan.dataUrl }),
      });
      const isi = await res.json();
      if (!res.ok || !isi?.idGambar) {
        setGalat(String(isi?.message ?? "Gagal mengunggah gambar."));
        return;
      }
      onChange(String(isi.idGambar));
    } catch (error) {
      console.error("[web-public] gagal mengunggah gambar soal:", error);
      setGalat("Gagal menghubungi server saat mengunggah gambar.");
    } finally {
      isSubmittingRef.current = false;
      setMengunggah(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={label}
          disabled={disabled || mengunggah}
          onChange={handleFileChange}
          className="sr-only"
        />
        <label
          htmlFor={id}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card font-medium text-foreground transition hover:bg-muted ${
            compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs"
          } ${disabled || mengunggah ? "pointer-events-none opacity-50" : ""}`}
        >
          <ImagePlus className="h-3.5 w-3.5 text-primary" />
          <span>{mengunggah ? "Mengunggah..." : label}</span>
        </label>

        {idGambar ? (
          <button
            type="button"
            disabled={disabled || mengunggah}
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/15 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Hapus Gambar</span>
          </button>
        ) : null}
      </div>

      {galat ? (
        <p className="text-xs text-destructive" role="alert">
          {galat}
        </p>
      ) : null}

      {idGambar ? (
        <div className="overflow-hidden rounded-xl border border-border bg-muted/30 p-2">
          {/* biome-ignore lint/performance/noImgElement: gambar soal dari database cloud, dilayani rute terautentikasi */}
          <img
            src={`/api/ujian/gambar/${idGambar}`}
            alt={label}
            className={
              compact
                ? "max-h-28 w-auto rounded-lg object-contain"
                : "max-h-56 w-auto rounded-lg object-contain"
            }
          />
        </div>
      ) : null}
    </div>
  );
}
