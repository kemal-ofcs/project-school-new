"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { KalenderWorkspace } from "@/components/kalender/KalenderWorkspace";
import { MobileAppShell } from "@/components/MobileAppShell";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function MobileKalenderPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const canAccess = canAccessArea(user, "kalender");

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (!canAccess) {
      router.replace("/dashboard");
    }
  }, [isLoading, isAuthenticated, canAccess, router]);

  if (isLoading || !isAuthenticated || !canAccess) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa akses...
      </div>
    );
  }

  return (
    <MobileAppShell>
      <KalenderWorkspace />
    </MobileAppShell>
  );
}
