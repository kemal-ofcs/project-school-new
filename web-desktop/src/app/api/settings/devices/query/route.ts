import type { NextRequest } from "next/server";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { requireWebSession } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { daftarPerangkat } from "@/lib/services/perangkat";

export const runtime = "nodejs";

/** Daftar perangkat terdaftar (T-18). Superadmin, tetap terbuka saat baca-saja (A2-43). */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebSession(request);
    if (!actor.isSuperadmin) {
      throw new AuthorizationError(
        "Hanya Superadmin yang dapat melihat daftar perangkat.",
        403,
      );
    }
    await ensureServerDatabaseInitialized();
    return noStoreJson({ data: await daftarPerangkat(getServerDatabase()) });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
