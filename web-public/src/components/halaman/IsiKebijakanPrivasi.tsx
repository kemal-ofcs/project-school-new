import { Mail, MapPin, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { KepalaHalaman } from "@/components/KepalaHalaman";
import { PRIVACY_POLICY } from "@/lib/constants/privacy-policy";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";

/**
 * Halaman Kebijakan Privasi publik untuk Situs Sekolah (`web-public`).
 */
export async function IsiKebijakanPrivasi() {
  const hasilProfil = await muatProfilSekolah();
  const profil =
    hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();
  const namaSekolah = namaTampil(profil);

  return (
    <main>
      <KepalaHalaman
        label="Pelindungan Data Pribadi (PSE)"
        judul="Kebijakan Privasi"
      >
        Transparansi pengelolaan Data Pribadi pada situs publik dan aplikasi{" "}
        {PRIVACY_POLICY.appName} oleh {PRIVACY_POLICY.providerName} (berlaku
        sejak {PRIVACY_POLICY.effectiveDate}).
      </KepalaHalaman>

      <div className="mx-auto max-w-4xl px-6 py-12 sm:py-16 space-y-10">
        <p className="text-sm sm:text-base leading-relaxed text-foreground">
          {PRIVACY_POLICY.ringkasan}
        </p>

        {profil.namaSekolah ? (
          <div className="rounded-2xl border border-border bg-muted/60 p-5 text-sm leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">{namaSekolah}</span>{" "}
            bertindak sebagai Pengendali Data atas data civitas akademika dan
            pendaftar pada situs ini, menggunakan sistem elektronik{" "}
            <span className="font-semibold text-foreground">
              {PRIVACY_POLICY.appName}
            </span>{" "}
            yang diselenggarakan oleh {PRIVACY_POLICY.providerName}.
          </div>
        ) : null}

        <section
          aria-labelledby="identitas-pse-publik"
          className="rounded-2xl border border-border bg-card p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
            <h2
              id="identitas-pse-publik"
              className="text-lg font-bold text-foreground"
            >
              Identitas Penyelenggara Sistem Elektronik (PSE) &amp; Kontak PDP
            </h2>
          </div>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Penyelenggara (PSE)
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {PRIVACY_POLICY.providerName}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Pejabat Penanggung Jawab PDP (DPO)
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {PRIVACY_POLICY.dpoTitle}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Email Resmi Aduan &amp; Privasi
              </dt>
              <dd className="mt-1">
                <a
                  href={`mailto:${PRIVACY_POLICY.email}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4"
                >
                  <Mail className="h-4 w-4 shrink-0" />
                  <span>{PRIVACY_POLICY.email}</span>
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Telepon / WhatsApp Resmi
              </dt>
              <dd className="mt-1">
                <a
                  href={PRIVACY_POLICY.phoneHref}
                  className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4"
                >
                  <Phone className="h-4 w-4 shrink-0" />
                  <span>{PRIVACY_POLICY.phoneDisplay}</span>
                </a>
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Alamat Pemrosesan
              </dt>
              <dd className="mt-1 inline-flex items-center gap-1.5 font-medium text-foreground">
                <MapPin className="h-4 w-4 shrink-0 text-primary" />
                <span>{PRIVACY_POLICY.address}</span>
              </dd>
            </div>
          </dl>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-foreground">Dasar Hukum</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
            {PRIVACY_POLICY.dasarHukum.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-foreground">
            Kategori Data Pribadi yang Dikumpulkan
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead className="border-b border-border bg-muted/60">
                <tr>
                  <th className="px-4 py-3 font-bold text-foreground">
                    Kelompok Data
                  </th>
                  <th className="px-4 py-3 font-bold text-foreground">
                    Rincian Data dalam Sistem
                  </th>
                  <th className="px-4 py-3 font-bold text-foreground">
                    Tujuan Pemrosesan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {PRIVACY_POLICY.kategoriData.map((row) => (
                  <tr key={row.kategori} className="align-top">
                    <td className="px-4 py-3 font-semibold text-foreground">
                      {row.kategori}
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-muted-foreground">
                      {row.rincian}
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-muted-foreground">
                      {row.tujuan}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-foreground">
            Izin Akses Perangkat
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {PRIVACY_POLICY.izinPerangkat.map((item) => (
              <div
                key={item.izin}
                className="rounded-2xl border border-border bg-card p-5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">
                    {item.izin}
                  </h3>
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {item.platform}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {item.kegunaan}
                </p>
              </div>
            ))}
          </div>
        </section>

        {PRIVACY_POLICY.bab.map((section) => (
          <section key={section.id} id={section.id} className="space-y-3">
            <h2 className="text-xl font-bold text-foreground">
              {section.judul}
            </h2>
            {section.paragraf.map((p) => (
              <p
                key={p}
                className="text-sm leading-relaxed text-muted-foreground"
              >
                {p}
              </p>
            ))}
            {section.poin && section.poin.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                {section.poin.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}

        <div className="border-t border-border pt-6 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Versi {PRIVACY_POLICY.version} &middot; Diperbarui{" "}
            {PRIVACY_POLICY.effectiveDate}
          </span>
          <Link
            href="/kontak"
            className="font-semibold text-primary hover:underline underline-offset-4"
          >
            Hubungi Layanan Sekolah
          </Link>
        </div>
      </div>
    </main>
  );
}
