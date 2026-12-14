"use client";

import { Camera, Smartphone } from "lucide-react";
import { useId, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ButirUjianItem } from "@/lib/services/ujian-bank-soal";
import {
  type KunciIsianAngka,
  LABEL_TIPE_BUTIR,
} from "@/lib/validations/ujian-bank-soal";
import { PemutarVideoSoal } from "./PemutarVideoSoal";
import { TeksSoal } from "./TeksSoal";

export function PratinjauButirSiswa({
  butir,
  open,
  onOpenChange,
}: {
  butir: ButirUjianItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [opsiTerpilih, setOpsiTerpilih] = useState<string | null>(null);

  if (!butir) return null;

  const kunciAngka =
    butir.tipe === "isian_angka" ? (butir.kunci as KunciIsianAngka) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Smartphone className="h-4 w-4 text-primary" />
            <span>Pratinjau Layar Ponsel Siswa</span>
          </DialogTitle>
          <DialogDescription>
            Tampilan soal nomor {butir.urutan} ({LABEL_TIPE_BUTIR[butir.tipe]})
            di perangkat siswa.
          </DialogDescription>
        </DialogHeader>

        <div className="mx-auto mt-3 w-full max-w-[360px] rounded-2xl border-2 border-border bg-background p-4 shadow-inner">
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              Soal {butir.urutan}
            </span>
            <span>Bobot {butir.bobotPoin} poin</span>
          </div>

          <TeksSoal teks={butir.pertanyaanTeks} className="text-sm" />

          {butir.idGambarSoal ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-border bg-card p-1.5">
              {/* biome-ignore lint/performance/noImgElement: gambar soal dari database cloud, dilayani rute terautentikasi */}
              <img
                src={`/api/ujian/gambar/${butir.idGambarSoal}`}
                alt={`Gambar soal ${butir.urutan}`}
                className="max-h-48 w-full rounded-lg object-contain"
              />
            </div>
          ) : null}

          {butir.idVideoSoal ? (
            <div className="mt-3">
              <PemutarVideoSoal
                idVideo={butir.idVideoSoal}
                label={`Video soal ${butir.urutan}`}
                compact
              />
            </div>
          ) : null}

          <div className="mt-4 space-y-2">
            {butir.tipe === "pg" && butir.opsi
              ? butir.opsi.map((opsi) => {
                  const aktif = opsiTerpilih === opsi.kunci;
                  return (
                    <button
                      key={opsi.kunci}
                      type="button"
                      onClick={() => setOpsiTerpilih(opsi.kunci)}
                      className={`flex min-h-12 w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                        aktif
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted/50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          aktif
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-foreground"
                        }`}
                      >
                        {opsi.kunci}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {opsi.teks ? (
                          <TeksSoal teks={opsi.teks} className="text-sm" />
                        ) : null}
                        {opsi.idGambar ? (
                          // biome-ignore lint/performance/noImgElement: gambar soal dari database cloud, dilayani rute terautentikasi
                          <img
                            src={`/api/ujian/gambar/${opsi.idGambar}`}
                            alt={`Opsi ${opsi.kunci}`}
                            className="max-h-24 rounded-md object-contain"
                          />
                        ) : null}
                      </div>
                    </button>
                  );
                })
              : null}

            {butir.tipe === "isian_angka" ? (
              <div className="flex items-center gap-2">
                <input
                  id={`${id}-preview-angka`}
                  type="text"
                  inputMode="decimal"
                  aria-label="Pratinjau input jawaban angka"
                  placeholder="Ketik angka, misal 12,5 atau 3/4"
                  className="h-12 flex-1 rounded-xl border border-border bg-card px-3.5 text-base text-foreground"
                />
                {kunciAngka?.satuan ? (
                  <span className="rounded-xl border border-border bg-muted px-3 py-3 text-sm font-medium text-foreground">
                    {kunciAngka.satuan}
                  </span>
                ) : null}
              </div>
            ) : null}

            {butir.tipe === "isian_singkat" ? (
              <input
                id={`${id}-preview-singkat`}
                type="text"
                aria-label="Pratinjau input jawaban singkat"
                placeholder="Ketik jawaban singkat Anda..."
                className="h-12 w-full rounded-xl border border-border bg-card px-3.5 text-base text-foreground"
              />
            ) : null}

            {butir.tipe === "uraian" ? (
              <div className="space-y-2">
                <textarea
                  id={`${id}-preview-uraian`}
                  rows={4}
                  aria-label="Pratinjau input jawaban uraian"
                  placeholder="Tulis langkah dan jawaban Anda di sini..."
                  className="w-full rounded-xl border border-border bg-card p-3 text-base text-foreground"
                />
                {butir.izinkanFotoJawaban ? (
                  <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                    <Camera className="h-4 w-4 text-primary" />
                    <span>Siswa dapat melampirkan 1 foto kertas coretan</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
