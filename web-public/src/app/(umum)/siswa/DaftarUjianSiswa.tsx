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
        <div className="rounded-xl bg-amber-500/10 px-4 py-3 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:text-amber-200">
          Layanan pengerjaan ujian sementara dalam mode lihat saja. Anda tetap
          dapat melihat riwayat dan nilai yang sudah terbit.
        </div>
      ) : null}

      {galat && !ujianToken ? (
        <div className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
          {galat}
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight text-foreground">
            Sedang Berlangsung ({dataAwal.sedangBerlangsung.length})
          </h2>
        </div>

        {dataAwal.sedangBerlangsung.length === 0 ? (
          <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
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
                  className="portal-card-interactive relative overflow-hidden p-5 pl-6"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 w-1 ${
                      item.isTerkunci
                        ? "bg-rose-600 dark:bg-rose-400"
                        : sedangLanjut
                          ? "bg-blue-600 dark:bg-blue-400"
                          : "bg-teal-600 dark:bg-teal-400"
                    }`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-teal-500/12 px-2.5 py-0.5 font-semibold text-teal-800 ring-1 ring-inset ring-teal-600/20 dark:text-teal-300">
                          {item.namaMapel}
                        </span>
                        <span className="rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 font-medium text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                          {item.namaJenis}
                        </span>
                        {item.adalahRemedial ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/12 px-2.5 py-0.5 font-semibold text-purple-800 ring-1 ring-inset ring-purple-600/20 dark:text-purple-300">
                            <RotateCcw className="h-3 w-3" />
                            <span>Remedial</span>
                          </span>
                        ) : null}
                        {item.perluToken && !sedangLanjut ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
                            <KeyRound className="h-3 w-3" />
                            <span>Perlu Token</span>
                          </span>
                        ) : null}
                        {item.modeKeamanan === "ketat" ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/12 px-2 py-0.5 font-semibold text-blue-800 ring-1 ring-inset ring-blue-600/20 dark:text-blue-300">
                            <ShieldCheck className="h-3 w-3" />
                            <span>Mode Ketat</span>
                          </span>
                        ) : null}
                        {item.isTerkunci ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/12 px-2 py-0.5 font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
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
                      className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-teal-700/20 transition hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 disabled:opacity-50"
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
          <h2 className="text-base font-bold text-foreground">
            Jadwal Akan Datang ({dataAwal.akanDatang.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {dataAwal.akanDatang.map((item) => (
              <div
                key={item.idJadwal}
                className="portal-card flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-300">
                    {item.namaMapel} · {item.namaJenis}
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-foreground">
                    {item.namaPenilaian}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Mulai {formatWaktuWib(item.mulaiAt)}</span>
                  </p>
                </div>
                <span className="rounded-full bg-[var(--portal-subtle)] px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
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
            <h2 className="text-base font-bold text-foreground">
              Ujian Terakhir Selesai
            </h2>
            <Link
              href="/siswa/riwayat"
              className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
            >
              Lihat Semua Riwayat →
            </Link>
          </div>
          <div className="space-y-2.5">
            {dataAwal.selesai.slice(0, 3).map((item) => (
              <div
                key={item.idJadwal}
                className="portal-card flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
              >
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {item.namaPenilaian}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {item.namaMapel} · {item.statusPeserta.replace("_", " ")}
                  </p>
                  {item.bisaLihatPembahasan ? (
                    <Link
                      href={`/siswa/ujian/${item.idJadwal}/pembahasan`}
                      className="mt-1.5 inline-block font-semibold text-teal-700 hover:underline dark:text-teal-300"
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
                    <span className="inline-flex min-w-12 items-center justify-center rounded-xl bg-teal-500/12 px-3 py-1.5 text-sm font-bold text-teal-800 ring-1 ring-inset ring-teal-600/20 tabular-nums dark:text-teal-300">
                      {item.skorAkhir}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-500/12 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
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
