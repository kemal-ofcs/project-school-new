"use client";

import {
  Calculator,
  CheckCircle2,
  Eye,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { PaletRumus } from "@/components/ujian/PaletRumus";
import { PemutarVideoSoal } from "@/components/ujian/PemutarVideoSoal";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import {
  UnggahGambarSoal,
  unggahSatuGambarSoal,
} from "@/components/ujian/UnggahGambarSoal";
import { UnggahVideoSoal } from "@/components/ujian/UnggahVideoSoal";
import type { ButirUjianItem } from "@/lib/services/ujian-bank-soal";
import { pecahSatuSoalPg } from "@/lib/ujian/impor-soal-parser";
import {
  type ButirUjianInput,
  ekstrakTokenAngkaSoal,
  HURUF_OPSI_PG,
  type HurufOpsiPg,
  hitungSkorIsianAngka,
  type KunciIsianAngka,
  type KunciIsianSingkat,
  type KunciPg,
  type KunciUraian,
  LABEL_TIPE_BUTIR,
  type OpsiPgItem,
  TIPE_BUTIR_UJIAN,
  type TipeButirUjian,
  terapkanGantiAngkaSoal,
  uraiAngkaIndonesia,
} from "@/lib/validations/ujian-bank-soal";

export type ModeEditorButir =
  | { jenis: "tambah" }
  | { jenis: "ubah"; butir: ButirUjianItem }
  | { jenis: "duplikat"; butir: ButirUjianItem };

function buatOpsiAwal(awal?: OpsiPgItem[] | null): OpsiPgItem[] {
  if (awal && awal.length >= 4) {
    return awal.map((item) => ({
      kunci: item.kunci,
      teks: item.teks,
      idGambar: item.idGambar ?? null,
    }));
  }
  return HURUF_OPSI_PG.slice(0, 4).map((huruf) => ({
    kunci: huruf,
    teks: "",
    idGambar: null,
  }));
}

export function EditorButirSoal({
  idPaket,
  mode,
  totalBobotSaatIni,
  onBatal,
  onTersimpan,
}: {
  idPaket: string;
  mode: ModeEditorButir;
  totalBobotSaatIni: number;
  onBatal: () => void;
  onTersimpan: () => Promise<void>;
}) {
  const id = useId();
  const pertanyaanRef = useRef<HTMLTextAreaElement>(null);
  const pembahasanRef = useRef<HTMLTextAreaElement>(null);
  const isSubmittingRef = useRef(false);

  const asal = mode.jenis === "tambah" ? null : mode.butir;

  const [tipe, setTipe] = useState<TipeButirUjian>(asal?.tipe ?? "pg");
  const [opsiRumusAktif, setOpsiRumusAktif] = useState<number | null>(null);
  const [pertanyaanTeks, setPertanyaanTeks] = useState(
    asal?.pertanyaanTeks ?? "",
  );
  const [idGambarSoal, setIdGambarSoal] = useState<string | null>(
    asal?.idGambarSoal ?? null,
  );
  const [idVideoSoal, setIdVideoSoal] = useState<string | null>(
    asal?.idVideoSoal ?? null,
  );
  const [sedangUnggahGambar, setSedangUnggahGambar] = useState(false);
  const [sedangUnggahVideo, setSedangUnggahVideo] = useState(false);
  const sedangUnggahMedia = sedangUnggahGambar || sedangUnggahVideo;
  const [bobotPoin, setBobotPoin] = useState(String(asal?.bobotPoin ?? 1));
  const bobotInputAngka = Number(bobotPoin.replace(",", "."));
  const bobotInputValid =
    Number.isFinite(bobotInputAngka) && bobotInputAngka > 0;
  const bobotSoalLain =
    mode.jenis === "ubah"
      ? Math.max(0, totalBobotSaatIni - (asal?.bobotPoin ?? 0))
      : totalBobotSaatIni;
  const proyeksiTotalBobot =
    Math.round(
      (bobotSoalLain + (bobotInputValid ? bobotInputAngka : 0)) * 100,
    ) / 100;
  const porsiPersenSoal =
    bobotInputValid && proyeksiTotalBobot > 0
      ? Math.round((bobotInputAngka / proyeksiTotalBobot) * 1000) / 10
      : 0;
  const [pembahasanTeks, setPembahasanTeks] = useState(
    asal?.pembahasanTeks ?? "",
  );

  // State PG
  const [opsiPg, setOpsiPg] = useState<OpsiPgItem[]>(() =>
    buatOpsiAwal(asal?.opsi),
  );
  const [kunciPg, setKunciPg] = useState<HurufOpsiPg>(
    asal?.tipe === "pg" ? (asal.kunci as KunciPg).jawaban : "A",
  );

  // State Isian Angka
  const kunciAngkaAsal =
    asal?.tipe === "isian_angka" ? (asal.kunci as KunciIsianAngka) : null;
  const [kunciAngkaTeks, setKunciAngkaTeks] = useState(
    kunciAngkaAsal ? String(kunciAngkaAsal.nilai).replace(".", ",") : "",
  );
  const [toleransiTeks, setToleransiTeks] = useState(
    kunciAngkaAsal ? String(kunciAngkaAsal.toleransi).replace(".", ",") : "0",
  );
  const [izinkanPecahan, setIzinkanPecahan] = useState(
    kunciAngkaAsal?.izinkanPecahan ?? true,
  );
  const [wajibSederhana, setWajibSederhana] = useState(
    kunciAngkaAsal?.wajibPecahanSederhana ?? false,
  );
  const [satuanAngka, setSatuanAngka] = useState(kunciAngkaAsal?.satuan ?? "");
  const [ujiJawabanAngka, setUjiJawabanAngka] = useState("");

  // State Isian Singkat
  const kunciSingkatAsal =
    asal?.tipe === "isian_singkat" ? (asal.kunci as KunciIsianSingkat) : null;
  const [variasiSingkat, setVariasiSingkat] = useState(
    kunciSingkatAsal ? kunciSingkatAsal.jawabanBenar.join("\n") : "",
  );
  const [pekaHurufBesar, setPekaHurufBesar] = useState(
    kunciSingkatAsal?.pekaHurufBesar ?? false,
  );

  // State Uraian
  const kunciUraianAsal =
    asal?.tipe === "uraian" ? (asal.kunci as KunciUraian) : null;
  const [pedomanUraian, setPedomanUraian] = useState(
    kunciUraianAsal?.pedomanPenskoran ?? "",
  );
  const [izinkanFotoJawaban, setIzinkanFotoJawaban] = useState(
    asal?.izinkanFotoJawaban ?? false,
  );

  // State Duplikat & Ubah Angka Cepat
  const tokenAwal =
    mode.jenis === "duplikat"
      ? ekstrakTokenAngkaSoal(mode.butir.pertanyaanTeks)
      : [];
  const [gantiAngka, setGantiAngka] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const tok of tokenAwal) map[tok] = tok;
    return map;
  });

  const [tampilPratinjau, setTampilPratinjau] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const saranPecahPg = useMemo(() => {
    if (tipe !== "pg") return null;
    const semuaOpsiKosong = opsiPg.every(
      (o) => o.teks.trim() === "" && !o.idGambar,
    );
    if (!semuaOpsiKosong) return null;
    return pecahSatuSoalPg(pertanyaanTeks);
  }, [tipe, opsiPg, pertanyaanTeks]);

  function terapkanPecahPg() {
    if (!saranPecahPg) return;
    setPertanyaanTeks(saranPecahPg.pertanyaanTeks);
    setOpsiPg(
      saranPecahPg.opsi.map((o) => ({
        kunci: o.kunci,
        teks: o.teks,
        idGambar: null,
      })),
    );
    if (saranPecahPg.kunciJawaban) {
      setKunciPg(saranPecahPg.kunciJawaban);
    }
  }

  function sisipkanKeTextarea(
    ref: React.RefObject<HTMLTextAreaElement | null>,
    nilaiLama: string,
    setNilai: (v: string) => void,
    sisipan: string,
  ) {
    const el = ref.current;
    if (!el) {
      setNilai(`${nilaiLama}${sisipan}`);
      return;
    }
    const start = el.selectionStart ?? nilaiLama.length;
    const end = el.selectionEnd ?? nilaiLama.length;
    const baru = nilaiLama.slice(0, start) + sisipan + nilaiLama.slice(end);
    setNilai(baru);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + sisipan.length;
      el.setSelectionRange(pos, pos);
    });
  }

  function terapkanUbahAngkaCepat() {
    const pasangan = Object.entries(gantiAngka)
      .filter(([lama, baru]) => baru.trim() && baru.trim() !== lama)
      .map(([lama, baru]) => ({ lama, baru: baru.trim() }));
    if (pasangan.length === 0) return;

    setPertanyaanTeks((prev) => terapkanGantiAngkaSoal(prev, pasangan));
    setPembahasanTeks((prev) => terapkanGantiAngkaSoal(prev, pasangan));
    if (tipe === "pg") {
      setOpsiPg((prev) =>
        prev.map((o) => ({
          ...o,
          teks: terapkanGantiAngkaSoal(o.teks, pasangan),
        })),
      );
    }
  }

  function tambahOpsiE() {
    if (opsiPg.length >= 5) return;
    setOpsiPg((prev) => [...prev, { kunci: "E", teks: "", idGambar: null }]);
  }

  function hapusOpsiTerakhir() {
    if (opsiPg.length <= 4) return;
    const dihapus = opsiPg[opsiPg.length - 1]?.kunci;
    setOpsiPg((prev) => prev.slice(0, -1));
    if (kunciPg === dihapus) setKunciPg("A");
  }

  const hasilUraiKunciAngka = uraiAngkaIndonesia(kunciAngkaTeks);
  const hasilUraiToleransi = uraiAngkaIndonesia(toleransiTeks || "0");
  const hasilUjiSiswa =
    ujiJawabanAngka.trim() && hasilUraiKunciAngka.ok && hasilUraiToleransi.ok
      ? hitungSkorIsianAngka(
          ujiJawabanAngka,
          {
            nilai: hasilUraiKunciAngka.nilai,
            toleransi: Math.max(0, hasilUraiToleransi.nilai),
            izinkanPecahan,
            wajibPecahanSederhana: wajibSederhana,
          },
          Number(bobotPoin) || 1,
        )
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const bobot = Number(bobotPoin.replace(",", "."));
    if (!Number.isFinite(bobot) || bobot <= 0) {
      setGalat("Bobot poin harus berupa angka lebih dari 0.");
      return;
    }

    let payload: ButirUjianInput;
    if (tipe === "pg") {
      payload = {
        tipe: "pg",
        pertanyaanTeks: pertanyaanTeks.trim(),
        idGambarSoal,
        idVideoSoal,
        pembahasanTeks: pembahasanTeks.trim() || null,
        bobotPoin: bobot,
        opsi: opsiPg.map((o) => ({
          kunci: o.kunci,
          teks: o.teks.trim(),
          idGambar: o.idGambar ?? null,
        })),
        kunci: { jawaban: kunciPg },
      };
    } else if (tipe === "isian_angka") {
      if (!hasilUraiKunciAngka.ok) {
        setGalat(`Kunci angka tidak sah: ${hasilUraiKunciAngka.pesan}`);
        return;
      }
      if (!hasilUraiToleransi.ok || hasilUraiToleransi.nilai < 0) {
        setGalat("Toleransi pembulatan harus angka >= 0.");
        return;
      }
      payload = {
        tipe: "isian_angka",
        pertanyaanTeks: pertanyaanTeks.trim(),
        idGambarSoal,
        idVideoSoal,
        pembahasanTeks: pembahasanTeks.trim() || null,
        bobotPoin: bobot,
        kunci: {
          nilai: hasilUraiKunciAngka.nilai,
          toleransi: hasilUraiToleransi.nilai,
          izinkanPecahan,
          wajibPecahanSederhana: wajibSederhana,
          satuan: satuanAngka.trim() || null,
        },
      };
    } else if (tipe === "isian_singkat") {
      const variasi = variasiSingkat
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (variasi.length === 0) {
        setGalat("Isi minimal 1 variasi jawaban benar (satu per baris).");
        return;
      }
      payload = {
        tipe: "isian_singkat",
        pertanyaanTeks: pertanyaanTeks.trim(),
        idGambarSoal,
        idVideoSoal,
        pembahasanTeks: pembahasanTeks.trim() || null,
        bobotPoin: bobot,
        kunci: {
          jawabanBenar: variasi,
          pekaHurufBesar,
        },
      };
    } else {
      payload = {
        tipe: "uraian",
        pertanyaanTeks: pertanyaanTeks.trim(),
        idGambarSoal,
        idVideoSoal,
        pembahasanTeks: pembahasanTeks.trim() || null,
        bobotPoin: bobot,
        izinkanFotoJawaban,
        kunci: {
          pedomanPenskoran: pedomanUraian.trim(),
        },
      };
    }

    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);

    try {
      let url = "/api/guru/bank-soal/butir";
      let method: "POST" | "PATCH" = "POST";
      let bodyObj: unknown = { idPaket, butir: payload };

      if (mode.jenis === "ubah") {
        url = `/api/guru/bank-soal/butir/${encodeURIComponent(mode.butir.idButir)}`;
        method = "PATCH";
        bodyObj = payload;
      } else if (mode.jenis === "duplikat") {
        url = "/api/guru/bank-soal/butir/duplikat";
        method = "POST";
        bodyObj = { idButir: mode.butir.idButir, override: payload };
      }

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(bodyObj),
      });
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menyimpan butir soal."));
        return;
      }
      await onTersimpan();
    } catch (error) {
      console.error("[web-public] gagal menyimpan butir soal:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-2xl border-2 border-primary/30 bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">
            {mode.jenis === "ubah"
              ? `Ubah Soal Nomor ${mode.butir.urutan}`
              : mode.jenis === "duplikat"
                ? `Duplikat & Ubah Angka (dari Nomor ${mode.butir.urutan})`
                : "Tambah Butir Soal Baru"}
          </h2>
          <p className="text-xs text-muted-foreground">
            Gunakan Palet Rumus untuk menyisipkan pecahan, pangkat, akar, simbol
            eksakta, atau tabel tanpa menghafal kode LaTeX.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTampilPratinjau((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          <Eye className="h-3.5 w-3.5" />
          <span>
            {tampilPratinjau ? "Sembunyikan Pratinjau" : "Lihat Pratinjau"}
          </span>
        </button>
      </div>

      {mode.jenis === "duplikat" && tokenAwal.length > 0 ? (
        <div className="space-y-2.5 rounded-xl border border-secondary/40 bg-secondary/10 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-secondary" />
              <span>Ubah Angka Cepat (untuk membuat variasi soal sejenis)</span>
            </span>
            <button
              type="button"
              onClick={terapkanUbahAngkaCepat}
              className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground hover:opacity-95"
            >
              Terapkan ke Soal & Opsi
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {tokenAwal.map((tok) => (
              <div
                key={tok}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
              >
                <span className="font-mono text-muted-foreground">{tok} →</span>
                <input
                  type="text"
                  aria-label={`Pengganti angka ${tok}`}
                  value={gantiAngka[tok] ?? tok}
                  onChange={(e) =>
                    setGantiAngka((prev) => ({
                      ...prev,
                      [tok]: e.target.value,
                    }))
                  }
                  className="h-7 w-20 rounded border border-border bg-background px-2 text-xs text-foreground"
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Pilih Tipe & Bobot */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor={`${id}-tipe`}
            className="block text-sm font-medium text-foreground"
          >
            Tipe Soal
          </label>
          <select
            id={`${id}-tipe`}
            value={tipe}
            onChange={(e) => setTipe(e.target.value as TipeButirUjian)}
            disabled={menyimpan}
            className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
          >
            {TIPE_BUTIR_UJIAN.map((t) => (
              <option key={t} value={t}>
                {LABEL_TIPE_BUTIR[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`${id}-bobot`}
            className="block text-sm font-medium text-foreground"
          >
            Bobot Poin
          </label>
          <input
            id={`${id}-bobot`}
            type="number"
            step="0.5"
            min="0.5"
            max="1000"
            required
            value={bobotPoin}
            onChange={(e) => setBobotPoin(e.target.value)}
            disabled={menyimpan}
            className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
          />
          <p className="text-xs text-muted-foreground">
            Total bobot paket:{" "}
            <strong
              className={
                proyeksiTotalBobot === 100 ? "text-accent" : "text-foreground"
              }
            >
              {proyeksiTotalBobot}
            </strong>{" "}
            poin
            {bobotInputValid && proyeksiTotalBobot > 0
              ? ` (${porsiPersenSoal}% dari 100)`
              : ""}
          </p>
        </div>
      </div>

      {/* Pertanyaan + Palet Rumus + Live KaTeX Preview */}
      <div className="space-y-2.5">
        <label
          htmlFor={`${id}-pertanyaan`}
          className="block text-sm font-medium text-foreground"
        >
          Teks Pertanyaan
        </label>

        <PaletRumus
          onSisipkan={(sisipan) =>
            sisipkanKeTextarea(
              pertanyaanRef,
              pertanyaanTeks,
              setPertanyaanTeks,
              sisipan,
            )
          }
        />

        <div
          className={`grid gap-3 ${tampilPratinjau ? "lg:grid-cols-2" : "grid-cols-1"}`}
        >
          <textarea
            ref={pertanyaanRef}
            id={`${id}-pertanyaan`}
            rows={5}
            required
            value={pertanyaanTeks}
            onChange={(e) => setPertanyaanTeks(e.target.value)}
            onPaste={async (e) => {
              const items = Array.from(e.clipboardData?.items ?? []);
              const itemGambar = items.find((it) =>
                it.type.startsWith("image/"),
              );
              const file = itemGambar?.getAsFile();
              if (!file || menyimpan || sedangUnggahMedia) return;
              e.preventDefault();
              setSedangUnggahGambar(true);
              setGalat(null);
              try {
                const hasil = await unggahSatuGambarSoal(file);
                if (!hasil.ok) {
                  setGalat(hasil.pesan);
                } else {
                  setIdGambarSoal(hasil.idGambar);
                }
              } catch (error) {
                console.error(
                  "[web-public] gagal menempel gambar dari clipboard:",
                  error,
                );
                setGalat("Gagal mengunggah gambar dari clipboard.");
              } finally {
                setSedangUnggahGambar(false);
              }
            }}
            disabled={menyimpan}
            placeholder="Tulis pertanyaan di sini... Rumus inline pakai $...$, rumus blok pakai $$...$$ (bisa Ctrl+V gambar)"
            className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />

          {tampilPratinjau ? (
            <div className="min-h-[132px] space-y-2.5 rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Pratinjau Rumus, Teks & Media
              </p>
              {pertanyaanTeks.trim() ? (
                <TeksSoal teks={pertanyaanTeks} className="text-sm" />
              ) : (
                <p className="text-xs italic text-muted-foreground">
                  Pratinjau pertanyaan akan tampil di sini secara langsung...
                </p>
              )}
              {idGambarSoal ? (
                <div className="overflow-hidden rounded-lg border border-border bg-card p-1.5">
                  {/* biome-ignore lint/performance/noImgElement: pratinjau gambar soal dari endpoint terautentikasi */}
                  <img
                    src={`/api/ujian/gambar/${idGambarSoal}`}
                    alt="Pratinjau gambar soal"
                    className="max-h-40 w-auto rounded object-contain"
                  />
                </div>
              ) : null}
              {idVideoSoal ? (
                <PemutarVideoSoal
                  idVideo={idVideoSoal}
                  label="Pratinjau video soal"
                  compact
                />
              ) : null}
            </div>
          ) : null}
        </div>

        {saranPecahPg ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs">
            <span className="text-foreground">
              Terdeteksi {saranPecahPg.opsi.length} opsi pilihan ganda (A–
              {saranPecahPg.opsi.length === 5 ? "E" : "D"}) di teks pertanyaan.
            </span>
            <button
              type="button"
              onClick={terapkanPecahPg}
              className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground hover:opacity-95"
            >
              Pecah Otomatis ke Opsi
            </button>
          </div>
        ) : null}

        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              Media Soal (Foto / Video — Opsional)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Foto otomatis dipadatkan · Video MP4/WebM maks 10 MB
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <UnggahGambarSoal
              label={idGambarSoal ? "Ganti Foto Soal" : "Unggah Foto Soal"}
              idGambar={idGambarSoal}
              onChange={setIdGambarSoal}
              onStatusUnggahChange={setSedangUnggahGambar}
              disabled={menyimpan}
            />
            <UnggahVideoSoal
              label={idVideoSoal ? "Ganti Video Soal" : "Unggah Video Soal"}
              idVideo={idVideoSoal}
              onChange={setIdVideoSoal}
              onStatusUnggahChange={setSedangUnggahVideo}
              disabled={menyimpan}
            />
          </div>
        </div>
      </div>

      {/* Bagian Spesifik Per Tipe */}
      {tipe === "pg" ? (
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Opsi Pilihan Ganda & Kunci Jawaban
            </h3>
            <div className="flex items-center gap-2">
              {opsiPg.length < 5 ? (
                <button
                  type="button"
                  onClick={tambahOpsiE}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Opsi E</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={hapusOpsiTerakhir}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Opsi E</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {opsiPg.map((opsi, idx) => {
              const terpilih = kunciPg === opsi.kunci;
              return (
                <div
                  key={opsi.kunci}
                  className={`space-y-2 rounded-xl border p-3 ${
                    terpilih
                      ? "border-accent bg-accent/5"
                      : "border-border bg-card"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                      <input
                        type="radio"
                        name={`${id}-kunci-pg`}
                        checked={terpilih}
                        onChange={() => setKunciPg(opsi.kunci)}
                        className="h-4 w-4 accent-accent"
                      />
                      <span>Opsi {opsi.kunci} (Kunci)</span>
                    </label>
                    {terpilih ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Jawaban Benar</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      id={`${id}-opsi-${opsi.kunci}`}
                      type="text"
                      aria-label={`Teks opsi ${opsi.kunci}`}
                      value={opsi.teks}
                      onChange={(e) => {
                        const val = e.target.value;
                        setOpsiPg((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, teks: val } : item,
                          ),
                        );
                      }}
                      placeholder={`Tulis teks atau rumus opsi ${opsi.kunci} (misal $\\frac{3}{4}$)...`}
                      className="h-10 flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setOpsiRumusAktif((prev) => (prev === idx ? null : idx))
                      }
                      className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                        opsiRumusAktif === idx
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted"
                      }`}
                    >
                      <Calculator className="h-3.5 w-3.5" />
                      <span>Rumus</span>
                    </button>
                  </div>

                  {opsiRumusAktif === idx ? (
                    <PaletRumus
                      sembunyikanTabel
                      onSisipkan={(potongan) => {
                        setOpsiPg((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  teks: item.teks
                                    ? `${item.teks} ${potongan}`
                                    : potongan,
                                }
                              : item,
                          ),
                        );
                      }}
                    />
                  ) : null}

                  {opsi.teks.includes("$") ? (
                    <div className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs">
                      <TeksSoal teks={opsi.teks} />
                    </div>
                  ) : null}

                  <UnggahGambarSoal
                    label={
                      opsi.idGambar
                        ? `Ganti Gambar Opsi ${opsi.kunci}`
                        : `Gambar Opsi ${opsi.kunci}`
                    }
                    idGambar={opsi.idGambar}
                    onChange={(idBaru) =>
                      setOpsiPg((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, idGambar: idBaru } : item,
                        ),
                      )
                    }
                    disabled={menyimpan}
                    compact
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tipe === "isian_angka" ? (
        <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          <h3 className="text-sm font-semibold text-foreground">
            Pengaturan Kunci Isian Angka (Format Indonesia & Toleransi)
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor={`${id}-kunci-angka`}
                className="block text-xs font-medium text-foreground"
              >
                Kunci Jawaban Angka
              </label>
              <input
                id={`${id}-kunci-angka`}
                type="text"
                required
                value={kunciAngkaTeks}
                onChange={(e) => setKunciAngkaTeks(e.target.value)}
                placeholder="misal: 31,4 atau 3/4"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
              {kunciAngkaTeks.trim() ? (
                <p
                  className={`text-[11px] ${
                    hasilUraiKunciAngka.ok ? "text-accent" : "text-destructive"
                  }`}
                >
                  {hasilUraiKunciAngka.ok
                    ? `Nilai kanonik: ${hasilUraiKunciAngka.nilai}`
                    : hasilUraiKunciAngka.pesan}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={`${id}-toleransi`}
                className="block text-xs font-medium text-foreground"
              >
                Toleransi Pembulatan (±)
              </label>
              <input
                id={`${id}-toleransi`}
                type="text"
                value={toleransiTeks}
                onChange={(e) => setToleransiTeks(e.target.value)}
                placeholder="misal: 0,05 atau 0"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor={`${id}-satuan`}
                className="block text-xs font-medium text-foreground"
              >
                Label Satuan di Luar Kotak (Opsional)
              </label>
              <input
                id={`${id}-satuan`}
                type="text"
                maxLength={24}
                value={satuanAngka}
                onChange={(e) => setSatuanAngka(e.target.value)}
                placeholder="misal: cm², %, °C"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={izinkanPecahan}
                onChange={(e) => setIzinkanPecahan(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>
                Izinkan siswa menjawab dalam bentuk pecahan (misal 3/4 = 0,75)
              </span>
            </label>

            {izinkanPecahan ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={wajibSederhana}
                  onChange={(e) => setWajibSederhana(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>Wajib pecahan paling sederhana</span>
              </label>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <label
              htmlFor={`${id}-uji-angka`}
              className="block text-xs font-medium text-muted-foreground"
            >
              Simulasi Uji Jawaban Siswa (Cek apakah dianggap benar):
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                id={`${id}-uji-angka`}
                type="text"
                value={ujiJawabanAngka}
                onChange={(e) => setUjiJawabanAngka(e.target.value)}
                placeholder="Ketik contoh jawaban siswa, misal 31,43"
                className="h-9 w-64 rounded-lg border border-border bg-background px-3 text-xs text-foreground"
              />
              {hasilUjiSiswa ? (
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    hasilUjiSiswa.benar
                      ? "bg-accent/15 text-accent"
                      : "bg-destructive/15 text-destructive"
                  }`}
                >
                  {hasilUjiSiswa.benar
                    ? `Dinilai BENAR (${hasilUjiSiswa.skorPoin} poin)`
                    : (hasilUjiSiswa.alasan ?? "Dinilai SALAH")}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {tipe === "isian_singkat" ? (
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-variasi-singkat`}
              className="block text-sm font-medium text-foreground"
            >
              Variasi Jawaban Benar (pisahkan per baris)
            </label>
            <textarea
              id={`${id}-variasi-singkat`}
              rows={3}
              required
              value={variasiSingkat}
              onChange={(e) => setVariasiSingkat(e.target.value)}
              placeholder={"Soekarno\nIr. Soekarno"}
              className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={pekaHurufBesar}
              onChange={(e) => setPekaHurufBesar(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span>Bedakan huruf kapital dan huruf kecil (Case-Sensitive)</span>
          </label>
        </div>
      ) : null}

      {tipe === "uraian" ? (
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${id}-pedoman-uraian`}
              className="block text-sm font-medium text-foreground"
            >
              Pedoman Penskoran / Kunci Pembahasan Guru
            </label>
            <textarea
              id={`${id}-pedoman-uraian`}
              rows={3}
              value={pedomanUraian}
              onChange={(e) => setPedomanUraian(e.target.value)}
              placeholder="Tuliskan rubrik atau langkah penyelesaian untuk pegangan saat mengoreksi..."
              className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={izinkanFotoJawaban}
              onChange={(e) => setIzinkanFotoJawaban(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span>
              Izinkan siswa melampirkan 1 foto kertas coretan/cara pengerjaan
            </span>
          </label>
        </div>
      ) : null}

      {/* Pembahasan */}
      <div className="space-y-1.5">
        <label
          htmlFor={`${id}-pembahasan`}
          className="block text-sm font-medium text-foreground"
        >
          Pembahasan Siswa (Opsional — tampil jika kebijakan hasil mengizinkan)
        </label>
        <textarea
          ref={pembahasanRef}
          id={`${id}-pembahasan`}
          rows={2}
          value={pembahasanTeks}
          onChange={(e) => setPembahasanTeks(e.target.value)}
          disabled={menyimpan}
          placeholder="Penjelasan singkat cara menyelesaikan soal ini..."
          className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground"
        />
      </div>

      {galat ? (
        <p className="text-sm text-destructive" role="alert">
          {galat}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
        <button
          type="button"
          disabled={menyimpan}
          onClick={onBatal}
          className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={menyimpan || sedangUnggahMedia}
          className="rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
        >
          {sedangUnggahMedia
            ? "Menunggu Unggahan Media..."
            : menyimpan
              ? "Menyimpan..."
              : mode.jenis === "ubah"
                ? "Simpan Perubahan"
                : mode.jenis === "duplikat"
                  ? "Simpan Soal Duplikat"
                  : "Simpan Butir Soal"}
        </button>
      </div>
    </form>
  );
}
