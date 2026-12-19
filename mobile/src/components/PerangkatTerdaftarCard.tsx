"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { saveFileWithPicker } from "@/lib/client/download";
import { createQrPng } from "@/lib/client/qr-code";
import {
  buatKodeKoneksiPerangkat,
  cabutPerangkat,
  daftarPerangkat,
  type KodeKoneksiPerangkat,
  pulihkanPerangkat,
  setujuiPerangkat,
  tolakPerangkat,
} from "@/lib/gateways/perangkat";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import {
  ALASAN_CABUT_MAKS,
  ALASAN_CABUT_MIN,
  type PairingDurationMinutes,
  type PerangkatTerdaftar,
} from "@/lib/validations/perangkat";

const DURASI_OPTIONS: { value: PairingDurationMinutes; label: string }[] = [
  { value: 15, label: "15 menit (1 perangkat)" },
  { value: 60, label: "1 jam" },
  { value: 1440, label: "24 jam (pasang massal)" },
];

function badgePerangkat(perangkat: PerangkatTerdaftar) {
  if (perangkat.status_persetujuan === "ditolak") {
    return {
      label: "Ditolak",
      cls: "border border-rose-500/30 bg-rose-500/15 text-rose-300",
    };
  }
  if (perangkat.dicabut_pada) {
    return {
      label: "Dicabut",
      cls: "border border-rose-500/30 bg-rose-500/15 text-rose-300",
    };
  }
  if (perangkat.status_persetujuan === "menunggu") {
    return {
      label: "Menunggu Persetujuan",
      cls: "border border-amber-400/40 bg-amber-400/15 text-amber-200",
    };
  }
  return {
    label: "Aktif",
    cls: "border border-emerald-400/30 bg-emerald-400/15 text-emerald-200",
  };
}

/**
 * Perangkat yang memakai database ini, dengan pembuatan kode koneksi
 * terenkripsi (`KOSP1`), antrean persetujuan Superadmin, serta sakelar cabut
 * (temuan T-18). Satu berkas untuk Web/Desktop dan Mobile (`filesToCopy`).
 */
export function PerangkatTerdaftarCard() {
  const [daftar, setDaftar] = useState<PerangkatTerdaftar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoSalin, setInfoSalin] = useState<string | null>(null);

  const [kodeDicabut, setKodeDicabut] = useState<string | null>(null);
  const [alasanCabut, setAlasanCabut] = useState("");
  const [kodeDitolak, setKodeDitolak] = useState<string | null>(null);
  const [alasanTolak, setAlasanTolak] = useState("");

  const [bukaBuatKode, setBukaBuatKode] = useState(false);
  const [passwordKonfirmasi, setPasswordKonfirmasi] = useState("");
  const [tampilPassword, setTampilPassword] = useState(false);
  const [durasiMenit, setDurasiMenit] = useState<PairingDurationMinutes>(15);
  const [hasilPairing, setHasilPairing] = useState<KodeKoneksiPerangkat | null>(
    null,
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [mengunduhQr, setMengunduhQr] = useState(false);

  const [busy, setBusy] = useState(false);
  const isSubmittingRef = useRef(false);
  const bisaBuatKode = isDesktopRuntime();

  const muat = useCallback(async () => {
    try {
      setDaftar(await daftarPerangkat());
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Daftar perangkat tidak dapat dimuat.",
      );
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const salinTeks = async (teks: string, label: string) => {
    try {
      await navigator.clipboard.writeText(teks);
      setInfoSalin(`${label} berhasil disalin.`);
    } catch {
      setError(`Gagal menyalin ${label.toLowerCase()}.`);
    }
  };

  const unduhQr = async () => {
    if (!hasilPairing || mengunduhQr) return;
    setMengunduhQr(true);
    setError(null);
    setInfoSalin(null);
    try {
      const qrTinggi = await createQrPng(hasilPairing.kodeTerenkripsi, 1024);
      const cocok = hasilPairing.berlakuSampaiWib.match(
        /(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/,
      );
      const stemp = cocok
        ? `${cocok[1]}${cocok[2]}${cocok[3]}-${cocok[4]}${cocok[5]}`
        : "";
      const namaBerkas = stemp
        ? `qr-koneksi-perangkat-${stemp}.png`
        : "qr-koneksi-perangkat.png";
      const hasil = await saveFileWithPicker(qrTinggi, namaBerkas, {
        description: "Gambar QR Code (PNG)",
        accept: { "image/png": [".png"] },
      });
      if (hasil.sukses) {
        setInfoSalin("QR Code resolusi tinggi berhasil disimpan.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Gagal mengunduh gambar QR Code.",
      );
    } finally {
      setMengunduhQr(false);
    }
  };

  const jalankan = async (aksi: () => Promise<void>) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError(null);
    setInfoSalin(null);
    try {
      await aksi();
      setKodeDicabut(null);
      setAlasanCabut("");
      setKodeDitolak(null);
      setAlasanTolak("");
      await muat();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Perubahan tidak tersimpan.",
      );
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  const handleBuatKode = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current || !passwordKonfirmasi) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError(null);
    setInfoSalin(null);
    try {
      const hasil = await buatKodeKoneksiPerangkat(
        passwordKonfirmasi,
        durasiMenit,
      );
      const qr = await createQrPng(hasil.kodeTerenkripsi, 320);
      setHasilPairing(hasil);
      setQrDataUrl(qr);
      setPasswordKonfirmasi("");
      setBukaBuatKode(false);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Kode koneksi tidak dapat dibuat.",
      );
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="app-panel rounded-3xl p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-white">
            Perangkat terdaftar
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
            Desktop dan HP yang memakai database ini. Perangkat baru yang
            terhubung dengan kode koneksi akan menunggu persetujuan Superadmin
            terlebih dahulu sebelum bisa login.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void muat()}
            className="min-h-10 rounded-xl border border-white/15 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
          >
            Muat ulang
          </button>
          {bisaBuatKode ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBukaBuatKode((prev) => !prev);
                setError(null);
              }}
              className="min-h-10 rounded-xl bg-sky-700 px-3.5 text-xs font-black text-on-accent disabled:opacity-50"
            >
              {bukaBuatKode ? "Tutup form kode" : "Buat Kode Koneksi"}
            </button>
          ) : null}
        </div>
      </div>

      {bisaBuatKode && bukaBuatKode ? (
        <form
          onSubmit={handleBuatKode}
          className="mt-4 space-y-3 rounded-2xl border border-sky-400/25 bg-slate-950/70 p-4"
        >
          <p className="text-xs font-bold text-sky-200">
            Tambah Perangkat Baru (Kode Koneksi Terenkripsi)
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="pairing-superadmin-password"
                className="mb-1.5 block text-xs font-bold text-slate-300"
              >
                Konfirmasi Password Superadmin
              </label>
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950 pr-1">
                <input
                  id="pairing-superadmin-password"
                  type={tampilPassword ? "text" : "password"}
                  required
                  value={passwordKonfirmasi}
                  onChange={(e) => setPasswordKonfirmasi(e.target.value)}
                  placeholder="Masukkan password akun Anda"
                  autoComplete="current-password"
                  className="min-h-10 w-full min-w-0 bg-transparent px-3 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => setTampilPassword((v) => !v)}
                  className="min-h-8 rounded-lg px-2 text-[11px] font-bold text-slate-300 hover:text-white"
                >
                  {tampilPassword ? "Sembunyi" : "Lihat"}
                </button>
              </div>
            </div>
            <div>
              <label
                htmlFor="pairing-durasi-select"
                className="mb-1.5 block text-xs font-bold text-slate-300"
              >
                Masa berlaku kode
              </label>
              <select
                id="pairing-durasi-select"
                value={durasiMenit}
                onChange={(e) =>
                  setDurasiMenit(
                    Number(e.target.value) as PairingDurationMinutes,
                  )
                }
                className="min-h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-white outline-none focus:border-cyan-400"
              >
                {DURASI_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || !passwordKonfirmasi}
              className="min-h-10 rounded-xl bg-sky-700 px-4 text-xs font-black text-on-accent disabled:opacity-50"
            >
              {busy ? "Membuat kode…" : "Generate QR & PIN"}
            </button>
          </div>
        </form>
      ) : null}

      {hasilPairing ? (
        <div className="mt-4 rounded-2xl border border-emerald-400/30 bg-emerald-950/30 p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-emerald-300">
                Kode Koneksi Siap Digunakan
              </p>
              <p className="mt-1 text-xs text-slate-300">
                Berlaku sampai{" "}
                <span className="font-bold text-white">
                  {hasilPairing.berlakuSampaiWib}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setHasilPairing(null);
                setQrDataUrl(null);
              }}
              className="min-h-9 rounded-xl border border-white/15 px-3 text-xs font-bold text-slate-200"
            >
              Tutup
            </button>
          </div>

          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            {qrDataUrl ? (
              <div className="shrink-0 rounded-2xl bg-white p-3">
                {/* biome-ignore lint/performance/noImgElement: QR code berupa data URL client-side */}
                <img
                  src={qrDataUrl}
                  alt="QR Code Koneksi Perangkat"
                  className="size-44 object-contain"
                />
              </div>
            ) : null}

            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  PIN Akses
                </p>
                <p className="mt-1 select-all font-mono text-2xl font-black tracking-[0.22em] text-white">
                  {hasilPairing.pin}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void salinTeks(hasilPairing.pin, "PIN akses")}
                  className="min-h-10 rounded-xl bg-emerald-600 px-3.5 text-xs font-black text-on-accent"
                >
                  Salin PIN
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void salinTeks(hasilPairing.kodeTerenkripsi, "Kode koneksi")
                  }
                  className="min-h-10 rounded-xl border border-white/15 px-3.5 text-xs font-bold text-slate-200"
                >
                  Salin Kode Koneksi
                </button>
                <button
                  type="button"
                  disabled={mengunduhQr}
                  onClick={() => void unduhQr()}
                  className="min-h-10 rounded-xl bg-sky-700 px-3.5 text-xs font-black text-on-accent disabled:opacity-50"
                >
                  {mengunduhQr ? "Menyimpan QR…" : "Download QR"}
                </button>
              </div>
              <p className="rounded-xl border border-amber-400/30 bg-amber-950/40 p-2.5 text-[11px] leading-4 text-amber-100">
                Berikan QR/Kode dan PIN melalui jalur terpisah. Kode otomatis
                hangus setelah masa berlaku habis.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {infoSalin ? (
        <p className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-200">
          {infoSalin}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-bold text-rose-200"
        >
          {error}
        </p>
      ) : null}

      {daftar === null ? (
        <p className="mt-4 text-xs text-slate-400">Memuat daftar perangkat…</p>
      ) : daftar.length === 0 ? (
        <p className="mt-4 text-xs text-slate-400">
          Belum ada perangkat yang tercatat. Perangkat tercatat saat ia
          menghubungkan diri atau menyinkronkan data.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {daftar.map((perangkat) => {
            const badge = badgePerangkat(perangkat);
            const isMenunggu =
              !perangkat.dicabut_pada &&
              perangkat.status_persetujuan === "menunggu";
            const isDitolak = perangkat.status_persetujuan === "ditolak";
            const isDicabut = Boolean(perangkat.dicabut_pada) && !isDitolak;

            return (
              <li
                key={perangkat.kode_perangkat}
                className="rounded-2xl border border-white/10 bg-slate-950/60 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-bold text-white">
                        {perangkat.nama || "Tanpa nama"}
                        {perangkat.perangkat_ini ? (
                          <span className="ml-1 text-[11px] font-bold text-cyan-300">
                            (perangkat ini)
                          </span>
                        ) : null}
                      </p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-black ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <p className="break-all font-mono text-[11px] text-slate-400">
                        {perangkat.kode_perangkat} · {perangkat.platform}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          void salinTeks(
                            perangkat.kode_perangkat,
                            "Kode perangkat",
                          )
                        }
                        className="rounded-lg border border-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white"
                      >
                        Salin kode
                      </button>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Terakhir terlihat {perangkat.terakhir_terlihat} WIB
                      {perangkat.operator_terakhir
                        ? `, ${perangkat.operator_terakhir}`
                        : ""}
                    </p>
                    {perangkat.disetujui_pada &&
                    perangkat.status_persetujuan === "disetujui" ? (
                      <p className="mt-0.5 text-[11px] text-emerald-300/80">
                        Disetujui {perangkat.disetujui_pada} WIB
                        {perangkat.disetujui_oleh
                          ? ` oleh ${perangkat.disetujui_oleh}`
                          : ""}
                      </p>
                    ) : null}
                    {perangkat.dicabut_pada ? (
                      <p className="mt-1 text-[11px] font-bold text-rose-300">
                        {isDitolak ? "Ditolak" : "Dicabut"}{" "}
                        {perangkat.dicabut_pada} WIB oleh{" "}
                        {perangkat.dicabut_oleh}: {perangkat.alasan_cabut}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {isMenunggu ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void jalankan(() =>
                              setujuiPerangkat(perangkat.kode_perangkat),
                            )
                          }
                          className="min-h-10 rounded-xl bg-emerald-600 px-3.5 text-xs font-black text-on-accent disabled:opacity-50"
                        >
                          Setujui
                        </button>
                        {kodeDitolak !== perangkat.kode_perangkat ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setKodeDitolak(perangkat.kode_perangkat);
                              setAlasanTolak("");
                            }}
                            className="min-h-10 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-bold text-rose-300 disabled:opacity-50"
                          >
                            Tolak
                          </button>
                        ) : null}
                      </>
                    ) : isDitolak ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void jalankan(() =>
                            setujuiPerangkat(perangkat.kode_perangkat),
                          )
                        }
                        className="min-h-10 rounded-xl border border-white/10 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
                      >
                        Setujui
                      </button>
                    ) : isDicabut ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void jalankan(() =>
                            pulihkanPerangkat(perangkat.kode_perangkat),
                          )
                        }
                        className="min-h-10 rounded-xl border border-white/10 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
                      >
                        Batalkan pencabutan
                      </button>
                    ) : perangkat.perangkat_ini ||
                      kodeDicabut === perangkat.kode_perangkat ? null : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setKodeDicabut(perangkat.kode_perangkat);
                          setAlasanCabut("");
                        }}
                        className="min-h-10 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-bold text-rose-300 disabled:opacity-50"
                      >
                        Cabut
                      </button>
                    )}
                  </div>
                </div>

                {kodeDitolak === perangkat.kode_perangkat ? (
                  <div className="mt-3 space-y-2">
                    <label className="block space-y-1.5 text-xs font-bold text-slate-300">
                      Alasan penolakan (opsional)
                      <input
                        value={alasanTolak}
                        onChange={(event) => setAlasanTolak(event.target.value)}
                        maxLength={ALASAN_CABUT_MAKS}
                        placeholder="Misalnya: bukan perangkat sekolah"
                        className="min-h-11 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-white outline-none focus:border-cyan-400"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void jalankan(() =>
                            tolakPerangkat(
                              perangkat.kode_perangkat,
                              alasanTolak,
                            ),
                          )
                        }
                        className="min-h-10 rounded-xl bg-rose-500 px-4 text-xs font-black text-on-accent disabled:opacity-50"
                      >
                        {busy ? "Menolak…" : "Tolak pengajuan"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setKodeDitolak(null)}
                        className="min-h-10 rounded-xl border border-white/10 px-4 text-xs font-bold text-slate-300"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : null}

                {kodeDicabut === perangkat.kode_perangkat ? (
                  <div className="mt-3 space-y-2">
                    <label className="block space-y-1.5 text-xs font-bold text-slate-300">
                      Alasan pencabutan
                      <input
                        value={alasanCabut}
                        onChange={(event) => setAlasanCabut(event.target.value)}
                        maxLength={ALASAN_CABUT_MAKS}
                        placeholder="Misalnya: laptop hilang"
                        className="min-h-11 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs text-white outline-none focus:border-cyan-400"
                      />
                    </label>
                    <p className="text-[11px] leading-4 text-slate-400">
                      Untuk memakai perangkat ini lagi, batalkan pencabutannya
                      lalu hubungkan ulang perangkat memakai kode koneksi baru.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          busy || alasanCabut.trim().length < ALASAN_CABUT_MIN
                        }
                        onClick={() =>
                          void jalankan(() =>
                            cabutPerangkat(
                              perangkat.kode_perangkat,
                              alasanCabut,
                            ),
                          )
                        }
                        className="min-h-10 rounded-xl bg-rose-500 px-4 text-xs font-black text-on-accent disabled:opacity-50"
                      >
                        {busy ? "Mencabut…" : "Cabut perangkat"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setKodeDicabut(null)}
                        className="min-h-10 rounded-xl border border-white/10 px-4 text-xs font-bold text-slate-300"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
