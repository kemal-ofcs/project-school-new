"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { saveFileWithPicker } from "@/lib/client/download";
import { type BahanErapor, getBahanErapor } from "@/lib/gateways/grades";
import {
  getPreflightRaporGateway,
  getRaporBundleGateway,
  listEraporProfilesGateway,
  notifyWaRaporGateway,
  publishRaporGateway,
  saveEraporProfileGateway,
  unpublishRaporGateway,
} from "@/lib/gateways/rapor";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { buatXlsxLegerNilai } from "@/lib/rapor/leger-export";
import type { RaporBundleData } from "@/lib/rapor/rapor-bundle";
import {
  buatPdfLegerNilai,
  buatPdfRaporAkhir,
  buatPdfRaporKokurikuler,
  buatPdfRaporSts,
  type GayaCetakRapor,
  type UkuranKertasRapor,
} from "@/lib/rapor/rapor-pdf";
import {
  buatBufferXlsxProfil,
  buatBundelZipErapor,
  PEMETAAN_BAWAAN,
  type PemetaanErapor,
  susunErapor,
  teksBertab,
} from "@/lib/validations/erapor";
import {
  type EraporExportProfileItem,
  pilihProfilUntukJenjang,
} from "@/lib/validations/erapor-profile";
import { hitungSemesterIdDapodik } from "@/lib/validations/jenjang";
import type { HasilPreflightRapor } from "@/lib/validations/rapor-preflight";
import type { Semester } from "@/types/grades";

interface Props {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  bolehPublish: boolean;
  bolehAturMapper: boolean;
}

function namaAman(prefix: string, bundle: RaporBundleData, ext: string) {
  return `${prefix}-${bundle.rombel.nama_rombel}-${bundle.nama_tahun}-${bundle.semester}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .concat(`.${ext}`);
}

export function JembatanEraporWorkspace({
  idTahunAjaran,
  semester,
  idRombel,
  bolehPublish,
  bolehAturMapper,
}: Props) {
  const uid = useId();
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const isSubmittingRef = useRef(false);

  const [preflight, setPreflight] = useState<HasilPreflightRapor | null>(null);
  const [bundle, setBundle] = useState<RaporBundleData | null>(null);
  const [bahan, setBahan] = useState<BahanErapor | null>(null);
  const [profiles, setProfiles] = useState<EraporExportProfileItem[]>([]);
  const [kodeProfile, setKodeProfile] = useState("");
  const [pemetaan, setPemetaan] = useState<PemetaanErapor>(PEMETAAN_BAWAAN);
  const [idMapelEkspor, setIdMapelEkspor] = useState("");
  const [idSiswaCetak, setIdSiswaCetak] = useState("");
  const [gayaCetak, setGayaCetak] = useState<GayaCetakRapor>("resmi_dinas");
  const [ukuranKertas, setUkuranKertas] = useState<UkuranKertasRapor>("a4");

  const [memuat, setMemuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);

  const [modalMapper, setModalMapper] = useState(false);
  const [mapperJson, setMapperJson] = useState("");
  const [mapperNama, setMapperNama] = useState("");

  const muat = useCallback(async () => {
    if (!idTahunAjaran || !idRombel) {
      setPreflight(null);
      setBundle(null);
      setBahan(null);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const [pf, bdl, bhn, prf] = await Promise.all([
        getPreflightRaporGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        }),
        getRaporBundleGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        }),
        getBahanErapor(idTahunAjaran, semester, idRombel),
        listEraporProfilesGateway(),
      ]);
      setPreflight(pf);
      setBundle(bdl);
      setBahan(bhn);
      setProfiles(prf.items);
      const cocok = pilihProfilUntukJenjang(prf.items, bdl.jenjang);
      if (cocok) {
        setKodeProfile((prev) =>
          prf.items.some((p) => p.kode_profile === prev)
            ? prev
            : cocok.kode_profile,
        );
      }
      const aktifIds = bhn.jenis
        .filter((j) => j.is_aktif === 1)
        .map((j) => j.id_jenis);
      setPemetaan((lama) => ({
        lm: aktifIds.includes(lama.lm) ? lama.lm : (aktifIds[0] ?? lama.lm),
        sts: aktifIds.includes(lama.sts) ? lama.sts : (aktifIds[0] ?? lama.sts),
        sas: aktifIds.includes(lama.sas) ? lama.sas : (aktifIds[0] ?? lama.sas),
      }));
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal memuat data Jembatan e-Rapor & Cetak.",
      );
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const profilDipilih = useMemo(
    () =>
      profiles.find((p) => p.kode_profile === kodeProfile) ??
      pilihProfilUntukJenjang(profiles, bundle?.jenjang),
    [profiles, kodeProfile, bundle?.jenjang],
  );

  async function unduhBlob(
    bytes: Uint8Array | ArrayBuffer,
    filename: string,
    mime: string,
    description: string,
    ext: string,
  ) {
    const ab =
      bytes instanceof ArrayBuffer
        ? bytes
        : bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          );
    const res = await saveFileWithPicker(
      new Blob([ab as ArrayBuffer], { type: mime }),
      filename,
      {
        description,
        accept: { [mime]: [ext] },
      },
    );
    if (res.sukses) {
      setKabar(`Berkas ${res.filename ?? filename} tersimpan.`);
    } else if (!res.cancelled) {
      setGalat("Berkas tidak bisa disimpan.");
    }
  }

  async function handleEksporErapor(format: "xlsx" | "zip" | "txt") {
    if (!bahan || !bundle || !profilDipilih || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setKabar(null);
    try {
      if (format === "xlsx") {
        const bytes = buatBufferXlsxProfil(
          bahan,
          profilDipilih,
          pemetaan,
          idMapelEkspor || null,
        );
        await unduhBlob(
          bytes,
          namaAman(
            `erapor-${profilDipilih.jenjang.toLowerCase()}`,
            bundle,
            "xlsx",
          ),
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Excel e-Rapor (*.xlsx)",
          ".xlsx",
        );
      } else if (format === "zip") {
        const bytes = buatBundelZipErapor(bahan, profilDipilih, pemetaan);
        await unduhBlob(
          bytes,
          namaAman(
            `bundel-erapor-${profilDipilih.jenjang.toLowerCase()}`,
            bundle,
            "zip",
          ),
          "application/zip",
          "Arsip ZIP (*.zip)",
          ".zip",
        );
      } else {
        const berkas = susunErapor(bahan, pemetaan, idMapelEkspor || null);
        const res = await saveFileWithPicker(
          new Blob([teksBertab(berkas)], { type: "text/plain;charset=utf-8" }),
          namaAman("erapor", bundle, "txt"),
          {
            description: "Teks bertab (*.txt)",
            accept: { "text/plain": [".txt"] },
          },
        );
        if (res.sukses)
          setKabar(`Berkas ${res.filename ?? "erapor.txt"} tersimpan.`);
      }
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal mengekspor e-Rapor.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function handleCetak(
    jenis: "sts" | "akhir" | "kokurikuler" | "leger-pdf" | "leger-xlsx",
  ) {
    if (!bundle || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    setKabar(null);
    try {
      const targetSiswa = idSiswaCetak || null;
      const opsiCetak = { gaya: gayaCetak, kertas: ukuranKertas };
      if (jenis === "sts") {
        const pdf = await buatPdfRaporSts(bundle, targetSiswa, opsiCetak);
        await unduhBlob(
          pdf,
          namaAman("rapor-sts", bundle, "pdf"),
          "application/pdf",
          "Dokumen PDF (*.pdf)",
          ".pdf",
        );
      } else if (jenis === "akhir") {
        const pdf = await buatPdfRaporAkhir(bundle, targetSiswa, opsiCetak);
        await unduhBlob(
          pdf,
          namaAman("rapor-akhir", bundle, "pdf"),
          "application/pdf",
          "Dokumen PDF (*.pdf)",
          ".pdf",
        );
      } else if (jenis === "kokurikuler") {
        const pdf = await buatPdfRaporKokurikuler(
          bundle,
          targetSiswa,
          opsiCetak,
        );
        await unduhBlob(
          pdf,
          namaAman("rapor-kokurikuler", bundle, "pdf"),
          "application/pdf",
          "Dokumen PDF (*.pdf)",
          ".pdf",
        );
      } else if (jenis === "leger-pdf") {
        const pdf = await buatPdfLegerNilai(bundle, opsiCetak);
        await unduhBlob(
          pdf,
          namaAman("leger-nilai", bundle, "pdf"),
          "application/pdf",
          "Dokumen PDF (*.pdf)",
          ".pdf",
        );
      } else {
        const xlsx = buatXlsxLegerNilai(bundle);
        await unduhBlob(
          xlsx,
          namaAman("leger-nilai", bundle, "xlsx"),
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Excel Spreadsheet (*.xlsx)",
          ".xlsx",
        );
      }
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal membuat berkas cetak.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function handlePublish(publik: boolean) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      if (publik) {
        await publishRaporGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        });
        setKabar("Rapor Beku berhasil dipublikasikan ke Portal Wali & Siswa.");
      } else {
        await unpublishRaporGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        });
        setKabar("Publikasi rapor ditarik kembali.");
      }
      await muat();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal mengubah status publikasi.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  async function handleNotifyWa() {
    const ok = await konfirmasi({
      title: "Kirim Pengumuman Terbit Rapor (WA)",
      description:
        "Antrekan pesan WhatsApp pemberitahuan terbit rapor untuk seluruh siswa aktif di rombel ini yang memiliki nomor WA wali?",
      preserved:
        "Pesan tidak akan dikirim ganda pada versi rapor yang sama. Pastikan sakelar Pengumuman Terbit Rapor aktif.",
      confirmLabel: "Antrekan Pengumuman WA",
      tone: "info",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      const res = await notifyWaRaporGateway({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setKabar(
        `Antrean WA rapor: ${res.diantrekan} pesan diantrekan (${res.dilewati_duplikat} duplikat, ${res.dilewati_tanpa_nomor} tanpa nomor WA).`,
      );
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal mengantrekan pengumuman WA rapor.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  function bukaEditorMapper() {
    if (!profilDipilih) return;
    setMapperNama(profilDipilih.nama_profile);
    setMapperJson(
      JSON.stringify(
        {
          nama_sheet: profilDipilih.nama_sheet,
          baris_header: profilDipilih.baris_header,
          baris_mulai_data: profilDipilih.baris_mulai_data,
          maks_karakter_deskripsi: profilDipilih.maks_karakter_deskripsi,
          prefix_rows: profilDipilih.prefix_rows,
          kolom: profilDipilih.kolom,
        },
        null,
        2,
      ),
    );
    setModalMapper(true);
  }

  async function simpanMapper(e: React.FormEvent) {
    e.preventDefault();
    if (!profilDipilih || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      const cfg = JSON.parse(mapperJson);
      await saveEraporProfileGateway({
        id_profile: profilDipilih.id_profile,
        kode_profile: profilDipilih.kode_profile,
        nama_profile: mapperNama,
        jenjang: profilDipilih.jenjang,
        versi_template: profilDipilih.versi_template,
        is_aktif: 1,
        config: cfg,
      });
      setModalMapper(false);
      setKabar(
        `Profil mapper ${profilDipilih.kode_profile} berhasil diperbarui.`,
      );
      await muat();
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan profil mapper JSON.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  if (!idTahunAjaran || !idRombel) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Pilih Tahun Ajaran, Semester, dan Rombel untuk membuka Jembatan e-Rapor
        & Cetak Resmi.
      </div>
    );
  }

  if (memuat && !bundle) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Menyiapkan data Jembatan e-Rapor, Pra-Validasi & Cetak PDF...
      </div>
    );
  }

  const jenisAktif = bahan?.jenis.filter((j) => j.is_aktif === 1) ?? [];

  return (
    <div className="space-y-4">
      {galat && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-950/60 px-4 py-3 text-sm text-rose-100"
          role="alert"
        >
          <span>{galat}</span>
          <button
            className="text-xs underline"
            onClick={() => setGalat(null)}
            type="button"
          >
            Tutup
          </button>
        </div>
      )}
      {kabar && (
        <output className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-100">
          <span>{kabar}</span>
          <button
            className="text-xs underline"
            onClick={() => setKabar(null)}
            type="button"
          >
            Tutup
          </button>
        </output>
      )}

      {/* Panel 1: Pra-Validasi (Pre-flight Check) */}
      <section className="rounded-xl border border-white/10 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              1. Pra-Validasi Rapor & Ekspor (Pre-flight Check)
            </h2>
            <p className="text-xs text-slate-400">
              Memeriksa kelengkapan NISN, nilai mapel wajib, batas karakter
              deskripsi, leger beku, dan keputusan kenaikan kelas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {preflight && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  preflight.lolos
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {preflight.lolos
                  ? "Siap Beku / Ekspor"
                  : `${preflight.errors.length} Error Memblokir`}
              </span>
            )}
            <button
              className="min-h-11 rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
              disabled={memuat}
              onClick={() => void muat()}
              type="button"
            >
              Periksa Ulang
            </button>
          </div>
        </div>

        {preflight && preflight.errors.length > 0 && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 p-3 text-xs text-rose-100 space-y-1">
            <p className="font-semibold">
              Syarat Wajib Belum Terpenuhi (Memblokir Pembekuan):
            </p>
            <ul className="list-disc pl-5 space-y-1">
              {preflight.errors.map((e) => (
                <li key={e.kode}>
                  {e.pesan}
                  {e.detail.length > 0 ? ` (${e.detail.join(", ")})` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {preflight && preflight.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/40 p-3 text-xs text-amber-100 space-y-1">
            <p className="font-semibold">
              Peringatan (Opsional, Boleh Lanjut):
            </p>
            <ul className="list-disc pl-5 space-y-1">
              {preflight.warnings.map((w) => (
                <li key={w.kode}>{w.pesan}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Panel 2: Jembatan Ekspor e-Rapor 4 Jenjang */}
      <section className="rounded-xl border border-white/10 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              2. Jembatan Ekspor e-Rapor 4 Jenjang (.xlsx / Bundel .zip)
            </h2>
            <p className="text-xs text-slate-400">
              Format otomatis menyesuaikan jenjang unit (
              {bundle?.jenjang || "Umum"}). NISN dijaga sebagai teks agar nol
              depan tidak hilang.
            </p>
          </div>
          {bolehAturMapper && profilDipilih && (
            <button
              className="min-h-11 rounded-lg border border-sky-400/40 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-950/40"
              onClick={bukaEditorMapper}
              type="button"
            >
              Kelola Profil Mapper (Superadmin)
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-profil`}
            >
              Profil Mapper e-Rapor
            </label>
            <select
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-profil`}
              onChange={(e) => setKodeProfile(e.target.value)}
              value={profilDipilih?.kode_profile ?? ""}
            >
              {profiles.map((p) => (
                <option key={p.kode_profile} value={p.kode_profile}>
                  [{p.jenjang}] {p.nama_profile}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-mapel`}
            >
              Mata Pelajaran (.xlsx/.txt)
            </label>
            <PilihCari
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-mapel`}
              onChange={(e) => setIdMapelEkspor(e.target.value)}
              value={idMapelEkspor}
            >
              <option value="">Semua Mapel ({bahan?.mapel.length ?? 0})</option>
              {(bahan?.mapel ?? []).map((m) => (
                <option key={m.id_mapel} value={m.id_mapel}>
                  {m.nama_mapel}
                </option>
              ))}
            </PilihCari>
          </div>
          {(
            [
              ["lm", "Jenis Sumatif LM"],
              ["sts", "Jenis STS"],
            ] as const
          ).map(([k, lbl]) => (
            <div key={k}>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-${k}`}
              >
                {lbl}
              </label>
              <select
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-${k}`}
                onChange={(e) =>
                  setPemetaan((prev) => ({ ...prev, [k]: e.target.value }))
                }
                value={pemetaan[k]}
              >
                {jenisAktif.map((j) => (
                  <option key={j.id_jenis} value={j.id_jenis}>
                    {j.nama}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="min-h-11 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-on-accent hover:bg-sky-600 disabled:opacity-50"
            disabled={sibuk || !bahan || !profilDipilih}
            onClick={() => void handleEksporErapor("xlsx")}
            type="button"
          >
            Ekspor Jembatan e-Rapor (.xlsx)
          </button>
          {bundle?.nama_tahun ? (
            <span className="inline-flex min-h-11 items-center rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200">
              Semester ID:{" "}
              {hitungSemesterIdDapodik(bundle.nama_tahun, semester) ??
                "Belum valid"}
            </span>
          ) : null}
          <button
            className="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-on-accent hover:bg-indigo-500 disabled:opacity-50"
            disabled={sibuk || !bahan || !profilDipilih}
            onClick={() => void handleEksporErapor("zip")}
            type="button"
          >
            Unduh Bundel Rombel (.zip)
          </button>
          <button
            className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            disabled={sibuk || !bahan}
            onClick={() => void handleEksporErapor("txt")}
            type="button"
          >
            Unduh Teks Bertab (.txt)
          </button>
        </div>
      </section>

      {/* Panel 3: Cetak PDF Resmi & Leger Nilai */}
      <section className="rounded-xl border border-white/10 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              3. Cetak Rapor PDF Resmi & Leger Nilai (Offline 3 Platform)
            </h2>
            <p className="text-xs text-slate-400">
              Sumber cetak:{" "}
              {bundle?.is_beku ? (
                <strong className="text-emerald-300">
                  Rapor Beku v{bundle.versi ?? 1} ({bundle.status})
                </strong>
              ) : (
                <strong className="text-amber-300">
                  Pratinjau Draf (diberi watermark DRAF)
                </strong>
              )}
            </p>
          </div>
          <div className="w-full sm:w-72">
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-siswa`}
            >
              Cakupan Siswa (PDF Rapor)
            </label>
            <PilihCari
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-siswa`}
              onChange={(e) => setIdSiswaCetak(e.target.value)}
              value={idSiswaCetak}
            >
              <option value="">
                Semua Siswa — Cetak Massal ({bundle?.siswa.length ?? 0})
              </option>
              {(bundle?.siswa ?? []).map((s) => (
                <option key={s.id_siswa} value={s.id_siswa}>
                  {s.nama_lengkap} ({s.nis ?? "-"})
                </option>
              ))}
            </PilihCari>
          </div>
        </div>

        <div className="grid gap-3 rounded-lg border border-white/10 bg-slate-950/50 p-3 sm:grid-cols-2">
          <div>
            <span className="block text-xs font-medium text-slate-300">
              Gaya Cetak PDF
            </span>
            <div className="app-segment-track mt-1.5 flex gap-1 rounded-lg p-1">
              {(
                [
                  ["resmi_dinas", "Resmi Dinas — Hemat Tinta"],
                  ["modern_digital", "Modern Digital"],
                ] as const
              ).map(([kode, label]) => (
                <button
                  key={kode}
                  type="button"
                  aria-pressed={gayaCetak === kode}
                  data-active={gayaCetak === kode ? "true" : undefined}
                  onClick={() => setGayaCetak(kode)}
                  className="payroll-preset-btn min-h-9 flex-1 rounded-md px-2.5 text-xs font-semibold transition"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="block text-xs font-medium text-slate-300">
              Ukuran Kertas
            </span>
            <div className="app-segment-track mt-1.5 flex gap-1 rounded-lg p-1">
              {(
                [
                  ["a4", "A4 (210×297 mm)"],
                  ["f4", "F4 (215×330 mm)"],
                ] as const
              ).map(([kode, label]) => (
                <button
                  key={kode}
                  type="button"
                  aria-pressed={ukuranKertas === kode}
                  data-active={ukuranKertas === kode ? "true" : undefined}
                  onClick={() => setUkuranKertas(kode)}
                  className="payroll-preset-btn min-h-9 flex-1 rounded-md px-2.5 text-xs font-semibold transition"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="min-h-11 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-on-accent hover:bg-sky-600 disabled:opacity-50"
            disabled={sibuk || !bundle || bundle.siswa.length === 0}
            onClick={() => void handleCetak("akhir")}
            type="button"
          >
            PDF Rapor Akhir Semester
          </button>
          <button
            className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50"
            disabled={sibuk || !bundle || bundle.siswa.length === 0}
            onClick={() => void handleCetak("sts")}
            type="button"
          >
            PDF Rapor STS
          </button>
          <button
            className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50"
            disabled={sibuk || !bundle || bundle.siswa.length === 0}
            onClick={() => void handleCetak("kokurikuler")}
            type="button"
          >
            PDF Rapor Kokurikuler (P5)
          </button>
          <button
            className="min-h-11 rounded-lg border border-emerald-500/40 px-4 py-2 text-sm text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50"
            disabled={sibuk || !bundle || bundle.siswa.length === 0}
            onClick={() => void handleCetak("leger-xlsx")}
            type="button"
          >
            Leger Excel (.xlsx)
          </button>
          <button
            className="min-h-11 rounded-lg border border-emerald-500/40 px-4 py-2 text-sm text-emerald-200 hover:bg-emerald-950/40 disabled:opacity-50"
            disabled={sibuk || !bundle || bundle.siswa.length === 0}
            onClick={() => void handleCetak("leger-pdf")}
            type="button"
          >
            Leger PDF (.pdf)
          </button>
        </div>
      </section>

      {/* Panel 4: Publikasi Portal & Pengumuman WA */}
      <section className="rounded-xl border border-white/10 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              4. Publikasi Portal Wali / Siswa & Pengumuman WhatsApp
            </h2>
            <p className="text-xs text-slate-400">
              Status Rapor saat ini:{" "}
              <strong>{bundle?.status ?? "Draft"}</strong>
              {bundle?.dipublikasikan_at
                ? ` · Dipublikasikan ${bundle.dipublikasikan_at} WIB`
                : ""}
            </p>
          </div>
          {bolehPublish && (
            <div className="flex flex-wrap gap-2">
              {bundle?.status === "Dibekukan" && (
                <button
                  className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  disabled={sibuk}
                  onClick={() => void handlePublish(true)}
                  type="button"
                >
                  Publikasikan ke Portal
                </button>
              )}
              {bundle?.status === "Dipublikasikan" && (
                <>
                  <button
                    className="min-h-11 rounded-lg border border-amber-400/50 px-3.5 py-2 text-sm text-amber-200 hover:bg-amber-950/40 disabled:opacity-50"
                    disabled={sibuk}
                    onClick={() => void handlePublish(false)}
                    type="button"
                  >
                    Tarik Publikasi
                  </button>
                  <button
                    className="min-h-11 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-on-accent hover:bg-emerald-500 disabled:opacity-50"
                    disabled={sibuk}
                    onClick={() => void handleNotifyWa()}
                    type="button"
                  >
                    Kirim Pengumuman Terbit Rapor (WA)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <Modal
        isOpen={modalMapper}
        onClose={() => setModalMapper(false)}
        title={`Kelola Profil Mapper: ${profilDipilih?.kode_profile ?? ""}`}
        titleId={`${uid}-modal-mapper`}
      >
        <form className="space-y-3" onSubmit={(e) => void simpanMapper(e)}>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-mnama`}
            >
              Nama Profil
            </label>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-mnama`}
              onChange={(e) => setMapperNama(e.target.value)}
              required
              value={mapperNama}
            />
          </div>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-mjson`}
            >
              Konfigurasi JSON (Sheet, Baris Header, Prefix & Kolom)
            </label>
            <textarea
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 p-3 font-mono text-xs text-white"
              id={`${uid}-mjson`}
              onChange={(e) => setMapperJson(e.target.value)}
              required
              rows={12}
              value={mapperJson}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalMapper(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-on-accent"
              disabled={sibuk}
              type="submit"
            >
              Simpan Profil
            </button>
          </div>
        </form>
      </Modal>
      {dialogKonfirmasi}
    </div>
  );
}
