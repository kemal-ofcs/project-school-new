"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Lock,
  RefreshCw,
  Save,
  ShieldAlert,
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
import { PemutarVideoSoal } from "@/components/ujian/PemutarVideoSoal";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import type {
  ButirKoreksiItem,
  PesertaKoreksiItem,
  WorkspaceKoreksiData,
} from "@/lib/services/ujian-jadwal";
import {
  type HurufOpsiPg,
  type KunciIsianAngka,
  type KunciIsianSingkat,
  type KunciPg,
  type KunciUraian,
  LABEL_TIPE_BUTIR,
} from "@/lib/validations/ujian-bank-soal";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";
import { TabPengawasanUjian } from "./TabPengawasanUjian";

type TabKoreksi = "pengawasan" | "per_soal" | "per_siswa" | "ralat_kunci";

export function WorkspaceKoreksiUjian({
  dataAwal,
  modeBacaSaja = false,
}: {
  dataAwal: WorkspaceKoreksiData;
  modeBacaSaja?: boolean;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);

  const [data, setData] = useState<WorkspaceKoreksiData>(dataAwal);
  const [jumlahTerkunciLive, setJumlahTerkunciLive] = useState<number>(
    dataAwal.jadwal.jumlahTerkunci,
  );
  const [tab, setTab] = useState<TabKoreksi>(() =>
    dataAwal.jadwal.status === "Terbit" &&
    dataAwal.jadwal.jumlahPesertaMulai > 0
      ? "pengawasan"
      : "per_soal",
  );

  const butirUraianPertama = useMemo(
    () =>
      data.butir.find((b) => b.tipe === "uraian")?.idButir ??
      data.butir[0]?.idButir ??
      "",
    [data.butir],
  );
  const [idButirAktif, setIdButirAktif] = useState<string>(butirUraianPertama);
  const [idPesertaAktif, setIdPesertaAktif] = useState<string>(
    data.peserta.find((p) => p.idPeserta)?.idPeserta ?? "",
  );
  const [fotoZoomUrl, setFotoZoomUrl] = useState<string | null>(null);
  const [butirRalatKonfirmasi, setButirRalatKonfirmasi] = useState<{
    butir: ButirKoreksiItem;
    isAnulir?: boolean;
    kunciPg?: { jawaban: HurufOpsiPg };
  } | null>(null);

  const [skorInput, setSkorInput] = useState<Record<string, string>>({});
  const [catatanInput, setCatatanInput] = useState<Record<string, string>>({});
  const [pesan, setPesan] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const petaJawaban = useMemo(() => {
    const map = new Map<string, (typeof data.jawaban)[number]>();
    for (const j of data.jawaban) {
      map.set(`${j.idPeserta}:${j.idButir}`, j);
    }
    return map;
  }, [data.jawaban]);

  const butirTerpilih = useMemo(
    () =>
      data.butir.find((b) => b.idButir === idButirAktif) ??
      data.butir[0] ??
      null,
    [data.butir, idButirAktif],
  );

  const pesertaTerpilih = useMemo(
    () => data.peserta.find((p) => p.idPeserta === idPesertaAktif) ?? null,
    [data.peserta, idPesertaAktif],
  );

  const pesertaSudahMulai = useMemo(
    () => data.peserta.filter((p) => p.idPeserta !== null),
    [data.peserta],
  );

  async function muatUlang() {
    const res = await fetch(`/api/guru/ujian/${data.jadwal.idJadwal}/koreksi`, {
      cache: "no-store",
    });
    const isi = await res.json();
    if (res.ok && isi?.jadwal) {
      setData(isi);
      setJumlahTerkunciLive(Number(isi.jadwal.jumlahTerkunci ?? 0));
    }
  }

  async function simpanSkor(
    idPeserta: string,
    butir: ButirKoreksiItem,
    nilaiSkor: number,
  ) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setPesan(null);
    const key = `${idPeserta}:${butir.idButir}`;
    try {
      const res = await fetch(
        `/api/guru/ujian/${data.jadwal.idJadwal}/koreksi`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idPeserta,
            idButir: butir.idButir,
            skorPoin: nilaiSkor,
            catatanGuru: catatanInput[key] ?? null,
          }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menyimpan skor koreksi."));
        return;
      }
      setPesan(
        isi.tersinkronNilai
          ? "Skor tersimpan dan otomatis diperbarui ke Buku Nilai."
          : isi.alasanBelumSinkron
            ? `Skor tersimpan. ${isi.alasanBelumSinkron}`
            : "Skor butir tersimpan.",
      );
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal simpan skor koreksi:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function sinkronSemua() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${data.jadwal.idJadwal}/sinkron-nilai`,
        { method: "POST" },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menyinkronkan buku nilai."));
        return;
      }
      setPesan(
        `${isi.jumlahTersinkron ?? 0} nilai siswa berhasil disinkronkan ke Buku Nilai.`,
      );
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal sinkron nilai:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function jalankanRalatButir() {
    if (!butirRalatKonfirmasi || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setPesan(null);
    try {
      const res = await fetch(
        `/api/guru/ujian/${data.jadwal.idJadwal}/ralat-butir`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idButir: butirRalatKonfirmasi.butir.idButir,
            isAnulir: butirRalatKonfirmasi.isAnulir,
            kunciPg: butirRalatKonfirmasi.kunciPg,
          }),
        },
      );
      const isi = await res.json();
      if (!res.ok) {
        setGalat(String(isi?.message ?? "Gagal menerapkan ralat soal."));
        return;
      }
      setPesan(
        `Ralat diterapkan: ${isi.jumlahPesertaDihitungUlang ?? 0} peserta dihitung ulang, ${isi.jumlahJadwalTersinkron ?? 0} jadwal tersinkron ke Buku Nilai.`,
      );
      setButirRalatKonfirmasi(null);
      await muatUlang();
    } catch (error) {
      console.error("[web-public] gagal ralat butir:", error);
      setGalat("Gagal menghubungi server.");
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  function renderKartuKoreksi(
    peserta: PesertaKoreksiItem,
    butir: ButirKoreksiItem,
    modeTampil: "per_soal" | "per_siswa",
  ) {
    if (!peserta.idPeserta) return null;
    const idP = peserta.idPeserta;
    const key = `${idP}:${butir.idButir}`;
    const jwb = petaJawaban.get(key);
    const nilaiSaatIni = jwb?.skorPoin ?? null;
    const teksInput =
      skorInput[key] ?? (nilaiSaatIni !== null ? String(nilaiSaatIni) : "");

    const presetFraksi = [0, 0.25, 0.5, 0.75, 1];

    return (
      <div key={key} className="portal-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {modeTampil === "per_siswa" ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">
                  Soal No. {butir.urutan}
                </p>
                <span className="rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {LABEL_TIPE_BUTIR[butir.tipe]}
                </span>
                {butir.isAnulir ? (
                  <span className="rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
                    Dianulir / Bonus
                  </span>
                ) : null}
              </div>
            ) : (
              <>
                <p className="text-sm font-semibold text-foreground">
                  {peserta.namaSiswa}
                </p>
                <p className="text-xs text-muted-foreground">
                  {peserta.nis ? `NIPD ${peserta.nis} · ` : ""}
                  Status: {peserta.statusKoreksi.replace("_", " ")}
                  {peserta.jumlahPindahTab > 0
                    ? ` · Pindah tab ${peserta.jumlahPindahTab}×`
                    : ""}
                </p>
              </>
            )}
          </div>
          <span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
            Skor:{" "}
            {nilaiSaatIni !== null
              ? `${nilaiSaatIni} / ${butir.bobotPoin}`
              : "Belum dinilai"}
          </span>
        </div>

        {modeTampil === "per_siswa" ? (
          <div className="space-y-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2">
            <TeksSoal
              teks={butir.pertanyaanTeks}
              className="text-xs text-muted-foreground"
            />
            {butir.idGambarSoal ? (
              <button
                type="button"
                onClick={() =>
                  setFotoZoomUrl(`/api/ujian/gambar/${butir.idGambarSoal}`)
                }
                className="overflow-hidden rounded-lg border border-border bg-card p-1 text-left transition hover:border-primary"
              >
                {/* biome-ignore lint/performance/noImgElement: gambar soal dari endpoint terautentikasi */}
                <img
                  src={`/api/ujian/gambar/${butir.idGambarSoal}`}
                  alt={`Gambar soal nomor ${butir.urutan}`}
                  className="max-h-36 rounded object-contain"
                />
              </button>
            ) : null}
            {butir.idVideoSoal ? (
              <PemutarVideoSoal
                idVideo={butir.idVideoSoal}
                label={`Video soal nomor ${butir.urutan}`}
                compact
              />
            ) : null}
          </div>
        ) : null}

        <div className="rounded-xl border border-border bg-background p-3 text-sm">
          {butir.tipe === "pg" ? (
            <p className="text-foreground">
              Pilihan siswa:{" "}
              <strong>{jwb?.pilihanPg ?? "Tidak menjawab"}</strong>
            </p>
          ) : (
            <p className="whitespace-pre-wrap text-foreground">
              {jwb?.jawabanTeks?.trim()
                ? jwb.jawabanTeks
                : "(Tidak ada jawaban teks)"}
            </p>
          )}

          {jwb?.idGambarJawaban ? (
            <div className="mt-2">
              <button
                type="button"
                onClick={() =>
                  setFotoZoomUrl(`/api/ujian/gambar/${jwb.idGambarJawaban}`)
                }
                className="overflow-hidden rounded-xl border border-border bg-card p-1 text-left transition hover:border-primary"
              >
                {/* biome-ignore lint/performance/noImgElement: foto jawaban uraian dari endpoint terautentikasi */}
                <img
                  src={`/api/ujian/gambar/${jwb.idGambarJawaban}`}
                  alt={`Foto cara hitung ${peserta.namaSiswa}`}
                  className="max-h-40 rounded-lg object-contain"
                />
                <span className="mt-1 block px-1 text-[11px] text-primary">
                  Klik untuk perbesar foto cara hitung
                </span>
              </button>
            </div>
          ) : null}
        </div>

        {butir.tipe === "pg" ? (
          <p className="text-xs text-muted-foreground">
            Skor Pilihan Ganda dihitung otomatis dari kunci. Gunakan tab{" "}
            <strong className="text-foreground">Ralat Kunci / Bonus</strong>{" "}
            untuk mengubah penilaian butir ini.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {presetFraksi.map((fraksi) => {
              const nilai = Math.round(butir.bobotPoin * fraksi * 100) / 100;
              return (
                <button
                  key={fraksi}
                  type="button"
                  disabled={sibuk || modeBacaSaja}
                  onClick={() => {
                    setSkorInput((prev) => ({
                      ...prev,
                      [key]: String(nilai),
                    }));
                    void simpanSkor(idP, butir, nilai);
                  }}
                  className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                  {nilai}
                </button>
              );
            })}

            <input
              type="number"
              step="0.5"
              min={0}
              max={butir.bobotPoin}
              aria-label={`Skor ${peserta.namaSiswa} nomor ${butir.urutan}`}
              value={teksInput}
              onChange={(e) =>
                setSkorInput((prev) => ({ ...prev, [key]: e.target.value }))
              }
              className="h-9 w-24 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              placeholder={`0-${butir.bobotPoin}`}
            />

            <input
              type="text"
              aria-label={`Catatan untuk ${peserta.namaSiswa}`}
              value={catatanInput[key] ?? jwb?.catatanGuru ?? ""}
              onChange={(e) =>
                setCatatanInput((prev) => ({ ...prev, [key]: e.target.value }))
              }
              className="h-9 min-w-[160px] flex-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              placeholder="Catatan guru (opsional)"
            />

            <button
              type="button"
              disabled={sibuk || modeBacaSaja}
              onClick={() => {
                const angka = Number(teksInput);
                if (!Number.isFinite(angka)) {
                  setGalat("Masukkan angka skor yang valid.");
                  return;
                }
                void simpanSkor(idP, butir, angka);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Simpan</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/guru/ujian"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Kembali ke Jadwal Ujian</span>
          </Link>
          <h1 className="text-2xl font-bold text-foreground">
            {data.jadwal.namaPenilaian}
          </h1>
          <p className="text-xs text-muted-foreground">
            {data.jadwal.namaMapel} · Kelas {data.jadwal.tingkat}{" "}
            {data.jadwal.namaRombel} ·{" "}
            <span className="font-semibold text-foreground">
              Terhubung ke Penilaian: {data.jadwal.namaJenis} —{" "}
              {data.jadwal.jumlahTersinkron}/{data.jadwal.jumlahSiswaRombel}{" "}
              siswa masuk buku nilai
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/guru/ujian/${data.jadwal.idJadwal}/statistik`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3.5 py-2 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--portal-subtle)]"
          >
            <BarChart3 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-300" />
            <span>Statistik &amp; Analisis</span>
          </Link>
          <button
            type="button"
            disabled={sibuk || data.semesterTerkunci || modeBacaSaja}
            onClick={() => void sinkronSemua()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Sinkronkan ke Buku Nilai</span>
          </button>
        </div>
      </div>

      {modeBacaSaja ? (
        <div className="rounded-xl bg-amber-500/10 px-4 py-3 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:text-amber-200">
          Portal sedang dalam mode lihat saja. Anda tetap dapat meninjau jawaban
          dan statistik, namun penyimpanan skor, ralat kunci, dan sinkronisasi
          nilai dinonaktifkan.
        </div>
      ) : null}

      {data.semesterTerkunci ? (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 p-3.5 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
          <span>
            Semester ini sudah dikunci oleh admin sekolah. Anda tetap dapat
            memeriksa jawaban, namun pembaruan ke halaman Penilaian ditahan
            hingga kunci semester dibuka.
          </span>
        </div>
      ) : null}

      {pesan ? (
        <div className="rounded-xl bg-blue-500/10 px-4 py-2.5 text-xs font-medium text-blue-900 ring-1 ring-inset ring-blue-600/20 dark:text-blue-200">
          {pesan}
        </div>
      ) : null}
      {galat ? (
        <div className="rounded-xl bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
          {galat}
        </div>
      ) : null}

      <div className="portal-tab-strip inline-flex max-w-full flex-wrap gap-1">
        {(
          [
            [
              "pengawasan",
              jumlahTerkunciLive > 0
                ? `Pengawasan (${jumlahTerkunciLive} Terkunci)`
                : "Pengawasan",
            ],
            ["per_soal", "Koreksi per Soal"],
            ["per_siswa", "Koreksi per Siswa"],
            ["ralat_kunci", "Ralat Kunci & Bonus Soal"],
          ] as const
        ).map(([kunciTab, label]) => (
          <button
            key={kunciTab}
            type="button"
            onClick={() => setTab(kunciTab)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === kunciTab
                ? "bg-[var(--portal-surface)] text-foreground shadow-xs ring-1 ring-[var(--portal-border)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "pengawasan" ? (
        <TabPengawasanUjian
          idJadwal={data.jadwal.idJadwal}
          modeBacaSaja={modeBacaSaja}
          onPerubahan={muatUlang}
          onRingkasanTerkunci={setJumlahTerkunciLive}
        />
      ) : null}

      {tab === "per_soal" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={`${id}-pilih-butir`}
              className="text-xs font-semibold text-muted-foreground"
            >
              Pilih Nomor Soal:
            </label>
            <select
              id={`${id}-pilih-butir`}
              value={butirTerpilih?.idButir ?? ""}
              onChange={(e) => setIdButirAktif(e.target.value)}
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            >
              {data.butir.map((b) => (
                <option key={b.idButir} value={b.idButir}>
                  No. {b.urutan} ({LABEL_TIPE_BUTIR[b.tipe]} · Bobot{" "}
                  {b.bobotPoin}
                  {b.isAnulir ? " · ANULIR" : ""})
                </option>
              ))}
            </select>
          </div>

          {butirTerpilih ? (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Soal No. {butirTerpilih.urutan} (
                  {LABEL_TIPE_BUTIR[butirTerpilih.tipe]})
                </span>
                <span>Bobot {butirTerpilih.bobotPoin} poin</span>
              </div>
              <TeksSoal
                teks={butirTerpilih.pertanyaanTeks}
                className="text-sm"
              />
              {butirTerpilih.idGambarSoal ? (
                <button
                  type="button"
                  onClick={() =>
                    setFotoZoomUrl(
                      `/api/ujian/gambar/${butirTerpilih.idGambarSoal}`,
                    )
                  }
                  className="overflow-hidden rounded-xl border border-border bg-background p-1 text-left transition hover:border-primary"
                >
                  {/* biome-ignore lint/performance/noImgElement: gambar soal dari endpoint terautentikasi */}
                  <img
                    src={`/api/ujian/gambar/${butirTerpilih.idGambarSoal}`}
                    alt={`Gambar soal nomor ${butirTerpilih.urutan}`}
                    className="max-h-48 rounded-lg object-contain"
                  />
                </button>
              ) : null}
              {butirTerpilih.idVideoSoal ? (
                <PemutarVideoSoal
                  idVideo={butirTerpilih.idVideoSoal}
                  label={`Video soal nomor ${butirTerpilih.urutan}`}
                  compact
                />
              ) : null}
              {butirTerpilih.tipe === "uraian" ? (
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs text-foreground">
                  <strong>Pedoman Penskoran:</strong>{" "}
                  {(butirTerpilih.kunci as KunciUraian).pedomanPenskoran || "-"}
                </div>
              ) : butirTerpilih.tipe === "pg" ? (
                <p className="text-xs text-muted-foreground">
                  Kunci PG:{" "}
                  <strong className="text-foreground">
                    {(butirTerpilih.kunci as KunciPg).jawaban}
                  </strong>
                </p>
              ) : butirTerpilih.tipe === "isian_angka" ? (
                <p className="text-xs text-muted-foreground">
                  Kunci Angka:{" "}
                  <strong className="text-foreground">
                    {(butirTerpilih.kunci as KunciIsianAngka).nilai}
                  </strong>{" "}
                  (toleransi ±
                  {(butirTerpilih.kunci as KunciIsianAngka).toleransi})
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Variasi Kunci:{" "}
                  <strong className="text-foreground">
                    {(
                      butirTerpilih.kunci as KunciIsianSingkat
                    ).jawabanBenar.join(" | ")}
                  </strong>
                </p>
              )}
            </div>
          ) : null}

          {butirTerpilih ? (
            pesertaSudahMulai.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
                Belum ada siswa yang memulai atau mengumpulkan ujian ini.
              </p>
            ) : (
              <div className="space-y-3">
                {pesertaSudahMulai.map((p) =>
                  renderKartuKoreksi(p, butirTerpilih, "per_soal"),
                )}
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {tab === "per_siswa" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            {data.peserta.map((p) => {
              const aktif = p.idPeserta && p.idPeserta === idPesertaAktif;
              return (
                <button
                  key={p.idSiswa}
                  type="button"
                  disabled={!p.idPeserta}
                  onClick={() => {
                    if (p.idPeserta) setIdPesertaAktif(p.idPeserta);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                    aktif
                      ? "border-primary bg-primary/10"
                      : "border-border bg-card hover:bg-muted/50"
                  } disabled:opacity-60`}
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {p.namaSiswa}
                    </p>
                    <p className="text-muted-foreground">
                      {p.statusKoreksi.replace("_", " ")}
                      {p.kumpulAt ? ` · ${formatWaktuWib(p.kumpulAt)}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-foreground">
                      {p.skorAkhir !== null ? p.skorAkhir : "—"}
                    </p>
                    {p.disinkronNilaiAt ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-primary">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Buku Nilai</span>
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-3 lg:col-span-7">
            {pesertaTerpilih ? (
              data.butir.map((b) =>
                renderKartuKoreksi(pesertaTerpilih, b, "per_siswa"),
              )
            ) : (
              <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
                Pilih siswa yang sudah mengerjakan di sebelah kiri untuk melihat
                dan mengoreksi seluruh jawabannya.
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === "ralat_kunci" ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 p-3.5 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <span>
              Mengubah kunci PG atau menandai soal sebagai Bonus/Anulir akan
              menghitung ulang skor seluruh peserta secara otomatis dan
              memperbarui Buku Nilai.
            </span>
          </div>

          {data.butir.map((b) => (
            <div
              key={b.idButir}
              className="portal-card flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-foreground">
                    No. {b.urutan}
                  </span>
                  <span className="rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 text-muted-foreground">
                    {LABEL_TIPE_BUTIR[b.tipe]}
                  </span>
                  {b.isAnulir ? (
                    <span className="rounded-md bg-amber-500/12 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
                      Dianulir / Bonus
                    </span>
                  ) : null}
                </div>
                <p className="line-clamp-2 text-xs text-muted-foreground">
                  {b.pertanyaanTeks}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {b.tipe === "pg" && b.opsi ? (
                  <div className="flex items-center gap-1">
                    {b.opsi.map((o) => {
                      const sedangKunci =
                        (b.kunci as KunciPg).jawaban === o.kunci;
                      return (
                        <button
                          key={o.kunci}
                          type="button"
                          disabled={sibuk || modeBacaSaja}
                          onClick={() =>
                            setButirRalatKonfirmasi({
                              butir: b,
                              kunciPg: { jawaban: o.kunci },
                            })
                          }
                          className={`h-8 w-8 rounded-lg text-xs font-bold transition ${
                            sedangKunci
                              ? "bg-primary text-primary-foreground shadow-xs"
                              : "border border-[var(--portal-border)] bg-[var(--portal-subtle)] text-foreground hover:bg-muted"
                          }`}
                        >
                          {o.kunci}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={sibuk || modeBacaSaja}
                  onClick={() =>
                    setButirRalatKonfirmasi({
                      butir: b,
                      isAnulir: !b.isAnulir,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-subtle)] px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                  <span>{b.isAnulir ? "Aktifkan Kembali" : "Anulir Soal"}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <Dialog
        open={Boolean(fotoZoomUrl)}
        onOpenChange={(buka) => {
          if (!buka) setFotoZoomUrl(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Foto Kertas Cara Pengerjaan</DialogTitle>
            <DialogDescription>
              Lampiran foto jawaban siswa untuk soal uraian.
            </DialogDescription>
          </DialogHeader>
          {fotoZoomUrl ? (
            // biome-ignore lint/performance/noImgElement: foto jawaban uraian dari endpoint terautentikasi
            <img
              src={fotoZoomUrl}
              alt="Foto jawaban uraian siswa"
              className="max-h-[75vh] w-full rounded-xl object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(butirRalatKonfirmasi)}
        onOpenChange={(buka) => {
          if (!buka) setButirRalatKonfirmasi(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Ralat Soal &amp; Hitung Ulang</DialogTitle>
            <DialogDescription>
              {butirRalatKonfirmasi?.kunciPg
                ? `Ubah kunci jawaban PG Nomor ${butirRalatKonfirmasi.butir.urutan} menjadi ${butirRalatKonfirmasi.kunciPg.jawaban}? `
                : butirRalatKonfirmasi?.isAnulir
                  ? `Tandai soal Nomor ${butirRalatKonfirmasi?.butir.urutan} sebagai Bonus/Anulir? `
                  : `Aktifkan kembali soal Nomor ${butirRalatKonfirmasi?.butir.urutan}? `}
              Skor seluruh siswa pada paket ini akan dihitung ulang dan
              disinkronkan ke Buku Nilai.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setButirRalatKonfirmasi(null)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={sibuk}
              onClick={() => void jalankanRalatButir()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
            >
              Terapkan &amp; Hitung Ulang
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
