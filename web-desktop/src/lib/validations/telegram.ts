/**
 * Notifikasi grup Telegram internal (schema v66): aturan murni.
 *
 * Kembar `desktop/telegram.rs`; setiap fungsi di sini diuji dengan vektor yang
 * sama di `telegram.test.ts` dan modul tes Rust-nya. Bot hanya MENGIRIM: tidak
 * ada perintah atau tombol dari Telegram yang bisa mengubah data, karena itu
 * akan melewati login, 2FA, dan RBAC.
 *
 * Kejadian tidak dikaitkan ke setiap jalur simpan. Pengirim membaca datanya
 * langsung (`TELEGRAM_SQL_*`) dan mencatatnya ke `notifikasi_telegram` dengan
 * id deterministik, jadi beberapa perangkat yang berjalan bersamaan tidak
 * pernah menggandakan pesan.
 */

import { formatRupiah } from "@/lib/validations/accounting";
import { labelPeriode } from "@/lib/validations/billing";
import {
  type ItemPengingat,
  KEJADIAN_PENGINGAT,
} from "@/lib/validations/hr-pengingat";
import { formatJumlah } from "@/lib/validations/inventory";
import {
  KEJADIAN_KEAMANAN,
  LABEL_KEJADIAN_KEAMANAN,
} from "@/lib/validations/keamanan-canary";
import { tanggalTampil } from "@/lib/validations/tutup-buku";

export const TELEGRAM_BIDANG = [
  "inventaris",
  "keuangan",
  "pimpinan",
  "kepegawaian",
  "keamanan",
] as const;
export type BidangTelegram = (typeof TELEGRAM_BIDANG)[number];

export const TELEGRAM_KEJADIAN = [
  "pengajuan_baru",
  "pengajuan_putus",
  "stok_menipis",
  "pembayaran_harian",
  "kasbon_baru",
  "tutup_buku",
  "gaji_status",
  "buka_buku_pimpinan",
  "bk_kasus_baru",
  ...KEJADIAN_PENGINGAT,
  ...KEJADIAN_KEAMANAN,
] as const;
export type KejadianTelegram = (typeof TELEGRAM_KEJADIAN)[number];

/**
 * Grup tujuan setiap kejadian, ditetapkan di kode. Pengajuan baru ke Keuangan
 * karena merekalah yang meng-ACC; hasilnya ke Inventaris yang menunggu.
 */
export const BIDANG_KEJADIAN: Record<KejadianTelegram, BidangTelegram> = {
  pengajuan_baru: "keuangan",
  pengajuan_putus: "inventaris",
  stok_menipis: "inventaris",
  pembayaran_harian: "keuangan",
  kasbon_baru: "keuangan",
  tutup_buku: "keuangan",
  gaji_status: "pimpinan",
  buka_buku_pimpinan: "pimpinan",
  bk_kasus_baru: "pimpinan",
  kontrak_berakhir: "kepegawaian",
  percobaan_berakhir: "kepegawaian",
  kgb: "kepegawaian",
  pensiun: "kepegawaian",
  dokumen_kedaluwarsa: "kepegawaian",
  sp_berakhir: "kepegawaian",
  pengajuan_menunggu: "kepegawaian",
  jp_tanpa_penanganan: "kepegawaian",
  sk_pembagian_tugas: "kepegawaian",
  keamanan_canary: "keamanan",
  keamanan_brute_force: "keamanan",
  keamanan_login_superadmin: "keamanan",
  keamanan_ubah_akses: "keamanan",
  keamanan_perangkat: "keamanan",
  keamanan_db_lisensi: "keamanan",
};

export const LABEL_BIDANG: Record<BidangTelegram, string> = {
  inventaris: "Inventaris",
  keuangan: "Keuangan",
  pimpinan: "Pimpinan",
  kepegawaian: "Kepegawaian",
  keamanan: "Keamanan",
};

export const LABEL_KEJADIAN: Record<KejadianTelegram, string> = {
  pengajuan_baru: "Pengajuan pembelian baru",
  pengajuan_putus: "Pengajuan disetujui atau ditolak",
  stok_menipis: "Ringkasan stok di bawah minimum (sekali sehari)",
  pembayaran_harian: "Rekap pembayaran tagihan kemarin (sekali sehari)",
  kasbon_baru: "Pengajuan kasbon baru (tanpa nama karyawan)",
  tutup_buku: "Tutup buku, saldo berubah sesudah ditutup, dan buka kembali",
  gaji_status: "Status proses gaji (hanya jumlah pegawai dan total)",
  buka_buku_pimpinan: "Buku dibuka kembali",
  bk_kasus_baru: "Kasus Bimbingan Konseling baru dicatat (tanpa kronologi)",
  kontrak_berakhir: "Kontrak GTT/PTT berakhir (30 dan 7 hari sebelumnya)",
  percobaan_berakhir: "Masa percobaan berakhir (7 hari sebelumnya)",
  kgb: "Jadwal kenaikan gaji berkala (30 hari sebelumnya)",
  pensiun: "Pegawai memasuki usia pensiun (90 hari sebelumnya, hanya bulan)",
  dokumen_kedaluwarsa: "Dokumen pegawai kedaluwarsa (30 hari sebelumnya)",
  sp_berakhir: "Masa SP berakhir (tanpa tingkat dan isi SP)",
  pengajuan_menunggu:
    "Pengajuan pegawai belum diputus lebih dari 2 hari (sekali sehari)",
  jp_tanpa_penanganan: "JP hari ini tanpa penanganan (sekali sehari, 06.00)",
  sk_pembagian_tugas: "SK pembagian tugas, 7 hari sebelum semester mulai",
  ...LABEL_KEJADIAN_KEAMANAN,
};

/** Kunci `app_telegram_setting`. Cermin konstanta `KUNCI_*` di Rust. */
export const KUNCI_TOKEN = "bot_token";
export const KUNCI_AKTIF = "aktif";
export const KUNCI_AKTIF_SEJAK = "aktif_sejak";
export const kunciGrup = (bidang: BidangTelegram) => `grup:${bidang}`;
export const kunciKirim = (kejadian: KejadianTelegram) => `kirim:${kejadian}`;

/** Ringkasan stok dan rekap pembayaran dikirim mulai jam ini (WIB), sekali per tanggal. */
export const JAM_RINGKASAN_STOK = 7;
/** Ringkasan JP tanpa penanganan mulai jam ini (WIB), sebelum jam pertama. */
export const JAM_RINGKASAN_JP = 6;
export const MAKS_BARIS_STOK = 30;
/** Baris antrean per siklus; batas Telegram ±20 pesan/menit per grup. */
export const TELEGRAM_BATCH = 20;
export const TELEGRAM_RIWAYAT = 10;

export const TELEGRAM_UPSERT_SETTING_SQL =
  "INSERT INTO app_telegram_setting (kunci, nilai, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai, updated_at = excluded.updated_at;";

export const TELEGRAM_INSERT_ANTREAN_SQL =
  "INSERT OR IGNORE INTO notifikasi_telegram (id_notifikasi, kejadian, isi_pesan) VALUES (?, ?, ?);";

/**
 * Nilai pengajuan = jumlah `nilai_baris` (barang desimal menyimpan jumlah ×100).
 * Kejadian yang terjadi sebelum Telegram diaktifkan (`?` = `aktif_sejak`, UTC)
 * atau lebih dari 7 hari lalu tidak dikirim: grup tidak dibanjiri pesan basi.
 */
const NILAI_PENGAJUAN_SQL = `(SELECT COALESCE(SUM(CASE WHEN b.desimal = 1 THEN (b.jumlah * b.harga_satuan + 50) / 100 ELSE b.jumlah * b.harga_satuan END), 0) FROM inventory_pengajuan_baris b WHERE b.id_pengajuan = p.id_pengajuan)`;

export const TELEGRAM_SQL_PENGAJUAN_BARU = `SELECT p.id_pengajuan, p.nomor, p.keperluan, p.cara_bayar,
       COALESCE(o.nama_operator, p.diajukan_oleh) AS pengaju,
       (SELECT COUNT(*) FROM inventory_pengajuan_baris b WHERE b.id_pengajuan = p.id_pengajuan) AS jumlah_baris,
       ${NILAI_PENGAJUAN_SQL} AS total
FROM inventory_pengajuan p
LEFT JOIN master_operator o ON o.username = p.diajukan_oleh
WHERE p.created_at >= ? AND p.created_at >= datetime('now', '-7 days')
  AND p.disetujui_pada IS NULL AND p.ditolak_pada IS NULL AND p.dibatalkan_pada IS NULL
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'pgj-baru:' || p.id_pengajuan)
ORDER BY p.created_at
LIMIT 50;`;

/** `disetujui_pada`/`ditolak_pada` disimpan WIB, `aktif_sejak` UTC. */
export const TELEGRAM_SQL_PENGAJUAN_PUTUS = `SELECT p.id_pengajuan, p.nomor, p.keperluan,
       CASE WHEN p.disetujui_pada IS NOT NULL THEN 1 ELSE 0 END AS disetujui,
       COALESCE(o.nama_operator, p.disetujui_oleh, p.ditolak_oleh) AS pemutus,
       CASE WHEN p.disetujui_pada IS NOT NULL THEN p.catatan_persetujuan ELSE p.alasan_tolak END AS catatan,
       ${NILAI_PENGAJUAN_SQL} AS total
FROM inventory_pengajuan p
LEFT JOIN master_operator o ON o.username = COALESCE(p.disetujui_oleh, p.ditolak_oleh)
WHERE COALESCE(p.disetujui_pada, p.ditolak_pada) >= datetime(?, '+7 hours')
  AND COALESCE(p.disetujui_pada, p.ditolak_pada) >= datetime('now', '+7 hours', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'pgj-putus:' || p.id_pengajuan)
ORDER BY COALESCE(p.disetujui_pada, p.ditolak_pada)
LIMIT 50;`;

/** Aturan `stokMenipis`: minimum di atas nol dan stok kondisi Baik di bawahnya. */
export const TELEGRAM_SQL_STOK_MENIPIS = `SELECT kode_barang, nama_barang, satuan, desimal, stok_minimum, stok_baik FROM (
  SELECT b.kode_barang, b.nama_barang, b.satuan, b.desimal, b.stok_minimum,
         COALESCE((SELECT SUM(s.saldo) FROM inventory_saldo s WHERE s.id_barang = b.id_barang AND s.kondisi = 'Baik'), 0) AS stok_baik
  FROM inventory_barang b
  WHERE b.status_aktif = 1 AND b.dihapus_pada IS NULL AND b.stok_minimum > 0
) WHERE stok_baik < stok_minimum
ORDER BY nama_barang COLLATE NOCASE
-- batas: satu baris per barang aktif yang stoknya di bawah minimum
;`;

/**
 * Rekap pembayaran KEMARIN (`?` = tanggal kemarin WIB): saat dikirim pukul
 * 07.00 harinya sudah lengkap. Kuitansi yang dibatalkan tidak dihitung masuk.
 */
export const TELEGRAM_SQL_PEMBAYARAN = `SELECT p.metode, COUNT(*) AS jumlah, COALESCE(SUM(p.total), 0) AS total
FROM keu_pembayaran p
WHERE p.tanggal = ?
  AND NOT EXISTS (SELECT 1 FROM keu_pembayaran_batal b WHERE b.id_pembayaran = p.id_pembayaran)
GROUP BY p.metode
ORDER BY CASE p.metode WHEN 'Tunai' THEN 1 WHEN 'Transfer' THEN 2 ELSE 3 END
-- batas: agregat, paling banyak satu baris per metode
;`;

/** Kuitansi yang DIBATALKAN kemarin (WIB), berapa pun tanggal kuitansinya. */
export const TELEGRAM_SQL_PEMBAYARAN_BATAL = `SELECT COUNT(*) AS jumlah, COALESCE(SUM(p.total), 0) AS total
FROM keu_pembayaran_batal b
JOIN keu_pembayaran p ON p.id_pembayaran = b.id_pembayaran
WHERE date(b.created_at, '+7 hours') = ?
-- batas: agregat, selalu satu baris
;`;

/** Kasbon lahir `Diajukan`; yang sudah diputus sebelum terlihat tidak dikirim. */
export const TELEGRAM_SQL_KASBON_BARU = `SELECT k.id_pinjaman, k.pokok, k.cicilan, k.mulai_potong
FROM keu_pinjaman k
WHERE k.created_at >= ? AND k.created_at >= datetime('now', '-7 days')
  AND k.status = 'Diajukan'
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'kasbon:' || k.id_pinjaman)
ORDER BY k.created_at
LIMIT 50;`;

/** Tutup buku baru; `Menunggu` = bentrok dengan tutup buku perangkat lain. */
export const TELEGRAM_SQL_TUTUP_BUKU = `SELECT t.id_tutup, t.sampai_tanggal, t.status, COALESCE(o.nama_operator, t.dibuat_oleh) AS oleh
FROM keu_tutup_buku t
LEFT JOIN master_operator o ON o.username = t.dibuat_oleh
WHERE t.created_at >= ? AND t.created_at >= datetime('now', '-7 days')
  AND t.status IN ('Aktif', 'Menunggu')
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'tutup:' || t.id_tutup)
ORDER BY t.created_at
LIMIT 50;`;

/**
 * `dibuka_pada` disimpan WIB, `aktif_sejak` UTC. Parameter kedua = awalan id
 * (`AWALAN_BUKA` ke Keuangan, `AWALAN_BUKA_PIMPINAN` ke Pimpinan): satu
 * pembukaan menjadi dua pesan berbeda id.
 */
export const TELEGRAM_SQL_BUKA_BUKU = `SELECT t.id_tutup, t.sampai_tanggal, COALESCE(o.nama_operator, t.dibuka_oleh) AS oleh, t.alasan_buka
FROM keu_tutup_buku t
LEFT JOIN master_operator o ON o.username = t.dibuka_oleh
WHERE t.status = 'Dibuka'
  AND t.dibuka_pada >= datetime(?, '+7 hours') AND t.dibuka_pada >= datetime('now', '+7 hours', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = ? || t.id_tutup)
ORDER BY t.dibuka_pada
LIMIT 50;`;

/**
 * Perubahan status proses gaji dari `payroll_audit_logs` (satu baris = satu
 * pesan). Hanya angka agregat dari `payroll_runs`: rincian per pegawai tidak
 * pernah dibaca. Waktu log berformat ISO, jadi dinormalkan lewat `datetime()`.
 */
export const TELEGRAM_SQL_GAJI_STATUS = `SELECT a.id, a.new_status, a.notes, r.period_start, r.period_end,
       r.total_employees, r.total_net_payout,
       COALESCE(o.nama_operator, a.performed_by) AS oleh
FROM payroll_audit_logs a
JOIN payroll_runs r ON r.id = a.payroll_run_id
LEFT JOIN master_operator o ON o.username = a.performed_by
WHERE ((a.action = 'CREATE_RUN' AND a.new_status = 'DRAFT')
   OR (a.action = 'TRANSITION_STATUS' AND a.new_status IN ('SUBMITTED', 'REVIEWED', 'APPROVED', 'PAID', 'REJECTED')))
  AND datetime(a.created_at) >= datetime(?) AND datetime(a.created_at) >= datetime('now', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'gaji:' || a.id)
ORDER BY datetime(a.created_at), a.id
LIMIT 50;`;

/** Kasus BK baru dicatat. Kolom `kronologi` sengaja tidak pernah dibaca. */
export const TELEGRAM_SQL_BK_KASUS_BARU = `SELECT k.id_kasus, k.kategori, k.ringkasan, k.status,
       COALESCE(s.nama_lengkap, m.nama, k.id_siswa) AS nama_siswa,
       COALESCE(r.nama_rombel, m.divisi, '') AS nama_rombel,
       COALESCE(o.nama_operator, k.dibuat_oleh) AS oleh
FROM bk_kasus k
LEFT JOIN siswa_data s ON s.id_siswa = k.id_siswa
LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
LEFT JOIN master_data m ON m.id_unik = k.id_siswa
LEFT JOIN master_operator o ON o.username = k.dibuat_oleh
WHERE k.created_at >= ? AND k.created_at >= datetime('now', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM notifikasi_telegram n WHERE n.id_notifikasi = 'bk-kasus:' || k.id_kasus)
ORDER BY k.created_at, k.id_kasus
LIMIT 50;`;

export const TELEGRAM_SQL_JAM_WIB =
  "SELECT date('now', '+7 hours') AS tanggal, date('now', '+7 hours', '-1 day') AS kemarin, CAST(strftime('%H', 'now', '+7 hours') AS INTEGER) AS jam;";

export function idPengajuanBaru(idPengajuan: string) {
  return `pgj-baru:${idPengajuan}`;
}
export function idPengajuanPutus(idPengajuan: string) {
  return `pgj-putus:${idPengajuan}`;
}
export function idStokMenipis(tanggal: string) {
  return `stok:${tanggal}`;
}
export function idRekapPembayaran(tanggal: string) {
  return `bayar:${tanggal}`;
}
export function idKasbonBaru(idPinjaman: string) {
  return `kasbon:${idPinjaman}`;
}
export function idTutupBuku(idTutup: string) {
  return `tutup:${idTutup}`;
}
export function idTutupBerubah(idTutup: string) {
  return `tutup-berubah:${idTutup}`;
}
export const AWALAN_BUKA = "buka:";
export const AWALAN_BUKA_PIMPINAN = "buka-pimpinan:";
export function idGajiStatus(idLog: string) {
  return `gaji:${idLog}`;
}
export function idBkKasusBaru(idKasus: string) {
  return `bk-kasus:${idKasus}`;
}

/** Cermin `token_bot_valid`: `<id bot>:<rahasia>` dari BotFather. */
export function tokenBotValid(token: string): boolean {
  return /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token);
}

/**
 * Cermin `normalisasi_chat_id`. String kosong = grup belum diatur;
 * `null` = isinya bukan id chat Telegram.
 */
export function normalisasiChatId(raw: string): string | null {
  const nilai = raw.trim();
  if (nilai === "") return "";
  return /^-?\d{1,20}$/.test(nilai) ? nilai : null;
}

/**
 * Token bot ada di URL API Telegram, jadi pesan galat jaringan bisa memuatnya.
 * Cermin `samarkan_token`: setiap kemunculannya diganti sebelum disimpan atau
 * ditampilkan.
 */
export function samarkanToken(teks: string, token: string): string {
  return token === "" ? teks : teks.split(token).join("***");
}

/** Cermin `potong`: dihitung per karakter, bukan byte. */
export function potong(teks: string, maks: number): string {
  const karakter = Array.from(teks.trim());
  return karakter.length <= maks
    ? karakter.join("")
    : `${karakter.slice(0, maks - 1).join("")}…`;
}

export interface IsiPengajuanBaru {
  nomor: string;
  keperluan: string;
  total: number;
  jumlahBaris: number;
  pengaju: string;
  caraBayar: string;
}

/** Cermin `pesan_pengajuan_baru`. */
export function pesanPengajuanBaru(isi: IsiPengajuanBaru): string {
  const baris = [
    `📦 Pengajuan pembelian baru: ${isi.nomor}`,
    `Keperluan: ${potong(isi.keperluan, 200)}`,
    `Total: ${formatRupiah(isi.total)} (${isi.jumlahBaris} barang)`,
  ];
  if (isi.caraBayar === "Cicilan") baris.push("Cara bayar: Cicilan");
  baris.push(`Diajukan oleh: ${isi.pengaju}`, "Menunggu ACC di aplikasi.");
  return baris.join("\n");
}

export interface IsiPengajuanPutus {
  nomor: string;
  keperluan: string;
  total: number;
  disetujui: boolean;
  pemutus: string;
  catatan: string;
}

/** Cermin `pesan_pengajuan_putus`. */
export function pesanPengajuanPutus(isi: IsiPengajuanPutus): string {
  const baris = [
    isi.disetujui
      ? `✅ Pengajuan ${isi.nomor} disetujui`
      : `❌ Pengajuan ${isi.nomor} ditolak`,
    `Keperluan: ${potong(isi.keperluan, 200)}`,
    `Total: ${formatRupiah(isi.total)}`,
    `${isi.disetujui ? "Disetujui" : "Ditolak"} oleh: ${isi.pemutus}`,
  ];
  if (isi.catatan.trim() !== "") {
    baris.push(
      `${isi.disetujui ? "Catatan" : "Alasan"}: ${potong(isi.catatan, 300)}`,
    );
  }
  return baris.join("\n");
}

export interface BarisStokMenipis {
  kode: string;
  nama: string;
  satuan: string;
  desimal: boolean;
  stok: number;
  minimum: number;
}

/** Cermin `pesan_stok_menipis`. Daftar kosong tidak menghasilkan pesan. */
export function pesanStokMenipis(daftar: BarisStokMenipis[]): string | null {
  if (daftar.length === 0) return null;
  const baris = [`⚠️ ${daftar.length} barang di bawah stok minimum`];
  for (const item of daftar.slice(0, MAKS_BARIS_STOK)) {
    baris.push(
      `• ${potong(item.nama, 60)} (${item.kode}): ${formatJumlah(item.stok, item.desimal)} dari minimum ${formatJumlah(item.minimum, item.desimal)} ${item.satuan}`,
    );
  }
  if (daftar.length > MAKS_BARIS_STOK) {
    baris.push(`dan ${daftar.length - MAKS_BARIS_STOK} barang lainnya.`);
  }
  return baris.join("\n");
}

export interface RekapMetode {
  metode: string;
  jumlah: number;
  total: number;
}

/**
 * Cermin `pesan_rekap_pembayaran`. Tanpa pembayaran maupun pembatalan tidak
 * ada pesan.
 */
export function pesanRekapPembayaran(
  tanggal: string,
  metode: RekapMetode[],
  batal: { jumlah: number; total: number },
): string | null {
  if (metode.length === 0 && batal.jumlah === 0) return null;
  const jumlah = metode.reduce((sum, item) => sum + item.jumlah, 0);
  const total = metode.reduce((sum, item) => sum + item.total, 0);
  const baris = [
    `🧾 Rekap pembayaran ${tanggalTampil(tanggal)}`,
    `Masuk: ${jumlah} kuitansi, ${formatRupiah(total)}`,
    ...metode.map(
      (item) =>
        `• ${item.metode}: ${item.jumlah} kuitansi, ${formatRupiah(item.total)}`,
    ),
  ];
  if (batal.jumlah > 0) {
    baris.push(
      `Dibatalkan: ${batal.jumlah} kuitansi, ${formatRupiah(batal.total)}`,
    );
  }
  return baris.join("\n");
}

/** Cermin `pesan_kasbon_baru`. Sengaja tanpa nama karyawan maupun pengaju. */
export function pesanKasbonBaru(
  pokok: number,
  cicilan: number,
  mulaiPotong: string,
): string {
  return [
    "💰 Pengajuan kasbon baru",
    `Pokok: ${formatRupiah(pokok)}`,
    `Cicilan: ${formatRupiah(cicilan)} per bulan, mulai potong gaji ${labelPeriode(mulaiPotong)}`,
    "Menunggu keputusan di aplikasi.",
  ].join("\n");
}

/** Cermin `pesan_tutup_buku`. */
export function pesanTutupBuku(
  sampaiTanggal: string,
  oleh: string,
  menunggu: boolean,
): string {
  const baris = [
    `🔒 Buku ditutup sampai ${tanggalTampil(sampaiTanggal)}`,
    `Oleh: ${oleh}`,
  ];
  if (menunggu) {
    baris.push(
      "Bentrok dengan tutup buku lain, menunggu keputusan di aplikasi.",
    );
  }
  return baris.join("\n");
}

/** Cermin `pesan_tutup_berubah`. */
export function pesanTutupBerubah(sampaiTanggal: string, oleh: string): string {
  return [
    `⚠️ Saldo berubah sesudah tutup buku sampai ${tanggalTampil(sampaiTanggal)}`,
    `Ditutup oleh: ${oleh}`,
    "Ada transaksi baru di periode yang sudah ditutup. Tinjau di Keuangan, tab Tutup Buku.",
  ].join("\n");
}

/**
 * Tutup buku berlaku yang saldonya berubah sejak ditutup (`perlu_ditinjau`
 * dari `status`), sebagai pasangan [id antrean, isi]. Satu pesan per tutup
 * buku: menutup ulang membuat baris tutup buku baru, jadi id baru.
 * Cermin `antrean_tutup_berubah`.
 */
export function antreanTutupBerubah(
  riwayat: ReadonlyArray<{
    id_tutup: string;
    status: string;
    sampai_tanggal: string;
    dibuat_oleh: string;
    perlu_ditinjau?: boolean;
  }>,
): Array<[string, string]> {
  return riwayat
    .filter(
      (baris) => baris.status === "Aktif" && baris.perlu_ditinjau === true,
    )
    .map((baris) => [
      idTutupBerubah(baris.id_tutup),
      pesanTutupBerubah(baris.sampai_tanggal, baris.dibuat_oleh),
    ]);
}

/** Cermin `pesan_buka_buku`. */
export function pesanBukaBuku(
  sampaiTanggal: string,
  oleh: string,
  alasan: string,
): string {
  const baris = [
    `🔓 Buku dibuka kembali (tutup sampai ${tanggalTampil(sampaiTanggal)})`,
    `Oleh: ${oleh}`,
  ];
  if (alasan.trim() !== "") baris.push(`Alasan: ${potong(alasan, 300)}`);
  return baris.join("\n");
}

/**
 * Di bawah angka ini total bersih praktis sama dengan gaji perorangan, jadi
 * pesan hanya menyebut jumlah pegawai. Cermin `MIN_PEGAWAI_NOMINAL_GAJI`.
 */
export const MIN_PEGAWAI_NOMINAL_GAJI = 3;

const FRASA_STATUS_GAJI: Record<string, string> = {
  DRAFT: "dibuat (draft)",
  SUBMITTED: "diajukan untuk review",
  REVIEWED: "menunggu persetujuan",
  APPROVED: "disetujui",
  PAID: "sudah dibayar",
  REJECTED: "ditolak",
};

export interface IsiGajiStatus {
  status: string;
  periodeAwal: string;
  periodeAkhir: string;
  pegawai: number;
  totalBersih: number;
  oleh: string;
  catatan: string;
}

/**
 * Cermin `pesan_gaji_status`. Status di luar daftar tidak menghasilkan pesan.
 * Hanya jumlah pegawai dan total bersih (total disembunyikan bila pegawainya
 * kurang dari `MIN_PEGAWAI_NOMINAL_GAJI`): tanpa nama, slip, potongan, kasbon.
 */
export function pesanGajiStatus(isi: IsiGajiStatus): string | null {
  const frasa = FRASA_STATUS_GAJI[isi.status];
  if (!frasa) return null;
  const baris = [
    `💼 Proses gaji ${tanggalTampil(isi.periodeAwal)}–${tanggalTampil(isi.periodeAkhir)} ${frasa}`,
    isi.pegawai < MIN_PEGAWAI_NOMINAL_GAJI
      ? `${isi.pegawai} pegawai`
      : `${isi.pegawai} pegawai · total bersih ${formatRupiah(isi.totalBersih)}`,
    `Oleh: ${isi.oleh}`,
  ];
  const catatanBersih = isi.catatan.trim();
  if (catatanBersih !== "") {
    if (isi.status === "REJECTED") {
      baris.push(`Alasan: ${potong(catatanBersih, 300)}`);
    } else if (
      !(isi.status === "DRAFT" && catatanBersih === "Batch payroll dibuat.")
    ) {
      baris.push(`Catatan: ${potong(catatanBersih, 300)}`);
    }
  }
  return baris.join("\n");
}

export interface IsiBkKasusBaru {
  kategori: string;
  namaSiswa: string;
  namaRombel: string;
  ringkasan: string;
  status: string;
  oleh: string;
}

const LABEL_KATEGORI_BK: Record<string, string> = {
  kedisiplinan: "Kedisiplinan",
  akademik: "Akademik",
  kehadiran: "Kehadiran",
  sosial: "Sosial",
};

/**
 * Cermin `pesan_bk_kasus_baru`. Hanya ringkasan metadata tanpa kronologi
 * ataupun catatan konseling rahasia.
 */
export function pesanBkKasusBaru(isi: IsiBkKasusBaru): string {
  const kat = isi.kategori.trim().toLowerCase();
  const labelKategori = LABEL_KATEGORI_BK[kat] ?? atauStrip(isi.kategori);
  const rombel = isi.namaRombel.trim();
  const baris = [
    `🛡️ Kasus BK baru (${labelKategori})`,
    `Siswa: ${potong(atauStrip(isi.namaSiswa), 120)}${rombel ? ` (${potong(rombel, 60)})` : ""}`,
  ];
  const ringkasan = isi.ringkasan.trim();
  if (ringkasan !== "") {
    baris.push(`Ringkasan: ${potong(ringkasan, 200)}`);
  }
  baris.push(
    `Status: ${atauStrip(isi.status)} · Dicatat oleh: ${potong(atauStrip(isi.oleh), 80)}`,
    "Buka menu Bimbingan Konseling di aplikasi untuk rincian lengkap.",
  );
  return baris.join("\n");
}

// Kepegawaian (HRIS Fase 6, `prd-hris/fase-6.md` §24.2). Isi dari
// `ItemPengingat` (`muatPengingat`); tidak pernah NIK, gaji, alasan atau jenis
// pengajuan, tingkat atau isi SP, atau tanggal lahir.

const atauStrip = (teks: string) => (teks.trim() === "" ? "-" : teks.trim());
const urutTeks = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Cermin `baris_orang`: `nama — jabatan — unit`, kosong = `-`. */
export function barisOrang(
  item: Pick<ItemPengingat, "nama" | "jabatan" | "unit">,
): string {
  return potong(
    `${atauStrip(item.nama)} — ${atauStrip(item.jabatan)} — ${atauStrip(item.unit)}`,
    200,
  );
}

function kapan(tanggal: string, sisa: number): string {
  return `${tanggalTampil(tanggal)} (${sisa === 0 ? "hari ini" : `${sisa} hari lagi`})`;
}

/** Paling banyak `MAKS_BARIS_STOK` baris, sisanya "dan N lainnya.". */
function daftarTerbatas(baris: string[]): string[] {
  return baris.length > MAKS_BARIS_STOK
    ? [
        ...baris.slice(0, MAKS_BARIS_STOK),
        `dan ${baris.length - MAKS_BARIS_STOK} lainnya.`,
      ]
    : baris;
}

/** Cermin `pesan_kontrak_berakhir`. */
export function pesanKontrakBerakhir(item: ItemPengingat): string {
  return `📄 Kontrak berakhir ${kapan(item.tanggal, item.sisa)}\n${barisOrang(item)}`;
}

/** Cermin `pesan_percobaan_berakhir`. */
export function pesanPercobaanBerakhir(item: ItemPengingat): string {
  return `⏳ Masa percobaan berakhir ${kapan(item.tanggal, item.sisa)}\n${barisOrang(item)}`;
}

/** Cermin `pesan_kgb`. */
export function pesanKgb(item: ItemPengingat): string {
  return `📈 Kenaikan gaji berkala jatuh tempo ${kapan(item.tanggal, item.sisa)}\n${barisOrang(item)}`;
}

/** Cermin `pesan_pensiun`: hanya bulan dan tahun, tanggalnya membuka tanggal lahir. */
export function pesanPensiun(item: ItemPengingat): string {
  return `🎓 Memasuki usia pensiun ${labelPeriode(item.tanggal.slice(0, 7))}\n${barisOrang(item)}`;
}

/** Cermin `pesan_dokumen_kedaluwarsa`. `keterangan` = nama jenis dokumen. */
export function pesanDokumenKedaluwarsa(item: ItemPengingat): string {
  return `🪪 Dokumen ${potong(item.keterangan, 60)} kedaluwarsa ${kapan(item.tanggal, item.sisa)}\n${barisOrang(item)}`;
}

/** Cermin `pesan_sp_berakhir`: tanpa tingkat dan isi SP. */
export function pesanSpBerakhir(item: ItemPengingat): string {
  return `📋 Masa SP berakhir: ${barisOrang(item)}`;
}

/** Cermin `pesan_pengajuan_menunggu`: tanpa jenis dan alasan pengajuan. */
export function pesanPengajuanMenunggu(
  items: readonly ItemPengingat[],
): string | null {
  if (items.length === 0) return null;
  return [
    `🕒 ${items.length} pengajuan pegawai belum diputus lebih dari 2 hari`,
    ...daftarTerbatas(
      items.map((item) => `• ${barisOrang(item)} (${-item.sisa} hari)`),
    ),
  ].join("\n");
}

/**
 * Cermin `pesan_jp_tanpa_penanganan`: satu baris per unit rombel (urut nama
 * unit) berisi jumlah JP dan guru yang izin.
 */
export function pesanJpTanpaPenanganan(
  items: readonly ItemPengingat[],
  hariIni: string,
): string | null {
  if (items.length === 0) return null;
  const perUnit = new Map<string, { jp: number; guru: string[] }>();
  for (const item of items) {
    const unit = atauStrip(item.unit);
    const isi = perUnit.get(unit) ?? { jp: 0, guru: [] };
    const guru = `${atauStrip(item.nama)} — ${atauStrip(item.jabatan)}`;
    isi.jp++;
    if (!isi.guru.includes(guru)) isi.guru.push(guru);
    perUnit.set(unit, isi);
  }
  return [
    `🚪 ${items.length} JP hari ini (${tanggalTampil(hariIni)}) belum ada penanganan`,
    ...daftarTerbatas(
      [...perUnit]
        .sort(([a], [b]) => urutTeks(a, b))
        .map(([unit, isi]) =>
          potong(`• ${unit}: ${isi.jp} JP, ${isi.guru.join("; ")}`, 300),
        ),
    ),
  ].join("\n");
}

/**
 * Cermin `pesan_sk_pembagian_tugas`: semua item satu semester, satu per unit
 * yang punya rombel aktif.
 */
export function pesanSkPembagianTugas(
  items: readonly ItemPengingat[],
): string | null {
  const pertama = items[0];
  if (!pertama) return null;
  const unit = [
    ...new Set(items.map((item) => item.unit.trim()).filter((u) => u !== "")),
  ].sort(urutTeks);
  const baris = [
    `🗂️ Semester ${pertama.keterangan} mulai ${kapan(pertama.tanggal, pertama.sisa)}`,
    "Siapkan SK pembagian tugas mengajar.",
  ];
  if (unit.length > 0) baris.push(`Unit: ${unit.join(", ")}`);
  return baris.join("\n");
}

export interface AntreanTelegram {
  id: string;
  kejadian: KejadianTelegram;
  isi: string;
}

const RINGKASAN_KEPEGAWAIAN: readonly string[] = [
  "pengajuan_menunggu",
  "jp_tanpa_penanganan",
  "sk_pembagian_tugas",
];

/**
 * Cermin `antrean_kepegawaian`: baris antrean dari item pengingat. Item
 * berkunci kosong (hanya untuk kartu) dan kejadian yang tidak `siap`
 * dilewati; JP dicatat mulai `JAM_RINGKASAN_JP`, lainnya mulai
 * `JAM_RINGKASAN_STOK`. Pengingat berjendela satu pesan per orang;
 * pengajuan, JP, dan SK satu ringkasan per kunci. Id = kunci, jadi
 * `INSERT OR IGNORE` tidak pernah menggandakan.
 */
export function antreanKepegawaian(
  items: readonly ItemPengingat[],
  hariIni: string,
  jam: number,
  siap: (kejadian: KejadianTelegram) => boolean,
): AntreanTelegram[] {
  const hasil: AntreanTelegram[] = [];
  const kelompok = new Map<string, ItemPengingat[]>();
  for (const item of items) {
    if (item.kunci === "" || !siap(item.kejadian)) continue;
    const mulai =
      item.kejadian === "jp_tanpa_penanganan"
        ? JAM_RINGKASAN_JP
        : JAM_RINGKASAN_STOK;
    if (jam < mulai) continue;
    if (RINGKASAN_KEPEGAWAIAN.includes(item.kejadian)) {
      kelompok.set(item.kunci, [...(kelompok.get(item.kunci) ?? []), item]);
      continue;
    }
    const pesan =
      item.kejadian === "kontrak_berakhir"
        ? pesanKontrakBerakhir
        : item.kejadian === "percobaan_berakhir"
          ? pesanPercobaanBerakhir
          : item.kejadian === "kgb"
            ? pesanKgb
            : item.kejadian === "pensiun"
              ? pesanPensiun
              : item.kejadian === "dokumen_kedaluwarsa"
                ? pesanDokumenKedaluwarsa
                : pesanSpBerakhir;
    hasil.push({ id: item.kunci, kejadian: item.kejadian, isi: pesan(item) });
  }
  for (const [kunci, daftar] of kelompok) {
    const kejadian = daftar[0]?.kejadian;
    if (!kejadian) continue;
    const isi =
      kejadian === "pengajuan_menunggu"
        ? pesanPengajuanMenunggu(daftar)
        : kejadian === "jp_tanpa_penanganan"
          ? pesanJpTanpaPenanganan(daftar, hariIni)
          : pesanSkPembagianTugas(daftar);
    if (isi !== null) hasil.push({ id: kunci, kejadian, isi });
  }
  return hasil;
}

export interface PermintaanTelegram {
  url: string;
  body: Record<string, unknown>;
}

/** Cermin `permintaan_kirim`. Teks polos, tanpa `parse_mode`: tanpa escape. */
export function permintaanKirim(
  token: string,
  chatId: string,
  teks: string,
): PermintaanTelegram {
  return {
    url: `https://api.telegram.org/bot${token}/sendMessage`,
    body: { chat_id: chatId, text: teks, disable_web_page_preview: true },
  };
}

/**
 * Cermin `galat_telegram`: `null` bila Telegram menjawab `ok: true`, selain
 * itu penjelasan dari Telegram atau kode HTTP-nya.
 */
export function galatTelegram(status: number, badan: string): string | null {
  let data: unknown = null;
  try {
    data = JSON.parse(badan);
  } catch {
    data = null;
  }
  const objek =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  if (status >= 200 && status < 300 && objek.ok === true) return null;
  const penjelasan =
    typeof objek.description === "string" && objek.description !== ""
      ? objek.description
      : `HTTP ${status}`;
  return `Telegram: ${penjelasan}`;
}

export interface GrupTelegram {
  id: string;
  judul: string;
}

/**
 * Cermin `grup_dari_updates`: grup yang terlihat bot dari `getUpdates`, urut
 * kemunculan pertama, judul terakhir. Grup tempat bot sudah dikeluarkan dibuang.
 */
export function grupDariUpdates(respons: unknown): GrupTelegram[] {
  const daftar = new Map<string, string>();
  const hasil =
    respons && typeof respons === "object"
      ? (respons as Record<string, unknown>).result
      : null;
  if (!Array.isArray(hasil)) return [];
  for (const update of hasil) {
    if (!update || typeof update !== "object") continue;
    for (const jenis of [
      "message",
      "edited_message",
      "my_chat_member",
      "chat_member",
    ]) {
      const isi = (update as Record<string, unknown>)[jenis];
      if (!isi || typeof isi !== "object") continue;
      const chat = (isi as Record<string, unknown>).chat as
        | Record<string, unknown>
        | undefined;
      if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) {
        continue;
      }
      if (typeof chat.id !== "number" || !Number.isInteger(chat.id)) continue;
      const id = String(chat.id);
      const anggotaBaru = (isi as Record<string, unknown>).new_chat_member as
        | Record<string, unknown>
        | undefined;
      if (
        jenis === "my_chat_member" &&
        (anggotaBaru?.status === "left" || anggotaBaru?.status === "kicked")
      ) {
        daftar.delete(id);
        continue;
      }
      daftar.set(id, typeof chat.title === "string" ? chat.title : id);
    }
  }
  return [...daftar].map(([id, judul]) => ({ id, judul }));
}

export interface RiwayatTelegram {
  id: string;
  kejadian: string;
  status: string;
  galat: string;
  dibuat: string;
  terkirim: string;
}

/** Bentuk yang dikembalikan `get_telegram_config` / `getTelegramConfig`. */
export interface TelegramConfig {
  aktif: boolean;
  tokenTersimpan: boolean;
  tokenAkhir: string;
  grup: Record<BidangTelegram, string>;
  kirim: Record<KejadianTelegram, boolean>;
  riwayat: RiwayatTelegram[];
}

/** `botToken` kosong = pakai token yang tersimpan. */
export interface TelegramConfigDraft {
  aktif: boolean;
  botToken: string;
  grup: Record<BidangTelegram, string>;
  kirim: Record<KejadianTelegram, boolean>;
}

export interface TelegramDrainResult {
  sukses: boolean;
  diproses: number;
  terkirim: number;
  gagal: number;
  dibatalkan: number;
  pesan: string;
}
