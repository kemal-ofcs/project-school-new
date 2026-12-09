import Link from "next/link";
import type { ReactNode } from "react";
import {
  PRIVACY_POLICY,
  type PrivacyPolicyDocument,
} from "@/lib/constants/privacy-policy";

interface PrivacyPolicyViewProps {
  policy?: PrivacyPolicyDocument;
  themeToggle?: ReactNode;
  backHref?: string;
  backLabel?: string;
}

/**
 * Tampilan Kebijakan Privasi publik untuk `web-desktop` dan `mobile`.
 *
 * Sengaja memakai kelas semantik `.login-*` dari `globals.css` kedua
 * workspace agar tampilan gelap/terang tetap konsisten tanpa melanggar aturan
 * kontras (`audit:kontras`). Komponen `ThemeToggle` disuntikkan lewat prop
 * karena lokasi dan props-nya berbeda antara `web-desktop` dan `mobile`.
 */
export function PrivacyPolicyView({
  policy = PRIVACY_POLICY,
  themeToggle,
  backHref = "/login",
  backLabel = "Kembali ke halaman masuk",
}: PrivacyPolicyViewProps) {
  return (
    <main className="login-shell min-h-screen px-4 py-6 sm:px-6 lg:px-10 font-sans">
      <div className="login-frame mx-auto w-full max-w-5xl overflow-hidden rounded-3xl">
        <header className="login-hero px-6 py-8 sm:px-10 sm:py-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={backHref}
              className="login-chip inline-flex min-h-10 items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <span aria-hidden="true">&larr;</span>
              <span>{backLabel}</span>
            </Link>
            {themeToggle ? <div className="shrink-0">{themeToggle}</div> : null}
          </div>

          <div className="mt-6 space-y-2">
            <p className="login-hero-sub text-xs font-bold uppercase tracking-[0.2em]">
              PSE Lingkup Privat &middot; UU No. 27 Tahun 2022 (UU PDP)
            </p>
            <h1 className="login-hero-title text-2xl sm:text-4xl font-extrabold tracking-tight">
              Kebijakan Privasi
            </h1>
            <p className="login-hero-name text-sm sm:text-base opacity-90">
              {policy.appName}, diselenggarakan oleh{" "}
              <span className="font-semibold">{policy.providerName}</span>
            </p>
            <p className="text-xs opacity-80">
              Versi {policy.version} &middot; Berlaku sejak{" "}
              {policy.effectiveDate}
            </p>
          </div>
        </header>

        <div className="login-panel px-6 py-8 sm:px-10 sm:py-10 space-y-8">
          <p className="text-sm sm:text-base leading-relaxed">
            {policy.ringkasan}
          </p>

          <section
            aria-labelledby="identitas-pse"
            className="rounded-2xl border border-slate-500/20 bg-slate-500/5 p-5 space-y-3"
          >
            <h2
              id="identitas-pse"
              className="login-heading text-base font-bold"
            >
              Identitas Penyelenggara Sistem Elektronik (PSE) &amp; Kontak PDP
            </h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="login-muted text-xs font-semibold uppercase tracking-wider">
                  Penyelenggara (PSE)
                </dt>
                <dd className="mt-0.5 font-medium">{policy.providerName}</dd>
              </div>
              <div>
                <dt className="login-muted text-xs font-semibold uppercase tracking-wider">
                  Pejabat Penanggung Jawab PDP (DPO)
                </dt>
                <dd className="mt-0.5 font-medium">{policy.dpoTitle}</dd>
              </div>
              <div>
                <dt className="login-muted text-xs font-semibold uppercase tracking-wider">
                  Email Resmi Aduan &amp; Privasi
                </dt>
                <dd className="mt-0.5">
                  <a
                    href={`mailto:${policy.email}`}
                    className="login-link font-semibold underline-offset-4 hover:underline"
                  >
                    {policy.email}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="login-muted text-xs font-semibold uppercase tracking-wider">
                  Telepon / WhatsApp Resmi
                </dt>
                <dd className="mt-0.5">
                  <a
                    href={policy.phoneHref}
                    className="login-link font-semibold underline-offset-4 hover:underline"
                  >
                    {policy.phoneDisplay}
                  </a>
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="login-muted text-xs font-semibold uppercase tracking-wider">
                  Alamat Pemrosesan
                </dt>
                <dd className="mt-0.5 font-medium">{policy.address}</dd>
              </div>
            </dl>
          </section>

          <nav
            aria-label="Daftar isi kebijakan privasi"
            className="rounded-2xl border border-slate-500/20 bg-slate-500/5 p-5"
          >
            <p className="login-heading text-sm font-bold">Daftar Isi</p>
            <ul className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <li>
                <a href="#dasar-hukum" className="login-link hover:underline">
                  Dasar Hukum
                </a>
              </li>
              <li>
                <a href="#kategori-data" className="login-link hover:underline">
                  Kategori Data Pribadi yang Dikumpulkan
                </a>
              </li>
              <li>
                <a
                  href="#izin-perangkat"
                  className="login-link hover:underline"
                >
                  Izin Akses Perangkat
                </a>
              </li>
              {policy.bab.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="login-link hover:underline"
                  >
                    {item.judul}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <section id="dasar-hukum" className="space-y-3 scroll-mt-6">
            <h2 className="login-heading text-lg font-bold">Dasar Hukum</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed">
              {policy.dasarHukum.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section id="kategori-data" className="space-y-3 scroll-mt-6">
            <h2 className="login-heading text-lg font-bold">
              Kategori Data Pribadi yang Dikumpulkan
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-slate-500/20">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead className="border-b border-slate-500/20 bg-slate-500/10">
                  <tr>
                    <th className="px-4 py-3 font-bold">Kelompok Data</th>
                    <th className="px-4 py-3 font-bold">
                      Rincian Data dalam Sistem
                    </th>
                    <th className="px-4 py-3 font-bold">Tujuan Pemrosesan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/15">
                  {policy.kategoriData.map((row) => (
                    <tr key={row.kategori} className="align-top">
                      <td className="px-4 py-3 font-semibold">
                        {row.kategori}
                      </td>
                      <td className="px-4 py-3 leading-relaxed">
                        {row.rincian}
                      </td>
                      <td className="px-4 py-3 leading-relaxed">
                        {row.tujuan}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="izin-perangkat" className="space-y-3 scroll-mt-6">
            <h2 className="login-heading text-lg font-bold">
              Izin Akses Perangkat
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {policy.izinPerangkat.map((item) => (
                <div
                  key={item.izin}
                  className="rounded-2xl border border-slate-500/20 bg-slate-500/5 p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="login-heading text-sm font-bold">
                      {item.izin}
                    </h3>
                    <span className="login-muted text-[11px] font-semibold">
                      {item.platform}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    {item.kegunaan}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {policy.bab.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="space-y-3 scroll-mt-6"
            >
              <h2 className="login-heading text-lg font-bold">
                {section.judul}
              </h2>
              {section.paragraf.map((p) => (
                <p key={p} className="text-sm leading-relaxed">
                  {p}
                </p>
              ))}
              {section.poin && section.poin.length > 0 ? (
                <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed">
                  {section.poin.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}

          <footer className="border-t border-slate-500/20 pt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs login-muted">
            <p>
              {policy.appName} &middot; {policy.providerName} &middot;{" "}
              {policy.address}
            </p>
            <Link
              href={backHref}
              className="login-link font-semibold underline-offset-4 hover:underline"
            >
              {backLabel}
            </Link>
          </footer>
        </div>
      </div>
    </main>
  );
}
