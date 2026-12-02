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
import { pesanAturanPajakTidakSah } from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const result = await client.execute(
      "SELECT * FROM tax_rules ORDER BY category, bracket_min ASC;",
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
      throw new ApiRequestError("Data aturan pajak wajib diisi.", 400);
    }

    const defaultDate = formatTanggalOperasional(Date.now());
    const prepared = rules.map((rule) => {
      const category = String(rule.category ?? "").trim();
      const bracketMin = Number(rule.bracket_min);
      const bracketMax =
        rule.bracket_max !== null &&
        rule.bracket_max !== undefined &&
        rule.bracket_max !== ""
          ? Number(rule.bracket_max)
          : null;
      const ratePercentage = Number(rule.rate_percentage);
      const effectiveDate =
        typeof rule.effective_date === "string" && rule.effective_date.trim()
          ? rule.effective_date.trim()
          : defaultDate;
      const pesan = pesanAturanPajakTidakSah({
        category,
        bracket_min: bracketMin,
        bracket_max: bracketMax,
        rate_percentage: ratePercentage,
        effective_date: effectiveDate,
      });
      if (pesan) throw new ApiRequestError(pesan, 400);
      const ruleId =
        rule.id && String(rule.id).trim() !== ""
          ? String(rule.id).trim()
          : `tax-${category.toLowerCase()}-${crypto.randomUUID().slice(0, 12)}`;
      return {
        ruleId,
        category,
        bracketMin,
        bracketMax,
        ratePercentage,
        effectiveDate,
      };
    });

    const tx = await client.transaction("write");
    try {
      for (const item of prepared) {
        await tx.execute({
          sql: `
            INSERT INTO tax_rules (
              id, category, bracket_min, bracket_max, rate_percentage, effective_date
            ) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              category = excluded.category,
              bracket_min = excluded.bracket_min,
              bracket_max = excluded.bracket_max,
              rate_percentage = excluded.rate_percentage,
              effective_date = excluded.effective_date;
          `,
          args: [
            item.ruleId,
            item.category,
            item.bracketMin,
            item.bracketMax,
            item.ratePercentage,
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
      sql: "DELETE FROM tax_rules WHERE id = ?;",
      args: [id],
    });

    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
