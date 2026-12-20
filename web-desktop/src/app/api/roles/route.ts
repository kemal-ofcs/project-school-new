import type { NextRequest } from "next/server";
import type { PermissionKey } from "@/lib/rbac/catalog";
import {
  editRole,
  insertRole,
  parseRoleDraft,
  removeRole,
  replaceRolePermissions,
} from "@/lib/rbac/role-admin";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import { getServerDatabase } from "@/lib/server/db";
import {
  noStoreJson,
  parsePositiveId,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import {
  assertSameOriginMutation,
  getClientAddress,
} from "@/lib/server/http/request-security";
import { catatKejadianKeamanan } from "@/lib/services/keamanan";

export const runtime = "nodejs";

interface RoleMutationBody {
  roleId?: unknown;
  draft?: unknown;
  permissionKeys?: unknown;
}

function parsePermissionKeys(value: unknown) {
  return Array.isArray(value)
    ? value.filter((key): key is PermissionKey => typeof key === "string")
    : [];
}

async function prepareMutation(request: NextRequest) {
  assertSameOriginMutation(request);
  return requireWebPermission(request, "roles.manage", true);
}

export async function POST(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<RoleMutationBody>(request);
    const draft = parseRoleDraft(body.draft);
    const result = await insertRole(
      getServerDatabase(),
      actor.id,
      draft,
      parsePermissionKeys(body.permissionKeys),
    );
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      usernameTarget: draft.name,
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Role baru dibuat (${draft.name}).`,
    });
    return noStoreJson({ sukses: true, ...result }, 201);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<RoleMutationBody>(request);
    const roleId = parsePositiveId(body.roleId, "ID role");
    const draft = parseRoleDraft(body.draft);
    await editRole(getServerDatabase(), roleId, draft);
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      usernameTarget: draft.name,
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Role #${roleId} diperbarui (${draft.name}).`,
    });
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<RoleMutationBody>(request);
    const roleId = parsePositiveId(body.roleId, "ID role");
    const permissionKeys = parsePermissionKeys(body.permissionKeys);
    const result = await replaceRolePermissions(
      getServerDatabase(),
      actor.id,
      roleId,
      permissionKeys,
    );
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Izin role #${roleId} diperbarui (${permissionKeys.length} izin aktif).`,
    });
    return noStoreJson({ sukses: true, ...result });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<RoleMutationBody>(request);
    const roleId = parsePositiveId(body.roleId, "ID role");
    await removeRole(getServerDatabase(), roleId);
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Role #${roleId} dihapus.`,
    });
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
