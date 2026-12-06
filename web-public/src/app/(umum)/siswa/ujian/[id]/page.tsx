import { notFound, redirect } from "next/navigation";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiSiswa } from "@/lib/server/siswa-session";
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

  try {
    await cekSkemaPelaksanaanUjian(client);
    const data = await muatRuangUjianSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
    );
    return (
      <main>
        <RuangUjianSiswa dataAwal={data} />
      </main>
    );
  } catch (error) {
    if (error instanceof UjianError && error.status === 403) {
      redirect("/siswa");
    }
    if (error instanceof UjianError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}
