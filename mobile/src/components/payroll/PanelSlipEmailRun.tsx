"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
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

function pesanGalat(error: unknown) {
  return error instanceof Error ? error.message : "Permintaan gagal.";
}

function kelasBadgeStatus(status?: string): string {
  switch (status) {
    case "Terkirim":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
    case "Menunggu":
      return "border-cyan-500/40 bg-cyan-500/15 text-cyan-200";
    case "Gagal":
      return "border-rose-500/40 bg-rose-500/15 text-rose-300";
    case "Tanpa Email":
      return "border-amber-500/40 bg-amber-500/15 text-amber-200";
    default:
      return "border-white/10 bg-white/5 text-slate-300";
  }
}

/**
 * Panel pemantauan dan kontrol kirim manual email slip gaji pada halaman
 * detail batch payroll Mobile (padanan Web/Desktop).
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
    type: "success" | "error" | "warning";
    message: string;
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
          type: "warning",
          message: `Pengiriman dihentikan sementara (${hasil.terkirim} terkirim). ${saran || hasil.pesanHenti}`,
        });
      } else {
        triggerHaptic("success");
        setUmpan({
          type: "success",
          message: `Antrean diproses: ${hasil.terkirim} terkirim, ${hasil.gagal} gagal.`,
        });
      }
    } catch (error) {
      triggerHaptic("error");
      setUmpan({ type: "error", message: pesanGalat(error) });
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
            type: "warning",
            message: `${info}. Terkirim ${drain.terkirim}, lalu dihentikan sementara: ${saran || drain.pesanHenti}`,
          });
        } else {
          triggerHaptic("success");
          setUmpan({
            type: "success",
            message: `${info}. Langsung terkirim ${drain.terkirim} email${drain.gagal > 0 ? `, ${drain.gagal} gagal` : ""}.`,
          });
        }
      } else {
        setUmpan({
          type: "warning",
          message: `${info}. Tidak ada email siap kirim baru.`,
        });
      }
      await muat();
      onStatusChanged?.();
    } catch (error) {
      triggerHaptic("error");
      setUmpan({ type: "error", message: pesanGalat(error) });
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
            type: "warning",
            message: `Slip ${item.namaKaryawan} masuk antrean, namun pengiriman tertunda: ${saran || drain.pesanHenti}`,
          });
        } else {
          triggerHaptic("success");
          setUmpan({
            type: "success",
            message: `Slip ${item.namaKaryawan} diproses (${drain.terkirim} terkirim, ${drain.gagal} gagal).`,
          });
        }
      } else {
        setUmpan({
          type: "warning",
          message: `${item.namaKaryawan} ditandai Tanpa Email. Lengkapi emailnya di data Guru/Karyawan terlebih dulu.`,
        });
      }
      await muat();
      onStatusChanged?.();
    } catch (error) {
      triggerHaptic("error");
      setUmpan({ type: "error", message: pesanGalat(error) });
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
      triggerHaptic("success");
      setUmpan({
        type: "success",
        message: "Antrean email berhasil dibatalkan.",
      });
      await muat();
    } catch (error) {
      triggerHaptic("error");
      setUmpan({ type: "error", message: pesanGalat(error) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(false);
    }
  };

  if (runStatus !== "PAID") {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 text-xs text-slate-300">
        Pengiriman email slip gaji hanya tersedia sesudah batch payroll
        berstatus <strong>PAID</strong> (dibayar dan terkunci).
      </div>
    );
  }

  if (memuat && !data) {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 text-xs text-slate-400">
        Memuat status pengiriman email slip gaji...
      </div>
    );
  }

  if (galatMuat && !data) {
    return (
      <div className="space-y-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
        <p>{galatMuat}</p>
        <button
          type="button"
          onClick={() => void muat()}
          className="min-h-10 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-white"
        >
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
    <div className="space-y-3">
      {umpan ? (
        <FeedbackBanner
          type={umpan.type}
          message={umpan.message}
          onClose={() => setUmpan(null)}
        />
      ) : null}

      {data && !data.mailSiap ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
          <strong>Email Sistem belum dikonfigurasi/aktif.</strong> Aktifkan
          Brevo atau Resend di Pengaturan sebelum mengirim slip gaji.
        </div>
      ) : null}

      {ringkasan ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-400">
              Terkirim / Total
            </div>
            <div className="mt-0.5 font-mono text-base font-black text-emerald-400">
              {ringkasan.terkirim} / {ringkasan.totalKaryawan}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
            <div className="text-[10px] font-semibold uppercase text-slate-400">
              Menunggu · Gagal · Tanpa Email
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-200">
              <span className="text-cyan-300">{ringkasan.menunggu}</span> ·{" "}
              <span className="text-rose-400">{ringkasan.gagal}</span> ·{" "}
              <span className="text-amber-300">{ringkasan.tanpaEmail}</span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-[11px] text-slate-400">
          Kirim otomatis saat PAID:{" "}
          <strong className="text-slate-200">
            {data?.otomatisAktif ? "Aktif" : "Nonaktif"}
          </strong>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void muat()}
            disabled={memuat || sibuk}
            className="min-h-10 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
          >
            Muat ulang
          </button>
          {bolehKirim && (ringkasan?.menunggu ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => void jalankanKurasSekarang()}
              disabled={sibuk}
              className="min-h-10 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 text-xs font-bold text-cyan-200 disabled:opacity-50"
            >
              {sibuk ? "Memproses..." : "Proses antrean"}
            </button>
          ) : null}
          {bolehKirim ? (
            <button
              type="button"
              onClick={() => setKonfirmasiBatch(true)}
              disabled={sibuk || !data?.mailSiap}
              className="min-h-10 flex-1 rounded-xl bg-sky-700 px-3 text-xs font-black text-on-accent disabled:opacity-50"
            >
              Kirim slip belum terkirim
            </button>
          ) : null}
        </div>
      </div>

      <ul className="space-y-2">
        {(data?.items ?? []).map((it) => {
          const last = it.terakhir;
          const statusLabel = last
            ? last.status
            : it.emailValid
              ? "Belum Dikirim"
              : "Tanpa Email";
          const saran = last?.lastError
            ? describeMailFailure(last.lastError)
            : "";
          return (
            <li
              key={it.payrollItemId}
              className="space-y-2 rounded-2xl border border-white/10 bg-slate-900/80 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-white">
                    {it.namaKaryawan}
                  </p>
                  <p className="truncate font-mono text-[11px] text-slate-400">
                    {it.emailValid
                      ? it.emailSaatIni
                      : it.emailSaatIni
                        ? `${it.emailSaatIni} (format tidak valid)`
                        : "Belum diisi"}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${kelasBadgeStatus(last?.status)}`}
                >
                  {statusLabel}
                </span>
              </div>
              {last?.terkirim ? (
                <p className="text-[10px] text-slate-400">
                  Terkirim {last.terkirim} WIB
                </p>
              ) : null}
              {saran ? (
                <p className="text-[11px] font-semibold text-amber-200">
                  {saran}
                </p>
              ) : null}
              {last?.lastError ? (
                <p className="break-words text-[11px] text-rose-300">
                  {last.lastError}
                </p>
              ) : null}
              {bolehKirim ? (
                <div className="flex justify-end">
                  {last?.status === "Menunggu" ? (
                    <button
                      type="button"
                      onClick={() => void batalkanBaris(last.idKirim)}
                      disabled={sibuk}
                      className="min-h-9 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 text-xs font-bold text-rose-200 disabled:opacity-50"
                    >
                      Batalkan
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setKonfirmasiItem(it)}
                      disabled={sibuk || !data?.mailSiap}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
                    >
                      <Icon name="arrow-right" className="size-3.5" />
                      {last?.status === "Terkirim" ? "Kirim ulang" : "Kirim"}
                    </button>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {(data?.riwayat.length ?? 0) > 0 ? (
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-3">
          <button
            type="button"
            onClick={() => setTampilRiwayat((prev) => !prev)}
            className="text-xs font-bold text-slate-300"
          >
            {tampilRiwayat ? "Sembunyikan" : "Tampilkan"} riwayat lengkap (
            {data?.riwayat.length} catatan)
          </button>
          {tampilRiwayat ? (
            <ul className="mt-2 space-y-1.5 text-[11px] text-slate-300">
              {data?.riwayat.map((r) => (
                <li
                  key={r.idKirim}
                  className="rounded-xl border border-white/5 bg-slate-950/60 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">
                      {r.namaKaryawan}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {r.status}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    {r.dibuat} WIB · {r.emailTujuan || "-"} · {r.jenis}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <Modal
        isOpen={konfirmasiBatch}
        onClose={() => setKonfirmasiBatch(false)}
        title="Konfirmasi Kirim Email Slip Gaji"
        titleId="modal-konfirmasi-kirim-slip-batch-mobile"
        maxWidth="max-w-md"
        footer={
          <div className="flex w-full gap-2 text-xs">
            <button
              type="button"
              onClick={() => setKonfirmasiBatch(false)}
              className="min-h-11 flex-1 rounded-xl border border-white/10 bg-white/5 font-bold text-slate-300"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void kirimMassal()}
              disabled={sibuk}
              className="min-h-11 flex-1 rounded-xl bg-sky-700 font-black text-on-accent disabled:opacity-50"
            >
              {sibuk ? "Mengirim..." : "Ya, Kirim Sekarang"}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs text-slate-300">
          <p>
            Sistem akan mengantrekan dan mengirim slip gaji batch{" "}
            <strong className="font-mono text-white">{runId}</strong> ke pegawai
            yang belum terkirim:
          </p>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              Siap kirim:{" "}
              <strong className="text-emerald-300">
                {siapKirimBatch.length} pegawai
              </strong>
            </li>
            <li>
              Tanpa email / tidak valid:{" "}
              <strong className="text-amber-300">
                {tanpaEmailBatch.length} pegawai
              </strong>
            </li>
          </ul>
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-100">
            Email yang sudah terkirim memuat rincian gaji pribadi dan tidak
            dapat ditarik kembali.
          </p>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(konfirmasiItem)}
        onClose={() => setKonfirmasiItem(null)}
        title={
          konfirmasiItem
            ? `Kirim Slip: ${konfirmasiItem.namaKaryawan}`
            : "Kirim Slip"
        }
        titleId="modal-konfirmasi-kirim-slip-item-mobile"
        maxWidth="max-w-md"
        footer={
          konfirmasiItem ? (
            <div className="flex w-full gap-2 text-xs">
              <button
                type="button"
                onClick={() => setKonfirmasiItem(null)}
                className="min-h-11 flex-1 rounded-xl border border-white/10 bg-white/5 font-bold text-slate-300"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void kirimSatu(konfirmasiItem)}
                disabled={sibuk || !konfirmasiItem.emailValid}
                className="min-h-11 flex-1 rounded-xl bg-sky-700 font-black text-on-accent disabled:opacity-50"
              >
                {sibuk ? "Mengirim..." : "Kirim Email"}
              </button>
            </div>
          ) : undefined
        }
      >
        {konfirmasiItem ? (
          <div className="space-y-3 text-xs text-slate-300">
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
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-100">
                Pegawai ini belum memiliki email valid di data Guru/Karyawan.
                Lengkapi emailnya terlebih dulu sebelum mengirim.
              </p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
