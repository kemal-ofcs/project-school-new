import { z } from "zod";

export type SiswaCredentialStatusKind = "terbit" | "belum_ada";

export interface SiswaCredentialStatus {
  idSiswa: string;
  status: SiswaCredentialStatusKind;
  updatedAt: string | null;
}

export interface SiswaSlipCredential {
  idSiswa: string;
  namaSiswa: string;
  nis: string | null;
  nisn: string | null;
  rombel: string | null;
  unit: string | null;
  /** Hanya terisi pada balasan penerbitan; database memegang hash-nya saja. */
  password: string | null;
  status: SiswaCredentialStatusKind;
}

export function statusKredensialSiswa(
  hasHash: boolean,
): SiswaCredentialStatusKind {
  return hasHash ? "terbit" : "belum_ada";
}

export const studentCredentialsRequestSchema = z
  .object({
    action: z.enum(["status", "reset", "bulk_issue", "print_slips"]),
    id_siswa: z.string().trim().min(1).max(120).optional(),
    id_siswa_list: z
      .array(z.string().trim().min(1).max(120))
      .max(5000)
      .nullable()
      .optional(),
    terbitkan_ulang: z.boolean().optional(),
  })
  .strict();

// SQL kembar dengan `web-desktop/src-tauri/src/desktop/siswa_kredensial.rs`.
export const SISWA_KREDENSIAL_STATUS_SQL =
  "SELECT s.id_siswa, k.password_hash, k.updated_at FROM siswa_data s LEFT JOIN siswa_kredensial k ON k.id_siswa = s.id_siswa WHERE s.id_siswa = ?1 LIMIT 1;";

export const SISWA_KREDENSIAL_CEK_SISWA_SQL =
  "SELECT id_siswa FROM siswa_data WHERE id_siswa = ?1 LIMIT 1;";

export const SISWA_KREDENSIAL_UPSERT_SQL =
  "INSERT INTO siswa_kredensial (id_siswa, password_hash, changed_at, created_at, updated_at) VALUES (?1, ?2, NULL, datetime('now'), datetime('now')) ON CONFLICT(id_siswa) DO UPDATE SET password_hash = excluded.password_hash, changed_at = NULL, updated_at = datetime('now');";

export const SISWA_KREDENSIAL_CABUT_SESI_SQL =
  "UPDATE siswa_portal_session SET revoked_at = datetime('now'), revoked_reason = 'admin_reset' WHERE id_siswa = ?1 AND revoked_at IS NULL;";
