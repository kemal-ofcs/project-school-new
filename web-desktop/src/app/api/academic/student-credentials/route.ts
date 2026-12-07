import type { InStatement, InValue } from "@libsql/client";
import type { NextRequest } from "next/server";
import { hashPasswordValue } from "@/lib/auth/password";
import { buatPasswordWaliAcak } from "@/lib/auth/wali-password";
import { db } from "@/lib/db";
import {
  requireWebPermission,
  requireWebSession,
} from "@/lib/server/auth/authorize";
import { ensureServerDatabaseInitialized } from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  SISWA_KREDENSIAL_CABUT_SESI_SQL,
  SISWA_KREDENSIAL_CEK_SISWA_SQL,
  SISWA_KREDENSIAL_STATUS_SQL,
  SISWA_KREDENSIAL_UPSERT_SQL,
  type SiswaSlipCredential,
  statusKredensialSiswa,
  studentCredentialsRequestSchema,
} from "@/lib/validations/siswa-kredensial";

export const runtime = "nodejs";

const UKURAN_BATCH = 50;

async function daftarKredensialSiswa(
  list: string[] | null | undefined,
): Promise<SiswaSlipCredential[]> {
  if (Array.isArray(list) && list.length === 0) {
    return [];
  }
  let sql = `SELECT s.id_siswa, s.nis, s.nisn, s.nama_lengkap, r.nama_rombel, r.tingkat, m.unit,
                    k.password_hash
               FROM siswa_data s
               JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
          LEFT JOIN master_data m ON m.id_unik = s.id_siswa
          LEFT JOIN siswa_kredensial k ON k.id_siswa = s.id_siswa
              WHERE s.status = 'Aktif'`;
  const args: InValue[] = [];
  if (Array.isArray(list) && list.length > 0) {
    sql += ` AND s.id_siswa IN (${list.map(() => "?").join(", ")})`;
    args.push(...list.map((item) => String(item)));
  }
  sql += ` ORDER BY r.nama_rombel, s.nama_lengkap LIMIT 5000;`;

  const hasil = await db.execute({ sql, args });
  return hasil.rows.map((baris) => {
    const tingkat = baris.tingkat ? String(baris.tingkat).trim() : "";
    const namaRombel = baris.nama_rombel
      ? String(baris.nama_rombel).trim()
      : "";
    const rombel =
      tingkat && namaRombel
        ? `Kelas ${tingkat} - ${namaRombel}`
        : namaRombel || null;

    return {
      idSiswa: String(baris.id_siswa),
      namaSiswa: String(baris.nama_lengkap ?? ""),
      nis: baris.nis ? String(baris.nis).trim() || null : null,
      nisn: baris.nisn ? String(baris.nisn).trim() || null : null,
      rombel,
      unit: baris.unit ? String(baris.unit).trim() || null : null,
      password: null,
      status: statusKredensialSiswa(Boolean(baris.password_hash)),
    };
  });
}

async function pernyataanTerbitkanSiswa(
  idSiswa: string,
  password: string,
): Promise<InStatement[]> {
  return [
    {
      sql: SISWA_KREDENSIAL_UPSERT_SQL,
      args: [idSiswa, await hashPasswordValue(password)],
    },
    {
      sql: SISWA_KREDENSIAL_CABUT_SESI_SQL,
      args: [idSiswa],
    },
  ];
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebSession(request);
    await ensureServerDatabaseInitialized();

    const rawBody = await readJsonBody<unknown>(request);
    const parsed = studentCredentialsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiRequestError("Payload permintaan tidak valid.", 400);
    }
    const body = parsed.data;

    if (body.action === "status") {
      await requireWebPermission(request, "students.view");
      if (!body.id_siswa) {
        throw new ApiRequestError("ID siswa wajib disertakan.", 400);
      }

      const hasil = await db.execute({
        sql: SISWA_KREDENSIAL_STATUS_SQL,
        args: [body.id_siswa],
      });
      const baris = hasil.rows[0];
      if (!baris) {
        throw new ApiRequestError("Data siswa tidak ditemukan.", 404);
      }
      const updatedAt = baris.updated_at ? String(baris.updated_at) : null;

      return noStoreJson({
        idSiswa: String(baris.id_siswa),
        status: statusKredensialSiswa(Boolean(baris.password_hash)),
        updatedAt,
      });
    }

    if (body.action === "reset") {
      await requireWebPermission(request, "students.reset_wali_password");
      if (!body.id_siswa) {
        throw new ApiRequestError("ID siswa wajib disertakan.", 400);
      }

      const hasil = await db.execute({
        sql: SISWA_KREDENSIAL_CEK_SISWA_SQL,
        args: [body.id_siswa],
      });
      if (!hasil.rows[0]) {
        throw new ApiRequestError("Data siswa tidak ditemukan.", 404);
      }

      const password = buatPasswordWaliAcak();
      await db.batch(
        await pernyataanTerbitkanSiswa(body.id_siswa, password),
        "write",
      );

      return noStoreJson({ sukses: true, password });
    }

    if (body.action === "bulk_issue") {
      await requireWebPermission(request, "students.reset_wali_password");
      const terbitkanUlang = Boolean(body.terbitkan_ulang);
      const semua = await daftarKredensialSiswa(body.id_siswa_list);
      const terbit = terbitkanUlang
        ? semua
        : semua.filter((baris) => baris.status === "belum_ada");

      for (let i = 0; i < terbit.length; i += UKURAN_BATCH) {
        const potongan = terbit.slice(i, i + UKURAN_BATCH);
        const batchStmts: InStatement[] = [];
        for (const baris of potongan) {
          baris.password = buatPasswordWaliAcak();
          baris.status = "terbit";
          batchStmts.push(
            ...(await pernyataanTerbitkanSiswa(baris.idSiswa, baris.password)),
          );
        }
        if (batchStmts.length > 0) {
          await db.batch(batchStmts, "write");
        }
      }

      return noStoreJson({
        sukses: true,
        count: terbit.length,
        credentials: terbit,
      });
    }

    await requireWebPermission(request, "students.view");
    return noStoreJson({
      credentials: await daftarKredensialSiswa(body.id_siswa_list),
    });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
