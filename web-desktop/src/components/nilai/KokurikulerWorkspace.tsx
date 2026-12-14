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
import {
  daftarDimensiKokurikuler,
  daftarProjekKokurikuler,
  getSkorProjekKokurikuler,
  hapusProjekKokurikuler,
  simpanProjekKokurikuler,
  simpanSkorProjekKokurikuler,
} from "@/lib/gateways/rapor";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  type DimensiKokurikuler,
  LABEL_SKALA_KOKURIKULER,
  MAKS_CATATAN_PROSES,
  SKALA_KOKURIKULER,
  type SkalaKokurikuler,
  TEMPLATE_CATATAN_KOKURIKULER,
  unicodeLengthKokurikuler,
} from "@/lib/validations/kokurikuler";
import type { Semester } from "@/types/grades";
import type {
  KokurikulerProjekItem,
  KokurikulerSiswaScoreItem,
} from "@/types/rapor";

interface Props {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  idUnit?: string | null;
  fase?: string | null;
  bolehKelola: boolean;
  onBerubah?: (pesan: string) => void;
}

export function KokurikulerWorkspace({
  idTahunAjaran,
  semester,
  idRombel,
  idUnit,
  fase,
  bolehKelola,
  onBerubah,
}: Props) {
  const uid = useId();
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const isSubmittingRef = useRef(false);

  const [dimensi, setDimensi] = useState<DimensiKokurikuler[]>([]);
  const [projekList, setProjekList] = useState<KokurikulerProjekItem[]>([]);
  const [projekAktifId, setProjekAktifId] = useState("");
  const [skorSiswa, setSkorSiswa] = useState<KokurikulerSiswaScoreItem[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);

  const [modalBuka, setModalBuka] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [tema, setTema] = useState("");
  const [judul, setJudul] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [subElemenDipilih, setSubElemenDipilih] = useState<string[]>([]);

  const subElemenMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of dimensi) {
      for (const e of d.elemen) {
        for (const s of e.sub_elemen) {
          map.set(s.kode, `${s.kode} — ${s.rumusan}`);
        }
      }
    }
    return map;
  }, [dimensi]);

  const muatDimensi = useCallback(async () => {
    try {
      const res = await daftarDimensiKokurikuler();
      setDimensi(res.items);
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal memuat dimensi P5.");
    }
  }, []);

  const muatProjek = useCallback(async () => {
    if (!idTahunAjaran || !idRombel) {
      setProjekList([]);
      setProjekAktifId("");
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const res = await daftarProjekKokurikuler({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setProjekList(res.items);
      if (res.items.length > 0) {
        setProjekAktifId((prev) =>
          res.items.some((p) => p.id_projek === prev)
            ? prev
            : res.items[0].id_projek,
        );
      } else {
        setProjekAktifId("");
        setSkorSiswa([]);
      }
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal memuat projek kokurikuler.",
      );
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel]);

  const muatSkor = useCallback(async (idProjek: string) => {
    if (!idProjek) {
      setSkorSiswa([]);
      return;
    }
    setMemuat(true);
    try {
      const res = await getSkorProjekKokurikuler(idProjek);
      setSkorSiswa(res.items);
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal memuat capaian siswa kokurikuler.",
      );
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muatDimensi();
  }, [muatDimensi]);

  useEffect(() => {
    void muatProjek();
  }, [muatProjek]);

  useEffect(() => {
    if (projekAktifId) void muatSkor(projekAktifId);
  }, [projekAktifId, muatSkor]);

  const projekAktif = useMemo(
    () => projekList.find((p) => p.id_projek === projekAktifId) ?? null,
    [projekList, projekAktifId],
  );

  function bukaModalBaru() {
    setEditId(null);
    setTema("");
    setJudul("");
    setDeskripsi("");
    setSubElemenDipilih([]);
    setModalBuka(true);
  }

  function bukaModalEdit(p: KokurikulerProjekItem) {
    setEditId(p.id_projek);
    setTema(p.tema);
    setJudul(p.judul);
    setDeskripsi(p.deskripsi ?? "");
    setSubElemenDipilih(p.sub_elemen);
    setModalBuka(true);
  }

  function toggleSubElemen(kode: string) {
    setSubElemenDipilih((prev) =>
      prev.includes(kode) ? prev.filter((k) => k !== kode) : [...prev, kode],
    );
  }

  async function handleSimpanProjek(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanProjekKokurikuler({
        id_projek: editId,
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_unit: idUnit ?? null,
        id_rombel: idRombel,
        fase: fase ?? null,
        tema,
        judul,
        deskripsi: deskripsi || null,
        sub_elemen: subElemenDipilih,
        is_aktif: true,
      });
      setModalBuka(false);
      setKabar("Projek kokurikuler berhasil disimpan.");
      onBerubah?.("Projek kokurikuler berhasil disimpan.");
      await muatProjek();
      setProjekAktifId(res.id_projek);
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan projek kokurikuler.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleHapusProjek(p: KokurikulerProjekItem) {
    const ok = await konfirmasi({
      title: "Hapus Projek Kokurikuler",
      description: `Hapus projek "${p.judul}"?`,
      preserved:
        "Seluruh capaian sub-elemen dan catatan proses siswa pada projek ini akan ikut terhapus.",
      confirmLabel: "Hapus Projek",
      tone: "danger",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    try {
      await hapusProjekKokurikuler(p.id_projek);
      setKabar("Projek kokurikuler dihapus.");
      await muatProjek();
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal menghapus projek kokurikuler.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  function ubahCapaian(
    idSiswa: string,
    kodeSub: string,
    nilai: SkalaKokurikuler | "",
  ) {
    setSkorSiswa((prev) =>
      prev.map((row) => {
        if (row.id_siswa !== idSiswa) return row;
        const nextCap = { ...row.capaian };
        if (!nilai) {
          delete nextCap[kodeSub];
        } else {
          nextCap[kodeSub] = nilai;
        }
        return { ...row, capaian: nextCap };
      }),
    );
  }

  function ubahCatatan(idSiswa: string, catatan: string) {
    setSkorSiswa((prev) =>
      prev.map((row) =>
        row.id_siswa === idSiswa ? { ...row, catatan_proses: catatan } : row,
      ),
    );
  }

  async function handleSimpanSkor() {
    if (!projekAktif || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanSkorProjekKokurikuler({
        id_projek: projekAktif.id_projek,
        items: skorSiswa.map((s) => ({
          id_siswa: s.id_siswa,
          capaian: s.capaian,
          catatan_proses: s.catatan_proses,
        })),
      });
      setKabar(`Capaian kokurikuler disimpan (${res.tersimpan} siswa).`);
      onBerubah?.("Capaian kokurikuler disimpan.");
      await muatSkor(projekAktif.id_projek);
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan capaian kokurikuler.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  if (!idTahunAjaran || !idRombel) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Pilih Tahun Ajaran, Semester, dan Rombel di atas untuk mengelola projek
        kokurikuler (P5).
      </div>
    );
  }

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
        <div
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-100"
          role="status"
        >
          <span>{kabar}</span>
          <button
            className="text-xs underline"
            onClick={() => setKabar(null)}
            type="button"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900 p-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Projek Kokurikuler / P5
          </h2>
          <p className="text-xs text-slate-400">
            Skala baku: MB (Mulai Berkembang), SB (Sedang Berkembang), BSH
            (Berkembang Sesuai Harapan), SAB (Sangat Berkembang).
          </p>
        </div>
        {bolehKelola && (
          <button
            className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
            onClick={bukaModalBaru}
            type="button"
          >
            + Tambah Projek
          </button>
        )}
      </div>

      {projekList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          {memuat
            ? "Memuat projek kokurikuler..."
            : "Belum ada projek kokurikuler pada rombel dan semester ini."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {projekList.map((p) => {
            const aktif = p.id_projek === projekAktifId;
            return (
              <div
                className={`rounded-xl border p-4 transition ${
                  aktif
                    ? "border-amber-400/70 bg-slate-900"
                    : "border-white/10 bg-slate-900/70"
                }`}
                key={p.id_projek}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    className="text-left"
                    onClick={() => setProjekAktifId(p.id_projek)}
                    type="button"
                  >
                    <div className="text-xs font-medium text-amber-300">
                      {p.tema}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-white">
                      {p.judul}
                    </div>
                  </button>
                  {bolehKelola && (
                    <div className="flex gap-1.5">
                      <button
                        className="rounded border border-white/15 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
                        onClick={() => bukaModalEdit(p)}
                        type="button"
                      >
                        Ubah
                      </button>
                      <button
                        className="rounded border border-rose-500/40 px-2 py-1 text-xs text-rose-300 hover:bg-rose-950/50"
                        onClick={() => void handleHapusProjek(p)}
                        type="button"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-2 text-xs text-slate-400">
                  {p.sub_elemen.length} sub-elemen target · {p.jumlah_dinilai}{" "}
                  siswa dinilai
                </div>
              </div>
            );
          })}
        </div>
      )}

      {projekAktif && (
        <div className="space-y-3 rounded-xl border border-white/10 bg-slate-900 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Input Capaian: {projekAktif.judul}
              </h3>
              <p className="text-xs text-slate-400">
                {projekAktif.sub_elemen
                  .map((k) => subElemenMap.get(k) ?? k)
                  .join(" | ")}
              </p>
            </div>
            {bolehKelola && (
              <button
                className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                disabled={menyimpan}
                onClick={() => void handleSimpanSkor()}
                type="button"
              >
                {menyimpan ? "Menyimpan..." : "Simpan Capaian Projek"}
              </button>
            )}
          </div>

          <div className="space-y-3">
            {skorSiswa.map((s) => {
              const pjg = unicodeLengthKokurikuler(s.catatan_proses ?? "");
              return (
                <div
                  className="rounded-lg border border-white/10 bg-slate-950/70 p-3"
                  key={s.id_siswa}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-white">
                      {s.nama_lengkap}{" "}
                      {s.nis && (
                        <span className="text-xs text-slate-400">
                          ({s.nis})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {projekAktif.sub_elemen.map((kode) => (
                      <div key={kode}>
                        <label
                          className="block text-xs text-slate-300"
                          htmlFor={`${uid}-${s.id_siswa}-${kode}`}
                        >
                          {kode}
                        </label>
                        <select
                          className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                          disabled={!bolehKelola}
                          id={`${uid}-${s.id_siswa}-${kode}`}
                          onChange={(e) =>
                            ubahCapaian(
                              s.id_siswa,
                              kode,
                              e.target.value as SkalaKokurikuler | "",
                            )
                          }
                          value={s.capaian[kode] ?? ""}
                        >
                          <option value="">Belum dinilai</option>
                          {SKALA_KOKURIKULER.map((sk) => (
                            <option key={sk} value={sk}>
                              {sk} — {LABEL_SKALA_KOKURIKULER[sk]}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        className="text-xs text-slate-300"
                        htmlFor={`${uid}-cat-${s.id_siswa}`}
                      >
                        Catatan Proses ({pjg}/{MAKS_CATATAN_PROSES})
                      </label>
                      {bolehKelola && (
                        <div className="flex flex-wrap gap-1">
                          {TEMPLATE_CATATAN_KOKURIKULER.map((tpl, idx) => (
                            <button
                              className="rounded border border-white/15 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
                              key={tpl}
                              onClick={() => ubahCatatan(s.id_siswa, tpl)}
                              type="button"
                            >
                              Template {idx + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <textarea
                      className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
                      disabled={!bolehKelola}
                      id={`${uid}-cat-${s.id_siswa}`}
                      onChange={(e) => ubahCatatan(s.id_siswa, e.target.value)}
                      rows={2}
                      value={s.catatan_proses ?? ""}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        isOpen={modalBuka}
        onClose={() => setModalBuka(false)}
        title={editId ? "Ubah Projek Kokurikuler" : "Tambah Projek Kokurikuler"}
        titleId={`${uid}-modal-projek`}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => void handleSimpanProjek(e)}
        >
          <div>
            <label
              className="block text-xs font-medium text-slate-300"
              htmlFor={`${uid}-tema`}
            >
              Tema Projek
            </label>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              id={`${uid}-tema`}
              onChange={(e) => setTema(e.target.value)}
              placeholder="Mis. Gaya Hidup Berkelanjutan"
              required
              value={tema}
            />
          </div>
          <div>
            <label
              className="block text-xs font-medium text-slate-300"
              htmlFor={`${uid}-judul`}
            >
              Judul Projek
            </label>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              id={`${uid}-judul`}
              onChange={(e) => setJudul(e.target.value)}
              placeholder="Mis. Pengolahan Sampah Organik Sekolah"
              required
              value={judul}
            />
          </div>
          <div>
            <label
              className="block text-xs font-medium text-slate-300"
              htmlFor={`${uid}-deskripsi`}
            >
              Deskripsi Singkat (Opsional)
            </label>
            <textarea
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              id={`${uid}-deskripsi`}
              onChange={(e) => setDeskripsi(e.target.value)}
              rows={2}
              value={deskripsi}
            />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-300">
              Sub-elemen Target ({subElemenDipilih.length}/12)
            </div>
            <div className="mt-1.5 max-h-56 space-y-2 overflow-y-auto rounded-lg border border-white/10 bg-slate-950 p-2.5">
              {dimensi.map((d) => (
                <div key={d.kode_dimensi}>
                  <div className="text-xs font-semibold text-amber-300">
                    {d.kode_dimensi}. {d.nama_dimensi}
                  </div>
                  {d.elemen.map((el) => (
                    <div className="ml-2 mt-1 space-y-1" key={el.kode_elemen}>
                      <div className="text-[11px] font-medium text-slate-400">
                        {el.nama_elemen}
                      </div>
                      {el.sub_elemen.map((sub) => {
                        const checked = subElemenDipilih.includes(sub.kode);
                        return (
                          <label
                            className="flex items-start gap-2 text-xs text-slate-200"
                            key={sub.kode}
                          >
                            <input
                              checked={checked}
                              className="mt-0.5"
                              onChange={() => toggleSubElemen(sub.kode)}
                              type="checkbox"
                            />
                            <span>
                              <strong>{sub.kode}</strong> — {sub.rumusan}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalBuka(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"
              disabled={menyimpan}
              type="submit"
            >
              {menyimpan ? "Menyimpan..." : "Simpan Projek"}
            </button>
          </div>
        </form>
      </Modal>
      {dialogKonfirmasi}
    </div>
  );
}
