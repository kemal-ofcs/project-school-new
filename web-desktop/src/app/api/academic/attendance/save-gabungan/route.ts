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
import {
  idGuruPresensi,
  periksaTanggalPresensi,
} from "@/lib/services/cakupan-guru";
import {
  type StudentAttendanceDraftItem,
  saveClassAttendanceGabungan,
} from "@/lib/services/class-attendance";
import { IZIN_PRESENSI_SEMUA_GURU } from "@/lib/validations/cakupan-guru";
import { MAKS_ROMBEL_GABUNGAN } from "@/lib/validations/class-attendance";

export const runtime = "nodejs";

// Status dibiarkan string di sini: nilai asing ditolak `siapkanSimpanPresensi`
// dengan pesan yang sama seperti simpan biasa, bukan pesan Zod generik. Karena
// itu tipe di bawah hanya ditegaskan, tidak dipercaya.
const itemSchema = z
  .object({
    id_siswa: z.string().max(200),
    status: z.string().max(40),
    catatan: z.string().max(1000).nullish(),
  })
  .strict();

const draftSchema = z
  .object({
    id_presensi_mapel: z.string().max(200).nullish(),
    id_tahun_ajaran: z.string().max(200),
    id_rombel: z.string().max(200),
    id_mapel: z.string().max(200),
    id_guru: z.string().max(200),
    tanggal: z.string().max(20),
    jam_ke: z.string().max(20),
    materi_pokok: z.string().max(2000).nullish(),
    catatan: z.string().max(2000).nullish(),
    items: z.array(itemSchema).max(2000),
  })
  .strict();

const bodySchema = z
  .object({
    drafts: z.array(draftSchema).max(MAKS_ROMBEL_GABUNGAN + 1),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(
      request,
      "class_attendance.manage",
    );
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Data presensi gabungan tidak valid." },
        400,
      );
    }
    if (
      parsed.data.drafts.length === 0 ||
      parsed.data.drafts.length > MAKS_ROMBEL_GABUNGAN
    ) {
      return noStoreJson(
        {
          sukses: false,
          pesan: `Presensi gabungan harus berisi 1 sampai ${MAKS_ROMBEL_GABUNGAN} rombel.`,
        },
        400,
      );
    }
    const drafts = parsed.data.drafts.map((draft) => ({
      ...draft,
      // T-32: tanpa izin semua guru, presensi dicatat atas nama akun sendiri.
      id_guru: idGuruPresensi(actor, draft.id_guru),
      id_presensi_mapel: draft.id_presensi_mapel ?? undefined,
      items: draft.items.map((item) => ({
        ...item,
        status: item.status as StudentAttendanceDraftItem["status"],
      })),
    }));
    // T-36: tanpa izin semua guru, hanya hari ini sampai 7 hari lalu.
    for (const draft of drafts) {
      await periksaTanggalPresensi(getServerDatabase(), actor, draft.tanggal);
    }
    const semuaGuru =
      actor.isSuperadmin ||
      actor.permissions.includes(IZIN_PRESENSI_SEMUA_GURU);
    return noStoreJson(
      await saveClassAttendanceGabungan(drafts, { semuaGuru }),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
