"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import {
  bangunWorkbookStatistikUjian,
  namaBerkasStatistikExcel,
} from "@/lib/ujian/ekspor-statistik-excel";
import type {
  AnalisisButirItem,
  StatistikUjianLengkap,
  StatusKktpSiswa,
} from "@/lib/ujian/statistik-ujian";
import { LABEL_TIPE_BUTIR } from "@/lib/validations/ujian-bank-soal";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

type TabStatistik = "ringkasan" | "peserta" | "butir";

function formatAngka(nilai: number | null, fallback = "—"): string {
  if (nilai === null) return fallback;
  return String(nilai).replace(".", ",");
}

function lencanaKesukaranKelas(
  kategori: AnalisisButirItem["kategoriKesukaran"],
): string {
  if (kategori === "Mudah") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }
  if (kategori === "Sedang") {
    return "bg-primary/15 text-primary";
  }
  if (kategori === "Sukar") {
    return "bg-destructive/15 text-destructive";
  }
  return "bg-muted text-muted-foreground";
}

export function WorkspaceStatistikUjian({
  dataAwal,
}: {
  dataAwal: StatistikUjianLengkap;
}) {
  const [tab, setTab] = useState<TabStatistik>("ringkasan");
  const [filterPeserta, setFilterPeserta] = useState<"semua" | StatusKktpSiswa>(
    "semua",
  );
  const [hanyaAnomali, setHanyaAnomali] = useState(false);
  const [pesanEkspor, setPesanEkspor] = useState<string | null>(null);
  const [galatEkspor, setGalatEkspor] = useState<string | null>(null);

  const maksBucket = useMemo(() => {
    const maks = Math.max(...dataAwal.kelas.sebaran.map((b) => b.jumlah), 0);
    return Math.max(1, maks);
  }, [dataAwal.kelas.sebaran]);

  const pesertaTersaring = useMemo(() => {
    if (filterPeserta === "semua") return dataAwal.peserta;
    return dataAwal.peserta.filter((p) => p.statusKktp === filterPeserta);
  }, [dataAwal.peserta, filterPeserta]);

  const butirTersaring = useMemo(() => {
    if (!hanyaAnomali) return dataAwal.butir;
    return dataAwal.butir.filter((b) => b.anomali.length > 0);
  }, [dataAwal.butir, hanyaAnomali]);

  function handleEksporExcel() {
    setPesanEkspor(null);
    setGalatEkspor(null);
    try {
      const bytes = bangunWorkbookStatistikUjian(dataAwal);
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const tautan = document.createElement("a");
      tautan.href = url;
      tautan.download = namaBerkasStatistikExcel(dataAwal.jadwal);
      document.body.appendChild(tautan);
      tautan.click();
      document.body.removeChild(tautan);
      URL.revokeObjectURL(url);
      setPesanEkspor(
        `Berkas "${namaBerkasStatistikExcel(dataAwal.jadwal)}" berhasil diunduh.`,
      );
    } catch (error) {
      console.error("[web-public] gagal ekspor statistik excel:", error);
      setGalatEkspor("Gagal membuat berkas Excel statistik.");
    }
  }

  const { jadwal, kelas } = dataAwal;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/guru/ujian"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Kembali ke Jadwal Ujian</span>
          </Link>
          <h1 className="text-2xl font-bold text-foreground">
            Statistik &amp; Analisis Butir: {jadwal.namaPenilaian}
          </h1>
          <p className="text-xs text-muted-foreground">
            {jadwal.namaMapel} · Kelas {jadwal.tingkat} {jadwal.namaRombel} ·{" "}
            {jadwal.namaJenis} ({jadwal.bobotPenilaian}%) · KKTP {kelas.kkm} ·
            Skala Maks {kelas.nilaiMaks}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/guru/ujian/${jadwal.idJadwal}/koreksi`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-primary" />
            <span>Koreksi &amp; Ralat Kunci</span>
          </Link>
          <button
            type="button"
            onClick={handleEksporExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-95"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Ekspor Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {pesanEkspor ? (
        <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-medium text-foreground">
          {pesanEkspor}
        </div>
      ) : null}
      {galatEkspor ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
          {galatEkspor}
        </div>
      ) : null}

      {dataAwal.jumlahAnomali > 0 ? (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-foreground">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">
                Terdeteksi {dataAwal.jumlahAnomali} butir soal dengan anomali
                statistik
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Butir soal memiliki tingkat benar di bawah 20% atau daya pembeda
                negatif. Periksa tab <strong>Analisis Butir</strong> untuk
                memastikan kunci jawaban sudah tepat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab("butir");
              setHanyaAnomali(true);
            }}
            className="rounded-xl border border-amber-500/40 bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Lihat Butir Anomali
          </button>
        </div>
      ) : null}

      {kelas.jumlahMenungguUraian > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Masih ada{" "}
            <strong className="text-foreground">
              {kelas.jumlahMenungguUraian} siswa
            </strong>{" "}
            yang menunggu koreksi soal uraian. Angka statistik di bawah dihitung
            dari {kelas.jumlahSelesai} siswa yang nilainya sudah selesai.
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Peserta Hadir
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {kelas.jumlahHadir}
            <span className="text-sm font-normal text-muted-foreground">
              /{kelas.totalSiswaRombel}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {kelas.jumlahSelesai} selesai dinilai
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Rata-rata Kelas
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {formatAngka(kelas.rataRata)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Skala maks {kelas.nilaiMaks}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Median
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {formatAngka(kelas.median)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Nilai tengah siswa
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Tertinggi / Terendah
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {formatAngka(kelas.tertinggi)}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              / {formatAngka(kelas.terendah)}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Rentang capaian
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Simpangan Baku
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {formatAngka(kelas.simpanganBaku)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Sebaran skor</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">
            Ketuntasan KKTP ({kelas.kkm})
          </p>
          <p className="mt-1 text-2xl font-bold text-primary">
            {formatAngka(kelas.persentaseTuntas)}%
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {kelas.jumlahTuntas} tuntas · {kelas.jumlahRemedial} remedial
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(
          [
            ["ringkasan", "Ringkasan & Remedial"],
            ["peserta", `Daftar Nilai Siswa (${dataAwal.peserta.length})`],
            ["butir", `Analisis Butir Soal (${dataAwal.butir.length})`],
          ] as const
        ).map(([kunciTab, label]) => (
          <button
            key={kunciTab}
            type="button"
            onClick={() => setTab(kunciTab)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === kunciTab
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "ringkasan" ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" />
                <h2 className="text-base font-bold text-foreground">
                  Histogram Sebaran Nilai
                </h2>
              </div>
              <span className="text-xs text-muted-foreground">
                Basis: {kelas.jumlahSelesai} siswa selesai dinilai
              </span>
            </div>

            {kelas.jumlahSelesai === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                Belum ada siswa yang selesai dinilai untuk menampilkan
                histogram.
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5 lg:grid-cols-10">
                {kelas.sebaran.map((bucket) => {
                  const tinggiPct = Math.round(
                    (bucket.jumlah / maksBucket) * 100,
                  );
                  return (
                    <div
                      key={bucket.label}
                      className="flex flex-col items-center gap-1.5 rounded-xl border border-border bg-background p-2.5"
                    >
                      <span className="text-xs font-bold text-foreground">
                        {bucket.jumlah}
                      </span>
                      <div className="flex h-24 w-full items-end justify-center rounded-lg bg-muted/60 p-1">
                        <div
                          className="w-full rounded-md bg-primary transition-all"
                          style={{
                            height: `${bucket.jumlah > 0 ? Math.max(10, tinggiPct) : 0}%`,
                          }}
                          title={`${bucket.label}: ${bucket.jumlah} siswa (${bucket.persentase}%)`}
                        />
                      </div>
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {bucket.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">
                  Perlu Remedial (&lt; {kelas.kkm})
                </h2>
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {kelas.daftarRemedial.length} siswa
                </span>
              </div>
              {kelas.daftarRemedial.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Tidak ada siswa di bawah KKTP pada data yang sudah selesai
                  dinilai.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {kelas.daftarRemedial.map((siswa) => (
                    <li
                      key={siswa.idSiswa}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-foreground">
                          {siswa.namaSiswa}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {siswa.nis ? `NIPD ${siswa.nis}` : "Tanpa NIPD"}
                        </p>
                      </div>
                      <span className="rounded-lg bg-destructive/10 px-2.5 py-1 text-xs font-bold text-destructive">
                        {formatAngka(siswa.skorAkhir)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">
                  Tuntas KKTP (&ge; {kelas.kkm})
                </h2>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {kelas.daftarTuntas.length} siswa
                </span>
              </div>
              {kelas.daftarTuntas.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Belum ada siswa yang mencapai KKTP.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {kelas.daftarTuntas.map((siswa) => (
                    <li
                      key={siswa.idSiswa}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-foreground">
                          {siswa.namaSiswa}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {siswa.nis ? `NIPD ${siswa.nis}` : "Tanpa NIPD"}
                        </p>
                      </div>
                      <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        {formatAngka(siswa.skorAkhir)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {kelas.daftarBelumSelesai.length > 0 ? (
            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-muted-foreground" />
                  <h2 className="text-sm font-bold text-foreground">
                    Belum Selesai / Belum Mengerjakan
                  </h2>
                </div>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                  {kelas.daftarBelumSelesai.length} siswa
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {kelas.daftarBelumSelesai.map((s) => (
                  <span
                    key={s.idSiswa}
                    className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                  >
                    {s.namaSiswa}{" "}
                    <span className="text-muted-foreground">
                      ({s.statusKoreksi.replace("_", " ")})
                    </span>
                  </span>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "peserta" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["semua", `Semua (${dataAwal.peserta.length})`],
                ["tuntas", `Tuntas (${kelas.jumlahTuntas})`],
                ["remedial", `Perlu Remedial (${kelas.jumlahRemedial})`],
                [
                  "belum_selesai",
                  `Belum Selesai (${kelas.daftarBelumSelesai.length})`,
                ],
              ] as const
            ).map(([kunciFilter, label]) => (
              <button
                key={kunciFilter}
                type="button"
                onClick={() => setFilterPeserta(kunciFilter)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  filterPeserta === kunciFilter
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">No</th>
                  <th className="px-4 py-3 font-semibold">Nama Siswa</th>
                  <th className="px-4 py-3 font-semibold">NIPD / NISN</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Waktu Kumpul</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Pindah Tab
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">Skor</th>
                  <th className="px-4 py-3 font-semibold">Ketuntasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pesertaTersaring.map((siswa, idx) => (
                  <tr key={siswa.idSiswa} className="hover:bg-muted/30">
                    <td className="px-4 py-3 text-muted-foreground">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold text-foreground">
                      {siswa.namaSiswa}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {siswa.nis ?? "-"}
                      {siswa.nisn ? ` / ${siswa.nisn}` : ""}
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {siswa.statusKoreksi.replace("_", " ")}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {siswa.kumpulAt ? formatWaktuWib(siswa.kumpulAt) : "-"}
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground">
                      {siswa.jumlahPindahTab}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-foreground">
                      {formatAngka(siswa.skorAkhir)}
                    </td>
                    <td className="px-4 py-3">
                      {siswa.statusKktp === "tuntas" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Tuntas</span>
                        </span>
                      ) : siswa.statusKktp === "remedial" ? (
                        <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 font-semibold text-destructive">
                          Remedial
                        </span>
                      ) : (
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                          Belum Selesai
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "butir" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setHanyaAnomali(false)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  !hanyaAnomali
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                Semua Butir ({dataAwal.butir.length})
              </button>
              <button
                type="button"
                onClick={() => setHanyaAnomali(true)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  hanyaAnomali
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                Anomali ({dataAwal.jumlahAnomali})
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              P &gt; 0,70 Mudah · 0,30–0,70 Sedang · &lt; 0,30 Sukar
            </p>
          </div>

          {butirTersaring.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
              {hanyaAnomali
                ? "Tidak ada butir soal dengan anomali."
                : "Paket soal belum memiliki butir soal."}
            </div>
          ) : (
            <div className="space-y-4">
              {butirTersaring.map((item) => (
                <article
                  key={item.idButir}
                  className="space-y-3 rounded-2xl border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg bg-muted px-2.5 py-1 font-bold text-foreground">
                        No. {item.urutan}
                      </span>
                      <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                        {LABEL_TIPE_BUTIR[item.tipe]} · Bobot {item.bobotPoin}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${lencanaKesukaranKelas(item.kategoriKesukaran)}`}
                      >
                        {item.kategoriKesukaran}
                        {item.tingkatKesukaran !== null
                          ? ` (P = ${formatAngka(item.tingkatKesukaran)})`
                          : ""}
                      </span>
                      {item.dayaPembeda !== null ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            item.dayaPembeda < 0
                              ? "bg-destructive/15 text-destructive"
                              : "bg-muted text-foreground"
                          }`}
                        >
                          D = {formatAngka(item.dayaPembeda)}
                        </span>
                      ) : null}
                    </div>

                    <span className="text-xs text-muted-foreground">
                      Benar:{" "}
                      <strong className="text-foreground">
                        {item.jumlahBenar}
                      </strong>
                      /{item.jumlahPeserta} · Kunci:{" "}
                      <strong className="text-foreground">
                        {item.kunciRingkas}
                      </strong>
                    </span>
                  </div>

                  {item.anomali.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-foreground">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{item.anomali.join(" ")}</span>
                      </div>
                      <Link
                        href={`/guru/ujian/${jadwal.idJadwal}/koreksi`}
                        className="font-semibold text-primary hover:underline"
                      >
                        Ralat di Koreksi →
                      </Link>
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-border bg-background p-3.5 text-sm">
                    <TeksSoal teks={item.pertanyaanTeks} />
                    {item.idGambarSoal ? (
                      <div className="mt-2">
                        {/* biome-ignore lint/performance/noImgElement: gambar soal dari endpoint terautentikasi */}
                        <img
                          src={`/api/ujian/gambar/${item.idGambarSoal}`}
                          alt={`Gambar soal nomor ${item.urutan}`}
                          className="max-h-44 rounded-lg border border-border object-contain"
                        />
                      </div>
                    ) : null}
                  </div>

                  {item.distribusiPg && item.distribusiPg.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Analisis Pengecoh (Distractor) Pilihan Ganda
                      </p>
                      <div className="space-y-1.5">
                        {item.distribusiPg.map((opsi) => (
                          <div
                            key={opsi.kunci}
                            className={`rounded-xl border p-2.5 text-xs ${
                              opsi.adalahKunci
                                ? "border-emerald-500/40 bg-emerald-500/10"
                                : opsi.melebihiKunci
                                  ? "border-amber-500/40 bg-amber-500/10"
                                  : "border-border bg-background"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-foreground">
                                  {opsi.kunci}.
                                </span>
                                <span className="text-foreground">
                                  {opsi.teks || "(Gambar opsi)"}
                                </span>
                                {opsi.adalahKunci ? (
                                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    Kunci
                                  </span>
                                ) : opsi.melebihiKunci ? (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    Pengecoh Kuat
                                  </span>
                                ) : null}
                              </div>
                              <span className="font-semibold text-foreground">
                                {formatAngka(opsi.persentase)}% (
                                {opsi.jumlahPemilih})
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full ${
                                  opsi.adalahKunci
                                    ? "bg-emerald-600 dark:bg-emerald-400"
                                    : opsi.melebihiKunci
                                      ? "bg-amber-600 dark:bg-amber-400"
                                      : "bg-primary/60"
                                }`}
                                style={{ width: `${opsi.persentase}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : item.tipe === "isian_angka" ||
                    item.tipe === "isian_singkat" ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-muted-foreground">
                        5 Jawaban Salah Tersering
                      </p>
                      {item.jawabanSalahTersering.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Tidak ada jawaban salah yang tercatat.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {item.jawabanSalahTersering.map((jwb) => (
                            <span
                              key={jwb.teks}
                              className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                            >
                              &ldquo;{jwb.teks}&rdquo;{" "}
                              <strong className="text-destructive">
                                ({jwb.jumlah} siswa ·{" "}
                                {formatAngka(jwb.persentase)}
                                %)
                              </strong>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Rata-rata skor uraian:{" "}
                      <strong className="text-foreground">
                        {formatAngka(item.rataRataPoin)} / {item.bobotPoin}
                      </strong>
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
