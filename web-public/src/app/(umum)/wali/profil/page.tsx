import { KeyRound, User } from "lucide-react";
import Link from "next/link";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import { bacaProfilAnak } from "@/lib/services/wali-data";
import { PesanGagal } from "../PesanGagal";

export default async function HalamanProfil() {
  const sesi = await wajibSesiWaliSiap();

  let profil: Awaited<ReturnType<typeof bacaProfilAnak>>;
  try {
    profil = await bacaProfilAnak(await getReadyPublicDatabase(), sesi.idSiswa);
  } catch (error) {
    console.error("[web-public] gagal membaca profil anak:", error);
    return <PesanGagal konteks="Profil anak" />;
  }

  if (!profil) return <PesanGagal konteks="Profil anak" />;

  const baris = [
    { label: "Nama Lengkap", nilai: profil.namaLengkap },
    { label: "NIS", nilai: profil.nis },
    { label: "NISN", nilai: profil.nisn },
    { label: "Rombongan Belajar", nilai: profil.namaRombel },
    { label: "Nama Orang Tua / Wali", nilai: profil.namaWali },
  ].filter((item) => item.nilai);

  return (
    <main className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Identitas Siswa &amp; Keamanan Akun
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Profil Anak
        </h1>
      </header>

      <section className="portal-card overflow-hidden">
        <div className="flex items-center gap-4 border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] px-6 py-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-amber-600 text-white shadow-sm">
            <User className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-foreground">
              {profil.namaLengkap}
            </h2>
            {profil.namaRombel ? (
              <p className="text-xs font-medium text-muted-foreground">
                {profil.namaRombel}
              </p>
            ) : null}
          </div>
        </div>

        <dl className="divide-y divide-[var(--portal-border)] px-6">
          {baris.map((item) => (
            <div
              className="grid gap-1 py-4 sm:grid-cols-3 sm:items-center"
              key={item.label}
            >
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {item.label}
              </dt>
              <dd className="text-sm font-medium text-foreground sm:col-span-2">
                {item.nilai}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="portal-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="max-w-lg">
          <h2 className="text-sm font-bold text-foreground">
            Keamanan &amp; Pembaruan Data
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Perubahan data identitas anak dilakukan oleh sekolah. Bila ada data
            yang tidak sesuai, silakan hubungi wali kelas.
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-xs transition hover:opacity-95"
          href="/wali/ganti-password"
        >
          <KeyRound className="h-4 w-4" />
          <span>Ganti Kata Sandi</span>
        </Link>
      </section>
    </main>
  );
}
