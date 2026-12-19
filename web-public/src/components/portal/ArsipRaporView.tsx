"use client";

import { useState } from "react";
import type { RaporBundleData } from "@/lib/rapor/rapor-bundle";
import {
  buatPdfRaporAkhir,
  buatPdfRaporKokurikuler,
  type GayaCetakRapor,
  type UkuranKertasRapor,
} from "@/lib/rapor/rapor-pdf";
import type { LegerItem } from "@/lib/services/wali-data";
import { labelKelompokMapel } from "@/lib/validations/jenjang";

interface Props {
  raporList: RaporBundleData[];
  legerFallback?: LegerItem[];
  idSiswa: string;
}

function triggerDownloadPdf(buf: ArrayBuffer, filename: string) {
  const blob = new Blob([buf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ArsipRaporView({
  raporList,
  legerFallback = [],
  idSiswa,
}: Props) {
  const [sibukKey, setSibukKey] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [gayaCetak, setGayaCetak] = useState<GayaCetakRapor>("resmi_dinas");
  const [ukuranKertas, setUkuranKertas] = useState<UkuranKertasRapor>("a4");

  const periodeSudahAda = new Set(
    raporList.map((r) => `${r.nama_tahun}|${r.semester}`),
  );
  const legerLama = legerFallback.filter(
    (l) => !periodeSudahAda.has(`${l.namaTahun}|${l.semester}`),
  );

  async function unduhPdf(
    bundle: RaporBundleData,
    jenis: "akhir" | "kokurikuler",
  ) {
    const key = `${bundle.id_tahun_ajaran}-${bundle.semester}-${jenis}`;
    setSibukKey(key);
    setGalat(null);
    try {
      const opsiCetak = { gaya: gayaCetak, kertas: ukuranKertas };
      const buf =
        jenis === "akhir"
          ? await buatPdfRaporAkhir(bundle, idSiswa, opsiCetak)
          : await buatPdfRaporKokurikuler(bundle, idSiswa, opsiCetak);
      const slug =
        `${jenis === "akhir" ? "rapor" : "rapor-kokurikuler"}-${bundle.nama_tahun}-${bundle.semester}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-");
      triggerDownloadPdf(buf, `${slug}.pdf`);
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal membuat PDF rapor.");
    } finally {
      setSibukKey(null);
    }
  }

  if (raporList.length === 0 && legerLama.length === 0) {
    return (
      <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
        Belum ada arsip rapor resmi yang dipublikasikan oleh sekolah.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {galat && (
        <div
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          role="alert"
        >
          {galat}
        </div>
      )}

      {raporList.map((bundle) => {
        const siswa = bundle.siswa[0];
        const had = bundle.kehadiran[0];
        const cat = bundle.catatan_wali[0];
        const keyAkhir = `${bundle.id_tahun_ajaran}-${bundle.semester}-akhir`;
        const keyKok = `${bundle.id_tahun_ajaran}-${bundle.semester}-kokurikuler`;

        return (
          <article
            className="portal-card space-y-5 p-5 sm:p-6"
            key={`${bundle.id_tahun_ajaran}-${bundle.semester}-v${bundle.versi ?? 1}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--portal-border)] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">
                    {bundle.nama_tahun} · Semester {bundle.semester}
                  </h2>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Resmi · v{bundle.versi ?? 1}
                  </span>
                  {bundle.jenjang && (
                    <span className="rounded-full bg-[var(--portal-subtle)] px-2.5 py-0.5 text-xs text-muted-foreground">
                      {bundle.jenjang} · {bundle.rombel.nama_rombel}
                      {bundle.rombel.fase
                        ? ` (Fase ${bundle.rombel.fase})`
                        : ""}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {siswa?.nama_lengkap} · NIS {siswa?.nis ?? "-"} · NISN{" "}
                  {siswa?.nisn ?? "-"}
                  {bundle.sha256_hash
                    ? ` · SHA256: ${bundle.sha256_hash.slice(0, 12)}`
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Gaya cetak PDF rapor"
                  className="min-h-11 rounded-xl border border-[var(--portal-border)] bg-transparent px-3 text-xs font-medium text-foreground"
                  onChange={(e) =>
                    setGayaCetak(e.target.value as GayaCetakRapor)
                  }
                  value={gayaCetak}
                >
                  <option value="resmi_dinas">Resmi Dinas (Hemat Tinta)</option>
                  <option value="modern_digital">Modern Digital</option>
                </select>
                <select
                  aria-label="Ukuran kertas PDF rapor"
                  className="min-h-11 rounded-xl border border-[var(--portal-border)] bg-transparent px-3 text-xs font-medium text-foreground"
                  onChange={(e) =>
                    setUkuranKertas(e.target.value as UkuranKertasRapor)
                  }
                  value={ukuranKertas}
                >
                  <option value="a4">A4 (210×297 mm)</option>
                  <option value="f4">F4 (215×330 mm)</option>
                </select>
                <button
                  className="inline-flex min-h-11 items-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  disabled={sibukKey !== null}
                  onClick={() => void unduhPdf(bundle, "akhir")}
                  type="button"
                >
                  {sibukKey === keyAkhir
                    ? "Menyiapkan PDF..."
                    : "Unduh PDF Rapor"}
                </button>
                {bundle.kokurikuler.length > 0 && (
                  <button
                    className="inline-flex min-h-11 items-center rounded-xl border border-[var(--portal-border)] px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-[var(--portal-subtle)] disabled:opacity-50"
                    disabled={sibukKey !== null}
                    onClick={() => void unduhPdf(bundle, "kokurikuler")}
                    type="button"
                  >
                    {sibukKey === keyKok
                      ? "Menyiapkan..."
                      : "Unduh PDF Kokurikuler"}
                  </button>
                )}
              </div>
            </div>

            {/* Nilai Intrakurikuler */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-[var(--portal-border)] text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Mata Pelajaran</th>
                    <th className="py-2 pr-3 text-center">Nilai</th>
                    <th className="py-2 pr-3 text-center">Predikat</th>
                    <th className="py-2">Capaian Kompetensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--portal-border)]">
                  {bundle.mapel.map((m) => {
                    const n = bundle.nilai_mapel.find(
                      (x) => x.id_mapel === m.id_mapel,
                    );
                    return (
                      <tr key={m.id_mapel}>
                        <td className="py-2.5 pr-3 align-top">
                          <div className="font-medium text-foreground">
                            {m.nama_mapel}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {labelKelompokMapel(m.kelompok, bundle.jenjang)}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-center align-top font-bold tabular-nums text-foreground">
                          {n?.nilai_akhir ?? "-"}
                        </td>
                        <td className="py-2.5 pr-3 text-center align-top text-muted-foreground">
                          {n?.predikat || "-"}
                        </td>
                        <td className="py-2.5 align-top text-xs leading-relaxed text-muted-foreground">
                          {n?.deskripsi_tertinggi && (
                            <p>{n.deskripsi_tertinggi}</p>
                          )}
                          {n?.deskripsi_terendah && (
                            <p className="mt-1">{n.deskripsi_terendah}</p>
                          )}
                          {!n?.deskripsi_tertinggi &&
                            !n?.deskripsi_terendah &&
                            "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Ringkasan Ekskul, PKL (SMK), Fisik (SD), Kehadiran & Catatan */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="portal-panel p-3.5 text-xs space-y-1.5">
                <h3 className="font-semibold text-foreground">
                  Ketidakhadiran (Leger Beku)
                </h3>
                <p className="text-muted-foreground">
                  Sakit: <strong>{had?.sakit ?? 0}</strong> hari · Izin:{" "}
                  <strong>{had?.izin ?? 0}</strong> hari · Alfa:{" "}
                  <strong>{had?.alfa ?? 0}</strong> hari
                </p>
                {bundle.ekskul.length > 0 && (
                  <div className="pt-2">
                    <h4 className="font-semibold text-foreground">
                      Ekstrakurikuler
                    </h4>
                    <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                      {bundle.ekskul.map((e, i) => (
                        <li key={`${e.nama_ekskul}-${i}`}>
                          {e.nama_ekskul}: {e.predikat ?? "-"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="portal-panel p-3.5 text-xs space-y-1.5">
                <h3 className="font-semibold text-foreground">
                  Catatan Wali Kelas
                </h3>
                <p className="text-muted-foreground">
                  {cat?.catatan_wali || "Tidak ada catatan khusus."}
                </p>
                {bundle.semester === "Genap" && cat?.keputusan && (
                  <p className="pt-1 font-semibold text-emerald-700 dark:text-emerald-300">
                    Keputusan: {cat.keputusan}
                    {cat.tujuan_kelas ? ` (${cat.tujuan_kelas})` : ""}
                  </p>
                )}
              </div>
            </div>
          </article>
        );
      })}

      {/* Fallback Leger Kehadiran untuk semester lama sebelum rapor_snapshot */}
      {legerLama.map((item, urutan) => (
        <article
          className="portal-card p-5 sm:p-6"
          key={`${item.namaTahun}-${item.semester}-${urutan}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-foreground">
                {item.namaTahun} · Semester {item.semester} (Rekap Kehadiran)
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Dari {item.totalHariEfektif} hari efektif sekolah
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {item.persenKehadiran.toFixed(1)}%
              </p>
              <p className="text-[11px] font-medium text-muted-foreground">
                Tingkat Kehadiran
              </p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="portal-panel p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Hadir
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                {item.hadir}
              </dd>
            </div>
            <div className="portal-panel p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Izin
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                {item.izin}
              </dd>
            </div>
            <div className="portal-panel p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Sakit
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                {item.sakit}
              </dd>
            </div>
            <div className="portal-panel p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Alfa
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                {item.alfa}
              </dd>
            </div>
            <div className="portal-panel p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Dispensasi
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground tabular-nums">
                {item.dispensasi}
              </dd>
            </div>
          </dl>
        </article>
      ))}
    </div>
  );
}
