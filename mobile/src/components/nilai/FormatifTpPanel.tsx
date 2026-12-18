"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type FormatifMatrixData,
  getFormatifKelas,
  type Semester,
  type StatusFormatif,
  simpanFormatifKelas,
} from "@/lib/gateways/grades";

/**
 * Panel Ceklis Formatif per TP (Fase 1D, FR-12), dipakai bersama oleh
 * Web/Desktop dan Mobile (`/nilai` via `filesToCopy`). Formatif tidak
 * memengaruhi nilai angka akhir; hanya menjadi dasar pemantauan & fallback deskripsi.
 */

const KOTAK = "rounded-xl border border-white/10 bg-slate-900/95 p-4";
const TOMBOL_UTAMA =
  "min-h-11 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";
const GALAT =
  "rounded-lg border border-rose-500/30 bg-rose-500/20 p-3 text-rose-100 text-sm";

function pesanError(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan;
}

export function FormatifTpPanel({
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
  const [data, setData] = useState<FormatifMatrixData | null>(null);
  const [statusMap, setStatusMap] = useState<
    Record<string, StatusFormatif | null>
  >({});
  const [memuat, setMemuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const muat = useCallback(async () => {
    if (!idTahunAjaran || !idRombel || !idMapel) {
      setData(null);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const res = await getFormatifKelas({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_mapel: idMapel,
      });
      setData(res);
      const next: Record<string, StatusFormatif | null> = {};
      for (const item of res.items) {
        next[`${item.id_siswa}|${item.id_tp}`] = item.status;
      }
      setStatusMap(next);
    } catch (error) {
      setGalat(pesanError(error, "Matriks formatif gagal dimuat."));
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel, idMapel]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const setStatusSel = (
    idSiswa: string,
    idTp: string,
    nextStatus: StatusFormatif | null,
  ) => {
    setStatusMap((lama) => ({
      ...lama,
      [`${idSiswa}|${idTp}`]: nextStatus,
    }));
  };

  const simpanSemua = async () => {
    if (!data || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    setSibuk(true);
    try {
      const items: Array<{
        id_tp: string;
        id_siswa: string;
        status: StatusFormatif | null;
      }> = [];
      for (const s of data.siswa) {
        for (const tp of data.tp) {
          items.push({
            id_tp: tp.id_tp,
            id_siswa: s.id_siswa,
            status: statusMap[`${s.id_siswa}|${tp.id_tp}`] ?? null,
          });
        }
      }
      const res = await simpanFormatifKelas({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_mapel: idMapel,
        items,
      });
      onBerubah?.(`Ceklis formatif tersimpan (${res.tersimpan} entri).`);
      await muat();
    } catch (error) {
      setGalat(pesanError(error, "Ceklis formatif gagal disimpan."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  if (!idRombel || !idMapel) {
    return (
      <section className={KOTAK}>
        <p className="text-slate-400 text-sm">
          Pilih Rombel dan Mata Pelajaran pada filter di atas untuk mengisi
          ceklis formatif per Tujuan Pembelajaran (TP).
        </p>
      </section>
    );
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-base text-white">
            Penilaian Formatif Per TP (Non-Angka)
          </h2>
          <p className="mt-1 text-slate-400 text-xs">
            Status formatif memantau ketercapaian harian tanpa memengaruhi nilai
            angka akhir.
          </p>
        </div>
        {bolehKelola && data && data.tp.length > 0 && data.siswa.length > 0 ? (
          <button
            className={TOMBOL_UTAMA}
            disabled={sibuk}
            onClick={() => void simpanSemua()}
            type="button"
          >
            {sibuk ? "Menyimpan..." : "Simpan Ceklis Formatif"}
          </button>
        ) : null}
      </div>

      {galat ? <p className={GALAT}>{galat}</p> : null}

      {memuat ? (
        <p className="text-slate-400 text-sm">Memuat matriks formatif…</p>
      ) : !data ? null : data.tp.length === 0 ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 text-sm">
          Belum ada Master TP aktif untuk mapel & periode ini. Tambahkan di tab{" "}
          <strong>Master TP</strong> terlebih dahulu.
        </p>
      ) : data.siswa.length === 0 ? (
        <p className="text-slate-400 text-sm">
          Tidak ada siswa aktif pada rombel ini.
        </p>
      ) : (
        <div className="space-y-3">
          {data.siswa.map((s) => (
            <div
              className="rounded-lg border border-white/10 bg-slate-950/60 p-3 space-y-2"
              key={s.id_siswa}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-sm text-white">
                  {s.nama_lengkap}
                </p>
                {s.nis ? (
                  <span className="text-slate-400 text-xs">NIS {s.nis}</span>
                ) : null}
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {data.tp.map((tp) => {
                  const kunci = `${s.id_siswa}|${tp.id_tp}`;
                  const nilai = statusMap[kunci] ?? null;
                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-900/70 p-2"
                      key={kunci}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-sky-300 text-xs">
                          {tp.kode_tp}
                        </span>
                        <p className="truncate text-slate-300 text-xs">
                          {tp.rumusan}
                        </p>
                      </div>
                      <div className="flex gap-1">
                        {(
                          [
                            [null, "—"],
                            ["tercapai", "Tercapai"],
                            ["perlu_bimbingan", "Perlu Bimbingan"],
                          ] as const
                        ).map(([opsi, label]) => {
                          const aktif = nilai === opsi;
                          return (
                            <button
                              className={`min-h-11 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                                aktif
                                  ? opsi === "tercapai"
                                    ? "bg-emerald-500 text-slate-950"
                                    : opsi === "perlu_bimbingan"
                                      ? "bg-amber-500 text-slate-950"
                                      : "bg-slate-600 text-white"
                                  : "border border-white/15 text-slate-300"
                              }`}
                              disabled={!bolehKelola || sibuk}
                              key={label}
                              onClick={() =>
                                setStatusSel(s.id_siswa, tp.id_tp, opsi)
                              }
                              type="button"
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
