"use client";

import { Eye, EyeOff, KeyRound, LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

export function FormMasukGuru() {
  const router = useRouter();
  const id = useId();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [lihatPassword, setLihatPassword] = useState(false);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  async function handleSubmit(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMemuat(true);
    setGalat(null);

    try {
      const jawaban = await fetch("/api/guru/masuk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          totpCode: requiresTotp ? totpCode.trim() : undefined,
        }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        if (isi?.requiresTotp) {
          setRequiresTotp(true);
        }
        setGalat(
          String(isi?.message ?? "Gagal masuk. Periksa kembali data Anda."),
        );
        return;
      }

      router.replace("/guru");
      router.refresh();
    } catch (error) {
      console.error("[web-public] masuk portal guru gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
      setMemuat(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor={`${id}-identifier`}
          className="block text-sm font-medium text-foreground"
        >
          Nama Pengguna, Kode Operator, atau Email
        </label>
        <input
          id={`${id}-identifier`}
          name="identifier"
          type="text"
          autoComplete="username"
          required
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          disabled={memuat}
          placeholder="contoh: budi.guru"
          className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor={`${id}-password`}
          className="block text-sm font-medium text-foreground"
        >
          Kata Sandi
        </label>
        <div className="relative">
          <input
            id={`${id}-password`}
            name="password"
            type={lihatPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={memuat}
            placeholder="Masukkan kata sandi"
            className="h-12 w-full rounded-xl border border-border bg-background pr-12 pl-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            aria-label={
              lihatPassword ? "Sembunyikan kata sandi" : "Lihat kata sandi"
            }
            onClick={() => setLihatPassword((prev) => !prev)}
            className="absolute top-0 right-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            {lihatPassword ? (
              <EyeOff className="h-5 w-5" />
            ) : (
              <Eye className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {requiresTotp ? (
        <div className="space-y-1.5 rounded-xl border border-border bg-muted/40 p-4">
          <label
            htmlFor={`${id}-totp`}
            className="flex items-center gap-2 text-sm font-medium text-foreground"
          >
            <KeyRound className="h-4 w-4 text-primary" />
            <span>Kode Verifikasi Dua Langkah (2FA)</span>
          </label>
          <input
            id={`${id}-totp`}
            name="totpCode"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            disabled={memuat}
            placeholder="6 digit kode autentikator atau kode pemulihan"
            className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      ) : null}

      {galat ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {galat}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={memuat}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground transition active:scale-[0.98] hover:opacity-95 disabled:opacity-50"
      >
        <LogIn className="h-5 w-5" />
        <span>{memuat ? "Memeriksa..." : "Masuk ke Portal Guru"}</span>
      </button>
    </form>
  );
}
