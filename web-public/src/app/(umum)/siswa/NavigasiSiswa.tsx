"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const MENU_SISWA = [
  { href: "/siswa", label: "Ujian Aktif", cocokPersis: true },
  { href: "/siswa/riwayat", label: "Riwayat & Hasil", cocokPersis: false },
] as const;

export function NavigasiSiswa() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigasi portal siswa" className="mt-4">
      <ul className="flex flex-wrap gap-2 text-sm">
        {MENU_SISWA.map((item) => {
          const aktif = item.cocokPersis
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={`inline-flex min-h-11 items-center rounded-xl px-4 py-2 font-medium transition ${
                  aktif
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
