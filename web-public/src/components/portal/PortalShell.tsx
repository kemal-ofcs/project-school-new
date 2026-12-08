"use client";

import {
  ArrowLeft,
  Award,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HeartHandshake,
  History,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { adalahHalamanRuangUjianSiswa } from "@/lib/ujian/rute-fokus-ujian";

export type PeranPortal = "guru" | "siswa" | "wali";

export type IkonPortal =
  | "beranda"
  | "bank-soal"
  | "ujian"
  | "riwayat"
  | "kehadiran"
  | "presensi"
  | "rapor"
  | "nilai"
  | "bk"
  | "tagihan"
  | "profil";

export interface ItemMenuPortal {
  href: string;
  label: string;
  labelSingkat?: string;
  ikon: IkonPortal;
  cocokPersis?: boolean;
}

const PETA_IKON = {
  beranda: LayoutDashboard,
  "bank-soal": FileText,
  ujian: CalendarClock,
  riwayat: History,
  kehadiran: CalendarCheck,
  presensi: BookOpen,
  rapor: FileSpreadsheet,
  nilai: Award,
  bk: HeartHandshake,
  tagihan: Receipt,
  profil: User,
} as const;

const TEMA_PERAN: Record<
  PeranPortal,
  {
    lencana: string;
    avatar: string;
    menuAktif: string;
    ikonAktif: string;
    indikator: string;
    mobileAktif: string;
  }
> = {
  guru: {
    lencana:
      "bg-blue-500/12 text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-600/15 dark:ring-blue-400/20",
    avatar:
      "bg-gradient-to-br from-blue-700 to-indigo-700 text-white shadow-sm shadow-blue-700/25",
    menuAktif:
      "bg-blue-600/10 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200 font-semibold",
    ikonAktif: "text-blue-700 dark:text-blue-300",
    indikator: "bg-blue-700 dark:bg-blue-400",
    mobileAktif: "text-blue-700 dark:text-blue-300",
  },
  siswa: {
    lencana:
      "bg-teal-500/12 text-teal-800 dark:text-teal-300 ring-1 ring-inset ring-teal-600/15 dark:ring-teal-400/20",
    avatar:
      "bg-gradient-to-br from-teal-600 to-emerald-700 text-white shadow-sm shadow-teal-700/25",
    menuAktif:
      "bg-teal-600/10 text-teal-900 dark:bg-teal-500/15 dark:text-teal-200 font-semibold",
    ikonAktif: "text-teal-700 dark:text-teal-300",
    indikator: "bg-teal-600 dark:bg-teal-400",
    mobileAktif: "text-teal-700 dark:text-teal-300",
  },
  wali: {
    lencana:
      "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 ring-1 ring-inset ring-indigo-600/15 dark:ring-indigo-400/20",
    avatar:
      "bg-gradient-to-br from-indigo-600 to-amber-600 text-white shadow-sm shadow-indigo-600/25",
    menuAktif:
      "bg-indigo-600/10 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200 font-semibold",
    ikonAktif: "text-indigo-700 dark:text-indigo-300",
    indikator: "bg-indigo-600 dark:bg-indigo-400",
    mobileAktif: "text-indigo-700 dark:text-indigo-300",
  },
};

function ambilInisial(nama: string): string {
  const bagian = nama
    .trim()
    .split(/\s+/)
    .filter((b) => b.length > 0);
  if (bagian.length === 0) return "?";
  if (bagian.length === 1) return bagian[0].slice(0, 2).toUpperCase();
  return `${bagian[0][0]}${bagian[bagian.length - 1][0]}`.toUpperCase();
}

function menuSedangAktif(pathname: string, item: ItemMenuPortal): boolean {
  if (item.cocokPersis) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

const KUNCI_SIDEBAR_TERSEMBUNYI = "portal_sidebar_tersembunyi";

export function PortalShell({
  peran,
  judulPortal,
  namaSekolah,
  logoUrl,
  namaPengguna,
  subjudulPengguna,
  menu,
  tombolKeluar,
  cekFokusUjianSiswa = false,
  children,
}: {
  peran: PeranPortal;
  judulPortal: string;
  namaSekolah: string;
  logoUrl?: string | null;
  namaPengguna: string;
  subjudulPengguna?: string;
  menu: ItemMenuPortal[];
  tombolKeluar: React.ReactNode;
  cekFokusUjianSiswa?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const [drawerTerbuka, setDrawerTerbuka] = useState(false);
  const [sidebarTersembunyi, setSidebarTersembunyi] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(KUNCI_SIDEBAR_TERSEMBUNYI) === "1") {
        setSidebarTersembunyi(true);
      }
    } catch {
      // Abaikan bila localStorage tidak tersedia.
    }
  }, []);

  function ubahSidebarDesktop(sembunyi: boolean) {
    setSidebarTersembunyi(sembunyi);
    try {
      window.localStorage.setItem(
        KUNCI_SIDEBAR_TERSEMBUNYI,
        sembunyi ? "1" : "0",
      );
    } catch {
      // Abaikan bila localStorage tidak tersedia.
    }
  }

  if (cekFokusUjianSiswa && adalahHalamanRuangUjianSiswa(pathname)) {
    return (
      <div className="portal-canvas min-h-dvh w-full">
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          {children}
        </div>
      </div>
    );
  }

  const tema = TEMA_PERAN[peran];
  const inisial = ambilInisial(namaPengguna);
  const perluTombolLainnya = menu.length > 4;
  const menuBawah = perluTombolLainnya ? menu.slice(0, 4) : menu;

  const isiSidebar = (
    tutupSetelahKlik: boolean,
    tampilTombolSembunyi: boolean,
  ) => (
    <div className="flex h-full flex-col">
      {/* Identitas Sekolah & Peran */}
      <div className="flex items-start justify-between gap-2 px-4 pt-5 pb-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {logoUrl ? (
            // biome-ignore lint/performance/noImgElement: dynamic logo URL from school profile
            <img
              src={logoUrl}
              alt={namaSekolah}
              className="h-9 w-9 shrink-0 rounded-xl bg-[var(--portal-subtle)] object-contain p-1 ring-1 ring-[var(--portal-border)]"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <GraduationCap className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold tracking-tight text-foreground">
              {namaSekolah}
            </p>
            <span
              className={`mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${tema.lencana}`}
            >
              {judulPortal}
            </span>
          </div>
        </div>
        {tampilTombolSembunyi ? (
          <button
            type="button"
            onClick={() => ubahSidebarDesktop(true)}
            aria-label="Sembunyikan sidebar"
            title="Sembunyikan sidebar"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-[var(--portal-subtle)] hover:text-foreground"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Daftar Menu Navigasi */}
      <nav
        aria-label={`Navigasi ${judulPortal}`}
        className="flex-1 overflow-y-auto px-3 py-2"
      >
        <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
          Menu Utama
        </p>
        <ul className="space-y-1">
          {menu.map((item) => {
            const aktif = menuSedangAktif(pathname, item);
            const Ikon = PETA_IKON[item.ikon] ?? ClipboardList;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => {
                    if (tutupSetelahKlik) setDrawerTerbuka(false);
                  }}
                  aria-current={aktif ? "page" : undefined}
                  className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                    aktif
                      ? tema.menuAktif
                      : "font-medium text-muted-foreground hover:bg-[var(--portal-subtle)] hover:text-foreground"
                  }`}
                >
                  {aktif ? (
                    <span
                      aria-hidden="true"
                      className={`absolute top-2.5 bottom-2.5 left-0 w-1 rounded-r-full ${tema.indikator}`}
                    />
                  ) : null}
                  <Ikon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      aktif
                        ? tema.ikonAktif
                        : "text-muted-foreground group-hover:text-foreground"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Kartu Profil & Aksi Bawah */}
      <div className="mt-auto border-t border-[var(--portal-border)] p-3 space-y-2.5">
        <div className="flex items-center gap-3 rounded-xl bg-[var(--portal-subtle)] p-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${tema.avatar}`}
          >
            {inisial}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">
              {namaPengguna}
            </p>
            {subjudulPengguna ? (
              <p className="truncate text-[11px] text-muted-foreground">
                {subjudulPengguna}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3 py-2 text-xs font-medium text-muted-foreground transition hover:bg-[var(--portal-subtle)] hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Web Sekolah</span>
          </Link>
          <ThemeToggle className="h-10 w-10 shrink-0 rounded-xl border-[var(--portal-border)] bg-[var(--portal-surface)] shadow-none" />
        </div>

        <div className="w-full">{tombolKeluar}</div>
      </div>
    </div>
  );

  return (
    <div className="portal-canvas flex min-h-dvh w-full flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside
        aria-hidden={sidebarTersembunyi}
        className={`hidden border-r border-[var(--portal-border)] bg-[var(--portal-surface)] transition-[width,opacity] duration-200 ease-out lg:sticky lg:top-0 lg:flex lg:h-dvh lg:shrink-0 lg:flex-col ${
          sidebarTersembunyi
            ? "lg:invisible lg:pointer-events-none lg:w-0 lg:overflow-hidden lg:border-r-0 lg:opacity-0"
            : "lg:visible lg:w-[264px] lg:opacity-100"
        }`}
      >
        <div className="flex h-full w-[264px] flex-col">
          {isiSidebar(false, true)}
        </div>
      </aside>

      {/* Topbar Mobile & Tablet */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--portal-border)] bg-[var(--portal-surface)]/90 px-4 backdrop-blur-md lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerTerbuka(true)}
            aria-label="Buka menu navigasi portal"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--portal-border)] bg-[var(--portal-subtle)] text-foreground transition hover:bg-muted"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-foreground leading-tight">
              {namaPengguna}
            </p>
            <p className="truncate text-[11px] font-medium text-muted-foreground leading-tight">
              {judulPortal}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle className="h-9 w-9 rounded-xl border-[var(--portal-border)] bg-[var(--portal-subtle)] shadow-none" />
        </div>
      </header>

      {/* Drawer Mobile */}
      <Sheet open={drawerTerbuka} onOpenChange={setDrawerTerbuka}>
        <SheetContent
          side="left"
          className="w-[280px] p-0 bg-[var(--portal-surface)] border-r border-[var(--portal-border)]"
        >
          {isiSidebar(true, false)}
        </SheetContent>
      </Sheet>

      {/* Area Konten Utama */}
      <div className="min-w-0 flex-1 pb-20 lg:pb-10">
        <div
          className={`mx-auto w-full px-4 py-5 transition-[max-width] duration-200 sm:px-6 sm:py-7 lg:px-8 lg:py-8 ${
            sidebarTersembunyi ? "max-w-7xl" : "max-w-6xl"
          }`}
        >
          {sidebarTersembunyi ? (
            <div className="mb-4 hidden items-center justify-between gap-3 lg:flex">
              <button
                type="button"
                onClick={() => ubahSidebarDesktop(false)}
                aria-label="Tampilkan sidebar"
                title="Tampilkan sidebar"
                className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--portal-subtle)]"
              >
                <PanelLeftOpen className="h-4 w-4 text-muted-foreground" />
                <span>Tampilkan Menu</span>
              </button>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {namaPengguna} · {judulPortal}
                </span>
                <ThemeToggle className="h-9 w-9 rounded-xl border-[var(--portal-border)] bg-[var(--portal-surface)] shadow-xs" />
              </div>
            </div>
          ) : null}
          {children}
        </div>
      </div>

      {/* Bottom Navigation Mobile */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-[var(--portal-border)] bg-[var(--portal-surface)]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <ul
          className="grid h-16 items-center px-1"
          style={{
            gridTemplateColumns: `repeat(${menuBawah.length + (perluTombolLainnya ? 1 : 0)}, minmax(0, 1fr))`,
          }}
        >
          {menuBawah.map((item) => {
            const aktif = menuSedangAktif(pathname, item);
            const Ikon = PETA_IKON[item.ikon] ?? ClipboardList;
            return (
              <li key={item.href} className="h-full">
                <Link
                  href={item.href}
                  aria-current={aktif ? "page" : undefined}
                  className={`flex h-full flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors ${
                    aktif
                      ? `${tema.mobileAktif} font-semibold`
                      : "font-medium text-muted-foreground"
                  }`}
                >
                  <Ikon className="h-4 w-4 shrink-0" />
                  <span className="max-w-full truncate">
                    {item.labelSingkat ?? item.label}
                  </span>
                </Link>
              </li>
            );
          })}
          {perluTombolLainnya ? (
            <li className="h-full">
              <button
                type="button"
                onClick={() => setDrawerTerbuka(true)}
                className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium text-muted-foreground"
              >
                <Menu className="h-4 w-4 shrink-0" />
                <span>Lainnya</span>
              </button>
            </li>
          ) : null}
        </ul>
      </nav>
    </div>
  );
}
