import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { wajibSesiSiswa } from "@/lib/server/siswa-session";
import {
  COOKIE_PERANGKAT_UJIAN,
  validasiTokenPerangkat,
} from "@/lib/server/ujian-device";
import { UjianError } from "@/lib/services/ujian-error";
import {
  cekSkemaPelaksanaanUjian,
  muatRuangUjianSiswa,
} from "@/lib/services/ujian-siswa";
import { RuangUjianSiswa } from "./RuangUjianSiswa";

export default async function HalamanRuangUjianSiswa({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiSiswa();
  const { id } = await params;
  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";
  const tokenPerangkat = validasiTokenPerangkat(
    (await cookies()).get(COOKIE_PERANGKAT_UJIAN)?.value,
  );

  try {
    await cekSkemaPelaksanaanUjian(client);
    const data = await muatRuangUjianSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
      tokenPerangkat,
    );
    return (
      <main>
        <RuangUjianSiswa
          dataAwal={data}
          modeBacaSaja={modeBacaSaja}
          namaSiswa={sesi.namaSiswa}
          nis={sesi.nis ?? sesi.nisn ?? "-"}
        />
      </main>
    );
  } catch (error) {
    if (error instanceof UjianError && error.code === "PERANGKAT_BERBEDA") {
      return (
        <main className="mx-auto max-w-lg py-8">
          <div className="rounded-2xl border border-destructive/40 bg-card p-6 text-center shadow-sm sm:p-8">
            <h1 className="text-xl font-bold text-foreground">
              Akses Ditolak — Perangkat Berbeda
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {error.message}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href={`/siswa/ujian/${id}`}
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground"
              >
                Coba Muat Ulang
              </Link>
              <Link
                href="/siswa"
                className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-5 py-2.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Kembali ke Daftar Ujian
              </Link>
            </div>
          </div>
        </main>
      );
    }
    if (error instanceof UjianError && error.status === 403) {
      redirect("/siswa");
    }
    if (error instanceof UjianError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}
