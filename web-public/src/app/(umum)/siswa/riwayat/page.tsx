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
          <h1 className="text-xl font-bold text-foreground">
            Riwayat &amp; Hasil Ujian
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Daftar ujian yang sudah Anda kumpulkan beserta status penilaiannya.
          </p>
        </div>
        <Link
          href="/siswa"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Ujian Aktif</span>
        </Link>
      </div>

      {!skemaSiap ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          Riwayat ujian belum tersedia.
        </div>
      ) : riwayat.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Belum ada ujian yang selesai dikerjakan.
        </div>
      ) : (
        <div className="space-y-3">
          {riwayat.map((item) => (
            <article
              key={item.idJadwal}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-primary/15 px-2.5 py-0.5 font-semibold text-primary">
                    {item.namaMapel}
                  </span>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                    {item.namaJenis}
                  </span>
                  {item.adalahRemedial ? (
                    <span className="rounded-full bg-purple-500/15 px-2.5 py-0.5 font-semibold text-purple-300">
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
                      className="inline-flex items-center text-xs font-semibold text-primary hover:underline"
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
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-400">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Menunggu Koreksi Uraian</span>
                  </span>
                ) : item.skorAkhir !== null ? (
                  <div className="space-y-0.5">
                    <p className="text-2xl font-bold text-foreground">
                      {item.skorAkhir}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      KKTP {item.kkm} · Maks {item.nilaiMaks}
                    </p>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Terkumpul</span>
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
