import type { Metadata } from "next";
import { PrivacyPolicyView } from "@/components/PrivacyPolicyView";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Kebijakan Privasi dan Pelindungan Data Pribadi aplikasi Manajemen Sekolah oleh Kemal Office Studio.",
};

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyView themeToggle={<ThemeToggle variant="compact" />} />;
}
