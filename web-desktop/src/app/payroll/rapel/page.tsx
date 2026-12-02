"use client";

import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { RapelWorkspace } from "@/components/payroll/RapelWorkspace";
import { Icon } from "@/components/ui/Icon";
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
          actions={
            <Link
              href="/payroll"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              <Icon name="arrow-left" className="h-4 w-4" />
              Kembali
            </Link>
          }
        />
        <RapelWorkspace />
      </div>
    </AppShell>
  );
}
