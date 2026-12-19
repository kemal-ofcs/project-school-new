"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Modal } from "@/components/ui/Modal";
import {
  aturKunciNilai,
  getKonfigurasiNilai,
  hapusJenisNilai,
  type JenisNilaiItem,
  type KktpInterval,
  type KonfigurasiNilai,
  type PenilaianConfigItem,
  type Semester,
  simpanBobotNilai,
  simpanHariSekolah,
  simpanJenisNilai,
  simpanKonfigurasiUnit,
} from "@/lib/gateways/grades";
import type { HariSekolah } from "@/lib/validations/nilai-akhir";
import {
  cloneDefaultKktpIntervals,
  defaultPenilaianConfig,
  type KurikulumModeAgregasi,
  type ModeHitungNilai,
} from "@/lib/validations/penilaian-config";

/**
 * Tab Pengaturan Nilai (N2a): jenis penilaian dan bobot nilai akhir, bobot
 * kehadiran, serta Hari Sekolah per unit. Dipakai apa adanya oleh halaman
 * `/nilai` Web/Desktop dan Mobile (disalin lewat `filesToCopy`). Validasi
 * sesungguhnya ada di backend; layar hanya menunjukkan totalnya.
 */

const NAMA_HARI = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];
const KOTAK = "rounded-xl border border-white/10 bg-slate-900/95 p-4";
const INPUT =
  "mt-1 w-full min-h-11 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const TOMBOL_UTAMA =
  "min-h-11 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";
const TOMBOL_KEDUA =
  "min-h-11 rounded-lg border border-white/15 px-3 py-2 text-white text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const GALAT =
  "rounded-lg border border-rose-500/30 bg-rose-500/20 p-3 text-rose-100 text-sm";

function pesan(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan;
}

export function PengaturanNilai({
  bolehAtur,
  onBerubah,
}: {
  bolehAtur: boolean;
  onBerubah: (kabar: string) => void;
}) {
  const [data, setData] = useState<KonfigurasiNilai | null>(null);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setGalatMuat(null);
    try {
      setData(await getKonfigurasiNilai());
    } catch (error) {
      setGalatMuat(pesan(error, "Pengaturan nilai tidak bisa dimuat."));
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const berubah = async (kabar: string) => {
    onBerubah(kabar);
    await muat();
  };

  if (galatMuat) {
    return (
      <div className={`${GALAT} space-y-3`}>
        <p>{galatMuat}</p>
        <button
          className={TOMBOL_KEDUA}
          onClick={() => void muat()}
          type="button"
        >
          Coba muat lagi
        </button>
      </div>
    );
  }
  if (!data) {
    return <p className="text-slate-400 text-sm">Memuat pengaturan nilai…</p>;
  }
  return (
    <div className="space-y-6">
      {!bolehAtur ? (
        <p className="text-slate-400 text-sm">
          Pengaturan ini hanya bisa diubah pemegang izin "Atur Jenis & Bobot
          Nilai".
        </p>
      ) : null}
      <PanelKonfigurasiUnit
        bolehAtur={bolehAtur}
        data={data}
        onBerubah={berubah}
      />
      <PanelBobot bolehAtur={bolehAtur} data={data} onBerubah={berubah} />
      <PanelHariSekolah bolehAtur={bolehAtur} data={data} onBerubah={berubah} />
      <PanelKunciNilai bolehAtur={bolehAtur} data={data} onBerubah={berubah} />
    </div>
  );
}

// ── Konfigurasi per unit (Fase 1B: mode hitung, KKTP, cetak rapor) ─────────

function ambilConfigUnit(
  data: KonfigurasiNilai,
  idUnit: string,
): PenilaianConfigItem {
  return (
    data.unit_configs.find((item) => item.id_unit === idUnit) ??
    defaultPenilaianConfig(idUnit)
  );
}

function PanelKonfigurasiUnit({
  data,
  bolehAtur,
  onBerubah,
}: {
  data: KonfigurasiNilai;
  bolehAtur: boolean;
  onBerubah: (kabar: string) => Promise<void>;
}) {
  const [unitId, setUnitId] = useState<string>(data.unit[0]?.id_unit ?? "");
  const [modeHitung, setModeHitung] =
    useState<ModeHitungNilai>("bobot_internal");
  const [modeAgregasi, setModeAgregasi] =
    useState<KurikulumModeAgregasi>("rata_murni");
  const [bobotLm, setBobotLm] = useState("60");
  const [bobotSts, setBobotSts] = useState("15");
  const [bobotSas, setBobotSas] = useState("25");
  const [bobotKehadiran, setBobotKehadiran] = useState("0");
  const [sertakanSts, setSertakanSts] = useState(true);
  const [kktpAmbang, setKktpAmbang] = useState("75");
  const [kktpIntervals, setKktpIntervals] = useState<KktpInterval[]>(() =>
    cloneDefaultKktpIntervals(),
  );
  const [maksKarakter, setMaksKarakter] = useState("300");
  const [tempatTerbit, setTempatTerbit] = useState("");
  const [tanggalSts, setTanggalSts] = useState("");
  const [tanggalAkhir, setTanggalAkhir] = useState("");
  const [namaKepsek, setNamaKepsek] = useState("");
  const [nipKepsek, setNipKepsek] = useState("");
  const [raporNpsn, setRaporNpsn] = useState(data.rapor_npsn ?? "");
  const [tampilQr, setTampilQr] = useState(true);
  const [tampilFisikSd, setTampilFisikSd] = useState(false);
  const [izinkanSiswa, setIzinkanSiswa] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const isSubmittingRef = useRef(false);

  const isiDariConfig = useCallback(
    (cfg: PenilaianConfigItem) => {
      setModeHitung(cfg.mode_hitung);
      setModeAgregasi(cfg.kurikulum_mode_agregasi);
      setBobotLm(String(cfg.bobot_lm));
      setBobotSts(String(cfg.bobot_sts));
      setBobotSas(String(cfg.bobot_sas));
      setBobotKehadiran(String(cfg.bobot_kehadiran));
      setSertakanSts(cfg.sertakan_sts === 1);
      setKktpAmbang(String(cfg.kktp_ambang));
      setKktpIntervals(cfg.kktp_intervals.map((item) => ({ ...item })));
      setMaksKarakter(String(cfg.maks_karakter_deskripsi));
      setTempatTerbit(cfg.tempat_terbit);
      setTanggalSts(cfg.tanggal_rapor_sts);
      setTanggalAkhir(cfg.tanggal_rapor_akhir);
      setNamaKepsek(cfg.nama_kepsek);
      setNipKepsek(cfg.nip_kepsek);
      setRaporNpsn(data.rapor_npsn ?? "");
      setTampilQr(cfg.tampil_qr_verifikasi === 1);
      setTampilFisikSd(cfg.tampil_fisik_sd === 1);
      setIzinkanSiswa(cfg.izinkan_siswa_lihat_rapor === 1);
    },
    [data.rapor_npsn],
  );

  useEffect(() => {
    const aktifUnit =
      data.unit.find((u) => u.id_unit === unitId)?.id_unit ??
      data.unit[0]?.id_unit ??
      "";
    setUnitId(aktifUnit);
    if (aktifUnit) {
      isiDariConfig(ambilConfigUnit(data, aktifUnit));
    }
  }, [data, unitId, isiDariConfig]);

  const unitTerpilih = data.unit.find((u) => u.id_unit === unitId) ?? null;

  const angka = (teks: string) => {
    const n = Number(teks);
    return Number.isFinite(n) ? n : 0;
  };
  const totalRasio =
    angka(bobotLm) +
    (sertakanSts ? angka(bobotSts) : 0) +
    angka(bobotSas) +
    angka(bobotKehadiran);

  const ubahInterval = (
    indeks: number,
    kolom: "min" | "max" | "label",
    nilai: string,
  ) => {
    setKktpIntervals((lama) =>
      lama.map((item, idx) => {
        if (idx !== indeks) return item;
        if (kolom === "label") return { ...item, label: nilai };
        const parsed = nilai.trim() === "" ? 0 : Number(nilai);
        return {
          ...item,
          [kolom]: Number.isFinite(parsed) ? parsed : 0,
        };
      }),
    );
  };

  const simpan = async (event: FormEvent) => {
    event.preventDefault();
    if (!unitId || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    setSibuk(true);
    try {
      await simpanKonfigurasiUnit({
        id_unit: unitId,
        mode_hitung: modeHitung,
        kurikulum_mode_agregasi: modeAgregasi,
        bobot_lm: Number(bobotLm),
        bobot_sts: Number(bobotSts),
        bobot_sas: Number(bobotSas),
        bobot_kehadiran: Number(bobotKehadiran),
        sertakan_sts: sertakanSts,
        kktp_ambang: Number(kktpAmbang),
        kktp_intervals: kktpIntervals,
        maks_karakter_deskripsi: Number(maksKarakter),
        tampil_fisik_sd: tampilFisikSd,
        izinkan_siswa_lihat_rapor: izinkanSiswa,
        tempat_terbit: tempatTerbit,
        tanggal_rapor_sts: tanggalSts,
        tanggal_rapor_akhir: tanggalAkhir,
        nama_kepsek: namaKepsek,
        nip_kepsek: nipKepsek,
        rapor_npsn: raporNpsn,
        tampil_qr_verifikasi: tampilQr,
      });
      await onBerubah(
        `Konfigurasi penilaian unit ${unitTerpilih?.nama_unit ?? unitId} tersimpan.`,
      );
    } catch (error) {
      setGalat(pesan(error, "Konfigurasi penilaian unit gagal disimpan."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div>
        <h2 className="font-semibold text-base text-white">
          Konfigurasi Penilaian & Rapor Per Unit
        </h2>
        <p className="mt-1 text-slate-400 text-xs">
          Atur mode perhitungan Kurikulum Nasional atau Bobot Internal v1.0,
          interval KKTP, batas deskripsi, dan identitas cetak rapor per unit.
        </p>
      </div>

      {data.unit.length === 0 ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 text-sm">
          Belum ada unit akademik. Tambahkan unit terlebih dahulu di menu
          Akademik.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={(e) => void simpan(e)}>
          {galat ? <p className={GALAT}>{galat}</p> : null}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label
                className="block font-medium text-slate-300 text-xs"
                htmlFor="cfg-unit-pilih"
              >
                Unit Akademik
              </label>
              <select
                className={INPUT}
                disabled={sibuk}
                id="cfg-unit-pilih"
                onChange={(e) => {
                  const nextId = e.target.value;
                  setUnitId(nextId);
                  setGalat(null);
                  isiDariConfig(ambilConfigUnit(data, nextId));
                }}
                value={unitId}
              >
                {data.unit.map((u) => (
                  <option key={u.id_unit} value={u.id_unit}>
                    {u.nama_unit} ({u.jenjang ?? "Jenjang belum diatur"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                className="block font-medium text-slate-300 text-xs"
                htmlFor="cfg-mode-hitung"
              >
                Mode Perhitungan Nilai Akhir
              </label>
              <select
                className={INPUT}
                disabled={!bolehAtur || sibuk}
                id="cfg-mode-hitung"
                onChange={(e) =>
                  setModeHitung(e.target.value as ModeHitungNilai)
                }
                value={modeHitung}
              >
                <option value="kurikulum_nasional">
                  Kurikulum Nasional (Formatif non-angka + Sumatif LM/STS/SAS)
                </option>
                <option value="bobot_internal">
                  Bobot Internal Yayasan (Kompatibilitas v1.0)
                </option>
              </select>
            </div>
          </div>

          {unitTerpilih && !unitTerpilih.jenjang ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 text-xs">
              Jenjang unit {unitTerpilih.nama_unit} belum ditentukan di menu
              Akademik. Atur jenjang agar profil rapor dan e-Rapor sesuai.
            </p>
          ) : null}

          {modeHitung === "kurikulum_nasional" ? (
            <div className="space-y-3 rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label
                    className="block font-medium text-slate-300 text-xs"
                    htmlFor="cfg-kurikulum-agregasi"
                  >
                    Metode Agregasi Sumatif
                  </label>
                  <select
                    className={INPUT}
                    disabled={!bolehAtur || sibuk}
                    id="cfg-kurikulum-agregasi"
                    onChange={(e) =>
                      setModeAgregasi(e.target.value as KurikulumModeAgregasi)
                    }
                    value={modeAgregasi}
                  >
                    <option value="rata_murni">
                      Rata-rata Murni (LM + SAS + STS opsional)
                    </option>
                    <option value="bobot_rasio">
                      Rasio Bobot Proporsional (Total 100%)
                    </option>
                  </select>
                </div>

                <label
                  className="flex min-h-11 items-center gap-2 pt-5 text-slate-200 text-sm"
                  htmlFor="cfg-sertakan-sts"
                >
                  <input
                    checked={sertakanSts}
                    className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
                    disabled={!bolehAtur || sibuk}
                    id="cfg-sertakan-sts"
                    onChange={(e) => setSertakanSts(e.target.checked)}
                    type="checkbox"
                  />
                  <span>Sertakan STS dalam perhitungan nilai akhir</span>
                </label>
              </div>

              {modeAgregasi === "bobot_rasio" ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label
                        className="block text-slate-300 text-xs"
                        htmlFor="cfg-bobot-lm"
                      >
                        Bobot Sumatif LM (%)
                      </label>
                      <input
                        className={INPUT}
                        disabled={!bolehAtur || sibuk}
                        id="cfg-bobot-lm"
                        max={100}
                        min={0}
                        onChange={(e) => setBobotLm(e.target.value)}
                        type="number"
                        value={bobotLm}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-slate-300 text-xs"
                        htmlFor="cfg-bobot-sts"
                      >
                        Bobot STS (%)
                      </label>
                      <input
                        className={INPUT}
                        disabled={!bolehAtur || sibuk || !sertakanSts}
                        id="cfg-bobot-sts"
                        max={100}
                        min={0}
                        onChange={(e) => setBobotSts(e.target.value)}
                        type="number"
                        value={sertakanSts ? bobotSts : "0"}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-slate-300 text-xs"
                        htmlFor="cfg-bobot-sas"
                      >
                        Bobot SAS (%)
                      </label>
                      <input
                        className={INPUT}
                        disabled={!bolehAtur || sibuk}
                        id="cfg-bobot-sas"
                        max={100}
                        min={0}
                        onChange={(e) => setBobotSas(e.target.value)}
                        type="number"
                        value={bobotSas}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-slate-300 text-xs"
                        htmlFor="cfg-bobot-kehadiran"
                      >
                        Bobot Kehadiran (%)
                      </label>
                      <input
                        className={INPUT}
                        disabled={!bolehAtur || sibuk}
                        id="cfg-bobot-kehadiran"
                        max={100}
                        min={0}
                        onChange={(e) => setBobotKehadiran(e.target.value)}
                        type="number"
                        value={bobotKehadiran}
                      />
                    </div>
                  </div>
                  <p
                    className={`text-xs ${
                      totalRasio === 100 ? "text-emerald-300" : "text-amber-300"
                    }`}
                  >
                    Total rasio bobot: {totalRasio}% (wajib tepat 100%).
                  </p>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="rounded-lg border border-white/10 bg-slate-950/60 p-3 text-slate-400 text-xs">
              Mode Bobot Internal Yayasan memakai bobot global Jenis Penilaian
              dan Bobot Kehadiran pada bagian di bawah.
            </p>
          )}

          <div className="space-y-3 rounded-lg border border-white/10 bg-slate-950/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-slate-200 text-sm">
                Interval KKTP & Batas Karakter Deskripsi
              </h3>
              <button
                className={TOMBOL_KEDUA}
                disabled={!bolehAtur || sibuk}
                onClick={() => setKktpIntervals(cloneDefaultKktpIntervals())}
                type="button"
              >
                Reset Interval Default
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-kktp-ambang"
                >
                  Ambang Ketuntasan KKTP (0–100)
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-kktp-ambang"
                  max={100}
                  min={0}
                  onChange={(e) => setKktpAmbang(e.target.value)}
                  type="number"
                  value={kktpAmbang}
                />
              </div>
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-maks-karakter"
                >
                  Maksimum Karakter Deskripsi (150–500)
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-maks-karakter"
                  max={500}
                  min={150}
                  onChange={(e) => setMaksKarakter(e.target.value)}
                  type="number"
                  value={maksKarakter}
                />
              </div>
            </div>

            <div className="space-y-2">
              {kktpIntervals.map((interval, idx) => (
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-4"
                  key={`kktp-row-${idx + 1}`}
                >
                  <div>
                    <label
                      className="block text-slate-400 text-xs"
                      htmlFor={`cfg-kktp-min-${idx}`}
                    >
                      Rentang {idx + 1} Min
                    </label>
                    <input
                      className={INPUT}
                      disabled={!bolehAtur || sibuk}
                      id={`cfg-kktp-min-${idx}`}
                      max={100}
                      min={0}
                      onChange={(e) => ubahInterval(idx, "min", e.target.value)}
                      type="number"
                      value={interval.min}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-slate-400 text-xs"
                      htmlFor={`cfg-kktp-max-${idx}`}
                    >
                      Rentang {idx + 1} Maks
                    </label>
                    <input
                      className={INPUT}
                      disabled={!bolehAtur || sibuk}
                      id={`cfg-kktp-max-${idx}`}
                      max={100}
                      min={0}
                      onChange={(e) => ubahInterval(idx, "max", e.target.value)}
                      type="number"
                      value={interval.max}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      className="block text-slate-400 text-xs"
                      htmlFor={`cfg-kktp-label-${idx}`}
                    >
                      Predikat Rentang {idx + 1}
                    </label>
                    <input
                      className={INPUT}
                      disabled={!bolehAtur || sibuk}
                      id={`cfg-kktp-label-${idx}`}
                      maxLength={40}
                      onChange={(e) =>
                        ubahInterval(idx, "label", e.target.value)
                      }
                      type="text"
                      value={interval.label}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-white/10 bg-slate-950/60 p-3">
            <h3 className="font-medium text-slate-200 text-sm">
              Identitas Cetak Rapor & Opsi Unit
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-tempat-terbit"
                >
                  Tempat Terbit Rapor
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-tempat-terbit"
                  maxLength={80}
                  onChange={(e) => setTempatTerbit(e.target.value)}
                  placeholder="Contoh: Bandung"
                  type="text"
                  value={tempatTerbit}
                />
              </div>
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-tanggal-sts"
                >
                  Tanggal Rapor STS
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-tanggal-sts"
                  onChange={(e) => setTanggalSts(e.target.value)}
                  type="date"
                  value={tanggalSts}
                />
              </div>
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-tanggal-akhir"
                >
                  Tanggal Rapor Akhir Semester
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-tanggal-akhir"
                  onChange={(e) => setTanggalAkhir(e.target.value)}
                  type="date"
                  value={tanggalAkhir}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-nama-kepsek"
                >
                  Nama Kepala Sekolah / Unit
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-nama-kepsek"
                  maxLength={120}
                  onChange={(e) => setNamaKepsek(e.target.value)}
                  type="text"
                  value={namaKepsek}
                />
              </div>
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-nip-kepsek"
                >
                  NIP / NIY Kepala Sekolah
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-nip-kepsek"
                  maxLength={60}
                  onChange={(e) => setNipKepsek(e.target.value)}
                  type="text"
                  value={nipKepsek}
                />
              </div>
              <div>
                <label
                  className="block text-slate-300 text-xs"
                  htmlFor="cfg-rapor-npsn"
                >
                  NPSN Sekolah (Kop Rapor)
                </label>
                <input
                  className={INPUT}
                  disabled={!bolehAtur || sibuk}
                  id="cfg-rapor-npsn"
                  maxLength={20}
                  onChange={(e) => setRaporNpsn(e.target.value)}
                  placeholder="Contoh: 20101234"
                  type="text"
                  value={raporNpsn}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                className="flex min-h-11 items-center gap-2 text-slate-200 text-sm"
                htmlFor="cfg-tampil-qr"
              >
                <input
                  checked={tampilQr}
                  className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
                  disabled={!bolehAtur || sibuk}
                  id="cfg-tampil-qr"
                  onChange={(e) => setTampilQr(e.target.checked)}
                  type="checkbox"
                />
                <span>Tampilkan QR / kode verifikasi pada cetakan rapor</span>
              </label>

              <label
                className="flex min-h-11 items-center gap-2 text-slate-200 text-sm"
                htmlFor="cfg-tampil-fisik-sd"
              >
                <input
                  checked={tampilFisikSd}
                  className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
                  disabled={!bolehAtur || sibuk}
                  id="cfg-tampil-fisik-sd"
                  onChange={(e) => setTampilFisikSd(e.target.checked)}
                  type="checkbox"
                />
                <span>
                  Tampilkan bagian pertumbuhan fisik & kesehatan (khusus SD /
                  opsional)
                </span>
              </label>

              <label
                className="flex min-h-11 items-center gap-2 text-slate-200 text-sm"
                htmlFor="cfg-izinkan-siswa"
              >
                <input
                  checked={izinkanSiswa}
                  className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
                  disabled={!bolehAtur || sibuk}
                  id="cfg-izinkan-siswa"
                  onChange={(e) => setIzinkanSiswa(e.target.checked)}
                  type="checkbox"
                />
                <span>
                  Izinkan siswa melihat rapor terpublikasi di portal siswa
                </span>
              </label>
            </div>
          </div>

          {bolehAtur ? (
            <button className={TOMBOL_UTAMA} disabled={sibuk} type="submit">
              {sibuk ? "Menyimpan..." : "Simpan Konfigurasi Unit"}
            </button>
          ) : null}
        </form>
      )}
    </section>
  );
}

// ── Jenis dan bobot ─────────────────────────────────────────────────────────

function PanelBobot({
  data,
  bolehAtur,
  onBerubah,
}: {
  data: KonfigurasiNilai;
  bolehAtur: boolean;
  onBerubah: (kabar: string) => Promise<void>;
}) {
  const [bobot, setBobot] = useState<Record<string, string>>({});
  const [kehadiran, setKehadiran] = useState("");
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [ubah, setUbah] = useState<Partial<JenisNilaiItem> | null>(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    setBobot(
      Object.fromEntries(data.jenis.map((j) => [j.id_jenis, String(j.bobot)])),
    );
    setKehadiran(String(data.bobot_kehadiran));
  }, [data]);

  const angka = (teks: string | undefined) => {
    const n = Number(teks);
    return Number.isFinite(n) ? n : 0;
  };
  const total =
    angka(kehadiran) +
    data.jenis
      .filter((j) => j.is_aktif === 1)
      .reduce((sum, j) => sum + angka(bobot[j.id_jenis]), 0);

  async function simpan(event: FormEvent) {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      await simpanBobotNilai(
        angka(kehadiran),
        data.jenis.map((j) => ({
          id_jenis: j.id_jenis,
          bobot: angka(bobot[j.id_jenis]),
        })),
      );
      await onBerubah("Bobot nilai akhir tersimpan.");
    } catch (error) {
      setGalat(pesan(error, "Bobot tidak bisa disimpan."));
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">Jenis penilaian & bobot</h2>
          <p className="text-slate-400 text-sm">
            Bobot jenis aktif ditambah bobot kehadiran wajib tepat 100%. Bobot
            berlaku untuk seluruh sekolah dan mengubah nilai akhir semua siswa.
          </p>
        </div>
        {bolehAtur ? (
          <button
            className={TOMBOL_KEDUA}
            onClick={() =>
              setUbah({ nama: "", urutan: data.jenis.length + 1, is_aktif: 1 })
            }
            type="button"
          >
            Tambah jenis
          </button>
        ) : null}
      </div>

      <form className="space-y-3" onSubmit={simpan}>
        <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
          {data.jenis.map((j) => (
            <li
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
              key={j.id_jenis}
            >
              <span className="min-w-0 text-sm">
                <span className="text-white">{j.nama}</span>
                <span className="block text-slate-400 text-xs">
                  {j.is_aktif === 1
                    ? "Aktif"
                    : "Nonaktif, aktifkan dulu untuk memberi bobot"}{" "}
                  · dipakai {j.dipakai} penilaian
                </span>
              </span>
              <span className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`bobot-${j.id_jenis}`}>
                  Bobot {j.nama} dalam persen
                </label>
                <input
                  className="min-h-11 w-20 rounded-md border border-white/10 bg-slate-950 px-2 py-1 text-right text-white"
                  disabled={!bolehAtur || j.is_aktif !== 1}
                  id={`bobot-${j.id_jenis}`}
                  inputMode="numeric"
                  max={100}
                  min={0}
                  onChange={(e) =>
                    setBobot((b) => ({ ...b, [j.id_jenis]: e.target.value }))
                  }
                  type="number"
                  value={bobot[j.id_jenis] ?? ""}
                />
                <span className="text-slate-400 text-sm">%</span>
                {bolehAtur ? (
                  <button
                    aria-label={`Ubah jenis ${j.nama}`}
                    className={TOMBOL_KEDUA}
                    onClick={() => setUbah(j)}
                    type="button"
                  >
                    Ubah
                  </button>
                ) : null}
              </span>
            </li>
          ))}
          <li className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
            <span className="text-sm text-white">Kehadiran</span>
            <span className="flex items-center gap-2">
              <label className="sr-only" htmlFor="bobot-kehadiran">
                Bobot kehadiran dalam persen
              </label>
              <input
                className="min-h-11 w-20 rounded-md border border-white/10 bg-slate-950 px-2 py-1 text-right text-white"
                disabled={!bolehAtur}
                id="bobot-kehadiran"
                inputMode="numeric"
                max={100}
                min={0}
                onChange={(e) => setKehadiran(e.target.value)}
                type="number"
                value={kehadiran}
              />
              <span className="text-slate-400 text-sm">%</span>
            </span>
          </li>
        </ul>
        <p
          aria-live="polite"
          className={`text-sm ${total === 100 ? "text-emerald-300" : "text-amber-100"}`}
        >
          Total {total}%
          {total === 100 ? "" : ", rekap nilai akhir belum bisa dihitung"}
        </p>
        {galat ? (
          <p className={GALAT} role="alert">
            {galat}
          </p>
        ) : null}
        {bolehAtur ? (
          <button className={TOMBOL_UTAMA} disabled={sibuk} type="submit">
            {sibuk ? "Menyimpan…" : "Simpan bobot"}
          </button>
        ) : null}
      </form>

      {ubah ? (
        <DialogJenis
          awal={ubah}
          onClose={() => setUbah(null)}
          onTersimpan={async (kabar) => {
            setUbah(null);
            await onBerubah(kabar);
          }}
        />
      ) : null}
    </section>
  );
}

function DialogJenis({
  awal,
  onClose,
  onTersimpan,
}: {
  awal: Partial<JenisNilaiItem>;
  onClose: () => void;
  onTersimpan: (kabar: string) => Promise<void>;
}) {
  const [nama, setNama] = useState(awal.nama ?? "");
  const [urutan, setUrutan] = useState(String(awal.urutan ?? 0));
  const [aktif, setAktif] = useState(awal.is_aktif !== 0);
  const [yakinHapus, setYakinHapus] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const isSubmittingRef = useRef(false);
  const bolehHapus = Boolean(awal.id_jenis) && !awal.bawaan && !awal.dipakai;

  async function jalankan(aksi: () => Promise<unknown>, kabar: string) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      await aksi();
      await onTersimpan(kabar);
    } catch (error) {
      setGalat(pesan(error, "Jenis tidak bisa disimpan."));
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  return (
    <Modal
      hideFooter
      isOpen
      onClose={onClose}
      title={awal.id_jenis ? `Ubah jenis ${awal.nama}` : "Jenis penilaian baru"}
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void jalankan(
            () =>
              simpanJenisNilai({
                id_jenis: awal.id_jenis ?? null,
                nama,
                urutan: Number(urutan),
                is_aktif: aktif,
              }),
            `Jenis ${nama.trim()} tersimpan.`,
          );
        }}
      >
        <div>
          <label className="block text-slate-400 text-xs" htmlFor="jenis-nama">
            Nama jenis
          </label>
          <input
            className={INPUT}
            id="jenis-nama"
            maxLength={40}
            onChange={(e) => setNama(e.target.value)}
            placeholder="Contoh: Proyek"
            required
            value={nama}
          />
        </div>
        <div>
          <label
            className="block text-slate-400 text-xs"
            htmlFor="jenis-urutan"
          >
            Urutan tampil
          </label>
          <input
            className={INPUT}
            id="jenis-urutan"
            inputMode="numeric"
            max={999}
            min={0}
            onChange={(e) => setUrutan(e.target.value)}
            type="number"
            value={urutan}
          />
        </div>
        <label className="flex min-h-11 items-center gap-3 text-white">
          <input
            checked={aktif}
            className="h-5 w-5 accent-amber-500"
            onChange={(e) => setAktif(e.target.checked)}
            type="checkbox"
          />
          Aktif dipakai untuk penilaian baru
        </label>
        {awal.bawaan ? (
          <p className="text-slate-400 text-xs">
            Jenis bawaan tidak bisa dihapus, hanya dinonaktifkan. Jenis yang
            masih berbobot harus diberi bobot 0 dulu sebelum dinonaktifkan.
          </p>
        ) : null}
        {galat ? (
          <p className={GALAT} role="alert">
            {galat}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button className={TOMBOL_UTAMA} disabled={sibuk} type="submit">
            {sibuk ? "Menyimpan…" : "Simpan jenis"}
          </button>
          {bolehHapus ? (
            yakinHapus ? (
              <>
                <button
                  className="min-h-11 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-sm text-on-accent disabled:opacity-60"
                  disabled={sibuk}
                  onClick={() =>
                    void jalankan(
                      () => hapusJenisNilai(String(awal.id_jenis)),
                      `Jenis ${awal.nama} dihapus.`,
                    )
                  }
                  type="button"
                >
                  Ya, hapus jenis ini
                </button>
                <button
                  className={TOMBOL_KEDUA}
                  disabled={sibuk}
                  onClick={() => setYakinHapus(false)}
                  type="button"
                >
                  Jangan hapus
                </button>
              </>
            ) : (
              <button
                className={TOMBOL_KEDUA}
                onClick={() => setYakinHapus(true)}
                type="button"
              >
                Hapus jenis
              </button>
            )
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

// ── Hari Sekolah ────────────────────────────────────────────────────────────

function PilihHari({
  legenda,
  nilai,
  onChange,
  disabled,
}: {
  legenda: string;
  nilai: number[];
  onChange: (hari: number[]) => void;
  disabled: boolean;
}) {
  return (
    <fieldset>
      <legend className="text-slate-300 text-sm">{legenda}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {NAMA_HARI.map((nama, indeks) => {
          const hari = indeks + 1;
          const dipilih = nilai.includes(hari);
          return (
            <label
              className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm ${
                dipilih
                  ? "border-amber-500/60 text-white"
                  : "border-white/10 text-slate-400"
              }`}
              key={nama}
            >
              <input
                checked={dipilih}
                className="h-4 w-4 accent-amber-500"
                disabled={disabled}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...nilai, hari].sort((a, b) => a - b)
                      : nilai.filter((h) => h !== hari),
                  )
                }
                type="checkbox"
              />
              {nama}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function PanelHariSekolah({
  data,
  bolehAtur,
  onBerubah,
}: {
  data: KonfigurasiNilai;
  bolehAtur: boolean;
  onBerubah: (kabar: string) => Promise<void>;
}) {
  const [nilai, setNilai] = useState<HariSekolah>(data.hari_sekolah);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => setNilai(data.hari_sekolah), [data]);

  async function simpan(event: FormEvent) {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setGalat(null);
    try {
      await simpanHariSekolah(nilai);
      await onBerubah("Hari Sekolah tersimpan.");
    } catch (error) {
      setGalat(pesan(error, "Hari Sekolah tidak bisa disimpan."));
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div>
        <h2 className="font-semibold text-white">Hari Sekolah</h2>
        <p className="text-slate-400 text-sm">
          Dipakai menghitung hari efektif siswa untuk nilai akhir dan leger
          kehadiran. Scanner, Generate Alfa, dan payroll tidak membacanya. Libur
          sungguhan tetap diisi di menu Hari Libur.
        </p>
      </div>
      <form className="space-y-4" onSubmit={simpan}>
        <PilihHari
          disabled={!bolehAtur}
          legenda="Bawaan (siswa tanpa unit atau unit yang tidak diatur)"
          nilai={nilai.bawaan}
          onChange={(bawaan) => setNilai((n) => ({ ...n, bawaan }))}
        />
        {data.unit.map((unit) => {
          const khusus = nilai.unit[unit.id_unit];
          return (
            <div
              className="space-y-2 border-white/5 border-t pt-3"
              key={unit.id_unit}
            >
              <label className="flex min-h-11 items-center gap-3 text-sm text-white">
                <input
                  checked={khusus !== undefined}
                  className="h-5 w-5 accent-amber-500"
                  disabled={!bolehAtur}
                  onChange={(e) =>
                    setNilai((n) => {
                      const unitBaru = { ...n.unit };
                      if (e.target.checked)
                        unitBaru[unit.id_unit] = [...n.bawaan];
                      else delete unitBaru[unit.id_unit];
                      return { ...n, unit: unitBaru };
                    })
                  }
                  type="checkbox"
                />
                Unit {unit.nama_unit} punya Hari Sekolah sendiri
              </label>
              {khusus !== undefined ? (
                <PilihHari
                  disabled={!bolehAtur}
                  legenda={`Hari Sekolah unit ${unit.nama_unit}`}
                  nilai={khusus}
                  onChange={(hari) =>
                    setNilai((n) => ({
                      ...n,
                      unit: { ...n.unit, [unit.id_unit]: hari },
                    }))
                  }
                />
              ) : null}
            </div>
          );
        })}
        {galat ? (
          <p className={GALAT} role="alert">
            {galat}
          </p>
        ) : null}
        {bolehAtur ? (
          <button className={TOMBOL_UTAMA} disabled={sibuk} type="submit">
            {sibuk ? "Menyimpan…" : "Simpan Hari Sekolah"}
          </button>
        ) : null}
      </form>
    </section>
  );
}

// ── Kunci nilai (T-40) ──────────────────────────────────────────────────────

const SEMESTER: Semester[] = ["Ganjil", "Genap"];

function PanelKunciNilai({
  data,
  bolehAtur,
  onBerubah,
}: {
  data: KonfigurasiNilai;
  bolehAtur: boolean;
  onBerubah: (kabar: string) => Promise<void>;
}) {
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const terkunci = new Set(data.kunci_nilai);

  async function ubah(
    idTahunAjaran: string,
    semester: Semester,
    kunci: boolean,
  ) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(`${idTahunAjaran}|${semester}`);
    setGalat(null);
    try {
      await aturKunciNilai({ idTahunAjaran, semester, terkunci: kunci });
      await onBerubah(
        kunci
          ? `Nilai semester ${semester} dikunci.`
          : `Kunci nilai semester ${semester} dibuka.`,
      );
    } catch (error) {
      setGalat(pesan(error, "Kunci nilai tidak bisa diubah."));
    } finally {
      isSubmittingRef.current = false;
      setSibuk(null);
    }
  }

  return (
    <section className={`${KOTAK} space-y-4`}>
      <div>
        <h2 className="font-semibold text-white">Kunci Nilai</h2>
        <p className="text-slate-400 text-sm">
          Kunci semester setelah rapor dicetak atau diekspor ke e-Rapor.
          Penilaian dan nilai semester yang terkunci tidak bisa diubah atau
          dihapus, kecuali oleh pemegang izin "Kelola Nilai untuk Semua Guru".
          Perangkat yang sedang luring baru ikut terkunci setelah sinkron.
        </p>
      </div>
      {data.tahun_ajaran.length === 0 ? (
        <p className="text-slate-400 text-sm">Belum ada tahun ajaran.</p>
      ) : (
        <ul className="divide-y divide-white/5">
          {data.tahun_ajaran.map((tahun) => (
            <li
              className="flex flex-wrap items-center gap-3 py-3"
              key={tahun.id_tahun_ajaran}
            >
              <span className="min-w-32 flex-1 text-sm text-white">
                {tahun.nama_tahun}
              </span>
              {SEMESTER.map((semester) => {
                const kunci = `${tahun.id_tahun_ajaran}|${semester}`;
                const aktif = terkunci.has(kunci);
                return (
                  <span className="flex items-center gap-2" key={semester}>
                    <span className="text-slate-400 text-sm">
                      {semester}: {aktif ? "Terkunci" : "Terbuka"}
                    </span>
                    {bolehAtur ? (
                      <button
                        className={TOMBOL_KEDUA}
                        data-konfirmasi
                        disabled={sibuk !== null}
                        onClick={() =>
                          void ubah(tahun.id_tahun_ajaran, semester, !aktif)
                        }
                        type="button"
                      >
                        {sibuk === kunci
                          ? "Menyimpan…"
                          : aktif
                            ? "Buka kunci"
                            : "Kunci"}
                      </button>
                    ) : null}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      )}
      {galat ? (
        <p className={GALAT} role="alert">
          {galat}
        </p>
      ) : null}
    </section>
  );
}
