import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { freezeAttendanceLedger } from "@/lib/services/attendance-ledger";
import { IZIN_NILAI_SEMUA_GURU } from "@/lib/validations/cakupan-guru";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1).max(200),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1).max(200),
    items: z.array(z.unknown()).max(2000).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "attendance_ledger.manage",
    );
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError(
        "Tahun ajaran, semester ('Ganjil'/'Genap'), dan rombel wajib ditentukan untuk pembekuan leger.",
        400,
      );
    }

    const bolehBukaKunci =
      actor.isSuperadmin || actor.permissions.includes(IZIN_NILAI_SEMUA_GURU);
    const result = await freezeAttendanceLedger(
      actor.username,
      {
        id_tahun_ajaran: parsed.data.id_tahun_ajaran,
        semester: parsed.data.semester,
        id_rombel: parsed.data.id_rombel,
      },
      { bolehBukaKunci },
    );
    return noStoreJson(result);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
