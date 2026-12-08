import type { Metadata } from "next";
import {
  type ItemMenuPortal,
  PortalShell,
} from "@/components/portal/PortalShell";
import { ambilSesiGuru } from "@/lib/server/guru-session";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
import { TombolKeluarGuru } from "./TombolKeluarGuru";

export const metadata: Metadata = {
  title: "Portal Guru",
  robots: { index: false, follow: false },
};

export const revalidate = 0;

const MENU_GURU: ItemMenuPortal[] = [
  { href: "/guru", label: "Beranda", ikon: "beranda", cocokPersis: true },
  {
    href: "/guru/bank-soal",
    label: "Bank Soal",
    ikon: "bank-soal",
    cocokPersis: false,
  },
  {
    href: "/guru/ujian",
    label: "Jadwal Ujian",
    labelSingkat: "Ujian",
    ikon: "ujian",
    cocokPersis: false,
  },
];

export default async function GuruLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [sesi, hasilProfil] = await Promise.all([
    ambilSesiGuru(),
    muatProfilSekolah(),
  ]);

  if (!sesi) {
    return <>{children}</>;
  }

  const profil =
    hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();
  const subjudul = [
    sesi.nip ? `NIP ${sesi.nip}` : `@${sesi.username}`,
    sesi.unit,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PortalShell
      peran="guru"
      judulPortal="Portal Guru"
      namaSekolah={namaTampil(profil)}
      logoUrl={profil.logoUrl}
      namaPengguna={sesi.namaGuru}
      subjudulPengguna={subjudul}
      menu={MENU_GURU}
      tombolKeluar={<TombolKeluarGuru />}
    >
      {children}
    </PortalShell>
  );
}
