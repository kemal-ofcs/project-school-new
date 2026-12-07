import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  requireAnyWebPermission,
  requireWebPermission,
} from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  deleteLessonPeriod,
  getLessonPeriods,
  saveLessonPeriod,
} from "@/lib/services/academic";
import type { JenisJamPelajaran } from "@/lib/validations/class-attendance";

export const runtime = "nodejs";

const draftSchema = z
  .object({
    id_jam_pelajaran: z.string().max(200).nullish(),
    jam_ke: z.number().int(),
    jam_mulai: z.string().max(20),
    jam_selesai: z.string().max(20).optional().default(""),
    jenis: z.string().max(40).optional(),
    keterangan: z.string().max(1000).nullish(),
    is_aktif: z.number().int().min(0).max(1).optional(),
    id_unit: z.string().max(200).nullish(),
    hari: z.number().int().min(1).max(7).nullish(),
    bunyi: z.number().int().min(0).max(1).optional(),
    suara: z.string().max(200).nullish(),
  })
  .strict();

const bodySchema = z
  .object({
    action: z.enum(["query", "save", "delete"]).optional(),
    draft: draftSchema.optional(),
    id: z.string().max(200).optional(),
  })
  .strict();

/**
 * Jadwal bel sekolah.
 *
 * Membaca hanya menuntut sesi — layar presensi perlu tahu pukul berapa jam
 * pelajaran berlangsung. Mengubahnya menuntut `settings.manage`, sama dengan
 * pengaturan jam pelajaran yang membatasinya.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireAnyWebPermission(request, [
      "home.view",
      "class_attendance.view",
      "teaching_journal.view",
      "settings.manage",
    ]);
    await ensureServerDatabaseInitialized();

    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new ApiRequestError("Permintaan jadwal bel tidak valid.", 400);
    }
    const body = parsed.data;

    if (body.action === "delete") {
      await requireWebPermission(request, "settings.manage");
      if (!body.id) {
        throw new ApiRequestError("ID jam pelajaran wajib disertakan.", 400);
      }
      return noStoreJson(await deleteLessonPeriod(body.id));
    }

    if (body.action === "save") {
      await requireWebPermission(request, "settings.manage");
      if (!body.draft) {
        throw new ApiRequestError("Draft jam pelajaran tidak valid.", 400);
      }
      return noStoreJson(
        await saveLessonPeriod({
          ...body.draft,
          id_jam_pelajaran: body.draft.id_jam_pelajaran ?? undefined,
          jenis: body.draft.jenis as JenisJamPelajaran | undefined,
        }),
      );
    }

    return noStoreJson({ data: await getLessonPeriods() });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
