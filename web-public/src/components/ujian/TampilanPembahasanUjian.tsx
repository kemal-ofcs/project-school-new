"use client";

import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  MinusCircle,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { PemutarVideoSoal } from "@/components/ujian/PemutarVideoSoal";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import type {
  ButirPembahasanItem,
  DataPembahasanUjian,
} from "@/lib/services/ujian-pembahasan";
import { LABEL_TIPE_BUTIR } from "@/lib/validations/ujian-bank-soal";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

function lencanaStatus(status: ButirPembahasanItem["statusJawaban"]) {
  if (status === "benar") {
    return {
      label: "Benar",
      kelas: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      Ikon: CheckCircle2,
    };
  }
  if (status === "sebagian") {
    return {
      label: "Sebagian Benar",
      kelas: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
      Ikon: HelpCircle,
    };
  }
  if (status === "anulir") {
    return {
      label: "Bonus / Anulir",
      kelas: "bg-muted text-muted-foreground",
      Ikon: MinusCircle,
    };
  }
  if (status === "kosong") {
    return {
      label: "Tidak Dijawab",
      kelas: "bg-muted text-muted-foreground",
      Ikon: MinusCircle,
    };
  }
  return {
    label: "Belum Tepat",
    kelas: "bg-destructive/10 text-destructive",
    Ikon: XCircle,
  };
}

export function TampilanPembahasanUjian({
  data,
  hrefKembali,
  labelKembali,
}: {
  data: DataPembahasanUjian;
  hrefKembali: string;
  labelKembali: string;
}) {
  const jumlahBenar = data.butir.filter(
    (b) => b.statusJawaban === "benar",
  ).length;
  const jumlahSebagian = data.butir.filter(
    (b) => b.statusJawaban === "sebagian",
  ).length;
  const jumlahSalah = data.butir.filter(
    (b) => b.statusJawaban === "salah" || b.statusJawaban === "kosong",
  ).length;
  const tuntas = data.skorAkhir !== null && data.skorAkhir >= data.kkm;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={hrefKembali}
            className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{labelKembali}</span>
          </Link>
          <h1 className="text-xl font-bold text-foreground">
            Pembahasan: {data.namaPenilaian}
          </h1>
          <p className="text-xs text-muted-foreground">
            {data.namaMapel} · {data.namaJenis}
            {data.namaGuru ? ` · Guru: ${data.namaGuru}` : ""}
            {data.kumpulAt
              ? ` · Dikumpulkan ${formatWaktuWib(data.kumpulAt)}`
              : ""}
          </p>
        </div>

        {data.skorAkhir !== null ? (
          <div className="rounded-2xl border border-border bg-card px-5 py-3 text-right">
            <p className="text-[11px] font-medium text-muted-foreground">
              Skor Akhir
            </p>
            <p className="text-2xl font-bold text-foreground">
              {data.skorAkhir}
              <span className="text-sm font-normal text-muted-foreground">
                /{data.nilaiMaks}
              </span>
            </p>
            <p
              className={`mt-0.5 text-xs font-semibold ${
                tuntas
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-destructive"
              }`}
            >
              {tuntas ? "Tuntas" : "Perlu Remedial"} (KKTP {data.kkm})
            </p>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-700 dark:text-emerald-300">
          Benar: {jumlahBenar}
        </span>
        {jumlahSebagian > 0 ? (
          <span className="rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-700 dark:text-amber-300">
            Sebagian: {jumlahSebagian}
          </span>
        ) : null}
        <span className="rounded-full bg-destructive/10 px-3 py-1 font-semibold text-destructive">
          Salah / Kosong: {jumlahSalah}
        </span>
        <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
          Total Butir: {data.butir.length}
        </span>
      </div>

      <div className="space-y-4">
        {data.butir.map((butir) => {
          const badge = lencanaStatus(butir.statusJawaban);
          const Ikon = badge.Ikon;

          return (
            <article
              key={butir.idButir}
              className="space-y-3 rounded-2xl border border-border bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg bg-muted px-2.5 py-1 font-bold text-foreground">
                    No. {butir.urutan}
                  </span>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                    {LABEL_TIPE_BUTIR[butir.tipe]}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${badge.kelas}`}
                  >
                    <Ikon className="h-3 w-3" />
                    <span>{badge.label}</span>
                  </span>
                </div>

                <span className="text-xs font-semibold text-foreground">
                  Poin: {butir.skorPoin ?? 0} / {butir.bobotPoin}
                </span>
              </div>

              <div className="rounded-xl border border-border bg-background p-4 text-sm">
                <TeksSoal teks={butir.pertanyaanTeks} />
                {butir.idGambarSoal ? (
                  <div className="mt-3">
                    {/* biome-ignore lint/performance/noImgElement: gambar soal dari endpoint terautentikasi */}
                    <img
                      src={`/api/ujian/gambar/${butir.idGambarSoal}`}
                      alt={`Gambar soal nomor ${butir.urutan}`}
                      className="max-h-56 rounded-lg border border-border object-contain"
                    />
                  </div>
                ) : null}

                {butir.idVideoSoal ? (
                  <div className="mt-3">
                    <PemutarVideoSoal
                      idVideo={butir.idVideoSoal}
                      label={`Video soal nomor ${butir.urutan}`}
                      compact
                    />
                  </div>
                ) : null}
              </div>

              {butir.tipe === "pg" && butir.opsi ? (
                <div className="space-y-2">
                  {butir.opsi.map((opsi) => {
                    const dipilih = butir.pilihanPg === opsi.kunci;
                    const adalahKunci = butir.kunciPgJawaban === opsi.kunci;
                    return (
                      <div
                        key={opsi.kunci}
                        className={`rounded-xl border p-3 text-sm ${
                          adalahKunci
                            ? "border-emerald-500/40 bg-emerald-500/10"
                            : dipilih
                              ? "border-destructive/40 bg-destructive/10"
                              : "border-border bg-background"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <span className="font-bold text-foreground">
                              {opsi.kunci}.
                            </span>
                            <div className="space-y-1.5">
                              {opsi.teks ? <TeksSoal teks={opsi.teks} /> : null}
                              {opsi.idGambar ? (
                                // biome-ignore lint/performance/noImgElement: gambar opsi dari endpoint terautentikasi
                                <img
                                  src={`/api/ujian/gambar/${opsi.idGambar}`}
                                  alt={`Gambar opsi ${opsi.kunci}`}
                                  className="max-h-36 rounded-lg border border-border object-contain"
                                />
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                            {dipilih ? (
                              <span className="rounded bg-card px-2 py-0.5 text-foreground border border-border">
                                Jawaban Anda
                              </span>
                            ) : null}
                            {adalahKunci ? (
                              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                                Kunci Benar
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-background p-3 text-xs">
                    <p className="font-semibold text-muted-foreground">
                      Jawaban Anda
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                      {butir.jawabanTeks?.trim()
                        ? butir.jawabanTeks
                        : "(Tidak dijawab)"}
                    </p>
                    {butir.idGambarJawaban ? (
                      <div className="mt-2">
                        {/* biome-ignore lint/performance/noImgElement: foto cara hitung dari endpoint terautentikasi */}
                        <img
                          src={`/api/ujian/gambar/${butir.idGambarJawaban}`}
                          alt={`Foto jawaban nomor ${butir.urutan}`}
                          className="max-h-40 rounded-lg border border-border object-contain"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                      {butir.tipe === "uraian"
                        ? "Pedoman Penskoran"
                        : "Kunci Jawaban"}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                      {butir.kunciRingkas}
                    </p>
                  </div>
                </div>
              )}

              {butir.catatanGuru ? (
                <div className="rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-foreground">
                    Catatan Guru:{" "}
                  </span>
                  <span className="text-muted-foreground">
                    {butir.catatanGuru}
                  </span>
                </div>
              ) : null}

              {butir.pembahasanTeks ? (
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-sm">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-primary">
                    Pembahasan
                  </p>
                  <TeksSoal teks={butir.pembahasanTeks} />
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
