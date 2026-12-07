"use client";

import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { WajahWorkspace } from "@/components/wajah/WajahWorkspace";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";

export default function WajahPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "face_template")) redirect("/forbidden");

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Keamanan absensi"
          title="Pendaftaran Wajah"
          description="Wajah yang dicocokkan dengan pemilik kartu saat scan. Berlaku bila verifikasi wajah dinyalakan di Pengaturan."
        />
        <WajahWorkspace />
      </div>
    </AppShell>
  );
}
