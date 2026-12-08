"use client";

import { usePathname } from "next/navigation";
import { adalahHalamanRuangUjianSiswa } from "@/lib/ujian/rute-fokus-ujian";

export function HeaderPortalSiswa({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (adalahHalamanRuangUjianSiswa(pathname)) {
    return null;
  }
  return <>{children}</>;
}
