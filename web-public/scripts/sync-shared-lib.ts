import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Salin modul bersama dari `web-desktop` ke `web-public`.
 *
 * `web-desktop` adalah sumber kanonik, sama seperti untuk `mobile`. Berkas
 * hasil salinan JANGAN disunting di sini — perubahannya akan tertimpa diam-diam
 * pada sinkronisasi berikutnya. Sunting aslinya, lalu jalankan skrip ini.
 *
 * YANG DISALIN — hanya aturan yang WAJIB sama di kedua sisi, bukan kenyamanan.
 * Masing-masing menjaga sesuatu yang akan rusak tanpa suara bila berbeda:
 *
 *   validations/database-endpoint.ts  Aturan transport alamat database. Situs
 *                                     publik menunjuk database yang sama dengan
 *                                     aplikasi Desktop; satu deployment tidak
 *                                     boleh diam-diam lebih longgar daripada
 *                                     yang lain.
 *   server/database-config.ts         Cara alamat itu dibaca dari environment,
 *                                     termasuk penolakan `local_file` di sisi
 *                                     server.
 *   auth/request-origin.ts            Penilaian asal permintaan. Situs publik
 *                                     memakai penilaian yang SAMA PERSIS dengan
 *                                     panel admin; satu sisi yang lebih longgar
 *                                     berarti satu sisi yang bisa ditembus.
 *   operators/contact.ts              Normalisasi nomor `+62…`. Nomor wali yang
 *                                     masuk lewat formulir PMB harus berbentuk
 *                                     sama dengan nomor yang sudah tersimpan di
 *                                     `siswa_data`, atau pencocokan OTP-nya
 *                                     tidak akan pernah cocok.
 *   services/wa-provider.ts           Kontrak gateway WhatsApp: cara membaca
 *                                     konfigurasinya dari `app_wa_config` dan
 *                                     cara memanggil providernya. Satu
 *                                     implementasi, dua pemakai — aturan yang
 *                                     ditulis dua kali akan salah di salah
 *                                     satunya, dan yang membayar tagihan pesan
 *                                     gagal adalah sekolah.
 *
 * YANG SENGAJA TIDAK DISALIN, dan harus tetap begitu:
 *
 *   db-schema.ts / db-migrations.ts   Menyalinnya berarti web-public menjadi
 *                                     jalur provisioning KETIGA. Lihat
 *                                     `src/lib/server/db.ts` untuk alasan
 *                                     lengkapnya. Situs publik memeriksa skema,
 *                                     tidak pernah membuatnya.
 *   components/                       Situs publik punya bahasa visual sendiri;
 *                                     komponen panel admin dibangun untuk layar
 *                                     operator, bukan untuk calon siswa.
 *   server/http/request-security.ts   Mengimpor `auth/permission-assertion`,
 *                                     yang menarik seluruh pohon RBAC
 *                                     (`auth/access`, `rbac/catalog`,
 *                                     `OperatorUser`) ke dalam situs yang tidak
 *                                     punya satu pun operator maupun role. Yang
 *                                     dibagi adalah ATURAN-nya —
 *                                     `isSameOriginRequest` di atas — sementara
 *                                     pembungkus yang melempar ditulis lokal.
 *   security/totp.ts                  Sempat direncanakan untuk hash OTP wali,
 *                                     tetapi tidak diperlukan: OTP di sini
 *                                     enam digit acak yang di-hash SHA-256
 *                                     lewat WebCrypto, bukan kode berbasis
 *                                     waktu. Menyalin modul TOTP hanya untuk
 *                                     satu fungsi hash akan membawa seluruh
 *                                     aritmetika HOTP/RFC 6238 yang tidak punya
 *                                     pemanggil di sini.
 */
const filesToCopy = [
  "lib/constants/privacy-policy.ts",
  "lib/validations/database-endpoint.ts",
  "lib/validations/database-endpoint.test.ts",
  "lib/server/database-config.ts",
  "lib/server/database-config.test.ts",
  "lib/auth/request-origin.ts",
  "lib/operators/contact.ts",
  "lib/operators/contact.test.ts",
  "lib/services/wa-provider.ts",
  // Pemeriksa URL gateway WA kustom (T-45), dipakai `wa-provider.ts`.
  "lib/validations/gateway-wa.ts",
  "lib/validations/gateway-wa.test.ts",
  // Isian DAPODIK formulir PMB: validator yang dipakai formulir situs publik
  // wajib sama dengan yang dibaca tampilan dan ekspor panel admin.
  "lib/validations/pmb-dapodik.ts",
  "lib/validations/pmb-dapodik.test.ts",
  // Keadaan bayar PMB (v52): ekspresi SQL kuota dan keadaan bayar wajib sama
  // dengan yang dipakai panel admin.
  "lib/validations/pmb-pembayaran.ts",
  "lib/validations/pmb-pembayaran.test.ts",
  // Pemeriksa lisensi. Situs publik melayani database yang sama dengan
  // aplikasi admin, jadi ia wajib menilai lisensi yang sama dengan aturan yang
  // sama persis. Tesnya TIDAK ikut disalin: ia membangun skema lewat
  // `initDatabaseSchema`, yang sengaja tidak ada di workspace ini.
  "lib/license/types.ts",
  "lib/server/license.ts",
  // Berkas pendaftar (v59): batas, jenis, tanda tangan berkas, dan pemadat
  // foto wajib sama dengan unggahan admin di /pmb dan /siswa.
  "lib/validations/berkas-sekolah.ts",
  "lib/validations/berkas-sekolah.test.ts",
  "lib/validations/berkas-sekolah.vektor.json",
  "lib/client/image-optimizer.ts",
  "lib/client/siapkan-berkas.ts",
  // Autentikasi portal guru & siswa: verifikasi PBKDF2, TOTP RFC 6238, dan cakupan guru.
  "lib/auth/password.ts",
  "lib/security/totp.ts",
  "lib/validations/cakupan-guru.ts",
  // Bank soal & mesin hitung skor murni (Fase 3+).
  "lib/validations/ujian-bank-soal.ts",
  "lib/validations/ujian-bank-soal.test.ts",
  // Pelaksanaan ujian, jadwal, remedial, kunci semester, & jenis nilai bawaan (Fase 4+).
  "lib/validations/jenis-nilai-bawaan.json",
  "lib/validations/kunci-nilai.ts",
  "lib/validations/kunci-nilai.test.ts",
  "lib/validations/ujian-pelaksanaan.ts",
  "lib/validations/ujian-pelaksanaan.test.ts",
  // Utilitas penulis Excel tanpa dependensi (Fase 5: ekspor statistik & analisis butir).
  "lib/client/xlsx-writer.ts",
  // Modul Rapor Bersama (Fase 3D: arsip & cetak PDF identik di Portal Wali & Siswa).
  "lib/validations/akun-bawaan.json",
  "lib/validations/accounting.ts",
  "lib/validations/jenjang.ts",
  "lib/rapor/rapor-bundle.ts",
  "lib/rapor/rapor-pdf.ts",
];

const desktopSrc = join(import.meta.dir, "../../web-desktop/src");
const publicSrc = join(import.meta.dir, "../src");

let copied = 0;
const missing: string[] = [];

for (const file of filesToCopy) {
  const source = join(desktopSrc, file);
  const destination = join(publicSrc, file);

  if (!existsSync(source)) {
    missing.push(file);
    continue;
  }

  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination);
  console.log(`Disalin  ${file}`);
  copied++;
}

if (missing.length > 0) {
  // Berkas yang hilang berarti aslinya dipindah atau dihapus di web-desktop.
  // Membiarkannya lewat akan meninggalkan salinan basi di sini yang tampak
  // seperti kode hidup, jadi ini dijadikan kegagalan yang keras.
  console.error("\nBerkas sumber tidak ditemukan di web-desktop:");
  for (const file of missing) console.error(`  - ${file}`);
  console.error(
    "\nPerbarui `filesToCopy` di skrip ini, atau kembalikan berkasnya.",
  );
  process.exit(1);
}

console.log(`\n${copied} berkas tersinkronisasi dari web-desktop.`);
