"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import {
  freezeRaporGateway,
  getBkSummaryGateway,
  getHomeroomWorkspaceGateway,
  getPreflightRaporGateway,
  publishRaporGateway,
  simpanCatatanWaliGateway,
  unfreezeRaporGateway,
  unpublishRaporGateway,
} from "@/lib/gateways/rapor";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  KEPUTUSAN_SEMESTER_GENAP,
  type KeputusanSemesterGenap,
} from "@/lib/validations/rapor-beku";
import type { HasilPreflightRapor } from "@/lib/validations/rapor-preflight";
import type { Semester } from "@/types/grades";
import type {
  BkSummarySiswaItem,
  CatatanWaliItem,
  HomeroomWorkspaceData,
} from "@/types/rapor";

interface Props {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  bolehWali: boolean;
  bolehFreeze: boolean;
  bolehPublish: boolean;
  bolehUnfreeze: boolean;
  bolehBacaBk: boolean;
}

export function RekapWaliWorkspace({
  idTahunAjaran,
  semester,
  idRombel,
  bolehWali,
  bolehFreeze,
  bolehPublish,
  bolehUnfreeze,
  bolehBacaBk,
}: Props) {
  const uid = useId();
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const isSubmittingRef = useRef(false);

  const [data, setData] = useState<HomeroomWorkspaceData | null>(null);
  const [preflight, setPreflight] = useState<HasilPreflightRapor | null>(null);
  const [catatanEdit, setCatatanEdit] = useState<CatatanWaliItem[]>([]);
  const [bkMap, setBkMap] = useState<Record<string, BkSummarySiswaItem>>({});
  const [memuat, setMemuat] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);
  const [bkInfo, setBkInfo] = useState<string | null>(null);

  const [modalUnfreeze, setModalUnfreeze] = useState(false);
  const [alasanUnfreeze, setAlasanUnfreeze] = useState("");

  const muat = useCallback(async () => {
    if (!idTahunAjaran || !idRombel) {
      setData(null);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const [ws, pf] = await Promise.all([
        getHomeroomWorkspaceGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        }),
        getPreflightRaporGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        }).catch(() => null),
      ]);
      setData(ws);
      setPreflight(pf);
      setCatatanEdit(ws.catatan_wali);
      if (bolehBacaBk && !ws.cloud_offline) {
        try {
          const bk = await getBkSummaryGateway({
            id_tahun_ajaran: idTahunAjaran,
            id_rombel: idRombel,
          });
          const nextMap: Record<string, BkSummarySiswaItem> = {};
          for (const item of bk.items) nextMap[item.id_siswa] = item;
          setBkMap(nextMap);
          setBkInfo(null);
        } catch (bkErr) {
          setBkMap({});
          setBkInfo(
            bkErr instanceof Error
              ? bkErr.message
              : "Referensi BK tidak tersedia saat ini.",
          );
        }
      } else {
        setBkMap({});
        setBkInfo(null);
      }
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal memuat workspace konsolidasi wali kelas.",
      );
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel, bolehBacaBk]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const terkunciBeku =
    data?.status_siklus === "Dibekukan" ||
    data?.status_siklus === "Dipublikasikan";

  async function handleSimpanCatatan(tandaiTerverifikasi: boolean) {
    if (!data || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanCatatanWaliGateway({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        tandai_terverifikasi: tandaiTerverifikasi,
        items: catatanEdit.map((c) => ({
          id_siswa: c.id_siswa,
          catatan_wali: c.catatan_wali,
          tanggapan_ortu: c.tanggapan_ortu,
          keputusan: semester === "Genap" ? c.keputusan : null,
          tujuan_kelas: semester === "Genap" ? c.tujuan_kelas : null,
        })),
      });
      setKabar(
        tandaiTerverifikasi
          ? `Catatan wali disimpan & ditandai Terverifikasi Wali (${res.tersimpan} siswa).`
          : `Draf catatan wali disimpan (${res.tersimpan} siswa).`,
      );
      await muat();
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan catatan wali kelas.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleFreeze() {
    const ok = await konfirmasi({
      title: "Bekukan Rapor (Rapor Beku)",
      description:
        "Bekukan rapor rombel ini menjadi arsip immutable di server? Seluruh perubahan nilai, deskripsi, kokurikuler, ekskul, PKL, fisik SD, dan catatan wali akan dikunci.",
      preserved:
        "Hanya Superadmin yang dapat membuka kunci (Unfreeze) dengan alasan audit wajib.",
      confirmLabel: "Bekukan Rapor",
      tone: "warning",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await freezeRaporGateway({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setKabar(`Rapor berhasil dibekukan (Versi v${res.versi}).`);
      await muat();
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal membekukan rapor.");
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handlePublish(publik: boolean) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      if (publik) {
        await publishRaporGateway({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        });
        setKabar("Rapor Beku berhasil dipublikasikan ke Portal Wali.");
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
      setMenyimpan(false);
    }
  }

  async function handleUnfreeze(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      await unfreezeRaporGateway({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        alasan: alasanUnfreeze,
      });
      setModalUnfreeze(false);
      setAlasanUnfreeze("");
      setKabar("Kunci Rapor Beku dibuka (Unfreeze) dan dicatat di log audit.");
      await muat();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal membuka kunci Rapor Beku.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  if (!idTahunAjaran || !idRombel) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Pilih Tahun Ajaran, Semester, dan Rombel untuk membuka konsolidasi wali
        kelas & Rapor Beku.
      </div>
    );
  }

  if (memuat && !data) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Memuat konsolidasi wali kelas...
      </div>
    );
  }

  if (!data) return null;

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
      {bkInfo && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-950/50 px-4 py-2 text-xs text-amber-200">
          {bkInfo}
        </div>
      )}

      {/* Status Siklus & Aksi Rapor Beku */}
      <div className="rounded-xl border border-white/10 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                {data.rombel.nama_rombel}
              </h2>
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                Status: {data.status_siklus}
              </span>
              {data.rombel.jenjang && (
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
                  {data.rombel.jenjang}
                  {data.rombel.fase ? ` · Fase ${data.rombel.fase}` : ""}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Wali Kelas: {data.rombel.nama_wali_kelas ?? "Belum ditetapkan"} ·{" "}
              {data.jumlah_siswa} siswa aktif
              {data.cloud_offline
                ? " · Mode luring (status Rapor Beku pusat tidak terjangkau)"
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {bolehFreeze && !terkunciBeku && !data.cloud_offline && (
              <button
                className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
                disabled={menyimpan}
                onClick={() => void handleFreeze()}
                type="button"
              >
                Bekukan Rapor
              </button>
            )}
            {bolehPublish && data.status_siklus === "Dibekukan" && (
              <button
                className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
                disabled={menyimpan}
                onClick={() => void handlePublish(true)}
                type="button"
              >
                Publikasikan ke Portal Wali
              </button>
            )}
            {bolehPublish && data.status_siklus === "Dipublikasikan" && (
              <button
                className="min-h-11 rounded-lg border border-amber-400/50 px-3.5 py-2 text-sm font-medium text-amber-200"
                disabled={menyimpan}
                onClick={() => void handlePublish(false)}
                type="button"
              >
                Tarik Publikasi
              </button>
            )}
            {bolehUnfreeze && terkunciBeku && !data.cloud_offline && (
              <button
                className="min-h-11 rounded-lg border border-rose-500/50 px-3.5 py-2 text-sm font-medium text-rose-300 hover:bg-rose-950/50"
                disabled={menyimpan}
                onClick={() => setModalUnfreeze(true)}
                type="button"
              >
                Buka Kunci (Unfreeze)
              </button>
            )}
          </div>
        </div>
        {preflight && !terkunciBeku && preflight.errors.length > 0 && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-100">
            <strong>
              Pra-validasi pembekuan ({preflight.errors.length} kendala):
            </strong>{" "}
            {preflight.errors.map((e) => e.pesan).join(" · ")}
          </div>
        )}
      </div>

      {/* Progres Mapel & Non-Intra */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-slate-900 p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-white">
            Progres Kelengkapan Mata Pelajaran
          </h3>
          <div className="mt-3 space-y-2">
            {data.progres_mapel.length === 0 ? (
              <div className="text-xs text-slate-400">
                Belum ada mata pelajaran ditugaskan di rombel ini.
              </div>
            ) : (
              data.progres_mapel.map((m) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-xs"
                  key={m.id_mapel}
                >
                  <div>
                    <div className="font-medium text-white">{m.nama_mapel}</div>
                    <div className="text-slate-400">
                      Guru: {m.nama_guru ?? "-"}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-slate-300">
                    <span>
                      Nilai: {m.jumlah_dinilai}/{m.jumlah_siswa}
                    </span>
                    <span>
                      Deskripsi: {m.jumlah_deskripsi}/{m.jumlah_siswa}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-medium ${
                        m.status_verifikasi === "siap_verifikasi"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {m.status_verifikasi === "siap_verifikasi"
                        ? "Siap Verifikasi"
                        : "Draft"}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-slate-900 p-4">
            <h3 className="text-sm font-semibold text-white">
              Ringkasan Non-Intrakurikuler
            </h3>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
              <li>
                Projek Kokurikuler:{" "}
                <strong>
                  {data.ringkasan_non_intra.jumlah_projek_kokurikuler}
                </strong>{" "}
                ({data.ringkasan_non_intra.jumlah_nilai_kokurikuler} nilai)
              </li>
              <li>
                Ekstrakurikuler:{" "}
                <strong>{data.ringkasan_non_intra.jumlah_nilai_ekskul}</strong>{" "}
                entri
              </li>
              <li>
                Prestasi:{" "}
                <strong>{data.ringkasan_non_intra.jumlah_prestasi}</strong>{" "}
                entri
              </li>
              {data.rombel.jenjang === "SMK" && (
                <li>
                  PKL SMK:{" "}
                  <strong>{data.ringkasan_non_intra.jumlah_pkl}</strong> entri
                </li>
              )}
              {data.rombel.jenjang === "SD" && (
                <li>
                  Fisik & Kesehatan SD:{" "}
                  <strong>{data.ringkasan_non_intra.jumlah_fisik_sd}</strong>{" "}
                  siswa
                </li>
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900 p-4">
            <h3 className="text-sm font-semibold text-white">
              Leger Kehadiran Beku (S / I / A)
            </h3>
            {data.leger_kehadiran.sudah_dibekukan ? (
              <p className="mt-1 text-xs text-emerald-300">
                Tersedia ({data.leger_kehadiran.items.length} siswa · dibekukan{" "}
                {data.leger_kehadiran.dibekukan_at})
              </p>
            ) : (
              <div className="mt-1 space-y-2 text-xs text-amber-300">
                <p>Leger kehadiran semester ini belum dibekukan.</p>
                <Link
                  className="inline-block underline hover:text-amber-200"
                  href="/leger-kehadiran"
                >
                  Buka Leger Kehadiran →
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Catatan Wali Kelas & Referensi BK */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Catatan Wali Kelas & Keputusan Rapor
            </h3>
            <p className="text-xs text-slate-400">
              {semester === "Genap"
                ? "Semester Genap: keputusan kenaikan kelas/kelulusan wajib diisi sebelum pembekuan."
                : "Semester Ganjil: hanya catatan wali dan tanggapan orang tua."}
            </p>
          </div>
          {bolehWali && !terkunciBeku && (
            <div className="flex flex-wrap gap-2">
              <button
                className="min-h-11 rounded-lg border border-white/15 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-800"
                disabled={menyimpan}
                onClick={() => void handleSimpanCatatan(false)}
                type="button"
              >
                Simpan Draf
              </button>
              <button
                className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
                disabled={menyimpan}
                onClick={() => void handleSimpanCatatan(true)}
                type="button"
              >
                Tandai Terverifikasi Wali
              </button>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {catatanEdit.map((row) => {
            const leger = data.leger_kehadiran.items.find(
              (l) => l.id_siswa === row.id_siswa,
            );
            const bk = bkMap[row.id_siswa];
            return (
              <div
                className="rounded-lg border border-white/10 bg-slate-950/70 p-3"
                key={row.id_siswa}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-medium text-white">
                    {row.nama_lengkap}{" "}
                    <span className="text-xs text-slate-400">
                      (NIS: {row.nis ?? "-"} · NISN: {row.nisn ?? "-"})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {leger && (
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-200">
                        S:{leger.sakit} I:{leger.izin} A:{leger.alfa}
                      </span>
                    )}
                    {bk && bk.total > 0 && (
                      <span className="rounded bg-sky-950 px-2 py-0.5 text-sky-200">
                        Ref. BK (Internal): {bk.total} kasus ({bk.terbuka}{" "}
                        terbuka)
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <div>
                    <label
                      className="block text-xs text-slate-300"
                      htmlFor={`${uid}-cw-${row.id_siswa}`}
                    >
                      Catatan Wali Kelas
                    </label>
                    <textarea
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white"
                      disabled={!bolehWali || terkunciBeku}
                      id={`${uid}-cw-${row.id_siswa}`}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCatatanEdit((prev) =>
                          prev.map((x) =>
                            x.id_siswa === row.id_siswa
                              ? { ...x, catatan_wali: v }
                              : x,
                          ),
                        );
                      }}
                      rows={2}
                      value={row.catatan_wali ?? ""}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs text-slate-300"
                      htmlFor={`${uid}-to-${row.id_siswa}`}
                    >
                      Tanggapan Orang Tua / Wali
                    </label>
                    <textarea
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white"
                      disabled={!bolehWali || terkunciBeku}
                      id={`${uid}-to-${row.id_siswa}`}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCatatanEdit((prev) =>
                          prev.map((x) =>
                            x.id_siswa === row.id_siswa
                              ? { ...x, tanggapan_ortu: v }
                              : x,
                          ),
                        );
                      }}
                      rows={2}
                      value={row.tanggapan_ortu ?? ""}
                    />
                  </div>
                </div>
                {semester === "Genap" && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <label
                        className="block text-xs text-slate-300"
                        htmlFor={`${uid}-kep-${row.id_siswa}`}
                      >
                        Keputusan Semester Genap
                      </label>
                      <select
                        className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-900 px-3 text-sm text-white"
                        disabled={!bolehWali || terkunciBeku}
                        id={`${uid}-kep-${row.id_siswa}`}
                        onChange={(e) => {
                          const v = (e.target.value ||
                            null) as KeputusanSemesterGenap | null;
                          setCatatanEdit((prev) =>
                            prev.map((x) =>
                              x.id_siswa === row.id_siswa
                                ? { ...x, keputusan: v }
                                : x,
                            ),
                          );
                        }}
                        value={row.keputusan ?? ""}
                      >
                        <option value="">-- Pilih keputusan --</option>
                        {KEPUTUSAN_SEMESTER_GENAP.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        className="block text-xs text-slate-300"
                        htmlFor={`${uid}-tuj-${row.id_siswa}`}
                      >
                        Tujuan Kelas / Keterangan
                      </label>
                      <input
                        className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-900 px-3 text-sm text-white"
                        disabled={!bolehWali || terkunciBeku}
                        id={`${uid}-tuj-${row.id_siswa}`}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCatatanEdit((prev) =>
                            prev.map((x) =>
                              x.id_siswa === row.id_siswa
                                ? { ...x, tujuan_kelas: v }
                                : x,
                            ),
                          );
                        }}
                        placeholder="Mis. Kelas VIII / Lulus"
                        value={row.tujuan_kelas ?? ""}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Arsip Versi & Audit Log */}
      {data.riwayat_snapshot.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-slate-900 p-4">
          <h3 className="text-sm font-semibold text-white">
            Arsip Rapor Beku & Jejak Audit
          </h3>
          <div className="mt-2 space-y-2 text-xs">
            {data.riwayat_snapshot.map((s) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2"
                key={s.id_snapshot}
              >
                <div className="text-slate-200">
                  <strong>Versi v{s.versi}</strong> · {s.status} · Dibekukan{" "}
                  {s.dibekukan_at} oleh {s.dibekukan_oleh}
                  {s.alasan_batal ? ` · Alasan batal: ${s.alasan_batal}` : ""}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  SHA256: {s.sha256_hash.slice(0, 16)}...
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        isOpen={modalUnfreeze}
        onClose={() => setModalUnfreeze(false)}
        title="Buka Kunci Rapor Beku (Khusus Superadmin)"
        titleId={`${uid}-modal-unfreeze`}
      >
        <form className="space-y-3" onSubmit={(e) => void handleUnfreeze(e)}>
          <p className="text-xs text-slate-300">
            Tindakan ini menandai snapshot aktif sebagai Dibatalkan dan dicatat
            permanen ke log audit. Pembekuan ulang nanti akan membuat versi
            baru.
          </p>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-alasan-unfreeze`}
            >
              Alasan Wajib (minimal 10 karakter)
            </label>
            <textarea
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              id={`${uid}-alasan-unfreeze`}
              minLength={10}
              onChange={(e) => setAlasanUnfreeze(e.target.value)}
              required
              rows={3}
              value={alasanUnfreeze}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalUnfreeze(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-on-accent"
              disabled={menyimpan}
              type="submit"
            >
              Buka Kunci Rapor
            </button>
          </div>
        </form>
      </Modal>
      {dialogKonfirmasi}
    </div>
  );
}
