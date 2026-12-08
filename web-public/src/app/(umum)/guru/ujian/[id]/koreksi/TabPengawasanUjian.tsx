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
        <p className="text-xs text-muted-foreground">
          Diperbarui otomatis setiap 10 detik · Mode:{" "}
          <strong className="text-foreground">
            {data.jadwal.modeKeamanan === "ketat" ? "Ketat" : "Standar"}
          </strong>{" "}
          (Batas {data.jadwal.batasPelanggaran}x)
        </p>
        <button
          type="button"
          onClick={() => void muatData(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${memuat ? "animate-spin" : ""}`}
          />
          <span>Segarkan</span>
        </button>
      </div>

      {pesan ? (
        <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-medium text-foreground">
          {pesan}
        </div>
      ) : null}
      {galat || galatMuat ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
          {galat ?? galatMuat}
        </div>
      ) : null}

      {/* Kartu Ringkasan Live */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-border bg-card p-3.5">
          <p className="text-[11px] text-muted-foreground">Total Peserta</p>
          <p className="mt-1 text-xl font-bold text-foreground">
            {data.ringkasan.totalPeserta}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <p className="text-[11px] text-muted-foreground">
            Sedang Mengerjakan
          </p>
          <p className="mt-1 text-xl font-bold text-primary">
            {data.ringkasan.sedangMengerjakan}
          </p>
        </div>
        <div
          className={`rounded-xl border p-3.5 ${
            data.ringkasan.terkunci > 0
              ? "border-destructive/50 bg-destructive/10"
              : "border-border bg-card"
          }`}
        >
          <p className="text-[11px] text-muted-foreground">Terkunci</p>
          <p
            className={`mt-1 text-xl font-bold ${
              data.ringkasan.terkunci > 0
                ? "text-destructive"
                : "text-foreground"
            }`}
          >
            {data.ringkasan.terkunci}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <p className="text-[11px] text-muted-foreground">Sudah Kumpul</p>
          <p className="mt-1 text-xl font-bold text-foreground">
            {data.ringkasan.sudahKumpul}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <p className="text-[11px] text-muted-foreground">Pelanggaran Berat</p>
          <p className="mt-1 text-xl font-bold text-amber-400">
            {data.ringkasan.totalPelanggaranBerat}
          </p>
        </div>
      </div>

      {/* Filter Cepat */}
      <div className="flex flex-wrap gap-2">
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
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Daftar Peserta */}
      {pesertaTersaring.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          Tidak ada peserta yang cocok dengan filter ini.
        </div>
      ) : (
        <div className="space-y-3">
          {pesertaTersaring.map((p) => (
            <div
              key={p.idSiswa}
              className={`rounded-2xl border p-4 ${
                p.isTerkunci
                  ? "border-destructive/50 bg-destructive/5"
                  : "border-border bg-card"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-foreground">
                      {p.namaSiswa}
                    </span>
                    {p.nis ? (
                      <span className="text-xs text-muted-foreground">
                        NIPD {p.nis}
                      </span>
                    ) : null}
                    {p.isTerkunci ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-semibold text-destructive">
                        <Lock className="h-3 w-3" />
                        <span>Terkunci</span>
                      </span>
                    ) : p.statusKoreksi === "Mengerjakan" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                        <Clock className="h-3 w-3" />
                        <span>Mengerjakan</span>
                      </span>
                    ) : p.statusKoreksi === "Belum_Mulai" ? (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Belum Mulai
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{p.statusKoreksi.replace("_", " ")}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Progres: {p.jumlahTerjawab}/{data.totalButir} soal
                    </span>
                    {p.statusKoreksi === "Mengerjakan" ? (
                      <span className="font-mono">
                        Sisa: {formatSisaDetik(p.sisaDetik)}
                      </span>
                    ) : null}
                    <span
                      className={
                        p.pelanggaranEfektif > 0
                          ? "font-semibold text-amber-400"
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
                    <p className="text-[11px] text-muted-foreground">
                      Terakhir:{" "}
                      <span className="font-medium text-foreground">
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
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                      >
                        <LockOpen className="h-3.5 w-3.5" />
                        <span>Buka Kunci</span>
                      </button>
                    ) : null}

                    {data.jadwal.kunciPerangkat &&
                    p.statusKoreksi === "Mengerjakan" ? (
                      <button
                        type="button"
                        disabled={sibuk || modeBacaSaja || !p.perangkatTerikat}
                        onClick={() => {
                          setGalatModal(null);
                          setModalResetPerangkat(p);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        <span>Reset Perangkat</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setModalLogIdSiswa(p.idSiswa)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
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
                        className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Paksa Kumpulkan</span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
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
                          ? "bg-destructive/15 text-destructive"
                          : "bg-amber-500/15 text-amber-400"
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
