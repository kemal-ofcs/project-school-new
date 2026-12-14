"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import { formatTingkatDisplay } from "@/lib/constants/academic-levels";
import {
  bersihkanNip,
  formatNamaGuruDenganGelar,
  kelompokkanPenugasanPerGuru,
  kelompokkanPenugasanPerRombel,
  ringkasanPenugasan,
  saringPenugasan,
  urutkanPenugasan,
} from "@/lib/validations/penugasan-guru";

type TabKey =
  | "tahun_ajaran"
  | "unit"
  | "jurusan"
  | "rombel"
  | "mapel"
  | "penugasan"
  | "jadwal";

type ViewMode = "rombel" | "guru" | "tabel";

export interface PenugasanPanelProps {
  penugasanList: Record<string, unknown>[];
  rombelList: Record<string, unknown>[];
  guruList?: Record<string, unknown>[];
  tahunAjaranList?: Record<string, unknown>[];
  selectedTaForRombel?: string;
  unitList?: Record<string, unknown>[];
  selectedRombelForPenugasan: string;
  loading: boolean;
  canManage: boolean;
  handleTaFilterChange?: (taId: string) => Promise<void>;
  handleRombelFilterChange: (rombelId: string) => Promise<void>;
  handleDeleteItem: (type: TabKey, id: string) => Promise<void>;
  onEditPenugasan?: (item: Record<string, unknown>) => void;
}

function inisialGuru(nama: string): string {
  const bagian = nama
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (bagian.length === 0) return "?";
  if (bagian.length === 1) return bagian[0].slice(0, 2).toUpperCase();
  return `${bagian[0][0] ?? ""}${bagian[1][0] ?? ""}`.toUpperCase();
}

export function PenugasanPanel({
  penugasanList,
  rombelList,
  guruList = [],
  tahunAjaranList = [],
  selectedTaForRombel = "",
  unitList = [],
  selectedRombelForPenugasan,
  loading,
  canManage,
  handleTaFilterChange,
  handleRombelFilterChange,
  handleDeleteItem,
  onEditPenugasan,
}: PenugasanPanelProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("rombel");
  const [selectedGuru, setSelectedGuru] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(),
  );

  const rombelTerurut = useMemo(
    () =>
      [...rombelList].sort((a, b) => {
        const ta = Number(a.tingkat) || 999;
        const tb = Number(b.tingkat) || 999;
        if (ta !== tb) return ta - tb;
        return String(a.nama_rombel ?? "").localeCompare(
          String(b.nama_rombel ?? ""),
          "id",
          { numeric: true, sensitivity: "base" },
        );
      }),
    [rombelList],
  );

  const penugasanTersaring = useMemo(
    () =>
      saringPenugasan(penugasanList, {
        idGuru: selectedGuru,
        query: searchQuery,
      }),
    [penugasanList, selectedGuru, searchQuery],
  );

  const penugasanTerurut = useMemo(
    () => urutkanPenugasan(penugasanTersaring),
    [penugasanTersaring],
  );

  const grupRombel = useMemo(
    () => kelompokkanPenugasanPerRombel(penugasanTersaring),
    [penugasanTersaring],
  );

  const grupGuru = useMemo(
    () => kelompokkanPenugasanPerGuru(penugasanTersaring),
    [penugasanTersaring],
  );

  const ringkasan = useMemo(
    () => ringkasanPenugasan(penugasanTersaring),
    [penugasanTersaring],
  );

  const adaFilterAktif = Boolean(
    selectedRombelForPenugasan || selectedGuru || searchQuery.trim(),
  );

  const activeGroupKeys = useMemo(() => {
    if (viewMode === "rombel") {
      return grupRombel.map((g) => `rombel:${g.id_rombel}`);
    }
    if (viewMode === "guru") {
      return grupGuru.map((g) => `guru:${g.id_guru}`);
    }
    return [];
  }, [viewMode, grupRombel, grupGuru]);

  const semuaTertutup =
    activeGroupKeys.length > 0 &&
    activeGroupKeys.every((key) => collapsedGroups.has(key));

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAllGroups = () => {
    setCollapsedGroups((prev) => {
      if (semuaTertutup) {
        const next = new Set(prev);
        for (const key of activeGroupKeys) next.delete(key);
        return next;
      }
      const next = new Set(prev);
      for (const key of activeGroupKeys) next.add(key);
      return next;
    });
  };

  const resetFilters = () => {
    setSelectedGuru("");
    setSearchQuery("");
    if (selectedRombelForPenugasan) {
      void handleRombelFilterChange("");
    }
  };

  const renderRowActions = (
    item: Record<string, unknown>,
    id: string,
    label: string,
  ) => {
    if (!canManage) return null;
    return (
      <div className="flex shrink-0 items-center justify-end gap-2">
        {onEditPenugasan ? (
          <button
            type="button"
            onClick={() => onEditPenugasan(item)}
            aria-label={`Ubah penugasan ${label}`}
            className="rounded-lg bg-white/5 p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Icon name="tools" className="size-4" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void handleDeleteItem("penugasan", id)}
          aria-label={`Hapus penugasan ${label}`}
          className="rounded-lg bg-rose-500/10 p-1.5 text-rose-400 transition hover:bg-rose-500/20"
        >
          <Icon name="trash" className="size-4" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Strip Ringkasan */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-4 py-3 shadow-lg backdrop-blur-xl">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Penugasan
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-white">
            {ringkasan.totalPenugasan}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-4 py-3 shadow-lg backdrop-blur-xl">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Rombel Terpetakan
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-sky-400">
            {ringkasan.totalRombel}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-4 py-3 shadow-lg backdrop-blur-xl">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Guru Mengajar
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-400">
            {ringkasan.totalGuru}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-4 py-3 shadow-lg backdrop-blur-xl">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Beban
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-300">
            {ringkasan.totalJp} JP
          </p>
        </div>
      </div>

      {/* Toolbar Filter & Mode Tampilan */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-slate-900/60 p-4 shadow-xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <fieldset
            aria-label="Mode tampilan penugasan"
            className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/60 p-1"
          >
            {(
              [
                ["rombel", "Per Rombel"],
                ["guru", "Per Guru"],
                ["tabel", "Tabel"],
              ] as const
            ).map(([mode, label]) => {
              const aktif = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  aria-pressed={aktif}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    aktif
                      ? "bg-sky-700 text-on-accent shadow"
                      : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode !== "tabel" && activeGroupKeys.length > 1 ? (
              <button
                type="button"
                onClick={toggleAllGroups}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                {semuaTertutup ? "Buka Semua" : "Tutup Semua"}
              </button>
            ) : null}
            {adaFilterAktif ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <Icon name="x" className="size-3.5" />
                <span>Reset Filter</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tahunAjaranList.length > 0 && handleTaFilterChange ? (
            <div>
              <label
                htmlFor="ta-filter-penugasan"
                className="mb-1 block text-xs font-semibold text-slate-400"
              >
                Tahun Ajaran
              </label>
              <PilihCari
                id="ta-filter-penugasan"
                value={selectedTaForRombel}
                onChange={(e) => void handleTaFilterChange(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 shadow-inner focus:border-sky-500 focus:outline-none"
              >
                {tahunAjaranList.map((ta) => (
                  <option
                    key={String(ta.id_tahun_ajaran)}
                    value={String(ta.id_tahun_ajaran)}
                    className="bg-slate-900 text-slate-100"
                  >
                    {String(ta.nama_tahun)} ({String(ta.semester)})
                    {Number(ta.is_aktif) === 1 ? " · Aktif" : ""}
                  </option>
                ))}
              </PilihCari>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="rombel-filter-penugasan"
              className="mb-1 block text-xs font-semibold text-slate-400"
            >
              Rombel
            </label>
            <PilihCari
              id="rombel-filter-penugasan"
              value={selectedRombelForPenugasan}
              onChange={(e) => void handleRombelFilterChange(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 shadow-inner focus:border-sky-500 focus:outline-none"
            >
              <option value="" className="bg-slate-900 text-slate-100">
                Semua Rombel
              </option>
              {rombelTerurut.map((rom) => (
                <option
                  key={String(rom.id_rombel)}
                  value={String(rom.id_rombel)}
                  className="bg-slate-900 text-slate-100"
                >
                  {formatTingkatDisplay(rom.tingkat as number, unitList)} ·{" "}
                  {String(rom.nama_rombel)}
                </option>
              ))}
            </PilihCari>
          </div>

          <div>
            <label
              htmlFor="guru-filter-penugasan"
              className="mb-1 block text-xs font-semibold text-slate-400"
            >
              Guru Pengampu
            </label>
            <PilihCari
              id="guru-filter-penugasan"
              value={selectedGuru}
              onChange={(e) => setSelectedGuru(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 shadow-inner focus:border-sky-500 focus:outline-none"
            >
              <option value="" className="bg-slate-900 text-slate-100">
                Semua Guru
              </option>
              {guruList.map((g) => (
                <option
                  key={String(g.id_guru)}
                  value={String(g.id_guru)}
                  className="bg-slate-900 text-slate-100"
                >
                  {String(g.nama ?? g.id_guru)}
                </option>
              ))}
            </PilihCari>
          </div>

          <div>
            <label
              htmlFor="cari-penugasan"
              className="mb-1 block text-xs font-semibold text-slate-400"
            >
              Cari Cepat
            </label>
            <input
              id="cari-penugasan"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari rombel, mapel, guru, NIP..."
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-400 shadow-inner focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Konten Utama */}
      {loading ? (
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-6 py-10 text-center text-sm text-slate-400 shadow-xl backdrop-blur-xl">
          Memuat data penugasan guru...
        </div>
      ) : penugasanTersaring.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-slate-900/60 px-6 py-10 text-center shadow-xl backdrop-blur-xl">
          <p className="text-sm font-medium text-slate-300">
            {adaFilterAktif
              ? "Tidak ada penugasan yang cocok dengan filter atau pencarian saat ini."
              : "Belum ada penugasan guru pengajar pada tahun ajaran ini."}
          </p>
          {adaFilterAktif ? (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-white/10"
            >
              Reset Filter
            </button>
          ) : null}
        </div>
      ) : viewMode === "rombel" ? (
        <div className="space-y-3">
          {grupRombel.map((grup) => {
            const key = `rombel:${grup.id_rombel}`;
            const isCollapsed = collapsedGroups.has(key);
            const labelTingkat = formatTingkatDisplay(grup.tingkat, unitList);

            return (
              <section
                key={key}
                className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl backdrop-blur-xl"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(key)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-white/5 bg-white/[0.03] px-5 py-3.5 text-left transition hover:bg-white/[0.05]"
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      name="chevron-right"
                      className={`size-4 shrink-0 text-slate-400 transition-transform ${
                        isCollapsed ? "" : "rotate-90"
                      }`}
                    />
                    <span className="rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-300">
                      {labelTingkat}
                    </span>
                    <span className="text-base font-bold text-white">
                      {grup.nama_rombel}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-semibold text-slate-200">
                      {grup.totalMapel} Mapel
                    </span>
                    <span className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 font-mono font-bold text-amber-300">
                      {grup.totalJp} JP
                    </span>
                  </div>
                </button>

                {!isCollapsed ? (
                  <div className="divide-y divide-white/5">
                    {grup.items.map((item) => {
                      const id = String(item.id_penugasan);
                      const namaMapel = String(item.nama_mapel ?? "-");
                      const namaGuru = formatNamaGuruDenganGelar(
                        item.nama_guru,
                        item.gelar,
                      );
                      const nip = bersihkanNip(item.nip);
                      const kodeMapel = String(item.kode_mapel ?? "").trim();
                      const kelompok = String(item.kelompok ?? "").trim();
                      const bebanJam = Number(item.beban_jam) || 0;

                      return (
                        <div
                          key={id}
                          className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sky-400">
                                {namaMapel}
                              </span>
                              <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                                {bebanJam} JP
                              </span>
                              {kodeMapel ? (
                                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                                  {kodeMapel}
                                </span>
                              ) : null}
                              {kelompok ? (
                                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
                                  {kelompok}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-4 sm:justify-end">
                            <div className="min-w-0 sm:text-right">
                              <p className="truncate text-sm font-medium text-slate-100">
                                {namaGuru}
                              </p>
                              {nip ? (
                                <p className="font-mono text-xs text-slate-400">
                                  NIP {nip}
                                </p>
                              ) : null}
                            </div>
                            {renderRowActions(
                              item,
                              id,
                              `${namaMapel} di ${grup.nama_rombel}`,
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : viewMode === "guru" ? (
        <div className="space-y-3">
          {grupGuru.map((grup) => {
            const key = `guru:${grup.id_guru}`;
            const isCollapsed = collapsedGroups.has(key);
            const namaLengkap = formatNamaGuruDenganGelar(
              grup.nama_guru,
              grup.gelar,
            );

            return (
              <section
                key={key}
                className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl backdrop-blur-xl"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(key)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-white/5 bg-white/[0.03] px-5 py-3.5 text-left transition hover:bg-white/[0.05]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Icon
                      name="chevron-right"
                      className={`size-4 shrink-0 text-slate-400 transition-transform ${
                        isCollapsed ? "" : "rotate-90"
                      }`}
                    />
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 font-mono text-xs font-bold text-emerald-300">
                      {inisialGuru(grup.nama_guru)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {namaLengkap}
                      </p>
                      {grup.nip ? (
                        <p className="font-mono text-xs text-slate-400">
                          NIP {grup.nip}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-300">
                      {grup.totalRombel} Rombel
                    </span>
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-semibold text-slate-200">
                      {grup.totalPenugasan} Mapel
                    </span>
                    <span className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 font-mono font-bold text-amber-300">
                      {grup.totalJp} JP
                    </span>
                  </div>
                </button>

                {!isCollapsed ? (
                  <div className="divide-y divide-white/5">
                    {grup.items.map((item) => {
                      const id = String(item.id_penugasan);
                      const namaRombel = String(item.nama_rombel ?? "-");
                      const namaMapel = String(item.nama_mapel ?? "-");
                      const tingkat = Number(item.tingkat) || 0;
                      const bebanJam = Number(item.beban_jam) || 0;

                      return (
                        <div
                          key={id}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition hover:bg-white/[0.02]"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-xs font-bold text-white">
                              {formatTingkatDisplay(tingkat, unitList)} ·{" "}
                              {namaRombel}
                            </span>
                            <span className="font-semibold text-sky-400">
                              {namaMapel}
                            </span>
                            <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                              {bebanJam} JP
                            </span>
                          </div>
                          {renderRowActions(
                            item,
                            id,
                            `${namaMapel} di ${namaRombel}`,
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl backdrop-blur-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-200">
              <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-6 py-4">Rombel</th>
                  <th className="px-6 py-4">Mata Pelajaran</th>
                  <th className="px-6 py-4">Guru Pengampu</th>
                  <th className="px-6 py-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {penugasanTerurut.map((item) => {
                  const id = String(item.id_penugasan);
                  const namaRombel = String(item.nama_rombel ?? "-");
                  const namaMapel = String(item.nama_mapel ?? "-");
                  const namaGuru = formatNamaGuruDenganGelar(
                    item.nama_guru,
                    item.gelar,
                  );
                  const nip = bersihkanNip(item.nip);
                  const bebanJam = Number(item.beban_jam) || 0;

                  return (
                    <tr key={id} className="transition hover:bg-white/[0.02]">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                            {formatTingkatDisplay(
                              Number(item.tingkat) || 0,
                              unitList,
                            )}
                          </span>
                          <span className="font-bold text-white">
                            {namaRombel}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sky-400">
                            {namaMapel}
                          </span>
                          <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                            {bebanJam} JP
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-medium text-slate-100">{namaGuru}</p>
                        {nip ? (
                          <p className="font-mono text-xs text-slate-400">
                            NIP {nip}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {renderRowActions(
                          item,
                          id,
                          `${namaMapel} di ${namaRombel}`,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
