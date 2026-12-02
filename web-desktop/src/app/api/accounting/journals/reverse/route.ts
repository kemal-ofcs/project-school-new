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
import { reverseJournal } from "@/lib/services/accounting";
import { tolakBatalSendiri } from "@/lib/services/pemisahan-tugas";
import { PENCATAT_JURNAL_SQL } from "@/lib/validations/pemisahan-tugas";

export const runtime = "nodejs";

const bodySchema = z
  .object({ idJurnal: z.string().min(1).max(160), alasan: z.string().max(500) })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "accounting.reverse");
    await ensureServerDatabaseInitialized();
    const parsed = bodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan pembukuan tidak valid." },
        400,
      );
    }
    // A2-69: jurnal manual tidak boleh dibalik pembuatnya sendiri (non-Superadmin).
    await tolakBatalSendiri(
      getServerDatabase(),
      actor,
      PENCATAT_JURNAL_SQL,
      parsed.data.idJurnal,
    );
    return noStoreJson(
      await reverseJournal(
        getServerDatabase(),
        actor.username,
        parsed.data.idJurnal,
        parsed.data.alasan,
      ),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
