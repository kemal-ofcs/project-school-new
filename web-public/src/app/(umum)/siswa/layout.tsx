import type { Metadata } from "next";
import {
  type ItemMenuPortal,
  PortalShell,
} from "@/components/portal/PortalShell";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { ambilSesiSiswa } from "@/lib/server/siswa-session";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
import { TombolKeluarSiswa } from "./TombolKeluarSiswa";

export const metadata: Metadata = {
  title: "Portal Ujian Siswa",
  robots: { index: false, follow: false },
};

export const revalidate = 0;

const MENU_SISWA: ItemMenuPortal[] = [
  {
    href: "/siswa",
    label: "Ujian Aktif",
    labelSingkat: "Ujian",
    ikon: "ujian",
    cocokPersis: true,
  },
  {
    href: "/siswa/riwayat",
    label: "Riwayat & Hasil",
    labelSingkat: "Riwayat",
    ikon: "riwayat",
    cocokPersis: false,
  },
];

export default async function SiswaLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [sesi, hasilProfil] = await Promise.all([
    ambilSesiSiswa(),
    muatProfilSekolah(),
  ]);

  if (!sesi) {
    return <>{children}</>;
  }

  const profil =
    hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();
  const subjudul = [
    sesi.rombel || "Rombel aktif",
    sesi.nis ? `NIPD ${sesi.nis}` : null,
    sesi.unit,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PortalShell
      peran="siswa"
      judulPortal="Portal Ujian Siswa"
      namaSekolah={namaTampil(profil)}
      logoUrl={profil.logoUrl}
      namaPengguna={sesi.namaSiswa}
      subjudulPengguna={subjudul}
      menu={MENU_SISWA}
      tombolKeluar={<TombolKeluarSiswa />}
      cekFokusUjianSiswa={true}
    >
      {children}
    </PortalShell>
  );
}
