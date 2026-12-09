import type { Metadata } from "next";
import { PrivacyPolicyView } from "@/components/PrivacyPolicyView";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan Privasi dan Pelindungan Data Pribadi aplikasi Manajemen Sekolah oleh Kemal Office Studio.",
};

export default function KebijakanPrivasiPage() {
  return <PrivacyPolicyView themeToggle={<ThemeToggle />} />;
}
