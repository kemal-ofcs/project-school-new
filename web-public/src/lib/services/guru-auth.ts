import type { Client } from "@libsql/client";
import {
  hashPasswordValue,
  hashVerifiedPasswordForUpgrade,
  verifyPassword,
} from "@/lib/auth/password";
import {
  matchTotpStep,
  normalizeRecoveryCode,
  TOTP_WINDOW_ONLINE,
} from "@/lib/security/totp";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";

export const SESI_GURU_UMUR_JAM = 24;

export const TOTP_KLAIM_LANGKAH_SQL =
  "UPDATE master_operator SET totp_last_step = ? WHERE id = ? AND COALESCE(totp_last_step, -1) < ?;";

let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPasswordValue("Dummy-Guru-Portal-Timing-Guard-99!");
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
  return `gses-${Math.floor(Date.now() / 1000)}-${hex}`;
}

export async function cekSkemaPortalGuru(client: Client): Promise<void> {
  const hasil = await client.execute(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'guru_portal_session' LIMIT 1;",
  );
  if (!hasil.rows[0]) {
    throw new SchemaNotReadyError("tabel [guru_portal_session] belum ada");
  }
}

export type HasilAutentikasiGuru =
  | {
      status: "sukses";
      operatorId: number;
      idGuru: string;
      namaGuru: string;
    }
  | {
      status: "dibatasi";
      cobaLagiDetik: number;
      pesan: string;
    }
  | {
      status:
        | "perlu_totp"
        | "totp_salah"
        | "totp_belum_aktif"
        | "bukan_guru"
        | "gagal";
      pesan: string;
    };

function parseRecoveryCodes(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function autentikasiGuru(
  client: Client,
  identifierRaw: string,
  password: string,
  totpCode?: string,
  opsi?: {
    periksaBatasKanonic?: (
      operatorId: number,
    ) => Promise<{ diizinkan: boolean; cobaLagiDetik: number }>;
  },
): Promise<HasilAutentikasiGuru> {
  const identifier = identifierRaw.trim();
  if (!identifier || !password) {
    return {
      status: "gagal",
      pesan: "Nama pengguna/email dan kata sandi wajib diisi.",
    };
  }

  const hasil = await client.execute({
    sql: `SELECT m.id, m.nama_operator, m.password_hash, m.id_karyawan,
                 COALESCE(m.totp_enabled, 0) AS totp_enabled,
                 m.totp_secret,
                 m.totp_recovery_codes,
                 COALESCE(r.require_totp, 0) AS require_totp
            FROM master_operator m
            JOIN app_role r ON r.id = m.role_id
           WHERE (
                   m.username = ? COLLATE NOCASE
                   OR m.kode_operator = ? COLLATE NOCASE
                   OR LOWER(TRIM(COALESCE(m.email, ''))) = LOWER(?)
                 )
             AND m.status = 'Aktif'
             AND r.status = 'Aktif'
           LIMIT 1;`,
    args: [identifier, identifier, identifier],
  });

  const baris = hasil.rows[0];
  if (!baris) {
    await verifyPassword(password, await getDummyHash());
    return {
      status: "gagal",
      pesan: "Nama pengguna atau kata sandi tidak cocok.",
    };
  }

  const operatorId = Number(baris.id);
  if (opsi?.periksaBatasKanonic) {
    const batasKanonic = await opsi.periksaBatasKanonic(operatorId);
    if (!batasKanonic.diizinkan) {
      return {
        status: "dibatasi",
        cobaLagiDetik: batasKanonic.cobaLagiDetik,
        pesan: `Terlalu banyak percobaan untuk akun ini. Coba lagi dalam ${Math.ceil(batasKanonic.cobaLagiDetik / 60)} menit.`,
      };
    }
  }
  const passwordHash = String(baris.password_hash ?? "");
  const verifikasi = await verifyPassword(password, passwordHash);
  if (!verifikasi.valid) {
    return {
      status: "gagal",
      pesan: "Nama pengguna atau kata sandi tidak cocok.",
    };
  }

  if (verifikasi.needsUpgrade) {
    await client.execute({
      sql: "UPDATE master_operator SET password_hash = ? WHERE id = ?;",
      args: [await hashVerifiedPasswordForUpgrade(password), operatorId],
    });
  }

  // Gerbang 2FA TOTP selalu berjalan SETELAH kata sandi terbukti benar.
  const totpEnabled = Number(baris.totp_enabled ?? 0) === 1;
  const requireTotp = Number(baris.require_totp ?? 0) === 1;

  if (totpEnabled) {
    const kode = (totpCode ?? "").trim();
    if (!kode) {
      return {
        status: "perlu_totp",
        pesan:
          "Masukkan kode verifikasi dua langkah (TOTP) atau kode pemulihan.",
      };
    }

    const secret = String(baris.totp_secret ?? "");
    const waktuRes = await client.execute(
      "SELECT CAST(strftime('%s', 'now') AS INTEGER) AS now;",
    );
    const nowSec = Number(waktuRes.rows[0]?.now ?? 0);

    let terverifikasi = false;
    if (secret && nowSec > 0) {
      const step = await matchTotpStep(
        secret,
        kode,
        nowSec,
        TOTP_WINDOW_ONLINE,
      );
      if (step !== null) {
        const klaim = await client.execute({
          sql: TOTP_KLAIM_LANGKAH_SQL,
          args: [step, operatorId, step],
        });
        if (klaim.rowsAffected === 1) {
          terverifikasi = true;
        }
      }
    }

    if (!terverifikasi) {
      const normal = normalizeRecoveryCode(kode);
      if (normal.length >= 6) {
        const hashed = await sha256Hex(normal);
        const rawCodes =
          typeof baris.totp_recovery_codes === "string"
            ? baris.totp_recovery_codes
            : "[]";
        const daftar = parseRecoveryCodes(rawCodes);
        const indeks = daftar.indexOf(hashed);
        if (indeks >= 0) {
          const sisa = daftar.filter((_, i) => i !== indeks);
          const cas = await client.execute({
            sql: "UPDATE master_operator SET totp_recovery_codes = ? WHERE id = ? AND COALESCE(totp_recovery_codes, '[]') = ?;",
            args: [JSON.stringify(sisa), operatorId, rawCodes],
          });
          if (cas.rowsAffected === 1) {
            terverifikasi = true;
          }
        }
      }
    }

    if (!terverifikasi) {
      return {
        status: "totp_salah",
        pesan: "Kode verifikasi dua langkah tidak cocok atau sudah dipakai.",
      };
    }
  } else if (requireTotp) {
    return {
      status: "totp_belum_aktif",
      pesan:
        "Peran akun Anda mewajibkan verifikasi dua langkah (2FA). Aktifkan 2FA terlebih dahulu melalui aplikasi Admin/Desktop.",
    };
  }

  // Verifikasi akun operator tertaut ke data guru aktif.
  const idKaryawan = String(baris.id_karyawan ?? "").trim();
  if (!idKaryawan) {
    return {
      status: "bukan_guru",
      pesan:
        "Akun ini belum tertaut ke data guru. Hubungi operator akademik untuk menautkan akun ke profil guru.",
    };
  }

  const guruRes = await client.execute({
    sql: `SELECT g.id_guru, md.nama
            FROM guru_data g
            JOIN master_data md ON md.id_unik = g.id_guru
           WHERE g.id_guru = ?
             AND md.status_aktif = 'Aktif'
           LIMIT 1;`,
    args: [idKaryawan],
  });

  const guru = guruRes.rows[0];
  if (!guru) {
    return {
      status: "bukan_guru",
      pesan:
        "Profil guru tidak ditemukan atau berstatus nonaktif. Hubungi operator akademik sekolah.",
    };
  }

  return {
    status: "sukses",
    operatorId,
    idGuru: String(guru.id_guru),
    namaGuru: String(guru.nama ?? baris.nama_operator ?? ""),
  };
}

export async function terbitkanSesiGuru(
  client: Client,
  operatorId: number,
  idGuru: string,
  userAgent: string | null,
): Promise<{ sessionId: string; token: string }> {
  const token = buatTokenSesi();
  const sessionId = buatIdSesi();
  const tokenHash = await sha256Hex(token);
  const uaHash = userAgent ? await sha256Hex(userAgent) : null;

  await client.execute({
    sql: `INSERT INTO guru_portal_session (
            session_id, token_hash, operator_id, id_guru,
            created_at, expires_at, last_seen_at, user_agent_hash
          ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now', ?), datetime('now'), ?);`,
    args: [
      sessionId,
      tokenHash,
      operatorId,
      idGuru,
      `+${SESI_GURU_UMUR_JAM} hours`,
      uaHash,
    ],
  });

  return { sessionId, token };
}

export interface SesiGuru {
  sessionId: string;
  operatorId: number;
  idGuru: string;
  namaGuru: string;
  nip: string | null;
  unit: string | null;
  username: string;
}

export async function bacaSesiGuru(
  client: Client,
  token: string,
): Promise<SesiGuru | null> {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);

  const hasil = await client.execute({
    sql: `SELECT s.session_id, s.operator_id, s.id_guru,
                 md.nama AS nama_guru, g.nip, md.unit, o.username
            FROM guru_portal_session s
            JOIN master_operator o ON o.id = s.operator_id
            JOIN app_role r ON r.id = o.role_id
            JOIN guru_data g ON g.id_guru = s.id_guru
            JOIN master_data md ON md.id_unik = g.id_guru
           WHERE s.token_hash = ?
             AND s.revoked_at IS NULL
             AND s.expires_at > datetime('now')
             AND o.status = 'Aktif'
             AND r.status = 'Aktif'
             AND (COALESCE(r.require_totp, 0) = 0 OR COALESCE(o.totp_enabled, 0) = 1)
             AND COALESCE(o.id_karyawan, '') = s.id_guru
             AND md.status_aktif = 'Aktif'
           LIMIT 1;`,
    args: [tokenHash],
  });

  const baris = hasil.rows[0];
  if (!baris) return null;

  await client.execute({
    sql: "UPDATE guru_portal_session SET last_seen_at = datetime('now') WHERE session_id = ?;",
    args: [String(baris.session_id)],
  });

  return {
    sessionId: String(baris.session_id),
    operatorId: Number(baris.operator_id),
    idGuru: String(baris.id_guru),
    namaGuru: String(baris.nama_guru ?? ""),
    nip: baris.nip ? String(baris.nip).trim() || null : null,
    unit: baris.unit ? String(baris.unit).trim() || null : null,
    username: String(baris.username ?? ""),
  };
}

export async function cabutSesiGuru(
  client: Client,
  token: string,
): Promise<void> {
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await client.execute({
    sql: `UPDATE guru_portal_session
             SET revoked_at = datetime('now'), revoked_reason = 'logout'
           WHERE token_hash = ? AND revoked_at IS NULL;`,
    args: [tokenHash],
  });
}
