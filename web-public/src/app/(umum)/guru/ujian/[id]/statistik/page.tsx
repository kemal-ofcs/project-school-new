import { notFound } from "next/navigation";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiGuru } from "@/lib/server/guru-session";
import { UjianError } from "@/lib/services/ujian-error";
import { cekSkemaPelaksanaanUjian } from "@/lib/services/ujian-jadwal";
import { muatStatistikUjianGuru } from "@/lib/services/ujian-statistik";
import { WorkspaceStatistikUjian } from "./WorkspaceStatistikUjian";

export default async function HalamanStatistikUjianGuru({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiGuru();
  const { id } = await params;
  const client = await getReadyPublicDatabase();

  try {
    await cekSkemaPelaksanaanUjian(client);
    const data = await muatStatistikUjianGuru(client, sesi.idGuru, id);
    return (
      <main>
        <WorkspaceStatistikUjian dataAwal={data} />
      </main>
    );
  } catch (error) {
    if (error instanceof UjianError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}
