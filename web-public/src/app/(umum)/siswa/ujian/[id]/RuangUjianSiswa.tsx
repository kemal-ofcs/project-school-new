"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Flag,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import { siapkanGambarUjian } from "@/lib/client/siapkan-gambar-ujian";
import type {
  JawabanTersimpanSiswa,
  RuangUjianSiswaData,
} from "@/lib/services/ujian-siswa";
import {
  type HurufOpsiPg,
  MAKS_BYTE_FOTO_JAWABAN_UJIAN,
} from "@/lib/validations/ujian-bank-soal";
import type { StatusKoreksiPeserta } from "@/lib/validations/ujian-pelaksanaan";

type StatusSimpan = "tersimpan" | "menyimpan" | "terputus";

interface ItemAntrean {
  idButir: string;
  pilihanPg: HurufOpsiPg | null;
  jawabanTeks: string | null;
  idGambarJawaban: string | null;
}

function formatHitungMundur(detikTotal: number): string {
  const aman = Math.max(0, Math.floor(detikTotal));
  const jam = Math.floor(aman / 3600);
  const menit = Math.floor((aman % 3600) / 60);
  const detik = aman % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (jam > 0) return `${pad(jam)}:${pad(menit)}:${pad(detik)}`;
  return `${pad(menit)}:${pad(detik)}`;
}

export function RuangUjianSiswa({
  dataAwal,
  modeBacaSaja = false,
}: {
  dataAwal: RuangUjianSiswaData;
  modeBacaSaja?: boolean;
}) {
  const id = useId();
  const kunciAntrean = `ujian_antrean_${dataAwal.idPeserta}`;

  const [statusKoreksi, setStatusKoreksi] = useState<StatusKoreksiPeserta>(
    dataAwal.statusKoreksi,
  );
  const [skorAkhir, setSkorAkhir] = useState<number | null>(dataAwal.skorAkhir);
  const [indeksAktif, setIndeksAktif] = useState(0);
  const [raguSet, setRaguSet] = useState<Set<string>>(() => new Set());
  const [sidebarTerbuka, setSidebarTerbuka] = useState(true);
  const [sheetBuka, setSheetBuka] = useState(false);
  const [dialogKumpulBuka, setDialogKumpulBuka] = useState(false);
  const [statusSimpan, setStatusSimpan] = useState<StatusSimpan>("tersimpan");
  const [galat, setGalat] = useState<string | null>(null);
  const [mengunggahFoto, setMengunggahFoto] = useState(false);
  const [mengumpulkan, setMengumpulkan] = useState(false);

  const [jawabanMap, setJawabanMap] = useState<
    Record<string, JawabanTersimpanSiswa>
  >(() => {
    const awal: Record<string, JawabanTersimpanSiswa> = {};
    for (const j of dataAwal.jawabanTersimpan) {
      awal[j.idButir] = j;
    }
    return awal;
  });

  const antreanRef = useRef<Map<string, ItemAntrean>>(new Map());
  const deltaPindahTabRef = useRef(0);
  const isSubmittingRef = useRef(false);
  const autoKumpulSudahDipicuRef = useRef(false);
  const ditolakServerRef = useRef(modeBacaSaja);

  // Hitung mundur berbasis jam server (sisaDetik + timestamp mount).
  const targetSelesaiMsRef = useRef(
    Date.now() + Math.max(0, dataAwal.sisaDetik) * 1000,
  );
  const [sisaDetik, setSisaDetik] = useState(dataAwal.sisaDetik);

  const bacaAntreanStorage = useCallback(() => {
    try {
      const raw = window.sessionStorage.getItem(kunciAntrean);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, ItemAntrean>;
      for (const [k, v] of Object.entries(parsed)) {
        antreanRef.current.set(k, v);
      }
      if (antreanRef.current.size > 0) {
        setJawabanMap((prev) => {
          const next = { ...prev };
          for (const [k, v] of antreanRef.current.entries()) {
            next[k] = {
              idButir: v.idButir,
              pilihanPg: v.pilihanPg,
              jawabanTeks: v.jawabanTeks,
              idGambarJawaban: v.idGambarJawaban,
            };
          }
          return next;
        });
      }
    } catch {
      // sessionStorage tidak tersedia atau rusak; gunakan data dari server.
    }
  }, [kunciAntrean]);

  const tulisAntreanStorage = useCallback(() => {
    try {
      if (antreanRef.current.size === 0) {
        window.sessionStorage.removeItem(kunciAntrean);
      } else {
        const obj: Record<string, ItemAntrean> = {};
        for (const [k, v] of antreanRef.current.entries()) {
          obj[k] = v;
        }
        window.sessionStorage.setItem(kunciAntrean, JSON.stringify(obj));
      }
    } catch {
      // Abaikan kegagalan quota sessionStorage agar tidak mengganggu pengerjaan ujian.
    }
  }, [kunciAntrean]);

  const kirimAntrean = useCallback(async () => {
    if (statusKoreksi !== "Mengerjakan" || ditolakServerRef.current) {
      return false;
    }
    const items = Array.from(antreanRef.current.values());
    const tabDelta = deltaPindahTabRef.current;
    if (items.length === 0 && tabDelta === 0) {
      setStatusSimpan("tersimpan");
      return true;
    }

    setStatusSimpan("menyimpan");
    try {
      const res = await fetch(`/api/siswa/ujian/${dataAwal.idJadwal}/jawaban`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items,
          tambahPindahTab: tabDelta,
        }),
      });
      if (!res.ok) {
        const isiGalat = await res.json().catch(() => null);
        if (res.status === 503 || res.status === 401 || res.status === 403) {
          ditolakServerRef.current = true;
          setStatusSimpan("tersimpan");
          setGalat(
            String(
              isiGalat?.message ??
                "Layanan penyimpanan jawaban sementara ditutup. Silakan muat ulang atau hubungi pengawas.",
            ),
          );
          return false;
        }
        setStatusSimpan("terputus");
        return false;
      }
      const isi = await res.json();
      for (const item of items) {
        antreanRef.current.delete(item.idButir);
      }
      deltaPindahTabRef.current = Math.max(
        0,
        deltaPindahTabRef.current - tabDelta,
      );
      tulisAntreanStorage();
      setStatusSimpan("tersimpan");
      if (isi.sudahSelesai && isi.statusKoreksi) {
        setStatusKoreksi(isi.statusKoreksi);
      }
      return true;
    } catch {
      // Koneksi terputus sementara; jawaban tetap aman di antreanRef + sessionStorage.
      setStatusSimpan("terputus");
      return false;
    }
  }, [dataAwal.idJadwal, statusKoreksi, tulisAntreanStorage]);

  const jalankanKumpul = useCallback(async () => {
    if (isSubmittingRef.current || statusKoreksi !== "Mengerjakan") return;
    isSubmittingRef.current = true;
    setMengumpulkan(true);
    setGalat(null);

    try {
      await kirimAntrean();
      const tabDelta = deltaPindahTabRef.current;
      const res = await fetch(`/api/siswa/ujian/${dataAwal.idJadwal}/kumpul`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tambahPindahTab: tabDelta }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal mengumpulkan ujian."));
        return;
      }
      deltaPindahTabRef.current = 0;
      antreanRef.current.clear();
      tulisAntreanStorage();
      setStatusKoreksi(isi.statusKoreksi);
      setSkorAkhir(isi.skorAkhir ?? null);
      setDialogKumpulBuka(false);
    } catch (error) {
      console.error("[web-public] gagal kumpul ujian:", error);
      setGalat(
        "Koneksi terputus saat mengumpulkan ujian. Jawaban Anda tersimpan, coba tekan Kumpulkan lagi.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMengumpulkan(false);
    }
  }, [dataAwal.idJadwal, kirimAntrean, statusKoreksi, tulisAntreanStorage]);

  useEffect(() => {
    bacaAntreanStorage();
    if (antreanRef.current.size > 0) {
      void kirimAntrean();
    }
  }, [bacaAntreanStorage, kirimAntrean]);

  useEffect(() => {
    if (statusKoreksi !== "Mengerjakan") return;

    const timer = window.setInterval(() => {
      const sisa = Math.max(
        0,
        Math.ceil((targetSelesaiMsRef.current - Date.now()) / 1000),
      );
      setSisaDetik(sisa);
      if (sisa <= 0 && !autoKumpulSudahDipicuRef.current) {
        autoKumpulSudahDipicuRef.current = true;
        void jalankanKumpul();
      }
    }, 1000);

    const handleOnline = () => {
      void kirimAntrean();
    };
    const handleVisibility = () => {
      if (document.hidden) {
        deltaPindahTabRef.current = Math.min(50, deltaPindahTabRef.current + 1);
      }
    };

    const retryTimer = window.setInterval(() => {
      if (antreanRef.current.size > 0 || deltaPindahTabRef.current > 0) {
        void kirimAntrean();
      }
    }, 10000);

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(retryTimer);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [statusKoreksi, jalankanKumpul, kirimAntrean]);

  // Debounce auto-save setiap 900ms saat mengetik isian/uraian.
  const debounceTimerRef = useRef<number | null>(null);
  function jadwalkanSimpan(segera = false) {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (segera) {
      void kirimAntrean();
    } else {
      debounceTimerRef.current = window.setTimeout(() => {
        void kirimAntrean();
      }, 900);
    }
  }

  function perbaruiJawaban(
    idButir: string,
    pembaruan: Partial<JawabanTersimpanSiswa>,
    segera = false,
  ) {
    if (modeBacaSaja) return;
    setJawabanMap((prev) => {
      const lama = prev[idButir] ?? {
        idButir,
        pilihanPg: null,
        jawabanTeks: null,
        idGambarJawaban: null,
      };
      const baru: JawabanTersimpanSiswa = { ...lama, ...pembaruan };
      antreanRef.current.set(idButir, {
        idButir,
        pilihanPg: (baru.pilihanPg as HurufOpsiPg | null) ?? null,
        jawabanTeks: baru.jawabanTeks ?? null,
        idGambarJawaban: baru.idGambarJawaban ?? null,
      });
      tulisAntreanStorage();
      return { ...prev, [idButir]: baru };
    });
    jadwalkanSimpan(segera);
  }

  async function handleUnggahFotoJawaban(
    idButir: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setMengunggahFoto(true);
    setGalat(null);
    try {
      const disiapkan = await siapkanGambarUjian(file, {
        maksByte: MAKS_BYTE_FOTO_JAWABAN_UJIAN,
        targetByte: 220 * 1024,
      });
      if (!disiapkan.ok) {
        setGalat(disiapkan.pesan);
        return;
      }
      const res = await fetch(`/api/siswa/ujian/${dataAwal.idJadwal}/gambar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idButir, dataUrl: disiapkan.dataUrl }),
      });
      const isi = await res.json();
      if (!res.ok || !isi.idGambar) {
        setGalat(String(isi?.message ?? "Gagal mengunggah foto jawaban."));
        return;
      }
      perbaruiJawaban(idButir, { idGambarJawaban: String(isi.idGambar) }, true);
    } catch (error) {
      console.error("[web-public] gagal unggah foto cara hitung:", error);
      setGalat("Gagal mengunggah foto. Periksa koneksi Anda.");
    } finally {
      setMengunggahFoto(false);
    }
  }

  const ringkasanTerjawab = useMemo(() => {
    let terjawab = 0;
    for (const b of dataAwal.butir) {
      const j = jawabanMap[b.idButir];
      const isi =
        Boolean(j?.pilihanPg) ||
        Boolean(j?.jawabanTeks?.trim()) ||
        Boolean(j?.idGambarJawaban);
      if (isi) terjawab++;
    }
    return {
      terjawab,
      belum: dataAwal.butir.length - terjawab,
      ragu: raguSet.size,
    };
  }, [dataAwal.butir, jawabanMap, raguSet]);

  if (statusKoreksi !== "Mengerjakan") {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-6 text-center sm:p-8">
        <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
        <h1 className="mt-4 text-2xl font-bold text-foreground">
          Ujian Telah Dikumpulkan
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {dataAwal.namaPenilaian} · {dataAwal.namaMapel}
        </p>

        {statusKoreksi === "Menunggu_Uraian" ? (
          <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground">
            Jawaban Anda sudah tersimpan. Nilai akhir akan tampil setelah guru
            selesai mengoreksi soal uraian.
          </div>
        ) : skorAkhir !== null ? (
          <div className="mt-5 rounded-xl border border-primary/30 bg-primary/10 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Skor Akhir Anda
            </p>
            <p className="mt-1 text-4xl font-bold text-foreground">
              {skorAkhir}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              KKTP {dataAwal.kkm} · Skala Maks {dataAwal.nilaiMaks}
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            Jawaban Anda berhasil dikumpulkan. Hasil ujian disimpan sesuai
            pengaturan guru.
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/siswa"
            className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
          >
            Kembali ke Daftar Ujian
          </Link>
          <Link
            href="/siswa/riwayat"
            className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
          >
            Lihat Riwayat
          </Link>
        </div>
      </div>
    );
  }

  const butirAktif = dataAwal.butir[indeksAktif] ?? dataAwal.butir[0];
  if (!butirAktif) return null;

  const jawabanAktif = jawabanMap[butirAktif.idButir];
  const sedangRagu = raguSet.has(butirAktif.idButir);

  function pindahNomor(indeksBaru: number) {
    if (indeksBaru < 0 || indeksBaru >= dataAwal.butir.length) return;
    setIndeksAktif(indeksBaru);
    setSheetBuka(false);
    void kirimAntrean();
  }

  function toggleRagu(idButir: string) {
    setRaguSet((prev) => {
      const next = new Set(prev);
      if (next.has(idButir)) next.delete(idButir);
      else next.add(idButir);
      return next;
    });
  }

  const persenTerjawab =
    dataAwal.butir.length > 0
      ? Math.round((ringkasanTerjawab.terjawab / dataAwal.butir.length) * 100)
      : 0;

  function renderDaftarNomor() {
    return (
      <div className="flex flex-col gap-1.5">
        {dataAwal.butir.map((b, idx) => {
          const j = jawabanMap[b.idButir];
          const terjawab =
            Boolean(j?.pilihanPg) ||
            Boolean(j?.jawabanTeks?.trim()) ||
            Boolean(j?.idGambarJawaban);
          const labelPilihan =
            b.tipe === "pg" && j?.pilihanPg
              ? (b.opsi?.find((o) => o.nilai === j.pilihanPg)?.labelTampil ??
                null)
              : null;
          const ragu = raguSet.has(b.idButir);
          const aktif = idx === indeksAktif;
          return (
            <button
              key={b.idButir}
              type="button"
              onClick={() => pindahNomor(idx)}
              aria-current={aktif ? "step" : undefined}
              className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                aktif
                  ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                  : ragu
                    ? "border-amber-500/40 bg-amber-500/10 text-foreground hover:bg-amber-500/15"
                    : terjawab
                      ? "border-border bg-background text-foreground hover:bg-muted/60"
                      : "border-transparent bg-transparent text-muted-foreground hover:border-border hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    ragu
                      ? "bg-amber-500/25 text-amber-400"
                      : terjawab
                        ? "bg-primary text-primary-foreground"
                        : aktif
                          ? "bg-primary/20 text-primary"
                          : "bg-muted text-muted-foreground"
                  }`}
                >
                  {b.nomorTampil}
                </span>
                <span
                  className={`truncate ${aktif ? "font-bold text-foreground" : "font-medium"}`}
                >
                  Soal {b.nomorTampil}
                </span>
              </span>

              {ragu ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-400">
                  <Flag className="h-3 w-3" />
                  <span>Ragu</span>
                </span>
              ) : labelPilihan ? (
                <span className="shrink-0 rounded-md bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">
                  {labelPilihan}
                </span>
              ) : terjawab ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Diisi</span>
                </span>
              ) : (
                <span className="shrink-0 text-[11px] text-muted-foreground/70">
                  Belum
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-20">
      {/* Top Bar Sticky: Toggle Sidebar, Judul Ujian, Timer */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Tombol Hide/Unhide Sidebar (Desktop) */}
          <button
            type="button"
            onClick={() => setSidebarTerbuka((v) => !v)}
            aria-expanded={sidebarTerbuka}
            aria-label={
              sidebarTerbuka
                ? "Sembunyikan daftar soal"
                : "Tampilkan daftar soal"
            }
            className="hidden min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted lg:inline-flex"
          >
            {sidebarTerbuka ? (
              <PanelLeftClose className="h-4 w-4 text-primary" />
            ) : (
              <PanelLeftOpen className="h-4 w-4 text-primary" />
            )}
            <span>
              {sidebarTerbuka ? "Sembunyikan" : "Daftar Soal"} (
              {butirAktif.nomorTampil}/{dataAwal.butir.length})
            </span>
          </button>

          {/* Tombol Drawer Kiri (Mobile) */}
          <button
            type="button"
            onClick={() => setSheetBuka(true)}
            aria-label="Buka daftar soal"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted lg:hidden"
          >
            <PanelLeftOpen className="h-4 w-4 text-primary" />
            <span>
              {butirAktif.nomorTampil}/{dataAwal.butir.length}
            </span>
          </button>

          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-primary">
              {dataAwal.namaMapel}
            </p>
            <p className="truncate text-sm font-bold text-foreground">
              {dataAwal.namaPenilaian}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-sm font-bold ${
              sisaDetik <= 300
                ? "bg-destructive/15 text-destructive"
                : "bg-muted text-foreground"
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{formatHitungMundur(sisaDetik)}</span>
          </span>

          {!sidebarTerbuka ? (
            <button
              type="button"
              disabled={modeBacaSaja}
              onClick={() => {
                void kirimAntrean();
                setDialogKumpulBuka(true);
              }}
              className="hidden min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50 lg:inline-flex"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Kumpulkan</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Indikator Status Simpan */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          {statusSimpan === "tersimpan" ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Tersimpan</span>
            </span>
          ) : statusSimpan === "menyimpan" ? (
            <span className="text-muted-foreground">Menyimpan...</span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-amber-400">
              <WifiOff className="h-3.5 w-3.5" />
              <span>Koneksi terputus — jawaban diamankan di perangkat</span>
            </span>
          )}
        </div>
        <span className="text-muted-foreground">
          Terjawab {ringkasanTerjawab.terjawab} dari {dataAwal.butir.length}{" "}
          soal
        </span>
      </div>

      {modeBacaSaja ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground">
          Layanan pengerjaan ujian sementara dalam mode lihat saja. Perubahan
          jawaban dan pengumpulan dinonaktifkan.
        </div>
      ) : null}

      {galat ? (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{galat}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Sidebar Navigasi Nomor 1 Kolom di Sebelah Kiri (Desktop) */}
        {sidebarTerbuka ? (
          <aside className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6rem)] lg:w-64 lg:shrink-0 lg:flex-col">
            <div className="space-y-2.5 border-b border-border p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-foreground">
                  Daftar Soal
                </h2>
                <span className="text-xs font-semibold text-muted-foreground">
                  {ringkasanTerjawab.terjawab}/{dataAwal.butir.length}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: `${persenTerjawab}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  <span>Terjawab</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  <span>Ragu</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-muted-foreground/40" />
                  <span>Belum</span>
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5">
              {renderDaftarNomor()}
            </div>

            <div className="border-t border-border p-3">
              <button
                type="button"
                disabled={modeBacaSaja}
                onClick={() => {
                  void kirimAntrean();
                  setDialogKumpulBuka(true);
                }}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Kumpulkan Ujian</span>
              </button>
            </div>
          </aside>
        ) : null}

        {/* Panel Soal Aktif */}
        <section className="min-w-0 flex-1 space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-6 lg:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="text-sm font-bold text-foreground">
              Soal Nomor {butirAktif.nomorTampil}
            </span>
            <button
              type="button"
              onClick={() => toggleRagu(butirAktif.idButir)}
              className={`inline-flex min-h-12 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                sedangRagu
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              <span>{sedangRagu ? "Ditandai Ragu" : "Tandai Ragu"}</span>
            </button>
          </div>

          <TeksSoal teks={butirAktif.pertanyaanTeks} className="text-base" />

          {butirAktif.idGambarSoal ? (
            <div className="overflow-hidden rounded-xl border border-border bg-background p-2">
              {/* biome-ignore lint/performance/noImgElement: gambar soal dari endpoint terautentikasi */}
              <img
                src={`/api/ujian/gambar/${butirAktif.idGambarSoal}`}
                alt={`Gambar soal nomor ${butirAktif.nomorTampil}`}
                className="max-h-72 w-full rounded-lg object-contain"
              />
            </div>
          ) : null}

          <div className="space-y-2.5 pt-2">
            {butirAktif.tipe === "pg" && butirAktif.opsi
              ? butirAktif.opsi.map((opsi) => {
                  const terpilih = jawabanAktif?.pilihanPg === opsi.nilai;
                  return (
                    <button
                      key={opsi.nilai}
                      type="button"
                      onClick={() =>
                        perbaruiJawaban(
                          butirAktif.idButir,
                          { pilihanPg: opsi.nilai },
                          true,
                        )
                      }
                      className={`flex min-h-14 w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition ${
                        terpilih
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-background text-foreground hover:bg-muted/50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          terpilih
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-foreground"
                        }`}
                      >
                        {opsi.labelTampil}
                      </span>
                      <div className="min-w-0 flex-1 space-y-2">
                        {opsi.teks ? (
                          <TeksSoal teks={opsi.teks} className="text-base" />
                        ) : null}
                        {opsi.idGambar ? (
                          // biome-ignore lint/performance/noImgElement: gambar opsi PG dari endpoint terautentikasi
                          <img
                            src={`/api/ujian/gambar/${opsi.idGambar}`}
                            alt={`Gambar pilihan ${opsi.labelTampil}`}
                            className="max-h-36 rounded-lg object-contain"
                          />
                        ) : null}
                      </div>
                    </button>
                  );
                })
              : null}

            {butirAktif.tipe === "isian_angka" ? (
              <div className="flex items-center gap-2">
                <input
                  id={`${id}-angka-${butirAktif.idButir}`}
                  type="text"
                  inputMode="decimal"
                  aria-label={`Jawaban angka soal ${butirAktif.nomorTampil}`}
                  value={jawabanAktif?.jawabanTeks ?? ""}
                  onChange={(e) =>
                    perbaruiJawaban(butirAktif.idButir, {
                      jawabanTeks: e.target.value,
                    })
                  }
                  placeholder="Ketik angka, misal 12,5 atau 3/4"
                  className="h-12 flex-1 rounded-xl border border-border bg-background px-4 text-base text-foreground"
                />
                {butirAktif.satuan ? (
                  <span className="flex h-12 items-center rounded-xl border border-border bg-muted px-4 text-base font-semibold text-foreground">
                    {butirAktif.satuan}
                  </span>
                ) : null}
              </div>
            ) : null}

            {butirAktif.tipe === "isian_singkat" ? (
              <input
                id={`${id}-singkat-${butirAktif.idButir}`}
                type="text"
                aria-label={`Jawaban singkat soal ${butirAktif.nomorTampil}`}
                value={jawabanAktif?.jawabanTeks ?? ""}
                onChange={(e) =>
                  perbaruiJawaban(butirAktif.idButir, {
                    jawabanTeks: e.target.value,
                  })
                }
                placeholder="Ketik jawaban singkat Anda..."
                className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground"
              />
            ) : null}

            {butirAktif.tipe === "uraian" ? (
              <div className="space-y-3">
                <textarea
                  id={`${id}-uraian-${butirAktif.idButir}`}
                  rows={5}
                  aria-label={`Jawaban uraian soal ${butirAktif.nomorTampil}`}
                  value={jawabanAktif?.jawabanTeks ?? ""}
                  onChange={(e) =>
                    perbaruiJawaban(butirAktif.idButir, {
                      jawabanTeks: e.target.value,
                    })
                  }
                  placeholder="Tulis langkah dan jawaban lengkap Anda di sini..."
                  className="w-full rounded-xl border border-border bg-background p-4 text-base text-foreground"
                />

                {butirAktif.izinkanFotoJawaban ? (
                  <div className="space-y-2 rounded-xl border border-dashed border-border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        Opsional: Lampirkan 1 foto kertas coretan/cara hitung
                      </span>
                      <label
                        htmlFor={`${id}-foto-${butirAktif.idButir}`}
                        className={`inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted ${
                          mengunggahFoto ? "pointer-events-none opacity-50" : ""
                        }`}
                      >
                        <Camera className="h-4 w-4 text-primary" />
                        <span>
                          {mengunggahFoto
                            ? "Mengompres & Mengunggah..."
                            : jawabanAktif?.idGambarJawaban
                              ? "Ganti Foto Cara Hitung"
                              : "Unggah Foto Cara Hitung"}
                        </span>
                      </label>
                      <input
                        id={`${id}-foto-${butirAktif.idButir}`}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        className="sr-only"
                        disabled={mengunggahFoto}
                        onChange={(e) =>
                          void handleUnggahFotoJawaban(butirAktif.idButir, e)
                        }
                      />
                    </div>
                    {jawabanAktif?.idGambarJawaban ? (
                      // biome-ignore lint/performance/noImgElement: foto jawaban siswa yang baru diunggah
                      <img
                        src={`/api/ujian/gambar/${jawabanAktif.idGambarJawaban}`}
                        alt="Foto cara hitung Anda"
                        className="max-h-44 rounded-lg border border-border object-contain"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Navigasi Sebelumnya / Berikutnya / Kumpulkan */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              disabled={indeksAktif === 0}
              onClick={() => pindahNomor(indeksAktif - 1)}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Sebelumnya</span>
            </button>

            {indeksAktif < dataAwal.butir.length - 1 ? (
              <button
                type="button"
                onClick={() => pindahNomor(indeksAktif + 1)}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95"
              >
                <span>Selanjutnya</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={modeBacaSaja}
                onClick={() => {
                  void kirimAntrean();
                  setDialogKumpulBuka(true);
                }}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>Kumpulkan Ujian</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Drawer Kiri Navigasi Nomor 1 Kolom (Mobile) */}
      <Sheet open={sheetBuka} onOpenChange={setSheetBuka}>
        <SheetContent
          side="left"
          className="flex w-[280px] max-w-[85vw] flex-col p-0"
        >
          <div className="space-y-2.5 border-b border-border p-4">
            <div className="flex items-center justify-between gap-2 pr-6">
              <h2 className="text-base font-bold text-foreground">
                Daftar Soal
              </h2>
              <span className="text-xs font-semibold text-muted-foreground">
                {ringkasanTerjawab.terjawab}/{dataAwal.butir.length}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${persenTerjawab}%` }}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {renderDaftarNomor()}
          </div>
          <div className="border-t border-border p-3">
            <button
              type="button"
              disabled={modeBacaSaja}
              onClick={() => {
                setSheetBuka(false);
                void kirimAntrean();
                setDialogKumpulBuka(true);
              }}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>Kumpulkan Ujian</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Dialog Konfirmasi Kumpulkan */}
      <Dialog open={dialogKumpulBuka} onOpenChange={setDialogKumpulBuka}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kumpulkan Ujian Sekarang?</DialogTitle>
            <DialogDescription>
              Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 space-y-1.5 rounded-xl border border-border bg-muted/40 p-3 text-xs text-foreground">
            <p>
              Terjawab: <strong>{ringkasanTerjawab.terjawab}</strong> soal
            </p>
            <p>
              Belum dijawab: <strong>{ringkasanTerjawab.belum}</strong> soal
            </p>
            <p>
              Ditandai ragu: <strong>{ringkasanTerjawab.ragu}</strong> soal
            </p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDialogKumpulBuka(false)}
              className="min-h-11 rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Kembali Periksa
            </button>
            <button
              type="button"
              disabled={mengumpulkan}
              onClick={() => void jalankanKumpul()}
              className="min-h-11 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {mengumpulkan ? "Mengumpulkan..." : "Ya, Kumpulkan"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
