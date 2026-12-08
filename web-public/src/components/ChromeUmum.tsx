"use client";

import { usePathname } from "next/navigation";
import { adalahHalamanRuangUjianSiswa } from "@/lib/ujian/rute-fokus-ujian";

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
  if (adalahHalamanRuangUjianSiswa(pathname)) {
    return <div className="flex-1">{children}</div>;
  }

  return (
    <>
      {header}
      <div className="flex-1">{children}</div>
      {footer}
    </>
  );
}
