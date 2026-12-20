import type { NextRequest } from "next/server";
import {
  editOperator,
  insertOperator,
  removeOperator,
} from "@/lib/operators/operator-admin";
import type { OperatorDraft } from "@/lib/operators/types";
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

interface OperatorMutationBody {
  operatorId?: unknown;
  draft?: unknown;
}

function parseDraft(value: unknown): OperatorDraft {
  const draft = (value ?? {}) as Record<string, unknown>;
  return {
    kodeOperator:
      typeof draft.kodeOperator === "string" ? draft.kodeOperator : "",
    name: typeof draft.name === "string" ? draft.name : "",
    username: typeof draft.username === "string" ? draft.username : "",
    email: typeof draft.email === "string" ? draft.email : "",
    noHp: typeof draft.noHp === "string" ? draft.noHp : "",
    password: typeof draft.password === "string" ? draft.password : undefined,
    roleId: Number(draft.roleId),
    status: String(draft.status) as OperatorDraft["status"],
    idKaryawan:
      typeof draft.idKaryawan === "string" ? draft.idKaryawan : undefined,
  };
}

async function prepareMutation(request: NextRequest) {
  assertSameOriginMutation(request);
  return requireWebPermission(request, "operators.manage", true);
}

export async function POST(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<OperatorMutationBody>(request);
    const draft = parseDraft(body.draft);
    const result = await insertOperator(getServerDatabase(), draft);
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      usernameTarget: draft.username,
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Operator baru ditambahkan (${draft.kodeOperator}).`,
    });
    return noStoreJson({ sukses: true, ...result }, 201);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<OperatorMutationBody>(request);
    const operatorId = parsePositiveId(body.operatorId, "ID operator");
    const draft = parseDraft(body.draft);
    await editOperator(getServerDatabase(), actor.id, operatorId, draft);
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      usernameTarget: draft.username,
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Data/status operator #${operatorId} diperbarui (${draft.status}).`,
    });
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await prepareMutation(request);
    const body = await readJsonBody<OperatorMutationBody>(request);
    const operatorId = parsePositiveId(body.operatorId, "ID operator");
    await removeOperator(getServerDatabase(), actor.id, operatorId);
    await catatKejadianKeamanan(getServerDatabase(), {
      jenis: "keamanan_ubah_akses",
      tingkat: "tinggi",
      pelaku: actor.username,
      ipKlien: getClientAddress(request),
      jalur: "admin",
      ringkasan: `Operator #${operatorId} dihapus.`,
    });
    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
