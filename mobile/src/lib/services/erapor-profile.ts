import "server-only";

import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  defaultEraporProfiles,
  deleteEraporProfileSchema,
  type EraporExportProfileItem,
  type EraporProfileConfig,
  idProfileErapor,
  validateEraporProfileDraft,
} from "@/lib/validations/erapor-profile";

/**
 * Layanan Web Profil Mapper Ekspor e-Rapor 4 Jenjang (Fase 3B, FR-26),
 * cermin `desktop/erapor_profile.rs`.
 */

function parseConfig(raw: string): EraporProfileConfig | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!Array.isArray(parsed.kolom)) return null;
    return parsed as EraporProfileConfig;
  } catch {
    return null;
  }
}

export async function listEraporProfiles(
  client: Client,
): Promise<{ items: EraporExportProfileItem[] }> {
  const bawaan = defaultEraporProfiles();
  const byKode = new Map<string, EraporExportProfileItem>();
  for (const p of bawaan) {
    byKode.set(p.kode_profile, p);
  }

  const res = await client.execute(
    `SELECT id_profile, kode_profile, nama_profile, jenjang, versi_template,
            config_json, is_bawaan, is_aktif, updated_by, created_at, updated_at
     FROM erapor_export_profile
     ORDER BY jenjang ASC, kode_profile ASC
     LIMIT 100;`,
  );

  for (const r of res.rows) {
    const cfg = parseConfig(String(r.config_json ?? ""));
    if (!cfg) continue;
    const kode = String(r.kode_profile);
    byKode.set(kode, {
      id_profile: String(r.id_profile),
      kode_profile: kode,
      nama_profile: String(r.nama_profile),
      jenjang: String(r.jenjang) as EraporExportProfileItem["jenjang"],
      versi_template: String(r.versi_template ?? "2026"),
      nama_sheet: cfg.nama_sheet,
      baris_header: Number(cfg.baris_header ?? 1),
      baris_mulai_data: Number(cfg.baris_mulai_data ?? 2),
      maks_karakter_deskripsi: Number(cfg.maks_karakter_deskripsi ?? 300),
      prefix_rows: Array.isArray(cfg.prefix_rows) ? cfg.prefix_rows : [],
      kolom: cfg.kolom,
      is_bawaan: Number(r.is_bawaan ?? 0),
      is_aktif: Number(r.is_aktif ?? 1),
      updated_by: r.updated_by == null ? null : String(r.updated_by),
      created_at: String(r.created_at ?? ""),
      updated_at: String(r.updated_at ?? ""),
    });
  }

  return { items: [...byKode.values()] };
}

export async function saveEraporProfile(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; id_profile: string }> {
  if (!actor.isSuperadmin) {
    throw new AuthorizationError(
      "Hanya Superadmin yang berwenang memperbarui profil mapper e-Rapor.",
      403,
    );
  }
  const checked = validateEraporProfileDraft(rawDraft);
  if (!checked.ok) {
    throw new ApiRequestError(checked.error, 400);
  }
  const d = checked.value;
  const isBawaan = defaultEraporProfiles().some(
    (b) => b.kode_profile === d.kode_profile,
  )
    ? 1
    : 0;
  const idProfile = isBawaan ? idProfileErapor(d.kode_profile) : d.id_profile;
  const idLog = `ral-${randomUUID().replaceAll("-", "")}`;

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO erapor_export_profile (
              id_profile, kode_profile, nama_profile, jenjang, versi_template,
              config_json, is_bawaan, is_aktif, updated_by, created_at, updated_at
            ) VALUES (
              ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
              datetime('now', '+7 hours'), datetime('now', '+7 hours')
            )
            ON CONFLICT(id_profile) DO UPDATE SET
              kode_profile = excluded.kode_profile,
              nama_profile = excluded.nama_profile,
              jenjang = excluded.jenjang,
              versi_template = excluded.versi_template,
              config_json = excluded.config_json,
              is_bawaan = excluded.is_bawaan,
              is_aktif = excluded.is_aktif,
              updated_by = excluded.updated_by,
              updated_at = datetime('now', '+7 hours');`,
      args: [
        idProfile,
        d.kode_profile,
        d.nama_profile,
        d.jenjang,
        d.versi_template,
        d.config_json,
        isBawaan,
        d.is_aktif_int,
        actor.username,
      ],
    });
    await tx.execute({
      sql: `INSERT INTO rapor_audit_log (
              id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel,
              versi, aksi, aktor, alasan, waktu_wib
            ) VALUES (?1, NULL, 'GLOBAL', 'Ganjil', ?2, NULL, 'update_erapor_mapper', ?3, ?4, datetime('now', '+7 hours'));`,
      args: [
        idLog,
        d.kode_profile,
        actor.username,
        `Memperbarui profil mapper ${d.kode_profile} (${d.jenjang})`,
      ],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return { sukses: true, id_profile: idProfile };
}

export async function deleteEraporProfile(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  if (!actor.isSuperadmin) {
    throw new AuthorizationError(
      "Hanya Superadmin yang berwenang menghapus atau mereset profil mapper e-Rapor.",
      403,
    );
  }
  const parsed = deleteEraporProfileSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiRequestError("ID profil mapper tidak valid.", 400);
  }
  const idProfile = parsed.data.id_profile;
  const res = await client.execute({
    sql: "DELETE FROM erapor_export_profile WHERE id_profile = ?1;",
    args: [idProfile],
  });
  if (res.rowsAffected === 0) {
    throw new ApiRequestError(
      "Profil bawaan tidak dapat dihapus (belum ada kustomisasi yang tersimpan).",
      400,
    );
  }
  return { sukses: true };
}
