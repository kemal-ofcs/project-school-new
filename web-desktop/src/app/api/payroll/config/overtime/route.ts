import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { pesanAturanLemburTidakSah } from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const result = await client.execute(
      "SELECT * FROM overtime_tier_rules ORDER BY rule_type, tier_order ASC;",
    );
    return noStoreJson({ data: result.rows });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.config.manage", true);
    assertSameOriginMutation(request);
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{
      draft?: Record<string, unknown>;
      rules?: Array<Record<string, unknown>>;
    }>(request);

    const rules = body.rules || (body.draft ? [body.draft] : []);
    if (!Array.isArray(rules) || rules.length === 0) {
      throw new ApiRequestError("Data aturan lembur wajib diisi.", 400);
    }

    const prepared = rules.map((rule) => {
      const ruleType = String(rule.rule_type ?? "").trim();
      const tierOrder = Number(rule.tier_order);
      const hourStart = Number(rule.hour_start);
      const hourEnd =
        rule.hour_end !== null &&
        rule.hour_end !== undefined &&
        rule.hour_end !== ""
          ? Number(rule.hour_end)
          : null;
      const multiplier = Number(rule.multiplier);
      const isActive = Number(rule.is_active ?? 1);
      const pesan = pesanAturanLemburTidakSah({
        rule_type: ruleType,
        tier_order: tierOrder,
        hour_start: hourStart,
        hour_end: hourEnd,
        multiplier,
        is_active: isActive,
      });
      if (pesan) throw new ApiRequestError(pesan, 400);
      const ruleId =
        rule.id && String(rule.id).trim() !== ""
          ? String(rule.id).trim()
          : `ot-${ruleType.toLowerCase()}-${crypto.randomUUID().slice(0, 12)}`;
      return {
        ruleId,
        ruleType,
        tierOrder,
        hourStart,
        hourEnd,
        multiplier,
        isActive,
      };
    });

    const tx = await client.transaction("write");
    try {
      for (const item of prepared) {
        // A2-45: cegah bentrokan `UNIQUE(rule_type, tier_order)` saat ubah urutan/jenis.
        await tx.execute({
          sql: "DELETE FROM overtime_tier_rules WHERE rule_type = ? AND tier_order = ? AND id <> ?;",
          args: [item.ruleType, item.tierOrder, item.ruleId],
        });
        await tx.execute({
          sql: `
            INSERT INTO overtime_tier_rules (
              id, rule_type, tier_order, hour_start, hour_end, multiplier, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              rule_type = excluded.rule_type,
              tier_order = excluded.tier_order,
              hour_start = excluded.hour_start,
              hour_end = excluded.hour_end,
              multiplier = excluded.multiplier,
              is_active = excluded.is_active;
          `,
          args: [
            item.ruleId,
            item.ruleType,
            item.tierOrder,
            item.hourStart,
            item.hourEnd,
            item.multiplier,
            item.isActive,
          ],
        });
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      tx.close();
    }

    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.config.manage", true);
    assertSameOriginMutation(request);
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{ id?: string }>(request);
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      throw new ApiRequestError("id wajib diisi.", 400);
    }
    await client.execute({
      sql: "DELETE FROM overtime_tier_rules WHERE id = ?;",
      args: [id],
    });

    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
