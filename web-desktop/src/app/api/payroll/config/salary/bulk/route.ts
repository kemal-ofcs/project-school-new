import type { NextRequest } from "next/server";
import { z } from "zod";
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
import {
  PENERIMA_GAJI_SQL,
  pesanKonfigurasiGajiTidakSah,
} from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

const bulkSalaryConfigSchema = z
  .object({
    id_karyawan_list: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(2000),
    rate_per_hour: z.number().int().min(0),
    rate_per_jp: z.number().int().min(0).default(0),
    ptkp_status: z.string().trim().min(1).max(16),
    effective_date: z.string().trim().min(1).max(32),
    overwrite_existing: z.boolean().default(false),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    const actor = await requireWebPermission(
      request,
      "payroll.config.manage",
      true,
    );
    assertSameOriginMutation(request);
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{ draft?: unknown }>(request);
    const parsed = bulkSalaryConfigSchema.safeParse(body.draft);
    if (!parsed.success) {
      throw new ApiRequestError(
        "Data simpan massal rate gaji tidak valid. Pastikan minimal 1 karyawan terpilih serta tarif dan tanggal berlaku valid.",
        400,
      );
    }
    const draft = parsed.data;
    const pesan = pesanKonfigurasiGajiTidakSah({
      rate_per_hour: draft.rate_per_hour,
      rate_per_jp: draft.rate_per_jp,
      ptkp_status: draft.ptkp_status,
      effective_date: draft.effective_date,
    });
    if (pesan) {
      throw new ApiRequestError(pesan, 400);
    }

    const uniqueIds = [...new Set(draft.id_karyawan_list)];
    const now = new Date().toISOString();
    let saved = 0;
    let skipped = 0;

    const tx = await client.transaction("write");
    try {
      for (const idKaryawan of uniqueIds) {
        const penerima = await tx.execute({
          sql: PENERIMA_GAJI_SQL,
          args: [idKaryawan],
        });
        if (penerima.rows.length === 0) {
          skipped++;
          continue;
        }
        if (!draft.overwrite_existing) {
          const existing = await tx.execute({
            sql: "SELECT 1 FROM salary_configs WHERE id_karyawan = ? LIMIT 1;",
            args: [idKaryawan],
          });
          if (existing.rows.length > 0) {
            skipped++;
            continue;
          }
        }

        const existingDate = await tx.execute({
          sql: "SELECT id FROM salary_configs WHERE id_karyawan = ? AND effective_date = ? LIMIT 1;",
          args: [idKaryawan, draft.effective_date],
        });
        const configId = existingDate.rows[0]?.id
          ? String(existingDate.rows[0].id)
          : `sc-${Math.floor(Date.now() / 1000)}-${crypto.randomUUID().slice(0, 12)}`;

        await tx.execute({
          sql: `
            INSERT INTO salary_configs (
              id, id_karyawan, rate_per_hour, rate_per_jp, ptkp_status, effective_date, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id_karyawan, effective_date) DO UPDATE SET
              rate_per_hour = excluded.rate_per_hour,
              rate_per_jp = excluded.rate_per_jp,
              ptkp_status = excluded.ptkp_status,
              created_by = excluded.created_by;
          `,
          args: [
            configId,
            idKaryawan,
            draft.rate_per_hour,
            draft.rate_per_jp,
            draft.ptkp_status,
            draft.effective_date,
            actor.username,
            now,
          ],
        });
        saved++;
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    } finally {
      tx.close();
    }

    return noStoreJson({ saved, skipped });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
