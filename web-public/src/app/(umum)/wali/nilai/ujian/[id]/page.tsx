import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TampilanPembahasanUjian } from "@/components/ujian/TampilanPembahasanUjian";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import { bacaPembahasanUjianSiswa } from "@/lib/services/ujian-pembahasan";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";
import { PesanGagal } from "../../../PesanGagal";

export default async function HalamanPembahasanWali({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiWaliSiap();
  const { id } = await params;

  let hasil: Awaited<ReturnType<typeof bacaPembahasanUjianSiswa>>;
  try {
    const client = await getReadyPublicDatabase();
    // `idSiswa` selalu berasal dari SESI wali, tidak pernah dari URL/body.
    hasil = await bacaPembahasanUjianSiswa(client, sesi.idSiswa, id);
  } catch (error) {
    console.error("[web-public] gagal membaca pembahasan ujian wali:", error);
    return <PesanGagal konteks="Pembahasan ujian" />;
  }

  if (hasil.status === "tidak_ditemukan") {
    notFound();
  }

  if (hasil.status === "tidak_tersedia") {
    return (
      <main className="space-y-4">
        <Link
          href="/wali/nilai"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Nilai</span>
        </Link>
        <div className="rounded-lg border border-garis border-dashed p-5 text-sm text-teks-lembut">
          Pembahasan ujian belum tersedia pada sistem sekolah ini.
        </div>
      </main>
    );
  }

  if (hasil.status === "tertutup") {
    return (
      <main className="space-y-4">
        <Link
          href="/wali/nilai"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Nilai</span>
        </Link>
        <div className="rounded-xl border border-garis bg-card p-5">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <h1 className="font-semibold text-base text-foreground">
                Pembahasan Belum Dibuka
              </h1>
              <p className="text-sm text-teks-lembut">
                {hasil.namaPenilaian} ({hasil.namaMapel}) — {hasil.alasan}
              </p>
              {hasil.menungguTutup && hasil.selesaiAt ? (
                <p className="text-xs text-teks-lembut">
                  Jendela ujian berakhir pada {formatWaktuWib(hasil.selesaiAt)}.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <TampilanPembahasanUjian
        data={hasil.data}
        hrefKembali="/wali/nilai"
        labelKembali="Kembali ke Nilai"
      />
    </main>
  );
}
