"use client";

import type { ReactNode } from "react";
import { AppSidebar } from "./AppSidebar";
import { AutoAlfaRunner } from "./AutoAlfaRunner";
import { AutoPemberitahuanRunner } from "./AutoPemberitahuanRunner";
import { AutoSlipEmailRunner } from "./AutoSlipEmailRunner";
import { AutoSyncRunner } from "./AutoSyncRunner";
import { AutoTelegramRunner } from "./AutoTelegramRunner";
import { AutoWaSenderRunner } from "./AutoWaSenderRunner";
import { BelSekolahRunner } from "./BelSekolahRunner";
import { DeviceSecurityNotice } from "./DeviceSecurityNotice";
import { HeaderBar } from "./HeaderBar";
import { KonfirmasiSimpan } from "./KonfirmasiSimpan";
import { RadarNotificationRunner } from "./kalender/RadarNotificationRunner";
import { LicenseNotice } from "./license/LicenseNotice";
import { NolDepanAngka } from "./NolDepanAngka";
import { AuroraBackground } from "./visual/AuroraBackground";
import { VisualProvider } from "./visual/VisualProvider";

interface AppShellProps {
  children: ReactNode;
  contentClassName?: string;
}

export function AppShell({
  children,
  contentClassName = "w-full space-y-6 px-4 py-6 sm:px-6 md:py-8 lg:px-8",
}: AppShellProps) {
  return (
    <div className="app-shell min-h-dvh text-slate-100">
      <VisualProvider />
      <AuroraBackground />
      <AutoAlfaRunner />
      <AutoSyncRunner />
      <AutoWaSenderRunner />
      <AutoTelegramRunner />
      <AutoSlipEmailRunner />
      <AutoPemberitahuanRunner />
      <BelSekolahRunner />
      <RadarNotificationRunner />
      <KonfirmasiSimpan />
      <NolDepanAngka />
      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[100] -translate-y-20 rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-950 shadow-xl transition-transform focus:translate-y-0"
      >
        Lewati ke konten utama
      </a>
      <div className="flex flex-1">
        <AppSidebar />
        {/* `min-w-0` menahan tabel lebar agar menggulir di wadahnya sendiri;
            `overflow-x-clip` mencegah bocor geser samping di HP tanpa memutus header sticky. */}
        <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
          <HeaderBar />
          <DeviceSecurityNotice />
          <LicenseNotice />
          <main
            id="main-content"
            className={`visual-page-enter relative z-10 flex min-h-0 flex-1 flex-col ${contentClassName}`}
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
