"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import { PayrollNavTabs } from "@/components/payroll/PayrollNavTabs";
import { RapelWorkspace } from "@/components/payroll/RapelWorkspace";
import { Icon } from "@/components/ui/Icon";
import { canAccessArea } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { useAuth } from "@/lib/context/AuthContext";
import { useHydrated } from "@/lib/hooks/useHydrated";

export default function MobileRapelPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const allowed = canAccessArea(user, "payroll");

  // Static export Mobile tidak punya rute /forbidden.
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
    if (isHydrated && isAuthenticated && !allowed) {
      router.replace("/dashboard");
    }
  }, [isLoading, isAuthenticated, isHydrated, allowed, router]);

  if (!isHydrated || isLoading || !isAuthenticated || !allowed) {
    return <div className="min-h-dvh bg-slate-950" />;
  }

  return (
    <MobileAppShell>
      <div className="space-y-4 pb-16">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              router.push("/payroll");
            }}
            aria-label="Kembali ke Payroll"
            className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/5 text-slate-300 transition hover:bg-white/10 active:scale-95"
          >
            <Icon name="arrow-left" className="size-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white">Rapel Gaji</h1>
            <p className="text-xs text-slate-400">
              Selisih gaji bulan yang sudah dibayar ketika tarif dinaikkan
              mundur.
            </p>
          </div>
        </div>
        <PayrollNavTabs active="rapel" modeMobile />
        {isAuthenticated && allowed ? <RapelWorkspace /> : null}
      </div>
    </MobileAppShell>
  );
}
