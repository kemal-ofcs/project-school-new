"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getWorkspacePenilaianKelas,
  type Semester,
  type StatusVerifikasiDeskripsi,
  simpanDeskripsiMapel,
  type WorkspacePenilaianKelas,
} from "@/lib/gateways/grades";
import { unicodeLength } from "@/lib/validations/intrakurikuler";

/**
 * Panel Nilai Akhir Live & Kurasi Deskripsi Capaian (Fase 1D, FR-14),
 * dipakai bersama oleh Web/Desktop dan Mobile (`/nilai` via `filesToCopy`).
 */

const KOTAK = "rounded-xl border border-white/10 bg-slate-900/95 p-4";
const INPUT =
  "mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const TOMBOL_UTAMA =
  "min-h-11 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";
const TOMBOL_KEDUA =
  "min-h-11 rounded-lg border border-white/15 px-3 py-2 text-white text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const GALAT =
  "rounded-lg border border-rose-500/30 bg-rose-500/20 p-3 text-rose-100 text-sm";

interface DraftBarisDeskripsi {
  tertinggi: string;
  terendah: string;
  manualTertinggi: boolean;
  manualTerendah: boolean;
  status: StatusVerifikasiDeskripsi;
}

function pesanError(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan;
}

export function DeskripsiCapaianPanel({
  idTahunAjaran,
  semester,
  idRombel,
  idMapel,
  bolehKelola,
  onBerubah,
}: {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  idMapel: string;
  bolehKelola: boolean;
  onBerubah?: (pesan: string) => void;
}) {
  const [ws, setWs] = useState<WorkspacePenilaianKelas | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftBarisDeskripsi>>({});
  const [memuat, setMemuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const muat = useCallback(async () => {
    if (!idTahunAjaran || !idRombel || !idMapel) {
      setWs(null);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const res = await getWorkspacePenilaianKelas({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_mapel: idMapel,
      });
      setWs(res);
      const next: Record<string, DraftBarisDeskripsi> = {};
      for (const s of res.siswa) {
        const manualT = s.deskripsi?.is_manual_tertinggi === 1;
        const manualR = s.deskripsi?.is_manual_terendah === 1;
        next[s.id_siswa] = {
          tertinggi: manualT
            ? (s.deskripsi?.deskripsi_tertinggi ?? "")
            : s.auto_tertinggi || (s.deskripsi?.deskripsi_tertinggi ?? ""),
          terendah: manualR
            ? (s.deskripsi?.deskripsi_terendah ?? "")
            : s.auto_terendah || (s.deskripsi?.deskripsi_terendah ?? ""),
          manualTertinggi: manualT,
          manualTerendah: manualR,
          status: s.deskripsi?.status_verifikasi ?? "draft",
        };
      }
      setDrafts(next);
    } catch (error) {
      setGalat(pesanError(error, "Workspace nilai & deskripsi gagal dimuat."));
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel, idMapel]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const simpan = async (statusOverride?: StatusVerifikasiDeskripsi) => {
    if (!ws || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    setSibuk(true);
    try {
      const items = ws.siswa.map((s) => {
        const d = drafts[s.id_siswa];
        return {
          id_siswa: s.id_siswa,
          deskripsi_tertinggi: d?.tertinggi ?? "",
          deskripsi_terendah: d?.terendah ?? "",
          is_manual_tertinggi: d?.manualTertinggi ?? false,
          is_manual_terendah: d?.manualTerendah ?? false,
          status_verifikasi: statusOverride ?? d?.status ?? "draft",
        };
      });
      const res = await simpanDeskripsiMapel({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_mapel: idMapel,
        items,
      });
      onBerubah?.(
        statusOverride === "siap_verifikasi"
          ? `Semua deskripsi ditandai Siap Verifikasi (${res.tersimpan} siswa).`
          : `Deskripsi capaian tersimpan (${res.tersimpan} siswa).`,
      );
      await muat();
    } catch (error) {
      setGalat(pesanError(error, "Deskripsi capaian gagal disimpan."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  if (!idRombel || !idMapel) {
    return (
      <section className={KOTAK}>
        <p className="text-slate-400 text-sm">
          Pilih Rombel dan Mata Pelajaran pada filter di atas untuk meninjau
          Nilai Akhir dan kurasi Deskripsi Capaian.
        </p>
      </section>
    );
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-base text-white">
            Nilai Akhir & Kurasi Deskripsi Capaian
          </h2>
          {ws ? (
            <p className="mt-1 text-slate-400 text-xs">
              Mode:{" "}
              <strong>
                {ws.config.mode_hitung === "kurikulum_nasional"
                  ? "Kurikulum Nasional"
                  : "Bobot Internal v1.0"}
              </strong>{" "}
              · KKTP {ws.config.kktp_ambang} · Batas{" "}
              {ws.config.maks_karakter_deskripsi} karakter
            </p>
          ) : null}
        </div>
        {bolehKelola && ws && ws.siswa.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <button
              className={TOMBOL_KEDUA}
              disabled={sibuk}
              onClick={() => void simpan("siap_verifikasi")}
              type="button"
            >
              Tandai Siap Verifikasi
            </button>
            <button
              className={TOMBOL_UTAMA}
              disabled={sibuk}
              onClick={() => void simpan()}
              type="button"
            >
              {sibuk ? "Menyimpan..." : "Simpan Deskripsi"}
            </button>
          </div>
        ) : null}
      </div>

      {galat ? <p className={GALAT}>{galat}</p> : null}

      {memuat ? (
        <p className="text-slate-400 text-sm">
          Memuat nilai akhir & deskripsi…
        </p>
      ) : !ws ? null : ws.siswa.length === 0 ? (
        <p className="text-slate-400 text-sm">
          Tidak ada siswa aktif pada rombel ini.
        </p>
      ) : (
        <div className="space-y-3">
          {ws.siswa.map((s) => {
            const d = drafts[s.id_siswa] ?? {
              tertinggi: s.auto_tertinggi,
              terendah: s.auto_terendah,
              manualTertinggi: false,
              manualTerendah: false,
              status: "draft" as StatusVerifikasiDeskripsi,
            };
            const maks = ws.config.maks_karakter_deskripsi;
            const lenT = unicodeLength(d.tertinggi.trim());
            const lenR = unicodeLength(d.terendah.trim());
            return (
              <div
                className="rounded-lg border border-white/10 bg-slate-950/60 p-3 space-y-3"
                key={s.id_siswa}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-sm text-white">
                      {s.nama_lengkap}
                    </p>
                    <span className="text-slate-400 text-xs">
                      NIS {s.nis || "-"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200 text-xs">
                      Nilai Akhir: {s.nilai_akhir ?? "—"}
                    </span>
                    {s.predikat ? (
                      <span className="rounded bg-sky-500/20 px-2 py-1 text-sky-200 text-xs">
                        {s.predikat}
                      </span>
                    ) : null}
                    <span
                      className={`rounded px-2 py-1 text-xs ${
                        d.status === "siap_verifikasi"
                          ? "bg-emerald-500/20 text-emerald-200"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {d.status === "siap_verifikasi"
                        ? "Siap Verifikasi"
                        : "Draft"}
                    </span>
                    {bolehKelola ? (
                      <button
                        className={TOMBOL_KEDUA}
                        disabled={sibuk}
                        onClick={() =>
                          setDrafts((lama) => ({
                            ...lama,
                            [s.id_siswa]: {
                              tertinggi: s.auto_tertinggi,
                              terendah: s.auto_terendah,
                              manualTertinggi: false,
                              manualTerendah: false,
                              status: d.status,
                            },
                          }))
                        }
                        type="button"
                      >
                        Reset Otomatis
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <label
                        className="text-slate-300"
                        htmlFor={`dsk-tinggi-${s.id_siswa}`}
                      >
                        Capaian Tertinggi{" "}
                        {d.manualTertinggi ? "(Diedit)" : "(Auto)"}
                      </label>
                      <span
                        className={
                          lenT > maks ? "text-rose-300" : "text-slate-400"
                        }
                      >
                        {lenT}/{maks}
                      </span>
                    </div>
                    <textarea
                      className={INPUT}
                      disabled={!bolehKelola || sibuk}
                      id={`dsk-tinggi-${s.id_siswa}`}
                      onChange={(e) =>
                        setDrafts((lama) => ({
                          ...lama,
                          [s.id_siswa]: {
                            ...d,
                            tertinggi: e.target.value,
                            manualTertinggi: true,
                          },
                        }))
                      }
                      rows={3}
                      value={d.tertinggi}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <label
                        className="text-slate-300"
                        htmlFor={`dsk-rendah-${s.id_siswa}`}
                      >
                        Perlu Bimbingan / Penguatan{" "}
                        {d.manualTerendah ? "(Diedit)" : "(Auto)"}
                      </label>
                      <span
                        className={
                          lenR > maks ? "text-rose-300" : "text-slate-400"
                        }
                      >
                        {lenR}/{maks}
                      </span>
                    </div>
                    <textarea
                      className={INPUT}
                      disabled={!bolehKelola || sibuk}
                      id={`dsk-rendah-${s.id_siswa}`}
                      onChange={(e) =>
                        setDrafts((lama) => ({
                          ...lama,
                          [s.id_siswa]: {
                            ...d,
                            terendah: e.target.value,
                            manualTerendah: true,
                          },
                        }))
                      }
                      rows={3}
                      value={d.terendah}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
