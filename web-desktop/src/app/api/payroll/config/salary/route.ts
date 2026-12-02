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
import {
  PENERIMA_GAJI_SQL,
  PESAN_PENERIMA_GAJI_TIDAK_ADA,
  pesanKonfigurasiGajiTidakSah,
} from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{ search?: string }>(request);
    const searchPattern = body.search ? `%${body.search.trim()}%` : "%";

    const result = await client.execute({
      sql: `
        SELECT sc.id, sc.id_karyawan, sc.rate_per_hour, sc.rate_per_jp, sc.ptkp_status,
               sc.effective_date, sc.created_by, sc.created_at
        FROM salary_configs sc
        LEFT JOIN master_data md ON md.id_unik = sc.id_karyawan
        WHERE ? = '%' OR COALESCE(md.nama, '') LIKE ? OR COALESCE(md.kode_karyawan, '') LIKE ? OR sc.id_karyawan LIKE ?
        ORDER BY sc.effective_date DESC;
      `,
      args: [searchPattern, searchPattern, searchPattern, searchPattern],
    });

    return noStoreJson({ data: result.rows });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireWebPermission(
      request,
      "payroll.config.manage",
      true,
    );
    assertSameOriginMutation(request);
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{ draft?: Record<string, unknown> }>(
      request,
    );
    const draft = body.draft;
    if (
      !draft ||
      !draft.id_karyawan ||
      draft.rate_per_hour === undefined ||
      !draft.effective_date
    ) {
      throw new ApiRequestError(
        "id_karyawan, rate_per_hour, dan effective_date wajib diisi.",
        400,
      );
    }
    const ratePerJp = draft.rate_per_jp ?? 0;
    const ptkpStatus = draft.ptkp_status || "TK/0";
    const pesan = pesanKonfigurasiGajiTidakSah({
      rate_per_hour: draft.rate_per_hour,
      rate_per_jp: ratePerJp,
      ptkp_status: ptkpStatus,
      effective_date: draft.effective_date,
    });
    if (pesan) {
      throw new ApiRequestError(pesan, 400);
    }
    const penerima = await client.execute({
      sql: PENERIMA_GAJI_SQL,
      args: [String(draft.id_karyawan)],
    });
    if (penerima.rows.length === 0) {
      throw new ApiRequestError(PESAN_PENERIMA_GAJI_TIDAK_ADA, 400);
    }

    const configId =
      typeof draft.id === "string" && draft.id.trim()
        ? draft.id.trim()
        : `sc-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const idKaryawan = String(draft.id_karyawan);
    const effectiveDate = String(draft.effective_date);

    // A2-45: atomik cegah bentrokan `UNIQUE(id_karyawan, effective_date)` dan PK `id`.
    const tx = await client.transaction("write");
    try {
      await tx.execute({
        sql: "DELETE FROM salary_configs WHERE id_karyawan = ? AND effective_date = ? AND id <> ?;",
        args: [idKaryawan, effectiveDate, configId],
      });
      await tx.execute({
        sql: `
          INSERT INTO salary_configs (
            id, id_karyawan, rate_per_hour, rate_per_jp, ptkp_status, effective_date, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            id_karyawan = excluded.id_karyawan,
            rate_per_hour = excluded.rate_per_hour,
            rate_per_jp = excluded.rate_per_jp,
            ptkp_status = excluded.ptkp_status,
            effective_date = excluded.effective_date,
            created_by = excluded.created_by;
        `,
        args: [
          configId,
          idKaryawan,
          Number(draft.rate_per_hour),
          Number(ratePerJp),
          String(ptkpStatus),
          effectiveDate,
          actor.username,
          now,
        ],
      });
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
      sql: "DELETE FROM salary_configs WHERE id = ?;",
      args: [id],
    });

    return noStoreJson({ sukses: true });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
