import { BookOpen } from "lucide-react";
import Link from "next/link";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  bacaNilaiAnak,
  modulNilaiTersedia,
  type NilaiPerMapel,
} from "@/lib/services/wali-nilai";
import { PesanGagal } from "../PesanGagal";

/**
 * Nilai anak, dikelompokkan per mata pelajaran.
 *
 * Halaman ini punya TIGA keadaan yang wajib dibedakan, bukan dua:
 *
 *   1. Modul nilai belum ada di database sekolah ini (skema masih di bawah
 *      v28) — sekolahnya belum memperbarui aplikasinya.
 *   2. Modul ada, tetapi guru belum memasukkan nilai apa pun untuk anak ini.
 *   3. Gagal dibaca.
 *
 * Menggabungkan ketiganya menjadi satu layar kosong membuat orang tua
 * menyimpulkan anaknya tidak punya nilai sama sekali — kesimpulan yang salah
 * pada dua dari tiga keadaan itu.
 */
export default async function HalamanNilai() {
  const sesi = await wajibSesiWaliSiap();

  let tersedia = false;
  let perMapel: NilaiPerMapel[] = [];

  try {
    const client = await getReadyPublicDatabase();
    tersedia = await modulNilaiTersedia(client);
    if (tersedia) {
      // `idSiswa` dari SESI, tidak pernah dari permintaan.
      perMapel = await bacaNilaiAnak(client, sesi.idSiswa);
    }
  } catch (error) {
    console.error("[web-public] gagal membaca nilai anak:", error);
    return <PesanGagal konteks="Nilai akademik" />;
  }

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Capaian Akademik
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Nilai Mata Pelajaran
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Daftar nilai harian, tugas, dan ujian online anak yang telah
          diterbitkan guru.
        </p>
      </header>

      {!tersedia ? (
        <div className="portal-card border-dashed p-8 text-center text-sm leading-relaxed text-muted-foreground">
          Modul nilai belum tersedia pada sistem sekolah ini. Untuk sementara,
          nilai dapat dilihat pada rapor yang dibagikan sekolah.
        </div>
      ) : perMapel.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm leading-relaxed text-muted-foreground">
          Belum ada nilai yang dimasukkan guru untuk anak Anda.
        </div>
      ) : (
        <div className="space-y-5">
          {perMapel.map((mapel) => (
            <section
              key={mapel.namaMapel}
              className="portal-card overflow-hidden"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <BookOpen className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
                  <h2 className="text-base font-bold text-foreground">
                    {mapel.namaMapel}
                  </h2>
                </div>
                <span className="rounded-full bg-[var(--portal-surface)] px-2.5 py-0.5 text-xs font-semibold text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                  {mapel.item.length} penilaian
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--portal-border)] text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-3">Penilaian</th>
                      <th className="px-5 py-3">Tanggal</th>
                      <th className="px-5 py-3 text-right">Nilai</th>
                      <th className="px-5 py-3 text-right">KKM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--portal-border)]">
                    {mapel.item.map((item) => {
                      const tuntas =
                        item.skor !== null && item.skor >= item.kkm;
                      return (
                        <tr
                          className="transition-colors hover:bg-[var(--portal-subtle)]/70"
                          key={item.idPenilaian}
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">
                                {item.namaPenilaian}
                              </span>
                              <span className="rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                                {item.jenis}
                              </span>
                              {item.adalahUjianOnline ? (
                                <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-inset ring-indigo-600/20 dark:text-indigo-300">
                                  Ujian Online
                                </span>
                              ) : null}
                            </div>
                            {item.ujianPembahasan?.bisaLihatPembahasan ? (
                              <Link
                                href={`/wali/nilai/ujian/${item.ujianPembahasan.idJadwal}`}
                                className="mt-1.5 inline-flex items-center text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                              >
                                Lihat Pembahasan →
                              </Link>
                            ) : item.ujianPembahasan?.menungguTutup ? (
                              <span className="mt-1 block text-[11px] text-muted-foreground">
                                Pembahasan dibuka setelah ujian ditutup
                              </span>
                            ) : null}
                            {item.keterangan ? (
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {item.keterangan}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-muted-foreground">
                            {item.tanggal}
                          </td>
                          <td className="px-5 py-3.5 text-right font-medium tabular-nums">
                            {/* `null` = belum dinilai. Menampilkan "0" di layar
                                orang tua adalah kesalahan yang paling mahal di
                                modul ini: anak yang gurunya belum selesai
                                menilai akan tampak gagal. */}
                            {item.ujianDisembunyikan ? (
                              <span className="text-xs text-muted-foreground">
                                Disembunyikan guru
                              </span>
                            ) : item.skor === null ? (
                              <span className="text-xs text-muted-foreground">
                                Belum dinilai
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-baseline gap-0.5 rounded-lg px-2.5 py-1 text-sm font-bold ring-1 ring-inset ${
                                  tuntas
                                    ? "bg-emerald-500/12 text-emerald-800 ring-emerald-600/20 dark:text-emerald-300"
                                    : "bg-amber-500/12 text-amber-800 ring-amber-600/20 dark:text-amber-300"
                                }`}
                              >
                                <span>{item.skor}</span>
                                <span className="text-[11px] font-medium opacity-75">
                                  /{item.nilaiMaks}
                                </span>
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right text-xs font-medium text-muted-foreground tabular-nums">
                            {item.kkm}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <p className="text-xs leading-relaxed text-muted-foreground">
            KKM yang ditampilkan adalah nilai yang berlaku saat penilaian itu
            dibuat. Nilai akhir dan rapor diterbitkan sekolah secara terpisah.
          </p>
        </div>
      )}
    </main>
  );
}
