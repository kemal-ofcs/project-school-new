"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { KasbonWorkspace } from "@/components/keuangan/KasbonWorkspace";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { PageHeader } from "@/components/ui/PageHeader";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function KasbonPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated) {
    redirect("/login");
  }
  if (!canAccessArea(user, "kasbon")) {
    redirect("/forbidden");
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="KEUANGAN"
          title="Kasbon Karyawan"
          description="Pinjaman karyawan yang dicicil lewat potong gaji. Sisa selalu dihitung dari cicilan yang benar-benar dipotong atau dilunasi, dan setiap uang yang berpindah tercatat di pembukuan."
        />
        <KasbonWorkspace />
      </div>
    </AppShell>
  );
}
