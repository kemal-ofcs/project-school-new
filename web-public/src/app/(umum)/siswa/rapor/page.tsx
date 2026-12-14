import { ArsipRaporView } from "@/components/portal/ArsipRaporView";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiSiswa } from "@/lib/server/siswa-session";
import {
  bacaRaporTerpublikasiSiswa,
  cekIzinSiswaLihatRapor,
} from "@/lib/services/portal-rapor";

export default async function HalamanRaporSiswa() {
  const sesi = await wajibSesiSiswa();
  const db = await getReadyPublicDatabase();
  const diizinkan = await cekIzinSiswaLihatRapor(db, sesi.idSiswa);

  if (!diizinkan) {
    return (
      <main className="space-y-4">
        <header>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Arsip Semester Resmi
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Rapor Siswa
          </h1>
        </header>
        <div className="portal-card border-dashed p-6 text-sm text-muted-foreground">
          Akses melihat rapor langsung dari Portal Siswa saat ini belum
          diaktifkan oleh sekolah. Silakan lihat rapor resmi melalui Portal Wali
          Murid.
        </div>
      </main>
    );
  }

  const raporList = await bacaRaporTerpublikasiSiswa(db, sesi.idSiswa);

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Arsip Semester Resmi
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Rapor Hasil Belajar
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Arsip rapor resmi yang telah dibekukan dan dipublikasikan oleh
          sekolah.
        </p>
      </header>
      <ArsipRaporView idSiswa={sesi.idSiswa} raporList={raporList} />
    </main>
  );
}
