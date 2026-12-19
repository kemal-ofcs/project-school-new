"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import type { ItemPengingat } from "@/lib/validations/hr-pengingat";
import type { PegawaiKepegawaian } from "@/lib/validations/hris";
import {
  type FilterStatusKpi,
  prioritasPengingat,
  ringkasanItemPengingat,
  ringkasKpiPegawai,
  type TabKepegawaian,
} from "./navigasiKepegawaian";

interface RingkasanKepegawaianProps {
  pegawai: readonly PegawaiKepegawaian[];
  jumlahUnit: number;
  jumlahBagianAktif: number;
  filterStatusAktif: FilterStatusKpi;
  tabAktif: TabKepegawaian;
  onPilihFilterKpi: (status: FilterStatusKpi) => void;
  bolehPengingat: boolean;
  pengingatItems: readonly ItemPengingat[];
  pengingatLuring: boolean;
  pengingatMemuat: boolean;
  onTindakLanjut: (tab: TabKepegawaian, cariAwal?: string) => void;
}

export function RingkasanKepegawaian({
  pegawai,
  jumlahUnit,
  jumlahBagianAktif,
  filterStatusAktif,
  tabAktif,
  onPilihFilterKpi,
  bolehPengingat,
  pengingatItems,
  pengingatLuring,
  pengingatMemuat,
  onTindakLanjut,
}: RingkasanKepegawaianProps) {
  const [bukaSemua, setBukaSemua] = useState(false);

  const kpi = useMemo(() => ringkasKpiPegawai(pegawai), [pegawai]);
  const kelompok = useMemo(
    () => prioritasPengingat(pengingatItems),
    [pengingatItems],
  );
  const utama = kelompok[0] ?? null;

  const persen = (nilai: number) =>
    kpi.totalAktif > 0 ? Math.round((nilai / kpi.totalAktif) * 100) : 0;

  const aktifTotal = tabAktif === "daftar" && filterStatusAktif === "";
  const aktifTetap = tabAktif === "daftar" && filterStatusAktif === "tetap";
  const aktifKontrak = tabAktif === "daftar" && filterStatusAktif === "kontrak";

  return (
    <>
      <section
        aria-label="Ringkasan kepegawaian"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* 1. Total Pegawai */}
        <button
          type="button"
          data-tone="sky"
          aria-pressed={aktifTotal}
          onClick={() => onPilihFilterKpi("")}
          className={`stat-card flex flex-col justify-between gap-2 rounded-2xl p-4 text-left ${
            aktifTotal ? "hris-kpi-active" : ""
          }`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
              Total Pegawai
            </span>
            <Icon name="users" className="stat-card-icon size-4 shrink-0" />
          </div>
          <div>
            <p className="stat-card-value text-2xl font-black tabular-nums">
              {kpi.totalAktif}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              {kpi.guruAktif} Guru · {kpi.tendikAktif} Tendik
              {kpi.nonaktif > 0 ? ` · ${kpi.nonaktif} nonaktif` : ""}
            </p>
          </div>
        </button>

        {/* 2. Pegawai Tetap */}
        <button
          type="button"
          data-tone="emerald"
          aria-pressed={aktifTetap}
          onClick={() =>
            onPilihFilterKpi(filterStatusAktif === "tetap" ? "" : "tetap")
          }
          className={`stat-card flex flex-col justify-between gap-2 rounded-2xl p-4 text-left ${
            aktifTetap ? "hris-kpi-active" : ""
          }`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
              Tetap
            </span>
            <Icon name="check" className="stat-card-icon size-4 shrink-0" />
          </div>
          <div>
            <p className="stat-card-value text-2xl font-black tabular-nums">
              {kpi.tetapAktif}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              GTY, PTY, PNS, PPPK · {persen(kpi.tetapAktif)}%
            </p>
          </div>
        </button>

        {/* 3. Kontrak & Honorer */}
        <button
          type="button"
          data-tone="amber"
          aria-pressed={aktifKontrak}
          onClick={() =>
            onPilihFilterKpi(filterStatusAktif === "kontrak" ? "" : "kontrak")
          }
          className={`stat-card flex flex-col justify-between gap-2 rounded-2xl p-4 text-left ${
            aktifKontrak ? "hris-kpi-active" : ""
          }`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
              Kontrak & Honorer
            </span>
            <Icon name="clock" className="stat-card-icon size-4 shrink-0" />
          </div>
          <div>
            <p className="stat-card-value text-2xl font-black tabular-nums">
              {kpi.kontrakAktif}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              GTT, PTT, Honorer · {persen(kpi.kontrakAktif)}%
            </p>
          </div>
        </button>

        {/* 4. Actionable Alert / Fallback simetris */}
        {!bolehPengingat ? (
          <div
            data-tone="clean"
            className="stat-card flex flex-col justify-between gap-2 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                Unit & Bagian
              </span>
              <Icon name="box" className="stat-card-icon size-4 shrink-0" />
            </div>
            <div>
              <p className="stat-card-value text-2xl font-black tabular-nums">
                {jumlahUnit} Unit
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {jumlahBagianAktif} bagian aktif
              </p>
            </div>
          </div>
        ) : pengingatLuring ? (
          <div
            data-tone="clean"
            className="stat-card flex flex-col justify-between gap-2 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                Perlu Perhatian
              </span>
              <Icon
                name="wifi-off"
                className="stat-card-icon size-4 shrink-0"
              />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-200">
                Pengingat butuh koneksi
              </p>
              <Link
                href="/jam-kosong"
                className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:underline"
              >
                Buka Jam Kosong →
              </Link>
            </div>
          </div>
        ) : pengingatMemuat && kelompok.length === 0 ? (
          <div
            data-tone="clean"
            className="stat-card flex flex-col justify-between gap-2 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                Perlu Perhatian
              </span>
              <Icon
                name="refresh"
                className="stat-card-icon size-4 shrink-0 animate-spin"
              />
            </div>
            <p className="text-sm text-slate-400">Memeriksa pengingat…</p>
          </div>
        ) : !utama ? (
          <div
            data-tone="emerald"
            className="stat-card flex flex-col justify-between gap-2 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                Perlu Perhatian
              </span>
              <Icon name="check" className="stat-card-icon size-4 shrink-0" />
            </div>
            <div>
              <p className="stat-card-value text-xl font-black">Aman</p>
              <p className="mt-0.5 text-xs text-slate-400">
                Semua kontrak & administrasi aman
              </p>
            </div>
          </div>
        ) : (
          <div
            data-tone={utama.nada}
            className="stat-card flex flex-col justify-between gap-2 rounded-2xl p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="stat-card-label text-xs font-bold leading-snug">
                {utama.label}
              </span>
              <Icon
                name={utama.ikon}
                className="stat-card-icon size-4 shrink-0"
              />
            </div>
            <div className="space-y-1">
              <p className="stat-card-value text-lg font-black tabular-nums">
                {utama.daftar.length} tindak lanjut
              </p>
              <p className="truncate text-xs text-slate-400">
                {ringkasanItemPengingat(utama.daftar[0])}
                {utama.daftar.length > 1
                  ? ` (+${utama.daftar.length - 1} lainnya)`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
              {"href" in utama.tujuan ? (
                <Link
                  href={utama.tujuan.href}
                  className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:underline"
                >
                  Tindak Lanjuti →
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!("tab" in utama.tujuan)) return;
                    const cari =
                      utama.daftar.length === 1 ? utama.daftar[0].nama : "";
                    onTindakLanjut(utama.tujuan.tab, cari);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:underline"
                >
                  Tindak Lanjuti →
                </button>
              )}
              {kelompok.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setBukaSemua(true)}
                  className="text-xs font-semibold text-slate-300 underline decoration-white/25 underline-offset-2 hover:text-white"
                >
                  Lihat semua ({kelompok.length})
                </button>
              ) : null}
            </div>
          </div>
        )}
      </section>

      {bukaSemua ? (
        <Modal
          title="Semua Tindak Lanjut Kepegawaian"
          subtitle={`${pengingatItems.length} item perlu ditindaklanjuti dalam ${kelompok.length} kategori`}
          onClose={() => setBukaSemua(false)}
          hideFooter
          maxWidth="max-w-2xl"
        >
          <div className="space-y-3">
            {kelompok.map((k) => (
              <div
                key={k.kejadian}
                data-tone={k.nada}
                className="stat-card space-y-2.5 rounded-2xl p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon
                      name={k.ikon}
                      className="stat-card-icon size-4 shrink-0"
                    />
                    <h4 className="stat-card-label text-sm font-bold">
                      {k.label}
                    </h4>
                  </div>
                  <span className="stat-card-value text-xs font-bold tabular-nums">
                    {k.daftar.length} item
                  </span>
                </div>
                <ul className="space-y-1">
                  {k.daftar.slice(0, 6).map((item, idx) => (
                    <li key={`${item.kunci || item.id_karyawan}-${idx}`}>
                      {"href" in k.tujuan ? (
                        <Link
                          href={k.tujuan.href}
                          onClick={() => setBukaSemua(false)}
                          className="block rounded-lg px-2 py-1 text-xs text-slate-300 transition hover:bg-white/5 hover:text-white"
                        >
                          {ringkasanItemPengingat(item)}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setBukaSemua(false);
                            if ("tab" in k.tujuan) {
                              onTindakLanjut(k.tujuan.tab, item.nama);
                            }
                          }}
                          className="block w-full rounded-lg px-2 py-1 text-left text-xs text-slate-300 transition hover:bg-white/5 hover:text-white"
                        >
                          {ringkasanItemPengingat(item)}
                        </button>
                      )}
                    </li>
                  ))}
                  {k.daftar.length > 6 ? (
                    <li className="px-2 pt-0.5 text-[11px] text-slate-400">
                      dan {k.daftar.length - 6} item lainnya
                    </li>
                  ) : null}
                </ul>
                <div>
                  {"href" in k.tujuan ? (
                    <Link
                      href={k.tujuan.href}
                      onClick={() => setBukaSemua(false)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:underline"
                    >
                      Buka {k.label} →
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setBukaSemua(false);
                        if ("tab" in k.tujuan) onTindakLanjut(k.tujuan.tab);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-sky-400 hover:underline"
                    >
                      Buka {k.label} →
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
