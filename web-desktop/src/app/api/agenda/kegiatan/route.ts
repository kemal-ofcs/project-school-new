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
  batalkanAgendaKegiatan,
  simpanAgendaKegiatan,
} from "@/lib/services/agenda-radar";
import { AgendaKegiatanSaveSchema } from "@/lib/validations/agenda-radar";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const user = await requireWebPermission(request, "calendar.manage");
    await ensureServerDatabaseInitialized();

    const raw = await readJsonBody<unknown>(request);
    const parsed = AgendaKegiatanSaveSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiRequestError(
        parsed.error.issues[0]?.message ?? "Data agenda tidak valid.",
        400,
      );
    }

    const client = getServerDatabase();
    if (parsed.data.action === "cancel") {
      if (!parsed.data.id_agenda) {
        throw new ApiRequestError(
          "ID agenda wajib diisi untuk pembatalan.",
          400,
        );
      }
      const data = await batalkanAgendaKegiatan(
        client,
        parsed.data.id_agenda,
        user.username,
        parsed.data.alasan_batal,
      );
      return noStoreJson({ sukses: true, ...data });
    }

    const data = await simpanAgendaKegiatan(client, user.username, parsed.data);
    return noStoreJson({ sukses: true, ...data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
