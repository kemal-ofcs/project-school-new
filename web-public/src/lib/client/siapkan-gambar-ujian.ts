import { optimizeImageDataUrl } from "@/lib/client/image-optimizer";
import {
  MAKS_BYTE_GAMBAR_UJIAN,
  MIME_GAMBAR_UJIAN,
  type MimeGambarUjian,
  ukuranBase64Gambar,
} from "@/lib/validations/ujian-bank-soal";

const TARGET_BYTE_GAMBAR = 250 * 1024;

const LANGKAH_KOMPRESI: readonly [number, number][] = [
  [1600, 0.85],
  [1600, 0.72],
  [1280, 0.7],
  [1024, 0.6],
];

export type HasilSiapkanGambarUjian =
  | {
      ok: true;
      dataUrl: string;
      mimeType: MimeGambarUjian;
      ukuranByte: number;
    }
  | { ok: false; pesan: string };

function bacaFileSebagaiDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Berkas gambar gagal dibaca."));
    reader.readAsDataURL(file);
  });
}

export async function siapkanGambarUjian(
  file: File,
): Promise<HasilSiapkanGambarUjian> {
  if (!file.type.startsWith("image/")) {
    return {
      ok: false,
      pesan: "Pilih berkas gambar berformat JPG, PNG, atau WEBP.",
    };
  }

  const asliDataUrl = await bacaFileSebagaiDataUrl(file);
  const mimeAsli = MIME_GAMBAR_UJIAN.find((m) => m === file.type);

  if (mimeAsli && file.size > 0 && file.size <= TARGET_BYTE_GAMBAR) {
    const b64 = asliDataUrl.slice(asliDataUrl.indexOf(",") + 1);
    const ukuran = ukuranBase64Gambar(b64);
    if (ukuran > 0 && ukuran <= MAKS_BYTE_GAMBAR_UJIAN) {
      return {
        ok: true,
        dataUrl: asliDataUrl,
        mimeType: mimeAsli,
        ukuranByte: ukuran,
      };
    }
  }

  const targetMime: MimeGambarUjian =
    file.type === "image/png" || file.type === "image/webp"
      ? "image/webp"
      : "image/jpeg";

  let hasil: { dataUrl: string; optimizedSizeBytes: number } | null = null;
  for (const [sisi, mutu] of LANGKAH_KOMPRESI) {
    try {
      hasil = await optimizeImageDataUrl(asliDataUrl, file.size, {
        maxWidth: sisi,
        maxHeight: sisi,
        quality: mutu,
        mimeType: targetMime,
        fit: "shrink",
      });
    } catch {
      return {
        ok: false,
        pesan:
          "Format gambar ini tidak didukung peramban. Gunakan JPG, PNG, atau WEBP.",
      };
    }
    if (hasil.optimizedSizeBytes <= TARGET_BYTE_GAMBAR) break;
  }

  if (!hasil || hasil.optimizedSizeBytes > MAKS_BYTE_GAMBAR_UJIAN) {
    return {
      ok: false,
      pesan:
        "Gambar masih melebihi 400 KB setelah dikompres. Pilih gambar lain.",
    };
  }

  const b64Hasil = hasil.dataUrl.slice(hasil.dataUrl.indexOf(",") + 1);
  const mimeHasil = hasil.dataUrl.startsWith("data:image/webp;")
    ? "image/webp"
    : "image/jpeg";

  return {
    ok: true,
    dataUrl: hasil.dataUrl,
    mimeType: mimeHasil,
    ukuranByte: ukuranBase64Gambar(b64Hasil),
  };
}
