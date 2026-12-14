"use client";

import { Film, Trash2, UploadCloud } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
  MAKS_BYTE_VIDEO_UJIAN,
  MIME_VIDEO_UJIAN,
  type MimeVideoUjian,
  UKURAN_POTONGAN_VIDEO_UJIAN,
} from "@/lib/validations/ujian-bank-soal";
import { PemutarVideoSoal } from "./PemutarVideoSoal";

function deteksiMimeVideo(file: File): MimeVideoUjian | null {
  const langsung = MIME_VIDEO_UJIAN.find((m) => m === file.type);
  if (langsung) return langsung;
  const nama = file.name.toLowerCase();
  if (nama.endsWith(".mp4") || nama.endsWith(".m4v")) return "video/mp4";
  if (nama.endsWith(".webm")) return "video/webm";
  return null;
}

export function UnggahVideoSoal({
  label,
  idVideo,
  onChange,
  onStatusUnggahChange,
  disabled = false,
}: {
  label: string;
  idVideo: string | null | undefined;
  onChange: (idBaru: string | null) => void;
  onStatusUnggahChange?: (sedangUnggah: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);
  const [mengunggah, setMengunggah] = useState(false);
  const [progresPersen, setProgresPersen] = useState(0);
  const [seretAktif, setSeretAktif] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function prosesFileVideo(file: File | undefined) {
    if (!file || isSubmittingRef.current || disabled) return;

    const mimeType = deteksiMimeVideo(file);
    if (!mimeType) {
      setGalat("Pilih berkas video berformat MP4 atau WebM.");
      return;
    }
    if (file.size <= 0) {
      setGalat("Berkas video kosong.");
      return;
    }
    if (file.size > MAKS_BYTE_VIDEO_UJIAN) {
      const maksMb = Math.round(MAKS_BYTE_VIDEO_UJIAN / (1024 * 1024));
      setGalat(`Ukuran video maksimal ${maksMb} MB.`);
      return;
    }

    const jumlahPotongan = Math.ceil(file.size / UKURAN_POTONGAN_VIDEO_UJIAN);
    isSubmittingRef.current = true;
    setMengunggah(true);
    setProgresPersen(0);
    setGalat(null);
    onStatusUnggahChange?.(true);

    let idVideoSesi: string | null = null;
    try {
      const resMulai = await fetch("/api/guru/bank-soal/video", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          aksi: "mulai",
          mimeType,
          ukuranByte: file.size,
          jumlahPotongan,
        }),
      });
      const isiMulai = await resMulai.json().catch(() => null);
      if (!resMulai.ok || !isiMulai?.idVideo) {
        setGalat(
          String(isiMulai?.message ?? "Gagal memulai sesi unggah video."),
        );
        return;
      }
      idVideoSesi = String(isiMulai.idVideo);

      for (let indeks = 0; indeks < jumlahPotongan; indeks++) {
        const awal = indeks * UKURAN_POTONGAN_VIDEO_UJIAN;
        const akhir = Math.min(file.size, awal + UKURAN_POTONGAN_VIDEO_UJIAN);
        const potonganBuffer = await file.slice(awal, akhir).arrayBuffer();

        const resChunk = await fetch(
          `/api/guru/bank-soal/video/${encodeURIComponent(idVideoSesi)}?indeks=${indeks}`,
          {
            method: "POST",
            headers: { "content-type": "application/octet-stream" },
            body: potonganBuffer,
          },
        );
        if (!resChunk.ok) {
          const isiChunk = await resChunk.json().catch(() => null);
          throw new Error(
            String(
              isiChunk?.message ??
                `Gagal mengunggah potongan video ke-${indeks + 1}.`,
            ),
          );
        }
        setProgresPersen(Math.round(((indeks + 1) / jumlahPotongan) * 100));
      }

      const resSelesai = await fetch("/api/guru/bank-soal/video", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          aksi: "selesai",
          idVideo: idVideoSesi,
        }),
      });
      const isiSelesai = await resSelesai.json().catch(() => null);
      if (!resSelesai.ok || !isiSelesai?.idVideo) {
        throw new Error(
          String(isiSelesai?.message ?? "Gagal menyelesaikan unggahan video."),
        );
      }

      onChange(String(isiSelesai.idVideo));
    } catch (error) {
      if (idVideoSesi) {
        try {
          await fetch("/api/guru/bank-soal/video", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ aksi: "batal", idVideo: idVideoSesi }),
          });
        } catch (cancelError) {
          console.warn(
            "[web-public] gagal membatalkan sesi unggah video:",
            cancelError,
          );
        }
      }
      console.error("[web-public] gagal mengunggah video soal:", error);
      setGalat(
        error instanceof Error
          ? error.message
          : "Gagal menghubungi server saat mengunggah video.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMengunggah(false);
      onStatusUnggahChange?.(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    await prosesFileVideo(file);
  }

  function handleDrop(e: React.DragEvent<HTMLElement>) {
    e.preventDefault();
    setSeretAktif(false);
    if (disabled || mengunggah) return;
    const file = e.dataTransfer.files?.[0];
    void prosesFileVideo(file);
  }

  return (
    <div className="space-y-2">
      <section
        aria-label={label}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !mengunggah) setSeretAktif(true);
        }}
        onDragLeave={() => setSeretAktif(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-3 transition ${
          seretAktif
            ? "border-primary bg-primary/10"
            : "border-border bg-background/80"
        }`}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="video/mp4,video/webm"
          aria-label={label}
          disabled={disabled || mengunggah}
          onChange={handleFileChange}
          className="sr-only"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={id}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted ${
              disabled || mengunggah ? "pointer-events-none opacity-50" : ""
            }`}
          >
            {mengunggah ? (
              <UploadCloud className="h-3.5 w-3.5 animate-pulse text-primary" />
            ) : (
              <Film className="h-3.5 w-3.5 text-primary" />
            )}
            <span>
              {mengunggah ? `Mengunggah Video (${progresPersen}%)...` : label}
            </span>
          </label>

          {idVideo ? (
            <button
              type="button"
              disabled={disabled || mengunggah}
              onClick={() => onChange(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/15 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus Video</span>
            </button>
          ) : null}
        </div>

        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Format MP4 atau WebM, maksimal 10 MB. Bisa klik tombol atau tarik
          berkas ke sini.
        </p>

        {mengunggah ? (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${progresPersen}%` }}
            />
          </div>
        ) : null}
      </section>

      {galat ? (
        <p className="text-xs text-destructive" role="alert">
          {galat}
        </p>
      ) : null}

      {idVideo ? (
        <PemutarVideoSoal idVideo={idVideo} label={label} compact />
      ) : null}
    </div>
  );
}
