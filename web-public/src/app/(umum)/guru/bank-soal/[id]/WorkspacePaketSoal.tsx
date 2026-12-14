"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  FileDown,
  FileUp,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PemutarVideoSoal } from "@/components/ujian/PemutarVideoSoal";
import { PratinjauButirSiswa } from "@/components/ujian/PratinjauButirSiswa";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import type {
  ButirUjianItem,
  DetailPaketUjian,
  MapelGuruItem,
} from "@/lib/services/ujian-bank-soal";
import {
  bangunDokumenPaketDocx,
  type GambarEksporDocx,
  namaBerkasPaketDocx,
} from "@/lib/ujian/ekspor-docx";
import {
  type KunciIsianAngka,
  type KunciIsianSingkat,
  type KunciPg,
  LABEL_TIPE_BUTIR,
} from "@/lib/validations/ujian-bank-soal";
import { EditorButirSoal, type ModeEditorButir } from "./EditorButirSoal";
import { ModalImporSoal } from "./ModalImporSoal";

async function konversiWebpKePng(
  bytes: Uint8Array,
): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return null;
  try {
    const salinan = new Uint8Array(bytes.byteLength);
    salinan.set(bytes);
    const url = URL.createObjectURL(
      new Blob([salinan], { type: "image/webp" }),
    );
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Gagal membaca WEBP"));
        el.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || 640;
      canvas.height = img.naturalHeight || 360;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export function WorkspacePaketSoal({
  detailAwal,
  mapelList,
  modeBacaSaja,
  namaSekolah,
}: {
  detailAwal: DetailPaketUjian;
  mapelList: MapelGuruItem[];
  modeBacaSaja: boolean;
  namaSekolah?: string;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const [detail, setDetail] = useState<DetailPaketUjian>(detailAwal);
  const [modeEditor, setModeEditor] = useState<ModeEditorButir | null>(null);
  const [pratinjauButir, setPratinjauButir] = useState<ButirUjianItem | null>(
    null,
  );
  const [konfirmasiHapus, setKonfirmasiHapus] = useState<ButirUjianItem | null>(
    null,
  );

  // Dialog ubah info paket
  const [dialogInfoTerbuka, setDialogInfoTerbuka] = useState(false);
  const [idMapel, setIdMapel] = useState(detail.paket.idMapel);
  const [judul, setJudul] = useState(detail.paket.judul);
  const [tingkat, setTingkat] = useState(
    detail.paket.tingkat !== null ? String(detail.paket.tingkat) : "",
  );
  const [deskripsi, setDeskripsi] = useState(detail.paket.deskripsi ?? "");

  const [memproses, setMemproses] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [galatDialogInfo, setGalatDialogInfo] = useState<string | null>(null);
  const [modalImporTerbuka, setModalImporTerbuka] = useState(false);
  const [modalEksporTerbuka, setModalEksporTerbuka] = useState(false);
  const [mengeksporWord, setMengeksporWord] = useState(false);
  const [pesanSukses, setPesanSukses] = useState<string | null>(null);

  function bukaDialogInfo() {
    setIdMapel(detail.paket.idMapel);
    setJudul(detail.paket.judul);
    setTingkat(
      detail.paket.tingkat !== null ? String(detail.paket.tingkat) : "",
    );
    setDeskripsi(detail.paket.deskripsi ?? "");
    setGalatDialogInfo(null);
    setDialogInfoTerbuka(true);
  }

  async function segarkanDetail() {
    const res = await fetch(
      `/api/guru/bank-soal/paket/${encodeURIComponent(detail.paket.idPaket)}`,
      { cache: "no-store" },
    );
    if (res.ok) {
      const isi = (await res.json()) as DetailPaketUjian;
      if (isi?.paket && Array.isArray(isi?.butir)) {
        setDetail(isi);
      }
    }
  }

  async function simpanInfoPaket(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current || modeBacaSaja) return;
    isSubmittingRef.current = true;
    setMemproses(true);
    setGalatDialogInfo(null);

    try {
      const res = await fetch(
        `/api/guru/bank-soal/paket/${encodeURIComponent(detail.paket.idPaket)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idMapel,
            judul: judul.trim(),
            tingkat: tingkat.trim() ? Number(tingkat.trim()) : null,
            deskripsi: deskripsi.trim() || null,
          }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalatDialogInfo(
          String(isi?.message ?? "Gagal memperbarui info paket."),
        );
        return;
      }
      setDialogInfoTerbuka(false);
      await segarkanDetail();
    } catch (error) {
      console.error("[web-public] gagal memperbarui info paket:", error);
      setGalatDialogInfo("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  async function geserUrutan(indeks: number, arah: -1 | 1) {
    if (isSubmittingRef.current || modeBacaSaja) return;
    const target = indeks + arah;
    if (target < 0 || target >= detail.butir.length) return;

    const salinan = [...detail.butir];
    const sementara = salinan[indeks];
    const lawan = salinan[target];
    if (!sementara || !lawan) return;
    salinan[indeks] = lawan;
    salinan[target] = sementara;

    isSubmittingRef.current = true;
    setMemproses(true);
    setGalat(null);
    try {
      const res = await fetch("/api/guru/bank-soal/butir/urutkan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idPaket: detail.paket.idPaket,
          urutanIds: salinan.map((b) => b.idButir),
        }),
      });
      if (res.ok) {
        await segarkanDetail();
      } else {
        const isi = await res.json().catch(() => null);
        setGalat(
          String(
            isi?.message ?? isi?.error ?? "Gagal mengubah urutan butir soal.",
          ),
        );
      }
    } catch (error) {
      console.error("[web-public] gagal mengurutkan butir:", error);
      setGalat("Gagal menghubungi server saat mengubah urutan butir.");
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  async function jalankanHapusButir() {
    if (!konfirmasiHapus || isSubmittingRef.current || modeBacaSaja) return;
    isSubmittingRef.current = true;
    setMemproses(true);
    setGalat(null);
    try {
      const res = await fetch(
        `/api/guru/bank-soal/butir/${encodeURIComponent(konfirmasiHapus.idButir)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setKonfirmasiHapus(null);
        await segarkanDetail();
      } else {
        const isi = await res.json().catch(() => null);
        setGalat(
          String(isi?.message ?? isi?.error ?? "Gagal menghapus butir soal."),
        );
        setKonfirmasiHapus(null);
      }
    } catch (error) {
      console.error("[web-public] gagal menghapus butir:", error);
      setGalat("Gagal menghubungi server saat menghapus butir.");
      setKonfirmasiHapus(null);
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  async function jalankanEksporWord(sertakanKunci: boolean) {
    if (isSubmittingRef.current || detail.butir.length === 0) return;
    isSubmittingRef.current = true;
    setMengeksporWord(true);
    setGalat(null);
    setPesanSukses(null);

    try {
      const idGambarUnik = new Set<string>();
      for (const b of detail.butir) {
        if (b.idGambarSoal) idGambarUnik.add(b.idGambarSoal);
        if (b.opsi) {
          for (const o of b.opsi) {
            if (o.idGambar) idGambarUnik.add(o.idGambar);
          }
        }
      }

      const gambarMap = new Map<string, GambarEksporDocx>();
      const daftarId = Array.from(idGambarUnik);
      let gambarGagal = 0;

      for (let i = 0; i < daftarId.length; i += 4) {
        const batch = daftarId.slice(i, i + 4);
        await Promise.all(
          batch.map(async (idGambar) => {
            try {
              const res = await fetch(
                `/api/ujian/gambar/${encodeURIComponent(idGambar)}`,
                { cache: "force-cache" },
              );
              if (!res.ok) {
                gambarGagal++;
                return;
              }
              const ct = (res.headers.get("content-type") ?? "").toLowerCase();
              const bytes = new Uint8Array(await res.arrayBuffer());
              if (ct.includes("webp")) {
                const png = await konversiWebpKePng(bytes);
                if (png) {
                  gambarMap.set(idGambar, {
                    bytes: png,
                    mimeType: "image/png",
                  });
                } else {
                  gambarMap.set(idGambar, { bytes, mimeType: "image/webp" });
                }
              } else if (ct.includes("jpeg") || ct.includes("jpg")) {
                gambarMap.set(idGambar, { bytes, mimeType: "image/jpeg" });
              } else {
                gambarMap.set(idGambar, { bytes, mimeType: "image/png" });
              }
            } catch {
              gambarGagal++;
            }
          }),
        );
      }

      const bytesDocx = bangunDokumenPaketDocx(detail, {
        sertakanKunci,
        sertakanPembahasan: sertakanKunci,
        gambarMap,
        namaSekolah,
      });
      const salinan = new Uint8Array(bytesDocx.byteLength);
      salinan.set(bytesDocx);
      const blob = new Blob([salinan], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = namaBerkasPaketDocx(detail.paket, sertakanKunci);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setModalEksporTerbuka(false);
      setPesanSukses(
        gambarGagal > 0
          ? `Berkas Word (.docx) berhasil diunduh (${gambarGagal} gambar tidak dapat dimuat).`
          : `Berkas Word (.docx) ${sertakanKunci ? "versi Guru (dengan kunci)" : "versi Naskah Soal"} berhasil diunduh.`,
      );
    } catch (error) {
      console.error("[web-public] gagal ekspor Word:", error);
      setGalat("Gagal membuat berkas Microsoft Word (.docx).");
    } finally {
      isSubmittingRef.current = false;
      setMengeksporWord(false);
    }
  }

  const { paket, butir } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/guru/bank-soal"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Daftar Paket</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={modeBacaSaja || memproses}
            onClick={bukaDialogInfo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Ubah Info Paket</span>
          </button>

          <button
            type="button"
            disabled={butir.length === 0 || memproses || mengeksporWord}
            onClick={() => {
              setPesanSukses(null);
              setModalEksporTerbuka(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5 text-primary" />
            <span>Ekspor Word</span>
          </button>

          <button
            type="button"
            disabled={modeBacaSaja || memproses}
            onClick={() => {
              setPesanSukses(null);
              setModalImporTerbuka(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5 text-primary" />
            <span>Impor Word / Tempel Massal</span>
          </button>

          <button
            type="button"
            disabled={modeBacaSaja || memproses}
            onClick={() => setModeEditor({ jenis: "tambah" })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Butir Soal</span>
          </button>
        </div>
      </div>

      {pesanSukses ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-xs font-medium text-accent">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{pesanSukses}</span>
          </span>
          <button
            type="button"
            onClick={() => setPesanSukses(null)}
            className="underline hover:no-underline"
          >
            Tutup
          </button>
        </div>
      ) : null}

      {galat ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive"
        >
          {galat}
        </div>
      ) : null}

      {/* Ringkasan Paket */}
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
            {paket.kodeMapel ? `${paket.kodeMapel} · ` : ""}
            {paket.namaMapel}
          </span>
          {paket.tingkat !== null ? (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
              Kelas {paket.tingkat}
            </span>
          ) : null}
          {paket.isArsip ? (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Arsip
            </span>
          ) : null}
        </div>

        <h1 className="mt-2 text-2xl font-bold text-foreground">
          {paket.judul}
        </h1>
        {paket.deskripsi ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {paket.deskripsi}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>
            <strong className="text-foreground">{paket.jumlahButir}</strong>{" "}
            butir soal
          </span>
          <span>
            Total bobot:{" "}
            <strong className="text-foreground">{paket.totalBobot}</strong> poin
            (dikonversi ke skala 100 saat ujian)
          </span>
          <span>PG: {paket.jumlahPg}</span>
          <span>Isian Angka: {paket.jumlahIsianAngka}</span>
          <span>Isian Singkat: {paket.jumlahIsianSingkat}</span>
          <span>Uraian: {paket.jumlahUraian}</span>
        </div>
      </section>

      {modeBacaSaja ? (
        <div className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          Portal sedang berada dalam mode baca-saja. Pengeditan soal
          dinonaktifkan sementara.
        </div>
      ) : null}

      {/* Editor Butir Soal (Tambah / Ubah / Duplikat) */}
      {modeEditor && !modeBacaSaja ? (
        <EditorButirSoal
          key={
            modeEditor.jenis === "tambah"
              ? "tambah"
              : `${modeEditor.jenis}-${modeEditor.butir.idButir}`
          }
          idPaket={paket.idPaket}
          mode={modeEditor}
          totalBobotSaatIni={paket.totalBobot}
          onBatal={() => setModeEditor(null)}
          onTersimpan={async () => {
            setModeEditor(null);
            await segarkanDetail();
          }}
        />
      ) : null}

      {/* Daftar Butir Soal */}
      {butir.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <h2 className="text-base font-semibold text-foreground">
            Paket Soal Masih Kosong
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Klik &ldquo;Tambah Butir Soal&rdquo; atau impor langsung puluhan
            soal sekaligus dari Microsoft Word.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              disabled={modeBacaSaja || memproses}
              onClick={() => {
                setPesanSukses(null);
                setModalImporTerbuka(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5 text-primary" />
              <span>Impor Word / Tempel Massal</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {butir.map((item, idx) => {
            const skorSkala100 =
              paket.totalBobot > 0
                ? Math.round((item.bobotPoin / paket.totalBobot) * 1000) / 10
                : 0;
            return (
              <article
                key={item.idButir}
                className="rounded-2xl border border-border bg-card p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-primary px-2 text-xs font-bold text-primary-foreground">
                      {item.urutan}
                    </span>
                    <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                      {LABEL_TIPE_BUTIR[item.tipe]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Bobot {item.bobotPoin} ({skorSkala100}% dari 100)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={modeBacaSaja || memproses || idx === 0}
                      onClick={() => geserUrutan(idx, -1)}
                      title="Naikkan urutan"
                      aria-label={`Naikkan urutan soal ${item.urutan}`}
                      className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={
                        modeBacaSaja || memproses || idx === butir.length - 1
                      }
                      onClick={() => geserUrutan(idx, 1)}
                      title="Turunkan urutan"
                      aria-label={`Turunkan urutan soal ${item.urutan}`}
                      className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPratinjauButir(item)}
                      title="Pratinjau di layar ponsel siswa"
                      aria-label={`Pratinjau soal ${item.urutan}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      <Smartphone className="h-3.5 w-3.5 text-primary" />
                      <span className="hidden sm:inline">Pratinjau</span>
                    </button>
                    <button
                      type="button"
                      disabled={modeBacaSaja || memproses}
                      onClick={() =>
                        setModeEditor({ jenis: "duplikat", butir: item })
                      }
                      title="Duplikat & ubah angka"
                      aria-label={`Duplikat soal ${item.urutan}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Duplikat</span>
                    </button>
                    <button
                      type="button"
                      disabled={modeBacaSaja || memproses}
                      onClick={() =>
                        setModeEditor({ jenis: "ubah", butir: item })
                      }
                      title="Ubah soal"
                      aria-label={`Ubah soal ${item.urutan}`}
                      className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={modeBacaSaja || memproses}
                      onClick={() => setKonfirmasiHapus(item)}
                      title="Hapus soal"
                      aria-label={`Hapus soal ${item.urutan}`}
                      className="rounded-lg border border-border p-1.5 text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-3">
                  <TeksSoal teks={item.pertanyaanTeks} className="text-sm" />

                  {item.idGambarSoal ? (
                    <div className="overflow-hidden rounded-xl border border-border bg-muted/20 p-2">
                      {/* biome-ignore lint/performance/noImgElement: gambar soal dari database cloud, dilayani rute terautentikasi */}
                      <img
                        src={`/api/ujian/gambar/${item.idGambarSoal}`}
                        alt={`Gambar soal ${item.urutan}`}
                        className="max-h-56 w-auto rounded-lg object-contain"
                      />
                    </div>
                  ) : null}

                  {item.idVideoSoal ? (
                    <PemutarVideoSoal
                      idVideo={item.idVideoSoal}
                      label={`Video soal ${item.urutan}`}
                      compact
                    />
                  ) : null}

                  {item.tipe === "pg" && item.opsi ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {item.opsi.map((opsi) => {
                        const benar =
                          (item.kunci as KunciPg).jawaban === opsi.kunci;
                        return (
                          <div
                            key={opsi.kunci}
                            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                              benar
                                ? "border-accent/50 bg-accent/10 text-foreground"
                                : "border-border bg-background text-foreground"
                            }`}
                          >
                            <span className="font-bold">{opsi.kunci}.</span>
                            <div className="min-w-0 flex-1 space-y-1">
                              {opsi.teks ? <TeksSoal teks={opsi.teks} /> : null}
                              {opsi.idGambar ? (
                                // biome-ignore lint/performance/noImgElement: gambar soal dari database cloud, dilayani rute terautentikasi
                                <img
                                  src={`/api/ujian/gambar/${opsi.idGambar}`}
                                  alt={`Opsi ${opsi.kunci}`}
                                  className="max-h-20 rounded object-contain"
                                />
                              ) : null}
                            </div>
                            {benar ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {item.tipe === "isian_angka" ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
                      <span className="font-semibold text-accent">
                        Kunci: {(item.kunci as KunciIsianAngka).nilai}
                        {(item.kunci as KunciIsianAngka).satuan
                          ? ` ${(item.kunci as KunciIsianAngka).satuan}`
                          : ""}
                      </span>
                      <span className="text-muted-foreground">
                        · Toleransi ±{(item.kunci as KunciIsianAngka).toleransi}
                      </span>
                      <span className="text-muted-foreground">
                        ·{" "}
                        {(item.kunci as KunciIsianAngka).izinkanPecahan
                          ? "Pecahan diizinkan"
                          : "Desimal/bulat saja"}
                      </span>
                    </div>
                  ) : null}

                  {item.tipe === "isian_singkat" ? (
                    <div className="rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
                      <span className="font-semibold text-accent">
                        Kunci diterima:{" "}
                      </span>
                      <span className="text-foreground">
                        {(item.kunci as KunciIsianSingkat).jawabanBenar.join(
                          " | ",
                        )}
                      </span>
                    </div>
                  ) : null}

                  {item.tipe === "uraian" ? (
                    <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      <span>
                        Uraian{" "}
                        {item.izinkanFotoJawaban
                          ? "· Siswa dapat unggah foto cara hitung"
                          : "· Jawaban teks saja"}
                      </span>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PratinjauButirSiswa
        key={pratinjauButir?.idButir ?? "kosong"}
        butir={pratinjauButir}
        open={Boolean(pratinjauButir)}
        onOpenChange={(open) => {
          if (!open) setPratinjauButir(null);
        }}
      />

      {/* Modal Ubah Info Paket */}
      <Dialog open={dialogInfoTerbuka} onOpenChange={setDialogInfoTerbuka}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah Informasi Paket Soal</DialogTitle>
            <DialogDescription>
              Perbarui judul, mata pelajaran, tingkat, atau catatan paket soal.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={simpanInfoPaket} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-edit-mapel`}
                className="block text-sm font-medium text-foreground"
              >
                Mata Pelajaran
              </label>
              <select
                id={`${id}-edit-mapel`}
                required
                value={idMapel}
                onChange={(e) => setIdMapel(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              >
                {mapelList.map((m) => (
                  <option key={m.idMapel} value={m.idMapel}>
                    {m.kodeMapel ? `${m.kodeMapel} — ` : ""}
                    {m.namaMapel}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-edit-judul`}
                className="block text-sm font-medium text-foreground"
              >
                Judul Paket
              </label>
              <input
                id={`${id}-edit-judul`}
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-edit-tingkat`}
                className="block text-sm font-medium text-foreground"
              >
                Tingkat Kelas (Opsional)
              </label>
              <input
                id={`${id}-edit-tingkat`}
                type="number"
                min={1}
                max={12}
                value={tingkat}
                onChange={(e) => setTingkat(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-edit-deskripsi`}
                className="block text-sm font-medium text-foreground"
              >
                Deskripsi (Opsional)
              </label>
              <textarea
                id={`${id}-edit-deskripsi`}
                rows={3}
                maxLength={1000}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground"
              />
            </div>

            {galatDialogInfo ? (
              <p className="text-sm text-destructive" role="alert">
                {galatDialogInfo}
              </p>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={memproses}
                onClick={() => setDialogInfoTerbuka(false)}
                className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={memproses}
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
              >
                {memproses ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Hapus Butir */}
      <Dialog
        open={Boolean(konfirmasiHapus)}
        onOpenChange={(open) => {
          if (!open) setKonfirmasiHapus(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Butir Soal?</DialogTitle>
            <DialogDescription>
              Soal nomor {konfirmasiHapus?.urutan} akan dihapus permanen dan
              nomor soal setelahnya akan otomatis dirapikan ulang.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={memproses}
              onClick={() => setKonfirmasiHapus(null)}
              className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={memproses}
              onClick={jalankanHapusButir}
              className="rounded-xl bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground hover:opacity-95 disabled:opacity-50"
            >
              {memproses ? "Menghapus..." : "Ya, Hapus Soal"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Modal Ekspor Word (.docx) */}
      <Dialog
        open={modalEksporTerbuka}
        onOpenChange={(open) => {
          if (!mengeksporWord) setModalEksporTerbuka(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ekspor Paket ke Word (.docx)</DialogTitle>
            <DialogDescription>
              Pilih versi dokumen Word yang ingin diunduh untuk {butir.length}{" "}
              butir soal pada paket ini.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <button
              type="button"
              disabled={mengeksporWord}
              onClick={() => jalankanEksporWord(false)}
              className="flex flex-col items-start gap-1 rounded-xl border border-border bg-background p-3.5 text-left transition hover:border-primary/50 hover:bg-muted/60 disabled:opacity-50"
            >
              <span className="text-sm font-semibold text-foreground">
                Naskah Soal Siswa
              </span>
              <span className="text-xs text-muted-foreground">
                Tanpa kunci jawaban dan pembahasan. Siap dicetak atau dibagikan
                ke siswa, lengkap dengan gambar dan ruang jawab isian/uraian.
              </span>
            </button>
            <button
              type="button"
              disabled={mengeksporWord}
              onClick={() => jalankanEksporWord(true)}
              className="flex flex-col items-start gap-1 rounded-xl border border-border bg-background p-3.5 text-left transition hover:border-primary/50 hover:bg-muted/60 disabled:opacity-50"
            >
              <span className="text-sm font-semibold text-foreground">
                Naskah Guru (+ Kunci &amp; Pembahasan)
              </span>
              <span className="text-xs text-muted-foreground">
                Menyertakan kunci jawaban di akhir dokumen, bobot, dan
                pembahasan. Kompatibel untuk diimpor balik ke Bank Soal.
              </span>
            </button>
          </div>
          {mengeksporWord ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Menyusun dokumen Word dan menyematkan gambar...
            </p>
          ) : null}
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={mengeksporWord}
              onClick={() => setModalEksporTerbuka(false)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              Tutup
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <ModalImporSoal
        open={modalImporTerbuka}
        onOpenChange={setModalImporTerbuka}
        idPaket={paket.idPaket}
        jumlahButirSaatIni={butir.length}
        totalBobotSaatIni={paket.totalBobot}
        onBerhasil={async (jumlah) => {
          setModalImporTerbuka(false);
          setPesanSukses(
            `Berhasil mengimpor ${jumlah} butir soal ke paket ini.`,
          );
          await segarkanDetail();
        }}
      />
    </div>
  );
}
