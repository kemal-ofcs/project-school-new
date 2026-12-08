"use client";

import {
  CheckCircle2,
  Clock,
  History,
  Lock,
  LockOpen,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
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
import type {
  DataPengawasanUjian,
  PesertaPengawasanItem,
} from "@/lib/services/ujian-keamanan";
import {
  formatWaktuWib,
  LABEL_JENIS_PELANGGARAN,
  LABEL_MODE_BUKA_KUNCI_UJIAN,
  MODE_BUKA_KUNCI_UJIAN,
  type ModeBukaKunciUjian,
} from "@/lib/validations/ujian-pelaksanaan";

type FilterPengawasan =
  | "semua"
  | "terkunci"
  | "ada_pelanggaran"
  | "mengerjakan"
  | "selesai";

function formatSisaDetik(detikTotal: number): string {
  const aman = Math.max(0, Math.floor(detikTotal));
  const menit = Math.floor(aman / 60);
  const detik = aman % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (menit >= 60) {
    const jam = Math.floor(menit / 60);
    return `${pad(jam)}:${pad(menit % 60)}:${pad(detik)}`;
  }
  return `${pad(menit)}:${pad(detik)}`;
}

export function TabPengawasanUjian({
  idJadwal,
  modeBacaSaja = false,
  onPerubahan,
  onRingkasanTerkunci,
}: {
  idJadwal: string;
  modeBacaSaja?: boolean;
  onPerubahan?: () => Promise<void> | void;
  onRingkasanTerkunci?: (jumlahTerkunci: number) => void;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const [data, setData] = useState<DataPengawasanUjian | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [filter, setFilter] = useState<FilterPengawasan>("semua");
  const [pesan, setPesan] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);
  const [galatModal, setGalatModal] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const [modalBukaKunci, setModalBukaKunci] =
    useState<PesertaPengawasanItem | null>(null);
  const [modeBukaKunci, setModeBukaKunci] =
    useState<ModeBukaKunciUjian>("reset_nol");
  const [modalResetPerangkat, setModalResetPerangkat] =
    useState<PesertaPengawasanItem | null>(null);
  const [modalLogIdSiswa, setModalLogIdSiswa] = useState<string | null>(null);
  const modalLog = useMemo(
    () => data?.peserta.find((p) => p.idSiswa === modalLogIdSiswa) ?? null,
    [data, modalLogIdSiswa],
  );
  const [modalPaksaKumpul, setModalPaksaKumpul] =
    useState<PesertaPengawasanItem | null>(null);
  const [konfirmasiPaksaKumpul, setKonfirmasiPaksaKumpul] = useState(false);

  const muatData = useCallback(
    async (tanpaLoading = false) => {
      if (!tanpaLoading) setMemuat(true);
      try {
        const res = await fetch(`/api/guru/ujian/${idJadwal}/pengawasan`, {
          cache: "no-store",
        });
        const isi = await res.json();
        if (!res.ok) {
          setGalatMuat(String(isi?.message ?? "Gagal memuat data pengawasan."));
          return;
        }
        setGalatMuat(null);
        const parsed = isi as DataPengawasanUjian;
        setData(parsed);
        onRingkasanTerkunci?.(parsed.ringkasan.terkunci);
      } catch (error) {
        console.error("[web-public] gagal memuat data pengawasan:", error);
        setGalatMuat("Gagal menghubungi server saat memuat data pengawasan.");
      } finally {
        setMemuat(false);
      }
    },
    [idJadwal, onRingkasanTerkunci],
  );

  useEffect(() => {
    void muatData(false);
  }, [muatData]);

  // Auto-refresh setiap 10 detik saat tab browser aktif.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void muatData(true);
      }
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [muatData]);

  const pesertaTersaring = useMemo(() => {
    if (!data) return [];
    return data.peserta.filter((p) => {
      if (filter === "terkunci") return p.isTerkunci;
      if (filter === "ada_pelanggaran") {
        return p.totalPelanggaranBerat > 0 || p.totalPelanggaranRingan > 0;
      }
      if (filter === "mengerjakan") return p.statusKoreksi === "Mengerjakan";
      if (filter === "selesai") {
        return (
          p.statusKoreksi === "Menunggu_Uraian" || p.statusKoreksi === "Selesai"
        );
      }
      return true;
    });
  }, [data, filter]);

  async function jalankanBukaKunci() {
    if (!modalBukaKunci?.idPeserta || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setGalatModal(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${idJadwal}/pengawasan/buka-kunci`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idPeserta: modalBukaKunci.idPeserta,
            mode: modeBukaKunci,
          }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalatModal(String(isi?.message ?? "Gagal membuka kunci peserta."));
        return;
      }
      setPesan(`Kunci ujian ${modalBukaKunci.namaSiswa} telah dibuka.`);
      setModalBukaKunci(null);
      setGalatModal(null);
      await muatData(true);
      await onPerubahan?.();
    } catch (error) {
      console.error("[web-public] gagal buka kunci:", error);
      setGalatModal("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function jalankanResetPerangkat() {
    if (!modalResetPerangkat?.idPeserta || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setGalatModal(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${idJadwal}/pengawasan/reset-perangkat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ idPeserta: modalResetPerangkat.idPeserta }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalatModal(
          String(isi?.message ?? "Gagal mereset perangkat peserta."),
        );
        return;
      }
      setPesan(
        `Ikatan perangkat ${modalResetPerangkat.namaSiswa} telah dilepas. Siswa dapat masuk dari perangkat pengganti.`,
      );
      setModalResetPerangkat(null);
      setGalatModal(null);
      await muatData(true);
    } catch (error) {
      console.error("[web-public] gagal reset perangkat:", error);
      setGalatModal("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function jalankanPaksaKumpul() {
    if (
      !modalPaksaKumpul?.idPeserta ||
      !konfirmasiPaksaKumpul ||
      isSubmittingRef.current
    ) {
      return;
    }
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setGalatModal(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${idJadwal}/pengawasan/paksa-kumpul`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ idPeserta: modalPaksaKumpul.idPeserta }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalatModal(
          String(isi?.message ?? "Gagal mengumpulkan ujian secara paksa."),
        );
        return;
      }
      setPesan(
        `Ujian ${modalPaksaKumpul.namaSiswa} telah dikumpulkan dan dinilai.`,
      );
      setModalPaksaKumpul(null);
      setKonfirmasiPaksaKumpul(false);
      setGalatModal(null);
      await muatData(true);
      await onPerubahan?.();
    } catch (error) {
      console.error("[web-public] gagal paksa kumpul:", error);
      setGalatModal("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  if (memuat && !data) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Memuat data pengawasan langsung...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-6 text-center text-sm text-destructive">
        {galatMuat ?? "Data pengawasan tidak tersedia."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
          </span>
          <span>
            Diperbarui otomatis setiap 10 detik · Mode:{" "}
            <strong className="text-foreground">
              {data.jadwal.modeKeamanan === "ketat" ? "Ketat" : "Standar"}
            </strong>{" "}
            (Batas {data.jadwal.batasPelanggaran}x)
          </span>
        </div>
        <button
          type="button"
          onClick={() => void muatData(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--portal-subtle)]"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${memuat ? "animate-spin" : ""}`}
          />
          <span>Segarkan</span>
        </button>
      </div>

      {pesan ? (
        <div className="rounded-xl bg-blue-500/10 px-4 py-2.5 text-xs font-medium text-blue-900 ring-1 ring-inset ring-blue-600/20 dark:text-blue-200">
          {pesan}
        </div>
      ) : null}
      {galat || galatMuat ? (
        <div className="rounded-xl bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
          {galat ?? galatMuat}
        </div>
      ) : null}

      {/* Kartu Ringkasan Live */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="portal-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Total Peserta
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {data.ringkasan.totalPeserta}
          </p>
        </div>
        <div className="portal-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Sedang Mengerjakan
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-blue-700 tabular-nums dark:text-blue-300">
            {data.ringkasan.sedangMengerjakan}
          </p>
        </div>
        <div
          className={`portal-card relative overflow-hidden p-4 ${
            data.ringkasan.terkunci > 0
              ? "ring-1 ring-rose-500/30 dark:ring-rose-400/30"
              : ""
          }`}
        >
          {data.ringkasan.terkunci > 0 ? (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1 bg-rose-600 dark:bg-rose-400"
            />
          ) : null}
          <p className="text-xs font-medium text-muted-foreground">Terkunci</p>
          <p
            className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
              data.ringkasan.terkunci > 0
                ? "text-rose-700 dark:text-rose-300"
                : "text-foreground"
            }`}
          >
            {data.ringkasan.terkunci}
          </p>
        </div>
        <div className="portal-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Sudah Kumpul
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-300">
            {data.ringkasan.sudahKumpul}
          </p>
        </div>
        <div className="portal-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Pelanggaran Berat
          </p>
          <p
            className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
              data.ringkasan.totalPelanggaranBerat > 0
                ? "text-amber-700 dark:text-amber-300"
                : "text-foreground"
            }`}
          >
            {data.ringkasan.totalPelanggaranBerat}
          </p>
        </div>
      </div>

      {/* Filter Cepat */}
      <div className="portal-tab-strip inline-flex max-w-full flex-wrap gap-1">
        {(
          [
            ["semua", "Semua"],
            ["terkunci", `Terkunci (${data.ringkasan.terkunci})`],
            ["ada_pelanggaran", "Ada Pelanggaran"],
            ["mengerjakan", "Mengerjakan"],
            ["selesai", "Selesai"],
          ] as const
        ).map(([kode, label]) => (
          <button
            key={kode}
            type="button"
            onClick={() => setFilter(kode)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              filter === kode
                ? "bg-[var(--portal-surface)] text-foreground shadow-xs ring-1 ring-[var(--portal-border)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Daftar Peserta */}
      {pesertaTersaring.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Tidak ada peserta yang cocok dengan filter ini.
        </div>
      ) : (
        <div className="space-y-3">
          {pesertaTersaring.map((p) => {
            const persenProgres =
              data.totalButir > 0
                ? Math.min(
                    100,
                    Math.round((p.jumlahTerjawab / data.totalButir) * 100),
                  )
                : 0;
            const garisStatus = p.isTerkunci
              ? "bg-rose-600 dark:bg-rose-400"
              : p.pelanggaranEfektif > 0
                ? "bg-amber-500 dark:bg-amber-400"
                : p.statusKoreksi === "Mengerjakan"
                  ? "bg-blue-600 dark:bg-blue-400"
                  : p.statusKoreksi === "Belum_Mulai"
                    ? "bg-slate-300 dark:bg-slate-600"
                    : "bg-emerald-600 dark:bg-emerald-400";

            return (
              <div
                key={p.idSiswa}
                className={`portal-card relative overflow-hidden p-4 pl-5 transition ${
                  p.isTerkunci
                    ? "ring-1 ring-rose-500/25 dark:ring-rose-400/25"
                    : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-1 ${garisStatus}`}
                />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {p.namaSiswa}
                      </span>
                      {p.nis ? (
                        <span className="font-mono text-xs text-muted-foreground">
                          NIPD {p.nis}
                        </span>
                      ) : null}
                      {p.isTerkunci ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
                          <Lock className="h-3 w-3" />
                          <span>Terkunci</span>
                        </span>
                      ) : p.statusKoreksi === "Mengerjakan" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800 ring-1 ring-inset ring-blue-600/20 dark:text-blue-300">
                          <Clock className="h-3 w-3" />
                          <span>Mengerjakan</span>
                        </span>
                      ) : p.statusKoreksi === "Belum_Mulai" ? (
                        <span className="rounded-full bg-[var(--portal-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                          Belum Mulai
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{p.statusKoreksi.replace("_", " ")}</span>
                        </span>
                      )}
                    </div>

                    {/* Progres visual & metrik peserta */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-medium text-foreground tabular-nums">
                          {p.jumlahTerjawab}/{data.totalButir} soal
                        </span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--portal-subtle)] ring-1 ring-inset ring-[var(--portal-border)]">
                          <div
                            className={`h-full rounded-full transition-all ${garisStatus}`}
                            style={{ width: `${persenProgres}%` }}
                          />
                        </div>
                      </div>
                      {p.statusKoreksi === "Mengerjakan" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                          Sisa {formatSisaDetik(p.sisaDetik)}
                        </span>
                      ) : null}
                      <span
                        className={
                          p.pelanggaranEfektif > 0
                            ? "inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300"
                            : ""
                        }
                      >
                        Pelanggaran: {p.pelanggaranEfektif}/
                        {data.jadwal.batasPelanggaran}
                        {p.totalPelanggaranRingan > 0
                          ? ` (+${p.totalPelanggaranRingan} ringan)`
                          : ""}
                      </span>
                      {data.jadwal.kunciPerangkat && p.idPeserta ? (
                        <span className="inline-flex items-center gap-1">
                          <Smartphone className="h-3 w-3" />
                          <span>
                            {p.perangkatTerikat ? "Terikat" : "Menunggu ikatan"}
                            {p.jumlahResetPerangkat > 0
                              ? ` (Reset ${p.jumlahResetPerangkat}x)`
                              : ""}
                          </span>
                        </span>
                      ) : null}
                    </div>

                    {p.pelanggaranTerakhir ? (
                      <p className="rounded-lg bg-[var(--portal-subtle)] px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        Insiden terakhir:{" "}
                        <span className="font-semibold text-foreground">
                          {LABEL_JENIS_PELANGGARAN[p.pelanggaranTerakhir.jenis]}
                        </span>{" "}
                        ({formatWaktuWib(p.pelanggaranTerakhir.createdAt)})
                      </p>
                    ) : null}
                  </div>

                  {p.idPeserta ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {p.isTerkunci ? (
                        <button
                          type="button"
                          disabled={sibuk || modeBacaSaja}
                          onClick={() => {
                            setGalatModal(null);
                            setModeBukaKunci("reset_nol");
                            setModalBukaKunci(p);
                          }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
                        >
                          <LockOpen className="h-3.5 w-3.5" />
                          <span>Buka Kunci</span>
                        </button>
                      ) : null}

                      {data.jadwal.kunciPerangkat &&
                      p.statusKoreksi === "Mengerjakan" ? (
                        <button
                          type="button"
                          disabled={
                            sibuk || modeBacaSaja || !p.perangkatTerikat
                          }
                          onClick={() => {
                            setGalatModal(null);
                            setModalResetPerangkat(p);
                          }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-subtle)] px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          <span>Reset Perangkat</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setModalLogIdSiswa(p.idSiswa)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-subtle)] px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>
                          Log (
                          {p.totalPelanggaranBerat + p.totalPelanggaranRingan})
                        </span>
                      </button>

                      {p.statusKoreksi === "Mengerjakan" ? (
                        <button
                          type="button"
                          disabled={sibuk || modeBacaSaja}
                          onClick={() => {
                            setGalatModal(null);
                            setKonfirmasiPaksaKumpul(false);
                            setModalPaksaKumpul(p);
                          }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 transition hover:bg-rose-500/15 dark:text-rose-300 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Paksa Kumpulkan</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Buka Kunci */}
      <Dialog
        open={Boolean(modalBukaKunci)}
        onOpenChange={(buka) => {
          if (!buka) {
            setModalBukaKunci(null);
            setGalatModal(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Buka Kunci Ujian Peserta</DialogTitle>
            <DialogDescription>
              Pilih cara membuka kunci untuk{" "}
              <strong>{modalBukaKunci?.namaSiswa}</strong>. Timer ujian tetap
              berjalan sesuai batas waktu.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 space-y-2">
            {MODE_BUKA_KUNCI_UJIAN.map((mode) => (
              <label
                key={mode}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 text-xs ${
                  modeBukaKunci === mode
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground"
                }`}
              >
                <input
                  type="radio"
                  name={`${id}-buka-kunci`}
                  checked={modeBukaKunci === mode}
                  onChange={() => setModeBukaKunci(mode)}
                />
                <span className="font-medium text-foreground">
                  {LABEL_MODE_BUKA_KUNCI_UJIAN[mode]}
                </span>
              </label>
            ))}
          </div>
          {galatModal ? (
            <p
              className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              {galatModal}
            </p>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setModalBukaKunci(null);
                setGalatModal(null);
              }}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={sibuk}
              onClick={() => void jalankanBukaKunci()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {sibuk ? "Memproses..." : "Buka Kunci Sekarang"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Reset Perangkat */}
      <Dialog
        open={Boolean(modalResetPerangkat)}
        onOpenChange={(buka) => {
          if (!buka) {
            setModalResetPerangkat(null);
            setGalatModal(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset Perangkat Peserta?</DialogTitle>
            <DialogDescription>
              Ikatan perangkat untuk{" "}
              <strong>{modalResetPerangkat?.namaSiswa}</strong> akan dilepas
              sehingga siswa dapat melanjutkan ujian dari HP atau browser
              pengganti.
            </DialogDescription>
          </DialogHeader>
          {galatModal ? (
            <p
              className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              {galatModal}
            </p>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setModalResetPerangkat(null);
                setGalatModal(null);
              }}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={sibuk}
              onClick={() => void jalankanResetPerangkat()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {sibuk ? "Memproses..." : "Ya, Reset Perangkat"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Log Pelanggaran */}
      <Dialog
        open={Boolean(modalLog)}
        onOpenChange={(buka) => {
          if (!buka) setModalLogIdSiswa(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Riwayat Pelanggaran — {modalLog?.namaSiswa}
            </DialogTitle>
            <DialogDescription>
              Linimasa insiden keamanan yang tercatat selama ujian berlangsung.
            </DialogDescription>
          </DialogHeader>
          {modalLog && modalLog.logPelanggaran.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Belum ada pelanggaran yang tercatat untuk peserta ini.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {modalLog?.logPelanggaran.map((log) => (
                <div
                  key={log.idPelanggaran}
                  className="rounded-xl border border-border bg-background p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        log.tingkat === "berat"
                          ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                          : "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                      }`}
                    >
                      <ShieldAlert className="h-3 w-3" />
                      <span>
                        {log.tingkat === "berat" ? "Berat" : "Ringan"}
                      </span>
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formatWaktuWib(log.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 font-semibold text-foreground">
                    {LABEL_JENIS_PELANGGARAN[log.jenis]}
                  </p>
                  {log.detail ? (
                    <p className="mt-0.5 text-muted-foreground">{log.detail}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Paksa Kumpulkan (Konfirmasi Ganda) */}
      <Dialog
        open={Boolean(modalPaksaKumpul)}
        onOpenChange={(buka) => {
          if (!buka) {
            setModalPaksaKumpul(null);
            setKonfirmasiPaksaKumpul(false);
            setGalatModal(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Paksa Kumpulkan Ujian?</DialogTitle>
            <DialogDescription>
              Ujian milik <strong>{modalPaksaKumpul?.namaSiswa}</strong> akan
              langsung diakhiri dan dinilai berdasarkan jawaban yang sudah
              tersimpan. Tindakan ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-foreground">
            <input
              type="checkbox"
              checked={konfirmasiPaksaKumpul}
              onChange={(e) => setKonfirmasiPaksaKumpul(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Saya yakin ingin mengakhiri pengerjaan siswa ini sekarang.
            </span>
          </label>
          {galatModal ? (
            <p
              className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              {galatModal}
            </p>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setModalPaksaKumpul(null);
                setKonfirmasiPaksaKumpul(false);
                setGalatModal(null);
              }}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={sibuk || !konfirmasiPaksaKumpul}
              onClick={() => void jalankanPaksaKumpul()}
              className="rounded-xl bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground hover:opacity-95 disabled:opacity-50"
            >
              {sibuk ? "Mengumpulkan..." : "Ya, Paksa Kumpulkan"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
