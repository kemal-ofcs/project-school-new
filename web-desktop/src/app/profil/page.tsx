"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProfilSayaWorkspace } from "@/components/profil/ProfilSayaWorkspace";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { useAuth } from "@/lib/context/AuthContext";

export default function ProfilSayaPage() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) return null;
  if (!isAuthenticated) redirect("/login");

  return (
    <AppShell>
      <PageHeader
        eyebrow="Akun & Kepegawaian"
        title="Profil Saya"
        description="Identitas akun dan data staff/guru yang terkunci secara resmi ke sesi login Anda."
        badge={
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
            <Icon name="lock" className="size-3" />
            <span>Terkunci</span>
          </span>
        }
      />
      <ProfilSayaWorkspace keamananHref="/settings" />
    </AppShell>
  );
}
