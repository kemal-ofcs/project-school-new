"use client";

import { Eye, EyeOff, LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

export function FormMasukSiswa() {
  const router = useRouter();
  const id = useId();
  const [nomorInduk, setNomorInduk] = useState("");
  const [password, setPassword] = useState("");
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
      const jawaban = await fetch("/api/siswa/masuk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nomorInduk: nomorInduk.trim(),
          password,
        }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(
          String(
            isi?.message ?? "NIPD/NISN atau kata sandi ujian tidak cocok.",
          ),
        );
        return;
      }

      router.replace("/siswa");
      router.refresh();
    } catch (error) {
      console.error("[web-public] masuk portal siswa gagal:", error);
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
          htmlFor={`${id}-nomor`}
          className="block text-sm font-medium text-foreground"
        >
          NIPD / NISN
        </label>
        <input
          id={`${id}-nomor`}
          name="nomorInduk"
          type="text"
          inputMode="numeric"
          autoComplete="username"
          required
          value={nomorInduk}
          onChange={(e) => setNomorInduk(e.target.value)}
          disabled={memuat}
          placeholder="Masukkan NIPD atau NISN Anda"
          className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor={`${id}-password`}
          className="block text-sm font-medium text-foreground"
        >
          Kata Sandi Ujian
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
            placeholder="Sesuai kartu peserta ujian"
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
        <span>{memuat ? "Memeriksa..." : "Masuk Ruang Ujian"}</span>
      </button>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Kata sandi ujian tercantum pada Kartu Peserta Ujian yang dibagikan
        panitia atau wali kelas. Bila lupa, mintalah operator/pengawas mereset
        sandi Anda.
      </p>
    </form>
  );
}
