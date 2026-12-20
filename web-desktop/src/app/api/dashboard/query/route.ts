import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  getDashboardMetrics,
  getLaporanKehadiran,
  getRekapBulanan,
  getRekapHarian,
  getRiwayatScan,
  getTopKaryawanTerajin,
  getTrenMingguan,
  RentangLaporanError,
} from "@/lib/services/report";
import { parseKelompokPersonilFilter } from "@/lib/validations/kelompok-personil";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "dashboard.view");
    const body = await readJsonBody<Record<string, unknown>>(request);
    await ensureServerDatabaseInitialized();
    const parseKelompok = () => {
      try {
        return parseKelompokPersonilFilter(body.kelompok);
      } catch (err) {
        throw new ApiRequestError(
          err instanceof Error ? err.message : "Kelompok personil tidak valid.",
          400,
        );
      }
    };
    if (body.kind === "metrics")
      return noStoreJson({ data: await getDashboardMetrics(parseKelompok()) });
    if (body.kind === "weekly-trend")
      return noStoreJson({ data: await getTrenMingguan(parseKelompok()) });
    if (body.kind === "daily")
      return noStoreJson({
        data: await getRekapHarian({
          tanggal: typeof body.tanggal === "string" ? body.tanggal : undefined,
          tanggal_mulai:
            typeof body.tanggal_mulai === "string"
              ? body.tanggal_mulai
              : undefined,
          tanggal_selesai:
            typeof body.tanggal_selesai === "string"
              ? body.tanggal_selesai
              : undefined,
          divisi: typeof body.divisi === "string" ? body.divisi : undefined,
          kelompok: parseKelompok(),
          limit: Number(body.limit) || undefined,
          offset: Number(body.offset) || undefined,
        }),
      });
    if (body.kind === "scan-history")
      return noStoreJson({
        data: await getRiwayatScan({
          tanggal: typeof body.tanggal === "string" ? body.tanggal : undefined,
          tanggal_mulai:
            typeof body.tanggal_mulai === "string"
              ? body.tanggal_mulai
              : undefined,
          tanggal_selesai:
            typeof body.tanggal_selesai === "string"
              ? body.tanggal_selesai
              : undefined,
          search: typeof body.search === "string" ? body.search : undefined,
          limit: Number(body.limit) || undefined,
          offset: Number(body.offset) || undefined,
        }),
      });
    if (body.kind === "monthly")
      return noStoreJson({
        data: await getRekapBulanan({
          bulan: typeof body.bulan === "string" ? body.bulan : undefined,
          tahun: Number.isSafeInteger(Number(body.tahun))
            ? Number(body.tahun)
            : undefined,
          divisi: typeof body.divisi === "string" ? body.divisi : undefined,
          kelompok: parseKelompok(),
        }),
      });
    if (body.kind === "attendance-report") {
      await requireWebPermission(request, "dashboard.export");
      try {
        return noStoreJson({
          data: await getLaporanKehadiran(
            typeof body.tanggal_mulai === "string" ? body.tanggal_mulai : "",
            typeof body.tanggal_selesai === "string"
              ? body.tanggal_selesai
              : "",
          ),
        });
      } catch (error) {
        if (error instanceof RentangLaporanError)
          throw new ApiRequestError(error.message, 400);
        throw error;
      }
    }
    if (body.kind === "top") {
      try {
        const sortByRaw =
          typeof body.sort_by === "string" ? body.sort_by.trim() : "disiplin";
        if (sortByRaw !== "disiplin" && sortByRaw !== "jam_kerja") {
          throw new ApiRequestError("Urutan peringkat tidak valid.", 400);
        }
        return noStoreJson({
          data: await getTopKaryawanTerajin({
            limit: Math.min(50, Math.max(1, Number(body.limit) || 5)),
            kelompok: parseKelompok(),
            tanggal_mulai:
              typeof body.tanggal_mulai === "string"
                ? body.tanggal_mulai
                : undefined,
            tanggal_selesai:
              typeof body.tanggal_selesai === "string"
                ? body.tanggal_selesai
                : undefined,
            sort_by: sortByRaw,
          }),
        });
      } catch (error) {
        if (error instanceof RentangLaporanError)
          throw new ApiRequestError(error.message, 400);
        throw error;
      }
    }
    throw new ApiRequestError("Jenis data dashboard tidak dikenali.", 400);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
