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
  hapusAgendaPersiapan,
  simpanAgendaPersiapan,
  toggleAgendaPersiapan,
} from "@/lib/services/agenda-radar";
import { AgendaPersiapanActionSchema } from "@/lib/validations/agenda-radar";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const raw = await readJsonBody<unknown>(request);
    const parsed = AgendaPersiapanActionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiRequestError(
        parsed.error.issues[0]?.message ?? "Data checklist tidak valid.",
        400,
      );
    }

    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    if (parsed.data.action === "toggle") {
      // PIC yang ditugaskan cukup punya calendar.view; cek kepemilikan dilakukan di service.
      const user = await requireWebPermission(request, "calendar.view");
      if (!parsed.data.id_persiapan) {
        throw new ApiRequestError("ID checklist wajib diisi.", 400);
      }
      const data = await toggleAgendaPersiapan(
        client,
        user,
        parsed.data.id_persiapan,
        Boolean(parsed.data.selesai),
      );
      return noStoreJson({ sukses: true, ...data });
    }

    const user = await requireWebPermission(request, "calendar.manage");
    if (parsed.data.action === "delete") {
      if (!parsed.data.id_persiapan) {
        throw new ApiRequestError("ID checklist wajib diisi.", 400);
      }
      const data = await hapusAgendaPersiapan(client, parsed.data.id_persiapan);
      return noStoreJson({ sukses: true, ...data });
    }

    const data = await simpanAgendaPersiapan(
      client,
      user.username,
      parsed.data,
    );
    return noStoreJson({ sukses: true, ...data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
