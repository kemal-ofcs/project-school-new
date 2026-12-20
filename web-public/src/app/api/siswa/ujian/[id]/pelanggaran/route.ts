import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  COOKIE_PERANGKAT_UJIAN,
  validasiTokenPerangkat,
} from "@/lib/server/ujian-device";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  responValidasiGagal,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import {
  KEBIJAKAN_PELANGGARAN_UJIAN,
  kunciRateLimit,
  reservasiPercobaan,
} from "@/lib/services/rate-limit";
import { bacaSesiSiswa, tolakJikaModeArsip } from "@/lib/services/siswa-auth";
import { cekSkemaPelaksanaanUjian } from "@/lib/services/ujian-jadwal";
import { catatPelanggaranSiswa } from "@/lib/services/ujian-keamanan";
import { skemaCatatPelanggaranSiswa } from "@/lib/validations/ujian-pelaksanaan";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();
    const blokArsip = tolakJikaModeArsip(sesi);
    if (blokArsip) return blokArsip;

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const kunci = await kunciRateLimit(
      "ujian-pelanggaran",
      `${id}:${sesi.idSiswa}`,
    );
    const batas = await reservasiPercobaan(
      client,
      kunci,
      KEBIJAKAN_PELANGGARAN_UJIAN,
    );
    if (!batas.diizinkan) {
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message: "Laporan pelanggaran terlalu sering.",
        },
        {
          status: 429,
          headers: {
            ...HEADER_NO_STORE,
            "Retry-After": String(batas.cobaLagiDetik),
          },
        },
      );
    }

    const mentah = await bacaJsonBerbatas<unknown>(request, 8_192);
    const parsed = skemaCatatPelanggaranSiswa.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data pelanggaran tidak valid.",
      );
    }

    const tokenPerangkat = validasiTokenPerangkat(
      cookieStore.get(COOKIE_PERANGKAT_UJIAN)?.value,
    );

    const hasil = await catatPelanggaranSiswa(client, {
      idSiswa: sesi.idSiswa,
      idRombel: sesi.idRombel,
      idJadwal: id,
      jenis: parsed.data.jenis,
      detail: parsed.data.detail ?? null,
      tokenPerangkat,
    });
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "catat pelanggaran ujian siswa gagal");
  }
}
