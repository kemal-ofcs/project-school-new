"use client";

import { usePathname } from "next/navigation";
import {
  adalahHalamanPortal,
  adalahHalamanRuangUjianSiswa,
} from "@/lib/ujian/rute-fokus-ujian";

export function ChromeUmum({
  header,
  footer,
  children,
}: {
  header: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  if (adalahHalamanRuangUjianSiswa(pathname) || adalahHalamanPortal(pathname)) {
    return <div className="flex min-h-dvh flex-1 flex-col">{children}</div>;
  }

  return (
    <>
      {header}
      <div className="flex-1">{children}</div>
      {footer}
    </>
  );
}
