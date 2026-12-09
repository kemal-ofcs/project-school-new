import {
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import { MediaSosial } from "@/components/MediaSosial";
import { MobileNav } from "@/components/MobileNav";
import { PortalMasukDialog } from "@/components/PortalMasukDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  hrefDaftarLingkup,
  LINGKUP_UMUM,
  type Lingkup,
} from "@/lib/services/halaman-unit";
import type { SchoolProfile } from "@/lib/services/school-profile";
import { namaTampil } from "@/lib/services/school-profile";

/**
 * Menu situs. Di situs unit, Beranda, Profil, Program, dan Kontak memakai isi
 * unit itu; Pendaftaran dan Berita satu untuk semua karena gelombang, kuota, dan
 * berita tidak dibagi per unit.
 */
const navigasiUntuk = (prefiks: string) => [
  { href: prefiks || "/", label: "Beranda" },
  { href: `${prefiks}/profil`, label: "Profil" },
  { href: `${prefiks}/program`, label: "Program" },
  { href: "/pmb", label: "Pendaftaran" },
  { href: "/berita", label: "Berita" },
  { href: `${prefiks}/kontak`, label: "Kontak" },
];

export const NAVIGASI = navigasiUntuk("");

/**
 * Konten situs yang dipakai header dan footer di setiap halaman: gabungan kunci
 * halaman `profil` dan `kontak` di CMS.
 *
 * Dulu header dan footer membawa klaim yang ditulis di kode — "TERAKREDITASI",
 * "Terakreditasi Unggul (A) BAN-SM", slogan, deskripsi, dan jam layanan — yang
 * tampil di setiap halaman situs setiap sekolah. Klaim akreditasi yang belum
 * tentu benar di header sebuah sekolah adalah hal terakhir yang boleh
 * dikarang oleh perangkat lunaknya. Kunci yang belum diisi kini disembunyikan.
 */
type KontenSitus = Record<string, string>;

export function SiteHeader({
  profil,
  konten = {},
  lingkup = LINGKUP_UMUM,
}: {
  profil: SchoolProfile;
  konten?: KontenSitus;
  lingkup?: Lingkup;
}) {
  const akreditasi = konten["profil.akreditasi"];
  const subjudul = profil.namaCabang ?? konten["profil.tagline"];

  const nama = namaTampil(profil);
  const navigasi = navigasiUntuk(lingkup.prefiks);
  const hrefDaftar = hrefDaftarLingkup(lingkup);

  return (
    <header
      data-kepala-situs
      className="sticky top-0 z-40 w-full px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-4"
    >
      {/* Satu-satunya permukaan kaca di situs: header melayang di atas foto
          dan kartu yang bergulir di bawahnya, jadi isinya tetap terbaca. */}
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 rounded-full border border-border bg-background/85 pl-3 pr-2 shadow-lg shadow-primary/5 backdrop-blur-md transition-colors duration-300 sm:pl-5 sm:pr-3">
        {/* Brand & Identity */}
        <Link
          className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg p-1"
          href="/"
        >
          {profil.logoUrl ? (
            // biome-ignore lint/performance/noImgElement: dynamic logo URL from database
            <img
              alt={nama}
              className="h-10 w-10 object-contain rounded-md"
              src={profil.logoUrl}
            />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <GraduationCap className="h-6 w-6" />
            </div>
          )}
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="font-bold text-base text-foreground tracking-tight sm:text-lg">
                {nama}
              </span>
              {akreditasi ? (
                <Badge
                  variant="prestige"
                  className="hidden sm:inline-flex text-[10px] px-1.5 py-0"
                >
                  {akreditasi}
                </Badge>
              ) : null}
            </div>
            {subjudul ? (
              <p className="hidden text-xs text-muted-foreground md:block">
                {subjudul}
              </p>
            ) : null}
          </div>
        </Link>

        {/* Desktop Navigation Links */}
        <nav
          aria-label="Navigasi utama"
          className="hidden lg:flex items-center gap-4 xl:gap-6"
        >
          {navigasi.map((item) => (
            <Link
              key={item.href}
              className="whitespace-nowrap text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
              href={item.href}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Action Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Nomor telepon tidak di sini: pil header selebar 6xl tidak muat
              menampung nama, enam tautan, dan nomor sekaligus. Nomornya ada di
              footer, menu HP, dan tombol WhatsApp melayang. */}
          {/* Dark / Light Mode Switch */}
          <ThemeToggle />

          {/* PMB CTA Button */}
          <Button
            asChild
            variant="secondary"
            size="default"
            className="hidden rounded-full sm:inline-flex"
          >
            <Link href={hrefDaftar}>
              <UserCheck className="h-4 w-4" />
              <span>Daftar PMB</span>
            </Link>
          </Button>

          {/* Portal Login Dialog */}
          <PortalMasukDialog />

          {/* Mobile Navigation Drawer */}
          <MobileNav
            navigasi={navigasi}
            hrefDaftar={hrefDaftar}
            telepon={profil.telepon}
            nama={nama}
            sosial={
              <MediaSosial
                className="justify-center"
                konten={konten}
                nama={nama}
              />
            }
          />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({
  profil,
  konten = {},
  lingkup = LINGKUP_UMUM,
}: {
  profil: SchoolProfile;
  konten?: KontenSitus;
  lingkup?: Lingkup;
}) {
  const { prefiks } = lingkup;
  const nama = namaTampil(profil);
  const tagline = konten["profil.tagline"];
  const deskripsi = konten["profil.deskripsi_singkat"];
  const akreditasi = konten["profil.akreditasi"];
  const slogan = konten["profil.slogan"];
  // Sama dengan yang tampil di halaman Kontak — satu kunci, supaya keduanya
  // tidak mungkin menyebut jam yang berbeda.
  const jamLayanan = konten["kontak.jam_kerja"];
  const tahun = new Date().getFullYear();

  return (
    <footer className="mt-20 border-t border-border bg-card text-card-foreground transition-colors duration-300">
      {/* Ruang bawah di HP: bilah Daftar PMB menutupi 68px terakhir halaman. */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-16 pb-28 md:pb-12">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4 pb-12 border-b border-border">
          {/* Kolom 1: Profil & Legalitas */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {profil.logoUrl ? (
                // biome-ignore lint/performance/noImgElement: dynamic logo URL from database
                <img
                  alt=""
                  className="h-10 w-10 rounded-md object-contain"
                  src={profil.logoUrl}
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                  <GraduationCap className="h-6 w-6" />
                </div>
              )}
              <div>
                <h3 className="font-bold text-lg leading-tight">{nama}</h3>
                {tagline ? (
                  <p className="text-xs text-muted-foreground">{tagline}</p>
                ) : null}
              </div>
            </div>
            {deskripsi ? (
              <p className="text-sm text-muted-foreground leading-relaxed">
                {deskripsi}
              </p>
            ) : null}
            {akreditasi ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs font-semibold text-accent">
                <CheckCircle2 className="h-4 w-4" />
                <span>{akreditasi}</span>
              </div>
            ) : null}
          </div>

          {/* Kolom 2: Navigasi Cepat */}
          <div className="space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-foreground">
              Navigasi Cepat
            </h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href={`${prefiks}/profil`}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Profil & Sejarah
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href={`${prefiks}/program`}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Program & Fasilitas
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/berita"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Warta & Pengumuman
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/wali"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Portal Wali Murid
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/siswa"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Portal Ujian Siswa
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/guru"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Portal Guru
                </Link>
              </li>
            </ul>
          </div>

          {/* Kolom 3: Layanan PMB */}
          <div className="space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-foreground">
              Penerimaan Siswa Baru
            </h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/pmb"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Informasi Gelombang & Syarat
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/pmb/daftar"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Formulir Pendaftaran Online
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href="/pmb/status"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Cek Status Seleksi Berkas
                </Link>
              </li>
              <li>
                <Link
                  className="hover:text-primary transition-colors flex items-center gap-1.5"
                  href={`${prefiks}/kontak`}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  Konsultasi Beasiswa & Biaya
                </Link>
              </li>
            </ul>
          </div>

          {/* Kolom 4: Hubungi Kami */}
          <div className="space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-foreground">
              Hubungi Kami
            </h4>
            <div className="space-y-2.5 text-sm text-muted-foreground">
              {profil.alamat ? (
                <p className="flex items-start gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                  <span>{profil.alamat}</span>
                </p>
              ) : null}
              {profil.telepon ? (
                <p className="flex items-center gap-2">
                  <Phone className="h-4 w-4 shrink-0 text-primary" />
                  <a
                    className="hover:text-primary"
                    href={`tel:${profil.telepon}`}
                  >
                    {profil.telepon}
                  </a>
                </p>
              ) : null}
              {profil.email ? (
                <p className="flex items-center gap-2">
                  <Mail className="h-4 w-4 shrink-0 text-primary" />
                  <a
                    className="hover:text-primary"
                    href={`mailto:${profil.email}`}
                  >
                    {profil.email}
                  </a>
                </p>
              ) : null}
              {jamLayanan ? (
                <div className="rounded-lg bg-muted p-3 text-xs space-y-1 mt-2">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Clock className="h-3.5 w-3.5 text-secondary" />
                    <span>Jam Layanan Sekretariat:</span>
                  </div>
                  <p className="whitespace-pre-line">{jamLayanan}</p>
                </div>
              ) : null}
              <MediaSosial konten={konten} nama={nama} className="pt-2" />
            </div>
          </div>
        </div>

        {/* Baris Bawah */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground text-center sm:text-left">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4">
            <p>
              © {tahun} {nama}. Hak Cipta Dilindungi Undang-Undang.
            </p>
            <Link
              href="/kebijakan-privasi"
              className="hover:text-primary transition-colors underline-offset-4 hover:underline"
            >
              Kebijakan Privasi
            </Link>
          </div>
          {slogan ? (
            <p className="font-medium text-foreground">{slogan}</p>
          ) : null}
        </div>
      </div>
    </footer>
  );
}

export function ProfilBelumLengkap() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-muted p-6 text-sm text-muted-foreground leading-relaxed">
      Informasi sekolah belum dilengkapi. Administrator dapat melengkapinya
      melalui menu Pengaturan di panel admin, dan halaman publik akan
      menyesuaikan secara otomatis.
    </div>
  );
}
