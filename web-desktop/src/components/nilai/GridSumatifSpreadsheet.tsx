"use client";

import {
  type ClipboardEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  getWorkspacePenilaianKelas,
  type Semester,
  simpanNilai,
  type WorkspacePenilaianKelas,
} from "@/lib/gateways/grades";
import { parseGridPaste } from "@/lib/validations/intrakurikuler";

/**
 * Mode Grid Spreadsheet Sumatif (Web/Desktop saja, FR-13):
 * matriks Siswa × Penilaian dengan navigasi panah/Enter/Tab, tempel
 * multi-sel dari Excel/Google Sheets, "Isi siswa kosong", dan pratinjau
 * Nilai Akhir live.
 */

const KOTAK = "rounded-xl border border-white/10 bg-slate-900/95 p-4";
const TOMBOL_UTAMA =
  "min-h-11 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";
const TOMBOL_KEDUA =
  "min-h-11 rounded-lg border border-white/15 px-2.5 py-1.5 text-white text-xs disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const GALAT =
  "rounded-lg border border-rose-500/30 bg-rose-500/20 p-3 text-rose-100 text-sm";

function pesanError(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan;
}

export function GridSumatifSpreadsheet({
  idTahunAjaran,
  semester,
  idRombel,
  idMapel,
  bolehKelola,
  terkunci,
  onBerubah,
}: {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  idMapel: string;
  bolehKelola: boolean;
  terkunci: boolean;
  onBerubah?: (pesan: string) => void;
}) {
  const [ws, setWs] = useState<WorkspacePenilaianKelas | null>(null);
  const [sel, setSel] = useState<Record<string, string>>({});
  const [kolomDiubah, setKolomDiubah] = useState<Set<string>>(new Set());
  const [memuat, setMemuat] = useState(false);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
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
      const nextSel: Record<string, string> = {};
      for (const s of res.siswa) {
        for (const p of res.penilaian) {
          const val = s.skor_penilaian[p.id_penilaian];
          nextSel[`${s.id_siswa}|${p.id_penilaian}`] =
            val === null || val === undefined ? "" : String(val);
        }
      }
      setSel(nextSel);
      setKolomDiubah(new Set());
    } catch (error) {
      setGalat(pesanError(error, "Grid spreadsheet gagal dimuat."));
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel, idMapel]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const ubahSel = (idSiswa: string, idPenilaian: string, val: string) => {
    setSel((lama) => ({ ...lama, [`${idSiswa}|${idPenilaian}`]: val }));
    setKolomDiubah((lama) => new Set(lama).add(idPenilaian));
  };

  const isiKosong = (idPenilaian: string, nilaiIsi: string) => {
    if (!ws) return;
    setSel((lama) => {
      const baru = { ...lama };
      for (const s of ws.siswa) {
        const key = `${s.id_siswa}|${idPenilaian}`;
        if ((baru[key] ?? "").trim() === "") {
          baru[key] = nilaiIsi;
        }
      }
      return baru;
    });
    setKolomDiubah((lama) => new Set(lama).add(idPenilaian));
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    row: number,
    col: number,
  ) => {
    if (!ws) return;
    let nextRow = row;
    let nextCol = col;
    if (event.key === "ArrowDown" || event.key === "Enter") {
      event.preventDefault();
      nextRow = Math.min(ws.siswa.length - 1, row + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      nextRow = Math.max(0, row - 1);
    } else if (event.key === "ArrowRight") {
      nextCol = Math.min(ws.penilaian.length - 1, col + 1);
    } else if (event.key === "ArrowLeft") {
      nextCol = Math.max(0, col - 1);
    } else {
      return;
    }
    cellRefs.current[`${nextRow}|${nextCol}`]?.focus();
  };

  const handlePaste = (
    event: ClipboardEvent<HTMLInputElement>,
    startRow: number,
    startCol: number,
  ) => {
    if (!ws || !bolehKelola || terkunci) return;
    const text = event.clipboardData.getData("text");
    if (!text.includes("\t") && !text.includes("\n")) return;
    event.preventDefault();
    const parsed = parseGridPaste(
      text,
      startRow,
      startCol,
      ws.siswa.length,
      ws.penilaian.length,
      ws.penilaian.map((p) => p.nilai_maks),
    );
    if (parsed.galat.length > 0) {
      setGalat(parsed.galat.slice(0, 3).join(" "));
    } else {
      setGalat(null);
    }
    if (parsed.sel.length === 0) return;
    setSel((lama) => {
      const baru = { ...lama };
      for (const item of parsed.sel) {
        const idSiswa = ws.siswa[item.row]?.id_siswa;
        const idPenilaian = ws.penilaian[item.col]?.id_penilaian;
        if (!idSiswa || !idPenilaian) continue;
        baru[`${idSiswa}|${idPenilaian}`] =
          item.skor === null ? "" : String(item.skor);
      }
      return baru;
    });
    setKolomDiubah((lama) => {
      const next = new Set(lama);
      for (const item of parsed.sel) {
        const idPenilaian = ws.penilaian[item.col]?.id_penilaian;
        if (idPenilaian) next.add(idPenilaian);
      }
      return next;
    });
  };

  const simpanPerubahan = async () => {
    if (!ws || kolomDiubah.size === 0 || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    setSibuk(true);
    try {
      let totalTersimpan = 0;
      for (const idPenilaian of kolomDiubah) {
        const kolom = ws.penilaian.find((p) => p.id_penilaian === idPenilaian);
        const maks = kolom?.nilai_maks ?? 100;
        const items = ws.siswa.map((s) => {
          const raw = (sel[`${s.id_siswa}|${idPenilaian}`] ?? "").trim();
          if (raw === "") {
            return { id_siswa: s.id_siswa, skor: null };
          }
          const num = Number(raw.replace(",", "."));
          if (!Number.isFinite(num) || num < 0 || num > maks) {
            throw new Error(
              `Skor ${s.nama_lengkap} (${kolom?.nama_penilaian ?? ""}) harus 0 sampai ${maks}.`,
            );
          }
          return { id_siswa: s.id_siswa, skor: num };
        });
        const res = await simpanNilai({ id_penilaian: idPenilaian, items });
        totalTersimpan += res.tersimpan;
      }
      onBerubah?.(
        `Perubahan grid tersimpan (${kolomDiubah.size} kolom, ${totalTersimpan} sel).`,
      );
      await muat();
    } catch (error) {
      setGalat(pesanError(error, "Perubahan grid gagal disimpan."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  if (!idRombel || !idMapel) {
    return (
      <section className={KOTAK}>
        <p className="text-slate-400 text-sm">
          Pilih Rombel dan Mata Pelajaran pada filter di atas untuk membuka Mode
          Grid Spreadsheet.
        </p>
      </section>
    );
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-base text-white">
            Grid Spreadsheet Sumatif
          </h2>
          <p className="mt-1 text-slate-400 text-xs">
            Gunakan panah / Enter / Tab untuk berpindah sel, atau tempel
            langsung dari Excel / Google Sheets.
          </p>
        </div>
        {bolehKelola && !terkunci ? (
          <button
            className={TOMBOL_UTAMA}
            disabled={sibuk || kolomDiubah.size === 0}
            onClick={() => void simpanPerubahan()}
            type="button"
          >
            {sibuk
              ? "Menyimpan..."
              : `Simpan Perubahan Grid (${kolomDiubah.size} kolom)`}
          </button>
        ) : null}
      </div>

      {galat ? <p className={GALAT}>{galat}</p> : null}

      {memuat ? (
        <p className="text-slate-400 text-sm">Memuat grid penilaian…</p>
      ) : !ws ? null : ws.penilaian.length === 0 ? (
        <p className="text-slate-400 text-sm">
          Belum ada penilaian pada kelas & mapel ini. Buat penilaian baru di
          Mode Daftar.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-950 text-slate-300">
              <tr>
                <th className="sticky left-0 z-10 border-white/10 border-b border-r bg-slate-950 px-3 py-2">
                  Siswa
                </th>
                {ws.penilaian.map((p) => (
                  <th
                    className="min-w-36 border-white/10 border-b border-r px-2 py-2"
                    key={p.id_penilaian}
                  >
                    <div className="font-semibold text-white">
                      {p.nama_penilaian}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {p.peran_kurikulum ?? "lainnya"} · maks {p.nilai_maks}
                    </div>
                    {bolehKelola && !terkunci ? (
                      <button
                        className={`${TOMBOL_KEDUA} mt-1 min-h-8 px-2 py-0.5 text-[11px]`}
                        onClick={() => isiKosong(p.id_penilaian, "0")}
                        type="button"
                      >
                        Isi kosong = 0
                      </button>
                    ) : null}
                  </th>
                ))}
                <th className="border-white/10 border-b px-3 py-2 text-right">
                  Nilai Akhir
                </th>
              </tr>
            </thead>
            <tbody>
              {ws.siswa.map((s, rowIdx) => (
                <tr
                  className="border-white/5 border-b odd:bg-slate-950/30"
                  key={s.id_siswa}
                >
                  <td className="sticky left-0 z-10 border-white/10 border-r bg-slate-900 px-3 py-2 font-medium text-white">
                    {s.nama_lengkap}
                  </td>
                  {ws.penilaian.map((p, colIdx) => {
                    const key = `${s.id_siswa}|${p.id_penilaian}`;
                    const val = sel[key] ?? "";
                    const num = Number(val);
                    const diBawahKktp =
                      val.trim() !== "" &&
                      Number.isFinite(num) &&
                      (num * 100) / Math.max(p.nilai_maks, 1) <
                        ws.config.kktp_ambang;
                    return (
                      <td
                        className="border-white/10 border-r p-1"
                        key={p.id_penilaian}
                      >
                        <input
                          aria-label={`${s.nama_lengkap} - ${p.nama_penilaian}`}
                          className={`min-h-10 w-full rounded border bg-slate-950 px-2 py-1 text-right text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                            diBawahKktp
                              ? "border-amber-500/50 text-amber-200"
                              : "border-white/10 text-white"
                          }`}
                          disabled={!bolehKelola || terkunci || sibuk}
                          id={`grid-${rowIdx}-${colIdx}`}
                          onChange={(e) =>
                            ubahSel(s.id_siswa, p.id_penilaian, e.target.value)
                          }
                          onKeyDown={(e) => handleKeyDown(e, rowIdx, colIdx)}
                          onPaste={(e) => handlePaste(e, rowIdx, colIdx)}
                          ref={(el) => {
                            cellRefs.current[`${rowIdx}|${colIdx}`] = el;
                          }}
                          type="text"
                          value={val}
                        />
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right font-semibold text-amber-200">
                    {s.nilai_akhir ?? "—"}
                    {s.predikat ? (
                      <span className="ml-1 text-[11px] text-slate-400">
                        ({s.predikat})
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
