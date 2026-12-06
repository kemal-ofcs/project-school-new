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
import { saveCounselingPortalSetting } from "@/lib/services/counseling";

export const runtime = "nodejs";

const bodySchema = z.object({ aktif: z.boolean() }).strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "counseling.manage");
    await ensureServerDatabaseInitialized();

    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan portal wali BK tidak valid." },
        400,
      );
    }

    return noStoreJson(
      await saveCounselingPortalSetting(getServerDatabase(), parsed.data.aktif),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
