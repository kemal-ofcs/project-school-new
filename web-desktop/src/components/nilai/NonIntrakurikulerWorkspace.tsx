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
  daftarFisikSd,
  daftarMasterEkskul,
  daftarNilaiEkskul,
  daftarPklSmk,
  daftarPrestasiSiswa,
  hapusMasterEkskul,
  hapusNilaiEkskul,
  hapusPklSmk,
  hapusPrestasiSiswa,
  simpanFisikSd,
  simpanMasterEkskul,
  simpanNilaiEkskul,
  simpanPklSmk,
  simpanPrestasiSiswa,
  tarikFisikDariUks,
} from "@/lib/gateways/rapor";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  hitungDurasiPklBulan,
  KATEGORI_PRESTASI,
  type KategoriPrestasi,
  PREDIKAT_NON_INTRA,
  type PredikatNonIntra,
  TINGKAT_PRESTASI,
  type TingkatPrestasi,
} from "@/lib/validations/non-intrakurikuler";
import type { Semester } from "@/types/grades";
import type {
  EkskulAnggotaNilaiItem,
  EkskulMasterItem,
  FisikKesehatanSdItem,
  PklNilaiSmkItem,
  PrestasiSiswaItem,
} from "@/types/rapor";

interface SiswaOpsi {
  id_siswa: string;
  nama_lengkap: string;
  nis?: string | null;
}

interface Props {
  idTahunAjaran: string;
  semester: Semester;
  idRombel: string;
  idUnit?: string | null;
  jenjang?: string | null;
  tampilFisikSd?: boolean;
  siswaList: SiswaOpsi[];
  bolehEkskul: boolean;
  bolehPrestasi: boolean;
  bolehPkl: boolean;
  bolehFisik: boolean;
  bolehTarikUks: boolean;
}

export function NonIntrakurikulerWorkspace({
  idTahunAjaran,
  semester,
  idRombel,
  idUnit,
  jenjang,
  tampilFisikSd = false,
  siswaList,
  bolehEkskul,
  bolehPrestasi,
  bolehPkl,
  bolehFisik,
  bolehTarikUks,
}: Props) {
  const uid = useId();
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const isSubmittingRef = useRef(false);

  const tampilPkl = jenjang === "SMK";
  const tampilFisik = jenjang === "SD" || tampilFisikSd;

  const [subTab, setSubTab] = useState<"ekskul" | "prestasi" | "pkl" | "fisik">(
    "ekskul",
  );
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);

  // Ekskul state
  const [masterEkskul, setMasterEkskul] = useState<EkskulMasterItem[]>([]);
  const [nilaiEkskul, setNilaiEkskul] = useState<EkskulAnggotaNilaiItem[]>([]);
  const [ekskulDipilih, setEkskulDipilih] = useState("");
  const [modalEkskul, setModalEkskul] = useState(false);
  const [namaEkskulBaru, setNamaEkskulBaru] = useState("");
  const [predikatMassal, setPredikatMassal] =
    useState<PredikatNonIntra>("Baik");

  // Prestasi state
  const [prestasiList, setPrestasiList] = useState<PrestasiSiswaItem[]>([]);
  const [modalPrestasi, setModalPrestasi] = useState(false);
  const [pSiswa, setPSiswa] = useState("");
  const [pKategori, setPKategori] = useState<KategoriPrestasi>("Akademik");
  const [pTingkat, setPTingkat] = useState<TingkatPrestasi>("Sekolah");
  const [pNama, setPNama] = useState("");
  const [pPenyelenggara, setPPenyelenggara] = useState("");
  const [pTanggal, setPTanggal] = useState("");
  const [pKet, setPKet] = useState("");

  // PKL state
  const [pklList, setPklList] = useState<PklNilaiSmkItem[]>([]);
  const [modalPkl, setModalPkl] = useState(false);
  const [pklSiswa, setPklSiswa] = useState("");
  const [pklMitra, setPklMitra] = useState("");
  const [pklLokasi, setPklLokasi] = useState("");
  const [pklMulai, setPklMulai] = useState("");
  const [pklSelesai, setPklSelesai] = useState("");
  const [pklNilai, setPklNilai] = useState("");
  const [pklPredikat, setPklPredikat] = useState<PredikatNonIntra>("Baik");
  const [pklKet, setPklKet] = useState("");

  // Fisik SD state
  const [fisikList, setFisikList] = useState<FisikKesehatanSdItem[]>([]);

  useEffect(() => {
    if (subTab === "pkl" && !tampilPkl) setSubTab("ekskul");
    if (subTab === "fisik" && !tampilFisik) setSubTab("ekskul");
  }, [subTab, tampilPkl, tampilFisik]);

  const muatEkskul = useCallback(async () => {
    if (!idTahunAjaran || !idRombel) return;
    try {
      const [mRes, nRes] = await Promise.all([
        daftarMasterEkskul({ id_unit: idUnit ?? undefined }),
        daftarNilaiEkskul({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel,
        }),
      ]);
      setMasterEkskul(mRes.items);
      setNilaiEkskul(nRes.items);
      if (mRes.items.length > 0) {
        setEkskulDipilih((prev) =>
          mRes.items.some((e) => e.id_ekskul === prev)
            ? prev
            : mRes.items[0].id_ekskul,
        );
      }
    } catch (err) {
      setGalat(
        err instanceof Error
          ? err.message
          : "Gagal memuat data ekstrakurikuler.",
      );
    }
  }, [idTahunAjaran, semester, idRombel, idUnit]);

  const muatPrestasi = useCallback(async () => {
    if (!idTahunAjaran || !idRombel) return;
    try {
      const res = await daftarPrestasiSiswa({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setPrestasiList(res.items);
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal memuat prestasi.");
    }
  }, [idTahunAjaran, semester, idRombel]);

  const muatPkl = useCallback(async () => {
    if (!idTahunAjaran || !idRombel || !tampilPkl) return;
    try {
      const res = await daftarPklSmk({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setPklList(res.items);
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal memuat data PKL.");
    }
  }, [idTahunAjaran, semester, idRombel, tampilPkl]);

  const muatFisik = useCallback(async () => {
    if (!idTahunAjaran || !idRombel || !tampilFisik) return;
    try {
      const res = await daftarFisikSd({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setFisikList(res.items);
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal memuat data fisik SD.",
      );
    }
  }, [idTahunAjaran, semester, idRombel, tampilFisik]);

  useEffect(() => {
    if (subTab === "ekskul") void muatEkskul();
    else if (subTab === "prestasi") void muatPrestasi();
    else if (subTab === "pkl") void muatPkl();
    else if (subTab === "fisik") void muatFisik();
  }, [subTab, muatEkskul, muatPrestasi, muatPkl, muatFisik]);

  const previewDurasiPkl = useMemo(() => {
    if (!pklMulai || !pklSelesai) return null;
    try {
      return hitungDurasiPklBulan(pklMulai, pklSelesai);
    } catch {
      return null;
    }
  }, [pklMulai, pklSelesai]);

  async function handleTambahMasterEkskul(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanMasterEkskul({
        id_unit: idUnit ?? null,
        nama_ekskul: namaEkskulBaru,
        is_aktif: true,
      });
      setNamaEkskulBaru("");
      setModalEkskul(false);
      setKabar("Ekstrakurikuler baru ditambahkan.");
      await muatEkskul();
      setEkskulDipilih(res.id_ekskul);
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menambah ekstrakurikuler.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleHapusMasterEkskul(item: EkskulMasterItem) {
    const ok = await konfirmasi({
      title: "Hapus Ekstrakurikuler",
      description: `Hapus "${item.nama_ekskul}" dari master ekstrakurikuler?`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await hapusMasterEkskul(item.id_ekskul);
      setKabar("Master ekstrakurikuler dihapus.");
      await muatEkskul();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menghapus ekstrakurikuler.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function handleDaftarkanMassalRombel() {
    if (!ekskulDipilih || siswaList.length === 0 || isSubmittingRef.current)
      return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanNilaiEkskul({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_ekskul: ekskulDipilih,
        id_rombel: idRombel,
        items: siswaList.map((s) => ({
          id_siswa: s.id_siswa,
          predikat: predikatMassal,
        })),
      });
      setKabar(`Berhasil mendaftarkan/menyimpan ${res.tersimpan} siswa.`);
      await muatEkskul();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menyimpan nilai ekskul.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleSimpanBarisEkskul(row: EkskulAnggotaNilaiItem) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    try {
      await simpanNilaiEkskul({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_ekskul: row.id_ekskul,
        id_rombel: row.id_rombel,
        items: [
          {
            id_siswa: row.id_siswa,
            predikat: row.predikat,
            keterangan: row.keterangan,
          },
        ],
      });
      setKabar(`Nilai ekskul ${row.nama_lengkap} diperbarui.`);
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal memperbarui nilai ekskul.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleHapusBarisEkskul(row: EkskulAnggotaNilaiItem) {
    const ok = await konfirmasi({
      title: "Hapus Nilai Ekskul",
      description: `Hapus keanggotaan "${row.nama_lengkap}" di ${row.nama_ekskul}?`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await hapusNilaiEkskul(row.id_anggota);
      setKabar("Anggota ekskul dihapus.");
      await muatEkskul();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menghapus anggota ekskul.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function handleSimpanPrestasi(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      await simpanPrestasiSiswa({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_siswa: pSiswa,
        kategori: pKategori,
        tingkat: pTingkat,
        nama_prestasi: pNama,
        penyelenggara: pPenyelenggara || null,
        tanggal: pTanggal || null,
        keterangan: pKet || null,
      });
      setModalPrestasi(false);
      setPNama("");
      setPPenyelenggara("");
      setPTanggal("");
      setPKet("");
      setKabar("Prestasi siswa disimpan.");
      await muatPrestasi();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menyimpan prestasi.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleHapusPrestasi(item: PrestasiSiswaItem) {
    const ok = await konfirmasi({
      title: "Hapus Prestasi",
      description: `Hapus prestasi "${item.nama_prestasi}" milik ${item.nama_lengkap}?`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await hapusPrestasiSiswa(item.id_prestasi);
      setKabar("Prestasi dihapus.");
      await muatPrestasi();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menghapus prestasi.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function handleSimpanPkl(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      await simpanPklSmk({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        id_siswa: pklSiswa,
        mitra_dudi: pklMitra,
        lokasi: pklLokasi || null,
        tanggal_mulai: pklMulai,
        tanggal_selesai: pklSelesai,
        nilai_angka: pklNilai ? Number(pklNilai) : null,
        predikat: pklPredikat,
        keterangan: pklKet || null,
      });
      setModalPkl(false);
      setPklMitra("");
      setPklLokasi("");
      setPklNilai("");
      setPklKet("");
      setKabar("Data PKL siswa disimpan.");
      await muatPkl();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menyimpan data PKL.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleHapusPkl(item: PklNilaiSmkItem) {
    const ok = await konfirmasi({
      title: "Hapus Data PKL",
      description: `Hapus catatan PKL ${item.nama_lengkap} di ${item.mitra_dudi}?`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await hapusPklSmk(item.id_pkl);
      setKabar("Data PKL dihapus.");
      await muatPkl();
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Gagal menghapus PKL.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function handleSimpanFisikSemua() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await simpanFisikSd({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
        items: fisikList.map((f) => ({
          id_siswa: f.id_siswa,
          tinggi_cm: f.tinggi_cm,
          berat_kg: f.berat_kg,
          pendengaran: f.pendengaran,
          penglihatan: f.penglihatan,
          gigi: f.gigi,
          catatan: f.catatan,
        })),
      });
      setKabar(`Data fisik & kesehatan disimpan (${res.tersimpan} siswa).`);
      await muatFisik();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menyimpan data fisik.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  async function handleTarikUks() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const res = await tarikFisikDariUks({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_rombel: idRombel,
      });
      setKabar(
        `Tarik UKS selesai: ${res.diperbarui} siswa diperbarui, ${res.dilewati} dilewati (sudah terisi manual), ${res.total_ditemukan_uks} ditemukan di UKS.`,
      );
      await muatFisik();
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Gagal menarik data dari UKS.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  }

  if (!idTahunAjaran || !idRombel) {
    return (
      <div className="rounded-xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
        Pilih Tahun Ajaran, Semester, dan Rombel untuk mengisi komponen
        non-intrakurikuler.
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

      <div className="flex flex-wrap gap-2 rounded-xl border border-white/10 bg-slate-900 p-2">
        {(
          [
            ["ekskul", "Ekstrakurikuler", true],
            ["prestasi", "Prestasi Siswa", true],
            ["pkl", "PKL (SMK)", tampilPkl],
            ["fisik", "Fisik & Kesehatan (SD)", tampilFisik],
          ] as const
        )
          .filter(([, , tampil]) => tampil)
          .map(([kode, label]) => (
            <button
              className={`min-h-11 rounded-lg px-3.5 py-2 text-sm font-medium ${
                subTab === kode
                  ? "bg-amber-500 text-slate-950"
                  : "border border-white/10 text-slate-300 hover:bg-slate-800"
              }`}
              key={kode}
              onClick={() => setSubTab(kode)}
              type="button"
            >
              {label}
            </button>
          ))}
      </div>

      {subTab === "ekskul" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-white/10 bg-slate-900 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  className="block text-xs text-slate-300"
                  htmlFor={`${uid}-ekskul-pilih`}
                >
                  Pilih Ekstrakurikuler
                </label>
                <select
                  className="mt-1 min-h-11 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  id={`${uid}-ekskul-pilih`}
                  onChange={(e) => setEkskulDipilih(e.target.value)}
                  value={ekskulDipilih}
                >
                  <option value="">-- Pilih ekskul --</option>
                  {masterEkskul.map((m) => (
                    <option key={m.id_ekskul} value={m.id_ekskul}>
                      {m.nama_ekskul}
                      {m.is_aktif === 1 ? "" : " (nonaktif)"}
                    </option>
                  ))}
                </select>
              </div>
              {bolehEkskul && (
                <>
                  <div>
                    <label
                      className="block text-xs text-slate-300"
                      htmlFor={`${uid}-predikat-massal`}
                    >
                      Predikat Awal
                    </label>
                    <select
                      className="mt-1 min-h-11 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                      id={`${uid}-predikat-massal`}
                      onChange={(e) =>
                        setPredikatMassal(e.target.value as PredikatNonIntra)
                      }
                      value={predikatMassal}
                    >
                      {PREDIKAT_NON_INTRA.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    className="min-h-11 rounded-lg bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"
                    disabled={!ekskulDipilih || menyimpan}
                    onClick={() => void handleDaftarkanMassalRombel()}
                    type="button"
                  >
                    Daftarkan 1 Rombel
                  </button>
                </>
              )}
            </div>
            {bolehEkskul && (
              <button
                className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
                onClick={() => setModalEkskul(true)}
                type="button"
              >
                + Master Ekskul
              </button>
            )}
          </div>

          {masterEkskul.length > 0 && bolehEkskul && (
            <div className="flex flex-wrap gap-2">
              {masterEkskul.map((m) => (
                <div
                  className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
                  key={m.id_ekskul}
                >
                  <span>{m.nama_ekskul}</span>
                  <button
                    className="text-rose-300 hover:underline"
                    onClick={() => void handleHapusMasterEkskul(m)}
                    type="button"
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {nilaiEkskul.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
                Belum ada anggota ekstrakurikuler pada rombel ini.
              </div>
            ) : (
              nilaiEkskul.map((row) => (
                <div
                  className="grid items-center gap-2 rounded-xl border border-white/10 bg-slate-900 p-3 md:grid-cols-12"
                  key={row.id_anggota}
                >
                  <div className="md:col-span-3">
                    <div className="text-sm font-medium text-white">
                      {row.nama_lengkap}
                    </div>
                    <div className="text-xs text-amber-300">
                      {row.nama_ekskul}
                    </div>
                  </div>
                  <div className="md:col-span-2">
                    <select
                      aria-label={`Predikat ${row.nama_lengkap}`}
                      className="min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
                      disabled={!bolehEkskul}
                      onChange={(e) => {
                        const val = (e.target.value ||
                          null) as PredikatNonIntra | null;
                        setNilaiEkskul((prev) =>
                          prev.map((x) =>
                            x.id_anggota === row.id_anggota
                              ? { ...x, predikat: val }
                              : x,
                          ),
                        );
                      }}
                      value={row.predikat ?? ""}
                    >
                      <option value="">-- Predikat --</option>
                      {PREDIKAT_NON_INTRA.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-5">
                    <input
                      aria-label={`Keterangan ${row.nama_lengkap}`}
                      className="min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white"
                      disabled={!bolehEkskul}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNilaiEkskul((prev) =>
                          prev.map((x) =>
                            x.id_anggota === row.id_anggota
                              ? { ...x, keterangan: val }
                              : x,
                          ),
                        );
                      }}
                      placeholder="Keterangan capaian kegiatan..."
                      value={row.keterangan ?? ""}
                    />
                  </div>
                  {bolehEkskul && (
                    <div className="flex gap-1.5 md:col-span-2 md:justify-end">
                      <button
                        className="min-h-11 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                        onClick={() => void handleSimpanBarisEkskul(row)}
                        type="button"
                      >
                        Simpan
                      </button>
                      <button
                        className="min-h-11 rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300"
                        onClick={() => void handleHapusBarisEkskul(row)}
                        type="button"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "prestasi" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900 p-4">
            <h3 className="text-sm font-semibold text-white">
              Catatan Prestasi Siswa
            </h3>
            {bolehPrestasi && (
              <button
                className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
                onClick={() => {
                  setPSiswa(siswaList[0]?.id_siswa ?? "");
                  setModalPrestasi(true);
                }}
                type="button"
              >
                + Tambah Prestasi
              </button>
            )}
          </div>
          {prestasiList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
              Belum ada catatan prestasi pada rombel ini.
            </div>
          ) : (
            <div className="space-y-2">
              {prestasiList.map((item) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900 p-3.5"
                  key={item.id_prestasi}
                >
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {item.nama_lengkap} — {item.nama_prestasi}
                    </div>
                    <div className="text-xs text-slate-300">
                      {item.kategori} · Tingkat {item.tingkat}
                      {item.penyelenggara ? ` · ${item.penyelenggara}` : ""}
                      {item.tanggal ? ` · ${item.tanggal}` : ""}
                    </div>
                  </div>
                  {bolehPrestasi && (
                    <button
                      className="min-h-11 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300"
                      onClick={() => void handleHapusPrestasi(item)}
                      type="button"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === "pkl" && tampilPkl && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900 p-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Praktik Kerja Lapangan (PKL — SMK)
              </h3>
              <p className="text-xs text-slate-400">
                Durasi bulan dihitung otomatis dari tanggal mulai dan selesai.
              </p>
            </div>
            {bolehPkl && (
              <button
                className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
                onClick={() => {
                  setPklSiswa(siswaList[0]?.id_siswa ?? "");
                  setModalPkl(true);
                }}
                type="button"
              >
                + Tambah PKL
              </button>
            )}
          </div>
          {pklList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
              Belum ada data PKL pada rombel ini.
            </div>
          ) : (
            <div className="space-y-2">
              {pklList.map((item) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900 p-3.5"
                  key={item.id_pkl}
                >
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {item.nama_lengkap} — {item.mitra_dudi}
                    </div>
                    <div className="text-xs text-slate-300">
                      {item.lokasi ? `${item.lokasi} · ` : ""}
                      {item.tanggal_mulai} s.d. {item.tanggal_selesai} (
                      {item.durasi_bulan} bulan)
                      {item.nilai_angka != null
                        ? ` · Nilai: ${item.nilai_angka}`
                        : ""}
                      {item.predikat ? ` (${item.predikat})` : ""}
                    </div>
                  </div>
                  {bolehPkl && (
                    <button
                      className="min-h-11 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300"
                      onClick={() => void handleHapusPkl(item)}
                      type="button"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === "fisik" && tampilFisik && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900 p-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Pertumbuhan Fisik & Kesehatan Siswa
              </h3>
              <p className="text-xs text-slate-400">
                Tarik dari UKS hanya mengisi tinggi/berat yang masih kosong
                tanpa menimpa isian manual wali kelas.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {bolehTarikUks && bolehFisik && (
                <button
                  className="min-h-11 rounded-lg border border-sky-400/50 bg-sky-950/50 px-3.5 py-2 text-sm font-medium text-sky-200 hover:bg-sky-900/60"
                  disabled={menyimpan}
                  onClick={() => void handleTarikUks()}
                  type="button"
                >
                  Tarik Data Terbaru dari UKS
                </button>
              )}
              {bolehFisik && (
                <button
                  className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950"
                  disabled={menyimpan}
                  onClick={() => void handleSimpanFisikSemua()}
                  type="button"
                >
                  {menyimpan ? "Menyimpan..." : "Simpan Semua"}
                </button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            {fisikList.map((f) => (
              <div
                className="grid gap-2 rounded-xl border border-white/10 bg-slate-900 p-3 md:grid-cols-12"
                key={f.id_siswa}
              >
                <div className="md:col-span-3">
                  <div className="text-sm font-medium text-white">
                    {f.nama_lengkap}
                  </div>
                  {f.sumber_uks_at && (
                    <div className="text-[11px] text-sky-300">
                      UKS: {f.sumber_uks_at}
                    </div>
                  )}
                </div>
                <div className="md:col-span-2">
                  <label
                    className="block text-[11px] text-slate-400"
                    htmlFor={`${uid}-tb-${f.id_siswa}`}
                  >
                    Tinggi (cm)
                  </label>
                  <input
                    className="mt-0.5 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 text-sm text-white"
                    disabled={!bolehFisik}
                    id={`${uid}-tb-${f.id_siswa}`}
                    onChange={(e) => {
                      const v = e.target.value ? Number(e.target.value) : null;
                      setFisikList((prev) =>
                        prev.map((x) =>
                          x.id_siswa === f.id_siswa
                            ? { ...x, tinggi_cm: v }
                            : x,
                        ),
                      );
                    }}
                    type="number"
                    value={f.tinggi_cm ?? ""}
                  />
                </div>
                <div className="md:col-span-2">
                  <label
                    className="block text-[11px] text-slate-400"
                    htmlFor={`${uid}-bb-${f.id_siswa}`}
                  >
                    Berat (kg)
                  </label>
                  <input
                    className="mt-0.5 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 text-sm text-white"
                    disabled={!bolehFisik}
                    id={`${uid}-bb-${f.id_siswa}`}
                    onChange={(e) => {
                      const v = e.target.value ? Number(e.target.value) : null;
                      setFisikList((prev) =>
                        prev.map((x) =>
                          x.id_siswa === f.id_siswa ? { ...x, berat_kg: v } : x,
                        ),
                      );
                    }}
                    type="number"
                    value={f.berat_kg ?? ""}
                  />
                </div>
                <div className="md:col-span-2">
                  <label
                    className="block text-[11px] text-slate-400"
                    htmlFor={`${uid}-dengar-${f.id_siswa}`}
                  >
                    Pendengaran
                  </label>
                  <input
                    className="mt-0.5 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 text-sm text-white"
                    disabled={!bolehFisik}
                    id={`${uid}-dengar-${f.id_siswa}`}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      setFisikList((prev) =>
                        prev.map((x) =>
                          x.id_siswa === f.id_siswa
                            ? { ...x, pendengaran: v }
                            : x,
                        ),
                      );
                    }}
                    placeholder="Baik"
                    value={f.pendengaran ?? ""}
                  />
                </div>
                <div className="md:col-span-3">
                  <label
                    className="block text-[11px] text-slate-400"
                    htmlFor={`${uid}-lihat-${f.id_siswa}`}
                  >
                    Penglihatan & Gigi
                  </label>
                  <input
                    className="mt-0.5 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 text-sm text-white"
                    disabled={!bolehFisik}
                    id={`${uid}-lihat-${f.id_siswa}`}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      setFisikList((prev) =>
                        prev.map((x) =>
                          x.id_siswa === f.id_siswa
                            ? { ...x, penglihatan: v }
                            : x,
                        ),
                      );
                    }}
                    placeholder="Baik / Sehat"
                    value={f.penglihatan ?? ""}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        isOpen={modalEkskul}
        onClose={() => setModalEkskul(false)}
        title="Tambah Master Ekstrakurikuler"
        titleId={`${uid}-modal-ekskul`}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => void handleTambahMasterEkskul(e)}
        >
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-nama-ekskul`}
            >
              Nama Ekstrakurikuler
            </label>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-nama-ekskul`}
              onChange={(e) => setNamaEkskulBaru(e.target.value)}
              placeholder="Mis. Pramuka / Futsal / Karya Ilmiah"
              required
              value={namaEkskulBaru}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalEkskul(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
              disabled={menyimpan}
              type="submit"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={modalPrestasi}
        onClose={() => setModalPrestasi(false)}
        title="Tambah Prestasi Siswa"
        titleId={`${uid}-modal-prestasi`}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => void handleSimpanPrestasi(e)}
        >
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-p-siswa`}
            >
              Siswa
            </label>
            <select
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-p-siswa`}
              onChange={(e) => setPSiswa(e.target.value)}
              required
              value={pSiswa}
            >
              {siswaList.map((s) => (
                <option key={s.id_siswa} value={s.id_siswa}>
                  {s.nama_lengkap}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-p-kat`}
              >
                Kategori
              </label>
              <select
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-p-kat`}
                onChange={(e) =>
                  setPKategori(e.target.value as KategoriPrestasi)
                }
                value={pKategori}
              >
                {KATEGORI_PRESTASI.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-p-tingkat`}
              >
                Tingkat
              </label>
              <select
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-p-tingkat`}
                onChange={(e) => setPTingkat(e.target.value as TingkatPrestasi)}
                value={pTingkat}
              >
                {TINGKAT_PRESTASI.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-p-nama`}
            >
              Nama Kejuaraan / Prestasi
            </label>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-p-nama`}
              onChange={(e) => setPNama(e.target.value)}
              required
              value={pNama}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-p-peny`}
              >
                Penyelenggara
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-p-peny`}
                onChange={(e) => setPPenyelenggara(e.target.value)}
                value={pPenyelenggara}
              />
            </div>
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-p-tgl`}
              >
                Tanggal
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-p-tgl`}
                onChange={(e) => setPTanggal(e.target.value)}
                type="date"
                value={pTanggal}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalPrestasi(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
              disabled={menyimpan}
              type="submit"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={modalPkl}
        onClose={() => setModalPkl(false)}
        title="Tambah Data PKL (SMK)"
        titleId={`${uid}-modal-pkl`}
      >
        <form className="space-y-3" onSubmit={(e) => void handleSimpanPkl(e)}>
          <div>
            <label
              className="block text-xs text-slate-300"
              htmlFor={`${uid}-pkl-siswa`}
            >
              Siswa
            </label>
            <select
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
              id={`${uid}-pkl-siswa`}
              onChange={(e) => setPklSiswa(e.target.value)}
              required
              value={pklSiswa}
            >
              {siswaList.map((s) => (
                <option key={s.id_siswa} value={s.id_siswa}>
                  {s.nama_lengkap}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-mitra`}
              >
                Mitra DUDI
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-mitra`}
                onChange={(e) => setPklMitra(e.target.value)}
                required
                value={pklMitra}
              />
            </div>
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-lok`}
              >
                Lokasi / Kota
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-lok`}
                onChange={(e) => setPklLokasi(e.target.value)}
                value={pklLokasi}
              />
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-mulai`}
              >
                Tanggal Mulai
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-mulai`}
                onChange={(e) => setPklMulai(e.target.value)}
                required
                type="date"
                value={pklMulai}
              />
            </div>
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-selesai`}
              >
                Tanggal Selesai
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-selesai`}
                onChange={(e) => setPklSelesai(e.target.value)}
                required
                type="date"
                value={pklSelesai}
              />
            </div>
          </div>
          {previewDurasiPkl !== null && (
            <div className="text-xs text-emerald-300">
              Estimasi durasi: {previewDurasiPkl} bulan
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-nilai`}
              >
                Nilai Angka (0–100)
              </label>
              <input
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-nilai`}
                max={100}
                min={0}
                onChange={(e) => setPklNilai(e.target.value)}
                step="0.1"
                type="number"
                value={pklNilai}
              />
            </div>
            <div>
              <label
                className="block text-xs text-slate-300"
                htmlFor={`${uid}-pkl-pred`}
              >
                Predikat
              </label>
              <select
                className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"
                id={`${uid}-pkl-pred`}
                onChange={(e) =>
                  setPklPredikat(e.target.value as PredikatNonIntra)
                }
                value={pklPredikat}
              >
                {PREDIKAT_NON_INTRA.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm text-slate-300"
              onClick={() => setModalPkl(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className="min-h-11 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
              disabled={menyimpan}
              type="submit"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {dialogKonfirmasi}
    </div>
  );
}
