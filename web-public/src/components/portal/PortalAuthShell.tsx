import {
  ArrowLeft,
  BookOpenCheck,
  GraduationCap,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { PeranPortal } from "./PortalShell";

const META_PERAN: Record<
  PeranPortal,
  {
    labelPendek: string;
    aksenStrip: string;
    ikonWadah: string;
    pillAktif: string;
    aura: string;
  }
> = {
  guru: {
    labelPendek: "Guru",
    aksenStrip: "from-blue-600 via-indigo-600 to-blue-700",
    ikonWadah:
      "bg-blue-500/12 text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-600/15",
    pillAktif:
      "bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:bg-blue-500",
    aura: "from-blue-500/10 via-indigo-500/5 to-transparent",
  },
  siswa: {
    labelPendek: "Siswa",
    aksenStrip: "from-teal-600 via-emerald-600 to-teal-700",
    ikonWadah:
      "bg-teal-500/12 text-teal-800 dark:text-teal-300 ring-1 ring-inset ring-teal-600/15",
    pillAktif:
      "bg-teal-600 text-white shadow-sm shadow-teal-600/20 dark:bg-teal-500 dark:text-slate-950",
    aura: "from-teal-500/10 via-emerald-500/5 to-transparent",
  },
  wali: {
    labelPendek: "Wali Murid",
    aksenStrip: "from-indigo-600 via-indigo-500 to-amber-500",
    ikonWadah:
      "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 ring-1 ring-inset ring-indigo-600/15",
    pillAktif:
      "bg-indigo-600 text-white shadow-sm shadow-indigo-600/20 dark:bg-indigo-500",
    aura: "from-indigo-500/10 via-amber-500/5 to-transparent",
  },
};

const TAUTAN_PORTAL: { peran: PeranPortal; href: string; label: string }[] = [
  { peran: "guru", href: "/guru", label: "Guru" },
  { peran: "siswa", href: "/siswa", label: "Siswa" },
  { peran: "wali", href: "/wali", label: "Wali Murid" },
];

export function PortalAuthShell({
  peran,
  judul,
  deskripsi,
  namaSekolah,
  logoUrl,
  children,
}: {
  peran: PeranPortal;
  judul: string;
  deskripsi: string;
  namaSekolah: string;
  logoUrl?: string | null;
  children: React.ReactNode;
}) {
  const meta = META_PERAN[peran];
  const IkonPeran =
    peran === "guru" ? BookOpenCheck : peran === "siswa" ? ShieldCheck : Users;

  return (
    <div className="portal-canvas relative flex min-h-dvh w-full flex-col overflow-hidden">
      {/* Latar gradien sangat halus untuk kedalaman visual tanpa mengganggu fokus */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b ${meta.aura}`}
      />

      {/* Bar Atas Ringkas */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)]/90 px-3.5 py-2 text-xs font-semibold text-foreground shadow-xs backdrop-blur-sm transition hover:bg-[var(--portal-subtle)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Beranda Sekolah</span>
        </Link>

        <ThemeToggle className="h-10 w-10 rounded-xl border-[var(--portal-border)] bg-[var(--portal-surface)]/90 shadow-xs" />
      </header>

      {/* Kartu Login Terpusat */}
      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pt-2 pb-12 sm:px-6">
        {/* Identitas Sekolah */}
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="flex items-center gap-2.5">
            {logoUrl ? (
              // biome-ignore lint/performance/noImgElement: dynamic logo URL from school profile
              <img
                src={logoUrl}
                alt={namaSekolah}
                className="h-9 w-9 rounded-xl object-contain bg-[var(--portal-surface)] p-1 shadow-xs ring-1 ring-[var(--portal-border)]"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <GraduationCap className="h-5 w-5" />
              </div>
            )}
            <span className="text-base font-bold tracking-tight text-foreground">
              {namaSekolah}
            </span>
          </div>

          {/* Pemilih Cepat Portal */}
          <nav
            aria-label="Pilih portal masuk"
            className="portal-tab-strip mt-4 inline-flex items-center gap-1"
          >
            {TAUTAN_PORTAL.map((item) => {
              const aktif = item.peran === peran;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={aktif ? "page" : undefined}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    aktif
                      ? meta.pillAktif
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Kartu Utama */}
        <div className="portal-card overflow-hidden">
          <div
            aria-hidden="true"
            className={`h-1.5 w-full bg-gradient-to-r ${meta.aksenStrip}`}
          />
          <div className="p-6 sm:p-8">
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${meta.ikonWadah}`}
              >
                <IkonPeran className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-foreground">
                  {judul}
                </h1>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {deskripsi}
                </p>
              </div>
            </div>

            <div className="mt-6">{children}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
