import type { Metadata } from "next";
import Link from "next/link";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { ambilSesiWali } from "@/lib/server/wali-session";
import { portalBkAktif } from "@/lib/services/wali-bk";
import { portalTagihanAktif } from "@/lib/services/wali-tagihan";
import { TombolKeluar } from "./TombolKeluar";

export const metadata: Metadata = {
  title: "Portal Wali Murid",
  // Halaman ini menampilkan data seorang anak setelah pemeriksaan identitas.
  // `robots.ts` sudah melarang crawl-nya sejak Fase 5.1; ini penegasan kedua
  // pada level halaman, karena tautan yang dibagikan lewat pesan bisa sampai ke
  // perayap yang tidak membaca robots.txt.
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

const MENU = [
  { href: "/wali/kehadiran", label: "Kehadiran" },
  { href: "/wali/presensi", label: "Presensi Mapel" },
  { href: "/wali/rapor", label: "Rekap Rapor" },
  { href: "/wali/nilai", label: "Nilai" },
  { href: "/wali/profil", label: "Profil" },
] as const;

export default async function WaliLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const sesi = await ambilSesiWali();
  // Menu Tagihan hanya muncul bila sekolah membukanya (Fase K4c). Database
  // yang gagal dibaca cukup menyembunyikan menunya; halamannya sendiri yang
  // mengatakan kegagalan itu.
  let tagihanAktif = false;
  let bkAktif = false;
  if (sesi) {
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
  }
  const menu = [
    ...MENU.slice(0, 4),
    ...(bkAktif ? [{ href: "/wali/bk", label: "Bimbingan Konseling" }] : []),
    ...(tagihanAktif ? [{ href: "/wali/tagihan", label: "Tagihan" }] : []),
    ...MENU.slice(4),
  ];

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 xl:px-10">
      {sesi ? (
        <div className="mb-8 border-garis border-b pb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <p className="text-sm text-teks-lembut">Portal Wali Murid</p>
              <p className="font-semibold text-xl">{sesi.namaSiswa}</p>
            </div>
            <TombolKeluar />
          </div>
          <nav aria-label="Navigasi portal wali" className="mt-4">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {menu.map((item) => (
                <li key={item.href}>
                  <Link
                    className="text-teks-lembut transition-colors hover:text-aksen"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      ) : null}
      {children}
    </div>
  );
}
