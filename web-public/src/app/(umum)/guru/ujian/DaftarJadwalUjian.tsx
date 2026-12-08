"use client";

import {
  BarChart3,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  type GrupJadwalUjian,
  kelompokkanJadwalUjian,
} from "@/lib/ujian/kelompok-jadwal";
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
  const [grupTutup, setGrupTutup] = useState<GrupJadwalUjian | null>(null);
  const [grupTertutupIds, setGrupTertutupIds] = useState<
    Record<string, boolean>
  >({});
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

  const grupTersaring = useMemo(
    () => kelompokkanJadwalUjian(jadwalTersaring),
    [jadwalTersaring],
  );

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

  async function terbitkanGrup(grup: GrupJadwalUjian) {
    const target = grup.anggota.filter((a) => a.status === "Draf");
    if (target.length === 0 || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(grup.kunci);
    setGalat(null);
    setPesan(null);
    let berhasil = 0;
    let gagalPesan: string | null = null;
    try {
      for (const item of target) {
        const res = await fetch(`/api/guru/ujian/${item.idJadwal}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "Terbit" }),
        });
        const isi = await res.json();
        if (res.ok) {
          berhasil += 1;
        } else if (!gagalPesan) {
          gagalPesan = String(
            isi?.message ?? `Gagal menerbitkan ${item.namaRombel}.`,
          );
        }
      }
      if (berhasil > 0) {
        setPesan(
          `${berhasil} dari ${target.length} rombel pada "${grup.utama.namaPenilaian}" berhasil diterbitkan.`,
        );
      }
      if (gagalPesan) {
        setGalat(gagalPesan);
      }
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal terbitkan grup jadwal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function sinkronGrup(grup: GrupJadwalUjian) {
    const target = grup.anggota.filter((a) => a.status !== "Draf");
    if (target.length === 0 || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuatId(grup.kunci);
    setGalat(null);
    setPesan(null);
    let totalNilai = 0;
    let rombelOk = 0;
    let gagalPesan: string | null = null;
    try {
      for (const item of target) {
        const res = await fetch(
          `/api/guru/ujian/${item.idJadwal}/sinkron-nilai`,
          { method: "POST" },
        );
        const isi = await res.json();
        if (res.ok) {
          rombelOk += 1;
          totalNilai += Number(isi?.jumlahTersinkron ?? 0);
        } else if (!gagalPesan) {
          gagalPesan = String(
            isi?.message ?? `Gagal menyinkronkan ${item.namaRombel}.`,
          );
        }
      }
      if (rombelOk > 0) {
        setPesan(
          `${totalNilai} nilai siswa pada ${rombelOk} rombel "${grup.utama.namaPenilaian}" tersinkron ke Buku Nilai.`,
        );
      }
      if (gagalPesan) {
        setGalat(gagalPesan);
      }
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal sinkron grup buku nilai:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemuatId(null);
    }
  }

  async function tutupGrupKonfirmasi() {
    if (!grupTutup || isSubmittingRef.current) return;
    const target = grupTutup.anggota.filter((a) => a.status === "Terbit");
    if (target.length === 0) {
      setGrupTutup(null);
      return;
    }
    isSubmittingRef.current = true;
    setMemuatId(grupTutup.kunci);
    setGalat(null);
    setPesan(null);
    let berhasil = 0;
    let gagalPesan: string | null = null;
    try {
      for (const item of target) {
        const res = await fetch(`/api/guru/ujian/${item.idJadwal}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "Ditutup" }),
        });
        const isi = await res.json();
        if (res.ok) {
          berhasil += 1;
        } else if (!gagalPesan) {
          gagalPesan = String(
            isi?.message ?? `Gagal menutup jadwal ${item.namaRombel}.`,
          );
        }
      }
      if (berhasil > 0) {
        setPesan(
          `${berhasil} rombel pada "${grupTutup.utama.namaPenilaian}" telah ditutup.`,
        );
      }
      if (gagalPesan) {
        setGalat(gagalPesan);
      }
      setGrupTutup(null);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal tutup grup jadwal:", error);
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

      {grupTersaring.length === 0 ? (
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
          {grupTersaring.map((grup) => {
            if (grup.anggota.length === 1) {
              const item = grup.utama;
              const sibuk = memuatId === item.idJadwal;
              return (
                <article
                  key={item.idJadwal}
                  className="portal-card-interactive p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            item.status === "Terbit"
                              ? "bg-blue-500/12 text-blue-800 ring-1 ring-inset ring-blue-600/20 dark:text-blue-300"
                              : item.status === "Ditutup"
                                ? "bg-[var(--portal-subtle)] text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]"
                                : "bg-amber-500/12 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300"
                          }`}
                        >
                          {item.status}
                        </span>
                        {item.adalahRemedial ? (
                          <span className="rounded-full bg-purple-500/12 px-2.5 py-0.5 font-semibold text-purple-800 ring-1 ring-inset ring-purple-600/20 dark:text-purple-300">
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
                        Paket: {item.judulPaket} ·{" "}
                        {formatWaktuWib(item.mulaiAt)} s.d.{" "}
                        {formatWaktuWib(item.selesaiAt)} · Durasi{" "}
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
                      <span className="text-muted-foreground">
                        Peserta Mulai
                      </span>
                      <p className="mt-0.5 font-semibold text-foreground">
                        {item.jumlahPesertaMulai} / {item.jumlahSiswaRombel}{" "}
                        siswa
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
                            ? "text-amber-700 dark:text-amber-300"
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
            }

            const utama = grup.utama;
            const sibukGrup = memuatId === grup.kunci;
            const daftarTerbuka = !grupTertutupIds[grup.kunci];
            const ringkasStatus = [
              grup.jumlahTerbit > 0 ? `${grup.jumlahTerbit} Terbit` : null,
              grup.jumlahDraf > 0 ? `${grup.jumlahDraf} Draf` : null,
              grup.jumlahDitutup > 0 ? `${grup.jumlahDitutup} Ditutup` : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <article key={grup.kunci} className="portal-card-interactive p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          grup.semuaSamaStatus === "Terbit"
                            ? "bg-blue-500/12 text-blue-800 ring-1 ring-inset ring-blue-600/20 dark:text-blue-300"
                            : grup.semuaSamaStatus === "Ditutup"
                              ? "bg-[var(--portal-subtle)] text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]"
                              : grup.semuaSamaStatus === "Draf"
                                ? "bg-amber-500/12 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300"
                                : "bg-blue-500/10 text-foreground"
                        }`}
                      >
                        {grup.semuaSamaStatus ?? ringkasStatus}
                      </span>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                        {grup.anggota.length} Rombel
                      </span>
                      <span className="font-medium text-muted-foreground">
                        {utama.namaMapel}
                      </span>
                      <span className="rounded-md bg-muted px-2 py-0.5 text-foreground">
                        {utama.namaJenis} ({utama.bobotPenilaian}%)
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-medium ${
                          grup.semuaSamaKeamanan &&
                          utama.modeKeamanan === "ketat"
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {!grup.semuaSamaKeamanan
                          ? "Keamanan Beragam"
                          : utama.modeKeamanan === "ketat"
                            ? `Ketat · Batas ${utama.batasPelanggaran}x`
                            : "Standar"}
                      </span>
                      {grup.totalTerkunci > 0 ? (
                        <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 font-semibold text-destructive">
                          {grup.totalTerkunci} Terkunci
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-lg font-bold text-foreground">
                      {utama.namaPenilaian}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Paket: {utama.judulPaket} ·{" "}
                      {formatWaktuWib(utama.mulaiAt)} s.d.{" "}
                      {formatWaktuWib(utama.selesaiAt)} · Durasi{" "}
                      {utama.durasiMenit} menit · KKTP {utama.kkm}
                    </p>
                  </div>

                  {grup.tokenBersama ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
                      <KeyRound className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Token Ruang Bersama
                        </p>
                        <p className="font-mono text-sm font-bold tracking-widest text-foreground">
                          {grup.tokenBersama}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Salin token ruang bersama"
                        onClick={() => void salinToken(grup.tokenBersama ?? "")}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-border bg-background p-3 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Peserta Mulai</span>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {grup.totalPesertaMulai} / {grup.totalSiswaRombel} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Selesai Dinilai
                    </span>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {grup.totalSelesai} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Antrean Uraian
                    </span>
                    <p
                      className={`mt-0.5 font-semibold ${
                        grup.totalMenungguUraian > 0
                          ? "text-amber-700 dark:text-amber-300"
                          : "text-foreground"
                      }`}
                    >
                      {grup.totalMenungguUraian} siswa
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Masuk Buku Nilai
                    </span>
                    <p className="mt-0.5 flex items-center gap-1 font-semibold text-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      <span>
                        {grup.totalTersinkron} / {grup.totalSiswaRombel}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {grup.jumlahDraf > 0 ? (
                      <button
                        type="button"
                        disabled={sibukGrup || modeBacaSaja}
                        onClick={() => void terbitkanGrup(grup)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Terbitkan Semua ({grup.jumlahDraf})</span>
                      </button>
                    ) : null}

                    {grup.jumlahTerbit + grup.jumlahDitutup > 0 ? (
                      <button
                        type="button"
                        disabled={sibukGrup || modeBacaSaja}
                        onClick={() => void sinkronGrup(grup)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Sinkron Semua ke Buku Nilai</span>
                      </button>
                    ) : null}

                    {grup.jumlahTerbit > 0 ? (
                      <button
                        type="button"
                        disabled={sibukGrup || modeBacaSaja}
                        onClick={() => setGrupTutup(grup)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>Tutup Semua ({grup.jumlahTerbit})</span>
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    aria-expanded={daftarTerbuka}
                    onClick={() =>
                      setGrupTertutupIds((prev) => ({
                        ...prev,
                        [grup.kunci]: !prev[grup.kunci],
                      }))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <span>
                      {daftarTerbuka
                        ? "Sembunyikan Rombel"
                        : `Lihat ${grup.anggota.length} Rombel`}
                    </span>
                    {daftarTerbuka ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {daftarTerbuka ? (
                  <div className="mt-4 space-y-2 border-t border-border pt-4">
                    {grup.anggota.map((item) => {
                      const sibukItem = sibukGrup || memuatId === item.idJadwal;
                      return (
                        <div
                          key={item.idJadwal}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">
                              Kelas {item.tingkat} · {item.namaRombel}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                item.status === "Terbit"
                                  ? "bg-blue-500/12 text-blue-800 dark:text-blue-300"
                                  : item.status === "Ditutup"
                                    ? "bg-muted text-muted-foreground"
                                    : "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                              }`}
                            >
                              {item.status}
                            </span>
                            <span className="text-muted-foreground">
                              {item.jumlahPesertaMulai}/{item.jumlahSiswaRombel}{" "}
                              mulai
                            </span>
                            {item.jumlahMenungguUraian > 0 ? (
                              <span className="font-medium text-amber-700 dark:text-amber-300">
                                · {item.jumlahMenungguUraian} uraian
                              </span>
                            ) : null}
                            <span className="text-muted-foreground">
                              · {item.jumlahTersinkron}/{item.jumlahSiswaRombel}{" "}
                              nilai
                            </span>
                            {item.jumlahTerkunci > 0 ? (
                              <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                                {item.jumlahTerkunci} Terkunci
                              </span>
                            ) : null}
                            {item.tokenRuang ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                                <KeyRound className="h-3 w-3 text-primary" />
                                <span>{item.tokenRuang}</span>
                                <button
                                  type="button"
                                  aria-label={`Salin token ${item.namaRombel}`}
                                  onClick={() =>
                                    void salinToken(item.tokenRuang ?? "")
                                  }
                                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                                {item.status !== "Ditutup" ? (
                                  <button
                                    type="button"
                                    aria-label={`Acak ulang token ${item.namaRombel}`}
                                    disabled={sibukItem || modeBacaSaja}
                                    onClick={() => void acakUlangToken(item)}
                                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                  </button>
                                ) : null}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.status === "Draf" ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => void terbitkanJadwal(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                              >
                                <Send className="h-3 w-3" />
                                <span>Terbitkan</span>
                              </button>
                            ) : null}

                            <Link
                              href={`/guru/ujian/${item.idJadwal}/koreksi`}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted"
                            >
                              <ClipboardCheck className="h-3 w-3 text-primary" />
                              <span>Koreksi</span>
                            </Link>

                            <Link
                              href={`/guru/ujian/${item.idJadwal}/statistik`}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted"
                            >
                              <BarChart3 className="h-3 w-3 text-primary" />
                              <span>Statistik</span>
                            </Link>

                            {item.status !== "Draf" ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => void sinkronKeBukuNilai(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>Sinkron</span>
                              </button>
                            ) : null}

                            {!item.adalahRemedial && item.status !== "Draf" ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => setIndukRemedial(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Remedial</span>
                              </button>
                            ) : null}

                            {item.status !== "Ditutup" ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => bukaModalKeamanan(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                              >
                                <ShieldCheck className="h-3 w-3 text-primary" />
                                <span>Keamanan</span>
                              </button>
                            ) : null}

                            {item.status === "Terbit" ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => setJadwalTutup(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                              >
                                <Lock className="h-3 w-3" />
                                <span>Tutup</span>
                              </button>
                            ) : null}

                            {item.status === "Draf" &&
                            item.jumlahPesertaMulai === 0 ? (
                              <button
                                type="button"
                                disabled={sibukItem || modeBacaSaja}
                                onClick={() => setJadwalHapus(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Hapus</span>
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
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
        open={Boolean(grupTutup)}
        onOpenChange={(buka) => {
          if (!buka) setGrupTutup(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tutup Semua Rombel pada Ujian Ini?</DialogTitle>
            <DialogDescription>
              Seluruh {grupTutup?.jumlahTerbit ?? 0} rombel yang masih berstatus{" "}
              Terbit pada <strong>{grupTutup?.utama.namaPenilaian}</strong> akan
              ditutup dan siswa yang sedang mengerjakan otomatis dikumpulkan.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setGrupTutup(null)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(memuatId)}
              onClick={() => void tutupGrupKonfirmasi()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {memuatId ? "Menutup..." : "Ya, Tutup Semua"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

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
