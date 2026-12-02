import type { NextRequest } from "next/server";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { listRoles } from "@/lib/rbac/role-admin";
import { requireWebSession } from "@/lib/server/auth/authorize";
import { getServerDatabase } from "@/lib/server/db";
import {
  noStoreJson,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { isSameOriginMutation } from "@/lib/server/http/request-security";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    if (!isSameOriginMutation(request)) {
      return noStoreJson(
        { sukses: false, pesan: "Origin tidak diizinkan." },
        403,
      );
    }
    // Pembacaan daftar role tetap tersedia bagi Superadmin saat mode baca-saja
    // lisensi (temuan A2-43 keputusan E2); mutasi role tetap menuntut lisensi aktif.
    const actor = await requireWebSession(request);
    if (!actor.isSuperadmin) {
      throw new AuthorizationError(
        "Hanya Superadmin yang dapat melihat daftar role.",
        403,
      );
    }
    return noStoreJson({
      sukses: true,
      roles: await listRoles(getServerDatabase()),
    });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
