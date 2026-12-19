"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  salinIsianManualDari,
  unduhExcelKinerja,
} from "@/lib/client/kinerja-excel";
import { getDaftarTahunAjaran } from "@/lib/gateways/academic";
import {
  muatDaftarKinerja,
  muatRincianKinerja,
  muatRiwayatKinerja,
  muatSetupSurat,
  putuskanPenilaianKinerja,
  simpanPenilaianKinerja,
} from "@/lib/gateways/hris";
import { syncNow } from "@/lib/gateways/sync-status";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { inisialNama, ronaAvatar } from "@/lib/utils/personnel-initials";
import type { SetupSurat } from "@/lib/validations/hr-beban";
import {
  type BarisNilai,
  type BelumDinilai,
  type DaftarKinerja,
  formatNilai,
  JENIS_PERIODE,
  type JenisKeputusan,
  type JenisPeriode,
  type KelompokKinerja,
  kalimatRincian,
  nilaiAkhir,
  PERIODE_RENTANG,
  PESAN_OTOMATIS_BERUBAH,
  type PenilaianDaftar,
  type RincianKinerja,
  type RiwayatKinerja,
  type SatuanMengajar,
  STATUS_DIAJUKAN,
  STATUS_DIBATALKAN,
  STATUS_DRAF,
  STATUS_FINAL,
  type StatusKinerja,
  type TahunAjaran,
  type TandaKinerja,
  type TemplateKinerja,
  TIPE_JURNAL,
  TIPE_KEHADIRAN,
  TIPE_MANUAL,
  TIPE_PRESENSI,
  uraiRincian,
} from "@/lib/validations/hr-kinerja";
import {
  INPUT,
  KARTU_SEKSI,
  LABEL,
  PERINGATAN,
  pesanGalat,
  TOMBOL,
  TOMBOL_UTAMA,
} from "./gaya";
import {
  hitungRingkasanKinerja,
  type SaringanKinerja,
  statusPillTerlihat,
  susunCatatanBelumDinilai,
} from "./kinerjaHelper";
import {
  cetakSurat,
  lembarKinerja,
  lembarKinerjaBanyak,
  tanggalWibDari,
} from "./suratKepegawaian";
import { PopoverCepat } from "./TooltipCepat";

/**
 * Alur penilaian kinerja (HRIS Fase 5b, §23.2.2–23.2.6): daftar per periode,
 * rincian dengan rumus kehadiran, dan aksi Ajukan/Kembalikan/Final/Batal/
 * Koreksi. Izin, cakupan unit, dan "diri sendiri" dinilai ulang backend dari
 * sesi; tombol di sini hanya menyembunyikan yang jelas tidak berlaku.
 */

const LABEL_TANDA: Record<TandaKinerja, string> = {
  bukan_penilai_bawaan: "Bukan penilai bawaan",
  dinilai_dan_difinalkan_sama: "Dinilai dan difinalkan orang yang sama",
  otomatis_diubah: "Skor otomatis diubah penilai",
  otomatis_manual: "Aspek otomatis diisi manual",
  periode_tidak_penuh: "Tidak aktif sepanjang periode",
  periode_belum_selesai: "Dihitung sebelum periode selesai",
  pengajuan_menunggu: "Ada pengajuan cuti/izin yang belum diputus",
  asn: "ASN: penilaian resminya di platform pemerintah",
  otomatis_berubah: "Hitungan hari ini berbeda dari angka yang dibekukan",
};

const WARNA_STATUS: Record<StatusKinerja, string> = {
  Draf: "bg-slate-700 text-slate-200",
  Diajukan: "bg-amber-400/15 text-amber-100",
  Final: "bg-emerald-400/15 text-emerald-100",
  Dibatalkan: "bg-rose-400/15 text-rose-100",
};

function AvatarInisial({ nama }: { nama: string }) {
  const rona = ronaAvatar(nama);
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-9 shrink-0 place-items-center rounded-xl border border-white/15 text-xs font-black text-on-accent"
      style={{
        background: `linear-gradient(135deg, hsl(${rona},70%,35%) 0%, hsl(${rona},50%,22%) 100%)`,
      }}
    >
      {inisialNama(nama)}
    </span>
  );
}

type TahunPilihan = TahunAjaran & { aktif: boolean };

function Lencana({ status }: { status: StatusKinerja }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${WARNA_STATUS[status]}`}
    >
      {status}
    </span>
  );
}

function DaftarTanda({ tanda }: { tanda: TandaKinerja[] }) {
  if (tanda.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {tanda.map((t) => (
        <li
          key={t}
          className="rounded-full border border-amber-300/25 px-2 py-0.5 text-xs text-amber-100"
        >
          {LABEL_TANDA[t]}
        </li>
      ))}
    </ul>
  );
}

const nilaiTampil = (nilai: number | null, predikat: string | null) =>
  nilai === null ? "-" : `${formatNilai(nilai)} ${predikat ?? ""}`.trim();

/** Kunci periode `Rentang Tanggal`; kosong sampai keduanya terisi dan urut. */
const kunciRentang = (r: { mulai: string; selesai: string }) =>
  r.mulai && r.selesai && r.mulai <= r.selesai ? `${r.mulai}_${r.selesai}` : "";

const namaBerkasAman = (teks: string) =>
  teks
    .trim()
    .replaceAll(/[\\/:*?"<>|]+/g, "-")
    .replaceAll(/\s+/g, "-")
    .replaceAll(/-+/g, "-")
    .slice(0, 60) || "kinerja";

async function muatRincianFinal(ids: readonly string[]) {
  const rincian: RincianKinerja[] = [];
  for (const id of ids) {
    const r = await muatRincianKinerja(id);
    if (r.status === STATUS_FINAL) rincian.push(r);
  }
  return rincian;
}

/** Muat satu atau banyak penilaian Final dan buka dialog cetak A4 multi-lembar. */
export async function cetakBanyakPenilaian(ids: readonly string[]) {
  const daftar = await muatRincianFinal(ids);
  if (daftar.length === 0) {
    throw new Error("Pilih minimal satu penilaian Final untuk dicetak.");
  }
  const cacheSetup = new Map<string, SetupSurat>();
  const lembar: {
    dasar: { setup: SetupSurat; nomor: string; tanggal: string };
    rincian: RincianKinerja;
  }[] = [];
  for (const r of daftar) {
    const final = r.keputusan.filter((k) => k.jenis === STATUS_FINAL).at(-1);
    const tanggal = tanggalWibDari(final?.created_at ?? "");
    let setup = cacheSetup.get(tanggal);
    if (!setup) {
      setup = await muatSetupSurat(tanggal);
      cacheSetup.set(tanggal, setup);
    }
    lembar.push({ dasar: { setup, nomor: "", tanggal }, rincian: r });
  }
  cetakSurat(lembarKinerjaBanyak(lembar));
}

async function eksporExcelPenilaian(
  ids: readonly string[],
  labelBerkas: string,
) {
  const daftar = await muatRincianFinal(ids);
  if (daftar.length === 0) {
    throw new Error("Pilih minimal satu penilaian Final untuk diekspor.");
  }
  const namaBerkas = `penilaian-kinerja-${namaBerkasAman(labelBerkas)}.xlsx`;
  return await unduhExcelKinerja(daftar, namaBerkas);
}

/** Bagian Penilaian di tab Kinerja `/kepegawaian`. */
export function DaftarPenilaianKinerja({
  template,
  bolehNilai,
  bolehPutus,
  onPesan,
  onGalat,
  onBersihGalat,
}: {
  template: TemplateKinerja[];
  bolehNilai: boolean;
  bolehPutus: boolean;
  onPesan: (pesan: string) => void;
  onGalat: (pesan: string) => void;
  onBersihGalat?: () => void;
}) {
  const [tahun, setTahun] = useState<TahunPilihan[]>([]);
  const [jenis, setJenis] = useState<JenisPeriode>("Semester");
  const [kunci, setKunci] = useState("");
  // Hanya untuk `Rentang Tanggal`; kunci = `mulai_selesai` begitu keduanya sah.
  const [rentang, setRentang] = useState({ mulai: "", selesai: "" });
  const [data, setData] = useState<DaftarKinerja | null>(null);
  const [saring, setSaring] = useState<SaringanKinerja>("Semua");
  const [cari, setCari] = useState("");
  const cariDebounced = useDebounce(cari, 200);
  const [perluSaya, setPerluSaya] = useState(false);
  const [buka, setBuka] = useState<string | null>(null);
  const [pilihFinal, setPilihFinal] = useState<string[]>([]);
  const [pilihCepat, setPilihCepat] = useState<string[]>([]);
  const [bukaCepat, setBukaCepat] = useState(false);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [mengekspor, setMengekspor] = useState(false);

  useEffect(() => {
    getDaftarTahunAjaran()
      .then((rows) => {
        const daftar = rows.map((r) => ({
          id_tahun_ajaran: String(r.id_tahun_ajaran ?? ""),
          nama_tahun: String(r.nama_tahun ?? ""),
          semester: String(r.semester ?? ""),
          tanggal_mulai: String(r.tanggal_mulai ?? ""),
          tanggal_selesai: String(r.tanggal_selesai ?? ""),
          aktif: Number(r.is_aktif) === 1,
        }));
        daftar.sort((a, b) => b.tanggal_mulai.localeCompare(a.tanggal_mulai));
        setTahun(daftar);
        const awal = daftar.find((t) => t.aktif) ?? daftar[0];
        if (awal) setKunci(awal.id_tahun_ajaran);
      })
      .catch((error) => onGalat(pesanGalat(error)));
  }, [onGalat]);

  const pilihan = useMemo(() => {
    if (jenis === "Semester") {
      return tahun.map((t) => ({
        nilai: t.id_tahun_ajaran,
        label: `${t.nama_tahun} Semester ${t.semester}`,
      }));
    }
    return [...new Set(tahun.map((t) => t.nama_tahun))].map((n) => ({
      nilai: n,
      label: `Tahun Ajaran ${n}`,
    }));
  }, [jenis, tahun]);

  const gantiJenis = (baru: JenisPeriode) => {
    setJenis(baru);
    setPilihFinal([]);
    setPilihCepat([]);
    if (baru === PERIODE_RENTANG) {
      setKunci(kunciRentang(rentang));
      return;
    }
    const aktif = tahun.find((t) => t.aktif) ?? tahun[0];
    if (!aktif) {
      setKunci("");
      return;
    }
    setKunci(baru === "Semester" ? aktif.id_tahun_ajaran : aktif.nama_tahun);
  };

  const ubahRentang = (sebagian: Partial<typeof rentang>) => {
    const baru = { ...rentang, ...sebagian };
    setRentang(baru);
    setKunci(kunciRentang(baru));
    setPilihFinal([]);
    setPilihCepat([]);
  };

  const muat = useCallback(async () => {
    if (!kunci) return;
    try {
      const hasil = await muatDaftarKinerja(jenis, kunci);
      setData(hasil);
      onBersihGalat?.();
    } catch (error) {
      setData(null);
      onGalat(pesanGalat(error));
    }
  }, [jenis, kunci, onGalat, onBersihGalat]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const mulaiMenilai = async (idKaryawan: string) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    try {
      const hasil = await simpanPenilaianKinerja({
        aksi: "Buat",
        id_karyawan: idKaryawan,
        periode_jenis: jenis,
        periode_kunci: kunci,
      });
      await muat();
      setBuka(hasil.id_penilaian);
    } catch (error) {
      onGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  // Dialog cetak dibuka sesudah modal rincian ditutup: Escape di `Modal`
  // menutup setiap modal yang terbuka (§21).
  const cetak = (r: RincianKinerja) => {
    setBuka(null);
    const final = r.keputusan.filter((k) => k.jenis === "Final").at(-1);
    const tanggal = tanggalWibDari(final?.created_at ?? "");
    muatSetupSurat(tanggal)
      .then((setup) =>
        cetakSurat(lembarKinerja({ setup, nomor: "", tanggal }, r)),
      )
      .catch((error) => onGalat(pesanGalat(error)));
  };

  const ringkasan = useMemo(
    () => hitungRingkasanKinerja(data, perluSaya, cariDebounced),
    [data, perluSaya, cariDebounced],
  );
  const pillTerlihat = useMemo(
    () => statusPillTerlihat(ringkasan.hitungan, saring),
    [ringkasan.hitungan, saring],
  );

  const penilaian = useMemo(
    () =>
      ringkasan.penilaianTersaring.filter(
        (p) => saring === "Semua" || saring === p.status,
      ),
    [ringkasan.penilaianTersaring, saring],
  );
  const belum = useMemo(
    () =>
      saring === "Semua" || saring === "Belum dinilai"
        ? ringkasan.belumTersaring
        : [],
    [ringkasan.belumTersaring, saring],
  );

  const penilaianFinal = penilaian.filter((p) => p.status === STATUS_FINAL);
  const setIdFinalTampil = new Set(penilaianFinal.map((p) => p.id_penilaian));
  const idFinalTerpilih = pilihFinal.filter((id) => setIdFinalTampil.has(id));

  const setIdBelumTampil = new Set(belum.map((b) => b.id_karyawan));
  const targetCepat = belum.filter(
    (b) =>
      setIdBelumTampil.has(b.id_karyawan) && pilihCepat.includes(b.id_karyawan),
  );
  const kelompokCepat: KelompokKinerja | null =
    targetCepat[0]?.kelompok ?? null;
  const belumGuru = belum.filter((b) => b.kelompok === "Guru");
  const belumTendik = belum.filter((b) => b.kelompok === "Tendik");
  const totalTerpilih = idFinalTerpilih.length + targetCepat.length;

  const toggleFinal = (id: string) =>
    setPilihFinal((lama) =>
      lama.includes(id) ? lama.filter((x) => x !== id) : [...lama, id],
    );

  const toggleCepat = (b: BelumDinilai) =>
    setPilihCepat((lama) => {
      if (lama.includes(b.id_karyawan)) {
        return lama.filter((x) => x !== b.id_karyawan);
      }
      if (kelompokCepat && b.kelompok !== kelompokCepat) return lama;
      return [...lama, b.id_karyawan];
    });

  const batalPilihSemua = () => {
    setPilihFinal([]);
    setPilihCepat([]);
  };

  const menuPilihCepat: MenuDropdownItem[] = [
    ...(penilaianFinal.length > 0
      ? [
          {
            id: "pilih-final",
            label: `Pilih semua Final (${penilaianFinal.length})`,
            icon: "printer" as const,
            onClick: () =>
              setPilihFinal(penilaianFinal.map((p) => p.id_penilaian)),
          },
        ]
      : []),
    ...(bolehNilai && belumGuru.length > 0
      ? [
          {
            id: "pilih-guru",
            label: `Pilih semua Guru (${belumGuru.length})`,
            icon: "users" as const,
            onClick: () => setPilihCepat(belumGuru.map((b) => b.id_karyawan)),
          },
        ]
      : []),
    ...(bolehNilai && belumTendik.length > 0
      ? [
          {
            id: "pilih-tendik",
            label: `Pilih semua Tendik (${belumTendik.length})`,
            icon: "user" as const,
            onClick: () => setPilihCepat(belumTendik.map((b) => b.id_karyawan)),
          },
        ]
      : []),
    ...(totalTerpilih > 0
      ? [
          {
            id: "batal-pilih",
            label: "Batal pilih",
            icon: "x" as const,
            onClick: batalPilihSemua,
          },
        ]
      : []),
  ];

  const cetakTerpilih = async () => {
    if (isSubmittingRef.current || idFinalTerpilih.length === 0) return;
    isSubmittingRef.current = true;
    setMengekspor(true);
    try {
      await cetakBanyakPenilaian(idFinalTerpilih);
    } catch (error) {
      onGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMengekspor(false);
    }
  };

  const eksporTerpilih = async () => {
    if (isSubmittingRef.current || idFinalTerpilih.length === 0) return;
    isSubmittingRef.current = true;
    setMengekspor(true);
    try {
      const hasil = await eksporExcelPenilaian(
        idFinalTerpilih,
        data?.periode.nama ?? kunci,
      );
      if (hasil.sukses && !hasil.cancelled) {
        onPesan(
          `Excel penilaian (${idFinalTerpilih.length} pegawai) berhasil disimpan.`,
        );
      }
    } catch (error) {
      onGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMengekspor(false);
    }
  };

  const renderCatatanPenilaian = (p: PenilaianDaftar) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {p.perlu_saya ? (
        <span className="rounded-full border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200">
          Perlu Anda nilai
        </span>
      ) : null}
      {p.tanda.length > 0 ? (
        <PopoverCepat
          triggerAriaLabel={`Lihat ${p.tanda.length} catatan audit untuk ${p.nama}`}
          triggerClassName="inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-300/20"
          trigger={
            <>
              <Icon name="alert" className="size-3 shrink-0" />
              <span>{p.tanda.length} catatan</span>
              <Icon name="chevron-down" className="size-3 shrink-0" />
            </>
          }
        >
          <p className="mb-1.5 font-semibold">Catatan audit</p>
          <ul className="list-disc space-y-1 pl-4">
            {p.tanda.map((t) => (
              <li key={t}>{LABEL_TANDA[t]}</li>
            ))}
          </ul>
        </PopoverCepat>
      ) : !p.perlu_saya ? (
        <span className="text-xs text-slate-500">-</span>
      ) : null}
    </div>
  );

  const renderCatatanBelum = (b: BelumDinilai) => {
    const info = susunCatatanBelumDinilai(b);
    if (info.daftar.length === 0) {
      return <span className="text-xs text-slate-500">-</span>;
    }
    return (
      <PopoverCepat
        triggerAriaLabel={`Lihat catatan status penilai untuk ${b.nama}`}
        triggerClassName={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${
          !b.penilai_bawaan
            ? "border-amber-300/30 bg-amber-300/10 text-amber-100 hover:bg-amber-300/20"
            : b.perlu_saya
              ? "border-sky-400/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
              : "border-white/10 bg-slate-800/70 text-slate-300 hover:bg-slate-800"
        }`}
        trigger={
          <>
            {!b.penilai_bawaan ? (
              <Icon name="alert" className="size-3 shrink-0" />
            ) : null}
            <span>{info.ringkas}</span>
            <span className="opacity-75">· {info.daftar.length}</span>
            <Icon name="chevron-down" className="size-3 shrink-0" />
          </>
        }
      >
        <p className="mb-1.5 font-semibold">Status penilai</p>
        <ul className="list-disc space-y-1 pl-4">
          {info.daftar.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </PopoverCepat>
    );
  };

  return (
    <section aria-labelledby="judul-penilaian-kinerja" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="judul-penilaian-kinerja"
            className="text-base font-semibold text-white"
          >
            Penilaian Kinerja
          </h2>
          {data ? (
            <>
              <span className="rounded-full border border-white/10 bg-slate-800/80 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                {data.periode.nama}
              </span>
              <PopoverCepat
                triggerAriaLabel="Lihat informasi aturan periode penilaian"
                triggerClassName="inline-grid size-7 place-items-center rounded-full border border-white/10 text-slate-300 transition hover:bg-white/10 hover:text-white"
                trigger={<Icon name="info" className="size-3.5" />}
              >
                <p className="font-semibold">{data.periode.nama}</p>
                <p className="mt-1">
                  {data.periode.mulai} s.d. {data.periode.selesai}. Penilaian
                  bisa diajukan sejak periode dimulai; angka otomatis dihitung
                  sampai hari pengajuan.
                </p>
              </PopoverCepat>
            </>
          ) : null}
        </div>

        {data ? (
          <div className="flex min-w-[12rem] flex-col gap-1 sm:items-end">
            <p className="text-xs font-semibold text-slate-300 tabular-nums">
              {ringkasan.sudahDinilai} dari {ringkasan.totalPegawai} dinilai ·{" "}
              {ringkasan.persen}%
            </p>
            <div className="h-1.5 w-full max-w-[14rem] overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all"
                style={{ width: `${ringkasan.persen}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {data ? (
        <fieldset
          aria-label="Filter status penilaian"
          className="hris-scroll flex gap-1.5 overflow-x-auto border-0 p-0 pb-1"
        >
          {pillTerlihat.map((s) => {
            const aktif = saring === s;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={aktif}
                onClick={() => setSaring(s)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  aktif
                    ? "border-sky-600 bg-sky-700 text-on-accent"
                    : "border-white/10 bg-slate-900/70 text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span>{s}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                    aktif
                      ? "bg-white/20 text-on-accent"
                      : "bg-white/10 text-slate-300"
                  }`}
                >
                  {ringkasan.hitungan[s]}
                </span>
              </button>
            );
          })}
        </fieldset>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            aria-label="Cari pegawai"
            placeholder="Cari pegawai..."
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            className={`${INPUT} pl-9 pr-8`}
          />
          {cari ? (
            <button
              type="button"
              aria-label="Hapus pencarian pegawai"
              onClick={() => setCari("")}
              className="absolute right-2 top-1/2 inline-grid size-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <Icon name="x" className="size-3.5" />
            </button>
          ) : null}
        </div>

        <select
          id="kinerja-jenis-periode"
          aria-label="Jenis periode"
          value={jenis}
          onChange={(e) => gantiJenis(e.target.value as JenisPeriode)}
          className={`${INPUT} w-auto`}
        >
          {JENIS_PERIODE.map((j) => (
            <option key={j} value={j}>
              {j}
            </option>
          ))}
        </select>

        {jenis === PERIODE_RENTANG ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="kinerja-rentang-mulai"
              type="date"
              aria-label="Dari tanggal"
              value={rentang.mulai}
              max={rentang.selesai || undefined}
              onChange={(e) => ubahRentang({ mulai: e.target.value })}
              className={`${INPUT} w-auto`}
            />
            <span className="text-xs text-slate-400">s.d.</span>
            <input
              id="kinerja-rentang-selesai"
              type="date"
              aria-label="Sampai tanggal"
              value={rentang.selesai}
              min={rentang.mulai || undefined}
              onChange={(e) => ubahRentang({ selesai: e.target.value })}
              className={`${INPUT} w-auto`}
            />
          </div>
        ) : (
          <select
            id="kinerja-kunci-periode"
            aria-label={
              jenis === "Semester" ? "Pilih semester" : "Pilih tahun ajaran"
            }
            value={kunci}
            onChange={(e) => {
              setKunci(e.target.value);
              batalPilihSemua();
            }}
            className={`${INPUT} w-auto max-w-[18rem]`}
          >
            {pilihan.map((p) => (
              <option key={p.nilai} value={p.nilai}>
                {p.label}
              </option>
            ))}
          </select>
        )}

        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-slate-900/70 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/5">
          <input
            type="checkbox"
            checked={perluSaya}
            onChange={(e) => setPerluSaya(e.target.checked)}
          />
          <span>Hanya yg saya nilai</span>
        </label>

        {menuPilihCepat.length > 0 ? (
          <MenuDropdown
            triggerLabel="Pilih cepat"
            triggerAriaLabel="Pilih cepat pegawai"
            align="right"
            items={menuPilihCepat}
            triggerClassName="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-900/70 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
          />
        ) : null}
      </div>

      {jenis !== PERIODE_RENTANG && tahun.length === 0 ? (
        <p className="text-sm text-slate-400">
          Belum ada tahun ajaran. Tambahkan dulu di menu Akademik.
        </p>
      ) : jenis === PERIODE_RENTANG && !kunci ? (
        <p className="text-sm text-slate-400">
          Isi tanggal mulai dan selesai periode (paling panjang 366 hari).
        </p>
      ) : !data ? (
        <p className="text-sm text-slate-400">Memuat penilaian…</p>
      ) : penilaian.length === 0 && belum.length === 0 ? (
        <div
          className={`${KARTU_SEKSI} px-4 py-8 text-center text-sm text-slate-400`}
        >
          Tidak ada pegawai untuk saringan ini.
        </div>
      ) : (
        <>
          <div className={`${KARTU_SEKSI} hidden overflow-x-auto md:block`}>
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-3">Pegawai</th>
                  <th className="px-4 py-3">Status &amp; Nilai</th>
                  <th className="px-4 py-3">Catatan / Penilai</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {penilaian.map((p) => {
                  const bisaPilihFinal = p.status === STATUS_FINAL;
                  const terpilihFinal =
                    bisaPilihFinal && idFinalTerpilih.includes(p.id_penilaian);
                  return (
                    <tr
                      key={p.id_penilaian}
                      className="transition hover:bg-white/5"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {bisaPilihFinal ? (
                            <input
                              type="checkbox"
                              className="size-4 shrink-0"
                              aria-label={`Pilih cetak atau ekspor ${p.nama}`}
                              checked={terpilihFinal}
                              onChange={() => toggleFinal(p.id_penilaian)}
                            />
                          ) : (
                            <span
                              className="inline-block size-4 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <AvatarInisial nama={p.nama} />
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                              <span className="truncate">{p.nama}</span>
                              {p.id_ref ? (
                                <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                                  koreksi
                                </span>
                              ) : null}
                            </p>
                            <p className="truncate text-xs text-slate-400">
                              {p.jabatan || p.kelompok}
                              {p.unit ? ` · ${p.unit}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Lencana status={p.status} />
                          <span className="font-semibold text-white tabular-nums">
                            {nilaiTampil(p.nilai_akhir, p.predikat)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">{renderCatatanPenilaian(p)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          className={`${TOMBOL} min-h-8 px-3 text-xs`}
                          onClick={() => setBuka(p.id_penilaian)}
                        >
                          Buka
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {belum.map((b) => {
                  const terpilihCepat = pilihCepat.includes(b.id_karyawan);
                  const bedaKelompok =
                    kelompokCepat !== null && b.kelompok !== kelompokCepat;
                  return (
                    <tr
                      key={b.id_karyawan}
                      className="transition hover:bg-white/5"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {bolehNilai ? (
                            <input
                              type="checkbox"
                              className="size-4 shrink-0"
                              aria-label={`Pilih penilaian cepat ${b.nama}`}
                              checked={terpilihCepat}
                              disabled={bedaKelompok}
                              title={
                                bedaKelompok
                                  ? "Penilaian cepat hanya untuk satu kelompok (Guru atau Tendik) sekaligus."
                                  : undefined
                              }
                              onChange={() => toggleCepat(b)}
                            />
                          ) : (
                            <span
                              className="inline-block size-4 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <AvatarInisial nama={b.nama} />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">
                              {b.nama}
                            </p>
                            <p className="truncate text-xs text-slate-400">
                              {b.jabatan || b.kelompok}
                              {b.unit ? ` · ${b.unit}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full border border-white/10 bg-slate-800/80 px-2 py-0.5 text-xs font-semibold text-slate-300">
                          Belum dinilai
                        </span>
                      </td>
                      <td className="px-4 py-3">{renderCatatanBelum(b)}</td>
                      <td className="px-4 py-3 text-right">
                        {bolehNilai ? (
                          <button
                            type="button"
                            className={`${TOMBOL} min-h-8 px-3 text-xs`}
                            disabled={menyimpan}
                            onClick={() => void mulaiMenilai(b.id_karyawan)}
                          >
                            Mulai nilai
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2.5 md:hidden">
            {penilaian.map((p) => {
              const bisaPilihFinal = p.status === STATUS_FINAL;
              const terpilihFinal =
                bisaPilihFinal && idFinalTerpilih.includes(p.id_penilaian);
              return (
                <li
                  key={p.id_penilaian}
                  className={`${KARTU_SEKSI} space-y-2.5 p-3.5`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {bisaPilihFinal ? (
                        <input
                          type="checkbox"
                          className="size-4 shrink-0"
                          aria-label={`Pilih cetak atau ekspor ${p.nama}`}
                          checked={terpilihFinal}
                          onChange={() => toggleFinal(p.id_penilaian)}
                        />
                      ) : null}
                      <AvatarInisial nama={p.nama} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {p.nama}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {p.jabatan || p.kelompok}
                          {p.unit ? ` · ${p.unit}` : ""}
                          {p.id_ref ? " · koreksi" : ""}
                        </p>
                      </div>
                    </div>
                    <Lencana status={p.status} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white tabular-nums">
                      {nilaiTampil(p.nilai_akhir, p.predikat)}
                    </span>
                    {renderCatatanPenilaian(p)}
                  </div>
                  <button
                    type="button"
                    className={`${TOMBOL} w-full`}
                    onClick={() => setBuka(p.id_penilaian)}
                  >
                    Buka
                  </button>
                </li>
              );
            })}
            {belum.map((b) => {
              const terpilihCepat = pilihCepat.includes(b.id_karyawan);
              const bedaKelompok =
                kelompokCepat !== null && b.kelompok !== kelompokCepat;
              return (
                <li
                  key={b.id_karyawan}
                  className={`${KARTU_SEKSI} space-y-2.5 p-3.5`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {bolehNilai ? (
                        <input
                          type="checkbox"
                          className="size-4 shrink-0"
                          aria-label={`Pilih penilaian cepat ${b.nama}`}
                          checked={terpilihCepat}
                          disabled={bedaKelompok}
                          onChange={() => toggleCepat(b)}
                        />
                      ) : null}
                      <AvatarInisial nama={b.nama} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {b.nama}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {b.jabatan || b.kelompok}
                          {b.unit ? ` · ${b.unit}` : ""}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-white/10 bg-slate-800/80 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                      Belum dinilai
                    </span>
                  </div>
                  <div>{renderCatatanBelum(b)}</div>
                  {bolehNilai ? (
                    <button
                      type="button"
                      className={`${TOMBOL} w-full`}
                      disabled={menyimpan}
                      onClick={() => void mulaiMenilai(b.id_karyawan)}
                    >
                      Mulai nilai
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {totalTerpilih > 0 ? (
        <section
          aria-label="Aksi massal penilaian terpilih"
          className="hris-bulk-bar sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 backdrop-blur"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-white tabular-nums">
              {totalTerpilih} dipilih
            </span>
            {kelompokCepat ? (
              <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-200">
                {kelompokCepat}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {bolehNilai && targetCepat.length > 0 ? (
              <button
                type="button"
                className={`${TOMBOL_UTAMA} min-h-9 px-3.5 text-xs`}
                disabled={menyimpan}
                onClick={() => setBukaCepat(true)}
              >
                Penilaian cepat ({targetCepat.length})
              </button>
            ) : null}
            {idFinalTerpilih.length > 0 ? (
              <>
                <button
                  type="button"
                  className={`${TOMBOL} inline-flex min-h-9 items-center gap-1.5 text-xs`}
                  disabled={mengekspor}
                  onClick={() => void cetakTerpilih()}
                >
                  <Icon name="printer" className="size-3.5" />
                  <span>
                    {mengekspor
                      ? "Menyiapkan…"
                      : `Cetak / PDF (${idFinalTerpilih.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  className={`${TOMBOL} inline-flex min-h-9 items-center gap-1.5 text-xs`}
                  disabled={mengekspor}
                  onClick={() => void eksporTerpilih()}
                >
                  <Icon name="download" className="size-3.5" />
                  <span>Ekspor Excel ({idFinalTerpilih.length})</span>
                </button>
              </>
            ) : null}
            <button
              type="button"
              className={`${TOMBOL} min-h-9 text-xs`}
              onClick={batalPilihSemua}
            >
              Batal
            </button>
          </div>
        </section>
      ) : null}

      {buka ? (
        <ModalPenilaian
          idAwal={buka}
          template={template}
          bolehNilai={bolehNilai}
          bolehPutus={bolehPutus}
          onClose={() => {
            setBuka(null);
            void muat();
          }}
          onCetak={cetak}
          onPesan={onPesan}
        />
      ) : null}
      {bukaCepat && data && kelompokCepat && targetCepat.length > 0 ? (
        <ModalPenilaianCepat
          target={targetCepat}
          kelompok={kelompokCepat}
          periodeJenis={jenis}
          periodeKunci={kunci}
          periodeNama={data.periode.nama}
          template={template}
          sumberSalinan={data.penilaian.filter(
            (p) =>
              p.kelompok === kelompokCepat && p.status !== STATUS_DIBATALKAN,
          )}
          onClose={() => setBukaCepat(false)}
          onSelesai={async (pesan, tutup) => {
            setPilihCepat([]);
            onPesan(pesan);
            await muat();
            if (tutup) setBukaCepat(false);
          }}
        />
      ) : null}
    </section>
  );
}

type Isian = Record<string, { skor: string; catatan: string }>;
const KOSONG = { skor: "", catatan: "" };

function isianAwal(r: RincianKinerja): Isian {
  return Object.fromEntries(
    r.nilai.map((b) => {
      // Skor otomatis yang mengikuti hitungan disimpan kosong di layar supaya
      // ikut hitungan terbaru, sama dengan `isianTersimpan`.
      const ikut =
        b.tipe !== TIPE_MANUAL &&
        b.skor_hitung !== null &&
        b.skor === b.skor_hitung;
      return [
        b.id_aspek,
        {
          skor: ikut || b.skor === null ? "" : String(b.skor),
          catatan: b.catatan ?? "",
        },
      ];
    }),
  );
}

const MAKS_DAFTAR = 30;

const teksSatuan = (s: SatuanMengajar) =>
  `${s.tanggal} ${s.nama_rombel} jam ${s.jam}`;

/**
 * Rumus dan angka satu aspek otomatis: dari `rincian` beku sesudah Draf,
 * selain itu dari hitungan hidup beserta tanggal (dan rombel) yang menurunkan
 * nilainya.
 */
function PanelOtomatis({ b, data }: { b: BarisNilai; data: RincianKinerja }) {
  const beku = data.status === STATUS_DRAF ? null : b.rincian;
  const r = uraiRincian(beku ?? data.hidup[b.tipe]?.rincian ?? null);
  if (!r) {
    return (
      <p className="text-sm text-slate-400">
        Pegawai tidak aktif di periode ini; aspek ini tidak bisa dihitung.
      </p>
    );
  }
  const k = data.kehadiran;
  const m = data.mengajar;
  const daftar: [string, string[]][] = beku
    ? []
    : b.tipe === TIPE_KEHADIRAN && k
      ? [
          ["Tanpa catatan", k.tanggal_kosong],
          ["Alfa", k.tanggal_alfa],
          ["Terlambat", k.tanggal_telat],
        ]
      : b.tipe === TIPE_PRESENSI && m
        ? [["Presensi belum terisi", m.belum_terisi.map(teksSatuan)]]
        : b.tipe === TIPE_JURNAL && m
          ? [["Jurnal belum diisi", m.tanpa_jurnal.map(teksSatuan)]]
          : [];
  return (
    <div className="space-y-1 rounded-xl border border-white/10 p-3 text-sm text-slate-300">
      <p>
        {kalimatRincian(r)} Dihitung sampai {r.sampai}.
      </p>
      {daftar
        .filter(([, isi]) => isi.length > 0)
        .map(([label, isi]) => (
          <p key={label}>
            {label}: {isi.slice(0, MAKS_DAFTAR).join(", ")}
            {isi.length > MAKS_DAFTAR
              ? `, dan ${isi.length - MAKS_DAFTAR} lainnya`
              : ""}
          </p>
        ))}
    </div>
  );
}

function ModalPenilaian({
  idAwal,
  template,
  bolehNilai,
  bolehPutus,
  onClose,
  onCetak,
  onPesan,
}: {
  idAwal: string;
  template: TemplateKinerja[];
  bolehNilai: boolean;
  bolehPutus: boolean;
  onClose: () => void;
  onCetak: (r: RincianKinerja) => void;
  onPesan: (pesan: string) => void;
}) {
  const [id, setId] = useState(idAwal);
  const [data, setData] = useState<RincianKinerja | null>(null);
  const [isian, setIsian] = useState<Isian>({});
  const [catatan, setCatatan] = useState("");
  const [alasan, setAlasan] = useState("");
  const [idTemplate, setIdTemplate] = useState("");
  const [galat, setGalat] = useState<string | null>(null);
  const [peringatan, setPeringatan] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);

  const muat = useCallback(async () => {
    try {
      const r = await muatRincianKinerja(id);
      setData(r);
      setIsian(isianAwal(r));
      setCatatan(r.penilaian.catatan);
      setIdTemplate(r.penilaian.id_template);
    } catch (error) {
      setGalat(pesanGalat(error));
    }
  }, [id]);

  useEffect(() => {
    void muat();
  }, [muat]);

  if (!data) {
    return (
      <Modal title="Penilaian kinerja" onClose={onClose} hideFooter>
        <p
          className="text-sm text-slate-400"
          role={galat ? "alert" : undefined}
        >
          {galat ?? "Memuat…"}
        </p>
      </Modal>
    );
  }

  const p = data.penilaian;
  const koreksi = p.id_ref !== "";
  const bisaIsi =
    data.status === STATUS_DRAF &&
    !data.sendiri &&
    (bolehNilai || (koreksi && bolehPutus));
  const bisaPutus =
    data.status === STATUS_DIAJUKAN && bolehPutus && !data.sendiri;
  const bisaBatal =
    (data.status === STATUS_DRAF || data.status === STATUS_DIAJUKAN) &&
    (bolehNilai || bolehPutus) &&
    !data.sendiri;
  const bisaKoreksi =
    data.status === STATUS_FINAL &&
    bolehPutus &&
    !data.sendiri &&
    data.berlaku === id;
  const panduanAspek = new Map(
    template.flatMap((t) => t.aspek).map((a) => [a.id_aspek, a.panduan]),
  );
  const templateSekelompok = template.filter(
    (t) => t.kelompok === p.kelompok && t.is_aktif === 1,
  );

  const skorDipakai = (b: BarisNilai) => {
    const isi = isian[b.id_aspek]?.skor ?? "";
    if (isi !== "") return Number(isi);
    return data.hidup[b.tipe]?.skor ?? null;
  };
  const nilaiHidup = bisaIsi
    ? nilaiAkhir(data.nilai.map((b) => ({ ...b, skor: skorDipakai(b) })))
    : data.nilai_akhir;

  const jalankan = async (kerja: () => Promise<string>) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      const pesan = await kerja();
      onPesan(pesan);
      setAlasan("");
      await muat();
    } catch (error) {
      const pesan = pesanGalat(error);
      setGalat(pesan);
      if (pesan === PESAN_OTOMATIS_BERUBAH) await muat();
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  const simpanDraf = () =>
    simpanPenilaianKinerja({
      aksi: "Simpan",
      id_penilaian: id,
      catatan,
      nilai: data.nilai.map((b) => ({
        id_aspek: b.id_aspek,
        skor:
          isian[b.id_aspek]?.skor === ""
            ? null
            : Number(isian[b.id_aspek]?.skor),
        catatan: isian[b.id_aspek]?.catatan ?? "",
      })),
    });

  const kirimDraf = (event: FormEvent) => {
    event.preventDefault();
    void jalankan(async () => {
      await simpanDraf();
      return "Draf penilaian disimpan.";
    });
  };

  const ajukan = () =>
    jalankan(async () => {
      await simpanDraf();
      // Presensi dan absensi perangkat ini yang masih di outbox harus sampai
      // ke cloud dulu; gagal sinkron tidak menahan pengajuan.
      if (isDesktopRuntime()) {
        try {
          await syncNow();
          setPeringatan(null);
        } catch {
          setPeringatan(
            "Sinkronisasi gagal; data perangkat ini yang belum terkirim tidak ikut dihitung.",
          );
        }
      }
      const rincian = Object.fromEntries(
        data.nilai
          .filter((b) => b.tipe !== TIPE_MANUAL && data.hidup[b.tipe])
          .map((b) => [b.id_aspek, data.hidup[b.tipe]?.rincian ?? ""]),
      );
      await putuskanPenilaianKinerja({
        id_penilaian: id,
        jenis: "Ajukan",
        rincian,
      });
      return "Penilaian diajukan.";
    });

  const putuskan = (jenis: JenisKeputusan, pesan: string) =>
    jalankan(async () => {
      await putuskanPenilaianKinerja({ id_penilaian: id, jenis, alasan });
      return pesan;
    });

  const muatUlang = () =>
    jalankan(async () => {
      await simpanPenilaianKinerja({
        aksi: "Muat ulang",
        id_penilaian: id,
        id_template: idTemplate,
      });
      return "Aspek dimuat ulang dari template.";
    });

  const buatKoreksi = () =>
    jalankan(async () => {
      const hasil = await simpanPenilaianKinerja({
        aksi: "Koreksi",
        id_penilaian: id,
        alasan_koreksi: alasan,
      });
      setId(hasil.id_penilaian);
      return "Koreksi dibuat sebagai draf.";
    });

  const ubahIsian = (idAspek: string, isi: Partial<Isian[string]>) =>
    setIsian((lama) => ({
      ...lama,
      [idAspek]: { ...KOSONG, ...lama[idAspek], ...isi },
    }));

  return (
    <Modal
      title={`Kinerja: ${p.nama}`}
      subtitle={`${p.periode_nama} · ${p.template_nama}${koreksi ? " · koreksi" : ""}`}
      onClose={onClose}
      hideFooter
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
          <Lencana status={data.status} />
          <span className="tabular-nums">
            Nilai akhir{" "}
            {nilaiTampil(
              nilaiHidup,
              data.status === STATUS_FINAL ? data.predikat : null,
            )}
          </span>
          <span>
            Penilai: {p.penilai_nama || "-"}
            {data.penilai_bawaan
              ? ` · bawaan ${data.penilai_bawaan.nama ?? data.penilai_bawaan.id}`
              : " · belum ada penilai bawaan"}
          </span>
        </div>
        <DaftarTanda tanda={data.tanda} />
        {koreksi && p.alasan_koreksi ? (
          <p className="text-sm text-slate-300">
            Alasan koreksi: {p.alasan_koreksi}
          </p>
        ) : null}
        {galat ? (
          <p className="text-sm text-rose-300" role="alert">
            {galat}
          </p>
        ) : null}
        {peringatan ? <p className={PERINGATAN}>{peringatan}</p> : null}

        <form className="space-y-3" onSubmit={kirimDraf}>
          {data.nilai.map((b) => {
            const hidup = data.hidup[b.tipe];
            const otomatis = b.tipe !== TIPE_MANUAL;
            const panduan = panduanAspek.get(b.id_aspek);
            return (
              <fieldset
                key={b.id_aspek}
                className="space-y-2 rounded-xl border border-white/10 p-3"
              >
                <legend className="px-1 text-sm font-semibold text-white">
                  {b.aspek_nama}{" "}
                  <span className="font-normal text-slate-400">
                    bobot {b.bobot}
                    {otomatis ? ` · ${b.tipe}` : ""}
                  </span>
                </legend>
                {panduan ? (
                  <p className="text-xs text-slate-400">{panduan}</p>
                ) : null}
                {otomatis ? <PanelOtomatis b={b} data={data} /> : null}
                {bisaIsi && otomatis && hidup && hidup.skor === null ? (
                  <p className="text-xs text-slate-400">
                    Aspek ini tidak bisa dihitung otomatis; isi skor beserta
                    catatan alasannya.
                  </p>
                ) : null}
                <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                  {bisaIsi ? (
                    <select
                      aria-label={`Skor ${b.aspek_nama}`}
                      value={isian[b.id_aspek]?.skor ?? ""}
                      onChange={(e) =>
                        ubahIsian(b.id_aspek, { skor: e.target.value })
                      }
                      className={INPUT}
                    >
                      <option value="">
                        {hidup && hidup.skor !== null
                          ? `Ikuti hitungan (${hidup.skor})`
                          : "Belum diisi"}
                      </option>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <option key={s} value={String(s)}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-sm text-slate-200">
                      Skor {b.skor ?? "-"}
                      {b.skor_hitung !== null && b.skor !== b.skor_hitung
                        ? ` (hitungan ${b.skor_hitung})`
                        : ""}
                    </p>
                  )}
                  {bisaIsi ? (
                    <textarea
                      aria-label={`Catatan ${b.aspek_nama}`}
                      rows={1}
                      maxLength={1000}
                      placeholder={
                        otomatis
                          ? "Catatan (wajib bila skor berbeda dari hitungan)"
                          : "Catatan"
                      }
                      value={isian[b.id_aspek]?.catatan ?? ""}
                      onChange={(e) =>
                        ubahIsian(b.id_aspek, { catatan: e.target.value })
                      }
                      className={`${INPUT} py-2`}
                    />
                  ) : b.catatan ? (
                    <p className="text-sm text-slate-300">{b.catatan}</p>
                  ) : null}
                </div>
              </fieldset>
            );
          })}
          <div>
            <label htmlFor="kinerja-catatan-umum" className={LABEL}>
              Catatan penilai
            </label>
            {bisaIsi ? (
              <textarea
                id="kinerja-catatan-umum"
                rows={3}
                maxLength={2000}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                className={`${INPUT} py-2`}
              />
            ) : (
              <p id="kinerja-catatan-umum" className="text-sm text-slate-300">
                {p.catatan || "-"}
              </p>
            )}
          </div>
          {bisaIsi ? (
            <div className="flex flex-wrap justify-end gap-2">
              <button type="submit" className={TOMBOL} disabled={menyimpan}>
                Simpan draf
              </button>
              <button
                type="button"
                data-konfirmasi
                className={TOMBOL_UTAMA}
                disabled={menyimpan}
                onClick={() => void ajukan()}
              >
                Ajukan
              </button>
            </div>
          ) : null}
        </form>

        {bisaIsi && templateSekelompok.length > 0 ? (
          <div className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3">
            <div className="min-w-48 flex-1">
              <label htmlFor="kinerja-muat-template" className={LABEL}>
                Template
              </label>
              <select
                id="kinerja-muat-template"
                value={idTemplate}
                onChange={(e) => setIdTemplate(e.target.value)}
                className={INPUT}
              >
                {templateSekelompok.map((t) => (
                  <option key={t.id_template} value={t.id_template}>
                    {t.nama}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              data-konfirmasi
              className={TOMBOL}
              disabled={menyimpan}
              onClick={() => void muatUlang()}
            >
              Muat ulang template
            </button>
          </div>
        ) : null}

        {data.status === STATUS_FINAL ? (
          <div className="flex justify-end border-t border-white/10 pt-3">
            <button
              type="button"
              className={TOMBOL}
              onClick={() => onCetak(data)}
            >
              Cetak lembar hasil
            </button>
          </div>
        ) : null}

        {bisaPutus || bisaBatal || bisaKoreksi ? (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <label htmlFor="kinerja-alasan" className={LABEL}>
              Alasan (wajib untuk Kembalikan, Batal, dan koreksi)
            </label>
            <textarea
              id="kinerja-alasan"
              rows={2}
              maxLength={1000}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              className={`${INPUT} py-2`}
            />
            <div className="flex flex-wrap justify-end gap-2">
              {bisaPutus ? (
                <>
                  <button
                    type="button"
                    data-konfirmasi
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() =>
                      void putuskan("Kembalikan", "Penilaian dikembalikan.")
                    }
                  >
                    Kembalikan
                  </button>
                  <button
                    type="button"
                    data-konfirmasi
                    className={TOMBOL_UTAMA}
                    disabled={menyimpan}
                    onClick={() => void putuskan("Final", "Penilaian final.")}
                  >
                    Final
                  </button>
                </>
              ) : null}
              {bisaBatal ? (
                <button
                  type="button"
                  data-konfirmasi
                  className={TOMBOL}
                  disabled={menyimpan}
                  onClick={() =>
                    void putuskan("Batal", "Penilaian dibatalkan.")
                  }
                >
                  Batalkan penilaian
                </button>
              ) : null}
              {bisaKoreksi ? (
                <button
                  type="button"
                  data-konfirmasi
                  className={TOMBOL}
                  disabled={menyimpan}
                  onClick={() => void buatKoreksi()}
                >
                  Buat koreksi
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {data.sp.length > 0 ? (
          <div className="space-y-1 border-t border-white/10 pt-3 text-sm text-slate-300">
            <p className="font-semibold text-white">
              SP berlaku dalam periode (informasi, tidak mengubah nilai)
            </p>
            <ul className="space-y-1">
              {data.sp.map((s) => (
                <li key={s.id_sp}>
                  {s.tingkat} {s.nomor ? `${s.nomor} ` : ""}({s.tanggal} s.d.{" "}
                  {s.berlaku_sampai}): {s.pelanggaran}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {data.keluarga.length > 1 ? (
          <div className="space-y-1 border-t border-white/10 pt-3 text-sm text-slate-300">
            <p className="font-semibold text-white">Riwayat koreksi</p>
            <ul className="space-y-1">
              {data.keluarga.map((k) => (
                <li
                  key={k.id_penilaian}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span>{k.id_ref ? "Koreksi" : "Penilaian awal"}</span>
                  <Lencana status={k.status} />
                  <span className="tabular-nums">
                    {nilaiTampil(k.nilai_akhir, k.predikat)}
                  </span>
                  {k.berlaku ? (
                    <span className="text-xs text-emerald-200">Berlaku</span>
                  ) : null}
                  {k.id_penilaian === id ? (
                    <span className="text-xs text-slate-400">dibuka</span>
                  ) : (
                    <button
                      type="button"
                      className={TOMBOL}
                      onClick={() => setId(k.id_penilaian)}
                    >
                      Buka
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function ModalPenilaianCepat({
  target,
  kelompok,
  periodeJenis,
  periodeKunci,
  periodeNama,
  template,
  sumberSalinan,
  onClose,
  onSelesai,
}: {
  target: BelumDinilai[];
  kelompok: KelompokKinerja;
  periodeJenis: JenisPeriode;
  periodeKunci: string;
  periodeNama: string;
  template: TemplateKinerja[];
  sumberSalinan: PenilaianDaftar[];
  onClose: () => void;
  onSelesai: (pesan: string, tutup: boolean) => Promise<void>;
}) {
  const templateAktif = useMemo(
    () => template.filter((t) => t.kelompok === kelompok && t.is_aktif === 1),
    [template, kelompok],
  );
  const templateAwal =
    templateAktif.find((t) => t.is_bawaan === 1) ?? templateAktif[0] ?? null;

  const [idTemplate, setIdTemplate] = useState(templateAwal?.id_template ?? "");
  const [idSumber, setIdSumber] = useState("");
  const [isian, setIsian] = useState<Isian>({});
  const [catatan, setCatatan] = useState("");
  const [langsungAjukan, setLangsungAjukan] = useState(false);
  const [infoSalin, setInfoSalin] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [peringatan, setPeringatan] = useState<string | null>(null);
  const [ringkasan, setRingkasan] = useState<{
    dibuat: number;
    diajukan: number;
    tetapDraf: string[];
    gagal: string[];
  } | null>(null);
  const [progres, setProgres] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);

  const templateDipilih =
    templateAktif.find((t) => t.id_template === idTemplate) ?? null;
  const aspekAktif = (templateDipilih?.aspek ?? []).filter(
    (a) => a.is_aktif === 1,
  );
  const aspekManual = aspekAktif.filter((a) => a.tipe === TIPE_MANUAL);
  const aspekOtomatis = aspekAktif.filter((a) => a.tipe !== TIPE_MANUAL);

  const ubahIsian = (idAspek: string, isi: Partial<Isian[string]>) =>
    setIsian((lama) => ({
      ...lama,
      [idAspek]: { ...KOSONG, ...lama[idAspek], ...isi },
    }));

  const pilihSumber = async (id: string) => {
    setIdSumber(id);
    setInfoSalin(null);
    setGalat(null);
    if (!id) return;
    try {
      const r = await muatRincianKinerja(id);
      const hasil = salinIsianManualDari(r, aspekAktif);
      setIsian(hasil.skor);
      setCatatan(hasil.catatanUmum);
      setInfoSalin(
        `Disalin dari ${r.penilaian.nama} (${hasil.tersalin} aspek manual). Aspek otomatis tetap dihitung dari data masing-masing pegawai.`,
      );
    } catch (error) {
      setGalat(pesanGalat(error));
    }
  };

  const jalankanSimpan = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    if (!templateDipilih) {
      setGalat(`Belum ada template kinerja aktif untuk kelompok ${kelompok}.`);
      return;
    }
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    setPeringatan(null);
    setRingkasan(null);

    let dibuat = 0;
    let diajukan = 0;
    const tetapDraf: string[] = [];
    const gagal: string[] = [];

    try {
      if (langsungAjukan && isDesktopRuntime()) {
        try {
          await syncNow();
        } catch {
          setPeringatan(
            "Sinkronisasi gagal; data perangkat ini yang belum terkirim tidak ikut dihitung.",
          );
        }
      }

      const nilaiDraft = aspekAktif.map((a) =>
        a.tipe === TIPE_MANUAL
          ? {
              id_aspek: a.id_aspek,
              skor:
                (isian[a.id_aspek]?.skor ?? "") === ""
                  ? null
                  : Number(isian[a.id_aspek]?.skor),
              catatan: isian[a.id_aspek]?.catatan ?? "",
            }
          : { id_aspek: a.id_aspek, skor: null, catatan: null },
      );

      for (const [i, pegawai] of target.entries()) {
        setProgres(`Menyimpan ${i + 1}/${target.length}: ${pegawai.nama}…`);
        try {
          const hasil = await simpanPenilaianKinerja({
            aksi: "Buat",
            id_karyawan: pegawai.id_karyawan,
            periode_jenis: periodeJenis,
            periode_kunci: periodeKunci,
            id_template: templateDipilih.id_template,
            catatan,
            nilai: nilaiDraft,
          });
          dibuat++;
          if (langsungAjukan) {
            const detail = await muatRincianKinerja(hasil.id_penilaian);
            const lengkap = detail.nilai.every(
              (b) =>
                b.skor !== null ||
                (b.tipe !== TIPE_MANUAL && detail.hidup[b.tipe]?.skor != null),
            );
            if (!lengkap) {
              tetapDraf.push(
                `${pegawai.nama} (ada aspek yang belum punya skor)`,
              );
              continue;
            }
            const rincian = Object.fromEntries(
              detail.nilai
                .filter((b) => b.tipe !== TIPE_MANUAL && detail.hidup[b.tipe])
                .map((b) => [b.id_aspek, detail.hidup[b.tipe]?.rincian ?? ""]),
            );
            try {
              await putuskanPenilaianKinerja({
                id_penilaian: hasil.id_penilaian,
                jenis: "Ajukan",
                rincian,
              });
              diajukan++;
            } catch (error) {
              tetapDraf.push(`${pegawai.nama} (${pesanGalat(error)})`);
            }
          }
        } catch (error) {
          gagal.push(`${pegawai.nama}: ${pesanGalat(error)}`);
        }
      }

      const adaCatatan = tetapDraf.length > 0 || gagal.length > 0;
      const pesan = langsungAjukan
        ? `Penilaian cepat selesai: ${dibuat} dibuat, ${diajukan} langsung diajukan${tetapDraf.length > 0 ? `, ${tetapDraf.length} tetap Draf` : ""}${gagal.length > 0 ? `, ${gagal.length} gagal` : ""}.`
        : `Penilaian cepat selesai: ${dibuat} draf dibuat${gagal.length > 0 ? `, ${gagal.length} gagal` : ""}.`;
      if (adaCatatan) {
        setRingkasan({ dibuat, diajukan, tetapDraf, gagal });
      }
      if (dibuat > 0) {
        await onSelesai(pesan, !adaCatatan);
      } else if (!adaCatatan) {
        onClose();
      }
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
      setProgres(null);
    }
  };

  const namaPreview = target
    .slice(0, 8)
    .map((t) => t.nama)
    .join(", ");

  return (
    <Modal
      title={`Penilaian cepat (${target.length} ${kelompok})`}
      subtitle={periodeNama}
      onClose={onClose}
      hideFooter
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-300">
          Pegawai terpilih: <span className="text-white">{namaPreview}</span>
          {target.length > 8 ? `, dan ${target.length - 8} lainnya` : ""}.
        </p>
        {galat ? (
          <p className="text-sm text-rose-300" role="alert">
            {galat}
          </p>
        ) : null}
        {peringatan ? <p className={PERINGATAN}>{peringatan}</p> : null}
        {ringkasan ? (
          <div className="space-y-2 rounded-xl border border-amber-300/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            <p className="font-semibold">
              Ringkasan: {ringkasan.dibuat} dibuat
              {langsungAjukan ? `, ${ringkasan.diajukan} diajukan` : ""}
              {ringkasan.tetapDraf.length > 0
                ? `, ${ringkasan.tetapDraf.length} tetap Draf`
                : ""}
              {ringkasan.gagal.length > 0
                ? `, ${ringkasan.gagal.length} gagal`
                : ""}
              .
            </p>
            {ringkasan.tetapDraf.length > 0 ? (
              <div>
                <p className="text-xs font-semibold">
                  Tetap Draf (perlu dibuka dan dilengkapi):
                </p>
                <ul className="list-disc pl-5 text-xs">
                  {ringkasan.tetapDraf.map((teks) => (
                    <li key={teks}>{teks}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {ringkasan.gagal.length > 0 ? (
              <div>
                <p className="text-xs font-semibold text-rose-200">Gagal:</p>
                <ul className="list-disc pl-5 text-xs text-rose-200">
                  {ringkasan.gagal.map((teks) => (
                    <li key={teks}>{teks}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {templateAktif.length === 0 ? (
          <p className="text-sm text-slate-400">
            Belum ada template aktif untuk kelompok {kelompok}.
          </p>
        ) : (
          <form className="space-y-3" onSubmit={jalankanSimpan}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="kinerja-cepat-template" className={LABEL}>
                  Template {kelompok}
                </label>
                <select
                  id="kinerja-cepat-template"
                  value={idTemplate}
                  onChange={(e) => {
                    setIdTemplate(e.target.value);
                    setIdSumber("");
                    setIsian({});
                    setInfoSalin(null);
                  }}
                  className={INPUT}
                >
                  {templateAktif.map((t) => (
                    <option key={t.id_template} value={t.id_template}>
                      {t.nama}
                      {t.is_bawaan === 1 ? " (Bawaan)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="kinerja-cepat-salin" className={LABEL}>
                  Salin isian dari penilaian di periode ini (opsional)
                </label>
                <select
                  id="kinerja-cepat-salin"
                  value={idSumber}
                  disabled={sumberSalinan.length === 0 || menyimpan}
                  onChange={(e) => void pilihSumber(e.target.value)}
                  className={INPUT}
                >
                  <option value="">
                    {sumberSalinan.length === 0
                      ? "Belum ada penilaian kelompok ini di periode ini"
                      : "Isi manual dari awal"}
                  </option>
                  {sumberSalinan.map((s) => (
                    <option key={s.id_penilaian} value={s.id_penilaian}>
                      {s.nama} ({s.status}
                      {s.nilai_akhir !== null
                        ? ` · ${formatNilai(s.nilai_akhir)}`
                        : ""}
                      )
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {infoSalin ? (
              <p className="text-xs text-sky-200">{infoSalin}</p>
            ) : null}
            {aspekOtomatis.length > 0 ? (
              <p className="rounded-xl border border-white/10 bg-slate-900/60 p-3 text-xs text-slate-300">
                Aspek otomatis ({aspekOtomatis.map((a) => a.nama).join(", ")})
                dihitung otomatis dari data masing-masing pegawai oleh sistem.
              </p>
            ) : null}
            {aspekManual.map((a) => (
              <fieldset
                key={a.id_aspek}
                className="space-y-2 rounded-xl border border-white/10 p-3"
              >
                <legend className="px-1 text-sm font-semibold text-white">
                  {a.nama}{" "}
                  <span className="font-normal text-slate-400">
                    bobot {a.bobot}
                  </span>
                </legend>
                {a.panduan ? (
                  <p className="text-xs text-slate-400">{a.panduan}</p>
                ) : null}
                <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                  <select
                    aria-label={`Skor cepat ${a.nama}`}
                    value={isian[a.id_aspek]?.skor ?? ""}
                    onChange={(e) =>
                      ubahIsian(a.id_aspek, { skor: e.target.value })
                    }
                    className={INPUT}
                  >
                    <option value="">Belum diisi</option>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <option key={s} value={String(s)}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <textarea
                    aria-label={`Catatan cepat ${a.nama}`}
                    rows={1}
                    maxLength={1000}
                    placeholder="Catatan aspek (opsional)"
                    value={isian[a.id_aspek]?.catatan ?? ""}
                    onChange={(e) =>
                      ubahIsian(a.id_aspek, { catatan: e.target.value })
                    }
                    className={`${INPUT} py-2`}
                  />
                </div>
              </fieldset>
            ))}
            <div>
              <label htmlFor="kinerja-cepat-catatan" className={LABEL}>
                Catatan penilai umum (opsional)
              </label>
              <textarea
                id="kinerja-cepat-catatan"
                rows={2}
                maxLength={2000}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                className={`${INPUT} py-2`}
              />
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                className="mt-1"
                checked={langsungAjukan}
                onChange={(e) => setLangsungAjukan(e.target.checked)}
              />
              <span>
                Langsung ajukan setelah dibuat
                <span className="block text-xs text-slate-400">
                  Bawaannya disimpan sebagai Draf. Bila dicentang, pegawai yang
                  semua skornya lengkap langsung diajukan; yang aspek
                  otomatisnya belum bisa dihitung tetap disimpan sebagai Draf.
                </span>
              </span>
            </label>
            {progres ? <p className="text-xs text-sky-200">{progres}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className={TOMBOL}
                disabled={menyimpan}
                onClick={onClose}
              >
                Tutup
              </button>
              <button
                type="submit"
                className={TOMBOL_UTAMA}
                disabled={menyimpan}
              >
                {menyimpan
                  ? "Menyimpan…"
                  : langsungAjukan
                    ? `Buat & ajukan (${target.length} orang)`
                    : `Simpan draf (${target.length} orang)`}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

/** Tab Kinerja di rincian pegawai (`hr.performance.view`): riwayat per periode. */
export function KinerjaPegawai({
  idKaryawan,
  namaPegawai,
  onCetakKinerja,
  onPesan,
}: {
  idKaryawan: string;
  namaPegawai?: string;
  onCetakKinerja?: (ids: string[]) => void;
  onPesan?: (pesan: string) => void;
}) {
  const [data, setData] = useState<RiwayatKinerja | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [mengekspor, setMengekspor] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    muatRiwayatKinerja(idKaryawan)
      .then(setData)
      .catch((error) => setGalat(pesanGalat(error)));
  }, [idKaryawan]);

  const eksporExcel = async (ids: string[], label: string) => {
    if (isSubmittingRef.current || ids.length === 0) return;
    isSubmittingRef.current = true;
    setMengekspor(true);
    setGalat(null);
    try {
      const hasil = await eksporExcelPenilaian(ids, label);
      if (hasil.sukses && !hasil.cancelled) {
        onPesan?.("Excel penilaian kinerja berhasil disimpan.");
      }
    } catch (error) {
      setGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMengekspor(false);
    }
  };

  if (!data && galat) {
    return (
      <p className="text-sm text-rose-300" role="alert">
        {galat}
      </p>
    );
  }
  if (!data) return <p className="text-sm text-slate-400">Memuat…</p>;
  if (data.penilaian.length === 0) {
    return (
      <p className="text-sm text-slate-400">Belum ada penilaian kinerja.</p>
    );
  }
  const idFinal = data.penilaian
    .filter((p) => p.status === STATUS_FINAL)
    .map((p) => p.id_penilaian);
  const awalanNama = namaPegawai || idKaryawan;

  return (
    <div className="space-y-3">
      {galat ? (
        <p className="text-sm text-rose-300" role="alert">
          {galat}
        </p>
      ) : null}
      {idFinal.length > 0 ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onCetakKinerja ? (
            <button
              type="button"
              className={TOMBOL}
              disabled={mengekspor}
              onClick={() => onCetakKinerja(idFinal)}
            >
              Cetak / PDF semua Final ({idFinal.length})
            </button>
          ) : null}
          <button
            type="button"
            className={TOMBOL}
            disabled={mengekspor}
            onClick={() => void eksporExcel(idFinal, `${awalanNama}-semua`)}
          >
            {mengekspor ? "Menyiapkan…" : `Ekspor Excel (${idFinal.length})`}
          </button>
        </div>
      ) : null}
      <ul className="space-y-2">
        {data.penilaian.map((p) => (
          <li
            key={p.id_penilaian}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 p-3 text-sm text-slate-300"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-white">{p.periode_nama}</span>
              {p.id_ref ? <span>koreksi</span> : null}
              <Lencana status={p.status} />
              <span className="tabular-nums">
                {nilaiTampil(p.nilai_akhir ?? null, p.predikat ?? null)}
              </span>
              {p.berlaku ? (
                <span className="text-xs text-emerald-200">Berlaku</span>
              ) : null}
            </div>
            {p.status === STATUS_FINAL ? (
              <div className="flex flex-wrap items-center gap-2">
                {onCetakKinerja ? (
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={mengekspor}
                    onClick={() => onCetakKinerja([p.id_penilaian])}
                  >
                    Cetak / PDF
                  </button>
                ) : null}
                <button
                  type="button"
                  className={TOMBOL}
                  disabled={mengekspor}
                  onClick={() =>
                    void eksporExcel(
                      [p.id_penilaian],
                      `${awalanNama}-${p.periode_nama}`,
                    )
                  }
                >
                  Excel
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
