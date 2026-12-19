"use client";

import { useMemo, useState } from "react";
import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { Icon } from "@/components/ui/Icon";
import type { OrgKepegawaian, PegawaiKepegawaian } from "@/lib/gateways/hris";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import { KARTU_SEKSI, kelasBadgeUnit, TOMBOL } from "./gaya";
import {
  bangunPohonStruktur,
  type FilterStruktur,
  hitungDistribusi,
  NILAI_TANPA,
  type SimpulStruktur,
} from "./strukturHelper";

type ModeTampilan = "hierarki" | "bagan";
type ModeDistribusi = "bagian" | "unit";

export function TabStruktur({
  org,
  onBukaRincian,
}: {
  org: OrgKepegawaian;
  onBukaRincian: (p: PegawaiKepegawaian) => void;
}) {
  const [mode, setMode] = useState<ModeTampilan>("hierarki");
  const [modeDistribusi, setModeDistribusi] =
    useState<ModeDistribusi>("bagian");
  const [filter, setFilter] = useState<FilterStruktur>(null);
  const [terlipat, setTerlipat] = useState<Set<string>>(() => new Set());
  const [bukaDistribusiMobile, setBukaDistribusiMobile] = useState(false);
  const [zoom, setZoom] = useState(100);

  const idPegawaiAktif = useMemo(
    () =>
      org.pegawai
        .filter((p) => p.status_aktif === "Aktif")
        .map((p) => p.id_unik),
    [org.pegawai],
  );
  const { punyaFoto } = useStatusFotoPersonil(idPegawaiAktif);

  const hasil = useMemo(() => bangunPohonStruktur(org, filter), [org, filter]);

  const distribusi = useMemo(
    () => hitungDistribusi(org, modeDistribusi),
    [org, modeDistribusi],
  );

  const [bukaBelumAtasan, setBukaBelumAtasan] = useState<boolean | null>(null);
  const belumAtasanTerbuka =
    bukaBelumAtasan !== null ? bukaBelumAtasan : hasil.akarPohon.length === 0;

  const labelFilterAktif = filter
    ? filter.nilai === NILAI_TANPA
      ? filter.jenis === "bagian"
        ? "Tanpa bagian"
        : "Tanpa unit"
      : filter.nilai
    : null;

  const toggleCabang = (id: string) => {
    setTerlipat((lama) => {
      const baru = new Set(lama);
      if (baru.has(id)) baru.delete(id);
      else baru.add(id);
      return baru;
    });
  };

  const bukaSemuaCabang = () => setTerlipat(new Set());
  const lipatSemuaCabang = () => setTerlipat(new Set(hasil.idSemuaCabang));

  const pilihDistribusi = (jenis: ModeDistribusi, nilai: string) => {
    setFilter((lama) =>
      lama && lama.jenis === jenis && lama.nilai === nilai
        ? null
        : { jenis, nilai },
    );
  };

  const renderSimpulHierarki = (s: SimpulStruktur) => {
    const p = s.pegawai;
    const punyaCabang = s.bawahan.length > 0;
    const sedangTerlipat = terlipat.has(p.id_unik);

    return (
      <li key={p.id_unik} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/90 px-3 py-2.5 transition hover:border-sky-500/35">
          <div className="flex min-w-0 items-center gap-2.5">
            {punyaCabang ? (
              <button
                type="button"
                onClick={() => toggleCabang(p.id_unik)}
                aria-expanded={!sedangTerlipat}
                aria-label={
                  sedangTerlipat
                    ? `Buka bawahan ${p.nama}`
                    : `Lipat bawahan ${p.nama}`
                }
                className="inline-grid size-7 shrink-0 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <Icon
                  name={sedangTerlipat ? "chevron-right" : "chevron-down"}
                  className="size-4"
                />
              </button>
            ) : (
              <span
                className="inline-block size-7 shrink-0"
                aria-hidden="true"
              />
            )}

            <PersonnelAvatar
              idUnik={p.id_unik}
              nama={p.nama}
              punyaFoto={punyaFoto.has(p.id_unik)}
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onBukaRincian(p)}
                  className="truncate text-left text-sm font-semibold text-white transition hover:text-sky-300 hover:underline"
                >
                  {p.nama}
                </button>
                {punyaCabang ? (
                  <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200 tabular-nums">
                    {s.totalBawahan} bawahan
                  </span>
                ) : null}
              </div>
              <p className="truncate text-xs text-slate-400">
                {p.jabatan_status || "-"} · {p.divisi || "-"}
              </p>
              {s.dalamSiklus ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-amber-200">
                  <Icon name="alert" className="size-3.5 shrink-0" />
                  <span>
                    Rantai atasannya berputar; perbaiki atasan di form pegawai.
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 pl-9 sm:pl-0">
            {p.unit ? (
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${kelasBadgeUnit(p.unit)}`}
              >
                {p.unit}
              </span>
            ) : null}
          </div>
        </div>

        {punyaCabang && !sedangTerlipat ? (
          <ul className="hris-org-connector ml-6 space-y-2 border-l pl-4">
            {s.bawahan.map(renderSimpulHierarki)}
          </ul>
        ) : null}
      </li>
    );
  };

  const renderSimpulBagan = (s: SimpulStruktur) => {
    const p = s.pegawai;
    return (
      <li
        key={p.id_unik}
        className="relative flex flex-col items-center px-2 pt-4"
      >
        <button
          type="button"
          onClick={() => onBukaRincian(p)}
          className="group w-48 rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-left shadow-sm transition hover:border-sky-400/50 hover:bg-slate-800/90"
        >
          <div className="flex items-center gap-2.5">
            <PersonnelAvatar
              idUnik={p.id_unik}
              nama={p.nama}
              punyaFoto={punyaFoto.has(p.id_unik)}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white group-hover:text-sky-300">
                {p.nama}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {p.jabatan_status || "-"}
              </p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
            {p.unit ? (
              <span
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${kelasBadgeUnit(p.unit)}`}
              >
                {p.unit}
              </span>
            ) : (
              <span className="text-[10px] text-slate-500">
                {p.divisi || "-"}
              </span>
            )}
            {s.totalBawahan > 0 ? (
              <span className="text-[10px] font-semibold text-sky-300 tabular-nums">
                {s.totalBawahan} bawahan
              </span>
            ) : null}
          </div>
          {s.dalamSiklus ? (
            <p className="mt-1 text-[10px] text-amber-200">Siklus atasan</p>
          ) : null}
        </button>

        {s.bawahan.length > 0 ? (
          <div className="flex flex-col items-center">
            <div
              className="hris-org-connector h-5 border-l"
              aria-hidden="true"
            />
            <ul className="hris-org-connector relative flex items-start justify-center border-t">
              {s.bawahan.map(renderSimpulBagan)}
            </ul>
          </div>
        ) : null}
      </li>
    );
  };

  const panelBelumDiatur =
    hasil.belumDiaturAtasan.length > 0 ? (
      <section
        aria-labelledby="judul-belum-atasan"
        className={`${KARTU_SEKSI} overflow-hidden`}
      >
        <button
          type="button"
          onClick={() => setBukaBelumAtasan(!belumAtasanTerbuka)}
          aria-expanded={belumAtasanTerbuka}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/5"
        >
          <div className="flex items-center gap-2">
            <Icon
              name={belumAtasanTerbuka ? "chevron-down" : "chevron-right"}
              className="size-4 text-slate-400"
            />
            <h3
              id="judul-belum-atasan"
              className="text-sm font-semibold text-white"
            >
              Belum Diatur Atasannya
            </h3>
            <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-xs font-semibold text-amber-100 tabular-nums">
              {hasil.belumDiaturAtasan.length}
            </span>
          </div>
          <span className="hidden text-xs text-slate-400 sm:inline">
            Pegawai tanpa atasan &amp; tanpa bawahan
          </span>
        </button>

        {belumAtasanTerbuka ? (
          <ul className="divide-y divide-white/5 border-t border-white/10">
            {hasil.belumDiaturAtasan.map((p) => (
              <li
                key={p.id_unik}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition hover:bg-white/5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <PersonnelAvatar
                    idUnik={p.id_unik}
                    nama={p.nama}
                    punyaFoto={punyaFoto.has(p.id_unik)}
                  />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onBukaRincian(p)}
                      className="truncate text-left text-sm font-semibold text-white transition hover:text-sky-300 hover:underline"
                    >
                      {p.nama}
                    </button>
                    <p className="truncate text-xs text-slate-400">
                      {p.jabatan_status || "-"} · {p.divisi || "-"}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {p.unit ? (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${kelasBadgeUnit(p.unit)}`}
                    >
                      {p.unit}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onBukaRincian(p)}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-slate-200 transition hover:border-sky-400/40 hover:bg-sky-500/10 hover:text-sky-200"
                  >
                    Atur atasan
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-white">
            Struktur Organisasi
          </h2>
          <span className="rounded-full border border-white/10 bg-slate-800/70 px-2.5 py-0.5 text-xs font-semibold text-slate-300 tabular-nums">
            {hasil.totalTampil}
            {filter ? ` / ${hasil.totalAktif}` : ""} aktif
          </span>
          {labelFilterAktif ? (
            <button
              type="button"
              onClick={() => setFilter(null)}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
            >
              <span>
                {filter?.jenis === "bagian" ? "Bagian" : "Unit"}:{" "}
                {labelFilterAktif}
              </span>
              <Icon name="x" className="size-3" />
            </button>
          ) : null}
        </div>

        <fieldset
          aria-label="Mode tampilan struktur"
          className="inline-flex rounded-xl border border-white/10 bg-slate-900/70 p-1"
        >
          <button
            type="button"
            aria-pressed={mode === "hierarki"}
            onClick={() => setMode("hierarki")}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
              mode === "hierarki"
                ? "bg-sky-700 text-on-accent"
                : "text-slate-300 hover:bg-white/5 hover:text-white"
            }`}
          >
            <Icon name="list-tree" className="size-3.5" />
            <span>Hierarki</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "bagan"}
            onClick={() => setMode("bagan")}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
              mode === "bagan"
                ? "bg-sky-700 text-on-accent"
                : "text-slate-300 hover:bg-white/5 hover:text-white"
            }`}
          >
            <Icon name="network" className="size-3.5" />
            <span>Bagan</span>
          </button>
        </fieldset>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {mode === "hierarki" ? (
            <section
              aria-labelledby="judul-hierarki"
              className={`${KARTU_SEKSI} space-y-3 p-4`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  id="judul-hierarki"
                  className="text-sm font-semibold text-white"
                >
                  Menurut atasan langsung
                </h3>
                {hasil.idSemuaCabang.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={bukaSemuaCabang}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 transition hover:bg-white/5 hover:text-white"
                    >
                      Buka semua
                    </button>
                    <button
                      type="button"
                      onClick={lipatSemuaCabang}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 transition hover:bg-white/5 hover:text-white"
                    >
                      Lipat semua
                    </button>
                  </div>
                ) : null}
              </div>

              {hasil.akarPohon.length > 0 ? (
                <ul className="space-y-2">
                  {hasil.akarPohon.map(renderSimpulHierarki)}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-slate-400">
                  {hasil.totalTampil === 0
                    ? "Tidak ada pegawai aktif untuk filter ini."
                    : "Belum ada relasi atasan–bawahan yang terbentuk. Atur atasan langsung dari daftar di bawah."}
                </p>
              )}
            </section>
          ) : (
            <section
              aria-labelledby="judul-bagan-visual"
              className={`${KARTU_SEKSI} overflow-hidden`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                <h3
                  id="judul-bagan-visual"
                  className="text-sm font-semibold text-white"
                >
                  Bagan Organisasi
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Perkecil bagan"
                    disabled={zoom <= 50}
                    onClick={() => setZoom((z) => Math.max(50, z - 10))}
                    className="inline-grid size-8 place-items-center rounded-lg border border-white/10 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
                  >
                    <Icon name="zoom-out" className="size-4" />
                  </button>
                  <span className="min-w-[3.25rem] text-center text-xs font-semibold text-slate-300 tabular-nums">
                    {zoom}%
                  </span>
                  <button
                    type="button"
                    aria-label="Perbesar bagan"
                    disabled={zoom >= 150}
                    onClick={() => setZoom((z) => Math.min(150, z + 10))}
                    className="inline-grid size-8 place-items-center rounded-lg border border-white/10 text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
                  >
                    <Icon name="zoom-in" className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(100)}
                    className={`${TOMBOL} min-h-8 px-2.5 text-xs`}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className={`${TOMBOL} inline-flex min-h-8 items-center gap-1.5 px-2.5 text-xs`}
                  >
                    <Icon name="printer" className="size-3.5" />
                    <span>Cetak Bagan</span>
                  </button>
                </div>
              </div>

              <div
                id="hris-bagan-print-area"
                className="hris-scroll overflow-auto p-4"
              >
                {hasil.akarPohon.length > 0 ? (
                  <div
                    className="min-w-max pb-4"
                    style={{
                      transform: `scale(${zoom / 100})`,
                      transformOrigin: "top left",
                    }}
                  >
                    <ul className="flex items-start justify-center gap-6">
                      {hasil.akarPohon.map(renderSimpulBagan)}
                    </ul>
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-400">
                    {hasil.totalTampil === 0
                      ? "Tidak ada pegawai aktif untuk filter ini."
                      : "Belum ada relasi atasan–bawahan untuk ditampilkan dalam bagan."}
                  </p>
                )}
              </div>
            </section>
          )}

          {panelBelumDiatur}
        </div>

        <aside
          aria-labelledby="judul-distribusi"
          className="order-first self-start lg:order-last lg:sticky lg:top-6"
        >
          <div className={`${KARTU_SEKSI} overflow-hidden`}>
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3
                  id="judul-distribusi"
                  className="text-sm font-semibold text-white"
                >
                  Distribusi
                </h3>
                <button
                  type="button"
                  onClick={() => setBukaDistribusiMobile((v) => !v)}
                  aria-expanded={bukaDistribusiMobile}
                  aria-label={
                    bukaDistribusiMobile
                      ? "Tutup panel distribusi"
                      : "Buka panel distribusi"
                  }
                  className="inline-grid size-7 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 lg:hidden"
                >
                  <Icon
                    name={
                      bukaDistribusiMobile ? "chevron-down" : "chevron-right"
                    }
                    className="size-4"
                  />
                </button>
              </div>

              <fieldset
                aria-label="Kelompokkan distribusi"
                className="inline-flex rounded-lg border border-white/10 bg-slate-950/60 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={modeDistribusi === "bagian"}
                  onClick={() => setModeDistribusi("bagian")}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    modeDistribusi === "bagian"
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Bagian
                </button>
                <button
                  type="button"
                  aria-pressed={modeDistribusi === "unit"}
                  onClick={() => setModeDistribusi("unit")}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    modeDistribusi === "unit"
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Unit
                </button>
              </fieldset>
            </div>

            <div
              className={`space-y-2 p-3 ${bukaDistribusiMobile ? "block" : "hidden lg:block"}`}
            >
              <button
                type="button"
                aria-pressed={filter === null}
                onClick={() => setFilter(null)}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  filter === null
                    ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
                    : "border-white/10 bg-slate-950/40 text-slate-300 hover:bg-white/5"
                }`}
              >
                <span>Semua</span>
                <span className="tabular-nums">{hasil.totalAktif} orang</span>
              </button>

              <ul className="space-y-1.5">
                {distribusi.map((item) => {
                  const aktif =
                    filter !== null &&
                    filter.jenis === modeDistribusi &&
                    filter.nilai === item.nilai;
                  return (
                    <li key={`${modeDistribusi}-${item.nilai}`}>
                      <button
                        type="button"
                        aria-pressed={aktif}
                        onClick={() =>
                          pilihDistribusi(modeDistribusi, item.nilai)
                        }
                        className={`w-full space-y-1.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          aktif
                            ? "border-sky-400/40 bg-sky-500/15 text-white"
                            : "border-transparent bg-slate-950/30 text-slate-300 hover:border-white/10 hover:bg-white/5"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {item.label}
                          </span>
                          <span className="shrink-0 text-slate-400 tabular-nums">
                            {item.jumlah} ({item.persentase}%)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full transition-all ${
                              aktif ? "bg-sky-400" : "bg-sky-500/60"
                            }`}
                            style={{ width: `${item.persentase}%` }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
