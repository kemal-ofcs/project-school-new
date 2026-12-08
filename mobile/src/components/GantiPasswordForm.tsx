"use client";

import type { FormEvent } from "react";
import { useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { periksaPasswordBaru } from "@/lib/auth/password";
import { useAuth } from "@/lib/context/AuthContext";
import { gantiPasswordSaya } from "@/lib/gateways/password-saya";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";

/**
 * Form "Ganti Password" milik pengguna yang sedang login. Dipakai bersama Web,
 * Desktop, dan Mobile (`filesToCopy`). Di Web semua sesi akun dicabut setelah
 * berhasil, jadi pengguna diarahkan login lagi; di Desktop/Mobile sesi
 * perangkat tetap berjalan.
 */
export function GantiPasswordForm({ onSelesai }: { onSelesai?: () => void }) {
  const { logout } = useAuth();
  const id = useId();
  const [lama, setLama] = useState("");
  const [baru, setBaru] = useState("");
  const [ulang, setUlang] = useState("");
  const [tampilLama, setTampilLama] = useState(false);
  const [tampilBaru, setTampilBaru] = useState(false);
  const [tampilUlang, setTampilUlang] = useState(false);
  const [pesan, setPesan] = useState<{
    tone: "error" | "success";
    teks: string;
  } | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const isSubmittingRef = useRef(false);

  const simpan = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    const galat =
      baru !== ulang
        ? "Ulangi password baru dengan tepat."
        : periksaPasswordBaru(lama, baru);
    if (galat) {
      setPesan({ tone: "error", teks: galat });
      return;
    }
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setPesan(null);
    try {
      await gantiPasswordSaya(lama, baru);
      setLama("");
      setBaru("");
      setUlang("");
      setTampilLama(false);
      setTampilBaru(false);
      setTampilUlang(false);
      if (isDesktopRuntime()) {
        setPesan({ tone: "success", teks: "Password berhasil diganti." });
        onSelesai?.();
      } else {
        // Sesi Web sudah dicabut di server; login lagi dengan password baru.
        await logout();
      }
    } catch (error: unknown) {
      setPesan({
        tone: "error",
        teks:
          error instanceof Error ? error.message : "Gagal mengganti password.",
      });
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  const kelasInput =
    "w-full rounded-xl border border-white/10 bg-slate-950 py-2.5 pl-3 pr-11 text-sm text-white outline-none focus:border-sky-500";

  return (
    <form
      onSubmit={simpan}
      data-tanpa-konfirmasi
      className="space-y-3 text-sm text-slate-300"
    >
      <InputPassword
        id={`${id}-lama`}
        label="Password saat ini"
        autoComplete="current-password"
        value={lama}
        onChange={setLama}
        tampil={tampilLama}
        onToggle={() => setTampilLama((prev) => !prev)}
        kelasInput={kelasInput}
      />
      <InputPassword
        id={`${id}-baru`}
        label="Password baru"
        autoComplete="new-password"
        value={baru}
        onChange={setBaru}
        minLength={12}
        tampil={tampilBaru}
        onToggle={() => setTampilBaru((prev) => !prev)}
        kelasInput={kelasInput}
      />
      <InputPassword
        id={`${id}-ulang`}
        label="Ulangi password baru"
        autoComplete="new-password"
        value={ulang}
        onChange={setUlang}
        minLength={12}
        tampil={tampilUlang}
        onToggle={() => setTampilUlang((prev) => !prev)}
        kelasInput={kelasInput}
      />
      <p className="text-[11px] leading-4 text-slate-400">
        Minimal 12 karakter, dengan huruf besar, huruf kecil, dan angka.
      </p>
      {pesan ? (
        <p
          role={pesan.tone === "error" ? "alert" : "status"}
          className={`text-xs ${
            pesan.tone === "error" ? "text-rose-400" : "text-emerald-400"
          }`}
        >
          {pesan.teks}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={menyimpan}
        className="min-h-11 w-full rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-on-accent transition hover:bg-sky-800 disabled:opacity-50"
      >
        {menyimpan ? "Menyimpan..." : "Ganti Password"}
      </button>
    </form>
  );
}

function InputPassword({
  id,
  label,
  autoComplete,
  value,
  onChange,
  minLength,
  tampil,
  onToggle,
  kelasInput,
}: {
  id: string;
  label: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  minLength?: number;
  tampil: boolean;
  onToggle: () => void;
  kelasInput: string;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-slate-400">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={tampil ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          minLength={minLength}
          className={kelasInput}
        />
        <button
          type="button"
          onClick={onToggle}
          aria-label={tampil ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
          aria-pressed={tampil}
          className="absolute inset-y-0 right-1 my-auto grid size-9 place-items-center rounded-lg text-slate-400 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <Icon name={tampil ? "eye-off" : "eye"} className="size-4" />
        </button>
      </div>
    </div>
  );
}
