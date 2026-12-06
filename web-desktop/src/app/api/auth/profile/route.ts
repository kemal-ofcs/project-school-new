import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebSession } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { muatProfilSaya } from "@/lib/services/profil-saya";

export const runtime = "nodejs";

const bodySchema = z.object({}).strict();

/**
 * Muat profil akun yang sedang login beserta data staff/guru yang terkunci
 * ke sesi ini. Identitas selalu diambil dari sesi, tidak pernah dari body.
 * Cerminan `desktop_get_own_profile` di `commands.rs`.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebSession(request);
    await ensureServerDatabaseInitialized();

    const rawBody = await request.text();
    if (rawBody.trim() !== "") {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new ApiRequestError("Permintaan profil tidak valid.", 400);
      }
      const parsed = bodySchema.safeParse(parsedJson);
      if (!parsed.success) {
        throw new ApiRequestError("Permintaan profil tidak valid.", 400);
      }
    }

    const profil = await muatProfilSaya(getServerDatabase(), actor);
    return noStoreJson(profil);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
