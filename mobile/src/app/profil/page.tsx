"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import { ProfilSayaWorkspace } from "@/components/profil/ProfilSayaWorkspace";
import { BackHeader } from "@/components/ui/HubRow";
import { useAuth } from "@/lib/context/AuthContext";

export default function MobileProfilSayaPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) return null;

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4">
        <BackHeader href="/settings" label="Pengaturan" title="Profil Saya" />
        <ProfilSayaWorkspace keamananHref="/settings/akun" />
      </div>
    </MobileAppShell>
  );
}
