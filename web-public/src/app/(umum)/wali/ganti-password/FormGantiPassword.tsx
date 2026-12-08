"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

/**
 * Layar ganti password wajib, berdiri sendiri di `/wali/ganti-password`.
 *
 * Kembarannya ada di dalam `FormMasuk.tsx` sebagai langkah kedua tepat setelah
 * login — di sana `passwordLama` masih ada di memori, jadi wali tidak perlu
 * mengetiknya lagi. Halaman ini melayani jalur yang lain: wali yang menutup
 * dialog itu, menutup tab-nya, atau membuka portal dari perangkat lain dengan
 * sesi yang masih hidup. Karena `passwordLama` tidak lagi ada di memori, ia
 * diminta ulang — dan `POST /api/wali/ganti-password` memang menuntutnya,
 * sehingga sesi yang dicuri pun tidak bisa mengunci akun dengan password baru.
 *
 * Satu pengecualian: wali yang baru masuk lewat kode WhatsApp
 * (`tanpaPasswordLama`) sudah membuktikan penguasaan nomor wali, dan justru
 * sedang lupa password-nya. Server memeriksa ulang syarat itu sendiri.
 */
export function FormGantiPassword({
  wajib,
  tanpaPasswordLama,
}: {
  wajib: boolean;
  tanpaPasswordLama: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const isSubmittingRef = useRef(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [lihatLama, setLihatLama] = useState(false);
  const [lihatBaru, setLihatBaru] = useState(false);
  const [lihatKonfirmasi, setLihatKonfirmasi] = useState(false);

  async function simpan(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    const data = new FormData(peristiwa.currentTarget);
    const passwordLama = String(data.get("passwordLama") ?? "");
    const passwordBaru = String(data.get("passwordBaru") ?? "");
    const konfirmasi = String(data.get("konfirmasiPassword") ?? "");

    if (passwordBaru.length < 10) {
      setGalat("Kata sandi baru minimal 10 karakter.");
      isSubmittingRef.current = false;
      return;
    }
    if (passwordBaru !== konfirmasi) {
      setGalat("Konfirmasi kata sandi tidak cocok.");
      isSubmittingRef.current = false;
      return;
    }
    if (passwordLama && passwordBaru === passwordLama) {
      setGalat("Kata sandi baru tidak boleh sama dengan kata sandi saat ini.");
      isSubmittingRef.current = false;
      return;
    }

    try {
      const jawaban = await fetch("/api/wali/ganti-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passwordLama, passwordBaru }),
      });
      const isi = await jawaban.json();

      if (!jawaban.ok) {
        setGalat(String(isi?.message ?? "Gagal mengubah kata sandi."));
        return;
      }

      router.replace("/wali/kehadiran");
      router.refresh();
    } catch (error) {
      console.error("[web-public] ganti password wali gagal:", error);
      setGalat("Tidak dapat menghubungi server. Periksa koneksi Anda.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  return (
    <form className="space-y-4" onSubmit={simpan}>
      {wajib ? (
        <div className="rounded-lg border border-garis bg-latar-lembut p-4 text-sm leading-relaxed">
          <p className="font-medium text-teks">
            Kata sandi Anda masih kata sandi sementara dari sekolah
          </p>
          <p className="mt-1 text-teks-lembut text-xs">
            Kata sandi itu pernah tercetak di slip dan dilihat petugas sekolah.
            Buat kata sandi Anda sendiri sebelum melihat data anak.
          </p>
        </div>
      ) : null}

      {tanpaPasswordLama ? (
        <p className="rounded-lg border border-garis bg-latar-lembut p-4 text-sm text-teks-lembut leading-relaxed">
          Anda baru masuk dengan kode WhatsApp, jadi kata sandi lama tidak
          diperlukan.
        </p>
      ) : (
        <div>
          <label
            className="block text-sm text-teks-lembut"
            htmlFor={`${id}-password-lama`}
          >
            Kata Sandi Saat Ini
          </label>
          <div className="relative mt-1">
            <input
              autoComplete="current-password"
              className="w-full rounded-md border border-garis bg-latar py-2 pl-3 pr-11 text-teks"
              id={`${id}-password-lama`}
              name="passwordLama"
              required
              type={lihatLama ? "text" : "password"}
            />
            <button
              type="button"
              onClick={() => setLihatLama((prev) => !prev)}
              aria-label={
                lihatLama
                  ? "Sembunyikan kata sandi saat ini"
                  : "Tampilkan kata sandi saat ini"
              }
              aria-pressed={lihatLama}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-teks-lembut transition hover:text-teks"
            >
              {lihatLama ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          <p className="mt-1 text-teks-lembut text-xs">
            Lupa? Keluar, lalu masuk dengan kode WhatsApp dan buka halaman ini
            lagi dalam 15 menit.
          </p>
        </div>
      )}

      <div>
        <label
          className="block text-sm text-teks-lembut"
          htmlFor={`${id}-password-baru`}
        >
          Kata Sandi Baru (min. 10 karakter, bukan nomor induk)
        </label>
        <div className="relative mt-1">
          <input
            autoComplete="new-password"
            className="w-full rounded-md border border-garis bg-latar py-2 pl-3 pr-11 text-teks"
            id={`${id}-password-baru`}
            minLength={10}
            name="passwordBaru"
            required
            type={lihatBaru ? "text" : "password"}
          />
          <button
            type="button"
            onClick={() => setLihatBaru((prev) => !prev)}
            aria-label={
              lihatBaru
                ? "Sembunyikan kata sandi baru"
                : "Tampilkan kata sandi baru"
            }
            aria-pressed={lihatBaru}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-teks-lembut transition hover:text-teks"
          >
            {lihatBaru ? (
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
            minLength={10}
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
