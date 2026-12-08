import type { Metadata } from "next";
import { ambilSesiSiswa } from "@/lib/server/siswa-session";
import { HeaderPortalSiswa } from "./HeaderPortalSiswa";
import { NavigasiSiswa } from "./NavigasiSiswa";
import { TombolKeluarSiswa } from "./TombolKeluarSiswa";

export const metadata: Metadata = {
  title: "Portal Ujian Siswa",
  robots: { index: false, follow: false },
};

export const revalidate = 0;

export default async function SiswaLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const sesi = await ambilSesiSiswa();

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 xl:px-10">
      {sesi ? (
        <HeaderPortalSiswa>
          <div className="mb-8 border-b border-border pb-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Portal Ujian Siswa
                </p>
                <p className="text-xl font-semibold text-foreground">
                  {sesi.namaSiswa}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {sesi.rombel || "Rombel aktif"}
                  {sesi.nis ? ` · NIPD ${sesi.nis}` : ""}
                  {sesi.unit ? ` · ${sesi.unit}` : ""}
                </p>
              </div>
              <TombolKeluarSiswa />
            </div>
            <NavigasiSiswa />
          </div>
        </HeaderPortalSiswa>
      ) : null}
      {children}
    </div>
  );
}
