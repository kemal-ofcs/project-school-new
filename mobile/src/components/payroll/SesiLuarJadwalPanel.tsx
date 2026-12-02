"use client";

import { useEffect, useState } from "react";
import { daftarSesiLuarJadwal } from "@/lib/gateways/sesi-luar-jadwal";
import type { SesiLuarJadwal } from "@/lib/validations/cakupan-guru";

/**
 * Sesi mengajar berhonor yang tidak cocok dengan jadwal guru dan bukan tugas
 * pengganti tercatat (temuan T-32). Sengaja tidak menolak apa pun: pengganti
 * dadakan dan kelas gabungan sah. Gunanya supaya penyetuju gaji melihatnya
 * sebelum membuat batch payroll.
 */
const alasan = (sesi: SesiLuarJadwal) =>
  [
    sesi.luar_jadwal ? "Di luar jadwal" : null,
    sesi.hari_libur ? "Hari libur" : null,
    sesi.tanpa_scan_masuk ? "Tanpa scan masuk" : null,
  ]
    .filter(Boolean)
    .join(", ");

export function SesiLuarJadwalPanel({
  periodStart,
  periodEnd,
}: {
  periodStart: string;
  periodEnd: string;
}) {
  const [daftar, setDaftar] = useState<SesiLuarJadwal[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let aktif = true;
    setDaftar(null);
    setError(null);
    daftarSesiLuarJadwal(periodStart, periodEnd)
      .then((hasil) => {
        if (aktif) setDaftar(hasil);
      })
      .catch((caught) => {
        if (aktif) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Daftar sesi di luar jadwal tidak dapat dimuat.",
          );
        }
      });
    return () => {
      aktif = false;
    };
  }, [periodStart, periodEnd]);

  return (
    <section className="app-panel rounded-3xl p-5 sm:p-7">
      <h2 className="text-base font-black text-white">
        Sesi mengajar perlu ditinjau
      </h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
        Sesi berjurnal yang ikut dihitung honor JP, tetapi di luar jadwal guru
        itu dan bukan tugas pengganti, jatuh pada hari libur, atau gurunya tidak
        punya scan masuk hari itu. Periksa sebelum membuat batch payroll.
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-bold text-rose-200"
        >
          {error}
        </p>
      ) : daftar === null ? (
        <p className="mt-4 text-xs text-slate-400">Memeriksa jadwal…</p>
      ) : daftar.length === 0 ? (
        <p className="mt-4 text-xs text-slate-400">
          Tidak ada sesi berhonor yang perlu ditinjau pada periode ini.
        </p>
      ) : (
        <>
          <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-bold text-amber-200">
            {daftar.length} sesi perlu diperiksa
            {daftar.length >= 1000
              ? " (hanya 1.000 pertama yang ditampilkan)"
              : ""}
            .
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-slate-400">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-bold">
                    Tanggal
                  </th>
                  <th scope="col" className="py-2 pr-3 font-bold">
                    Jam ke
                  </th>
                  <th scope="col" className="py-2 pr-3 font-bold">
                    Guru
                  </th>
                  <th scope="col" className="py-2 pr-3 font-bold">
                    Rombel
                  </th>
                  <th scope="col" className="py-2 pr-3 font-bold">
                    Mapel
                  </th>
                  <th scope="col" className="py-2 font-bold">
                    Alasan
                  </th>
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {daftar.map((sesi) => (
                  <tr
                    key={sesi.id_presensi_mapel}
                    className="border-t border-white/10"
                  >
                    <td className="py-2 pr-3 font-mono">{sesi.tanggal}</td>
                    <td className="py-2 pr-3">{sesi.jam_ke}</td>
                    <td className="py-2 pr-3">{sesi.nama_guru}</td>
                    <td className="py-2 pr-3">{sesi.nama_rombel}</td>
                    <td className="py-2 pr-3">{sesi.nama_mapel}</td>
                    <td className="py-2">{alasan(sesi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
