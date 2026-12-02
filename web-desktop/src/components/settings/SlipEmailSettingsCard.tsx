"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  INPUT,
  LABEL,
  PERINGATAN,
  pesanGalat,
  TOMBOL,
  TOMBOL_UTAMA,
} from "@/components/kepegawaian/gaya";
import { Icon } from "@/components/ui/Icon";
import { Sakelar } from "@/components/ui/Sakelar";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getCompanyProfile } from "@/lib/gateways/company-profile";
import {
  getSlipEmailSettingsGateway,
  saveSlipEmailSettingsGateway,
} from "@/lib/gateways/payroll-slip-email";
import {
  bahanContohSlipEmail,
  renderSlipEmail,
  SLIP_EMAIL_MAKS_PESAN,
  SLIP_EMAIL_MAKS_SUBJEK,
  SLIP_EMAIL_PEMBUKA_BAWAAN,
  SLIP_EMAIL_PENUTUP_BAWAAN,
  SLIP_EMAIL_PLACEHOLDERS,
  SLIP_EMAIL_SUBJEK_BAWAAN,
  type SlipEmailSettings,
} from "@/lib/validations/payroll-slip-email";

const LABEL_PLACEHOLDER: Record<string, string> = {
  nama: "Nama pegawai",
  id_karyawan: "ID / NIP",
  divisi: "Divisi / Unit",
  periode: "Periode gaji",
  instansi: "Nama sekolah/instansi",
  gaji_bersih: "Take Home Pay",
};

/**
 * Pengaturan otomatisasi dan teks pesan email slip gaji (khusus cloud,
 * Superadmin). Dipasang di Pengaturan → tab Gaji & Pajak.
 */
export function SlipEmailSettingsCard() {
  const [settings, setSettings] = useState<SlipEmailSettings | null>(null);
  const [aktif, setAktif] = useState(false);
  const [replyTo, setReplyTo] = useState("");
  const [subjekTemplate, setSubjekTemplate] = useState("");
  const [pesanPembuka, setPesanPembuka] = useState("");
  const [pesanPenutup, setPesanPenutup] = useState("");
  const [kop, setKop] = useState<{
    companyName?: string;
    branchName?: string;
    address?: string;
    phone?: string;
  }>({});
  const [tampilPratinjau, setTampilPratinjau] = useState(false);
  const [targetSisip, setTargetSisip] = useState<
    "subjek" | "pembuka" | "penutup"
  >("pembuka");
  const [menyimpan, setMenyimpan] = useState(false);
  const [kabar, setKabar] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const terapkan = useCallback((data: SlipEmailSettings) => {
    setSettings(data);
    setAktif(data.aktif);
    setReplyTo(data.replyTo);
    setSubjekTemplate(data.subjekTemplate);
    setPesanPembuka(data.pesanPembuka);
    setPesanPenutup(data.pesanPenutup);
  }, []);

  useEffect(() => {
    let batal = false;
    void getSlipEmailSettingsGateway()
      .then((data) => {
        if (!batal) terapkan(data);
      })
      .catch((error) => {
        if (!batal) setGalat(pesanGalat(error));
      });
    void getCompanyProfile()
      .then((p) => {
        if (!batal) {
          setKop({
            companyName: p.company_name ?? undefined,
            branchName: p.branch_name ?? undefined,
            address: p.address ?? undefined,
            phone: p.phone ?? undefined,
          });
        }
      })
      .catch(() => {});
    return () => {
      batal = true;
    };
  }, [terapkan]);

  const pratinjau = useMemo(() => {
    return renderSlipEmail(
      bahanContohSlipEmail(kop, {
        subjekTemplate,
        pesanPembuka,
        pesanPenutup,
      }),
    );
  }, [kop, subjekTemplate, pesanPembuka, pesanPenutup]);

  const sisipkanIsian = (nama: string) => {
    const token = `{${nama}}`;
    if (targetSisip === "subjek") {
      setSubjekTemplate((prev) => `${prev}${prev ? " " : ""}${token}`);
    } else if (targetSisip === "pembuka") {
      setPesanPembuka((prev) => `${prev}${token}`);
    } else {
      setPesanPenutup((prev) => `${prev}${token}`);
    }
  };

  const resetTemplate = () => {
    setSubjekTemplate("");
    setPesanPembuka("");
    setPesanPenutup("");
    setKabar(
      "Isian teks dikosongkan ke bawaan. Tekan Simpan pengaturan untuk menerapkan.",
    );
    setGalat(null);
  };

  const simpan = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setKabar(null);
    setGalat(null);
    try {
      const hasil = await saveSlipEmailSettingsGateway({
        aktif,
        replyTo,
        subjekTemplate,
        pesanPembuka,
        pesanPenutup,
      });
      terapkan(hasil);
      setKabar("Pengaturan email slip gaji berhasil disimpan.");
    } catch (error) {
      setGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  return (
    <section className="app-panel rounded-3xl p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-emerald-300/20 bg-emerald-300/10 text-emerald-200">
            <Icon name="document" className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-black text-white">
              Email Slip Gaji Karyawan
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
              Kirim slip gaji pribadi ke alamat email masing-masing pegawai
              (dari kolom Email di data Guru/Karyawan) saat batch payroll
              ditandai Dibayar (PAID). Pengiriman otomatis dapat dinyalakan atau
              dimatikan kapan saja; kirim manual di detail batch tetap selalu
              tersedia.
            </p>
          </div>
        </div>
        <StatusBadge tone={aktif ? "success" : "warning"}>
          {aktif ? "Otomatis Aktif" : "Otomatis Nonaktif"}
        </StatusBadge>
      </div>

      {settings && !settings.mailSiap ? (
        <p className={`mt-4 ${PERINGATAN}`}>
          <strong>Email Sistem belum aktif.</strong> Lengkapi kunci API dan
          email pengirim (Brevo gratis 300/hari atau Resend 100/hari) di{" "}
          <strong>Pengaturan &gt; Notifikasi &amp; Email</strong> terlebih
          dahulu sebelum mengirim slip gaji.
        </p>
      ) : null}

      {kabar ? (
        <p className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
          {kabar}
        </p>
      ) : null}
      {galat ? (
        <p className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          {galat}
        </p>
      ) : null}

      <form className="mt-5 space-y-5" onSubmit={simpan}>
        <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <label
              htmlFor="slip-email-auto-toggle"
              className="text-sm font-bold text-white"
            >
              Kirim otomatis saat batch ditandai Dibayar (PAID)
            </label>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              Batch PAID lama sebelum sakelar ini dinyalakan tidak akan dikirim
              otomatis. Jika dinonaktifkan, Anda tetap bisa mengirim slip secara
              manual dari halaman detail batch payroll.
            </p>
          </div>
          <Sakelar
            id="slip-email-auto-toggle"
            checked={aktif}
            onChange={setAktif}
            disabled={menyimpan}
            label="Kirim slip gaji otomatis saat batch dibayar"
          />
        </div>

        <div>
          <label htmlFor="slip-email-reply-to" className={LABEL}>
            Alamat Reply-To (opsional)
          </label>
          <input
            id="slip-email-reply-to"
            type="email"
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
            placeholder="bendahara@sekolah.id"
            className={INPUT}
          />
          <p className="mt-1 text-xs text-slate-400">
            Bila diisi, balasan email dari pegawai akan diarahkan ke alamat ini
            alih-alih alamat pengirim sistem.
          </p>
        </div>

        <div className="space-y-4 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">
                Teks Pesan Email Slip Gaji
              </h3>
              <p className="text-xs text-slate-400">
                Kosongkan isian mana pun untuk memakai teks bawaan. Tabel
                rincian angka slip tetap disusun otomatis dari slip beku agar
                tidak rusak.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={resetTemplate} className={TOMBOL}>
                Kembalikan ke bawaan
              </button>
              <button
                type="button"
                onClick={() => setTampilPratinjau((prev) => !prev)}
                className={TOMBOL}
              >
                {tampilPratinjau ? "Sembunyikan pratinjau" : "Lihat pratinjau"}
              </button>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-400">
              Sisipkan isian otomatis ke{" "}
              <span className="text-slate-200">
                {targetSisip === "subjek"
                  ? "Subjek"
                  : targetSisip === "pembuka"
                    ? "Teks pembuka"
                    : "Teks penutup"}
              </span>
              :
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SLIP_EMAIL_PLACEHOLDERS.map((nama) => (
                <button
                  key={nama}
                  type="button"
                  onClick={() => sisipkanIsian(nama)}
                  className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-200 hover:bg-slate-800"
                  title={LABEL_PLACEHOLDER[nama] ?? nama}
                >
                  {`{${nama}}`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="slip-email-subjek" className={LABEL}>
              Subjek email (maks {SLIP_EMAIL_MAKS_SUBJEK} karakter)
            </label>
            <input
              id="slip-email-subjek"
              type="text"
              maxLength={SLIP_EMAIL_MAKS_SUBJEK}
              value={subjekTemplate}
              onFocus={() => setTargetSisip("subjek")}
              onChange={(e) => setSubjekTemplate(e.target.value)}
              placeholder={SLIP_EMAIL_SUBJEK_BAWAAN}
              className={INPUT}
            />
          </div>

          <div>
            <label htmlFor="slip-email-pembuka" className={LABEL}>
              Teks pembuka / sambutan (maks {SLIP_EMAIL_MAKS_PESAN} karakter)
            </label>
            <textarea
              id="slip-email-pembuka"
              rows={3}
              maxLength={SLIP_EMAIL_MAKS_PESAN}
              value={pesanPembuka}
              onFocus={() => setTargetSisip("pembuka")}
              onChange={(e) => setPesanPembuka(e.target.value)}
              placeholder={SLIP_EMAIL_PEMBUKA_BAWAAN}
              className={`${INPUT} py-2`}
            />
          </div>

          <div>
            <label htmlFor="slip-email-penutup" className={LABEL}>
              Teks penutup / catatan kaki (maks {SLIP_EMAIL_MAKS_PESAN}{" "}
              karakter)
            </label>
            <textarea
              id="slip-email-penutup"
              rows={3}
              maxLength={SLIP_EMAIL_MAKS_PESAN}
              value={pesanPenutup}
              onFocus={() => setTargetSisip("penutup")}
              onChange={(e) => setPesanPenutup(e.target.value)}
              placeholder={SLIP_EMAIL_PENUTUP_BAWAAN}
              className={`${INPUT} py-2`}
            />
          </div>

          {tampilPratinjau ? (
            <div className="space-y-2 rounded-xl border border-white/10 bg-slate-900/80 p-3">
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-slate-400">
                  Subjek pratinjau:
                </span>{" "}
                <strong className="text-white">{pratinjau.subject}</strong>
              </div>
              <iframe
                title="Pratinjau email slip gaji"
                sandbox=""
                srcDoc={pratinjau.html}
                className="h-[520px] w-full rounded-xl border border-slate-700 bg-white"
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={menyimpan} className={TOMBOL_UTAMA}>
            {menyimpan ? "Menyimpan..." : "Simpan pengaturan email slip"}
          </button>
          {settings?.diubahPada ? (
            <span className="text-xs text-slate-400">
              Terakhir disimpan {settings.diubahPada} WIB oleh{" "}
              {settings.diubahOleh || "sistem"}.
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
