import type { Metadata } from "next";
import { ambilSesiGuru } from "@/lib/server/guru-session";
import { NavigasiGuru } from "./NavigasiGuru";
import { TombolKeluarGuru } from "./TombolKeluarGuru";

export const metadata: Metadata = {
  title: "Portal Guru",
  robots: { index: false, follow: false },
};

export const revalidate = 0;

export default async function GuruLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const sesi = await ambilSesiGuru();

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 xl:px-10">
      {sesi ? (
        <div className="mb-8 border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Portal Guru
              </p>
              <p className="text-xl font-semibold text-foreground">
                {sesi.namaGuru}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {sesi.nip ? `NIP ${sesi.nip}` : `@${sesi.username}`}
                {sesi.unit ? ` · ${sesi.unit}` : ""}
              </p>
            </div>
            <TombolKeluarGuru />
          </div>
          <NavigasiGuru />
        </div>
      ) : null}
      {children}
    </div>
  );
}
