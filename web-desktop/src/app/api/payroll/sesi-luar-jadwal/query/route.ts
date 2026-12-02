import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  SESI_LUAR_JADWAL_SQL,
  type SesiLuarJadwal,
} from "@/lib/validations/cakupan-guru";
import {
  PESAN_PERIODE_PAYROLL_TIDAK_SAH,
  periodePayrollSah,
} from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

const bodySchema = z
  .object({ periodStart: z.string(), periodEnd: z.string() })
  .strict();

/** Sesi mengajar di luar jadwal (T-32). Padanan `desktop_payroll_sesi_luar_jadwal`. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (
      !parsed.success ||
      !periodePayrollSah(parsed.data.periodStart, parsed.data.periodEnd)
    ) {
      return noStoreJson(
        { sukses: false, pesan: PESAN_PERIODE_PAYROLL_TIDAK_SAH },
        400,
      );
    }
    const hasil = await getServerDatabase().execute({
      sql: SESI_LUAR_JADWAL_SQL,
      args: [parsed.data.periodStart, parsed.data.periodEnd],
    });
    const data: SesiLuarJadwal[] = hasil.rows.map((baris) => ({
      id_presensi_mapel: String(baris.id_presensi_mapel),
      id_guru: String(baris.id_guru),
      nama_guru: String(baris.nama_guru),
      tanggal: String(baris.tanggal),
      jam_ke: String(baris.jam_ke),
      nama_rombel: String(baris.nama_rombel),
      nama_mapel: String(baris.nama_mapel),
      luar_jadwal: Number(baris.luar_jadwal) === 1,
      hari_libur: Number(baris.hari_libur) === 1,
      tanpa_scan_masuk: Number(baris.tanpa_scan_masuk) === 1,
    }));
    return noStoreJson({ data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
