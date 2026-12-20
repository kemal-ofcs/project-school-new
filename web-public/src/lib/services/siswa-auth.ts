import { NextResponse } from "next/server";
import type { Client } from "@libsql/client";
import { hashPasswordValue, verifyPassword } from "@/lib/auth/password";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";

export const SESI_SISWA_UMUR_JAM = 12;

let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPasswordValue("Dummy-Siswa-Portal-Timing-Guard-99!");
  }
  return dummyHashPromise;
}

async function sha256Hex(nilai: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(nilai),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function buatTokenSesi(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function buatIdSesi(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sses-${Math.floor(Date.now() / 1000)}-${hex}`;
}

export async function cekSkemaPortalSiswa(client: Client): Promise<void> {
  const hasil = await client.execute(
    `SELECT COUNT(*) AS total
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN ('siswa_kredensial', 'siswa_portal_session');`,
  );
  if (Number(hasil.rows[0]?.total ?? 0) < 2) {
    throw new SchemaNotReadyError(
      "tabel [siswa_kredensial, siswa_portal_session] belum ada",
    );
  }
}

export interface HasilAutentikasiSiswa {
  sukses: boolean;
  dibatasi?: boolean;
  cobaLagiDetik?: number;
  idSiswa?: string;
  namaSiswa?: string;
  pesanError?: string;
}

export async function autentikasiSiswa(
  client: Client,
  nomorIndukRaw: string,
  password: string,
  opsi?: {
    periksaBatasKanonic?: (
      idSiswa: string,
    ) => Promise<{ diizinkan: boolean; cobaLagiDetik: number }>;
  },
): Promise<HasilAutentikasiSiswa> {
  const kunci = nomorIndukRaw.trim();
  if (!kunci || !password) {
    return {
      sukses: false,
      pesanError: "NIPD/NISN dan kata sandi ujian wajib diisi.",
    };
  }

  const hasil = await client.execute({
    sql: `SELECT s.id_siswa, s.nama_lengkap, k.password_hash
            FROM siswa_data s
            JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
       LEFT JOIN master_data m ON m.id_unik = s.id_siswa
       LEFT JOIN siswa_kredensial k ON k.id_siswa = s.id_siswa
           WHERE s.status IN ('Aktif', 'Lulus')
             AND (TRIM(COALESCE(s.nis, '')) = ? OR TRIM(COALESCE(s.nisn, '')) = ?)
           LIMIT 1;`,
    args: [kunci, kunci],
  });

  const baris = hasil.rows[0];
  const passwordHash = baris?.password_hash
    ? String(baris.password_hash)
    : null;

  if (!baris || !passwordHash) {
    await verifyPassword(password, await getDummyHash());
    return {
      sukses: false,
      pesanError: "NIPD/NISN atau kata sandi ujian tidak cocok.",
    };
  }

  const idSiswa = String(baris.id_siswa);
  if (opsi?.periksaBatasKanonic) {
    const batasKanonic = await opsi.periksaBatasKanonic(idSiswa);
    if (!batasKanonic.diizinkan) {
      return {
        sukses: false,
        dibatasi: true,
        cobaLagiDetik: batasKanonic.cobaLagiDetik,
        pesanError: `Terlalu banyak percobaan untuk akun ini. Coba lagi dalam ${Math.ceil(batasKanonic.cobaLagiDetik / 60)} menit.`,
      };
    }
  }

  const verifikasi = await verifyPassword(password, passwordHash);
  if (!verifikasi.valid) {
    return {
      sukses: false,
      pesanError: "NIPD/NISN atau kata sandi ujian tidak cocok.",
    };
  }

  return {
    sukses: true,
    idSiswa: String(baris.id_siswa),
    namaSiswa: String(baris.nama_lengkap ?? ""),
  };
}

export async function terbitkanSesiSiswa(
  client: Client,
  idSiswa: string,
  userAgent: string | null,
): Promise<{ sessionId: string; token: string }> {
  const token = buatTokenSesi();
  const sessionId = buatIdSesi();
  const tokenHash = await sha256Hex(token);
  const uaHash = userAgent ? await sha256Hex(userAgent) : null;

  await client.execute({
    sql: `INSERT INTO siswa_portal_session (
            session_id, token_hash, id_siswa,
            created_at, expires_at, last_seen_at, user_agent_hash
          ) VALUES (?, ?, ?, datetime('now'), datetime('now', ?), datetime('now'), ?);`,
    args: [
      sessionId,
      tokenHash,
      idSiswa,
      `+${SESI_SISWA_UMUR_JAM} hours`,
      uaHash,
    ],
  });

  return { sessionId, token };
}

export interface SesiSiswa {
  sessionId: string;
  idSiswa: string;
  namaSiswa: string;
  nis: string | null;
  nisn: string | null;
  idRombel: string;
  rombel: string | null;
  unit: string | null;
  statusSiswa: "Aktif" | "Lulus";
  modeArsip: boolean;
}

export function tolakJikaModeArsip(sesi: SesiSiswa): NextResponse | null {
  if (!sesi.modeArsip) return null;
  return NextResponse.json(
    {
      sukses: false,
      error: "Akun alumni hanya memiliki akses arsip (hanya baca).",
      kode: "MODE_ARSIP_READ_ONLY",
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export async function bacaSesiSiswa(
  client: Client,
  token: string,
): Promise<SesiSiswa | null> {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);

  const hasil = await client.execute({
    sql: `SELECT sp.session_id, sp.id_siswa, s.nama_lengkap, s.nis, s.nisn,
                 s.id_rombel, s.status, r.nama_rombel, r.tingkat, m.unit
            FROM siswa_portal_session sp
            JOIN siswa_data s ON s.id_siswa = sp.id_siswa
            JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
       LEFT JOIN master_data m ON m.id_unik = s.id_siswa
           WHERE sp.token_hash = ?
             AND sp.revoked_at IS NULL
             AND sp.expires_at > datetime('now')
             AND s.status IN ('Aktif', 'Lulus')
             AND EXISTS (
               SELECT 1 FROM siswa_kredensial k WHERE k.id_siswa = s.id_siswa
             )
           LIMIT 1;`,
    args: [tokenHash],
  });

  const baris = hasil.rows[0];
  if (!baris) return null;

  await client.execute({
    sql: "UPDATE siswa_portal_session SET last_seen_at = datetime('now') WHERE session_id = ?;",
    args: [String(baris.session_id)],
  });

  const tingkat = baris.tingkat ? String(baris.tingkat).trim() : "";
  const namaRombel = baris.nama_rombel ? String(baris.nama_rombel).trim() : "";
  const rombel =
    tingkat && namaRombel
      ? `Kelas ${tingkat} - ${namaRombel}`
      : namaRombel || null;

  const statusSiswa =
    String(baris.status ?? "Aktif") === "Lulus" ? "Lulus" : "Aktif";

  return {
    sessionId: String(baris.session_id),
    idSiswa: String(baris.id_siswa),
    namaSiswa: String(baris.nama_lengkap ?? ""),
    nis: baris.nis ? String(baris.nis).trim() || null : null,
    nisn: baris.nisn ? String(baris.nisn).trim() || null : null,
    idRombel: String(baris.id_rombel),
    rombel,
    unit: baris.unit ? String(baris.unit).trim() || null : null,
    statusSiswa,
    modeArsip: statusSiswa === "Lulus",
  };
}

export async function cabutSesiSiswa(
  client: Client,
  token: string,
): Promise<void> {
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await client.execute({
    sql: `UPDATE siswa_portal_session
             SET revoked_at = datetime('now'), revoked_reason = 'logout'
           WHERE token_hash = ? AND revoked_at IS NULL;`,
    args: [tokenHash],
  });
}
