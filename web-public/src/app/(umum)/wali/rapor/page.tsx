import { ArsipRaporView } from "@/components/portal/ArsipRaporView";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import { bacaRaporTerpublikasiSiswa } from "@/lib/services/portal-rapor";
import { bacaLeger } from "@/lib/services/wali-data";
import { PesanGagal } from "../PesanGagal";

export default async function HalamanRapor() {
  const sesi = await wajibSesiWaliSiap();

  let baris: Awaited<ReturnType<typeof bacaLeger>>;
  let raporList: Awaited<ReturnType<typeof bacaRaporTerpublikasiSiswa>>;
  try {
    const db = await getReadyPublicDatabase();
    [baris, raporList] = await Promise.all([
      bacaLeger(db, sesi.idSiswa),
      bacaRaporTerpublikasiSiswa(db, sesi.idSiswa),
    ]);
  } catch (error) {
    console.error("[web-public] gagal membaca arsip rapor:", error);
    return <PesanGagal konteks="Arsip rapor resmi" />;
  }

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Arsip Semester Resmi
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Arsip Rapor Resmi
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Rapor resmi yang telah dibekukan dan dipublikasikan sekolah, beserta
          arsip rekap kehadiran rapor.
        </p>
      </header>

      <ArsipRaporView
        idSiswa={sesi.idSiswa}
        legerFallback={baris}
        raporList={raporList}
      />
    </main>
  );
}
