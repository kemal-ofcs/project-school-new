import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiGuru } from "@/lib/server/guru-session";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { namaTampil } from "@/lib/services/school-profile";
import {
  ambilDetailPaketGuru,
  BankSoalError,
  cekSkemaBankSoal,
  daftarMapelGuru,
} from "@/lib/services/ujian-bank-soal";
import { WorkspacePaketSoal } from "./WorkspacePaketSoal";

export default async function HalamanDetailPaketSoal({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiGuru();
  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";
  const { id } = await params;

  try {
    await cekSkemaBankSoal(client);
  } catch (error) {
    if (error instanceof SchemaNotReadyError) {
      return (
        <main className="rounded-2xl border border-border bg-card p-6 text-center">
          <h1 className="text-lg font-semibold text-foreground">
            Bank Soal Belum Tersedia
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Struktur database bank soal belum dipasang. Buka aplikasi Desktop
            atau panel admin satu kali untuk memperbarui skema database.
          </p>
        </main>
      );
    }
    throw error;
  }

  let detail: Awaited<ReturnType<typeof ambilDetailPaketGuru>>;
  let mapelList: Awaited<ReturnType<typeof daftarMapelGuru>>;
  let namaSekolah: string | undefined;
  try {
    const [detailRes, mapelRes, profilRes] = await Promise.all([
      ambilDetailPaketGuru(client, sesi.idGuru, id),
      daftarMapelGuru(client, sesi.idGuru),
      muatProfilSekolah().catch(() => null),
    ]);
    detail = detailRes;
    mapelList = mapelRes;
    namaSekolah =
      profilRes && profilRes.status === "ok"
        ? namaTampil(profilRes.data)
        : undefined;
  } catch (error) {
    if (error instanceof BankSoalError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  return (
    <main className="space-y-6">
      <WorkspacePaketSoal
        detailAwal={detail}
        mapelList={mapelList}
        modeBacaSaja={modeBacaSaja}
        namaSekolah={namaSekolah}
      />
    </main>
  );
}
