import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  ambilPengaturanRadar,
  bangunPesanDigestSekarang,
  jalankanMorningDigest,
  simpanPengaturanRadar,
} from "@/lib/services/agenda-radar";
import { RadarSettingsUpdateSchema } from "@/lib/validations/agenda-radar";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const body = await readJsonBody<{
      action?: string;
      paksa?: boolean;
      settings?: unknown;
    }>(request);

    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    if (body.action === "get") {
      await requireWebPermission(request, "calendar.view");
      const settings = await ambilPengaturanRadar(client);
      return noStoreJson({ sukses: true, settings });
    }

    if (body.action === "save") {
      await requireWebPermission(request, "settings.manage");
      const parsed = RadarSettingsUpdateSchema.safeParse(body.settings);
      if (!parsed.success) {
        throw new ApiRequestError(
          parsed.error.issues[0]?.message ?? "Pengaturan radar tidak valid.",
          400,
        );
      }
      const settings = await simpanPengaturanRadar(client, parsed.data);
      return noStoreJson({ sukses: true, settings });
    }

    if (body.action === "preview_digest") {
      await requireWebPermission(request, "settings.manage");
      const cfg = await ambilPengaturanRadar(client);
      const tglRes = await client.execute(
        "SELECT date('now', '+7 hours') AS today;",
      );
      const hariIni = String(tglRes.rows[0]?.today ?? "");
      const pesan = await bangunPesanDigestSekarang(
        client,
        hariIni,
        cfg.reimburseSlaHari,
        cfg.reimburseTungguHari,
      );
      return noStoreJson({ sukses: true, pesan });
    }

    if (body.action === "run_digest") {
      const paksa = Boolean(body.paksa);
      await requireWebPermission(
        request,
        paksa ? "settings.manage" : "calendar.view",
      );
      const hasil = await jalankanMorningDigest(client, { paksa });
      return noStoreJson({ sukses: true, ...hasil });
    }

    throw new ApiRequestError("Aksi pengaturan radar tidak dikenal.", 400);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
