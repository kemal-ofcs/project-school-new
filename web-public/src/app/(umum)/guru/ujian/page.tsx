import { headers } from "next/headers";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiGuru } from "@/lib/server/guru-session";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { muatKonteksAkademikGuru } from "@/lib/services/guru-data";
import { daftarPaketUjianGuru } from "@/lib/services/ujian-bank-soal";
import {
  cekSkemaPelaksanaanUjian,
  daftarJadwalUjianGuru,
} from "@/lib/services/ujian-jadwal";
import { DaftarJadwalUjian } from "./DaftarJadwalUjian";

export default async function HalamanJadwalUjianGuru() {
  const sesi = await wajibSesiGuru();
  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";

  try {
    await cekSkemaPelaksanaanUjian(client);
    const [konteks, paketList, jadwalAwal] = await Promise.all([
      muatKonteksAkademikGuru(client, sesi.idGuru),
      daftarPaketUjianGuru(client, sesi.idGuru),
      daftarJadwalUjianGuru(client, sesi.idGuru),
    ]);

    return (
      <main>
        <DaftarJadwalUjian
          jadwalAwal={jadwalAwal}
          paketList={paketList}
          penugasanAktif={konteks.penugasanAktif}
          jenisNilai={konteks.jenisNilai}
          modeBacaSaja={modeBacaSaja}
        />
      </main>
    );
  } catch (error) {
    if (error instanceof SchemaNotReadyError) {
      return (
        <main className="rounded-2xl border border-border bg-card p-6 text-center">
          <h1 className="text-lg font-semibold text-foreground">
            Modul Jadwal Ujian Belum Siap
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Skema database sekolah perlu diperbarui terlebih dahulu melalui
            aplikasi Desktop agar penjadwalan dan pelaksanaan ujian dapat
            digunakan.
          </p>
        </main>
      );
    }
    throw error;
  }
}
