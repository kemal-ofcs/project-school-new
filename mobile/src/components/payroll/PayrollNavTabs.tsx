"use client";

import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import { bolehLapor } from "@/lib/validations/lapor-pajak";

export type PayrollNavTabKey =
  | "rekap"
  | "runs"
  | "rapel"
  | "pelaporan"
  | "config";

interface PayrollNavItem {
  key: PayrollNavTabKey;
  href: string;
  label: string;
  icon: IconName;
  visible: boolean;
}

export function PayrollNavTabs({
  active,
  modeMobile = false,
}: {
  active: PayrollNavTabKey;
  modeMobile?: boolean;
}) {
  const { user } = useAuth();
  const canManageConfig = hasPermission(user, "payroll.config.manage");

  const allItems: PayrollNavItem[] = [
    {
      key: "rekap",
      href: "/payroll",
      label: modeMobile ? "Slip & Estimasi" : "Rekap Gaji",
      icon: "document",
      visible: true,
    },
    {
      key: "runs",
      href: "/payroll/runs",
      label: "Batch Runs",
      icon: "history",
      visible: true,
    },
    {
      key: "rapel",
      href: "/payroll/rapel",
      label: "Rapel Gaji",
      icon: "refresh",
      visible: true,
    },
    {
      key: "pelaporan",
      href: "/payroll/pelaporan",
      label: "Pelaporan",
      icon: "document",
      visible: !modeMobile && bolehLapor(user),
    },
    {
      key: "config",
      href: "/payroll/config",
      label: "Konfigurasi Gaji",
      icon: "settings",
      visible: canManageConfig,
    },
  ];
  const items = allItems.filter((item) => item.visible);

  return (
    <nav
      aria-label="Navigasi Penggajian"
      className="payroll-nav-bar no-scrollbar flex min-h-11 items-center gap-1 overflow-x-auto rounded-2xl p-1"
    >
      {items.map((item) => {
        const isActive = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            data-active={isActive ? "true" : undefined}
            className="payroll-nav-tab inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition"
          >
            <Icon name={item.icon} className="size-4 shrink-0" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
