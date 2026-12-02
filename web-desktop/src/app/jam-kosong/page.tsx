"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { JamKosongWorkspace } from "@/components/kepegawaian/JamKosongWorkspace";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { PageHeader } from "@/components/ui/PageHeader";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function JamKosongPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated) {
    redirect("/login");
  }
  if (!canAccessArea(user, "jam_kosong")) {
    redirect("/forbidden");
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="Akademik"
        title="Jam Kosong"
        description="Jam pelajaran guru yang cuti atau izin, dan siapa yang menggantikannya."
      />
      <JamKosongWorkspace />
    </AppShell>
  );
}
