import type { NextRequest } from "next/server";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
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
import { pesanAturanBpjsTidakSah } from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const result = await client.execute(
      "SELECT * FROM bpjs_rules ORDER BY component_code ASC;",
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
      throw new ApiRequestError("Data aturan BPJS wajib diisi.", 400);
    }

    const defaultDate = formatTanggalOperasional(Date.now());
    const prepared = rules.map((rule) => {
      const componentCode = String(rule.component_code ?? "").trim();
      const componentName = String(rule.component_name ?? "").trim();
      const ratePercentage = Number(rule.rate_percentage);
      const wageCap =
        rule.wage_cap !== null &&
        rule.wage_cap !== undefined &&
        rule.wage_cap !== ""
          ? Number(rule.wage_cap)
          : null;
      const effectiveDate =
        typeof rule.effective_date === "string" && rule.effective_date.trim()
          ? rule.effective_date.trim()
          : defaultDate;
      const pesan = pesanAturanBpjsTidakSah({
        component_code: componentCode,
        component_name: componentName,
        rate_percentage: ratePercentage,
        wage_cap: wageCap,
        effective_date: effectiveDate,
      });
      if (pesan) throw new ApiRequestError(pesan, 400);
      const ruleId =
        rule.id && String(rule.id).trim() !== ""
          ? String(rule.id).trim()
          : `bpjs-${componentCode.toLowerCase()}-${crypto.randomUUID().slice(0, 12)}`;
      return {
        ruleId,
        componentCode,
        componentName,
        ratePercentage,
        wageCap,
        effectiveDate,
      };
    });

    const tx = await client.transaction("write");
    try {
      for (const item of prepared) {
        await tx.execute({
          sql: "DELETE FROM bpjs_rules WHERE component_code = ? AND id <> ?;",
          args: [item.componentCode, item.ruleId],
        });
        await tx.execute({
          sql: `
            INSERT INTO bpjs_rules (
              id, component_code, component_name, rate_percentage, wage_cap, effective_date
            ) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              component_code = excluded.component_code,
              component_name = excluded.component_name,
              rate_percentage = excluded.rate_percentage,
              wage_cap = excluded.wage_cap,
              effective_date = excluded.effective_date;
          `,
          args: [
            item.ruleId,
            item.componentCode,
            item.componentName,
            item.ratePercentage,
            item.wageCap,
            item.effectiveDate,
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
      sql: "DELETE FROM bpjs_rules WHERE id = ? OR component_code = ?;",
      args: [id, id],
    });

    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
