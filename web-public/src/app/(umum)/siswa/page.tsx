import { ShieldCheck } from "lucide-react";
import { headers } from "next/headers";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { HEADER_LISENSI } from "@/lib/server/license-gate";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { ambilSesiSiswa } from "@/lib/server/siswa-session";
import {
  cekSkemaPelaksanaanUjian,
  daftarUjianSiswa,
} from "@/lib/services/ujian-siswa";
import { DaftarUjianSiswa } from "./DaftarUjianSiswa";
import { FormMasukSiswa } from "./FormMasukSiswa";

export default async function HalamanPortalSiswa() {
  const sesi = await ambilSesiSiswa();

  if (!sesi) {
    return (
      <main className="mx-auto max-w-md py-4">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold text-foreground">
            Portal Ujian Siswa
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Masuk menggunakan NIPD/NISN dan kata sandi dari Kartu Peserta Ujian
            Anda untuk mengikuti kuis atau ulangan sekolah.
          </p>
          <div className="mt-6">
            <FormMasukSiswa />
          </div>
        </div>
      </main>
    );
  }

  const client = await getReadyPublicDatabase();
  const modeBacaSaja = (await headers()).get(HEADER_LISENSI) === "baca-saja";
  const taRes = await client.execute(
    `SELECT nama_tahun, semester
       FROM akademik_tahun_ajaran
      WHERE is_aktif = 1
      LIMIT 1;`,
  );
  const ta = taRes.rows[0];

  let daftarUjian = null;
  let skemaSiap = true;
  try {
    await cekSkemaPelaksanaanUjian(client);
    daftarUjian = await daftarUjianSiswa(client, sesi.idSiswa, sesi.idRombel);
  } catch (error) {
    if (error instanceof SchemaNotReadyError) {
      skemaSiap = false;
    } else {
      throw error;
    }
  }

  return (
    <main className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Identitas Peserta Ujian
            </p>
            <h1 className="mt-1 text-xl font-bold text-foreground">
              {sesi.namaSiswa}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {sesi.rombel || "Rombel aktif"}
              {ta
                ? ` · ${String(ta.nama_tahun ?? "")} (${String(ta.semester ?? "")})`
                : ""}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Akun Ujian Aktif</span>
          </span>
        </div>
      </section>

      {!skemaSiap || !daftarUjian ? (
        <section className="rounded-2xl border border-dashed border-border bg-card p-6 text-center sm:p-8">
          <h2 className="text-base font-semibold text-foreground">
            Jadwal Ujian Belum Tersedia
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
            Modul pelaksanaan ujian sekolah sedang disiapkan. Silakan coba lagi
            beberapa saat lagi.
          </p>
        </section>
      ) : (
        <DaftarUjianSiswa dataAwal={daftarUjian} modeBacaSaja={modeBacaSaja} />
      )}
    </main>
  );
}
