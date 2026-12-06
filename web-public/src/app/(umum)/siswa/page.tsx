import { ClipboardCheck, ShieldCheck } from "lucide-react";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { ambilSesiSiswa } from "@/lib/server/siswa-session";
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
  const taRes = await client.execute(
    `SELECT nama_tahun, semester
       FROM akademik_tahun_ajaran
      WHERE is_aktif = 1
      LIMIT 1;`,
  );
  const ta = taRes.rows[0];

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

      <section className="rounded-2xl border border-dashed border-border bg-card p-6 text-center sm:p-8">
        <ClipboardCheck className="mx-auto h-9 w-9 text-muted-foreground" />
        <h2 className="mt-3 text-base font-semibold text-foreground">
          Belum Ada Jadwal Ujian Aktif
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
          Daftar kuis dan ujian yang dijadwalkan guru untuk kelas{" "}
          <strong>{sesi.rombel || "Anda"}</strong> akan tampil di halaman ini
          begitu ujian diterbitkan.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-foreground">
          Panduan Singkat Pengerjaan Ujian
        </h2>
        <ul className="mt-2.5 space-y-1.5 text-sm text-muted-foreground">
          <li>
            1. Waktu ujian mengikuti jam server sekolah, pastikan mulai tepat
            waktu.
          </li>
          <li>
            2. Jawaban tersimpan otomatis setiap perpindahan nomor soal dan aman
            saat koneksi terputus sesaat.
          </li>
          <li>
            3. Tetap berada di halaman ujian selama pengerjaan berlangsung.
          </li>
        </ul>
      </section>
    </main>
  );
}
