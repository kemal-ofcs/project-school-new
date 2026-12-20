import type { NextRequest } from "next/server";
import {
  requireAnyWebPermission,
  requireWebPermission,
} from "@/lib/server/auth/authorize";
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
  ambilDetailRencanaBelanja,
  batalkanRencanaBelanja,
  simpanRencanaBelanja,
  tautkanRencanaKePengajuan,
} from "@/lib/services/agenda-radar";
import { InventoryRencanaActionSchema } from "@/lib/validations/agenda-radar";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const raw = await readJsonBody<unknown>(request);
    const parsed = InventoryRencanaActionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiRequestError(
        parsed.error.issues[0]?.message ?? "Data rencana belanja tidak valid.",
        400,
      );
    }

    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    if (parsed.data.action === "detail") {
      await requireWebPermission(request, "inventory.view");
      if (!parsed.data.id_rencana) {
        throw new ApiRequestError("ID rencana belanja wajib diisi.", 400);
      }
      const data = await ambilDetailRencanaBelanja(
        client,
        parsed.data.id_rencana,
      );
      return noStoreJson({ sukses: true, ...data });
    }

    const user = await requireAnyWebPermission(request, [
      "inventory.manage",
      "inventory.record",
    ]);

    if (parsed.data.action === "cancel") {
      if (!parsed.data.id_rencana) {
        throw new ApiRequestError("ID rencana belanja wajib diisi.", 400);
      }
      const data = await batalkanRencanaBelanja(
        client,
        parsed.data.id_rencana,
        user.username,
        parsed.data.alasan_batal,
      );
      return noStoreJson({ sukses: true, ...data });
    }

    if (parsed.data.action === "link") {
      if (!parsed.data.id_rencana || !parsed.data.id_pengajuan) {
        throw new ApiRequestError(
          "ID rencana dan ID pengajuan wajib diisi.",
          400,
        );
      }
      const data = await tautkanRencanaKePengajuan(
        client,
        parsed.data.id_rencana,
        parsed.data.id_pengajuan,
        user.username,
      );
      return noStoreJson({ sukses: true, ...data });
    }

    const data = await simpanRencanaBelanja(client, user.username, parsed.data);
    return noStoreJson({ sukses: true, ...data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
