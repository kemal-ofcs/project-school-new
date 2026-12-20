import "server-only";

import type { Client, InStatement } from "@libsql/client";
import { z } from "zod";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { muatPengingat } from "@/lib/services/hr-pengingat";
import { statusSetelahGagal } from "@/lib/services/wa-sender";
import { KEJADIAN_PENGINGAT } from "@/lib/validations/hr-pengingat";
import {
  isKejadianKeamananMendesak,
  pesanKeamanan,
} from "@/lib/validations/keamanan-canary";
import {
  AWALAN_BUKA,
  AWALAN_BUKA_PIMPINAN,
  antreanKepegawaian,
  type BarisStokMenipis,
  BIDANG_KEJADIAN,
  type BidangTelegram,
  galatTelegram,
  grupDariUpdates,
  idBkKasusBaru,
  idGajiStatus,
  idKasbonBaru,
  idPengajuanBaru,
  idPengajuanPutus,
  idRekapPembayaran,
  idStokMenipis,
  idTutupBuku,
  JAM_RINGKASAN_JP,
  JAM_RINGKASAN_STOK,
  type KejadianTelegram,
  KUNCI_AKTIF,
  KUNCI_AKTIF_SEJAK,
  KUNCI_TOKEN,
  kunciGrup,
  kunciKirim,
  LABEL_BIDANG,
  normalisasiChatId,
  permintaanKirim,
  pesanBkKasusBaru,
  pesanBukaBuku,
  pesanGajiStatus,
  pesanKasbonBaru,
  pesanPengajuanBaru,
  pesanPengajuanPutus,
  pesanRekapPembayaran,
  pesanStokMenipis,
  pesanTutupBuku,
  potong,
  samarkanToken,
  TELEGRAM_BATCH,
  TELEGRAM_BIDANG,
  TELEGRAM_INSERT_ANTREAN_SQL,
  TELEGRAM_KEJADIAN,
  TELEGRAM_RIWAYAT,
  TELEGRAM_SQL_BK_KASUS_BARU,
  TELEGRAM_SQL_BUKA_BUKU,
  TELEGRAM_SQL_GAJI_STATUS,
  TELEGRAM_SQL_JAM_WIB,
  TELEGRAM_SQL_KASBON_BARU,
  TELEGRAM_SQL_PEMBAYARAN,
  TELEGRAM_SQL_PEMBAYARAN_BATAL,
  TELEGRAM_SQL_PENGAJUAN_BARU,
  TELEGRAM_SQL_PENGAJUAN_PUTUS,
  TELEGRAM_SQL_STOK_MENIPIS,
  TELEGRAM_SQL_TUTUP_BUKU,
  TELEGRAM_UPSERT_SETTING_SQL,
  type TelegramConfig,
  type TelegramConfigDraft,
  type TelegramDrainResult,
  tokenBotValid,
} from "@/lib/validations/telegram";

/**
 * Notifikasi grup Telegram dari Web. Kembar `desktop/telegram.rs`: alurnya,
 * SQL-nya, dan isi pesannya harus sama, karena Web dan perangkat menguras
 * antrean yang sama.
 */

const TELEGRAM_TIMEOUT_MS = 15_000;
const TELEGRAM_INSTANT_TIMEOUT_MS = 3_000;
const TELEGRAM_JEDA_MS = 1_000;

const chatIdSchema = z.string().max(40);

/** Cermin `baca_draft`: kunci asing atau yang hilang ditolak. */
export const telegramDraftSchema = z
  .object({
    aktif: z.boolean(),
    botToken: z.string().max(100),
    grup: z
      .object({
        inventaris: chatIdSchema,
        keuangan: chatIdSchema,
        pimpinan: chatIdSchema,
        kepegawaian: chatIdSchema,
        keamanan: chatIdSchema,
      })
      .strict(),
    kirim: z
      .object({
        pengajuan_baru: z.boolean(),
        pengajuan_putus: z.boolean(),
        stok_menipis: z.boolean(),
        pembayaran_harian: z.boolean(),
        kasbon_baru: z.boolean(),
        tutup_buku: z.boolean(),
        gaji_status: z.boolean(),
        buka_buku_pimpinan: z.boolean(),
        bk_kasus_baru: z.boolean(),
        kontrak_berakhir: z.boolean(),
        percobaan_berakhir: z.boolean(),
        kgb: z.boolean(),
        pensiun: z.boolean(),
        dokumen_kedaluwarsa: z.boolean(),
        sp_berakhir: z.boolean(),
        pengajuan_menunggu: z.boolean(),
        jp_tanpa_penanganan: z.boolean(),
        sk_pembagian_tugas: z.boolean(),
        keamanan_canary: z.boolean(),
        keamanan_brute_force: z.boolean(),
        keamanan_login_superadmin: z.boolean(),
        keamanan_ubah_akses: z.boolean(),
        keamanan_perangkat: z.boolean(),
        keamanan_db_lisensi: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const telegramTestSchema = z
  .object({
    bidang: z.enum(TELEGRAM_BIDANG),
    chatId: chatIdSchema,
    botToken: z.string().max(100),
  })
  .strict();

function tidakValid(pesan: string): never {
  throw new ApiRequestError(pesan, 400);
}

class Pengaturan {
  constructor(private readonly nilai: Map<string, string>) {}
  get(kunci: string) {
    return this.nilai.get(kunci) ?? "";
  }
  get aktif() {
    return this.get(KUNCI_AKTIF) === "1";
  }
  get token() {
    return this.get(KUNCI_TOKEN);
  }
  grup(bidang: BidangTelegram) {
    return this.get(kunciGrup(bidang));
  }
  kirim(kejadian: KejadianTelegram) {
    return this.get(kunciKirim(kejadian)) === "1";
  }
  /** Kejadian ini akan dikirim: sakelarnya menyala dan grupnya sudah diatur. */
  siap(kejadian: KejadianTelegram) {
    return this.kirim(kejadian) && this.grup(BIDANG_KEJADIAN[kejadian]) !== "";
  }
}

async function bacaPengaturan(client: Client) {
  const hasil = await client.execute(
    "SELECT kunci, nilai FROM app_telegram_setting LIMIT 100;",
  );
  return new Pengaturan(
    new Map(
      hasil.rows.map((row) => [
        String(row.kunci ?? "").trim(),
        String(row.nilai ?? "").trim(),
      ]),
    ),
  );
}

/**
 * Cermin `tutup_buku_siap`: Telegram aktif, sakelar `tutup_buku` menyala,
 * dan grup Keuangan sudah diatur. Dipakai pemberitahuan saldo berubah di
 * `tutup-buku.ts`.
 */
export async function tutupBukuSiap(client: Client) {
  const pengaturan = await bacaPengaturan(client);
  return (
    pengaturan.aktif && pengaturan.token !== "" && pengaturan.siap("tutup_buku")
  );
}

function teks(nilai: unknown) {
  return nilai == null ? "" : String(nilai).trim();
}

async function kirimPesan(
  token: string,
  chatId: string,
  isi: string,
  timeoutMs = TELEGRAM_TIMEOUT_MS,
): Promise<string | null> {
  const permintaan = permintaanKirim(token, chatId, isi);
  try {
    const respons = await fetch(permintaan.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(permintaan.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const galat = galatTelegram(respons.status, await respons.text());
    return galat === null ? null : samarkanToken(galat, token);
  } catch (error) {
    const pesan = error instanceof Error ? error.message : String(error);
    return samarkanToken(`Telegram tidak dapat dihubungi: ${pesan}`, token);
  }
}

/**
 * Antrekan (INSERT OR IGNORE id deterministik anti-flood) lalu coba kirim
 * segera secara best-effort untuk kejadian keamanan mendesak (timeout 3 detik).
 * Bila gagal/offline, klaim dilepas sehingga `AutoTelegramRunner` mengirim ulang.
 */
export async function kirimPesanInstanKeamanan(
  client: Client,
  input: {
    idNotifikasi: string;
    kejadian: KejadianTelegram;
    isiPesan: string;
    timeoutMs?: number;
  },
): Promise<{ diantrekan: boolean; terkirim: boolean }> {
  try {
    const pengaturan = await bacaPengaturan(client);
    if (
      !pengaturan.aktif ||
      pengaturan.token === "" ||
      !pengaturan.siap(input.kejadian)
    ) {
      return { diantrekan: false, terkirim: false };
    }
    const inserted = await client.execute({
      sql: TELEGRAM_INSERT_ANTREAN_SQL,
      args: [input.idNotifikasi, input.kejadian, input.isiPesan],
    });
    if (inserted.rowsAffected === 0) {
      return { diantrekan: false, terkirim: false };
    }
    if (!isKejadianKeamananMendesak(input.kejadian)) {
      return { diantrekan: true, terkirim: false };
    }
    const chatId = pengaturan.grup(BIDANG_KEJADIAN[input.kejadian]);
    if (chatId === "") return { diantrekan: true, terkirim: false };
    const pengirim = "instan-web";
    const klaim = await client.execute({
      sql: "UPDATE notifikasi_telegram SET klaim_oleh = ?, klaim_sampai = datetime('now', '+5 minutes') WHERE id_notifikasi = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));",
      args: [pengirim, input.idNotifikasi],
    });
    if (klaim.rowsAffected === 0) {
      return { diantrekan: true, terkirim: false };
    }
    const galat = await kirimPesan(
      pengaturan.token,
      chatId,
      input.isiPesan,
      input.timeoutMs ?? TELEGRAM_INSTANT_TIMEOUT_MS,
    );
    if (galat === null) {
      await client.execute({
        sql: "UPDATE notifikasi_telegram SET status = 'Terkirim', sent_at = datetime('now', '+7 hours'), last_error = NULL, klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
        args: [input.idNotifikasi, pengirim],
      });
      return { diantrekan: true, terkirim: true };
    }
    await client.execute({
      sql: "UPDATE notifikasi_telegram SET last_error = ?, klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
      args: [potong(galat, 500), input.idNotifikasi, pengirim],
    });
    return { diantrekan: true, terkirim: false };
  } catch {
    return { diantrekan: false, terkirim: false };
  }
}

/** Token TIDAK pernah dikembalikan: hanya apakah ada dan 4 karakter terakhirnya. */
export async function getTelegramConfig(
  client: Client,
): Promise<TelegramConfig> {
  const pengaturan = await bacaPengaturan(client);
  const riwayat = await client.execute({
    sql: "SELECT id_notifikasi, kejadian, status, COALESCE(last_error, '') AS last_error, datetime(created_at, '+7 hours') AS dibuat, COALESCE(sent_at, '') AS sent_at FROM notifikasi_telegram ORDER BY created_at DESC, id_notifikasi DESC LIMIT ?;",
    args: [TELEGRAM_RIWAYAT],
  });
  return {
    aktif: pengaturan.aktif,
    tokenTersimpan: pengaturan.token !== "",
    tokenAkhir: Array.from(pengaturan.token).slice(-4).join(""),
    grup: Object.fromEntries(
      TELEGRAM_BIDANG.map((bidang) => [bidang, pengaturan.grup(bidang)]),
    ) as TelegramConfig["grup"],
    kirim: Object.fromEntries(
      TELEGRAM_KEJADIAN.map((kejadian) => [
        kejadian,
        pengaturan.kirim(kejadian),
      ]),
    ) as TelegramConfig["kirim"],
    riwayat: riwayat.rows.map((row) => ({
      id: teks(row.id_notifikasi),
      kejadian: teks(row.kejadian),
      status: teks(row.status),
      galat: teks(row.last_error),
      dibuat: teks(row.dibuat),
      terkirim: teks(row.sent_at),
    })),
  };
}

export async function saveTelegramConfig(
  client: Client,
  draft: TelegramConfigDraft,
): Promise<TelegramConfig> {
  const botToken = draft.botToken.trim();
  if (botToken !== "" && !tokenBotValid(botToken)) {
    tidakValid(
      "Token bot tidak valid. Salin utuh dari BotFather, contoh 123456789:AAH...",
    );
  }
  const grup = TELEGRAM_BIDANG.map((bidang) => {
    const id = normalisasiChatId(draft.grup[bidang]);
    if (id === null) {
      tidakValid(
        `Id grup ${LABEL_BIDANG[bidang]} tidak valid. Pakai tombol Cari grup.`,
      );
    }
    return [bidang, id] as const;
  });
  const lama = await bacaPengaturan(client);
  if (draft.aktif && botToken === "" && lama.token === "") {
    tidakValid(
      "Isi token bot lebih dulu sebelum mengaktifkan notifikasi Telegram.",
    );
  }
  const setting = (kunci: string, nilai: string): InStatement => ({
    sql: TELEGRAM_UPSERT_SETTING_SQL,
    args: [kunci, nilai],
  });
  const statements: InStatement[] = [
    setting(KUNCI_AKTIF, draft.aktif ? "1" : "0"),
  ];
  if (botToken !== "") statements.push(setting(KUNCI_TOKEN, botToken));
  // Kejadian sebelum Telegram dinyalakan tidak pernah dikirim.
  if (draft.aktif && (!lama.aktif || lama.get(KUNCI_AKTIF_SEJAK) === "")) {
    statements.push({
      sql: "INSERT INTO app_telegram_setting (kunci, nilai, updated_at) VALUES (?, datetime('now'), datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai, updated_at = excluded.updated_at;",
      args: [KUNCI_AKTIF_SEJAK],
    });
  }
  for (const [bidang, id] of grup)
    statements.push(setting(kunciGrup(bidang), id));
  for (const kejadian of TELEGRAM_KEJADIAN) {
    statements.push(
      setting(kunciKirim(kejadian), draft.kirim[kejadian] ? "1" : "0"),
    );
  }
  await client.batch(statements, "write");
  return getTelegramConfig(client);
}

async function tokenDipakai(client: Client, dikirim: string) {
  const token = dikirim.trim();
  if (token !== "") {
    if (!tokenBotValid(token)) tidakValid("Token bot tidak valid.");
    return token;
  }
  const pengaturan = await bacaPengaturan(client);
  if (pengaturan.token === "") tidakValid("Isi token bot lebih dulu.");
  return pengaturan.token;
}

/** Grup yang terlihat bot dalam 24 jam terakhir (`getUpdates`). */
export async function findTelegramGroups(client: Client, botToken: string) {
  const token = await tokenDipakai(client, botToken);
  let respons: Response;
  try {
    respons = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
  } catch (error) {
    const pesan = error instanceof Error ? error.message : String(error);
    throw new ApiRequestError(
      samarkanToken(`Telegram tidak dapat dihubungi: ${pesan}`, token),
      400,
    );
  }
  const badan = await respons.text();
  const galat = galatTelegram(respons.status, badan);
  if (galat !== null) {
    throw new ApiRequestError(samarkanToken(galat, token), 400);
  }
  return { grup: grupDariUpdates(JSON.parse(badan)) };
}

/** Kirim pesan uji langsung, tanpa antrean, supaya hasilnya terlihat seketika. */
export async function sendTelegramTest(
  client: Client,
  input: z.infer<typeof telegramTestSchema>,
) {
  const chatId = normalisasiChatId(input.chatId);
  if (!chatId) tidakValid("Id grup belum diisi atau tidak valid.");
  const token = await tokenDipakai(client, input.botToken);
  const galat = await kirimPesan(
    token,
    chatId,
    `Pesan uji notifikasi Telegram. Grup ini akan menerima notifikasi bidang ${LABEL_BIDANG[input.bidang]}.`,
  );
  if (galat !== null) throw new ApiRequestError(galat, 400);
  return { terkirim: true };
}

async function antrekan(
  client: Client,
  id: string,
  kejadian: KejadianTelegram,
  isi: string,
) {
  await client.execute({
    sql: TELEGRAM_INSERT_ANTREAN_SQL,
    args: [id, kejadian, isi],
  });
}

/** Cermin `catat_kejadian`. Idempoten: id deterministik. */
async function catatKejadian(client: Client, pengaturan: Pengaturan) {
  const sejak = pengaturan.get(KUNCI_AKTIF_SEJAK);
  if (sejak === "") return;
  if (pengaturan.siap("pengajuan_baru")) {
    const hasil = await client.execute({
      sql: TELEGRAM_SQL_PENGAJUAN_BARU,
      args: [sejak],
    });
    for (const row of hasil.rows) {
      await antrekan(
        client,
        idPengajuanBaru(teks(row.id_pengajuan)),
        "pengajuan_baru",
        pesanPengajuanBaru({
          nomor: teks(row.nomor),
          keperluan: teks(row.keperluan),
          total: Number(row.total ?? 0),
          jumlahBaris: Number(row.jumlah_baris ?? 0),
          pengaju: teks(row.pengaju),
          caraBayar: teks(row.cara_bayar),
        }),
      );
    }
  }
  if (pengaturan.siap("pengajuan_putus")) {
    const hasil = await client.execute({
      sql: TELEGRAM_SQL_PENGAJUAN_PUTUS,
      args: [sejak],
    });
    for (const row of hasil.rows) {
      await antrekan(
        client,
        idPengajuanPutus(teks(row.id_pengajuan)),
        "pengajuan_putus",
        pesanPengajuanPutus({
          nomor: teks(row.nomor),
          keperluan: teks(row.keperluan),
          total: Number(row.total ?? 0),
          disetujui: Number(row.disetujui) === 1,
          pemutus: teks(row.pemutus),
          catatan: teks(row.catatan),
        }),
      );
    }
  }
  if (pengaturan.siap("kasbon_baru")) {
    const hasil = await client.execute({
      sql: TELEGRAM_SQL_KASBON_BARU,
      args: [sejak],
    });
    for (const row of hasil.rows) {
      await antrekan(
        client,
        idKasbonBaru(teks(row.id_pinjaman)),
        "kasbon_baru",
        pesanKasbonBaru(
          Number(row.pokok ?? 0),
          Number(row.cicilan ?? 0),
          teks(row.mulai_potong),
        ),
      );
    }
  }
  if (pengaturan.siap("tutup_buku")) {
    const tutup = await client.execute({
      sql: TELEGRAM_SQL_TUTUP_BUKU,
      args: [sejak],
    });
    for (const row of tutup.rows) {
      await antrekan(
        client,
        idTutupBuku(teks(row.id_tutup)),
        "tutup_buku",
        pesanTutupBuku(
          teks(row.sampai_tanggal),
          teks(row.oleh),
          teks(row.status) === "Menunggu",
        ),
      );
    }
    await catatBukaBuku(client, sejak, AWALAN_BUKA, "tutup_buku");
  }
  if (pengaturan.siap("buka_buku_pimpinan")) {
    await catatBukaBuku(
      client,
      sejak,
      AWALAN_BUKA_PIMPINAN,
      "buka_buku_pimpinan",
    );
  }
  if (pengaturan.siap("gaji_status")) {
    const hasil = await client.execute({
      sql: TELEGRAM_SQL_GAJI_STATUS,
      args: [sejak],
    });
    for (const row of hasil.rows) {
      const isi = pesanGajiStatus({
        status: teks(row.new_status),
        periodeAwal: teks(row.period_start),
        periodeAkhir: teks(row.period_end),
        pegawai: Number(row.total_employees ?? 0),
        totalBersih: Number(row.total_net_payout ?? 0),
        oleh: teks(row.oleh),
        catatan: teks(row.notes),
      });
      if (isi !== null) {
        await antrekan(client, idGajiStatus(teks(row.id)), "gaji_status", isi);
      }
    }
  }
  if (pengaturan.siap("bk_kasus_baru")) {
    const hasil = await client.execute({
      sql: TELEGRAM_SQL_BK_KASUS_BARU,
      args: [sejak],
    });
    for (const row of hasil.rows) {
      await antrekan(
        client,
        idBkKasusBaru(teks(row.id_kasus)),
        "bk_kasus_baru",
        pesanBkKasusBaru({
          kategori: teks(row.kategori),
          namaSiswa: teks(row.nama_siswa),
          namaRombel: teks(row.nama_rombel),
          ringkasan: teks(row.ringkasan),
          status: teks(row.status),
          oleh: teks(row.oleh),
        }),
      );
    }
  }
  if (pengaturan.siap("keamanan_perangkat")) {
    const perangkat = await client.execute({
      sql: `SELECT kode_perangkat, nama, platform, operator_terakhir, status_persetujuan, dicabut_pada, dicabut_oleh, alasan_cabut
            FROM perangkat_terdaftar
            WHERE ((status_persetujuan = 'menunggu' AND created_at >= ? AND created_at >= datetime('now', '-7 days'))
               OR (dicabut_pada IS NOT NULL AND dicabut_pada >= ? AND dicabut_pada >= datetime('now', '-7 days')))
            ORDER BY COALESCE(dicabut_pada, created_at) DESC
            LIMIT 50;`,
      args: [sejak, sejak],
    });
    for (const row of perangkat.rows) {
      const kode = teks(row.kode_perangkat);
      const dicabut = teks(row.dicabut_pada) !== "";
      const idNotif = dicabut
        ? `sec-keamanan_perangkat:dicabut:${kode}`
        : `sec-keamanan_perangkat:menunggu:${kode}`;
      const isi = pesanKeamanan({
        jenis: "keamanan_perangkat",
        tingkat: dicabut ? "tinggi" : "info",
        pelaku: dicabut ? teks(row.dicabut_oleh) : teks(row.operator_terakhir),
        perangkat: `${kode} (${teks(row.nama) || teks(row.platform) || "-"})`,
        jalur: "admin",
        ringkasan: dicabut
          ? `Perangkat dicabut. ${teks(row.alasan_cabut)}`.trim()
          : "Perangkat baru menunggu persetujuan Superadmin.",
      });
      await antrekan(client, idNotif, "keamanan_perangkat", isi);
    }
  }
  await catatHarian(client, pengaturan);
  const jam = Number(
    (await client.execute(TELEGRAM_SQL_JAM_WIB)).rows[0]?.jam ?? -1,
  );
  await catatKepegawaian(client, (k) => pengaturan.siap(k), jam);
}

/**
 * Cermin `catat_kepegawaian`: pengingat kepegawaian dari pemuat yang sama
 * dengan kartu "Perlu perhatian". Berjendela, bukan `aktif_sejak`: jendela
 * yang masih terbuka tetap dicatat walau runner mati beberapa hari.
 */
export async function catatKepegawaian(
  client: Client,
  siap: (kejadian: KejadianTelegram) => boolean,
  jam: number,
) {
  if (jam < JAM_RINGKASAN_JP || !KEJADIAN_PENGINGAT.some((k) => siap(k))) {
    return;
  }
  const { hari_ini, items } = await muatPengingat(client);
  for (const baris of antreanKepegawaian(items, hari_ini, jam, siap)) {
    await antrekan(client, baris.id, baris.kejadian, baris.isi);
  }
}

/** Cermin `catat_buka_buku`: awalan id menentukan grup tujuannya. */
async function catatBukaBuku(
  client: Client,
  sejak: string,
  awalan: string,
  kejadian: KejadianTelegram,
) {
  const buka = await client.execute({
    sql: TELEGRAM_SQL_BUKA_BUKU,
    args: [sejak, awalan],
  });
  for (const row of buka.rows) {
    await antrekan(
      client,
      `${awalan}${teks(row.id_tutup)}`,
      kejadian,
      pesanBukaBuku(
        teks(row.sampai_tanggal),
        teks(row.oleh),
        teks(row.alasan_buka),
      ),
    );
  }
}

async function belumTercatat(client: Client, id: string) {
  const sudah = await client.execute({
    sql: "SELECT 1 AS ada FROM notifikasi_telegram WHERE id_notifikasi = ? LIMIT 1;",
    args: [id],
  });
  return sudah.rows.length === 0;
}

/** Cermin `catat_harian`: ringkasan sekali per tanggal, mulai 07.00 WIB. */
async function catatHarian(client: Client, pengaturan: Pengaturan) {
  const stok = pengaturan.siap("stok_menipis");
  const bayar = pengaturan.siap("pembayaran_harian");
  if (!stok && !bayar) return;
  const jam = (await client.execute(TELEGRAM_SQL_JAM_WIB)).rows[0];
  if (!jam || Number(jam.jam) < JAM_RINGKASAN_STOK) return;

  const idStok = idStokMenipis(teks(jam.tanggal));
  if (stok && (await belumTercatat(client, idStok))) {
    const daftar: BarisStokMenipis[] = (
      await client.execute(TELEGRAM_SQL_STOK_MENIPIS)
    ).rows.map((row) => ({
      kode: teks(row.kode_barang),
      nama: teks(row.nama_barang),
      satuan: teks(row.satuan),
      desimal: Number(row.desimal) === 1,
      stok: Number(row.stok_baik ?? 0),
      minimum: Number(row.stok_minimum ?? 0),
    }));
    const isi = pesanStokMenipis(daftar);
    if (isi !== null) await antrekan(client, idStok, "stok_menipis", isi);
  }

  const kemarin = teks(jam.kemarin);
  const idBayar = idRekapPembayaran(kemarin);
  if (bayar && (await belumTercatat(client, idBayar))) {
    const metode = (
      await client.execute({ sql: TELEGRAM_SQL_PEMBAYARAN, args: [kemarin] })
    ).rows.map((row) => ({
      metode: teks(row.metode),
      jumlah: Number(row.jumlah ?? 0),
      total: Number(row.total ?? 0),
    }));
    const batal = (
      await client.execute({
        sql: TELEGRAM_SQL_PEMBAYARAN_BATAL,
        args: [kemarin],
      })
    ).rows[0];
    const isi = pesanRekapPembayaran(kemarin, metode, {
      jumlah: Number(batal?.jumlah ?? 0),
      total: Number(batal?.total ?? 0),
    });
    if (isi !== null) {
      await antrekan(client, idBayar, "pembayaran_harian", isi);
    }
  }
}

function hasil(
  sukses: boolean,
  [diproses, terkirim, gagal, dibatalkan]: [number, number, number, number],
  pesan: string,
): TelegramDrainResult {
  return { sukses, diproses, terkirim, gagal, dibatalkan, pesan };
}

/**
 * Cermin `telegram::drain`: catat kejadian baru, lalu kirim antrean
 * `Menunggu`. Setiap baris diklaim atomik seperti antrean WA, jadi Web dan
 * perangkat aman berjalan bersamaan.
 */
export async function drainTelegram(
  client: Client,
  pengirim = "web",
  { jedaMs = TELEGRAM_JEDA_MS }: { jedaMs?: number } = {},
): Promise<TelegramDrainResult> {
  const pengaturan = await bacaPengaturan(client);
  if (!pengaturan.aktif || pengaturan.token === "") {
    return hasil(true, [0, 0, 0, 0], "Notifikasi Telegram belum aktif.");
  }
  const token = pengaturan.token;

  await client.execute(
    "DELETE FROM notifikasi_telegram WHERE status <> 'Menunggu' AND created_at < datetime('now', '-30 days');",
  );
  await catatKejadian(client, pengaturan);

  // Kejadian yang tidak dikenal versi ini (dicatat versi yang lebih baru)
  // dibiarkan `Menunggu` untuk pengirim yang mengenalnya, dan tidak ikut
  // dibaca supaya tidak menyumbat batch.
  const daftarKejadian = [...TELEGRAM_KEJADIAN, "radar_morning_digest"];
  const antrean = await client.execute({
    sql: `SELECT id_notifikasi, kejadian, isi_pesan, attempt_count FROM notifikasi_telegram WHERE status = 'Menunggu' AND kejadian IN (${daftarKejadian.map(() => "?").join(", ")}) AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now')) ORDER BY created_at ASC, id_notifikasi ASC LIMIT ?;`,
    args: [...daftarKejadian, TELEGRAM_BATCH],
  });

  let terkirim = 0;
  let gagal = 0;
  let dibatalkan = 0;
  for (const row of antrean.rows) {
    const id = teks(row.id_notifikasi);
    const nama = teks(row.kejadian);
    const isDigest = nama === "radar_morning_digest";
    if (!isDigest && !Object.hasOwn(BIDANG_KEJADIAN, nama)) continue;
    const bidang: BidangTelegram = isDigest
      ? "pimpinan"
      : BIDANG_KEJADIAN[nama as KejadianTelegram];
    const chatId =
      isDigest || pengaturan.kirim(nama as KejadianTelegram)
        ? pengaturan.grup(bidang)
        : "";
    if (chatId === "") {
      const batal = await client.execute({
        sql: "UPDATE notifikasi_telegram SET status = 'Dibatalkan', last_error = ? WHERE id_notifikasi = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));",
        args: ["Kejadian dimatikan atau grupnya belum diatur.", id],
      });
      if (batal.rowsAffected > 0) dibatalkan++;
      continue;
    }

    const klaim = await client.execute({
      sql: "UPDATE notifikasi_telegram SET klaim_oleh = ?, klaim_sampai = datetime('now', '+5 minutes') WHERE id_notifikasi = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));",
      args: [pengirim, id],
    });
    if (klaim.rowsAffected === 0) continue;

    const galat = await kirimPesan(token, chatId, teks(row.isi_pesan));
    if (galat === null) {
      await client.execute({
        sql: "UPDATE notifikasi_telegram SET status = 'Terkirim', sent_at = datetime('now', '+7 hours'), last_error = NULL, klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
        args: [id, pengirim],
      });
      terkirim++;
    } else {
      const { status, percobaan } = statusSetelahGagal(
        Number(row.attempt_count ?? 0),
      );
      await client.execute({
        sql: "UPDATE notifikasi_telegram SET status = ?, attempt_count = ?, last_error = ?, klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
        args: [status, percobaan, potong(galat, 500), id, pengirim],
      });
      gagal++;
    }
    if (jedaMs > 0) await new Promise((r) => setTimeout(r, jedaMs));
  }

  return hasil(
    true,
    [antrean.rows.length, terkirim, gagal, dibatalkan],
    `${terkirim} terkirim, ${gagal} gagal, ${dibatalkan} dibatalkan.`,
  );
}
