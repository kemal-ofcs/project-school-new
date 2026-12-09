import type { Metadata } from "next";
import { IsiKebijakanPrivasi } from "@/components/halaman/IsiKebijakanPrivasi";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan Privasi dan Pelindungan Data Pribadi aplikasi Manajemen Sekolah oleh Kemal Office Studio.",
};

export default function HalamanKebijakanPrivasi() {
  return <IsiKebijakanPrivasi />;
}
