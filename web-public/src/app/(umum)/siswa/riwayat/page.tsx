import { ArrowLeft, CheckCircle2, Clock } from "lucide-react";
import Link from "next/link";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { wajibSesiSiswa } from "@/lib/server/siswa-session";
import {
  cekSkemaPelaksanaanUjian,
  daftarRiwayatUjianSiswa,
  type RiwayatUjianSiswaItem,
} from "@/lib/services/ujian-siswa";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

export default async function HalamanRiwayatUjianSiswa() {
  const sesi = await wajibSesiSiswa();
  const client = await getReadyPublicDatabase();

  let riwayat: RiwayatUjianSiswaItem[] = [];
  let skemaSiap = true;
  try {
    await cekSkemaPelaksanaanUjian(client);
    riwayat = await daftarRiwayatUjianSiswa(client, sesi.idSiswa);
  } catch (error) {
    if (error instanceof SchemaNotReadyError) {
      skemaSiap = false;
    } else {
      throw error;
    }
  }

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Riwayat &amp; Hasil Ujian
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Daftar ujian yang sudah Anda kumpulkan beserta status penilaiannya.
          </p>
        </div>
        <Link
          href="/siswa"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-4 py-2 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--portal-subtle)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Ujian Aktif</span>
        </Link>
      </div>

      {!skemaSiap ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Riwayat ujian belum tersedia.
        </div>
      ) : riwayat.length === 0 ? (
        <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada ujian yang selesai dikerjakan.
        </div>
      ) : (
        <div className="space-y-3">
          {riwayat.map((item) => {
            const tuntas =
              item.skorAkhir !== null && item.skorAkhir >= item.kkm;
            return (
              <article
                key={item.idJadwal}
                className="portal-card-interactive flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-teal-500/12 px-2.5 py-0.5 font-semibold text-teal-800 ring-1 ring-inset ring-teal-600/20 dark:text-teal-300">
                      {item.namaMapel}
                    </span>
                    <span className="rounded-md bg-[var(--portal-subtle)] px-2 py-0.5 font-medium text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                      {item.namaJenis}
                    </span>
                    {item.adalahRemedial ? (
                      <span className="rounded-full bg-purple-500/12 px-2.5 py-0.5 font-semibold text-purple-800 ring-1 ring-inset ring-purple-600/20 dark:text-purple-300">
                        Remedial
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-base font-bold text-foreground">
                    {item.namaPenilaian}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Dikumpulkan:{" "}
                    {item.kumpulAt ? formatWaktuWib(item.kumpulAt) : "-"}
                  </p>
                  {item.bisaLihatPembahasan ? (
                    <div className="pt-1">
                      <Link
                        href={`/siswa/ujian/${item.idJadwal}/pembahasan`}
                        className="inline-flex items-center text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                      >
                        Lihat Pembahasan →
                      </Link>
                    </div>
                  ) : item.pembahasanMenungguTutup ? (
                    <p className="pt-0.5 text-[11px] text-muted-foreground">
                      Pembahasan dibuka setelah ujian ditutup
                    </p>
                  ) : null}
                </div>

                <div className="text-right">
                  {item.statusKoreksi === "Menunggu_Uraian" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/12 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:text-amber-300">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Menunggu Koreksi Uraian</span>
                    </span>
                  ) : item.skorAkhir !== null ? (
                    <div className="space-y-1">
                      <p
                        className={`inline-flex min-w-16 items-center justify-center rounded-xl px-3.5 py-1.5 text-2xl font-bold tabular-nums ring-1 ring-inset ${
                          tuntas
                            ? "bg-emerald-500/12 text-emerald-800 ring-emerald-600/20 dark:text-emerald-300"
                            : "bg-amber-500/12 text-amber-800 ring-amber-600/20 dark:text-amber-300"
                        }`}
                      >
                        {item.skorAkhir}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        KKTP {item.kkm} · Maks {item.nilaiMaks}
                      </p>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--portal-subtle)] px-3 py-1.5 text-xs font-semibold text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Terkumpul</span>
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
