"use client";

import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BelPerangkatPanel } from "@/components/BelPerangkatPanel";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import { Sakelar } from "@/components/ui/Sakelar";
import { triggerHaptic } from "@/lib/client/haptics";
import { getDaftarUnit } from "@/lib/gateways/academic";
import {
  getJpSettings,
  getLessonPeriods,
  type LessonPeriodRow,
  saveJpSettings,
} from "@/lib/gateways/class-attendance";
import { simpanKunciJadwalKbm } from "@/lib/gateways/special-days";
import {
  DEFAULT_JP_DURATION_MINUTES,
  DEFAULT_JP_MAX_PER_DAY,
  MAX_JAM_KE,
  nomorJamKbmKosong,
} from "@/lib/validations/class-attendance";

/*
 * Jam pelajaran sekolah — padanan `JamPelajaranCard` di Pengaturan Web/Desktop.
 *
 * Keduanya kebijakan sekolah, bukan setelan perangkat: nilainya hidup di
 * `setting_gex_system` yang ikut sinkronisasi, sehingga sekali diubah di mana
 * pun akan berlaku di seluruh perangkat sekolah itu. Pemanggil wajib
 * menjaganya dengan `settings.manage` — backend menolak akun lain.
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

const INPUT_CLASS =
  "min-h-11 w-28 rounded-xl border border-white/15 bg-slate-950 px-3 font-mono text-xs text-white outline-none transition focus:border-sky-400";

export function JamPelajaranCard() {
  const [maxPerHari, setMaxPerHari] = useState(DEFAULT_JP_MAX_PER_DAY);
  const [durasiMenit, setDurasiMenit] = useState(DEFAULT_JP_DURATION_MINUTES);
  const [kunciJadwalAktif, setKunciJadwalAktif] = useState(false);
  const [savingKunci, setSavingKunci] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const isSubmittingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // "" = Semua unit (nilai sekolah); sejak v60 JP dan jadwal bel per unit.
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);
  const [unit, setUnit] = useState("");
  const [semuaBel, setSemuaBel] = useState<LessonPeriodRow[]>([]);
  const periods = semuaBel.filter((row) => (row.id_unit ?? "") === unit);
  const nomorKosong = nomorJamKbmKosong(
    periods.filter((row) => row.hari === null),
  );

  const muat = useCallback(async (idUnit: string) => {
    const seq = ++loadSeqRef.current;
    try {
      const [settings, daftarBel, units] = await Promise.all([
        getJpSettings(idUnit || null),
        getLessonPeriods(),
        getDaftarUnit().catch(() => [] as Record<string, unknown>[]),
      ]);
      if (seq !== loadSeqRef.current) return;
      setMaxPerHari(settings.maxPerHari);
      setDurasiMenit(settings.durasiMenit);
      setKunciJadwalAktif(Boolean(settings.kunciJadwalAktif));
      setSemuaBel(daftarBel);
      setUnitList(units);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat pengaturan jam pelajaran.",
      });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void muat(unit);
  }, [muat, unit]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      await saveJpSettings(maxPerHari, durasiMenit, unit || null);
      triggerHaptic("success");
      setFeedback({
        type: "success",
        message: "Pengaturan jam pelajaran tersimpan dan ikut tersinkronisasi.",
      });
      await muat(unit);
    } catch (err) {
      triggerHaptic("error");
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Pengaturan jam pelajaran gagal disimpan.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl border border-sky-500/20 bg-slate-900/80 p-4 backdrop-blur-md">
      <form onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky-500/20 text-sky-300">
              <Icon name="tools" className="size-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white">Jam Pelajaran</h3>
              <p className="text-[11px] text-slate-400">
                Jumlah per hari &amp; lama satu jam
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-md border border-white/10 bg-slate-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-300">
            {loading ? "Memuat" : `${maxPerHari} JP · ${durasiMenit} mnt`}
          </span>
        </div>

        {feedback ? (
          <FeedbackBanner
            type={feedback.type}
            message={feedback.message}
            onClose={() => setFeedback(null)}
            className="mt-3 text-xs"
          />
        ) : null}

        {unitList.length > 0 ? (
          <div className="mt-3 space-y-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
            <label
              htmlFor="jp-unit"
              className="block text-xs font-bold text-slate-200"
            >
              Unit
            </label>
            <p className="text-[11px] leading-4 text-slate-500">
              Semua unit = nilai sekolah, dipakai unit yang belum punya
              pengaturan sendiri.
            </p>
            <PilihCari
              id="jp-unit"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-xs text-white outline-none transition focus:border-sky-400"
            >
              <option value="">Semua unit</option>
              {unitList.map((u) => (
                <option key={String(u.id_unit)} value={String(u.id_unit)}>
                  {String(u.nama_unit)}
                </option>
              ))}
            </PilihCari>
          </div>
        ) : null}

        <div className="mt-3 space-y-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
          <label
            htmlFor="jp-max-per-hari"
            className="block text-xs font-bold text-slate-200"
          >
            Jumlah jam pelajaran per hari
          </label>
          <p className="text-[11px] leading-4 text-slate-500">
            Sesi presensi di atas angka ini ditolak, termasuk dari perangkat
            lain. Maksimal {MAX_JAM_KE}.
          </p>
          <input
            id="jp-max-per-hari"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_JAM_KE}
            step={1}
            disabled={loading}
            value={maxPerHari}
            onChange={(event) => setMaxPerHari(Number(event.target.value))}
            className={INPUT_CLASS}
          />
        </div>

        <div className="mt-2 space-y-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
          <label
            htmlFor="jp-durasi-menit"
            className="block text-xs font-bold text-slate-200"
          >
            Lama satu jam pelajaran (menit)
          </label>
          <p className="text-[11px] leading-4 text-slate-500">
            Umumnya 35 menit di SD, 40 di SMP, 45 di SMA/SMK. Honor guru dibayar
            per jam pelajaran, jadi angka ini tidak mengubah nominal gaji.
          </p>
          <input
            id="jp-durasi-menit"
            type="number"
            inputMode="numeric"
            min={1}
            max={240}
            step={1}
            disabled={loading}
            value={durasiMenit}
            onChange={(event) => setDurasiMenit(Number(event.target.value))}
            className={INPUT_CLASS}
          />
        </div>

        <button
          type="submit"
          disabled={saving || loading}
          className="mt-3 flex min-h-11 w-full items-center justify-center rounded-2xl bg-sky-700 text-sm font-black text-on-accent transition active:scale-95 disabled:opacity-50"
        >
          {saving ? "Menyimpan..." : "Simpan Pengaturan"}
        </button>
      </form>

      <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-bold text-slate-200">
            Kunci Presensi KBM ke Jadwal
          </p>
          <Sakelar
            checked={kunciJadwalAktif}
            disabled={savingKunci || loading}
            tampilkanStatus={true}
            label="Kunci Presensi KBM ke Jadwal"
            onChange={async (next) => {
              if (isSubmittingRef.current) return;
              isSubmittingRef.current = true;
              setSavingKunci(true);
              try {
                const res = await simpanKunciJadwalKbm(next);
                setKunciJadwalAktif(res.kunciJadwalAktif);
                triggerHaptic("success");
                setFeedback({
                  type: "success",
                  message: res.kunciJadwalAktif
                    ? "Kunci jadwal KBM diaktifkan."
                    : "Kunci jadwal KBM dimatikan.",
                });
              } catch (err) {
                triggerHaptic("error");
                setFeedback({
                  type: "error",
                  message:
                    err instanceof Error
                      ? err.message
                      : "Gagal mengubah kunci jadwal KBM.",
                });
              } finally {
                setSavingKunci(false);
                isSubmittingRef.current = false;
              }
            }}
          />
        </div>
        <p className="text-[11px] leading-4 text-slate-400">
          Jika aktif, guru biasa hanya dapat mencatat presensi sesuai jadwal
          mengajar. Hari ujian di menu Hari Libur otomatis melonggarkannya, dan
          izin{" "}
          <code className="text-slate-300">class_attendance.manage_all</code>{" "}
          tetap bebas.
        </p>
      </div>

      {/* Jadwal bel: DAFTAR SAJA di Mobile. Menyusunnya menuntut mengetik
          belasan pasang jam berurutan, dan itu pekerjaan layar besar; di sini
          gunanya memastikan jadwalnya benar sampai ke perangkat. */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
        <p className="text-xs font-bold text-slate-200">Jadwal bel</p>
        {periods.length === 0 ? (
          <p className="mt-1 text-[11px] leading-4 text-slate-500">
            Belum diisi. Presensi tetap berjalan tanpa ini, hanya pukulnya yang
            belum muncul. Susun jadwalnya di menu Akademik, tab Jam Pelajaran,
            lewat layar besar.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1">
            {periods.map((row) => (
              <li
                key={row.id_jam_pelajaran}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="text-slate-400">
                  {row.hari === null ? "" : `${NAMA_HARI[row.hari - 1]} · `}
                  {row.jenis === "KBM" ? `Jam ke-${row.jam_ke}` : row.jenis}
                  {row.is_aktif === 1 ? "" : " · nonaktif"}
                </span>
                <span className="font-mono text-slate-300">
                  {row.jenis === "Pulang"
                    ? row.jam_mulai
                    : `${row.jam_mulai}–${row.jam_selesai}`}
                </span>
              </li>
            ))}
          </ul>
        )}
        {nomorKosong.length > 0 ? (
          <p className="mt-2 text-[11px] leading-4 text-amber-100">
            Nomor jam ke-{nomorKosong.join(", ")} belum terisi. Rapikan
            penomorannya di menu Akademik lewat layar besar.
          </p>
        ) : null}
      </div>

      <BelPerangkatPanel unitList={unitList} />
    </div>
  );
}
