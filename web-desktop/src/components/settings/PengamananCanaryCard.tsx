"use client";

import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  addCanaryAccountGateway,
  deleteCanaryAccountGateway,
  getKeamananPanelGateway,
  saveRootBlockPolicyGateway,
  toggleCanaryAccountGateway,
} from "@/lib/gateways/keamanan";
import {
  type KeamananPanelData,
  type KejadianKeamanan,
  LABEL_KEJADIAN_KEAMANAN,
  MAKS_CANARY_AKTIF,
  MAKS_CATATAN_CANARY,
} from "@/lib/validations/keamanan-canary";

function nadaTingkat(tingkat: string) {
  if (tingkat === "kritis") return "danger" as const;
  if (tingkat === "tinggi") return "warning" as const;
  return "info" as const;
}

function pesanGalat(error: unknown, cadangan: string) {
  return error instanceof Error && error.message ? error.message : cadangan;
}

/**
 * Pengamanan akun jebakan (Canary / Silent Trap) dan 20 kejadian keamanan
 * terbaru. Khusus Superadmin; hanya memanggil `gateways/keamanan.ts`.
 */
export function PengamananCanaryCard() {
  const [panel, setPanel] = useState<KeamananPanelData | null>(null);
  const [username, setUsername] = useState("");
  const [catatan, setCatatan] = useState("");
  const [hapusTarget, setHapusTarget] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const muat = useCallback(async () => {
    try {
      setPanel(await getKeamananPanelGateway());
    } catch (error) {
      setFeedback({
        tone: "error",
        text: pesanGalat(error, "Data keamanan tidak dapat dimuat."),
      });
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const jalankan = async (
    aksi: string,
    kerja: () => Promise<string>,
    cadangan: string,
  ) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSibuk(aksi);
    setFeedback(null);
    try {
      const sukses = await kerja();
      setFeedback({ tone: "success", text: sukses });
    } catch (error) {
      setFeedback({ tone: "error", text: pesanGalat(error, cadangan) });
    } finally {
      isSubmittingRef.current = false;
      setSibuk(null);
    }
  };

  const tambah = (event: FormEvent) => {
    event.preventDefault();
    void jalankan(
      "tambah",
      async () => {
        const next = await addCanaryAccountGateway({ username, catatan });
        setPanel(next);
        setUsername("");
        setCatatan("");
        return "Akun jebakan (Canary) berhasil ditambahkan.";
      },
      "Akun Canary tidak dapat ditambahkan.",
    );
  };

  const ubahStatus = (usernameNorm: string, aktif: boolean) =>
    void jalankan(
      `toggle:${usernameNorm}`,
      async () => {
        setPanel(await toggleCanaryAccountGateway(usernameNorm, aktif));
        return aktif
          ? `Akun Canary "${usernameNorm}" diaktifkan.`
          : `Akun Canary "${usernameNorm}" dinonaktifkan.`;
      },
      "Status akun Canary tidak dapat diubah.",
    );

  const konfirmasiHapus = (usernameNorm: string) =>
    void jalankan(
      `hapus:${usernameNorm}`,
      async () => {
        setPanel(await deleteCanaryAccountGateway(usernameNorm));
        setHapusTarget(null);
        return `Akun Canary "${usernameNorm}" dihapus.`;
      },
      "Akun Canary tidak dapat dihapus.",
    );

  const ubahBlokirRoot = (blokir: boolean) =>
    void jalankan(
      "root-policy",
      async () => {
        const res = await saveRootBlockPolicyGateway(blokir);
        setPanel((prev) =>
          prev ? { ...prev, blokirRoot: res.blokirRoot } : prev,
        );
        return res.blokirRoot
          ? "Blokir total perangkat Android ter-root diaktifkan."
          : "Kebijakan perangkat root dikembalikan ke mode hybrid.";
      },
      "Kebijakan perangkat root tidak dapat disimpan.",
    );

  const jumlahAktif = panel?.canary.filter((c) => c.aktif).length ?? 0;

  return (
    <section className="app-panel rounded-3xl p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-rose-400/20 bg-rose-400/10 text-rose-200">
            <Icon name="lock" className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-black text-white">
              Pengamanan &amp; Akun Jebakan (Canary)
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
              Username jebakan selalu menolak login dan lupa password dengan
              pesan identik akun salah, langsung mengunci IP 60 menit, dan
              mengirim peringatan instan ke grup Telegram Keamanan. Pilih nama
              realistis yang tidak dipakai staf (contoh: <code>root</code>,{" "}
              <code>admin_db</code>, <code>backup_adm</code>).
            </p>
          </div>
        </div>
        <StatusBadge
          tone={jumlahAktif >= MAKS_CANARY_AKTIF ? "warning" : "info"}
        >
          {jumlahAktif} / {MAKS_CANARY_AKTIF} aktif
        </StatusBadge>
      </div>

      {feedback ? (
        <p
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`mt-4 rounded-xl border p-3 text-sm ${
            feedback.tone === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-amber-950/25 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black text-amber-200">
            Blokir total perangkat Android ter-root
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-300">
            Bawaan (nonaktif): perangkat ter-root tetap boleh menjalankan
            operasional dasar seperti scanner, tetapi modul sensitif
            (keuangan/payroll/admin) diblokir dan memicu peringatan Telegram.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(panel?.blokirRoot)}
          disabled={sibuk !== null || !panel}
          onClick={() => ubahBlokirRoot(!panel?.blokirRoot)}
          className={`min-h-10 shrink-0 rounded-xl border px-4 text-xs font-black transition disabled:opacity-50 ${
            panel?.blokirRoot
              ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
              : "border-white/15 bg-slate-900 text-slate-200"
          }`}
        >
          {panel?.blokirRoot ? "Blokir Total Aktif" : "Mode Hybrid"}
        </button>
      </div>

      <form
        className="mt-5 grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end"
        onSubmit={tambah}
      >
        <label className="grid gap-1.5 text-xs font-bold text-slate-300">
          Username Canary
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="mis. admin_db"
            maxLength={64}
            autoComplete="off"
            className="app-input font-mono"
            required
          />
        </label>
        <label className="grid gap-1.5 text-xs font-bold text-slate-300">
          Catatan (opsional)
          <input
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder="mis. Umpan pemindai database"
            maxLength={MAKS_CATATAN_CANARY}
            className="app-input"
          />
        </label>
        <button
          type="submit"
          disabled={sibuk !== null || jumlahAktif >= MAKS_CANARY_AKTIF}
          className="min-h-11 rounded-xl bg-emerald-500 px-5 text-sm font-black text-slate-950 disabled:opacity-50"
        >
          {sibuk === "tambah" ? "Menyimpan..." : "Tambah Canary"}
        </button>
      </form>

      <div className="mt-5">
        <h3 className="text-xs font-bold text-slate-300">
          Daftar username Canary
        </h3>
        {!panel || panel.canary.length === 0 ? (
          <p className="mt-2 rounded-xl border border-white/10 p-3 text-xs text-slate-400">
            Belum ada akun jebakan. Tambahkan minimal satu username agar
            percobaan intrusi dini segera terdeteksi.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {panel.canary.map((item) => (
              <li
                key={item.usernameNorm}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-white">
                      {item.usernameNorm}
                    </span>
                    <StatusBadge tone={item.aktif ? "success" : "neutral"}>
                      {item.aktif ? "Aktif" : "Nonaktif"}
                    </StatusBadge>
                  </div>
                  {item.catatan ? (
                    <p className="mt-1 text-xs text-slate-400">
                      {item.catatan}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={sibuk !== null}
                    onClick={() => ubahStatus(item.usernameNorm, !item.aktif)}
                    className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
                  >
                    {item.aktif ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  {hapusTarget === item.usernameNorm ? (
                    <>
                      <button
                        type="button"
                        disabled={sibuk !== null}
                        onClick={() => konfirmasiHapus(item.usernameNorm)}
                        className="min-h-9 rounded-lg bg-rose-500 px-3 text-xs font-black text-white disabled:opacity-50"
                      >
                        Ya, hapus
                      </button>
                      <button
                        type="button"
                        disabled={sibuk !== null}
                        onClick={() => setHapusTarget(null)}
                        className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-bold text-slate-300"
                      >
                        Batal
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={sibuk !== null}
                      onClick={() => setHapusTarget(item.usernameNorm)}
                      className="min-h-9 rounded-lg border border-rose-400/30 px-3 text-xs font-bold text-rose-200 disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-300">
            20 Kejadian Keamanan Terakhir
          </h3>
          <button
            type="button"
            disabled={sibuk !== null}
            onClick={() => void muat()}
            className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-bold text-slate-200 disabled:opacity-50"
          >
            Muat ulang
          </button>
        </div>

        {!panel || panel.logs.length === 0 ? (
          <p className="mt-2 rounded-xl border border-white/10 p-3 text-xs text-slate-400">
            Belum ada kejadian keamanan yang tercatat.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[680px] text-left text-xs text-slate-300">
              <thead className="border-b border-white/10 bg-white/5 text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-bold">Waktu (WIB)</th>
                  <th className="px-3 py-2 font-bold">Tingkat</th>
                  <th className="px-3 py-2 font-bold">Kejadian</th>
                  <th className="px-3 py-2 font-bold">Target / Pelaku</th>
                  <th className="px-3 py-2 font-bold">IP / Perangkat</th>
                  <th className="px-3 py-2 font-bold">Ringkasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {panel.logs.map((log) => (
                  <tr key={log.idKejadian}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-400">
                      {log.waktuWib || log.createdAt}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge tone={nadaTingkat(log.tingkat)}>
                        {log.tingkat}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-white">
                        {LABEL_KEJADIAN_KEAMANAN[
                          log.jenis as KejadianKeamanan
                        ] ?? log.jenis}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.jalur}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {[log.usernameTarget, log.pelaku]
                        .filter(Boolean)
                        .join(" · ") || "-"}
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {[log.ipKlien, log.perangkat]
                        .filter(Boolean)
                        .join(" · ") || "-"}
                    </td>
                    <td className="px-3 py-2">{log.ringkasan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
