import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import { COOKIE_SESI_WALI } from "@/lib/server/wali-session";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import { bacaSesiSiswa } from "@/lib/services/siswa-auth";
import {
  bacaGambarUjianGuru,
  cekSkemaBankSoal,
} from "@/lib/services/ujian-bank-soal";
import { bacaGambarUjianTerotorisasi } from "@/lib/services/ujian-jadwal";
import { bacaSesiWali } from "@/lib/services/wali-auth";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const cookieStore = await cookies();
    const tokenGuru = cookieStore.get(COOKIE_SESI_GURU)?.value ?? "";
    const tokenSiswa = cookieStore.get(COOKIE_SESI_SISWA)?.value ?? "";
    const tokenWali = cookieStore.get(COOKIE_SESI_WALI)?.value ?? "";

    const [sesiGuru, sesiSiswa, sesiWali] = await Promise.all([
      tokenGuru ? bacaSesiGuru(client, tokenGuru) : Promise.resolve(null),
      tokenSiswa ? bacaSesiSiswa(client, tokenSiswa) : Promise.resolve(null),
      tokenWali ? bacaSesiWali(client, tokenWali) : Promise.resolve(null),
    ]);

    if (!sesiGuru && !sesiSiswa && !sesiWali) {
      return new NextResponse(null, { status: 401 });
    }

    await cekSkemaBankSoal(client);
    const { id } = await params;

    // Cek apakah tabel pelaksanaan ujian (v83) sudah tersedia; jika belum, pakai pembacaan guru v82.
    const cekV83 = await client.execute(
      `SELECT COUNT(*) AS total FROM sqlite_master
        WHERE type = 'table' AND name IN ('ujian_jadwal', 'ujian_peserta', 'ujian_jawaban');`,
    );
    const adaV83 = Number(cekV83.rows[0]?.total ?? 0) === 3;

    type AktorGambar =
      | { peran: "guru"; idGuru: string }
      | { peran: "siswa"; idSiswa: string; idRombel: string }
      | { peran: "wali"; idSiswa: string };

    const kandidatAktor: AktorGambar[] = [];
    if (sesiGuru) {
      kandidatAktor.push({ peran: "guru", idGuru: sesiGuru.idGuru });
    }
    if (sesiSiswa) {
      kandidatAktor.push({
        peran: "siswa",
        idSiswa: sesiSiswa.idSiswa,
        idRombel: sesiSiswa.idRombel,
      });
    }
    if (sesiWali) {
      kandidatAktor.push({ peran: "wali", idSiswa: sesiWali.idSiswa });
    }

    let gambar: { mimeType: string; bytes: Buffer } | null = null;
    if (adaV83) {
      for (const aktor of kandidatAktor) {
        gambar = await bacaGambarUjianTerotorisasi(client, aktor, id);
        if (gambar) break;
      }
    } else if (sesiGuru) {
      gambar = await bacaGambarUjianGuru(client, sesiGuru.idGuru, id);
    }

    if (!gambar) {
      return new NextResponse(null, { status: 404 });
    }

    return new NextResponse(new Uint8Array(gambar.bytes), {
      status: 200,
      headers: {
        "Content-Type": gambar.mimeType,
        "Content-Length": String(gambar.bytes.length),
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[web-public] gagal membaca gambar ujian:", error);
    return new NextResponse(null, { status: 404 });
  }
}
