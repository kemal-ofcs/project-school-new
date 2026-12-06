"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const MENU_GURU = [
  { href: "/guru", label: "Beranda", cocokPersis: true },
  { href: "/guru/bank-soal", label: "Bank Soal", cocokPersis: false },
  { href: "/guru/ujian", label: "Jadwal Ujian", cocokPersis: false },
] as const;

export function NavigasiGuru() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigasi portal guru" className="mt-4">
      <ul className="flex flex-wrap gap-2 text-sm">
        {MENU_GURU.map((item) => {
          const aktif = item.cocokPersis
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={`inline-flex items-center rounded-lg px-3 py-1.5 font-medium transition ${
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
