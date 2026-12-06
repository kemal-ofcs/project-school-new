import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TampilanPembahasanUjian } from "@/components/ujian/TampilanPembahasanUjian";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiSiswa } from "@/lib/server/siswa-session";
import { bacaPembahasanUjianSiswa } from "@/lib/services/ujian-pembahasan";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

export default async function HalamanPembahasanSiswa({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiSiswa();
  const { id } = await params;
  const client = await getReadyPublicDatabase();

  const hasil = await bacaPembahasanUjianSiswa(client, sesi.idSiswa, id);

  if (hasil.status === "tidak_ditemukan") {
    notFound();
  }

  if (hasil.status === "tidak_tersedia") {
    return (
      <main className="space-y-4">
        <Link
          href="/siswa/riwayat"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Riwayat Ujian</span>
        </Link>
        <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
          Pembahasan ujian belum tersedia pada sistem sekolah ini.
        </div>
      </main>
    );
  }

  if (hasil.status === "tertutup") {
    return (
      <main className="space-y-4">
        <Link
          href="/siswa/riwayat"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Riwayat Ujian</span>
        </Link>
        <div className="rounded-2xl border border-border bg-card p-6">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-foreground">
                Pembahasan Belum Dibuka
              </h1>
              <p className="text-sm text-muted-foreground">
                {hasil.namaPenilaian} ({hasil.namaMapel}) — {hasil.alasan}
              </p>
              {hasil.menungguTutup && hasil.selesaiAt ? (
                <p className="text-xs text-muted-foreground">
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
        hrefKembali="/siswa/riwayat"
        labelKembali="Kembali ke Riwayat Ujian"
      />
    </main>
  );
}
