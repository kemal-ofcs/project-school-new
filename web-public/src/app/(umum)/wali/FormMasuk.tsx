"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

type ModeMasuk = "password" | "otp";

type Langkah =
  | { tahap: "form_masuk" }
  | { tahap: "otp_kode"; nomorInduk: string; nomorTersamar: string | null }
  | { tahap: "wajib_ganti_password"; passwordLama: string }
  | { tahap: "memproses" };

export function FormMasuk() {
  const router = useRouter();
  const id = useId();
  const [mode, setMode] = useState<ModeMasuk>("password");
  const [langkah, setLangkah] = useState<Langkah>({ tahap: "form_masuk" });
  const [galat, setGalat] = useState<string | null>(null);
  const [lihatPassword, setLihatPassword] = useState(false);
  const [lihatPasswordBaru, setLihatPasswordBaru] = useState(false);
  const [lihatKonfirmasi, setLihatKonfirmasi] = useState(false);

  // Penjaga klik ganda
  const isSubmittingRef = useRef(false);

  async function masukPassword(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    const data = new FormData(peristiwa.currentTarget);
    const nomorInduk = String(data.get("nomorInduk") ?? "").trim();
    const password = String(data.get("password") ?? "");

    try {
      const jawaban = await fetch("/api/wali/masuk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          metode: "password",
          nomorInduk,
          password,
        }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(
          String(isi?.message ?? "Nomor induk atau kata sandi tidak cocok."),
        );
        return;
      }

      if (isi.perluGantiPassword) {
        setLangkah({ tahap: "wajib_ganti_password", passwordLama: password });
        return;
      }

      router.replace("/wali/kehadiran");
      router.refresh();
    } catch (error) {
      console.error("[web-public] masuk password gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function simpanPasswordBaru(
    peristiwa: React.FormEvent<HTMLFormElement>,
  ) {
    peristiwa.preventDefault();
    if (langkah.tahap !== "wajib_ganti_password") return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    const data = new FormData(peristiwa.currentTarget);
    const passwordBaru = String(data.get("passwordBaru") ?? "");
    const konfirmasi = String(data.get("konfirmasiPassword") ?? "");

    if (passwordBaru.length < 8) {
      setGalat("Kata sandi baru minimal 8 karakter.");
      isSubmittingRef.current = false;
      return;
    }

    if (passwordBaru !== konfirmasi) {
      setGalat("Konfirmasi kata sandi tidak cocok.");
      isSubmittingRef.current = false;
      return;
    }

    if (passwordBaru === langkah.passwordLama) {
      setGalat("Kata sandi baru tidak boleh sama dengan kata sandi bawaan.");
      isSubmittingRef.current = false;
      return;
    }

    try {
      const jawaban = await fetch("/api/wali/ganti-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          passwordLama: langkah.passwordLama,
          passwordBaru,
        }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(String(isi?.message ?? "Gagal mengubah kata sandi."));
        return;
      }

      router.replace("/wali/kehadiran");
      router.refresh();
    } catch (error) {
      console.error("[web-public] simpan password baru gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function mintaKodeOtp(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    const data = new FormData(peristiwa.currentTarget);
    const nomorInduk = String(data.get("nomorInduk") ?? "").trim();
    setGalat(null);
    setLangkah({ tahap: "memproses" });

    try {
      const jawaban = await fetch("/api/wali/minta-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nomorInduk }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(String(isi?.message ?? "Kode gagal dikirim."));
        setLangkah({ tahap: "form_masuk" });
        return;
      }

      setLangkah({
        tahap: "otp_kode",
        nomorInduk,
        nomorTersamar: isi.nomorTersamar ?? null,
      });
    } catch (error) {
      console.error("[web-public] permintaan kode gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
      setLangkah({ tahap: "form_masuk" });
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function masukOtp(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (langkah.tahap !== "otp_kode") return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    try {
      const data = new FormData(peristiwa.currentTarget);
      const jawaban = await fetch("/api/wali/masuk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          metode: "otp",
          nomorInduk: langkah.nomorInduk,
          kode: String(data.get("kode") ?? "").trim(),
        }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(String(isi?.message ?? "Kode tidak cocok."));
        return;
      }

      router.replace("/wali/kehadiran");
      router.refresh();
    } catch (error) {
      console.error("[web-public] masuk gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  // 1. Tampilan Wajib Ganti Password (Login Perdana)
  if (langkah.tahap === "wajib_ganti_password") {
    return (
      <form className="space-y-4" onSubmit={simpanPasswordBaru}>
        <div className="rounded-lg border border-garis bg-latar-lembut p-4 text-sm leading-relaxed">
          <p className="font-medium text-teks">
            Selamat datang di Portal Wali Murid!
          </p>
          <p className="mt-1 text-teks-lembut text-xs">
            Karena ini pertama kali Anda masuk, silakan buat kata sandi baru
            untuk mengamankan akses data anak Anda.
          </p>
        </div>

        <div>
          <label
            className="block text-sm text-teks-lembut"
            htmlFor={`${id}-password-baru`}
          >
            Kata Sandi Baru (min. 8 karakter)
          </label>
          <div className="relative mt-1">
            <input
              autoComplete="new-password"
              className="w-full rounded-md border border-garis bg-latar py-2 pl-3 pr-11 text-teks"
              id={`${id}-password-baru`}
              minLength={8}
              name="passwordBaru"
              required
              type={lihatPasswordBaru ? "text" : "password"}
            />
            <button
              type="button"
              onClick={() => setLihatPasswordBaru((prev) => !prev)}
              aria-label={
                lihatPasswordBaru
                  ? "Sembunyikan kata sandi baru"
                  : "Tampilkan kata sandi baru"
              }
              aria-pressed={lihatPasswordBaru}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-teks-lembut transition hover:text-teks"
            >
              {lihatPasswordBaru ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            className="block text-sm text-teks-lembut"
            htmlFor={`${id}-konfirmasi-password`}
          >
            Ulangi Kata Sandi Baru
          </label>
          <div className="relative mt-1">
            <input
              autoComplete="new-password"
              className="w-full rounded-md border border-garis bg-latar py-2 pl-3 pr-11 text-teks"
              id={`${id}-konfirmasi-password`}
              minLength={8}
              name="konfirmasiPassword"
              required
              type={lihatKonfirmasi ? "text" : "password"}
            />
            <button
              type="button"
              onClick={() => setLihatKonfirmasi((prev) => !prev)}
              aria-label={
                lihatKonfirmasi
                  ? "Sembunyikan konfirmasi kata sandi baru"
                  : "Tampilkan konfirmasi kata sandi baru"
              }
              aria-pressed={lihatKonfirmasi}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-teks-lembut transition hover:text-teks"
            >
              {lihatKonfirmasi ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {galat ? (
          <p className="rounded-md border border-garis bg-latar-lembut p-3 text-sm text-red-600 dark:text-red-400">
            {galat}
          </p>
        ) : null}

        <button
          className="w-full rounded-md bg-aksen px-5 py-3 font-medium text-aksen-teks"
          type="submit"
        >
          Simpan &amp; Masuk ke Portal
        </button>
      </form>
    );
  }

  // 2. Tampilan Masukkan Kode OTP WhatsApp
  if (langkah.tahap === "otp_kode") {
    return (
      <form className="space-y-4" onSubmit={masukOtp}>
        <div className="rounded-lg border border-garis bg-latar-lembut p-4 text-sm text-teks-lembut leading-relaxed">
          {langkah.nomorTersamar ? (
            <>
              Kode enam digit dikirim ke nomor WhatsApp wali yang terdaftar di
              sekolah: <strong>{langkah.nomorTersamar}</strong>
            </>
          ) : (
            <>
              Jika nomor induk tersebut terdaftar, kode enam digit telah dikirim
              ke nomor WhatsApp wali yang tercatat di sekolah.
            </>
          )}
        </div>

        <div>
          <label
            className="block text-sm text-teks-lembut"
            htmlFor={`${id}-kode`}
          >
            Kode enam digit
          </label>
          <input
            autoComplete="one-time-code"
            className="mt-1 w-full rounded-md border border-garis bg-latar px-3 py-2 text-center font-mono text-xl tracking-[0.4em]"
            id={`${id}-kode`}
            inputMode="numeric"
            maxLength={6}
            name="kode"
            pattern="[0-9]{6}"
            required
            type="text"
          />
        </div>

        {galat ? (
          <p className="rounded-md border border-garis bg-latar-lembut p-3 text-sm text-red-600 dark:text-red-400">
            {galat}
          </p>
        ) : null}

        <button
          className="w-full rounded-md bg-aksen px-5 py-3 font-medium text-aksen-teks"
          type="submit"
        >
          Masuk
        </button>
        <button
          className="w-full text-sm text-teks-lembut underline"
          onClick={() => {
            setGalat(null);
            setLangkah({ tahap: "form_masuk" });
          }}
          type="button"
        >
          Ganti nomor induk
        </button>
      </form>
    );
  }

  // 3. Tampilan Form Masuk Utama (Dual Tab: Kata Sandi & WhatsApp OTP)
  const memproses = langkah.tahap === "memproses";

  return (
    <div className="space-y-5">
      {/* Tab Switcher */}
      <div className="portal-tab-strip grid grid-cols-2 gap-1">
        <button
          className={`rounded-lg py-2 text-xs font-semibold transition-all ${
            mode === "password"
              ? "bg-[var(--portal-surface)] text-foreground shadow-xs ring-1 ring-[var(--portal-border)]"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => {
            setMode("password");
            setGalat(null);
          }}
          type="button"
        >
          Kata Sandi
        </button>
        <button
          className={`rounded-lg py-2 text-xs font-semibold transition-all ${
            mode === "otp"
              ? "bg-[var(--portal-surface)] text-foreground shadow-xs ring-1 ring-[var(--portal-border)]"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => {
            setMode("otp");
            setGalat(null);
          }}
          type="button"
        >
          WhatsApp OTP
        </button>
      </div>

      {mode === "password" ? (
        <form className="space-y-4" onSubmit={masukPassword}>
          <div className="space-y-1.5">
            <label
              className="block text-sm font-medium text-foreground"
              htmlFor={`${id}-induk-password`}
            >
              NIS atau NISN anak
            </label>
            <input
              className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              id={`${id}-induk-password`}
              inputMode="numeric"
              maxLength={40}
              name="nomorInduk"
              placeholder="Contoh: 0012345678"
              required
              type="text"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                className="block text-sm font-medium text-foreground"
                htmlFor={`${id}-password`}
              >
                Kata Sandi
              </label>
              <button
                className="text-xs font-medium text-muted-foreground transition hover:text-foreground"
                onClick={() => setLihatPassword(!lihatPassword)}
                type="button"
              >
                {lihatPassword ? "Sembunyikan" : "Tampilkan"}
              </button>
            </div>
            <input
              autoComplete="current-password"
              className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              id={`${id}-password`}
              name="password"
              placeholder="Kata sandi akun wali"
              required
              type={lihatPassword ? "text" : "password"}
            />
            <p className="pt-0.5 text-xs leading-relaxed text-muted-foreground">
              Kata sandi awal tercetak di slip akun wali dari sekolah. Lupa kata
              sandi? Masuk dengan kode WhatsApp, lalu buat kata sandi baru di
              halaman Profil. Tanpa WhatsApp, hubungi tata usaha sekolah.
            </p>
          </div>

          {galat ? (
            <p
              role="alert"
              className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300"
            >
              {galat}
            </p>
          ) : null}

          <button
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground shadow-sm transition active:scale-[0.98] hover:opacity-95 disabled:opacity-50"
            type="submit"
          >
            Masuk dengan Kata Sandi
          </button>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={mintaKodeOtp}>
          <div className="space-y-1.5">
            <label
              className="block text-sm font-medium text-foreground"
              htmlFor={`${id}-induk-otp`}
            >
              NIS atau NISN anak
            </label>
            <input
              className="h-12 w-full rounded-xl border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              disabled={memproses}
              id={`${id}-induk-otp`}
              inputMode="numeric"
              maxLength={40}
              name="nomorInduk"
              placeholder="Contoh: 0012345678"
              required
              type="text"
            />
            <p className="pt-0.5 text-xs leading-relaxed text-muted-foreground">
              Kode sekali pakai (OTP) akan dikirim ke nomor WhatsApp wali murid
              yang terdaftar di sekolah.
            </p>
          </div>

          {galat ? (
            <p
              role="alert"
              className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300"
            >
              {galat}
            </p>
          ) : null}

          <button
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground shadow-sm transition active:scale-[0.98] hover:opacity-95 disabled:opacity-50"
            disabled={memproses}
            type="submit"
          >
            {memproses ? "Mengirim kode…" : "Kirim Kode WhatsApp"}
          </button>
        </form>
      )}
    </div>
  );
}
