import { headers } from "next/headers";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiGuru } from "@/lib/server/guru-session";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import {
  cekSkemaBankSoal,
  daftarMapelGuru,
  daftarPaketUjianGuru,
} from "@/lib/services/ujian-bank-soal";
import { DaftarPaketSoal } from "./DaftarPaketSoal";

export default async function HalamanBankSoalGuru() {
  const sesi = await wajibSesiGuru();
  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";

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

  const [mapelList, paketList] = await Promise.all([
    daftarMapelGuru(client, sesi.idGuru),
    daftarPaketUjianGuru(client, sesi.idGuru, { sertakanArsip: true }),
  ]);

  return (
    <main className="space-y-6">
      <DaftarPaketSoal
        mapelList={mapelList}
        paketAwal={paketList}
        modeBacaSaja={modeBacaSaja}
      />
    </main>
  );
}
