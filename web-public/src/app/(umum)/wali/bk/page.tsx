import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  type BkAnakData,
  bacaBkAnak,
  type KasusBkAnak,
  labelKategoriBk,
  portalBkAktif,
} from "@/lib/services/wali-bk";
import { tanggalTampil } from "@/lib/services/wali-tagihan";
import { PesanGagal } from "../PesanGagal";

function KartuKasusBk({
  kasus,
  tampilkanTahun = false,
}: {
  kasus: KasusBkAnak;
  tampilkanTahun?: boolean;
}) {
  return (
    <li className="rounded-lg border border-garis p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded border border-garis px-2 py-0.5 font-medium">
            {labelKategoriBk(kasus.kategori)}
          </span>
          <span className="rounded border border-garis px-2 py-0.5 text-teks-lembut">
            {kasus.status}
          </span>
          {kasus.semester ? (
            <span className="text-teks-lembut">Semester {kasus.semester}</span>
          ) : null}
          {tampilkanTahun ? (
            <span className="text-teks-lembut">TA {kasus.namaTahun}</span>
          ) : null}
        </div>
        <span className="text-teks-lembut text-xs tabular-nums">
          {kasus.tanggal ? tanggalTampil(kasus.tanggal) : "—"}
        </span>
      </div>

      <p className="mt-3 font-medium text-sm leading-relaxed">
        {kasus.ringkasan}
      </p>

      {kasus.konselor.length > 0 ? (
        <p className="mt-1.5 text-teks-lembut text-xs">
          Konselor: {kasus.konselor.join(", ")}
        </p>
      ) : null}

      {kasus.sesi.length > 0 ? (
        <div className="mt-4 border-garis border-t pt-3">
          <p className="font-medium text-teks-lembut text-xs uppercase tracking-wide">
            Sesi Pertemuan ({kasus.sesi.length})
          </p>
          <ul className="mt-2 space-y-2.5 text-sm">
            {kasus.sesi.map((sesi) => (
              <li
                className="rounded border border-garis px-3 py-2"
                key={sesi.idSesi}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-teks-lembut">
                  <span className="tabular-nums">
                    {sesi.tanggal ? tanggalTampil(sesi.tanggal) : "—"}
                  </span>
                  {sesi.konselor ? <span>Oleh {sesi.konselor}</span> : null}
                </div>
                <p className="mt-1 text-sm">
                  {sesi.tindakLanjut ? (
                    <>
                      <span className="text-teks-lembut">Tindak lanjut: </span>
                      {sesi.tindakLanjut}
                    </>
                  ) : (
                    <span className="text-teks-lembut">
                      Belum ada catatan tindak lanjut untuk orang tua.
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 text-teks-lembut text-xs">
          Belum ada jadwal sesi pertemuan tercatat.
        </p>
      )}
    </li>
  );
}

/**
 * Ringkasan & riwayat Bimbingan Konseling anak untuk Portal Wali (Fase 1).
 * Hanya menampilkan statistik, kategori, status, ringkasan, dan tindak lanjut;
 * kronologi dan catatan konseling internal tetap disembunyikan.
 */
export default async function HalamanBkWali() {
  const sesi = await wajibSesiWaliSiap();

  let aktif = false;
  let data: BkAnakData | null = null;

  try {
    const client = await getReadyPublicDatabase();
    aktif = await portalBkAktif(client);
    // `idSiswa` selalu dari SESI, tidak pernah dari permintaan.
    if (aktif) data = await bacaBkAnak(client, sesi.idSiswa);
  } catch (error) {
    console.error("[web-public] gagal membaca BK anak:", error);
    return <PesanGagal konteks="Informasi Bimbingan Konseling" />;
  }

  if (!aktif || !data) {
    return (
      <main>
        <h1 className="font-semibold text-xl">Bimbingan Konseling</h1>
        <div className="mt-6 rounded-lg border border-garis border-dashed p-5 text-sm text-teks-lembut leading-relaxed">
          Informasi Bimbingan Konseling belum dibuka sekolah di portal ini.
          Untuk keterangan pembinaan anak, silakan hubungi wali kelas atau guru
          BK sekolah.
        </div>
      </main>
    );
  }

  const { ringkasan, kasusAktif, kasusRiwayat } = data;

  return (
    <main className="space-y-8">
      <header>
        <h1 className="font-semibold text-xl">Bimbingan Konseling</h1>
        <p className="mt-1 text-sm text-teks-lembut leading-relaxed">
          Ringkasan pembinaan dan tindak lanjut untuk kerja sama sekolah dengan
          orang tua. Catatan konseling internal tetap dijaga kerahasiaannya.
        </p>
      </header>

      <section className="rounded-lg border border-garis p-5">
        <p className="font-medium text-sm">
          {ringkasan.totalKasus === 0
            ? "Tidak ada catatan pembinaan khusus pada tahun ajaran ini."
            : `Tercatat ${ringkasan.totalKasus} kasus dengan ${ringkasan.totalSesi} sesi pembinaan${
                ringkasan.namaTahunAktif
                  ? ` pada Tahun Ajaran ${ringkasan.namaTahunAktif}`
                  : ""
              }.`}
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-teks-lembut text-xs uppercase tracking-wide">
              Per Kategori
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <div>
                <dt className="text-teks-lembut text-xs">Kedisiplinan</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perKategori.kedisiplinan}
                </dd>
              </div>
              <div>
                <dt className="text-teks-lembut text-xs">Akademik</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perKategori.akademik}
                </dd>
              </div>
              <div>
                <dt className="text-teks-lembut text-xs">Kehadiran</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perKategori.kehadiran}
                </dd>
              </div>
              <div>
                <dt className="text-teks-lembut text-xs">Sosial</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perKategori.sosial}
                </dd>
              </div>
            </dl>
          </div>

          <div>
            <p className="text-teks-lembut text-xs uppercase tracking-wide">
              Per Status
            </p>
            <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1.5 text-sm">
              <div>
                <dt className="text-teks-lembut text-xs">Terbuka</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perStatus.terbuka}
                </dd>
              </div>
              <div>
                <dt className="text-teks-lembut text-xs">Bimbingan</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perStatus.dalamBimbingan}
                </dd>
              </div>
              <div>
                <dt className="text-teks-lembut text-xs">Selesai</dt>
                <dd className="font-medium tabular-nums">
                  {ringkasan.perStatus.selesai}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <section>
        <h2 className="font-semibold text-base">
          Riwayat Pembinaan
          {ringkasan.namaTahunAktif ? ` (${ringkasan.namaTahunAktif})` : ""}
        </h2>
        {kasusAktif.length === 0 ? (
          <p className="mt-4 rounded-lg border border-garis border-dashed p-5 text-sm text-teks-lembut">
            Tidak ada catatan pembinaan khusus pada tahun ajaran ini.
          </p>
        ) : (
          <ul className="mt-4 grid gap-4">
            {kasusAktif.map((kasus) => (
              <KartuKasusBk kasus={kasus} key={kasus.idKasus} />
            ))}
          </ul>
        )}
      </section>

      {kasusRiwayat.length > 0 ? (
        <section>
          <h2 className="font-semibold text-base">
            Riwayat Tahun Ajaran Sebelumnya
          </h2>
          <ul className="mt-4 grid gap-4">
            {kasusRiwayat.map((kasus) => (
              <KartuKasusBk
                kasus={kasus}
                key={kasus.idKasus}
                tampilkanTahun={true}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
