import { AlertTriangle } from "lucide-react";

/**
 * Kegagalan pemuatan, dibedakan dari daftar yang memang kosong.
 *
 * Pelajaran Fase 4 yang dieja CLAUDE.md: daftar kosong yang sebenarnya
 * kegagalan tidak bisa dibedakan dari "belum ada isinya". Di sini akibatnya
 * langsung terasa — orang tua yang melihat riwayat kosong akan menyimpulkan
 * anaknya tidak pernah tercatat hadir.
 */
export function PesanGagal({ konteks }: { konteks: string }) {
  return (
    <main>
      <div className="portal-card flex items-start gap-3.5 p-6 ring-1 ring-amber-600/20 dark:ring-amber-400/25">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div>
          <p className="text-base font-bold text-foreground">
            {konteks} sedang tidak dapat dimuat
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Sambungan ke data sekolah sedang bermasalah. Ini bukan berarti data
            anak Anda kosong — silakan muat ulang halaman beberapa saat lagi.
          </p>
        </div>
      </div>
    </main>
  );
}
