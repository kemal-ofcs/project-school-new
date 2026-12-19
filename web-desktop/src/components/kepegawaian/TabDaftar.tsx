"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChipFilterAktif,
  type FilterChipItem,
} from "@/components/personnel/ChipFilterAktif";
import {
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { PopoverFilter } from "@/components/personnel/PopoverFilter";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import type { OrgKepegawaian, PegawaiKepegawaian } from "@/lib/gateways/hris";
import { useDebounce } from "@/lib/hooks/useDebounce";
import { useStatusFotoPersonil } from "@/lib/hooks/useStatusFotoPersonil";
import type { ItemPengingat } from "@/lib/validations/hr-pengingat";
import {
  INPUT,
  kelasBadgeStatus,
  kelasBadgeUnit,
  LABEL,
  masaKerja,
} from "./gaya";
import {
  type FilterStatusKpi,
  kelompokStatusKepegawaian,
  kodeTerbaca,
  labelPenempatan,
} from "./navigasiKepegawaian";

interface TabDaftarProps {
  org: OrgKepegawaian;
  hariIni: string;
  pengingatItems: readonly ItemPengingat[];
  filterStatusKpi: FilterStatusKpi;
  onUbahFilterStatusKpi: (status: FilterStatusKpi) => void;
  cariAwal?: string;
  onCariAwalTerpakai?: () => void;
  onBukaRincian: (pegawai: PegawaiKepegawaian) => void;
  onCetakKeterangan?: (pegawai: PegawaiKepegawaian) => void;
  onBukaKontrak: (nama: string) => void;
}

function labelAlertSingkat(item: ItemPengingat): string {
  if (item.kejadian === "pengajuan_menunggu") {
    return `Tunggu ${-item.sisa} hr`;
  }
  if (item.sisa < 0) return `Lewat ${-item.sisa} hr`;
  if (item.sisa === 0) return "Hari ini";
  return `${item.sisa} hr lagi`;
}

export function TabDaftar({
  org,
  hariIni,
  pengingatItems,
  filterStatusKpi,
  onUbahFilterStatusKpi,
  cariAwal,
  onCariAwalTerpakai,
  onBukaRincian,
  onCetakKeterangan,
  onBukaKontrak,
}: TabDaftarProps) {
  const [cari, setCari] = useState("");
  const [unit, setUnit] = useState("");
  const [bagian, setBagian] = useState("");
  const [jabatan, setJabatan] = useState("");
  const [kelompok, setKelompok] = useState("");
  const debouncedCari = useDebounce(cari, 250);

  useEffect(() => {
    if (!cariAwal) return;
    setCari(cariAwal);
    onCariAwalTerpakai?.();
  }, [cariAwal, onCariAwalTerpakai]);

  const idPegawai = useMemo(
    () => org.pegawai.map((p) => p.id_unik),
    [org.pegawai],
  );
  const { punyaFoto } = useStatusFotoPersonil(idPegawai);

  const daftarUnit = useMemo(
    () => [...new Set(org.pegawai.map((p) => p.unit).filter(Boolean))].sort(),
    [org.pegawai],
  );

  const alertPerPegawai = useMemo(() => {
    const peta = new Map<string, ItemPengingat>();
    for (const item of pengingatItems) {
      if (!item.id_karyawan) continue;
      const lama = peta.get(item.id_karyawan);
      if (!lama || item.sisa < lama.sisa) {
        peta.set(item.id_karyawan, item);
      }
    }
    return peta;
  }, [pengingatItems]);

  const kata = debouncedCari.trim().toLowerCase();
  const terlihat = useMemo(
    () =>
      org.pegawai.filter((p) => {
        if (kata) {
          const cocokNama = p.nama.toLowerCase().includes(kata);
          const cocokKodeTerbaca = kodeTerbaca(p).toLowerCase().includes(kata);
          const cocokKodeAsli = p.kode_karyawan.toLowerCase().includes(kata);
          if (!cocokNama && !cocokKodeTerbaca && !cocokKodeAsli) return false;
        }
        if (unit && p.unit !== unit) return false;
        if (bagian && (bagian === "-" ? p.id_bagian : p.id_bagian !== bagian)) {
          return false;
        }
        if (jabatan && p.id_jabatan !== jabatan) return false;
        if (kelompok && p.kelompok !== kelompok) return false;
        if (filterStatusKpi) {
          if (p.status_aktif !== "Aktif") return false;
          if (
            kelompokStatusKepegawaian(p.status_kepegawaian) !== filterStatusKpi
          ) {
            return false;
          }
        }
        return true;
      }),
    [org.pegawai, kata, unit, bagian, jabatan, kelompok, filterStatusKpi],
  );

  const jumlahFilterLanjutan = (bagian ? 1 : 0) + (jabatan ? 1 : 0);

  const namaBagian = (id: string) =>
    id === "-"
      ? "Tanpa bagian"
      : (org.bagian.find((b) => b.id_bagian === id)?.nama ?? id);
  const namaJabatan = (id: string) =>
    org.jabatan.find((j) => j.id_jabatan === id)?.nama ?? id;

  const chips: FilterChipItem[] = [];
  if (filterStatusKpi) {
    chips.push({
      id: "status-kpi",
      label: "Status",
      value:
        filterStatusKpi === "tetap"
          ? "Tetap (GTY/PTY/PNS/PPPK)"
          : "Kontrak & Honorer",
      onRemove: () => onUbahFilterStatusKpi(""),
    });
  }
  if (unit) {
    chips.push({
      id: "unit",
      label: "Unit",
      value: unit,
      onRemove: () => setUnit(""),
    });
  }
  if (kelompok) {
    chips.push({
      id: "kelompok",
      label: "Kelompok",
      value: kelompok,
      onRemove: () => setKelompok(""),
    });
  }
  if (bagian) {
    chips.push({
      id: "bagian",
      label: "Bagian",
      value: namaBagian(bagian),
      onRemove: () => setBagian(""),
    });
  }
  if (jabatan) {
    chips.push({
      id: "jabatan",
      label: "Jabatan",
      value: namaJabatan(jabatan),
      onRemove: () => setJabatan(""),
    });
  }

  const resetSemuaFilter = () => {
    setCari("");
    setUnit("");
    setBagian("");
    setJabatan("");
    setKelompok("");
    onUbahFilterStatusKpi("");
  };

  const menuAksi = (p: PegawaiKepegawaian): MenuDropdownItem[] => [
    {
      id: "rincian",
      label: "Buka Rincian",
      icon: "eye",
      onClick: () => onBukaRincian(p),
    },
    ...(onCetakKeterangan
      ? [
          {
            id: "cetak-aktif",
            label: "Cetak Surat Keterangan Aktif",
            icon: "document" as const,
            onClick: () => onCetakKeterangan(p),
          },
        ]
      : []),
    {
      id: "kontrak",
      label: "Buka Kontrak",
      icon: "calendar",
      onClick: () => onBukaKontrak(p.nama),
    },
  ];

  const adaFilter = Boolean(
    cari.trim() || unit || bagian || jabatan || kelompok || filterStatusKpi,
  );

  return (
    <div className="space-y-3.5">
      {/* Filter Bar 1 Baris */}
      <form
        data-tanpa-konfirmasi
        onSubmit={(e) => e.preventDefault()}
        className="flex flex-col gap-2.5 lg:flex-row lg:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            aria-label="Cari nama atau kode pegawai"
            placeholder="Cari nama atau kode pegawai..."
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            className={`${INPUT} pr-9 pl-9`}
          />
          {cari ? (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setCari("")}
              className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <Icon name="x" className="size-3.5" />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
          <div className="w-44 min-w-[140px]">
            <PilihCari
              aria-label="Saring unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className={INPUT}
            >
              <option value="">Semua Unit</option>
              {daftarUnit.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </PilihCari>
          </div>
          <select
            aria-label="Saring guru atau tendik"
            value={kelompok}
            onChange={(e) => setKelompok(e.target.value)}
            className={`${INPUT} w-40`}
          >
            <option value="">Guru & Tendik</option>
            <option value="Guru">Guru</option>
            <option value="Tendik">Tendik</option>
          </select>
          <PopoverFilter
            activeCount={jumlahFilterLanjutan}
            label="Filter Lainnya"
            title="Filter Penempatan"
            onReset={() => {
              setBagian("");
              setJabatan("");
            }}
          >
            <div>
              <label htmlFor="filter-daftar-bagian" className={LABEL}>
                Bagian
              </label>
              <PilihCari
                id="filter-daftar-bagian"
                value={bagian}
                onChange={(e) => setBagian(e.target.value)}
                className={INPUT}
              >
                <option value="">Semua Bagian</option>
                <option value="-">Tanpa bagian</option>
                {org.bagian.map((b) => (
                  <option key={b.id_bagian} value={b.id_bagian}>
                    {b.nama}
                  </option>
                ))}
              </PilihCari>
            </div>
            <div>
              <label htmlFor="filter-daftar-jabatan" className={LABEL}>
                Jabatan
              </label>
              <PilihCari
                id="filter-daftar-jabatan"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className={INPUT}
              >
                <option value="">Semua Jabatan</option>
                {org.jabatan.map((j) => (
                  <option key={j.id_jabatan} value={j.id_jabatan}>
                    {j.nama}
                  </option>
                ))}
              </PilihCari>
            </div>
          </PopoverFilter>
        </div>
      </form>

      {/* Chip Filter Aktif & Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ChipFilterAktif chips={chips} onResetAll={resetSemuaFilter} />
        <p className="ml-auto text-xs text-slate-400">
          Menampilkan{" "}
          <span className="font-semibold text-slate-200 tabular-nums">
            {terlihat.length}
          </span>{" "}
          dari <span className="tabular-nums">{org.pegawai.length}</span>{" "}
          pegawai
        </p>
      </div>

      {terlihat.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-200">
            Tidak ada pegawai yang cocok dengan filter saat ini.
          </p>
          {adaFilter ? (
            <button
              type="button"
              onClick={resetSemuaFilter}
              className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/15 px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              <Icon name="reset" className="size-3.5" />
              Reset Filter
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {/* Tabel 5 Kolom Inti (Desktop / Tablet >= md) */}
          <div className="hris-scroll hidden overflow-x-auto rounded-2xl border border-white/10 md:block">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-slate-900 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Pegawai</th>
                  <th className="px-4 py-3">Unit & Penempatan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">TMT & Masa Kerja</th>
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 bg-slate-950/30">
                {terlihat.map((p) => {
                  const kode = kodeTerbaca(p);
                  const penempatan = labelPenempatan(p);
                  const alert = alertPerPegawai.get(p.id_unik);
                  const nonaktif = p.status_aktif !== "Aktif";
                  return (
                    <tr
                      key={p.id_unik}
                      className="text-slate-200 transition hover:bg-slate-800/40"
                    >
                      {/* 1. Pegawai */}
                      <td className="px-4 py-3">
                        <div className="flex min-w-[210px] items-center gap-3">
                          <PersonnelAvatar
                            idUnik={p.id_unik}
                            nama={p.nama}
                            punyaFoto={punyaFoto.has(p.id_unik)}
                          />
                          <button
                            type="button"
                            onClick={() => onBukaRincian(p)}
                            className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-none focus-visible:underline"
                          >
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-semibold text-white">
                                {p.nama}
                              </span>
                              {nonaktif ? (
                                <span className="rounded-full border border-slate-600/60 bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                                  Nonaktif
                                </span>
                              ) : null}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-400">
                              <span>{p.kelompok}</span>
                              <span> · </span>
                              {kode ? (
                                <span className="font-mono">{kode}</span>
                              ) : (
                                <span className="italic text-slate-500">
                                  Belum ada NIP/kode
                                </span>
                              )}
                            </span>
                          </button>
                        </div>
                      </td>

                      {/* 2. Unit & Penempatan */}
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => onBukaRincian(p)}
                          className="block w-full cursor-pointer text-left"
                        >
                          {p.unit ? (
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${kelasBadgeUnit(p.unit)}`}
                            >
                              {p.unit}
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-500">
                              Belum diatur
                            </span>
                          )}
                          <span className="mt-1 block text-xs text-slate-300">
                            {penempatan || (
                              <span className="italic text-slate-500">
                                Belum diatur
                              </span>
                            )}
                          </span>
                          {!p.id_bagian && p.divisi ? (
                            <span className="mt-0.5 block text-[11px] text-amber-300">
                              Belum terhubung ke master
                            </span>
                          ) : null}
                        </button>
                      </td>

                      {/* 3. Status */}
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => onBukaRincian(p)}
                          className="block w-full cursor-pointer text-left"
                        >
                          {p.status_kepegawaian ? (
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${kelasBadgeStatus(p.status_kepegawaian)}`}
                            >
                              {p.status_kepegawaian}
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-500">
                              Belum diatur
                            </span>
                          )}
                          {alert ? (
                            <span
                              className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                alert.sisa <= 0
                                  ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                                  : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              <Icon name="alert" className="size-2.5" />
                              {labelAlertSingkat(alert)}
                            </span>
                          ) : null}
                        </button>
                      </td>

                      {/* 4. TMT & Masa Kerja */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => onBukaRincian(p)}
                          className="block w-full cursor-pointer text-left"
                        >
                          {p.tmt ? (
                            <>
                              <span className="block font-mono text-xs text-slate-200">
                                {p.tmt}
                              </span>
                              <span className="mt-0.5 block text-xs text-slate-400">
                                {masaKerja(p.tmt, hariIni)}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs italic text-slate-500">
                              Belum diatur
                            </span>
                          )}
                        </button>
                      </td>

                      {/* 5. Aksi */}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <MenuDropdown
                            triggerAriaLabel={`Aksi untuk ${p.nama}`}
                            triggerIcon="more-vertical"
                            showChevron={false}
                            triggerClassName="grid size-8 place-items-center rounded-lg border border-white/10 bg-slate-900 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                            items={menuAksi(p)}
                          />
                          <button
                            type="button"
                            aria-label={`Buka rincian ${p.nama}`}
                            onClick={() => onBukaRincian(p)}
                            className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
                          >
                            <Icon name="chevron-right" className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Card List Responsif (Mobile < md) */}
          <ul className="space-y-2.5 md:hidden">
            {terlihat.map((p) => {
              const kode = kodeTerbaca(p);
              const penempatan = labelPenempatan(p);
              const alert = alertPerPegawai.get(p.id_unik);
              const nonaktif = p.status_aktif !== "Aktif";
              return (
                <li
                  key={p.id_unik}
                  className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-3.5"
                >
                  <PersonnelAvatar
                    idUnik={p.id_unik}
                    nama={p.nama}
                    punyaFoto={punyaFoto.has(p.id_unik)}
                  />
                  <button
                    type="button"
                    onClick={() => onBukaRincian(p)}
                    className="min-w-0 flex-1 space-y-1.5 text-left"
                  >
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-white">
                        {p.nama}
                      </span>
                      {p.unit ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${kelasBadgeUnit(p.unit)}`}
                        >
                          {p.unit}
                        </span>
                      ) : null}
                      {p.status_kepegawaian ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${kelasBadgeStatus(p.status_kepegawaian)}`}
                        >
                          {p.status_kepegawaian}
                        </span>
                      ) : null}
                      {nonaktif ? (
                        <span className="rounded-full border border-slate-600/60 bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                          Nonaktif
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-slate-400">
                      {p.kelompok} ·{" "}
                      {kode ? (
                        <span className="font-mono">{kode}</span>
                      ) : (
                        <span className="italic">Belum ada NIP/kode</span>
                      )}
                    </span>
                    <span className="block text-xs text-slate-300">
                      {penempatan || "Belum diatur"}
                      {" · "}
                      {p.tmt
                        ? `${p.tmt} (${masaKerja(p.tmt, hariIni)})`
                        : "TMT belum diatur"}
                    </span>
                    {alert ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          alert.sisa <= 0
                            ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                            : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        <Icon name="alert" className="size-2.5" />
                        {labelAlertSingkat(alert)}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
