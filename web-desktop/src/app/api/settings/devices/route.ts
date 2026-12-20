import type { NextRequest } from "next/server";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import {
  assertWebLicense,
  requireWebSession,
} from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import {
  assertSameOriginMutation,
  getClientAddress,
} from "@/lib/server/http/request-security";
import { catatKejadianKeamanan } from "@/lib/services/keamanan";
import {
  cabutPerangkat,
  pulihkanPerangkat,
  setujuiPerangkat,
  tolakPerangkat,
} from "@/lib/services/perangkat";
import { aksiPerangkatSchema } from "@/lib/validations/perangkat";

export const runtime = "nodejs";

/**
 * Cabut atau pulihkan perangkat (T-18). Superadmin, padanan
 * `desktop_revoke_device` / `desktop_restore_device`.
 * Pencabutan perangkat hilang tetap diizinkan saat lisensi baca-saja (A2-43);
 * pemulihan tetap menuntut lisensi aktif.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebSession(request);
    if (!actor.isSuperadmin) {
      throw new AuthorizationError(
        "Hanya Superadmin yang dapat mengelola perangkat terdaftar.",
        403,
      );
    }
    await ensureServerDatabaseInitialized();
    const parsed = aksiPerangkatSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          pesan: parsed.error.issues[0]?.message ?? "Permintaan tidak valid.",
        },
        400,
      );
    }
    const client = getServerDatabase();
    if (parsed.data.aksi === "cabut") {
      await cabutPerangkat(
        client,
        actor.username,
        parsed.data.kodePerangkat,
        parsed.data.alasan,
      );
      await catatKejadianKeamanan(client, {
        jenis: "keamanan_perangkat",
        tingkat: "tinggi",
        pelaku: actor.username,
        ipKlien: getClientAddress(request),
        perangkat: parsed.data.kodePerangkat,
        jalur: "admin",
        ringkasan: `Perangkat dicabut. ${parsed.data.alasan}`.trim(),
      });
    } else if (parsed.data.aksi === "tolak") {
      await tolakPerangkat(
        client,
        actor.username,
        parsed.data.kodePerangkat,
        parsed.data.alasan,
      );
      await catatKejadianKeamanan(client, {
        jenis: "keamanan_perangkat",
        tingkat: "info",
        pelaku: actor.username,
        ipKlien: getClientAddress(request),
        perangkat: parsed.data.kodePerangkat,
        jalur: "admin",
        ringkasan: `Pengajuan perangkat ditolak. ${parsed.data.alasan}`.trim(),
      });
    } else if (parsed.data.aksi === "setujui") {
      await assertWebLicense(request, "settings.manage");
      await setujuiPerangkat(client, actor.username, parsed.data.kodePerangkat);
      await catatKejadianKeamanan(client, {
        jenis: "keamanan_perangkat",
        tingkat: "info",
        pelaku: actor.username,
        ipKlien: getClientAddress(request),
        perangkat: parsed.data.kodePerangkat,
        jalur: "admin",
        ringkasan: "Perangkat disetujui untuk mengakses server.",
      });
    } else {
      await assertWebLicense(request, "settings.manage");
      await pulihkanPerangkat(client, parsed.data.kodePerangkat);
      await catatKejadianKeamanan(client, {
        jenis: "keamanan_perangkat",
        tingkat: "info",
        pelaku: actor.username,
        ipKlien: getClientAddress(request),
        perangkat: parsed.data.kodePerangkat,
        jalur: "admin",
        ringkasan: "Pencabutan perangkat dipulihkan.",
      });
    }
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
