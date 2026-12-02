"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  PERINGATAN,
  pesanGalat,
  TOMBOL,
  TOMBOL_UTAMA,
} from "@/components/kepegawaian/gaya";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  cancelSlipEmailGateway,
  drainSlipEmailGateway,
  enqueueSlipEmailGateway,
  getSlipEmailRunStatusGateway,
} from "@/lib/gateways/payroll-slip-email";
import { describeMailFailure } from "@/lib/mail/mail-config";
import {
  IZIN_SLIP_EMAIL_KIRIM,
  type SlipEmailItemRingkas,
  type SlipEmailRunStatus,
} from "@/lib/validations/payroll-slip-email";

interface PanelSlipEmailRunProps {
  runId: string;
  runStatus: string;
  onStatusChanged?: () => void;
}

function toneStatus(
  status?: string,
): "success" | "warning" | "danger" | "info" | "neutral" {
  switch (status) {
    case "Terkirim":
      return "success";
    case "Menunggu":
      return "info";
    case "Gagal":
      return "danger";
    case "Tanpa Email":
      return "warning";
    default:
      return "neutral";
  }
}

/**
 * Panel pemantauan & kontrol kirim manual email slip gaji pada halaman
 * detail batch payroll (Web/Desktop).
 */
export function PanelSlipEmailRun({
  runId,
  runStatus,
  onStatusChanged,
}: PanelSlipEmailRunProps) {
  const { user } = useAuth();
  const bolehKirim = hasPermission(user, IZIN_SLIP_EMAIL_KIRIM);

  const [data, setData] = useState<SlipEmailRunStatus | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [tampilRiwayat, setTampilRiwayat] = useState(false);
  const [konfirmasiBatch, setKonfirmasiBatch] = useState(false);
  const [konfirmasiItem, setKonfirmasiItem] =
    useState<SlipEmailItemRingkas | null>(null);
  const [umpan, setUmpan] = useState<{
    tone: "success" | "error" | "warning";
    pesan: string;
  } | null>(null);
  const isSubmittingRef = useRef(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    setGalatMuat(null);
    try {
      setData(await getSlipEmailRunStatusGateway(runId));
    } catch (error) {
      setGalatMuat(pesanGalat(error));
    } finally {
      setMemuat(false);
    }
  }, [runId]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const jalankanKurasSekarang = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setUmpan(null);
    try {
      const hasil = await drainSlipEmailGateway(true);
      await muat();
      onStatusChanged?.();
      if (hasil.dihentikanGlobal) {
        const saran = describeMailFailure(hasil.pesanHenti);
        setUmpan({
          tone: "warning",
          pesan: `Pengiriman dihentikan sementara (${hasil.terkirim} terkirim). ${saran || hasil.pesanHenti}`,
        });
      } else {
        setUmpan({
          tone: "success",
          pesan: `Antrean diproses: ${hasil.terkirim} terkirim, ${hasil.gagal} gagal.`,
        });
      }
    } catch (error) {
      setUmpan({ tone: "error", pesan: pesanGalat(error) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  };

  const kirimMassal = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setUmpan(null);
    try {
      const enq = await enqueueSlipEmailGateway({
        runId,
        hanyaBelumTerkirim: true,
      });
      setKonfirmasiBatch(false);
      let info = `Diantrekan ${enq.diantre} slip`;
      if (enq.tanpaEmail > 0) info += `, ${enq.tanpaEmail} tanpa email`;
      if (enq.diantre > 0) {
        const drain = await drainSlipEmailGateway(true);
        if (drain.dihentikanGlobal) {
          const saran = describeMailFailure(drain.pesanHenti);
          setUmpan({
            tone: "warning",
            pesan: `${info}. Terkirim ${drain.terkirim}, lalu dihentikan sementara: ${saran || drain.pesanHenti}`,
          });
        } else {
          setUmpan({
            tone: "success",
            pesan: `${info}. Langsung terkirim ${drain.terkirim} email${drain.gagal > 0 ? `, ${drain.gagal} gagal` : ""}.`,
          });
        }
      } else {
        setUmpan({
          tone: "warning",
          pesan: `${info}. Tidak ada email siap kirim baru.`,
        });
      }
      await muat();
      onStatusChanged?.();
    } catch (error) {
      setUmpan({ tone: "error", pesan: pesanGalat(error) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  };

  const kirimSatu = async (item: SlipEmailItemRingkas) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setUmpan(null);
    try {
      const enq = await enqueueSlipEmailGateway({
        runId,
        payrollItemId: item.payrollItemId,
      });
      setKonfirmasiItem(null);
      if (enq.diantre > 0) {
        const drain = await drainSlipEmailGateway(true);
        if (drain.dihentikanGlobal) {
          const saran = describeMailFailure(drain.pesanHenti);
          setUmpan({
            tone: "warning",
            pesan: `Slip ${item.namaKaryawan} masuk antrean, namun pengiriman tertunda: ${saran || drain.pesanHenti}`,
          });
        } else {
          setUmpan({
            tone: "success",
            pesan: `Slip ${item.namaKaryawan} diproses (${drain.terkirim} terkirim, ${drain.gagal} gagal).`,
          });
        }
      } else {
        setUmpan({
          tone: "warning",
          pesan: `${item.namaKaryawan} ditandai Tanpa Email. Lengkapi emailnya di data Guru/Karyawan terlebih dulu.`,
        });
      }
      await muat();
      onStatusChanged?.();
    } catch (error) {
      setUmpan({ tone: "error", pesan: pesanGalat(error) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  };

  const batalkanBaris = async (idKirim: string) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(true);
    setUmpan(null);
    try {
      await cancelSlipEmailGateway(idKirim);
      setUmpan({
        tone: "success",
        pesan: "Antrean email berhasil dibatalkan.",
      });
      await muat();
    } catch (error) {
      setUmpan({ tone: "error", pesan: pesanGalat(error) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  };

  if (runStatus !== "PAID") {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-300">
        Pengiriman email slip gaji hanya tersedia sesudah batch payroll
        berstatus <strong>PAID</strong> (dibayar dan terkunci).
      </div>
    );
  }

  if (memuat && !data) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">
        Memuat status pengiriman email slip gaji...
      </div>
    );
  }

  if (galatMuat && !data) {
    return (
      <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200">
        <p>{galatMuat}</p>
        <button type="button" onClick={() => void muat()} className={TOMBOL}>
          Coba muat ulang
        </button>
      </div>
    );
  }

  const ringkasan = data?.ringkasan;
  const siapKirimBatch = (data?.items ?? []).filter(
    (it) =>
      it.emailValid &&
      it.terakhir?.status !== "Terkirim" &&
      it.terakhir?.status !== "Menunggu",
  );
  const tanpaEmailBatch = (data?.items ?? []).filter(
    (it) => !it.emailValid && it.terakhir?.status !== "Terkirim",
  );

  return (
    <div className="space-y-4">
      {umpan ? (
        <FeedbackBanner tone={umpan.tone} onDismiss={() => setUmpan(null)}>
          {umpan.pesan}
        </FeedbackBanner>
      ) : null}

      {data && !data.mailSiap ? (
        <p className={PERINGATAN}>
          <strong>Email Sistem belum dikonfigurasi/aktif.</strong> Aktifkan
          Brevo atau Resend di{" "}
          <strong>Pengaturan &gt; Notifikasi &amp; Email</strong> sebelum
          mengirim slip gaji.
        </p>
      ) : null}

      {ringkasan ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="text-xs font-semibold uppercase text-slate-400">
              Total Pegawai
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-white">
              {ringkasan.totalKaryawan}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="text-xs font-semibold uppercase text-slate-400">
              Terkirim
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-400">
              {ringkasan.terkirim}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="text-xs font-semibold uppercase text-slate-400">
              Menunggu
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-cyan-300">
              {ringkasan.menunggu}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="text-xs font-semibold uppercase text-slate-400">
              Gagal
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-rose-400">
              {ringkasan.gagal}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="text-xs font-semibold uppercase text-slate-400">
              Tanpa Email
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-amber-300">
              {ringkasan.tanpaEmail}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          Kirim otomatis saat PAID:{" "}
          <strong className="text-slate-200">
            {data?.otomatisAktif ? "Aktif" : "Nonaktif"}
          </strong>{" "}
          (diatur di Pengaturan &gt; Gaji &amp; Pajak).
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void muat()}
            disabled={memuat || sibuk}
            className={TOMBOL}
          >
            Muat ulang
          </button>
          {bolehKirim && (ringkasan?.menunggu ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => void jalankanKurasSekarang()}
              disabled={sibuk}
              data-konfirmasi="Proses maksimal 20 antrean email slip gaji sekarang?"
              className={TOMBOL}
            >
              {sibuk ? "Memproses..." : "Proses antrean sekarang"}
            </button>
          ) : null}
          {bolehKirim ? (
            <button
              type="button"
              onClick={() => setKonfirmasiBatch(true)}
              disabled={sibuk || !data?.mailSiap}
              className={TOMBOL_UTAMA}
            >
              Kirim slip belum terkirim
            </button>
          ) : null}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="border-b border-slate-700/60 bg-slate-800/80 text-xs font-semibold uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Karyawan</th>
              <th className="px-4 py-3">Email Saat Ini</th>
              <th className="px-4 py-3">Status Terakhir</th>
              <th className="px-4 py-3">Keterangan</th>
              <th className="px-4 py-3 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {(data?.items ?? []).map((it) => {
              const last = it.terakhir;
              const saran = last?.lastError
                ? describeMailFailure(last.lastError)
                : "";
              return (
                <tr key={it.payrollItemId} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-medium text-slate-200">
                    <div>{it.namaKaryawan}</div>
                    <div className="font-mono text-xs text-slate-500">
                      {it.idKaryawan}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {it.emailValid ? (
                      <span className="text-slate-200">{it.emailSaatIni}</span>
                    ) : (
                      <span className="text-amber-300">
                        {it.emailSaatIni
                          ? `${it.emailSaatIni} (format tidak valid)`
                          : "Belum diisi"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={toneStatus(last?.status)}>
                      {last
                        ? last.status
                        : it.emailValid
                          ? "Belum Dikirim"
                          : "Tanpa Email"}
                    </StatusBadge>
                    {last?.terkirim ? (
                      <div className="mt-1 text-[11px] text-slate-400">
                        Terkirim {last.terkirim} WIB
                      </div>
                    ) : null}
                  </td>
                  <td className="max-w-xs px-4 py-3 text-xs text-slate-400">
                    {last ? (
                      <div className="space-y-0.5">
                        <div>
                          {last.jenis}
                          {last.emailTujuan ? ` → ${last.emailTujuan}` : ""}
                          {last.attemptCount > 0
                            ? ` (percobaan ${last.attemptCount})`
                            : ""}
                        </div>
                        {saran ? (
                          <div className="font-semibold text-amber-200">
                            {saran}
                          </div>
                        ) : null}
                        {last.lastError ? (
                          <div className="break-words text-rose-300">
                            {last.lastError}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <span>-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {bolehKirim ? (
                      last?.status === "Menunggu" ? (
                        <button
                          type="button"
                          onClick={() => void batalkanBaris(last.idKirim)}
                          disabled={sibuk}
                          data-konfirmasi={`Batalkan antrean email slip untuk ${it.namaKaryawan}?`}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          Batalkan
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setKonfirmasiItem(it)}
                          disabled={sibuk || !data?.mailSiap}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                        >
                          <Icon name="arrow-right" className="size-3.5" />
                          {last?.status === "Terkirim"
                            ? "Kirim ulang"
                            : "Kirim"}
                        </button>
                      )
                    ) : (
                      <span className="text-xs text-slate-500">-</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(data?.riwayat.length ?? 0) > 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <button
            type="button"
            onClick={() => setTampilRiwayat((prev) => !prev)}
            className="text-xs font-bold text-slate-300 hover:text-white"
          >
            {tampilRiwayat ? "Sembunyikan" : "Tampilkan"} riwayat lengkap (
            {data?.riwayat.length} catatan)
          </button>
          {tampilRiwayat ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Waktu (WIB)</th>
                    <th className="py-2 pr-3">Karyawan</th>
                    <th className="py-2 pr-3">Tujuan</th>
                    <th className="py-2 pr-3">Jenis</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Pemicu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data?.riwayat.map((r) => (
                    <tr key={r.idKirim}>
                      <td className="py-2 pr-3 font-mono">{r.dibuat}</td>
                      <td className="py-2 pr-3">{r.namaKaryawan}</td>
                      <td className="py-2 pr-3 font-mono">
                        {r.emailTujuan || "-"}
                      </td>
                      <td className="py-2 pr-3">{r.jenis}</td>
                      <td className="py-2 pr-3">{r.status}</td>
                      <td className="py-2">{r.dipicuOleh || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {konfirmasiBatch ? (
        <Modal
          title="Konfirmasi Kirim Email Slip Gaji"
          titleId="modal-konfirmasi-kirim-slip-batch"
          onClose={() => setKonfirmasiBatch(false)}
        >
          <div className="space-y-4 text-sm text-slate-300">
            <p>
              Sistem akan mengantrekan dan mengirim slip gaji batch{" "}
              <strong className="font-mono text-white">{runId}</strong> ke
              alamat email masing-masing pegawai yang belum terkirim:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-300">
              <li>
                Siap kirim (email valid):{" "}
                <strong className="text-emerald-300">
                  {siapKirimBatch.length} pegawai
                </strong>
              </li>
              <li>
                Tanpa email / format tidak valid:{" "}
                <strong className="text-amber-300">
                  {tanpaEmailBatch.length} pegawai
                </strong>{" "}
                (akan ditandai Tanpa Email)
              </li>
            </ul>
            <p className={PERINGATAN}>
              Email yang sudah terkirim memuat rincian nominal gaji pribadi dan{" "}
              <strong>tidak dapat ditarik kembali</strong>. Pastikan alamat
              email pegawai sudah benar.
            </p>
            <div className="flex justify-end gap-2 border-t border-slate-700 pt-3">
              <button
                type="button"
                onClick={() => setKonfirmasiBatch(false)}
                className={TOMBOL}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void kirimMassal()}
                disabled={sibuk}
                className={TOMBOL_UTAMA}
              >
                {sibuk ? "Mengirim..." : "Ya, Kirim Sekarang"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {konfirmasiItem ? (
        <Modal
          title={`Kirim Slip: ${konfirmasiItem.namaKaryawan}`}
          titleId="modal-konfirmasi-kirim-slip-item"
          onClose={() => setKonfirmasiItem(null)}
        >
          <div className="space-y-4 text-sm text-slate-300">
            {konfirmasiItem.emailValid ? (
              <p>
                Kirim slip gaji periode batch{" "}
                <strong className="font-mono text-white">{runId}</strong> ke{" "}
                <strong className="font-mono text-emerald-300">
                  {konfirmasiItem.emailSaatIni}
                </strong>
                ?
              </p>
            ) : (
              <p className={PERINGATAN}>
                Pegawai ini belum memiliki email valid di data Guru/Karyawan.
                Lengkapi emailnya terlebih dulu sebelum mengirim.
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-700 pt-3">
              <button
                type="button"
                onClick={() => setKonfirmasiItem(null)}
                className={TOMBOL}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void kirimSatu(konfirmasiItem)}
                disabled={sibuk || !konfirmasiItem.emailValid}
                className={TOMBOL_UTAMA}
              >
                {sibuk ? "Mengirim..." : "Kirim Email"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
