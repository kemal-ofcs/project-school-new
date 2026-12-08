"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function TombolKeluarSiswa() {
  const router = useRouter();
  const [keluar, setKeluar] = useState(false);
  const isSubmittingRef = useRef(false);

  async function handleKeluar() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setKeluar(true);
    try {
      await fetch("/api/siswa/keluar", { method: "POST" });
    } catch {
      // Tetap arahkan keluar meski jaringan terputus sementara.
    } finally {
      try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
          const kunci = window.sessionStorage.key(i);
          if (kunci?.startsWith("ujian_antrean_")) {
            window.sessionStorage.removeItem(kunci);
          }
        }
      } catch {
        // Abaikan jika sessionStorage tidak dapat diakses.
      }
      router.replace("/siswa");
      router.refresh();
      isSubmittingRef.current = false;
      setKeluar(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleKeluar()}
      disabled={keluar}
      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3.5 py-2 text-xs font-semibold text-muted-foreground transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-50"
    >
      <LogOut className="h-3.5 w-3.5" />
      <span>{keluar ? "Keluar..." : "Keluar Akun"}</span>
    </button>
  );
}
