"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function TombolKeluar() {
  const router = useRouter();
  const [keluar, setKeluar] = useState(false);
  // Penjaga klik ganda: dua permintaan keluar tidak merusak apa pun, tetapi
  // keduanya menunggu jaringan dan tombolnya tampak menggantung.
  const isSubmittingRef = useRef(false);

  async function kerjakan() {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setKeluar(true);
    try {
      await fetch("/api/wali/keluar", { method: "POST" });
      router.replace("/wali");
      router.refresh();
    } catch (error) {
      // Pengguna tetap diarahkan keluar: cookienya mungkin sudah terhapus, dan
      // membiarkannya terjebak di halaman data anaknya lebih buruk daripada
      // pencabutan server yang gagal. Kegagalannya tetap dicatat.
      console.error("[web-public] keluar gagal:", error);
      router.replace("/wali");
    } finally {
      isSubmittingRef.current = false;
      setKeluar(false);
    }
  }

  return (
    <button
      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface)] px-3.5 py-2 text-xs font-semibold text-muted-foreground transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-50"
      disabled={keluar}
      onClick={kerjakan}
      type="button"
    >
      <LogOut className="h-3.5 w-3.5" />
      <span>{keluar ? "Keluar…" : "Keluar Akun"}</span>
    </button>
  );
}
