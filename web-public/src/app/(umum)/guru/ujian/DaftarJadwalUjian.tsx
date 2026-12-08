"use client";

import {
  BarChart3,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  JenisNilaiAktif,
  PenugasanGuruItem,
} from "@/lib/services/guru-data";
import type { PaketUjianRingkas } from "@/lib/services/ujian-bank-soal";
import type { JadwalUjianRingkas } from "@/lib/services/ujian-jadwal";
import {
  formatWaktuWib,
  type KonfigurasiKeamananUjian,
  LABEL_KEBIJAKAN_REMEDIAL,
} from "@/lib/validations/ujian-pelaksanaan";
import { BagianKeamananJadwal } from "./BagianKeamananJadwal";
import { ModalBuatJadwal } from "./ModalBuatJadwal";
import { ModalBuatRemedial } from "./ModalBuatRemedial";

export function DaftarJadwalUjian({
  jadwalAwal,
  paketList,
  penugasanAktif,
  jenisNilai,
  modeBacaSaja = false,
}: {
  jadwalAwal: JadwalUjianRingkas[];
  paketList: PaketUjianRingkas[];
  penugasanAktif: PenugasanGuruItem[];
  jenisNilai: JenisNilaiAktif[];
  modeBacaSaja?: boolean;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const [jadwalList, setJadwalList] =
    useState<JadwalUjianRingkas[]>(jadwalAwal);
  const [filterStatus, setFilterStatus] = useState<string>("SEMUA");
  const [filterMapel, setFilterMapel] = useState<string>("SEMUA");
  const [modalBuatBuka, setModalBuatBuka] = useState(false);
  const [indukRemedial, setIndukRemedial] = useState<JadwalUjianRingkas | null>(
    null,
  );
  const [jadwalHapus, setJadwalHapus] = useState<JadwalUjianRingkas | null>(
    null,
  );
  const [jadwalTutup, setJadwalTutup] = useState<JadwalUjianRingkas | null>(
    null,
  );
  const [jadwalEditKeamanan, setJadwalEditKeamanan] =
    useState<JadwalUjianRingkas | null>(null);
  const [draftKeamanan, setDraftKeamanan] =
    useState<KonfigurasiKeamananUjian | null>(null);
  const [galatKeamanan, setGalatKeamanan] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memuatId, setMemuatId] = useState<string | null>(null);

  const mapelUnik = useMemo(() => {
    const peta = new Map<string, string>();
    for (const j of jadwalList) {
      if (!peta.has(j.idMapel)) peta.set(j.idMapel, j.namaMapel);
    }
    return Array.from(peta.entries()).map(([idMapel, namaMapel]) => ({
      idMapel,
      namaMapel,
    }));
  }, [jadwalList]);

  const jadwalTersaring = useMemo(() => {
    return jadwalList.filter((j) => {
      if (filterStatus !== "SEMUA" && j.status !== filterStatus) return false;
      if (filterMapel !== "SEMUA" && j.idMapel !== filterMapel) return false;
      return true;
    });
  }, [jadwalList, filterStatus, filterMapel]);

  async function muatUlang() {
    try {
      const res = await fetch("/api/guru/ujian", { cache: "no-store" });
      const isi = await res.json();
      if (res.ok && Array.isArray(isi.jadwal)) {
        setJadwalList(isi.jadwal);
      }
    } catch (error) {
      console.error("[web-public] gagal memuat ulang jadwal ujian:", error);
    }
  }

  async function terbitkanJadwal(item: JadwalUjianRingkas) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(item.idJadwal);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(`/api/guru/ujian/${item.idJadwal}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "Terbit" }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menerbitkan jadwal ujian."));
        return;
      }
      setPesan(`Jadwal "${item.namaPenilaian}" berhasil diterbitkan.`);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal terbitkan jadwal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function tutupJadwalKonfirmasi() {
    if (!jadwalTutup || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(jadwalTutup.idJadwal);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(`/api/guru/ujian/${jadwalTutup.idJadwal}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "Ditutup" }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menutup jadwal ujian."));
        return;
      }
      setPesan(`Jadwal "${jadwalTutup.namaPenilaian}" telah ditutup.`);
      setJadwalTutup(null);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal tutup jadwal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function acakUlangToken(item: JadwalUjianRingkas) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(item.idJadwal);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(`/api/guru/ujian/${item.idJadwal}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ acakUlangToken: true }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal mengacak ulang token."));
        return;
      }
      setPesan(`Token ruang baru untuk "${item.namaPenilaian}" telah dibuat.`);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal acak ulang token:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function sinkronKeBukuNilai(item: JadwalUjianRingkas) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(item.idJadwal);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${item.idJadwal}/sinkron-nilai`,
        { method: "POST" },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menyinkronkan ke buku nilai."));
        return;
      }
      setPesan(
        `${isi.jumlahTersinkron ?? 0} nilai siswa pada "${item.namaPenilaian}" tersinkron ke Buku Nilai.`,
      );
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal sinkron buku nilai:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function hapusDrafKonfirmasi() {
    if (!jadwalHapus || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(jadwalHapus.idJadwal);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(`/api/guru/ujian/${jadwalHapus.idJadwal}`, {
        method: "DELETE",
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menghapus draf jadwal."));
        return;
      }
      setPesan(`Draf "${jadwalHapus.namaPenilaian}" berhasil dihapus.`);
      setJadwalHapus(null);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal hapus draf jadwal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function salinToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setPesan(`Token ruang ${token} disalin ke clipboard.`);
    } catch {
      // Clipboard mungkin diblokir di beberapa peramban; token tetap terlihat jelas di kartu.
      setPesan(`Token ruang: ${token}`);
    }
  }

  function bukaModalKeamanan(item: JadwalUjianRingkas) {
    setGalat(null);
    setGalatKeamanan(null);
    setPesan(null);
    setJadwalEditKeamanan(item);
    setDraftKeamanan({
      modeKeamanan: item.modeKeamanan,
      batasPelanggaran: item.batasPelanggaran,
      aksiPelanggaran: item.aksiPelanggaran,
      wajibFullscreen: item.wajibFullscreen,
      kunciPerangkat: item.kunciPerangkat,
      blokirSalinTempel: item.blokirSalinTempel,
      watermarkLayar: item.watermarkLayar,
    });
  }

  async function simpanEditKeamanan() {
    if (!jadwalEditKeamanan || !draftKeamanan || isSubmittingRef.current) {
      return;
    }
    isSubmittingRef.current = true;
    setMemuatId(jadwalEditKeamanan.idJadwal);
    setGalatKeamanan(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${jadwalEditKeamanan.idJadwal}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(draftKeamanan),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalatKeamanan(
          String(isi?.message ?? "Gagal memperbarui pengaturan keamanan."),
        );
        return;
      }
      setPesan(
        `Pengaturan keamanan "${jadwalEditKeamanan.namaPenilaian}" diperbarui.`,
      );
      setJadwalEditKeamanan(null);
      setDraftKeamanan(null);
      setGalatKeamanan(null);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal ubah keamanan jadwal:", error);
      setGalatKeamanan("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Jadwal Ujian &amp; Koreksi
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Terbitkan paket soal ke satu atau banyak rombel, pantau pengerjaan,
            koreksi uraian, dan sinkronkan otomatis ke halaman Penilaian.
          </p>
        </div>
        <button
          type="button"
          disabled={modeBacaSaja}
          onClick={() => setModalBuatBuka(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
        >
          <CalendarPlus className="h-4 w-4" />
          <span>Jadwalkan Ujian</span>
        </button>
      </div>

      {modeBacaSaja ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground">
          Portal sedang dalam mode lihat saja. Anda tetap dapat melihat jadwal,
          koreksi, dan statistik, namun pembuatan/perubahan jadwal ujian
          dinonaktifkan.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <label
            htmlFor={`${id}-status`}
            className="text-xs font-semibold text-muted-foreground"
          >
            Status
          </label>
          <select
            id={`${id}-status`}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
          >
            <option value="SEMUA">Semua Status</option>
            <option value="Draf">Draf</option>
            <option value="Terbit">Terbit</option>
            <option value="Ditutup">Ditutup</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor={`${id}-mapel`}
            className="text-xs font-semibold text-muted-foreground"
          >
            Mapel
          </label>
          <select
            id={`${id}-mapel`}
            value={filterMapel}
            onChange={(e) => setFilterMapel(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
          >
            <option value="SEMUA">Semua Mapel</option>
            {mapelUnik.map((m) => (
              <option key={m.idMapel} value={m.idMapel}>
                {m.namaMapel}
              </option>
            ))}
          </select>
        </div>
      </div>

      {pesan ? (
        <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-medium text-foreground">
          {pesan}
        </div>
      ) : null}
      {galat ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
          {galat}
        </div>
      ) : null}

      {jadwalTersaring.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-base font-semibold text-foreground">
            Belum Ada Jadwal Ujian
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Klik tombol <strong>Jadwalkan Ujian</strong> untuk menugaskan paket
            bank soal ke rombel yang Anda ampu.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {jadwalTersaring.map((item) => {
            const sibuk = memuatId === item.idJadwal;
            return (
              <article
                key={item.idJadwal}
                className="rounded-2xl border border-border bg-card p-5 transition hover:border-primary/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          item.status === "Terbit"
                            ? "bg-primary/15 text-primary"
                            : item.status === "Ditutup"
                              ? "bg-muted text-muted-foreground"
                              : "bg-amber-500/15 text-amber-400"
                        }`}
                      >
                        {item.status}
                      </span>
                      {item.adalahRemedial ? (
                        <span className="rounded-full bg-purple-500/15 px-2.5 py-0.5 font-semibold text-purple-300">
                          Remedial
                        </span>
                      ) : null}
                      <span className="font-medium text-muted-foreground">
                        {item.namaMapel} · Kelas {item.tingkat}{" "}
                        {item.namaRombel}
                      </span>
                      <span className="rounded-md bg-muted px-2 py-0.5 text-foreground">
                        {item.namaJenis} ({item.bobotPenilaian}%)
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-medium ${
                          item.modeKeamanan === "ketat"
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {item.modeKeamanan === "ketat"
                          ? `Ketat · Batas ${item.batasPelanggaran}x`
                          : "Standar"}
                      </span>
                      {item.jumlahTerkunci > 0 ? (
                        <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 font-semibold text-destructive">
                          {item.jumlahTerkunci} Terkunci
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-lg font-bold text-foreground">
                      {item.namaPenilaian}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Paket: {item.judulPaket} · {formatWaktuWib(item.mulaiAt)}{" "}
                      s.d. {formatWaktuWib(item.selesaiAt)} · Durasi{" "}
                      {item.durasiMenit} menit · KKTP {item.kkm}
                    </p>
                    {item.kebijakanRemedial ? (
                      <p className="text-xs text-muted-foreground">
                        Kebijakan Remedial:{" "}
                        {LABEL_KEBIJAKAN_REMEDIAL[item.kebijakanRemedial]}
                      </p>
                    ) : null}
                  </div>

                  {item.tokenRuang ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
                      <KeyRound className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Token Ruang
                        </p>
                        <p className="font-mono text-sm font-bold tracking-widest text-foreground">
                          {item.tokenRuang}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Salin token ruang"
                        onClick={() => void salinToken(item.tokenRuang ?? "")}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      {item.status !== "Ditutup" ? (
                        <button
                          type="button"
                          aria-label="Acak ulang token ruang"
                          disabled={sibuk || modeBacaSaja}
                          onClick={() => void acakUlangToken(item)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-border bg-background p-3 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Peserta Mulai</span>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {item.jumlahPesertaMulai} / {item.jumlahSiswaRombel} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Selesai Dinilai
                    </span>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {item.jumlahSelesai} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Antrean Uraian
                    </span>
                    <p
                      className={`mt-0.5 font-semibold ${
                        item.jumlahMenungguUraian > 0
                          ? "text-amber-400"
                          : "text-foreground"
                      }`}
                    >
                      {item.jumlahMenungguUraian} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Masuk Buku Nilai
                    </span>
                    <p className="mt-0.5 flex items-center gap-1 font-semibold text-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      <span>
                        {item.jumlahTersinkron} / {item.jumlahSiswaRombel}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {item.status === "Draf" ? (
                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => void terbitkanJadwal(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Terbitkan Ujian</span>
                    </button>
                  ) : null}

                  <Link
                    href={`/guru/ujian/${item.idJadwal}/koreksi`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 text-primary" />
                    <span>Koreksi &amp; Nilai</span>
                  </Link>

                  <Link
                    href={`/guru/ujian/${item.idJadwal}/statistik`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <BarChart3 className="h-3.5 w-3.5 text-primary" />
                    <span>Statistik &amp; Analisis</span>
                  </Link>

                  {item.status !== "Draf" ? (
                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => void sinkronKeBukuNilai(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Sinkron ke Buku Nilai</span>
                    </button>
                  ) : null}

                  {!item.adalahRemedial && item.status !== "Draf" ? (
                    <button
                      type="button"
                      disabled={modeBacaSaja}
                      onClick={() => setIndukRemedial(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Buat Remedial</span>
                    </button>
                  ) : null}

                  {item.status !== "Ditutup" ? (
                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => bukaModalKeamanan(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                      <span>Atur Keamanan</span>
                    </button>
                  ) : null}

                  {item.status === "Terbit" ? (
                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => setJadwalTutup(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Tutup Ujian</span>
                    </button>
                  ) : null}

                  {item.status === "Draf" && item.jumlahPesertaMulai === 0 ? (
                    <button
                      type="button"
                      disabled={sibuk || modeBacaSaja}
                      onClick={() => setJadwalHapus(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus Draf</span>
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ModalBuatJadwal
        open={modalBuatBuka}
        onOpenChange={setModalBuatBuka}
        paketList={paketList}
        penugasanAktif={penugasanAktif}
        jenisNilai={jenisNilai}
        onBerhasil={muatUlang}
      />

      <ModalBuatRemedial
        key={indukRemedial?.idJadwal ?? "kosong"}
        jadwalInduk={indukRemedial}
        open={Boolean(indukRemedial)}
        onOpenChange={(buka) => {
          if (!buka) setIndukRemedial(null);
        }}
        paketList={paketList}
        onBerhasil={muatUlang}
      />

      <Dialog
        open={Boolean(jadwalTutup)}
        onOpenChange={(buka) => {
          if (!buka) setJadwalTutup(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tutup Jadwal Ujian?</DialogTitle>
            <DialogDescription>
              Siswa yang masih mengerjakan{" "}
              <strong>{jadwalTutup?.namaPenilaian}</strong> akan otomatis
              dikumpulkan dan ujian tidak bisa dibuka kembali.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setJadwalTutup(null)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void tutupJadwalKonfirmasi()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
            >
              Ya, Tutup Ujian
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(jadwalHapus)}
        onOpenChange={(buka) => {
          if (!buka) setJadwalHapus(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Draf Jadwal?</DialogTitle>
            <DialogDescription>
              Draf jadwal <strong>{jadwalHapus?.namaPenilaian}</strong> akan
              dihapus permanen. Paket bank soal tetap tersimpan aman.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setJadwalHapus(null)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void hapusDrafKonfirmasi()}
              className="rounded-xl bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground hover:opacity-95"
            >
              Hapus Draf
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(jadwalEditKeamanan && draftKeamanan)}
        onOpenChange={(buka) => {
          if (!buka) {
            setJadwalEditKeamanan(null);
            setDraftKeamanan(null);
            setGalatKeamanan(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Pengaturan Keamanan Ruang Ujian</DialogTitle>
            <DialogDescription>
              {jadwalEditKeamanan?.namaPenilaian}
            </DialogDescription>
          </DialogHeader>
          {jadwalEditKeamanan && draftKeamanan ? (
            <div className="mt-3 space-y-4">
              <BagianKeamananJadwal
                nilai={draftKeamanan}
                onChange={setDraftKeamanan}
                batasMinimal={
                  jadwalEditKeamanan.status === "Terbit" &&
                  jadwalEditKeamanan.jumlahPesertaMulai > 0
                    ? {
                        modeKeamanan: jadwalEditKeamanan.modeKeamanan,
                        batasPelanggaran: jadwalEditKeamanan.batasPelanggaran,
                        aksiPelanggaran: jadwalEditKeamanan.aksiPelanggaran,
                        wajibFullscreen: jadwalEditKeamanan.wajibFullscreen,
                        kunciPerangkat: jadwalEditKeamanan.kunciPerangkat,
                        blokirSalinTempel: jadwalEditKeamanan.blokirSalinTempel,
                        watermarkLayar: jadwalEditKeamanan.watermarkLayar,
                      }
                    : null
                }
                idPrefix={`${id}-edit-keamanan`}
              />
              {galatKeamanan ? (
                <p
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  role="alert"
                >
                  {galatKeamanan}
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setJadwalEditKeamanan(null);
                    setDraftKeamanan(null);
                    setGalatKeamanan(null);
                  }}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={Boolean(memuatId)}
                  onClick={() => void simpanEditKeamanan()}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                >
                  {memuatId ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
