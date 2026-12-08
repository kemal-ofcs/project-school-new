import type { Metadata } from "next";
import {
  type ItemMenuPortal,
  PortalShell,
} from "@/components/portal/PortalShell";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { ambilSesiWali } from "@/lib/server/wali-session";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
import { portalBkAktif } from "@/lib/services/wali-bk";
import { portalTagihanAktif } from "@/lib/services/wali-tagihan";
import { TombolKeluar } from "./TombolKeluar";

export const metadata: Metadata = {
  title: "Portal Wali Murid",
  robots: { index: false, follow: false },
};

/**
 * Portal wali TIDAK PERNAH di-cache.
 *
 * `revalidate = 0` membatalkan warisan 300 detik dari layout situs. Halaman
 * yang di-cache di sini bukan sekadar basi — ia bisa menyajikan HTML berisi
 * data anak A kepada wali anak B, karena cache ISR tidak tahu apa pun tentang
 * cookie sesi.
 */
export const revalidate = 0;

const MENU_AWAL: ItemMenuPortal[] = [
  { href: "/wali/kehadiran", label: "Kehadiran", ikon: "kehadiran" },
  {
    href: "/wali/presensi",
    label: "Presensi Mapel",
    labelSingkat: "Presensi",
    ikon: "presensi",
  },
  {
    href: "/wali/rapor",
    label: "Rekap Rapor",
    labelSingkat: "Rapor",
    ikon: "rapor",
  },
  { href: "/wali/nilai", label: "Nilai", ikon: "nilai" },
];

const MENU_PROFIL: ItemMenuPortal = {
  href: "/wali/profil",
  label: "Profil Anak",
  labelSingkat: "Profil",
  ikon: "profil",
};

export default async function WaliLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [sesi, hasilProfil] = await Promise.all([
    ambilSesiWali(),
    muatProfilSekolah(),
  ]);

  if (!sesi) {
    return <>{children}</>;
  }

  // Menu Tagihan & BK hanya muncul bila sekolah membukanya.
  let tagihanAktif = false;
  let bkAktif = false;
  try {
    const client = await getReadyPublicDatabase();
    const [tagihan, bk] = await Promise.all([
      portalTagihanAktif(client).catch((error) => {
        console.error("[web-public] gagal memeriksa menu tagihan:", error);
        return false;
      }),
      portalBkAktif(client).catch((error) => {
        console.error("[web-public] gagal memeriksa menu BK:", error);
        return false;
      }),
    ]);
    tagihanAktif = tagihan;
    bkAktif = bk;
  } catch (error) {
    console.error("[web-public] gagal memuat koneksi menu wali:", error);
  }

  const menu: ItemMenuPortal[] = [
    ...MENU_AWAL,
    ...(bkAktif
      ? [
          {
            href: "/wali/bk",
            label: "Bimbingan Konseling",
            labelSingkat: "BK",
            ikon: "bk" as const,
          },
        ]
      : []),
    ...(tagihanAktif
      ? [{ href: "/wali/tagihan", label: "Tagihan", ikon: "tagihan" as const }]
      : []),
    MENU_PROFIL,
  ];

  const profil =
    hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();

  return (
    <PortalShell
      peran="wali"
      judulPortal="Portal Wali Murid"
      namaSekolah={namaTampil(profil)}
      logoUrl={profil.logoUrl}
      namaPengguna={sesi.namaSiswa}
      subjudulPengguna="Akun Orang Tua / Wali"
      menu={menu}
      tombolKeluar={<TombolKeluar />}
    >
      {children}
    </PortalShell>
  );
}
