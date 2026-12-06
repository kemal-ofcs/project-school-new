"use client";

import { useId, useMemo, useState } from "react";

export interface PilihMapelDropdownProps {
  mapelList: ReadonlyArray<Record<string, unknown>>;
  terpilih: ReadonlySet<string>;
  onChange: (terpilih: Set<string>) => void;
  id?: string;
  label?: string;
}

/**
 * Dropdown multi-pilih mata pelajaran untuk form Penugasan Guru Cepat.
 * Tertutup secara bawaan agar modal tetap ringkas, lengkap dengan pencarian
 * dan pengelompokan per Unit / Kelompok Mapel.
 */
export function PilihMapelDropdown({
  mapelList,
  terpilih,
  onChange,
  id,
  label = "Mata Pelajaran",
}: PilihMapelDropdownProps) {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-pemicu`;
  const [terbuka, setTerbuka] = useState(false);
  const [cari, setCari] = useState("");

  const semuaIds = useMemo(
    () => mapelList.map((m) => String(m.id_mapel ?? "").trim()).filter(Boolean),
    [mapelList],
  );

  const namaPerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of mapelList) {
      const idMapel = String(m.id_mapel ?? "").trim();
      if (idMapel) map.set(idMapel, String(m.nama_mapel ?? idMapel));
    }
    return map;
  }, [mapelList]);

  const terpilihAktif = useMemo(
    () => semuaIds.filter((idMapel) => terpilih.has(idMapel)),
    [semuaIds, terpilih],
  );

  const kelompok = useMemo(() => {
    const q = cari.trim().toLowerCase();
    const grup = new Map<string, Record<string, unknown>[]>();
    for (const m of mapelList) {
      const idMapel = String(m.id_mapel ?? "").trim();
      if (!idMapel) continue;
      const nama = String(m.nama_mapel ?? "");
      const kode = String(m.kode_mapel ?? "");
      const kel = String(m.kelompok ?? "Umum");
      const unit = String(m.nama_unit ?? "").trim();
      const labelGrup = unit ? `${unit} · ${kel}` : kel;
      if (
        q &&
        !nama.toLowerCase().includes(q) &&
        !kode.toLowerCase().includes(q) &&
        !labelGrup.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = grup.get(labelGrup) ?? [];
      list.push(m);
      grup.set(labelGrup, list);
    }
    return [...grup.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [mapelList, cari]);

  const semuaTersaringIds = useMemo(
    () =>
      kelompok.flatMap(([, items]) =>
        items.map((m) => String(m.id_mapel ?? "").trim()).filter(Boolean),
      ),
    [kelompok],
  );

  const ringkasan = useMemo(() => {
    if (terpilihAktif.length === 0) return "Pilih mata pelajaran...";
    if (semuaIds.length > 0 && terpilihAktif.length === semuaIds.length) {
      return `Semua mata pelajaran (${terpilihAktif.length} mapel)`;
    }
    if (terpilihAktif.length <= 2) {
      return terpilihAktif
        .map((idMapel) => namaPerId.get(idMapel) ?? idMapel)
        .join(", ");
    }
    return `${terpilihAktif.length} mata pelajaran terpilih`;
  }, [terpilihAktif, semuaIds.length, namaPerId]);

  const ubah = (ids: ReadonlyArray<string>, pilih: boolean) => {
    const next = new Set(terpilih);
    for (const idMapel of ids) {
      if (pilih) next.add(idMapel);
      else next.delete(idMapel);
    }
    onChange(next);
  };

  const semuaHasilTerpilih =
    semuaTersaringIds.length > 0 &&
    semuaTersaringIds.every((idMapel) => terpilih.has(idMapel));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs text-slate-400" htmlFor={triggerId}>
          {label}
        </label>
        {terpilihAktif.length > 0 ? (
          <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-medium text-sky-300">
            {terpilihAktif.length} mapel
          </span>
        ) : null}
      </div>

      <button
        aria-expanded={terbuka}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-left text-sm text-white hover:border-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        id={triggerId}
        onClick={() => setTerbuka((v) => !v)}
        type="button"
      >
        <span
          className={`min-w-0 flex-1 truncate ${
            terpilihAktif.length === 0 ? "text-slate-400" : "text-white"
          }`}
        >
          {ringkasan}
        </span>
        <span className="shrink-0 text-xs text-slate-400">
          {terbuka ? "Tutup" : "Pilih"}
        </span>
      </button>

      {terbuka ? (
        <div className="space-y-2.5 rounded-xl border border-white/15 bg-slate-950/90 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Cari mata pelajaran"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
              onChange={(e) => setCari(e.target.value)}
              placeholder="Cari nama mapel, kode, atau kelompok..."
              type="search"
              value={cari}
            />
            {semuaTersaringIds.length > 0 ? (
              <button
                className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25"
                onClick={() => ubah(semuaTersaringIds, !semuaHasilTerpilih)}
                type="button"
              >
                {semuaHasilTerpilih
                  ? "Lepas semua"
                  : `Pilih semua (${semuaTersaringIds.length})`}
              </button>
            ) : null}
          </div>

          {kelompok.length === 0 ? (
            <p className="py-2 text-center text-xs text-slate-400">
              {mapelList.length === 0
                ? "Belum ada mata pelajaran terdaftar."
                : "Tidak ada mata pelajaran yang cocok dengan pencarian."}
            </p>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {kelompok.map(([labelGrup, items]) => (
                <div
                  className="space-y-1.5 rounded-lg border border-white/10 bg-slate-900/60 p-2"
                  key={labelGrup}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {labelGrup}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {items.map((m) => {
                      const idMapel = String(m.id_mapel ?? "").trim();
                      const cek = terpilih.has(idMapel);
                      return (
                        <label
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs transition ${
                            cek
                              ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                              : "border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25"
                          }`}
                          key={idMapel}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <input
                              checked={cek}
                              className="rounded border-white/20 bg-slate-900 text-sky-500 focus:ring-sky-500"
                              onChange={(e) =>
                                ubah([idMapel], e.target.checked)
                              }
                              type="checkbox"
                            />
                            <span className="truncate font-medium">
                              {String(m.nama_mapel ?? idMapel)}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {String(m.beban_jam ?? 0)} JP
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
