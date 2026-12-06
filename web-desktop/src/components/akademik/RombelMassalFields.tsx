"use client";

import { useMemo } from "react";
import { resolveTingkatOptions } from "@/lib/constants/academic-levels";
import {
  AKHIRAN_HURUF,
  buildRombelSatuanName,
  cleanRombelName,
  filterJurusanByUnit,
  generateRombelMassal,
  MAX_AKHIRAN_ANGKA,
  MAX_ROMBEL_BATCH,
  type PemisahRombel,
  type RombelMassalItem,
  type RombelMassalResult,
  type RombelSatuanState,
  rombelNameKey,
} from "@/lib/validations/rombel";

export interface RombelMassalState {
  tingkatDipilih: number[];
  formatTingkat: "angka" | "romawi";
  jurusanDipilih: string[];
  kodeManual: string;
  tipeAkhiran: "huruf" | "angka";
  akhiranDari: string;
  akhiranSampai: string;
  pemisah: PemisahRombel;
  dikecualikan: string[];
}

export interface TingkatUnikOption {
  tingkat: number;
  label: string;
  unitNama?: string;
}

const ANGKA_OPTIONS = Array.from({ length: MAX_AKHIRAN_ANGKA }, (_, idx) =>
  String(idx + 1),
);

/**
 * Ambil daftar tingkat unik berdasarkan unit terpilih (atau semua unit bila
 * kosong). Menghindari kotak centang kembar ketika dua unit berbagi angka
 * tingkat yang sama.
 */
export function resolveUniqueTingkatOptions(
  unitList: Record<string, unknown>[],
  selectedUnitId: string | null | undefined,
): TingkatUnikOption[] {
  const unitFilter = String(selectedUnitId ?? "").trim() || "all";
  const raw = resolveTingkatOptions(unitList, unitFilter);
  const byTingkat = new Map<number, TingkatUnikOption>();
  for (const opt of raw) {
    if (!byTingkat.has(opt.tingkat)) {
      byTingkat.set(opt.tingkat, {
        tingkat: opt.tingkat,
        label: opt.label,
        unitNama: opt.unitNama,
      });
    }
  }
  return Array.from(byTingkat.values()).sort((a, b) => a.tingkat - b.tingkat);
}

export function createInitialRombelMassalState(
  unitList: Record<string, unknown>[],
  selectedUnitId: string | null | undefined,
): RombelMassalState {
  const opts = resolveUniqueTingkatOptions(unitList, selectedUnitId);
  const initialTingkat =
    opts.length > 0 && opts.length <= 6
      ? opts.map((o) => o.tingkat)
      : opts[0]
        ? [opts[0].tingkat]
        : [];
  const semuaMenengahAtas =
    initialTingkat.length > 0 && initialTingkat.every((t) => t >= 10);
  return {
    tingkatDipilih: initialTingkat,
    formatTingkat: semuaMenengahAtas ? "romawi" : "angka",
    jurusanDipilih: [],
    kodeManual: "",
    tipeAkhiran: "huruf",
    akhiranDari: "A",
    akhiranSampai: "C",
    pemisah: "spasi",
    dikecualikan: [],
  };
}

/** Hitung daftar rombel yang benar-benar akan dikirim saat Simpan Massal. */
export function evaluateRombelMassal(
  state: RombelMassalState,
  unitList: Record<string, unknown>[],
  jurusanList: Record<string, unknown>[],
  selectedUnitId: string | null | undefined,
  existingNames: string[],
): {
  tingkatOptions: TingkatUnikOption[];
  filteredJurusan: Record<string, unknown>[];
  result: RombelMassalResult;
  aktifBaru: RombelMassalItem[];
  melebihiBatasAktif: boolean;
} {
  const tingkatOptions = resolveUniqueTingkatOptions(unitList, selectedUnitId);
  const tingkatMap = new Map(tingkatOptions.map((o) => [o.tingkat, o]));
  const selectedTingkat = state.tingkatDipilih
    .map((t) => tingkatMap.get(t))
    .filter((o): o is TingkatUnikOption => Boolean(o));

  const filteredJurusan = filterJurusanByUnit(jurusanList, selectedUnitId);
  const jurusanDipilihSet = new Set(state.jurusanDipilih);
  const selectedJurusan = filteredJurusan
    .filter((j) => jurusanDipilihSet.has(String(j.id_jurusan ?? "")))
    .map((j) => ({
      id_jurusan: String(j.id_jurusan ?? ""),
      kode_jurusan: String(j.kode_jurusan ?? j.nama_jurusan ?? ""),
    }));

  const result = generateRombelMassal({
    tingkatList: selectedTingkat.map((t) => ({
      tingkat: t.tingkat,
      label: t.label,
    })),
    formatTingkat: state.formatTingkat,
    jurusanList: selectedJurusan,
    kodeManual: state.kodeManual,
    tipeAkhiran: state.tipeAkhiran,
    akhiranDari: state.akhiranDari,
    akhiranSampai: state.akhiranSampai,
    pemisah: state.pemisah,
    existingNames,
  });

  const excludedSet = new Set(state.dikecualikan);
  const aktifBaru = result.items.filter(
    (item) => !item.sudahAda && !excludedSet.has(item.key),
  );

  return {
    tingkatOptions,
    filteredJurusan,
    result,
    aktifBaru,
    melebihiBatasAktif: aktifBaru.length > MAX_ROMBEL_BATCH,
  };
}

interface RombelMassalFieldsProps {
  state: RombelMassalState;
  onChange: (next: RombelMassalState) => void;
  unitList: Record<string, unknown>[];
  jurusanList: Record<string, unknown>[];
  selectedUnitId: string | null | undefined;
  existingNames: string[];
  idPrefix?: string;
}

export function RombelMassalFields({
  state,
  onChange,
  unitList,
  jurusanList,
  selectedUnitId,
  existingNames,
  idPrefix = "rom-massal",
}: RombelMassalFieldsProps) {
  const {
    tingkatOptions,
    filteredJurusan,
    result,
    aktifBaru,
    melebihiBatasAktif,
  } = useMemo(
    () =>
      evaluateRombelMassal(
        state,
        unitList,
        jurusanList,
        selectedUnitId,
        existingNames,
      ),
    [state, unitList, jurusanList, selectedUnitId, existingNames],
  );

  const selectedTingkatSet = useMemo(
    () => new Set(state.tingkatDipilih),
    [state.tingkatDipilih],
  );
  const selectedJurusanSet = useMemo(
    () => new Set(state.jurusanDipilih),
    [state.jurusanDipilih],
  );
  const excludedSet = useMemo(
    () => new Set(state.dikecualikan),
    [state.dikecualikan],
  );

  const semuaTingkatTerpilih =
    tingkatOptions.length > 0 &&
    tingkatOptions.every((opt) => selectedTingkatSet.has(opt.tingkat));

  const toggleTingkat = (tingkat: number) => {
    const next = selectedTingkatSet.has(tingkat)
      ? state.tingkatDipilih.filter((t) => t !== tingkat)
      : [...state.tingkatDipilih, tingkat].sort((a, b) => a - b);
    onChange({ ...state, tingkatDipilih: next });
  };

  const toggleSemuaTingkat = () => {
    onChange({
      ...state,
      tingkatDipilih: semuaTingkatTerpilih
        ? []
        : tingkatOptions.map((o) => o.tingkat),
    });
  };

  const toggleJurusan = (idJurusan: string) => {
    const next = selectedJurusanSet.has(idJurusan)
      ? state.jurusanDipilih.filter((id) => id !== idJurusan)
      : [...state.jurusanDipilih, idJurusan];
    onChange({ ...state, jurusanDipilih: next });
  };

  const switchTipeAkhiran = (tipe: "huruf" | "angka") => {
    if (tipe === state.tipeAkhiran) return;
    onChange({
      ...state,
      tipeAkhiran: tipe,
      akhiranDari: tipe === "huruf" ? "A" : "1",
      akhiranSampai: tipe === "huruf" ? "C" : "3",
      dikecualikan: [],
    });
  };

  const toggleExclude = (key: string) => {
    const next = excludedSet.has(key)
      ? state.dikecualikan.filter((k) => k !== key)
      : [...state.dikecualikan, key];
    onChange({ ...state, dikecualikan: next });
  };

  const akhiranOptions =
    state.tipeAkhiran === "huruf" ? AKHIRAN_HURUF : ANGKA_OPTIONS;

  return (
    <div className="space-y-3">
      {/* Grid 3 Kolom: Kelas | Jurusan/Kode (opsional) | Akhiran (wajib) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Kolom 1: Tingkat / Kelas */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              1. Kelas / Tingkat
            </span>
            {tingkatOptions.length > 0 ? (
              <button
                type="button"
                onClick={toggleSemuaTingkat}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
              >
                {semuaTingkatTerpilih ? "Kosongkan" : "Pilih semua"}
              </button>
            ) : null}
          </div>

          {tingkatOptions.length === 0 ? (
            <p className="text-xs text-slate-400">
              Unit ini belum memiliki daftar tingkat. Atur daftar tingkat di tab
              Unit terlebih dahulu.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tingkatOptions.map((opt) => {
                const aktif = selectedTingkatSet.has(opt.tingkat);
                return (
                  <label
                    key={opt.tingkat}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      aktif
                        ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                        : "border-white/10 bg-slate-900/70 text-slate-300 hover:border-white/20"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={aktif}
                      onChange={() => toggleTingkat(opt.tingkat)}
                      className="size-3.5 accent-sky-500"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          )}

          <div className="mt-auto pt-1">
            <span className="block text-[11px] text-slate-400">
              Format nama tingkat
            </span>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {(
                [
                  ["angka", "Angka (1, 10)"],
                  ["romawi", "Romawi (X)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChange({ ...state, formatTingkat: val })}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    state.formatTingkat === val
                      ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Kolom 2: Jurusan / Kode Tengah (Opsional) */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              2. Jurusan / Kode
            </span>
            <span className="text-[10px] text-slate-400">Opsional</span>
          </div>

          {filteredJurusan.length > 0 ? (
            <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
              {filteredJurusan.map((j) => {
                const id = String(j.id_jurusan ?? "");
                const aktif = selectedJurusanSet.has(id);
                return (
                  <label
                    key={id}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs transition ${
                      aktif
                        ? "border-sky-500/70 bg-sky-500/20 text-sky-100"
                        : "border-white/10 bg-slate-900/70 text-slate-300 hover:border-white/20"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={aktif}
                      onChange={() => toggleJurusan(id)}
                      className="size-3.5 shrink-0 accent-sky-500"
                    />
                    <span className="truncate">
                      <strong>{String(j.kode_jurusan ?? "")}</strong>
                      {j.nama_jurusan ? ` · ${String(j.nama_jurusan)}` : ""}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Kosongkan untuk rombel umum / tidak berjurusan.
            </p>
          )}

          <div className="mt-auto pt-1">
            <label
              htmlFor={`${idPrefix}-kode-manual`}
              className="block text-[11px] text-slate-400"
            >
              Kode manual (pisah koma)
            </label>
            <input
              id={`${idPrefix}-kode-manual`}
              type="text"
              value={state.kodeManual}
              onChange={(e) =>
                onChange({ ...state, kodeManual: e.target.value })
              }
              placeholder="cth: AKR, TKR, AP"
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Kolom 3: Akhiran (Wajib) */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              3. Akhiran
            </span>
            <span className="text-[10px] text-sky-400">Wajib</span>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ["huruf", "Huruf (A–Z)"],
                ["angka", `Angka (1–${MAX_AKHIRAN_ANGKA})`],
              ] as const
            ).map(([tipe, label]) => (
              <button
                key={tipe}
                type="button"
                onClick={() => switchTipeAkhiran(tipe)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                  state.tipeAkhiran === tipe
                    ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                    : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor={`${idPrefix}-dari`}
                className="block text-[11px] text-slate-400"
              >
                Dari
              </label>
              <select
                id={`${idPrefix}-dari`}
                value={state.akhiranDari}
                onChange={(e) =>
                  onChange({ ...state, akhiranDari: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {akhiranOptions.map((opt) => (
                  <option key={opt} value={opt} className="bg-slate-900">
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-sampai`}
                className="block text-[11px] text-slate-400"
              >
                Sampai
              </label>
              <select
                id={`${idPrefix}-sampai`}
                value={state.akhiranSampai}
                onChange={(e) =>
                  onChange({ ...state, akhiranSampai: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {akhiranOptions.map((opt) => (
                  <option key={opt} value={opt} className="bg-slate-900">
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-auto pt-1">
            <span className="block text-[11px] text-slate-400">Pemisah</span>
            <div className="mt-1 grid grid-cols-3 gap-1">
              {(
                [
                  ["spasi", "Spasi (1 A)"],
                  ["rapat", "Rapat (1A)"],
                  ["titik", "Titik (7.1)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChange({ ...state, pemisah: val })}
                  className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium transition ${
                    state.pemisah === val
                      ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Pratinjau Langsung */}
      <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-200">
              Pratinjau: {aktifBaru.length} rombel baru
            </span>
            {result.totalSudahAda > 0 ? (
              <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                {result.totalSudahAda} sudah ada (dilewati)
              </span>
            ) : null}
            {state.dikecualikan.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange({ ...state, dikecualikan: [] })}
                className="text-[11px] text-sky-400 underline hover:text-sky-300"
              >
                Pulihkan {state.dikecualikan.length} yang dikecualikan
              </button>
            ) : null}
          </div>
          {aktifBaru.length > 0 ? (
            <span className="text-[11px] text-slate-400">
              Klik × untuk mengecualikan satuan
            </span>
          ) : null}
        </div>

        {result.error ? (
          <p className="mt-2 text-xs text-amber-300">{result.error}</p>
        ) : melebihiBatasAktif ? (
          <p className="mt-2 text-xs text-rose-300">
            Maksimal {MAX_ROMBEL_BATCH} rombel baru per sekali simpan (saat ini{" "}
            {aktifBaru.length}). Kurangi pilihan kelas, jurusan, atau rentang
            akhiran.
          </p>
        ) : result.items.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            Belum ada rombel yang terbentuk.
          </p>
        ) : (
          <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {result.items.map((item) => {
              if (item.sudahAda) {
                return (
                  <span
                    key={item.key}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-200/80 line-through"
                    title="Sudah ada pada tahun ajaran ini — akan dilewati"
                  >
                    {item.nama_rombel}
                    <span className="no-underline text-[10px] opacity-80">
                      (ada)
                    </span>
                  </span>
                );
              }
              const dikecualikan = excludedSet.has(item.key);
              if (dikecualikan) return null;
              return (
                <span
                  key={item.key}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2 py-1 text-xs font-medium text-sky-100"
                >
                  {item.nama_rombel}
                  <button
                    type="button"
                    onClick={() => toggleExclude(item.key)}
                    aria-label={`Kecualikan rombel ${item.nama_rombel}`}
                    className="ml-0.5 rounded px-1 text-sky-300 hover:bg-sky-500/30 hover:text-white"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function createInitialRombelSatuanState(
  unitList: Record<string, unknown>[],
  selectedUnitId: string | null | undefined,
): RombelSatuanState {
  const opts = resolveUniqueTingkatOptions(unitList, selectedUnitId);
  return {
    tingkat: opts[0]?.tingkat ?? 10,
    tingkatManual: opts.length === 0,
    formatTingkat: "angka",
    idJurusan: "",
    kodeManual: "",
    tipeAkhiran: "huruf",
    akhiran: "A",
    pemisah: "spasi",
    namaManualAktif: false,
    namaManual: "",
  };
}

export interface RombelSatuanFieldsProps {
  state: RombelSatuanState;
  onChange: (next: RombelSatuanState, namaTersusun: string) => void;
  unitList: Record<string, unknown>[];
  jurusanList: Record<string, unknown>[];
  selectedUnitId: string | null | undefined;
  existingNames: string[];
  idPrefix?: string;
}

/**
 * Penyusun 1 rombel (mode Satuan / Edit) dengan format 3 kolom yang sama
 * dengan Tambah Data Massal (1. Kelas/Tingkat · 2. Jurusan/Kode · 3. Akhiran).
 */
export function RombelSatuanFields({
  state,
  onChange,
  unitList,
  jurusanList,
  selectedUnitId,
  existingNames,
  idPrefix = "rom-satuan",
}: RombelSatuanFieldsProps) {
  const tingkatOptions = useMemo(
    () => resolveUniqueTingkatOptions(unitList, selectedUnitId),
    [unitList, selectedUnitId],
  );
  const filteredJurusan = useMemo(
    () =>
      filterJurusanByUnit(
        jurusanList,
        selectedUnitId,
        state.idJurusan ? [state.idJurusan] : [],
      ),
    [jurusanList, selectedUnitId, state.idJurusan],
  );

  const hitungNama = (s: RombelSatuanState) => {
    if (s.namaManualAktif) return cleanRombelName(s.namaManual);
    const opt = tingkatOptions.find((t) => t.tingkat === s.tingkat);
    const jur = s.idJurusan
      ? filteredJurusan.find(
          (j) => String(j.id_jurusan ?? "").trim() === s.idJurusan,
        )
      : undefined;
    const kodeTengah = jur
      ? String(jur.kode_jurusan ?? "")
      : s.kodeManual.trim();
    return buildRombelSatuanName({
      tingkat: s.tingkat,
      labelTingkat: opt?.label ?? "",
      formatTingkat: s.formatTingkat,
      kodeTengah,
      akhiran: s.akhiran,
      pemisah: s.pemisah,
    });
  };

  const perbarui = (patch: Partial<RombelSatuanState>) => {
    const next = { ...state, ...patch };
    onChange(next, hitungNama(next));
  };

  const namaPratinjau = hitungNama(state);
  const duplikat = useMemo(() => {
    const key = rombelNameKey(namaPratinjau);
    if (!key) return false;
    return existingNames.some((n) => rombelNameKey(n) === key);
  }, [existingNames, namaPratinjau]);

  const akhiranOptions =
    state.tipeAkhiran === "huruf" ? [...AKHIRAN_HURUF] : ANGKA_OPTIONS;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Kolom 1: Kelas / Tingkat */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-900/50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-200">
              1. Kelas / Tingkat
            </span>
            {tingkatOptions.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  perbarui({ tingkatManual: !state.tingkatManual })
                }
                className="text-[11px] font-semibold text-sky-400 hover:text-sky-300"
              >
                {state.tingkatManual ? "Pilih daftar" : "Ketik angka"}
              </button>
            ) : null}
          </div>

          {state.tingkatManual || tingkatOptions.length === 0 ? (
            <div>
              <label
                htmlFor={`${idPrefix}-tingkat-manual`}
                className="block text-[11px] text-slate-400"
              >
                Angka tingkat
              </label>
              <input
                id={`${idPrefix}-tingkat-manual`}
                type="number"
                value={state.tingkat}
                onChange={(e) =>
                  perbarui({ tingkat: Number(e.target.value) || 1 })
                }
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor={`${idPrefix}-tingkat`}
                className="block text-[11px] text-slate-400"
              >
                Pilih kelas / tingkat
              </label>
              <select
                id={`${idPrefix}-tingkat`}
                value={String(state.tingkat)}
                onChange={(e) => perbarui({ tingkat: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {tingkatOptions.map((opt) => (
                  <option
                    key={opt.tingkat}
                    value={String(opt.tingkat)}
                    className="bg-slate-900"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="mt-auto border-t border-white/10 pt-2">
            <span className="block text-[11px] text-slate-400">
              Format nama tingkat
            </span>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {(
                [
                  ["angka", "Angka (1, 10)"],
                  ["romawi", "Romawi (X)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => perbarui({ formatTingkat: val })}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    state.formatTingkat === val
                      ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Kolom 2: Jurusan / Kode */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-900/50 p-3">
          <span className="text-xs font-bold text-slate-200">
            2. Jurusan / Kode{" "}
            <span className="font-normal text-slate-400">(Opsional)</span>
          </span>

          <div>
            <label
              htmlFor={`${idPrefix}-jurusan`}
              className="block text-[11px] text-slate-400"
            >
              Jurusan terdaftar
            </label>
            <select
              id={`${idPrefix}-jurusan`}
              value={state.idJurusan}
              onChange={(e) =>
                perbarui({
                  idJurusan: e.target.value,
                  kodeManual: e.target.value ? "" : state.kodeManual,
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="" className="bg-slate-900">
                Tanpa jurusan
              </option>
              {filteredJurusan.map((j) => (
                <option
                  key={String(j.id_jurusan)}
                  value={String(j.id_jurusan)}
                  className="bg-slate-900"
                >
                  {String(j.kode_jurusan)} — {String(j.nama_jurusan)}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-auto border-t border-white/10 pt-2">
            <label
              htmlFor={`${idPrefix}-kode-manual`}
              className="block text-[11px] text-slate-400"
            >
              Kode manual (opsional)
            </label>
            <input
              id={`${idPrefix}-kode-manual`}
              type="text"
              value={state.kodeManual}
              disabled={Boolean(state.idJurusan)}
              onChange={(e) => perbarui({ kodeManual: e.target.value })}
              placeholder="Mis: IPA atau Tahfidz"
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none disabled:opacity-50"
            />
          </div>
        </div>

        {/* Kolom 3: Akhiran & Pemisah */}
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-900/50 p-3">
          <span className="text-xs font-bold text-slate-200">3. Akhiran</span>

          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ["huruf", "Huruf (A–Z)"],
                ["angka", "Angka (1–30)"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  const def = val === "huruf" ? "A" : "1";
                  perbarui({
                    tipeAkhiran: val,
                    akhiran: state.akhiran ? def : "",
                  });
                }}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  state.tipeAkhiran === val
                    ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                    : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-akhiran`}
              className="block text-[11px] text-slate-400"
            >
              Nilai akhiran
            </label>
            <select
              id={`${idPrefix}-akhiran`}
              value={state.akhiran}
              onChange={(e) => perbarui({ akhiran: e.target.value })}
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="" className="bg-slate-900">
                Tanpa akhiran
              </option>
              {akhiranOptions.map((opt) => (
                <option key={opt} value={opt} className="bg-slate-900">
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-auto pt-1">
            <span className="block text-[11px] text-slate-400">Pemisah</span>
            <div className="mt-1 grid grid-cols-3 gap-1">
              {(
                [
                  ["spasi", "Spasi (1 A)"],
                  ["rapat", "Rapat (1A)"],
                  ["titik", "Titik (7.1)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => perbarui({ pemisah: val })}
                  className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium transition ${
                    state.pemisah === val
                      ? "border-sky-500/70 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Pratinjau Nama Rombel & Opsi Nama Manual */}
      <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Nama Rombel:</span>
            <span className="rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 font-bold text-sky-100">
              {namaPratinjau || "—"}
            </span>
            {duplikat ? (
              <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] text-rose-300">
                Nama sudah dipakai di tahun ajaran ini
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() =>
              perbarui({
                namaManualAktif: !state.namaManualAktif,
                namaManual: !state.namaManualAktif
                  ? namaPratinjau
                  : state.namaManual,
              })
            }
            className="text-[11px] font-semibold text-sky-400 hover:text-sky-300"
          >
            {state.namaManualAktif ? "Kembali ke 3 kolom" : "Ubah nama manual"}
          </button>
        </div>
        {state.namaManualAktif ? (
          <div>
            <label
              htmlFor={`${idPrefix}-nama-manual`}
              className="block text-[11px] text-slate-400"
            >
              Nama Rombel Manual
            </label>
            <input
              id={`${idPrefix}-nama-manual`}
              type="text"
              required
              value={state.namaManual}
              onChange={(e) => perbarui({ namaManual: e.target.value })}
              placeholder="Contoh: Kelas Tahfidz"
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
