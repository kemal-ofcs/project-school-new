"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PengajuanWorkspace } from "@/components/kepegawaian/PengajuanWorkspace";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { PageHeader } from "@/components/ui/PageHeader";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function PengajuanPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated) {
    redirect("/login");
  }
  if (!canAccessArea(user, "pengajuan")) {
    redirect("/forbidden");
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="Personil"
        title="Cuti & Izin"
        description="Pengajuan cuti, izin, sakit, dan dinas luar pegawai beserta keputusannya."
      />
      <PengajuanWorkspace user={user} />
    </AppShell>
  );
}
