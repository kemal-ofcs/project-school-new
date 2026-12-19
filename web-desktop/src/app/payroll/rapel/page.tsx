"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PayrollNavTabs } from "@/components/payroll/PayrollNavTabs";
import { RapelWorkspace } from "@/components/payroll/RapelWorkspace";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { PageHeader } from "@/components/ui/PageHeader";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function RapelPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated) {
    redirect("/login");
  }
  if (!canAccessArea(user, "payroll")) {
    redirect("/forbidden");
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Penggajian"
          title="Rapel Gaji"
          description="Selisih gaji bulan yang sudah dibayar ketika tarif per jam dinaikkan dengan tanggal berlaku mundur."
        />
        <PayrollNavTabs active="rapel" />
        <RapelWorkspace />
      </div>
    </AppShell>
  );
}
