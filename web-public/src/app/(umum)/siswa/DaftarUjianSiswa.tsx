"use client";

import {
  ArrowRight,
  Clock,
  KeyRound,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  DaftarUjianSiswa as DaftarUjianData,
  JadwalUjianSiswaItem,
} from "@/lib/services/ujian-siswa";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

export function DaftarUjianSiswa({
  dataAwal,
  modeBacaSaja = false,
}: {
  dataAwal: DaftarUjianData;
  modeBacaSaja?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const isSubmittingRef = useRef(false);

  const [ujianToken, setUjianToken] = useState<JadwalUjianSiswaItem | null>(
    null,
  );
  const [tokenInput, setTokenInput] = useState("");
  const [memulaiId, setMemulaiId] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  async function mulaiUjian(item: JadwalUjianSiswaItem, token?: string) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemulaiId(item.idJadwal);
    setGalat(null);
    try {
      const res = await fetch(`/api/siswa/ujian/${item.idJadwal}/mulai`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenRuang: token ?? null }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal memulai ujian."));
        return;
      }
      setUjianToken(null);
      setTokenInput("");
      router.push(`/siswa/ujian/${item.idJadwal}`);
    } catch (error) {
      console.error("[web-public] gagal mulai ujian:", error);
      setGalat("Gagal menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
      setMemulaiId(null);
    }
  }

  function handleKlikMulai(item: JadwalUjianSiswaItem) {
    if (modeBacaSaja) return;
    setGalat(null);
    if (item.statusPeserta === "Mengerjakan") {
      void mulaiUjian(item);
      return;
    }
    if (item.perluToken) {
      setTokenInput("");
      setUjianToken(item);
      return;
    }
    void mulaiUjian(item);
  }

  return (
    <div className="space-y-6">
      {modeBacaSaja ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground">
          Layanan pengerjaan ujian sementara dalam mode lihat saja. Anda tetap
          dapat melihat riwayat dan nilai yang sudah terbit.
        </div>
      ) : null}

      {galat && !ujianToken ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {galat}
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">
          Sedang Berlangsung ({dataAwal.sedangBerlangsung.length})
        </h2>

        {dataAwal.sedangBerlangsung.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
            Tidak ada ujian yang sedang berlangsung saat ini.
          </div>
        ) : (
          <div className="space-y-3">
            {dataAwal.sedangBerlangsung.map((item) => {
              const sedangLanjut = item.statusPeserta === "Mengerjakan";
              const sibuk = memulaiId === item.idJadwal;
              return (
                <article
                  key={item.idJadwal}
                  className="rounded-2xl border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-primary/15 px-2.5 py-0.5 font-semibold text-primary">
                          {item.namaMapel}
                        </span>
                        <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                          {item.namaJenis}
                        </span>
                        {item.adalahRemedial ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/15 px-2.5 py-0.5 font-semibold text-purple-300">
                            <RotateCcw className="h-3 w-3" />
                            <span>Remedial</span>
                          </span>
                        ) : null}
                        {item.perluToken && !sedangLanjut ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 font-medium text-amber-400">
                            <KeyRound className="h-3 w-3" />
                            <span>Perlu Token</span>
                          </span>
                        ) : null}
                        {item.modeKeamanan === "ketat" ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 font-medium text-primary">
                            <ShieldCheck className="h-3 w-3" />
                            <span>Mode Ketat</span>
                          </span>
                        ) : null}
                        {item.isTerkunci ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/15 px-2 py-0.5 font-semibold text-destructive">
                            <Lock className="h-3 w-3" />
                            <span>Terkunci</span>
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-base font-bold text-foreground">
                        {item.namaPenilaian}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Guru: {item.namaGuru || "-"} · {item.jumlahButir} soal ·
                        Durasi {item.durasiMenit} menit
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Batas akhir jendela: {formatWaktuWib(item.selesaiAt)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => handleKlikMulai(item)}
                      className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
                    >
                      {sedangLanjut ? (
                        <>
                          <span>Lanjutkan Ujian</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4" />
                          <span>{sibuk ? "Memulai..." : "Mulai Ujian"}</span>
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {dataAwal.akanDatang.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            Jadwal Akan Datang ({dataAwal.akanDatang.length})
          </h2>
          <div className="space-y-2.5">
            {dataAwal.akanDatang.map((item) => (
              <div
                key={item.idJadwal}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-4"
              >
                <div>
                  <p className="text-xs font-semibold text-primary">
                    {item.namaMapel} · {item.namaJenis}
                  </p>
                  <p className="text-sm font-bold text-foreground">
                    {item.namaPenilaian}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Mulai {formatWaktuWib(item.mulaiAt)}</span>
                  </p>
                </div>
                <span className="rounded-xl border border-border bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  Belum Dibuka
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {dataAwal.selesai.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              Ujian Terakhir Selesai
            </h2>
            <Link
              href="/siswa/riwayat"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Lihat Semua Riwayat
            </Link>
          </div>
          <div className="space-y-2">
            {dataAwal.selesai.slice(0, 3).map((item) => (
              <div
                key={item.idJadwal}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-4 text-xs"
              >
                <div>
                  <p className="font-semibold text-foreground">
                    {item.namaPenilaian}
                  </p>
                  <p className="text-muted-foreground">
                    {item.namaMapel} · {item.statusPeserta.replace("_", " ")}
                  </p>
                  {item.bisaLihatPembahasan ? (
                    <Link
                      href={`/siswa/ujian/${item.idJadwal}/pembahasan`}
                      className="mt-1 inline-block font-semibold text-primary hover:underline"
                    >
                      Lihat Pembahasan →
                    </Link>
                  ) : item.pembahasanMenungguTutup ? (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Pembahasan dibuka setelah ujian ditutup
                    </p>
                  ) : null}
                </div>
                <div className="text-right">
                  {item.skorAkhir !== null ? (
                    <span className="rounded-lg bg-primary/15 px-3 py-1 text-sm font-bold text-primary">
                      {item.skorAkhir}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {item.statusPeserta === "Menunggu_Uraian"
                        ? "Menunggu Koreksi"
                        : "Selesai"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <Dialog
        open={Boolean(ujianToken)}
        onOpenChange={(buka) => {
          if (!buka) {
            setUjianToken(null);
            setGalat(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Masukkan Token Ruang</DialogTitle>
            <DialogDescription>
              Minta token 6 karakter dari guru atau pengawas untuk memulai{" "}
              <strong>{ujianToken?.namaPenilaian}</strong>.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ujianToken) void mulaiUjian(ujianToken, tokenInput);
            }}
            className="mt-3 space-y-3"
          >
            <input
              id={`${id}-token`}
              type="text"
              maxLength={8}
              required
              autoFocus
              aria-label="Token ruang ujian 6 karakter"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
              placeholder="Contoh: A7K9M2"
              className="h-12 w-full rounded-xl border border-border bg-background px-4 text-center font-mono text-base font-bold tracking-widest uppercase text-foreground"
            />
            {galat ? (
              <p className="text-xs text-destructive" role="alert">
                {galat}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUjianToken(null)}
                className="min-h-11 rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={Boolean(memulaiId)}
                className="min-h-11 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
              >
                {memulaiId ? "Memeriksa..." : "Masuk Ruang Ujian"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
