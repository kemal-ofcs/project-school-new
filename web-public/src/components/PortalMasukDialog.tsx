"use client";

import {
  BookOpen,
  ChevronRight,
  GraduationCap,
  LogIn,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const PILIHAN_PORTAL = [
  {
    href: "/guru",
    judul: "Masuk sebagai Guru",
    deskripsi: "Kelola bank soal, jadwal ujian, koreksi, dan statistik.",
    ikon: BookOpen,
  },
  {
    href: "/siswa",
    judul: "Masuk sebagai Siswa",
    deskripsi: "Kerjakan ujian online serta lihat riwayat dan pembahasan.",
    ikon: GraduationCap,
  },
  {
    href: "/wali",
    judul: "Masuk sebagai Wali Murid",
    deskripsi: "Pantau kehadiran, nilai, rapor, tagihan, dan catatan BK.",
    ikon: Users,
  },
] as const;

export function PortalMasukDialog() {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const pathnameTerakhir = React.useRef(pathname);

  React.useEffect(() => {
    if (pathnameTerakhir.current !== pathname) {
      pathnameTerakhir.current = pathname;
      setOpen(false);
    }
  }, [pathname]);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="h-10 rounded-full px-3.5 sm:px-4"
      >
        <LogIn className="h-4 w-4" aria-hidden="true" />
        <span>Masuk</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Masuk ke Portal</DialogTitle>
            <DialogDescription>
              Pilih portal sesuai peran Anda untuk melanjutkan.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 flex flex-col gap-3">
            {PILIHAN_PORTAL.map((item) => {
              const Icon = item.ikon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="group flex items-center gap-3.5 rounded-xl border border-border bg-background/60 p-3.5 text-left transition-all hover:border-primary/40 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-foreground">
                      {item.judul}
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {item.deskripsi}
                    </p>
                  </div>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                    aria-hidden="true"
                  />
                </Link>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
