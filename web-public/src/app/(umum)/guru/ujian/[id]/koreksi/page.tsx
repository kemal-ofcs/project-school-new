import { notFound } from "next/navigation";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiGuru } from "@/lib/server/guru-session";
import { UjianError } from "@/lib/services/ujian-error";
import {
  cekSkemaPelaksanaanUjian,
  muatWorkspaceKoreksiGuru,
} from "@/lib/services/ujian-jadwal";
import { WorkspaceKoreksiUjian } from "./WorkspaceKoreksiUjian";

export default async function HalamanKoreksiUjianGuru({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const sesi = await wajibSesiGuru();
  const { id } = await params;
  const client = await getReadyPublicDatabase();

  try {
    await cekSkemaPelaksanaanUjian(client);
    const data = await muatWorkspaceKoreksiGuru(client, sesi.idGuru, id);
    return (
      <main>
        <WorkspaceKoreksiUjian dataAwal={data} />
      </main>
    );
  } catch (error) {
    if (error instanceof UjianError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}
