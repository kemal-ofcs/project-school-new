"use client";

import { useId, useMemo, useState } from "react";
import { kelompokkanRombelPerUnitDanKelas } from "@/lib/validations/penilaian-rombel";

export interface PilihKelasRombelDropdownProps {
  rombelList: ReadonlyArray<Record<string, unknown>>;
  terpilih: ReadonlySet<string>;
  onChange: (terpilih: Set<string>) => void;
  sisaKuotaPerRombel?: ReadonlyMap<string, number>;
  bobotDiminta?: number;
  id?: string;
  label?: string;
  pesanKosong?: string;
}

/**
 * Dropdown multi-pilih kelas & rombel bertingkat (Unit/Jenjang -> Kelas -> Rombel).
 * Tertutup secara bawaan agar form penilaian tetap ringkas dan mendukung
 * pemilihan lintas jenjang (TK/SD/SMP/SMA) sekaligus.
 */
export function PilihKelasRombelDropdown({
  rombelList,
  terpilih,
  onChange,
  sisaKuotaPerRombel,
  bobotDiminta = 0,
  id,
  label = "Kelas & Rombel sasaran",
  pesanKosong,
}: PilihKelasRombelDropdownProps) {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-pemicu`;
  const [terbuka, setTerbuka] = useState(false);
  const [cari, setCari] = useState("");
  const [unitTerlipat, setUnitTerlipat] = useState<Set<string>>(new Set());
  const [kelasTerbuka, setKelasTerbuka] = useState<Set<string>>(new Set());

  const semuaIds = useMemo(
    () =>
      rombelList.map((r) => String(r.id_rombel ?? "").trim()).filter(Boolean),
    [rombelList],
  );

  const terkelompok = useMemo(
    () => kelompokkanRombelPerUnitDanKelas(rombelList, cari),
    [rombelList, cari],
  );

  const semuaTerkelompokIds = useMemo(
    () => terkelompok.flatMap((u) => u.semuaIds),
    [terkelompok],
  );

  const jumlahKelasTotal = useMemo(
    () => terkelompok.reduce((sum, u) => sum + u.kelas.length, 0),
    [terkelompok],
  );

  const namaPerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rombelList) {
      const idRombel = String(r.id_rombel ?? "").trim();
      if (idRombel) {
        map.set(idRombel, String(r.nama_rombel ?? idRombel));
      }
    }
    return map;
  }, [rombelList]);

  const terpilihAktif = useMemo(
    () => semuaIds.filter((idRombel) => terpilih.has(idRombel)),
    [semuaIds, terpilih],
  );

  const ringkasan = useMemo(() => {
    if (terpilihAktif.length === 0) {
      return "Pilih kelas & rombel...";
    }
    if (semuaIds.length > 0 && terpilihAktif.length === semuaIds.length) {
      return `Semua kelas & rombel (${terpilihAktif.length} rombel)`;
    }
    if (terpilihAktif.length <= 2) {
      return terpilihAktif
        .map((idRombel) => namaPerId.get(idRombel) ?? idRombel)
        .join(", ");
    }
    const unitTerpilih = new Set<string>();
    for (const r of rombelList) {
      const idRombel = String(r.id_rombel ?? "").trim();
      if (!terpilih.has(idRombel)) continue;
      const namaUnit = String(r.nama_unit ?? "").trim();
      if (namaUnit) unitTerpilih.add(namaUnit);
    }
    const infoUnit =
      unitTerpilih.size > 0 ? ` (${[...unitTerpilih].join(", ")})` : "";
    return `${terpilihAktif.length} rombel terpilih${infoUnit}`;
  }, [terpilihAktif, semuaIds.length, namaPerId, rombelList, terpilih]);

  const ubah = (ids: ReadonlyArray<string>, pilih: boolean) => {
    const next = new Set(terpilih);
    for (const idRombel of ids) {
      if (pilih) next.add(idRombel);
      else next.delete(idRombel);
    }
    onChange(next);
  };

  const semuaHasilTerpilih =
    semuaTerkelompokIds.length > 0 &&
    semuaTerkelompokIds.every((idRombel) => terpilih.has(idRombel));

  const toggleUnitLipat = (kunci: string) => {
    setUnitTerlipat((prev) => {
      const next = new Set(prev);
      if (next.has(kunci)) next.delete(kunci);
      else next.add(kunci);
      return next;
    });
  };

  const toggleKelasBuka = (kunci: string, bawaanBuka: boolean) => {
    setKelasTerbuka((prev) => {
      const next = new Set(prev);
      const sedangBuka = next.has(kunci) ? !bawaanBuka : bawaanBuka;
      if (sedangBuka === bawaanBuka) next.add(kunci);
      else next.delete(kunci);
      return next;
    });
  };

  const sedangCari = cari.trim() !== "";
  const bawaanKelasBuka = sedangCari || jumlahKelasTotal <= 6;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs text-slate-400" htmlFor={triggerId}>
          {label}
        </label>
        {terpilihAktif.length > 0 ? (
          <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-medium text-sky-300">
            {terpilihAktif.length} rombel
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
        <div className="rounded-xl border border-white/15 bg-slate-950/90 p-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Cari unit, kelas, atau rombel"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
              onChange={(e) => setCari(e.target.value)}
              placeholder="Cari jenjang (TK/SD/SMP), kelas, atau rombel..."
              type="search"
              value={cari}
            />
            {semuaTerkelompokIds.length > 0 ? (
              <button
                className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25"
                onClick={() => ubah(semuaTerkelompokIds, !semuaHasilTerpilih)}
                type="button"
              >
                {semuaHasilTerpilih
                  ? "Lepas semua"
                  : `Pilih semua (${semuaTerkelompokIds.length})`}
              </button>
            ) : null}
          </div>

          {terkelompok.length === 0 ? (
            <p className="py-2 text-center text-xs text-slate-400">
              {rombelList.length === 0
                ? pesanKosong?.trim() ||
                  "Tidak ada rombel yang tersedia untuk mapel & tahun ajaran ini."
                : "Tidak ada kelas atau rombel yang cocok dengan pencarian."}
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {terkelompok.map((unit) => {
                const terlipat = !sedangCari && unitTerlipat.has(unit.kunci);
                const semuaUnitTerpilih =
                  unit.semuaIds.length > 0 &&
                  unit.semuaIds.every((idRombel) => terpilih.has(idRombel));
                const jumlahUnitTerpilih = unit.semuaIds.filter((idRombel) =>
                  terpilih.has(idRombel),
                ).length;

                return (
                  <div
                    key={unit.kunci}
                    className="rounded-lg border border-white/10 bg-slate-900/60 p-2 space-y-2"
                  >
                    {unit.namaUnit ? (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold text-amber-300"
                          onClick={() => toggleUnitLipat(unit.kunci)}
                          type="button"
                        >
                          <span>{terlipat ? "▸" : "▾"}</span>
                          <span className="truncate">{unit.namaUnit}</span>
                          <span className="text-[11px] font-normal text-slate-400">
                            ({jumlahUnitTerpilih}/{unit.semuaIds.length})
                          </span>
                        </button>
                        <button
                          className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-sky-400 hover:bg-sky-500/10"
                          onClick={() =>
                            ubah(unit.semuaIds, !semuaUnitTerpilih)
                          }
                          type="button"
                        >
                          {semuaUnitTerpilih ? "Lepas unit" : "Pilih unit"}
                        </button>
                      </div>
                    ) : null}

                    {!terlipat ? (
                      <div className="space-y-2">
                        {unit.kelas.map((kelas) => {
                          const idsKelas = kelas.rombel.map((r) =>
                            String(r.id_rombel ?? "").trim(),
                          );
                          const semuaKelasTerpilih =
                            idsKelas.length > 0 &&
                            idsKelas.every((idRombel) =>
                              terpilih.has(idRombel),
                            );
                          const jumlahKelasTerpilih = idsKelas.filter(
                            (idRombel) => terpilih.has(idRombel),
                          ).length;
                          const dibuka = kelasTerbuka.has(kelas.kunci)
                            ? !bawaanKelasBuka
                            : bawaanKelasBuka;

                          return (
                            <div
                              key={kelas.kunci}
                              className="space-y-1.5 border-l border-white/10 pl-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium text-slate-200"
                                  onClick={() =>
                                    toggleKelasBuka(
                                      kelas.kunci,
                                      bawaanKelasBuka,
                                    )
                                  }
                                  type="button"
                                >
                                  <span className="text-slate-400">
                                    {dibuka ? "▾" : "▸"}
                                  </span>
                                  <span>{kelas.labelKelas}</span>
                                  <span className="text-[11px] text-slate-400">
                                    ({jumlahKelasTerpilih}/{idsKelas.length})
                                  </span>
                                </button>
                                <button
                                  className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-sky-400 hover:bg-sky-500/10"
                                  onClick={() =>
                                    ubah(idsKelas, !semuaKelasTerpilih)
                                  }
                                  type="button"
                                >
                                  {semuaKelasTerpilih
                                    ? "Lepas kelas"
                                    : "Pilih kelas"}
                                </button>
                              </div>

                              {dibuka ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {kelas.rombel.map((rom) => {
                                    const idRombel = String(
                                      rom.id_rombel ?? "",
                                    ).trim();
                                    const sisa =
                                      sisaKuotaPerRombel?.get(idRombel);
                                    const kurangKuota =
                                      sisa !== undefined &&
                                      bobotDiminta > 0 &&
                                      sisa < bobotDiminta;

                                    return (
                                      <label
                                        key={idRombel}
                                        className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-xs text-slate-200 ${
                                          terpilih.has(idRombel)
                                            ? "border-sky-400 bg-sky-500/15"
                                            : "border-white/10 bg-slate-800"
                                        }`}
                                      >
                                        <input
                                          checked={terpilih.has(idRombel)}
                                          className="accent-sky-500"
                                          onChange={(event) =>
                                            ubah(
                                              [idRombel],
                                              event.target.checked,
                                            )
                                          }
                                          type="checkbox"
                                        />
                                        <span>
                                          {String(rom.nama_rombel ?? "")}
                                        </span>
                                        {kurangKuota ? (
                                          <span className="text-[10px] text-amber-300">
                                            (sisa {sisa}%)
                                          </span>
                                        ) : null}
                                      </label>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
