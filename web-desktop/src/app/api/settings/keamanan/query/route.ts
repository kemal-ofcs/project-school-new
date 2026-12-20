import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { getKeamananPanel } from "@/lib/services/keamanan";

export const runtime = "nodejs";

/** Baca daftar akun jebakan (Canary) dan 20 kejadian keamanan terbaru. Superadmin. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "settings.manage", true);
    await ensureServerDatabaseInitialized();
    const panel = await getKeamananPanel(getServerDatabase());
    return noStoreJson({ sukses: true, panel });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
