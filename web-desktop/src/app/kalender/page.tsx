"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { KalenderWorkspace } from "@/components/kalender/KalenderWorkspace";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function KalenderPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa sesi...
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "kalender")) redirect("/forbidden");

  return (
    <AppShell>
      <KalenderWorkspace />
    </AppShell>
  );
}
