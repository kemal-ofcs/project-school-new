import { CheckCircle2, Receipt, Wallet } from "lucide-react";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { wajibSesiWaliSiap } from "@/lib/server/wali-session";
import {
  bacaTagihanAnak,
  labelPeriode,
  portalTagihanAktif,
  RIWAYAT_KUITANSI_BULAN,
  rupiah,
  type TagihanAnak,
  tanggalTampil,
} from "@/lib/services/wali-tagihan";
import { PesanGagal } from "../PesanGagal";

/**
 * Tunggakan, saldo titipan, dan riwayat kuitansi anak (Fase K4c). Sama seperti
 * halaman Nilai, tiga keadaan dibedakan: belum dibuka sekolah, kosong, dan
 * gagal dibaca. Tanpa PDF: kuitansi resmi tetap dari bagian keuangan sekolah.
 */
export default async function HalamanTagihan() {
  const sesi = await wajibSesiWaliSiap();

  let aktif = false;
  let data: TagihanAnak | null = null;
  try {
    const client = await getReadyPublicDatabase();
    aktif = await portalTagihanAktif(client);
    // `idSiswa` dari SESI, tidak pernah dari permintaan.
    if (aktif) data = await bacaTagihanAnak(client, sesi.idSiswa);
  } catch (error) {
    console.error("[web-public] gagal membaca tagihan anak:", error);
    return <PesanGagal konteks="Informasi tagihan" />;
  }

  if (!aktif || !data) {
    return (
      <main className="space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Administrasi Keuangan
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Tagihan &amp; Pembayaran
          </h1>
        </header>
        <div className="portal-card border-dashed p-8 text-center text-sm leading-relaxed text-muted-foreground">
          Informasi tagihan belum dibuka sekolah di portal ini. Untuk keterangan
          tagihan, hubungi bagian keuangan sekolah.
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          Administrasi Keuangan
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          Tagihan &amp; Pembayaran
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pembayaran yang baru dicatat di sekolah bisa butuh beberapa saat
          sebelum tampil di sini.
        </p>
      </header>

      {/* Ringkasan Keuangan */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="portal-card flex items-center gap-4 p-5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              data.tunggakan.length === 0
                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                : "bg-rose-500/12 text-rose-700 dark:text-rose-300"
            }`}
          >
            {data.tunggakan.length === 0 ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <Receipt className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Total Belum Lunas
            </p>
            <p
              className={`mt-0.5 text-xl font-bold tabular-nums ${
                data.tunggakan.length === 0
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-foreground"
              }`}
            >
              {data.tunggakan.length === 0
                ? "Lunas"
                : rupiah(data.totalTunggakan)}
            </p>
          </div>
        </div>

        <div className="portal-card flex items-center gap-4 p-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Tagihan Aktif
            </p>
            <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
              {data.tunggakan.length} item
            </p>
          </div>
        </div>

        {data.saldoTitipan > 0 ? (
          <div className="portal-card flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-300">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Saldo Titipan
              </p>
              <p className="mt-0.5 text-xl font-bold text-foreground tabular-nums">
                {rupiah(data.saldoTitipan)}
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Daftar Tagihan Belum Lunas */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-foreground">
          Tagihan Belum Lunas
        </h2>
        {data.tunggakan.length === 0 ? (
          <div className="portal-card flex items-center gap-3 p-6 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>Tidak ada tagihan yang belum lunas saat ini.</span>
          </div>
        ) : (
          <div className="portal-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3.5">Tagihan</th>
                    <th className="px-5 py-3.5">Jatuh Tempo</th>
                    <th className="px-5 py-3.5 text-right">Sisa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--portal-border)]">
                  {data.tunggakan.map((item, indeks) => (
                    <tr
                      className="transition-colors hover:bg-[var(--portal-subtle)]/70"
                      key={`${item.namaTagihan}-${item.periode}-${indeks}`}
                    >
                      <td className="px-5 py-3.5 font-semibold text-foreground">
                        {[item.namaTagihan, labelPeriode(item.periode)]
                          .filter(Boolean)
                          .join(" ")}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-muted-foreground">
                            {item.jatuhTempo
                              ? tanggalTampil(item.jatuhTempo)
                              : "-"}
                          </span>
                          {item.terlambat ? (
                            <span className="rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
                              Lewat jatuh tempo
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-foreground tabular-nums">
                        {rupiah(item.sisa)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {data.saldoTitipan > 0 ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Titipan dipakai untuk membayar tagihan atas permintaan Anda ke
            bagian keuangan sekolah.
          </p>
        ) : null}
      </section>

      {/* Riwayat Kuitansi */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-foreground">
            Riwayat Pembayaran
          </h2>
          <p className="text-xs text-muted-foreground">
            {RIWAYAT_KUITANSI_BULAN} bulan terakhir
          </p>
        </div>
        {data.kuitansi.length === 0 ? (
          <div className="portal-card border-dashed p-8 text-center text-sm text-muted-foreground">
            Belum ada pembayaran pada rentang ini.
          </div>
        ) : (
          <div className="portal-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--portal-border)] bg-[var(--portal-subtle)] text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3.5">Tanggal</th>
                    <th className="px-5 py-3.5">Nomor Kuitansi</th>
                    <th className="px-5 py-3.5">Cara Bayar</th>
                    <th className="px-5 py-3.5 text-right">Jumlah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--portal-border)]">
                  {data.kuitansi.map((item, indeks) => (
                    <tr
                      className={`transition-colors hover:bg-[var(--portal-subtle)]/70 ${
                        item.dibatalkan ? "opacity-65" : ""
                      }`}
                      key={`${item.nomor}-${item.tanggal}-${indeks}`}
                    >
                      <td className="px-5 py-3.5 text-foreground">
                        {tanggalTampil(item.tanggal)}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">
                        {item.nomor}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-foreground">
                            {item.metode === "Titipan"
                              ? "Dari titipan"
                              : item.metode}
                          </span>
                          {item.dibatalkan ? (
                            <span className="rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                              Dibatalkan
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right font-semibold tabular-nums ${
                          item.dibatalkan
                            ? "text-muted-foreground line-through"
                            : "text-foreground"
                        }`}
                      >
                        {rupiah(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
