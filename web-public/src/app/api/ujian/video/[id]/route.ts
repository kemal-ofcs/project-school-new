import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import { COOKIE_SESI_WALI } from "@/lib/server/wali-session";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import { bacaSesiSiswa } from "@/lib/services/siswa-auth";
import {
  bacaMetaVideoUjianGuru,
  cekSkemaBankSoal,
  cekSkemaVideoUjian,
} from "@/lib/services/ujian-bank-soal";
import {
  type AktorGambarUjian,
  bacaMetaVideoUjianTerotorisasi,
  bacaPotonganRentangVideo,
} from "@/lib/services/ujian-jadwal";
import { bacaSesiWali } from "@/lib/services/wali-auth";
import { uraiRangeByteVideo } from "@/lib/validations/ujian-bank-soal";

export const runtime = "nodejs";

export async function GET(
  request: Request,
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
    await cekSkemaVideoUjian(client);
    const { id } = await params;

    const cekV83 = await client.execute(
      `SELECT COUNT(*) AS total FROM sqlite_master
        WHERE type = 'table' AND name IN ('ujian_jadwal', 'ujian_peserta', 'ujian_jawaban');`,
    );
    const adaV83 = Number(cekV83.rows[0]?.total ?? 0) === 3;

    const kandidatAktor: AktorGambarUjian[] = [];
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

    let meta: {
      idVideo: string;
      mimeType: string;
      ukuranByte: number;
      jumlahPotongan: number;
    } | null = null;

    if (adaV83) {
      for (const aktor of kandidatAktor) {
        meta = await bacaMetaVideoUjianTerotorisasi(client, aktor, id);
        if (meta) break;
      }
    } else if (sesiGuru) {
      meta = await bacaMetaVideoUjianGuru(client, sesiGuru.idGuru, id);
    }

    if (!meta) {
      return new NextResponse(null, { status: 404 });
    }

    const hasilRange = uraiRangeByteVideo(
      request.headers.get("range"),
      meta.ukuranByte,
    );
    if (hasilRange.jenis === "tidak_sah") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${meta.ukuranByte}`,
          "Accept-Ranges": "bytes",
          "Cache-Control": "private, no-store",
        },
      });
    }

    const awal = hasilRange.jenis === "parsial" ? hasilRange.awal : 0;
    const akhir =
      hasilRange.jenis === "parsial" ? hasilRange.akhir : meta.ukuranByte - 1;

    const bytes = await bacaPotonganRentangVideo(
      client,
      meta.idVideo,
      awal,
      akhir,
    );
    if (!bytes) {
      return new NextResponse(null, { status: 404 });
    }

    const headers: Record<string, string> = {
      "Content-Type": meta.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };

    if (hasilRange.jenis === "parsial") {
      headers["Content-Range"] = `bytes ${awal}-${akhir}/${meta.ukuranByte}`;
      return new NextResponse(new Uint8Array(bytes), {
        status: 206,
        headers,
      });
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("[web-public] gagal membaca video ujian:", error);
    return new NextResponse(null, { status: 404 });
  }
}
