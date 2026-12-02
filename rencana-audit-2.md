# Rencana Audit Gelombang 2 — Kode, Fitur, Bug & Keamanan per Klaster

Disusun: 2026-12-02. Dokumen ini **induk orkestrasi** Audit Gelombang 2. Tidak ada kode aplikasi yang diubah oleh dokumen ini.
Aturan emas hemat konteks: **satu sesi cukup membaca berkas ini + satu berkas `rencana-audit-2/klaster-N-*.md` + `rencana-audit-2/temuan.md`.**

## 1. Masalah, tujuan & cakupan

Aplikasi mencakup 4 target (`web-desktop` Web Next.js, Desktop Tauri/Rust, `mobile` Android Tauri/Rust, dan `web-public` portal publik) dengan 468+ command Desktop, 473+ command Mobile, 405+ route API Web, 9 route publik, dan 241+ fungsi gateway.

Audit Gelombang 1 ([prd-audit-keamanan.md](prd-audit-keamanan.md)) berfokus pada keamanan & anti-kecurangan inti (`T-01` s.d. `T-64`). **Audit Gelombang 2** memperluas pemeriksaan ke seluruh modul dan sambungan antarmodul pada **4 dimensi**:

1. **Keamanan & RBAC:** celah autentikasi, otorisasi/IDOR, pemisahan tugas (*self-approval*/pembatalan sendiri), injeksi, SSRF, kebocoran data sensitif, dan paritas izin TS ↔ Rust.
2. **Bug Logika & Edge Case:** timezone WIB (`+7 hours`) vs UTC, pembulatan/integer uang, shift lintas hari/multi-sesi, *race condition*, validasi input, dan alur bolak-balik (export → sunting → import).
3. **Integritas Sync & Lintas Platform:** paritas 4 lapis skema, potensi *outbox jam* (Rust vs Zod `.strict()`), *zombie resurrection*, casing IPC Tauri (`camelCase`), siklus kamera/SAF Android, dan guard halaman Web vs Mobile static export.
4. **Kelengkapan & Konsistensi Fitur:** alur bisnis terputus, pesan galat menyesatkan/hilang, perbedaan perilaku Web vs Desktop vs Mobile, dan regresi antarmodul.

## 2. Hubungan dengan Audit Gelombang 1 (Baseline)

- Register baseline: [prd-audit-keamanan/temuan.md](prd-audit-keamanan/temuan.md) (`T-01` s.d. `T-64`).
- Keputusan yang sudah berstatus **`Diterima`** di register Audit 1 **tidak boleh ditawarkan ulang**, kecuali ditemukan celah baru atau perubahan kondisi nyata.
- Temuan yang sudah **`Diperbaiki`** tidak perlu diaudit ulang dari nol—cukup dicek apakah perubahan terbaru memicu regresi.
- Sisa terbuka Audit 1 (**T-10** paritas izin 3 command pra-sesi, **T-11** 13 kandidat `BEDA` + 35 konstanta izin Rust ↔ TS) diselesaikan di **Klaster 0**.
- Seluruh temuan baru Audit 2 dicatat di [rencana-audit-2/temuan.md](rencana-audit-2/temuan.md) dengan ID **`A2-01`**, **`A2-02`**, dst. Temuan Klaster 0–4 (`A2-01` s.d. `A2-110`, selesai/diterima) telah diarsipkan ke [rencana-audit-2/temuan-arsip-0-4.md](rencana-audit-2/temuan-arsip-0-4.md) agar tidak membebani konteks sesi Klaster 5–8 (mulai penomoran baru dari **`A2-111`**).

## 3. Peta 9 Klaster Audit

Status klaster: `Belum disusun PRD` · `Siap diaudit` · `Diaudit (tunggu keputusan)` · `Perbaikan berjalan` · `Selesai`.

| Klaster | Berkas PRD | Cakupan Modul Utama | Rujukan `references/` Wajib | Pola Sesi | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `rencana-audit-2/klaster-0-baseline.md` | 78 berkas uncommitted, `bun run check`, segarkan `inventaris:keamanan`, `bun/cargo audit`, tutup **T-10 & T-11** | `13`, `20` | 1 sesi | Selesai (`721aa86`) |
| **1** | `rencana-audit-2/klaster-1-sync-auth-rbac.md` | Mesin sync 4 lapis (`sync.rs`, `turso.rs`, `storage.rs`, `db-schema.ts`, `sync-schema.ts`), auth/2FA/reset password, role/operator, lisensi & perangkat | `01`, `02`, `03`, `08`, `09`, `10`, `20` | Audit → Perbaikan (2 sesi) | Selesai (`721aa86`) |
| **2** | `rencana-audit-2/klaster-2-payroll-pajak.md` | Payroll engine, PPh 21/BPJS, `lapor-pajak`, rapel, transfer bank, slip gaji email, sesi luar jadwal | `06`, `14`, `17`, `20` | Audit → Perbaikan (2 sesi) | Selesai (`74224ca`) |
| **3** | `rencana-audit-2/klaster-3-keuangan-tagihan.md` | Tagihan & billing otomatis/rekap, cicilan, kasbon (`loan`), akuntansi, tutup buku | `14`, `20` | Audit → Perbaikan (2 sesi) | Selesai (`2f43a74`) |
| **4** | `rencana-audit-2/klaster-4-hris.md` | Rekrutmen, pengajuan, reimburse, beban kerja, kinerja, pelatihan, keluar, pengingat, `hris_cloud`, sambungan ke absensi & payroll | `18`, `20` | Audit → Perbaikan (2 sesi) | Selesai (menunggu commit) |
| **5** | `rencana-audit-2/klaster-5-absensi-kbm.md` | Scanner QR/wajah, geofence, shift, hari libur & whitelist, koreksi, alfa, impor offline, presensi kelas, jurnal mengajar, leger, jam kosong, dasbor/audit/foto absensi, kamera Android | `04`, `05`, `11`, `12`, `19`, `20` | Audit → Perbaikan (2 sesi) | Diaudit (tunggu keputusan) |
| **6** | `rencana-audit-2/klaster-6-akademik-kesiswaan.md` | Siswa/Dapodik, guru, karyawan, riwayat identitas, rombel/mapel/jadwal, nilai & nilai akhir/e-Rapor, ID card & template, BK, UKS, berkas sekolah, export/import | `05`, `14`, `19`, `20` | Audit → Perbaikan (2 sesi) | Siap diaudit |
| **7** | `rencana-audit-2/klaster-7-inventaris.md` | Inventaris aset, pengajuan inventaris, servis, mutasi & jurnal stok, sambungan ke akuntansi | `14`, `20` | 1–2 sesi | Siap diaudit |
| **8** | `rencana-audit-2/klaster-8-publik-integrasi.md` | `web-public` (PMB, portal wali, konten/berita), notifikasi WA, Telegram, SMTP/email, backup/portabilitas `.sppgbak`, profil & pengaturan | `10`, `12`, `15`, `17`, `20` | Audit → Perbaikan (2 sesi) | Siap diaudit |

## 4. Standar Isi Setiap PRD Klaster (`klaster-N-*.md`)

Saat menyusun `rencana-audit-2/klaster-N-*.md`, setiap berkas dijaga ringkas (**maks ~90 baris**) dan wajib memuat:
1. **Header & Rujukan:** tautan ke `../rencana-audit-2.md`, daftar `references/*.md`, serta daftar nomor `T-XX` relevan dari Audit 1 (agar tidak mengulang keputusan `Diterima`).
2. **Peta Berkas Eksplisit (Anti-Scanning):** daftar pasti halaman (`web-desktop/src/app/`, `mobile/src/app/`, `web-public/src/app/`), gateway (`src/lib/gateways/`), service TS (`src/lib/services/`), route API (`src/app/api/`), dan modul Rust (`src-tauri/src/desktop/`) milik klaster itu.
3. **Modus Bug, Celah & Sambungan Antarmodul yang Diuji:** daftar konkret risiko lintas fitur (TS vs Rust vs Mobile, sambungan ke modul lain).
4. **Checklist Wajib Diperiksa (4 Dimensi):** Keamanan/RBAC, Bug Logika/Edge Case, Sync/Lintas Platform, Kelengkapan Fitur.
5. **Di Luar Cakupan & Kriteria Selesai Klaster.**

## 5. Cara Kerja Hemat Konteks per Sesi

Gunakan skill `audit-lalu-perbaiki` bersama disiplin hemat konteks di [CLAUDE.md](CLAUDE.md):

1. **Sesi Penyusunan PRD (1 sesi khusus):** petakan daftar file nyata dari repo ke seluruh `klaster-0` s.d. `klaster-8` tanpa membaca isi kode baris demi baris, sehingga 100% modul tercakup tanpa overlap dan tanpa file tercecer.
2. **Sesi Audit Klaster (100% read-only):**
   - Baca HANYA `rencana-audit-2.md`, 1 berkas `klaster-N-*.md`, dan `rencana-audit-2/temuan.md` aktif (**jangan** membaca utuh `temuan-arsip-0-4.md` maupun `prd-audit-keamanan/temuan.md`—daftar `T-XX` relevan sudah diringkas di header tiap `klaster-N-*.md`, cukup `git grep` bila butuh detail).
   - **Wajib grep + baca potongan baris (dilarang baca utuh berkas besar):** untuk berkas >100 KB (`turso.rs`, `inventory.rs`, `commands.rs`, `sync.rs`, `operational.rs`, `administration.rs`, `scanner.rs`, `class_attendance.rs`, `db-migrations.ts`, dll.) maupun `references/*.md` berukuran besar (mis. `14-keuangan-nilai-inventaris.md`), cari dulu memakai `git grep`/`rg` lalu baca hanya rentang baris (`StartLine`/`EndLine`) yang relevan.
   - **Delegasikan penelusuran baca-only ke subagent (`research` / model lebih ringan):** untuk klaster dengan banyak route/service/modul Rust, pecah penelusuran mentah ke subagent baca-only agar isi ratusan baris kode tidak menumpuk di konteks sesi utama; sesi utama hanya menerima ringkasan temuan beserta bukti `file:baris` lalu memverifikasi baris kritisnya.
   - **Jaga ukuran sesi:** gunakan `/compact` bila percakapan mulai panjang, dan selalu pisahkan Sesi Audit (baca-saja) dari Sesi Perbaikan di chat baru yang segar.
   - Telusuri hanya daftar berkas milik klaster tersebut (plus pemanggil langsung bila menyentuh fungsi bersama).
   - Catat semua temuan terbukti (`file:baris`) ke `rencana-audit-2/temuan.md`, pisahkan **bug/celah murni** vs **keputusan produk (huruf A, B, C, ...)**, perbarui status klaster ke `Diaudit (tunggu keputusan)`, lalu **BERHENTI**.
3. **Sesi Perbaikan Klaster (sesi baru yang segar untuk klaster besar):**
   - Baca keputusan pemilik + baris klaster terkait di `rencana-audit-2/temuan.md`.
   - Kerjakan HANYA yang disetujui: `web-desktop` kanonik, paritas TS ↔ Rust, tes vektor kembar, `sync:mobile`, format Biome pada berkas tersentuh.
   - **Aturan checkpoint cepat per klaster (Klaster 2–8):**
     - **JANGAN** jalankan `bun run check` penuh per klaster (ditahan sampai semua Klaster 0–8 selesai).
     - **JANGAN** jalankan `graphify` / `graphify update .` (nonaktif di repo ini karena sering error/hang).
     - Jalankan **checkpoint singkat** di akhir tiap klaster: `bun run audit:schema`, `bun run audit:contract`, `bun scripts/audit-page-guard.ts` (bila menyentuh halaman), dan `bun test <berkas-tes-tersentuh>` (hanya tes milik klaster terkait).
     - Setelah checkpoint hijau, serahkan ke pemilik untuk **commit manual per klaster**, lalu lanjut ke sesi baru untuk klaster berikutnya.
4. **Gerbang Akhir & Porting ke `C:\dev\absensi-perusahaan` (Setelah Klaster 8 Selesai):**
   - Jalankan `jalankan-antislop` → `bun run check` penuh (termasuk `cargo test` kedua workspace) sekali di akhir setelah seluruh Klaster 0–8 selesai.
   - Setelah lulus 100%, buka sesi analisa read-only di `C:\dev\absensi-perusahaan` untuk memetakan temuan bertanda `Prs = ya` di `rencana-audit-2/temuan-arsip-0-4.md` dan `rencana-audit-2/temuan.md` sesuai perbedaan struktur modul/skema, baru di-port bertahap.

## 6. Kategori & Severity Temuan

- **Jenis:** `Keamanan` · `Bug` · `Sync` · `Fitur`
- **Severity:**
  - **Kritis:** pihak luar bisa mengambil alih akun/membaca atau merusak data massal, atau data keuangan/absensi hilang permanen.
  - **Tinggi:** orang dalam bisa memanipulasi uang, gaji, absensi, nilai, atau hak akses tanpa jejak; *outbox jam* permanen; crash APK Android.
  - **Sedang:** butuh rantai kondisi/akses khusus, ketidaksesuaian perilaku TS vs Rust/Mobile, atau bug fungsional yang mengganggu operasional.
  - **Rendah:** pertahanan berlapis, edge case minor, atau ketidakkonsistenan UX/validasi ringan.
  - **Info:** catatan arsitektur/kebersihan kode tanpa dampak langsung.

## 7. Template Prompt Pembuka Sesi (Siap Salin)

### A. Sesi Penyusunan Semua PRD Klaster (Sesi Berikutnya)
```text
Susun seluruh 9 berkas PRD klaster (klaster-0 sampai klaster-8) sesuai standar di rencana-audit-2.md.
Hanya lakukan pemetaan daftar file/halaman/gateway/route/service/modul Rust nyata dari repo dan
rujukan references/ serta baseline prd-audit-keamanan/temuan.md — jangan membaca isi kode baris demi
baris dan jangan mengubah kode aplikasi. Setelah selesai, ubah status tiap klaster di
rencana-audit-2.md menjadi "Siap diaudit".
```

### B. Sesi Audit untuk Klaster N (Read-Only)
```text
Jalankan Sesi Audit (baca-saja, jangan ubah kode dulu) untuk Klaster <N> sesuai rencana-audit-2.md
dan rencana-audit-2/<nama-berkas-klaster>.md memakai skill audit-lalu-perbaiki.
Disiplin hemat token wajib:
- Baca hanya rencana-audit-2.md, PRD klaster ini, dan rencana-audit-2/temuan.md aktif (jangan baca utuh temuan-arsip-0-4.md maupun prd-audit-keamanan/temuan.md; daftar T-XX relevan sudah ada di PRD klaster).
- Untuk berkas >100 KB dan references/*.md besar, WAJIB git grep + baca potongan baris spesifik (dilarang baca utuh).
- Delegasikan penelusuran baca-only berkas klaster ke subagent research agar konteks sesi utama tetap ramping; verifikasi bukti file:baris sebelum dicatat.
Catat temuan baru ke rencana-audit-2/temuan.md (lanjutkan dari nomor terakhir), lalu berhenti menunggu keputusan saya.
```

### C. Sesi Perbaikan untuk Klaster N (Setelah Keputusan)
```text
Jalankan Sesi Perbaikan (Fase D audit-lalu-perbaiki) untuk Klaster <N> berdasarkan
rencana-audit-2/temuan.md. Keputusan saya: <tulis keputusan per huruf/nomor di sini>.
Kerjakan hanya yang disetujui dengan paritas TS + Rust + tes kembar + sync:mobile.
Gunakan git grep + baca potongan baris pada berkas >100 KB (jangan baca utuh temuan-arsip-0-4.md).
Gunakan aturan checkpoint singkat di rencana-audit-2.md (jangan jalankan bun run check penuh
dan jangan jalankan graphify).
```
