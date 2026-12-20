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
  addCanaryAccount,
  deleteCanaryAccount,
  toggleCanaryAccount,
} from "@/lib/services/keamanan";

export const runtime = "nodejs";

const addSchema = z
  .object({
    username: z.string().min(1).max(64),
    catatan: z.string().max(120).optional().default(""),
  })
  .strict();

const toggleSchema = z
  .object({
    usernameNorm: z.string().min(1).max(64),
    aktif: z.boolean(),
  })
  .strict();

const deleteSchema = z
  .object({
    usernameNorm: z.string().min(1).max(64),
  })
  .strict();

/** Tambah akun jebakan (Canary). Superadmin. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    const actor = await requireWebPermission(request, "settings.manage", true);
    await ensureServerDatabaseInitialized();
    const parsed = addSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        {
          sukses: false,
          pesan: parsed.error.issues[0]?.message ?? "Input Canary tidak valid.",
        },
        400,
      );
    }
    const panel = await addCanaryAccount(getServerDatabase(), {
      username: parsed.data.username,
      catatan: parsed.data.catatan,
      dibuatOleh: actor.username,
    });
    return noStoreJson({ sukses: true, panel }, 201);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

/** Aktifkan atau nonaktifkan akun jebakan (Canary). Superadmin. */
export async function PATCH(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "settings.manage", true);
    await ensureServerDatabaseInitialized();
    const parsed = toggleSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan ubah status Canary tidak valid." },
        400,
      );
    }
    const panel = await toggleCanaryAccount(
      getServerDatabase(),
      parsed.data.usernameNorm,
      parsed.data.aktif,
    );
    return noStoreJson({ sukses: true, panel });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

/** Hapus akun jebakan (Canary). Superadmin. */
export async function DELETE(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "settings.manage", true);
    await ensureServerDatabaseInitialized();
    const parsed = deleteSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return noStoreJson(
        { sukses: false, pesan: "Permintaan hapus Canary tidak valid." },
        400,
      );
    }
    const panel = await deleteCanaryAccount(
      getServerDatabase(),
      parsed.data.usernameNorm,
    );
    return noStoreJson({ sukses: true, panel });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
