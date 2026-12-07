import "server-only";

import type { Client, InStatement } from "@libsql/client";
import { db, ensureDbInitialized } from "@/lib/db";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  type HariKhususItem,
  KUNCI_HARI_KHUSUS,
  KUNCI_KBM_KUNCI_JADWAL,
  parseDaftarHariKhusus,
  parseKbmKunciJadwal,
  validasiDaftarHariKhusus,
} from "@/lib/validations/hari-khusus";

type DbExecutor = Pick<Client, "execute">;

export async function bacaDaftarHariKhususDb(
  executor: DbExecutor,
): Promise<HariKhususItem[]> {
  const res = await executor.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [KUNCI_HARI_KHUSUS],
  });
  const raw = res.rows[0]?.value;
  return parseDaftarHariKhusus(
    raw === null || raw === undefined ? null : String(raw),
  );
}

export async function bacaKbmKunciJadwalDb(
  executor: DbExecutor,
): Promise<boolean> {
  const res = await executor.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [KUNCI_KBM_KUNCI_JADWAL],
  });
  const raw = res.rows[0]?.value;
  return parseKbmKunciJadwal(
    raw === null || raw === undefined ? null : String(raw),
  );
}

export async function cekPersonilSiswaDb(
  executor: DbExecutor,
  idPersonil: string,
): Promise<boolean> {
  const res = await executor.execute({
    sql: `SELECT EXISTS(
            SELECT 1 FROM master_data m
            WHERE m.id_unik = ?
              AND (
                LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa'
                OR EXISTS (SELECT 1 FROM siswa_data s WHERE s.id_siswa = m.id_unik)
              )
          ) AS is_siswa;`,
    args: [idPersonil],
  });
  return Number(res.rows[0]?.is_siswa ?? 0) === 1;
}

export async function getSpecialDays(): Promise<HariKhususItem[]> {
  await ensureDbInitialized();
  return bacaDaftarHariKhususDb(db);
}

export async function saveSpecialDays(rawItems: unknown): Promise<{
  sukses: true;
  items: HariKhususItem[];
}> {
  await ensureDbInitialized();
  const valid = validasiDaftarHariKhusus(rawItems);
  if (!valid.ok) {
    throw new ApiRequestError(valid.error, 400);
  }
  const stmt: InStatement = {
    sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
    args: [KUNCI_HARI_KHUSUS, JSON.stringify(valid.data)],
  };
  await db.execute(stmt);
  return { sukses: true, items: valid.data };
}

export async function getKbmScheduleLock(): Promise<boolean> {
  await ensureDbInitialized();
  return bacaKbmKunciJadwalDb(db);
}

export async function saveKbmScheduleLock(aktif: boolean): Promise<{
  sukses: true;
  kunciJadwalAktif: boolean;
}> {
  await ensureDbInitialized();
  await db.execute({
    sql: "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
    args: [KUNCI_KBM_KUNCI_JADWAL, aktif ? "1" : "0"],
  });
  return { sukses: true, kunciJadwalAktif: aktif };
}
