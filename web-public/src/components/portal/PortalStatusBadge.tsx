export type NadaStatusPortal =
  | "sukses"
  | "peringatan"
  | "bahaya"
  | "info"
  | "ungu"
  | "netral";

const KELAS_NADA: Record<NadaStatusPortal, string> = {
  sukses:
    "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 ring-1 ring-inset ring-emerald-600/20 dark:ring-emerald-400/25",
  peringatan:
    "bg-amber-500/12 text-amber-800 dark:text-amber-300 ring-1 ring-inset ring-amber-600/20 dark:ring-amber-400/25",
  bahaya:
    "bg-rose-500/12 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-600/20 dark:ring-rose-400/25",
  info: "bg-blue-500/12 text-blue-800 dark:text-blue-300 ring-1 ring-inset ring-blue-600/20 dark:ring-blue-400/25",
  ungu: "bg-indigo-500/12 text-indigo-800 dark:text-indigo-300 ring-1 ring-inset ring-indigo-600/20 dark:ring-indigo-400/25",
  netral:
    "bg-[var(--portal-subtle)] text-muted-foreground ring-1 ring-inset ring-[var(--portal-border)]",
};

export function kelasBadgeStatus(nada: NadaStatusPortal): string {
  return `inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${KELAS_NADA[nada]}`;
}

export function nadaStatusKehadiran(status: string): NadaStatusPortal {
  const s = status.trim().toLowerCase();
  if (s === "hadir") return "sukses";
  if (s === "terlambat") return "peringatan";
  if (s === "izin" || s === "sakit" || s === "dispensasi") return "info";
  if (s === "alfa" || s === "alpha" || s === "bolos") return "bahaya";
  return "netral";
}
