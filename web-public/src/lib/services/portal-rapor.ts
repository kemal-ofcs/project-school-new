import type { Client } from "@libsql/client";
import {
  ekstrakBundleSatuSiswa,
  normalisasiPayloadRapor,
  type RaporBundleData,
} from "@/lib/rapor/rapor-bundle";

/**
 * Layanan baca arsip Rapor Resmi terpublikasi untuk Portal Wali & Portal Siswa
 * (`web-public`, Fase 3D, FR-28).
 *
 * Setiap fungsi menerima `idSiswa` dari SESI terverifikasi, bukan dari payload klien,
 * dan menyaring hasil lewat `ekstrakBundleSatuSiswa` agar data siswa lain tidak pernah
 * terbaca atau bocor ke klien.
 */

async function cekTabelAda(
  client: Client,
  namaTabel: string,
): Promise<boolean> {
  const res = await client.execute({
    sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1 LIMIT 1;",
    args: [namaTabel],
  });
  return Boolean(res.rows[0]);
}

export async function bacaRaporTerpublikasiSiswa(
  client: Client,
  idSiswa: string,
): Promise<RaporBundleData[]> {
  if (!(await cekTabelAda(client, "rapor_snapshot"))) {
    return [];
  }

  const snapRes = await client.execute({
    sql: `SELECT versi, status, payload_json, sha256_hash, dibekukan_at, dipublikasikan_at
          FROM rapor_snapshot
          WHERE status = 'Dipublikasikan'
          ORDER BY dipublikasikan_at DESC, versi DESC
          LIMIT 60;`,
  });

  const hasil: RaporBundleData[] = [];
  for (const row of snapRes.rows) {
    try {
      const parsed = JSON.parse(String(row.payload_json ?? "{}"));
      const bundle = normalisasiPayloadRapor(parsed, {
        is_beku: true,
        versi: Number(row.versi ?? 1),
        status: String(row.status ?? "Dipublikasikan"),
        sha256_hash: row.sha256_hash == null ? null : String(row.sha256_hash),
        dibekukan_at:
          row.dibekukan_at == null ? null : String(row.dibekukan_at),
        dipublikasikan_at:
          row.dipublikasikan_at == null ? null : String(row.dipublikasikan_at),
      });
      const milikSiswa = ekstrakBundleSatuSiswa(bundle, idSiswa);
      if (milikSiswa) {
        hasil.push(milikSiswa);
      }
    } catch {
      // Abaikan snapshot dengan JSON rusak tanpa menjatuhkan halaman
    }
  }
  return hasil;
}

export async function cekIzinSiswaLihatRapor(
  client: Client,
  idSiswa: string,
): Promise<boolean> {
  if (!(await cekTabelAda(client, "penilaian_config"))) {
    return false;
  }
  const res = await client.execute({
    sql: `SELECT COALESCE(pc.izinkan_siswa_lihat_rapor, 0) AS izinkan
          FROM siswa_data s
          JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
          JOIN penilaian_config pc ON pc.id_unit = r.id_unit
          WHERE s.id_siswa = ?1
          LIMIT 1;`,
    args: [idSiswa],
  });
  return Number(res.rows[0]?.izinkan ?? 0) === 1;
}
