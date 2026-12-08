"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
import {
  hariIniWibIso,
  type KonfigurasiKeamananUjian,
  LABEL_MODE_HASIL_UJIAN,
  MODE_HASIL_UJIAN,
  type ModeHasilUjian,
  PRESET_KEAMANAN_BAWAAN_FORM,
} from "@/lib/validations/ujian-pelaksanaan";
import { BagianKeamananJadwal } from "./BagianKeamananJadwal";

export function ModalBuatJadwal({
  open,
  onOpenChange,
  paketList,
  penugasanAktif,
  jenisNilai,
  onBerhasil,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paketList: PaketUjianRingkas[];
  penugasanAktif: PenugasanGuruItem[];
  jenisNilai: JenisNilaiAktif[];
  onBerhasil: () => Promise<void> | void;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const paketSiap = useMemo(
    () => paketList.filter((p) => !p.isArsip && p.jumlahButir > 0),
    [paketList],
  );

  const paketAwal = paketSiap[0] ?? null;
  const kkmAwal = paketAwal
    ? (penugasanAktif.find((t) => t.idMapel === paketAwal.idMapel)?.kkm ?? 75)
    : 75;

  const hariIni = useMemo(() => hariIniWibIso(), []);
  const [idPaket, setIdPaket] = useState<string>(paketAwal?.idPaket ?? "");
  const [rombelIds, setRombelIds] = useState<string[]>([]);
  const [idJenis, setIdJenis] = useState<string>(jenisNilai[0]?.idJenis ?? "");
  const [namaPenilaian, setNamaPenilaian] = useState("");
  const [tanggalNilai, setTanggalNilai] = useState(hariIni);
  const [bobotPenilaian, setBobotPenilaian] = useState("10");
  const [mulaiWib, setMulaiWib] = useState(`${hariIni}T08:00`);
  const [selesaiWib, setSelesaiWib] = useState(`${hariIni}T10:00`);
  const [durasiMenit, setDurasiMenit] = useState("60");
  const [nilaiMaks, setNilaiMaks] = useState("100");
  const [kkm, setKkm] = useState(String(kkmAwal));
  const [acakSoal, setAcakSoal] = useState(true);
  const [acakOpsi, setAcakOpsi] = useState(true);
  const [pakaiToken, setPakaiToken] = useState(false);
  const [modeHasil, setModeHasil] = useState<ModeHasilUjian>("skor_saja");
  const [terbitkanLangsung, setTerbitkanLangsung] = useState(true);
  const [keamanan, setKeamanan] = useState<KonfigurasiKeamananUjian>({
    ...PRESET_KEAMANAN_BAWAAN_FORM,
  });
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const paketTerpilih = useMemo(
    () => paketSiap.find((p) => p.idPaket === idPaket) ?? paketSiap[0] ?? null,
    [paketSiap, idPaket],
  );

  const rombelTersedia = useMemo(() => {
    if (!paketTerpilih) return [];
    return penugasanAktif.filter((t) => t.idMapel === paketTerpilih.idMapel);
  }, [penugasanAktif, paketTerpilih]);

  useEffect(() => {
    if (!open) {
      setGalat(null);
      setRombelIds([]);
      setNamaPenilaian("");
      setKeamanan({ ...PRESET_KEAMANAN_BAWAAN_FORM });
      return;
    }
    if (!paketTerpilih) return;
    const tugas = penugasanAktif.find(
      (t) => t.idMapel === paketTerpilih.idMapel,
    );
    if (tugas) {
      setKkm(String(tugas.kkm));
    }
  }, [open, paketTerpilih, penugasanAktif]);

  function handlePilihPaket(idBaru: string) {
    setIdPaket(idBaru);
    const pkt = paketSiap.find((p) => p.idPaket === idBaru);
    if (pkt) {
      if (!namaPenilaian.trim()) {
        setNamaPenilaian(pkt.judul);
      }
      const tugasMapel = penugasanAktif.filter(
        (t) => t.idMapel === pkt.idMapel,
      );
      if (tugasMapel[0]) {
        setKkm(String(tugasMapel[0].kkm));
      }
      setRombelIds([]);
    }
  }

  function toggleRombel(idRombel: string) {
    setRombelIds((prev) =>
      prev.includes(idRombel)
        ? prev.filter((x) => x !== idRombel)
        : [...prev, idRombel],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!paketTerpilih) {
      setGalat("Pilih paket soal terlebih dahulu.");
      return;
    }
    if (rombelIds.length === 0) {
      setGalat("Pilih minimal satu rombel peserta ujian.");
      return;
    }
    if (!idJenis) {
      setGalat("Pilih jenis penilaian dari Pengaturan Nilai.");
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
          idPaket: paketTerpilih.idPaket,
          rombelIds,
          idJenis,
          namaPenilaian: namaPenilaian.trim() || paketTerpilih.judul,
          tanggalNilai,
          bobotPenilaian: Number(bobotPenilaian) || 10,
          mulaiWib,
          selesaiWib,
          durasiMenit: Number(durasiMenit) || 60,
          nilaiMaks: Number(nilaiMaks) || 100,
          kkm: Number(kkm) || 75,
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
        setGalat(String(isi?.message ?? "Gagal membuat jadwal ujian."));
        return;
      }
      setRombelIds([]);
      setNamaPenilaian("");
      onOpenChange(false);
      await onBerhasil();
    } catch (error) {
      console.error("[web-public] gagal buat jadwal ujian:", error);
      setGalat("Gagal menghubungi server. Coba lagi sesaat.");
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Jadwalkan Ujian ke Rombel</DialogTitle>
          <DialogDescription>
            Pilih paket bank soal, satu atau banyak rombel yang Anda ampu, serta
            komponen jenis penilaian untuk tautan otomatis ke buku nilai.
          </DialogDescription>
        </DialogHeader>

        {paketSiap.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            Belum ada paket soal aktif yang memiliki butir soal. Susun soal
            terlebih dahulu di menu Bank Soal.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-3 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-paket`}
                className="text-xs font-semibold text-foreground"
              >
                Paket Bank Soal
              </label>
              <select
                id={`${id}-paket`}
                value={paketTerpilih?.idPaket ?? ""}
                onChange={(e) => handlePilihPaket(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              >
                {paketSiap.map((pkt) => (
                  <option key={pkt.idPaket} value={pkt.idPaket}>
                    {pkt.namaMapel} — {pkt.judul} ({pkt.jumlahButir} butir ·
                    bobot {pkt.totalBobot})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Rombel Peserta ({rombelIds.length} / {rombelTersedia.length}{" "}
                  dipilih)
                </span>
                {rombelTersedia.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setRombelIds(
                        rombelIds.length === rombelTersedia.length
                          ? []
                          : rombelTersedia.map((t) => t.idRombel),
                      )
                    }
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {rombelIds.length === rombelTersedia.length
                      ? "Kosongkan"
                      : "Pilih Semua"}
                  </button>
                ) : null}
              </div>
              {paketTerpilih ? (
                <p className="text-[11px] text-muted-foreground">
                  Menampilkan rombel yang Anda ampu untuk mapel{" "}
                  {paketTerpilih.namaMapel} pada tahun ajaran aktif (sesuai
                  Penugasan Guru di Akademik).
                </p>
              ) : null}
              {rombelTersedia.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
                  Tidak ada penugasan mengajar aktif untuk mata pelajaran paket
                  ini pada tahun ajaran berjalan.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {rombelTersedia.map((t) => {
                    const terpilih = rombelIds.includes(t.idRombel);
                    return (
                      <button
                        key={t.idPenugasan}
                        type="button"
                        onClick={() => toggleRombel(t.idRombel)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          terpilih
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-card text-muted-foreground hover:bg-muted/60"
                        }`}
                      >
                        <span className="font-semibold text-foreground">
                          Kelas {t.tingkat} · {t.namaRombel}
                          {t.namaUnit ? (
                            <span className="ml-1 font-normal text-muted-foreground">
                              · {t.namaUnit}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0">{t.jumlahSiswa} siswa</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-jenis`}
                  className="text-xs font-semibold text-foreground"
                >
                  Jenis Penilaian (Pengaturan Nilai)
                </label>
                <select
                  id={`${id}-jenis`}
                  value={idJenis}
                  onChange={(e) => setIdJenis(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                >
                  {jenisNilai.map((j) => (
                    <option key={j.idJenis} value={j.idJenis}>
                      {j.nama} (Bobot Rapor {j.bobot}%)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-nama`}
                  className="text-xs font-semibold text-foreground"
                >
                  Nama Penilaian di Buku Nilai
                </label>
                <input
                  id={`${id}-nama`}
                  type="text"
                  value={namaPenilaian}
                  onChange={(e) => setNamaPenilaian(e.target.value)}
                  placeholder={
                    paketTerpilih?.judul ?? "Misal: UH 1 Bab Aljabar"
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-tgl`}
                  className="text-xs font-semibold text-foreground"
                >
                  Tanggal Nilai
                </label>
                <input
                  id={`${id}-tgl`}
                  type="date"
                  required
                  value={tanggalNilai}
                  onChange={(e) => setTanggalNilai(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-bobot`}
                  className="text-xs font-semibold text-foreground"
                >
                  Bobot Jenis (%)
                </label>
                <input
                  id={`${id}-bobot`}
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={bobotPenilaian}
                  onChange={(e) => setBobotPenilaian(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-durasi`}
                  className="text-xs font-semibold text-foreground"
                >
                  Durasi (Menit)
                </label>
                <input
                  id={`${id}-durasi`}
                  type="number"
                  min={1}
                  max={600}
                  required
                  value={durasiMenit}
                  onChange={(e) => setDurasiMenit(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-kkm`}
                  className="text-xs font-semibold text-foreground"
                >
                  KKTP / KKM
                </label>
                <input
                  id={`${id}-kkm`}
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={kkm}
                  onChange={(e) => setKkm(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-mulai`}
                  className="text-xs font-semibold text-foreground"
                >
                  Waktu Mulai (WIB)
                </label>
                <input
                  id={`${id}-mulai`}
                  type="datetime-local"
                  required
                  value={mulaiWib}
                  onChange={(e) => setMulaiWib(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-selesai`}
                  className="text-xs font-semibold text-foreground"
                >
                  Waktu Selesai (WIB)
                </label>
                <input
                  id={`${id}-selesai`}
                  type="datetime-local"
                  required
                  value={selesaiWib}
                  onChange={(e) => setSelesaiWib(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor={`${id}-maks`}
                  className="text-xs font-semibold text-foreground"
                >
                  Skala Nilai Maks
                </label>
                <input
                  id={`${id}-maks`}
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={nilaiMaks}
                  onChange={(e) => setNilaiMaks(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>
            </div>

            {paketTerpilih ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                <span>
                  Total bobot paket:{" "}
                  <strong className="text-foreground">
                    {paketTerpilih.totalBobot} poin
                  </strong>{" "}
                  — skor siswa otomatis dikonversi proporsional ke skala nilai
                  maks.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const bobotBulat = Math.round(paketTerpilih.totalBobot);
                    return bobotBulat >= 1 &&
                      bobotBulat <= 1000 &&
                      Number(nilaiMaks) !== bobotBulat ? (
                      <button
                        type="button"
                        onClick={() => setNilaiMaks(String(bobotBulat))}
                        className="font-semibold text-primary hover:underline"
                      >
                        Pakai total bobot ({bobotBulat})
                      </button>
                    ) : null;
                  })()}
                  {Number(nilaiMaks) !== 100 ? (
                    <button
                      type="button"
                      onClick={() => setNilaiMaks("100")}
                      className="font-semibold text-foreground hover:underline"
                    >
                      Reset ke 100
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-mode`}
                className="text-xs font-semibold text-foreground"
              >
                Kebijakan Tampilan Hasil ke Siswa &amp; Wali
              </label>
              <select
                id={`${id}-mode`}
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
                <span>Acak urutan soal per siswa</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  checked={acakOpsi}
                  onChange={(e) => setAcakOpsi(e.target.checked)}
                />
                <span>Acak opsi A–E per siswa</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  checked={pakaiToken}
                  onChange={(e) => setPakaiToken(e.target.checked)}
                />
                <span>Gunakan Token Ruang 6 karakter</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-primary">
                <input
                  type="checkbox"
                  checked={terbitkanLangsung}
                  onChange={(e) => setTerbitkanLangsung(e.target.checked)}
                />
                <span>Terbitkan langsung ke siswa &amp; buku nilai</span>
              </label>
            </div>

            <BagianKeamananJadwal
              nilai={keamanan}
              onChange={setKeamanan}
              idPrefix={`${id}-buat`}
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
                {menyimpan ? "Menyimpan..." : "Simpan Jadwal"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
