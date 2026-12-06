"use client";

import {
  Archive,
  ArchiveRestore,
  BookOpen,
  FilePlus2,
  FolderOpen,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  MapelGuruItem,
  PaketUjianRingkas,
} from "@/lib/services/ujian-bank-soal";

export function DaftarPaketSoal({
  mapelList,
  paketAwal,
  modeBacaSaja,
}: {
  mapelList: MapelGuruItem[];
  paketAwal: PaketUjianRingkas[];
  modeBacaSaja: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const isSubmittingRef = useRef(false);

  const [paketList, setPaketList] = useState<PaketUjianRingkas[]>(paketAwal);
  const [filterMapel, setFilterMapel] = useState("");
  const [cari, setCari] = useState("");
  const [tampilkanArsip, setTampilkanArsip] = useState(false);

  const [dialogFormTerbuka, setDialogFormTerbuka] = useState(false);
  const [modeEdit, setModeEdit] = useState<PaketUjianRingkas | null>(null);
  const [idMapel, setIdMapel] = useState(mapelList[0]?.idMapel ?? "");
  const [judul, setJudul] = useState("");
  const [tingkat, setTingkat] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [memproses, setMemproses] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const [konfirmasiHapus, setKonfirmasiHapus] =
    useState<PaketUjianRingkas | null>(null);

  const paketTersaring = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return paketList.filter((item) => {
      if (!tampilkanArsip && item.isArsip) return false;
      if (filterMapel && item.idMapel !== filterMapel) return false;
      if (q) {
        const cocokJudul = item.judul.toLowerCase().includes(q);
        const cocokMapel = item.namaMapel.toLowerCase().includes(q);
        if (!cocokJudul && !cocokMapel) return false;
      }
      return true;
    });
  }, [paketList, tampilkanArsip, filterMapel, cari]);

  async function segarkanDaftar() {
    const res = await fetch("/api/guru/bank-soal/paket?arsip=1", {
      cache: "no-store",
    });
    if (res.ok) {
      const isi = await res.json();
      if (Array.isArray(isi?.paket)) {
        setPaketList(isi.paket);
      }
    }
  }

  function bukaBuatBaru() {
    setModeEdit(null);
    setIdMapel(filterMapel || mapelList[0]?.idMapel || "");
    setJudul("");
    setTingkat("");
    setDeskripsi("");
    setGalat(null);
    setDialogFormTerbuka(true);
  }

  function bukaEditPaket(paket: PaketUjianRingkas) {
    setModeEdit(paket);
    setIdMapel(paket.idMapel);
    setJudul(paket.judul);
    setTingkat(paket.tingkat !== null ? String(paket.tingkat) : "");
    setDeskripsi(paket.deskripsi ?? "");
    setGalat(null);
    setDialogFormTerbuka(true);
  }

  async function simpanPaket(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current || modeBacaSaja) return;
    isSubmittingRef.current = true;
    setMemproses(true);
    setGalat(null);

    try {
      const tingkatNum = tingkat.trim() ? Number(tingkat.trim()) : null;
      const payload = {
        idMapel,
        judul: judul.trim(),
        tingkat: tingkatNum,
        deskripsi: deskripsi.trim() || null,
      };

      const url = modeEdit
        ? `/api/guru/bank-soal/paket/${encodeURIComponent(modeEdit.idPaket)}`
        : "/api/guru/bank-soal/paket";
      const method = modeEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menyimpan paket soal."));
        return;
      }

      setDialogFormTerbuka(false);
      await segarkanDaftar();
      if (!modeEdit && isi?.idPaket) {
        router.push(`/guru/bank-soal/${isi.idPaket}`);
      }
    } catch (error) {
      console.error("[web-public] simpan paket soal gagal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  async function toggleArsip(paket: PaketUjianRingkas) {
    if (isSubmittingRef.current || modeBacaSaja) return;
    isSubmittingRef.current = true;
    setMemproses(true);
    try {
      const res = await fetch(
        `/api/guru/bank-soal/paket/${encodeURIComponent(paket.idPaket)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ isArsip: !paket.isArsip }),
        },
      );
      if (res.ok) {
        await segarkanDaftar();
      }
    } catch (error) {
      console.error("[web-public] arsip paket soal gagal:", error);
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  async function jalankanHapusPaket() {
    if (!konfirmasiHapus || isSubmittingRef.current || modeBacaSaja) return;
    isSubmittingRef.current = true;
    setMemproses(true);
    try {
      const res = await fetch(
        `/api/guru/bank-soal/paket/${encodeURIComponent(konfirmasiHapus.idPaket)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setKonfirmasiHapus(null);
        await segarkanDaftar();
      }
    } catch (error) {
      console.error("[web-public] hapus paket soal gagal:", error);
    } finally {
      isSubmittingRef.current = false;
      setMemproses(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Bank Soal</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Susun paket soal per mata pelajaran yang Anda ampu beserta rumus
            Matematika/IPA dan gambar soal.
          </p>
        </div>

        <button
          type="button"
          disabled={modeBacaSaja || mapelList.length === 0}
          onClick={bukaBuatBaru}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
        >
          <FilePlus2 className="h-4 w-4" />
          <span>Buat Paket Soal</span>
        </button>
      </div>

      {modeBacaSaja ? (
        <div className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          Portal sedang berada dalam mode baca-saja. Anda dapat melihat daftar
          soal, tetapi pembuatan dan pengubahan soal dinonaktifkan sementara.
        </div>
      ) : null}

      {mapelList.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 text-base font-semibold text-foreground">
            Belum Ada Penugasan Mata Pelajaran
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Bank soal hanya dapat dibuat untuk mata pelajaran yang ditugaskan
            kepada Anda di menu Akademik. Hubungi operator akademik sekolah.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id={`${id}-cari`}
                type="text"
                aria-label="Cari judul paket soal"
                value={cari}
                onChange={(e) => setCari(e.target.value)}
                placeholder="Cari judul paket atau mapel..."
                className="h-10 w-full rounded-xl border border-border bg-background pr-3 pl-9 text-sm text-foreground"
              />
            </div>

            <select
              id={`${id}-filter-mapel`}
              aria-label="Filter mata pelajaran"
              value={filterMapel}
              onChange={(e) => setFilterMapel(e.target.value)}
              className="h-10 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              <option value="">Semua Mata Pelajaran</option>
              {mapelList.map((m) => (
                <option key={m.idMapel} value={m.idMapel}>
                  {m.kodeMapel ? `${m.kodeMapel} — ` : ""}
                  {m.namaMapel}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={tampilkanArsip}
                onChange={(e) => setTampilkanArsip(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>Tampilkan arsip</span>
            </label>
          </div>

          {paketTersaring.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
              <FolderOpen className="mx-auto h-8 w-8 text-muted-foreground" />
              <h2 className="mt-3 text-base font-semibold text-foreground">
                Belum Ada Paket Soal
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Klik tombol &ldquo;Buat Paket Soal&rdquo; untuk mulai menyusun
                butir soal PG, Isian Angka, Isian Singkat, atau Uraian.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {paketTersaring.map((paket) => (
                <div
                  key={paket.idPaket}
                  className={`flex flex-col justify-between rounded-2xl border bg-card p-5 transition ${
                    paket.isArsip
                      ? "border-border/70 opacity-75"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                        {paket.kodeMapel ? `${paket.kodeMapel} · ` : ""}
                        {paket.namaMapel}
                      </span>
                      <div className="flex items-center gap-1.5">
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
                    </div>

                    <h2 className="mt-2.5 text-lg font-semibold text-foreground">
                      <Link
                        href={`/guru/bank-soal/${paket.idPaket}`}
                        className="hover:text-primary"
                      >
                        {paket.judul}
                      </Link>
                    </h2>

                    {paket.deskripsi ? (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {paket.deskripsi}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {paket.jumlahButir} butir
                      </span>
                      <span>·</span>
                      <span>Total bobot {paket.totalBobot}</span>
                      {paket.jumlahPg > 0 ? (
                        <span>· {paket.jumlahPg} PG</span>
                      ) : null}
                      {paket.jumlahIsianAngka > 0 ? (
                        <span>· {paket.jumlahIsianAngka} Angka</span>
                      ) : null}
                      {paket.jumlahIsianSingkat > 0 ? (
                        <span>· {paket.jumlahIsianSingkat} Singkat</span>
                      ) : null}
                      {paket.jumlahUraian > 0 ? (
                        <span>· {paket.jumlahUraian} Uraian</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <Link
                      href={`/guru/bank-soal/${paket.idPaket}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-95"
                    >
                      <span>Kelola Butir Soal</span>
                    </Link>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={modeBacaSaja || memproses}
                        onClick={() => bukaEditPaket(paket)}
                        title="Ubah info paket"
                        aria-label={`Ubah info paket ${paket.judul}`}
                        className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={modeBacaSaja || memproses}
                        onClick={() => toggleArsip(paket)}
                        title={
                          paket.isArsip ? "Pulihkan dari arsip" : "Arsipkan"
                        }
                        aria-label={
                          paket.isArsip
                            ? `Pulihkan paket ${paket.judul}`
                            : `Arsipkan paket ${paket.judul}`
                        }
                        className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        {paket.isArsip ? (
                          <ArchiveRestore className="h-3.5 w-3.5" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={modeBacaSaja || memproses}
                        onClick={() => setKonfirmasiHapus(paket)}
                        title="Hapus paket"
                        aria-label={`Hapus paket ${paket.judul}`}
                        className="rounded-lg border border-border p-2 text-destructive hover:bg-destructive/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modal Buat / Ubah Paket Soal */}
      <Dialog open={dialogFormTerbuka} onOpenChange={setDialogFormTerbuka}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {modeEdit ? "Ubah Paket Soal" : "Buat Paket Soal Baru"}
            </DialogTitle>
            <DialogDescription>
              Paket soal dapat dipakai lintas rombel paralel dan tahun ajaran.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={simpanPaket} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-form-mapel`}
                className="block text-sm font-medium text-foreground"
              >
                Mata Pelajaran
              </label>
              <select
                id={`${id}-form-mapel`}
                required
                value={idMapel}
                onChange={(e) => setIdMapel(e.target.value)}
                disabled={memproses}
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
                htmlFor={`${id}-form-judul`}
                className="block text-sm font-medium text-foreground"
              >
                Judul Paket Soal
              </label>
              <input
                id={`${id}-form-judul`}
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                disabled={memproses}
                placeholder="misal: Ulangan Harian 1 — Operasi Pecahan"
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-form-tingkat`}
                className="block text-sm font-medium text-foreground"
              >
                Tingkat Kelas (Opsional)
              </label>
              <input
                id={`${id}-form-tingkat`}
                type="number"
                min={1}
                max={12}
                value={tingkat}
                onChange={(e) => setTingkat(e.target.value)}
                disabled={memproses}
                placeholder="misal: 7"
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-form-deskripsi`}
                className="block text-sm font-medium text-foreground"
              >
                Deskripsi / Topik (Opsional)
              </label>
              <textarea
                id={`${id}-form-deskripsi`}
                rows={3}
                maxLength={1000}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                disabled={memproses}
                placeholder="Catatan singkat materi yang diujikan..."
                className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground"
              />
            </div>

            {galat ? (
              <p className="text-sm text-destructive" role="alert">
                {galat}
              </p>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={memproses}
                onClick={() => setDialogFormTerbuka(false)}
                className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={memproses}
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
              >
                {memproses
                  ? "Menyimpan..."
                  : modeEdit
                    ? "Simpan Perubahan"
                    : "Buat & Isi Soal"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Hapus Paket */}
      <Dialog
        open={Boolean(konfirmasiHapus)}
        onOpenChange={(open) => {
          if (!open) setKonfirmasiHapus(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Paket Soal?</DialogTitle>
            <DialogDescription>
              Paket <strong>{konfirmasiHapus?.judul}</strong> beserta seluruh{" "}
              {konfirmasiHapus?.jumlahButir ?? 0} butir soal di dalamnya akan
              dihapus permanen. Tindakan ini tidak dapat dibatalkan.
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
              onClick={jalankanHapusPaket}
              className="rounded-xl bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground hover:opacity-95 disabled:opacity-50"
            >
              {memproses ? "Menghapus..." : "Ya, Hapus Paket"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
