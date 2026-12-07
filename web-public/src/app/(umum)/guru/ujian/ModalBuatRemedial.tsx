"use client";

import { useId, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PaketUjianRingkas } from "@/lib/services/ujian-bank-soal";
import type { JadwalUjianRingkas } from "@/lib/services/ujian-jadwal";
import {
  hariIniWibIso,
  KEBIJAKAN_REMEDIAL,
  type KebijakanRemedial,
  type KonfigurasiKeamananUjian,
  LABEL_KEBIJAKAN_REMEDIAL,
  LABEL_MODE_HASIL_UJIAN,
  MODE_HASIL_UJIAN,
  type ModeHasilUjian,
  PRESET_KEAMANAN_BAWAAN_FORM,
} from "@/lib/validations/ujian-pelaksanaan";
import { BagianKeamananJadwal } from "./BagianKeamananJadwal";

export function ModalBuatRemedial({
  jadwalInduk,
  open,
  onOpenChange,
  paketList,
  onBerhasil,
}: {
  jadwalInduk: JadwalUjianRingkas | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paketList: PaketUjianRingkas[];
  onBerhasil: () => Promise<void> | void;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const paketSeMapel = useMemo(() => {
    if (!jadwalInduk) return [];
    return paketList.filter(
      (p) =>
        !p.isArsip && p.jumlahButir > 0 && p.idMapel === jadwalInduk.idMapel,
    );
  }, [paketList, jadwalInduk]);

  const hariIni = useMemo(() => hariIniWibIso(), []);
  const [idPaket, setIdPaket] = useState("");
  const [kebijakanRemedial, setKebijakanRemedial] =
    useState<KebijakanRemedial>("maks_kkm");
  const [namaPenilaian, setNamaPenilaian] = useState("");
  const [mulaiWib, setMulaiWib] = useState(`${hariIni}T08:00`);
  const [selesaiWib, setSelesaiWib] = useState(`${hariIni}T12:00`);
  const [durasiMenit, setDurasiMenit] = useState("45");
  const [acakSoal, setAcakSoal] = useState(true);
  const [acakOpsi, setAcakOpsi] = useState(true);
  const [pakaiToken, setPakaiToken] = useState(false);
  const [modeHasil, setModeHasil] = useState<ModeHasilUjian>("skor_saja");
  const [terbitkanLangsung, setTerbitkanLangsung] = useState(true);
  const [keamanan, setKeamanan] = useState<KonfigurasiKeamananUjian>(() =>
    jadwalInduk
      ? {
          modeKeamanan: jadwalInduk.modeKeamanan,
          batasPelanggaran: jadwalInduk.batasPelanggaran,
          aksiPelanggaran: jadwalInduk.aksiPelanggaran,
          wajibFullscreen: jadwalInduk.wajibFullscreen,
          kunciPerangkat: jadwalInduk.kunciPerangkat,
          blokirSalinTempel: jadwalInduk.blokirSalinTempel,
          watermarkLayar: jadwalInduk.watermarkLayar,
        }
      : { ...PRESET_KEAMANAN_BAWAAN_FORM },
  );
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  if (!jadwalInduk) return null;

  const idPaketEfektif = paketSeMapel.some((p) => p.idPaket === idPaket)
    ? idPaket
    : (paketSeMapel[0]?.idPaket ?? "");

  function tutupDanReset(buka: boolean) {
    if (!buka) {
      setIdPaket("");
      setKebijakanRemedial("maks_kkm");
      setNamaPenilaian("");
      setDurasiMenit("45");
      setAcakSoal(true);
      setAcakOpsi(true);
      setPakaiToken(false);
      setModeHasil("skor_saja");
      setTerbitkanLangsung(true);
      setGalat(null);
    }
    onOpenChange(buka);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!jadwalInduk || isSubmittingRef.current) return;
    if (!idPaketEfektif) {
      setGalat("Pilih paket soal remedial terlebih dahulu.");
      return;
    }

    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);

    try {
      const res = await fetch("/api/guru/ujian", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idJadwalInduk: jadwalInduk.idJadwal,
          idPaket: idPaketEfektif,
          kebijakanRemedial,
          namaPenilaian:
            namaPenilaian.trim() || `Remedial: ${jadwalInduk.namaPenilaian}`,
          mulaiWib,
          selesaiWib,
          durasiMenit: Number(durasiMenit) || 45,
          acakSoal,
          acakOpsi,
          pakaiToken,
          modeHasil,
          terbitkanLangsung,
          ...keamanan,
        }),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal membuat sesi remedial."));
        return;
      }
      tutupDanReset(false);
      await onBerhasil();
    } catch (error) {
      console.error("[web-public] gagal buat remedial:", error);
      setGalat("Gagal menghubungi server. Coba lagi sesaat.");
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={tutupDanReset}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Buat Sesi Remedial</DialogTitle>
          <DialogDescription>
            Hanya siswa di {jadwalInduk.namaRombel} yang belum mencapai KKTP (
            {jadwalInduk.kkm}) pada <strong>{jadwalInduk.namaPenilaian}</strong>{" "}
            yang dapat mengikuti sesi remedial ini.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-3 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-paket-rem`}
              className="text-xs font-semibold text-foreground"
            >
              Paket Soal Remedial ({jadwalInduk.namaMapel})
            </label>
            <select
              id={`${id}-paket-rem`}
              value={idPaketEfektif}
              onChange={(e) => setIdPaket(e.target.value)}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              {paketSeMapel.map((pkt) => (
                <option key={pkt.idPaket} value={pkt.idPaket}>
                  {pkt.judul} ({pkt.jumlahButir} butir)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-kebijakan`}
              className="text-xs font-semibold text-foreground"
            >
              Kebijakan Penggabungan Nilai ke Buku Nilai
            </label>
            <select
              id={`${id}-kebijakan`}
              value={kebijakanRemedial}
              onChange={(e) =>
                setKebijakanRemedial(e.target.value as KebijakanRemedial)
              }
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              {KEBIJAKAN_REMEDIAL.map((k) => (
                <option key={k} value={k}>
                  {LABEL_KEBIJAKAN_REMEDIAL[k]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-nama-rem`}
              className="text-xs font-semibold text-foreground"
            >
              Judul Sesi Remedial
            </label>
            <input
              id={`${id}-nama-rem`}
              type="text"
              value={namaPenilaian}
              onChange={(e) => setNamaPenilaian(e.target.value)}
              placeholder={`Remedial: ${jadwalInduk.namaPenilaian}`}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-mulai-rem`}
                className="text-xs font-semibold text-foreground"
              >
                Mulai (WIB)
              </label>
              <input
                id={`${id}-mulai-rem`}
                type="datetime-local"
                required
                value={mulaiWib}
                onChange={(e) => setMulaiWib(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-selesai-rem`}
                className="text-xs font-semibold text-foreground"
              >
                Selesai (WIB)
              </label>
              <input
                id={`${id}-selesai-rem`}
                type="datetime-local"
                required
                value={selesaiWib}
                onChange={(e) => setSelesaiWib(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-durasi-rem`}
                className="text-xs font-semibold text-foreground"
              >
                Durasi (Menit)
              </label>
              <input
                id={`${id}-durasi-rem`}
                type="number"
                min={1}
                max={600}
                required
                value={durasiMenit}
                onChange={(e) => setDurasiMenit(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-mode-rem`}
              className="text-xs font-semibold text-foreground"
            >
              Kebijakan Tampilan Hasil
            </label>
            <select
              id={`${id}-mode-rem`}
              value={modeHasil}
              onChange={(e) => setModeHasil(e.target.value as ModeHasilUjian)}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              {MODE_HASIL_UJIAN.map((m) => (
                <option key={m} value={m}>
                  {LABEL_MODE_HASIL_UJIAN[m]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={acakSoal}
                onChange={(e) => setAcakSoal(e.target.checked)}
              />
              <span>Acak urutan soal</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={acakOpsi}
                onChange={(e) => setAcakOpsi(e.target.checked)}
              />
              <span>Acak opsi A–E</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={pakaiToken}
                onChange={(e) => setPakaiToken(e.target.checked)}
              />
              <span>Gunakan Token Ruang</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-primary">
              <input
                type="checkbox"
                checked={terbitkanLangsung}
                onChange={(e) => setTerbitkanLangsung(e.target.checked)}
              />
              <span>Terbitkan langsung</span>
            </label>
          </div>

          <BagianKeamananJadwal
            nilai={keamanan}
            onChange={setKeamanan}
            idPrefix={`${id}-remedial`}
          />

          {galat ? (
            <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {galat}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={menyimpan}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {menyimpan ? "Menyimpan..." : "Buat Sesi Remedial"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
