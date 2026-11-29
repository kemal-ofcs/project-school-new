# PRD — Audit Keamanan, Anti-Kecurangan & Bug (seluruh proyek)

Disusun 2026-11-29. Dokumen ini RENCANA audit; belum ada kode yang diubah. Satu sesi cukup membaca
berkas ini + satu `prd-audit-keamanan/fase-N.md`.

## 1. Masalah dan tujuan

Aplikasi sudah besar (356 route API Web, 466 command Tauri, 9 route portal publik, 3 build: Web,
Desktop, Mobile) dan modulnya saling menulis ke tabel yang sama lewat mesin sync. Audit
sebelumnya berjalan per fitur, sehingga celah yang muncul di **sambungan antarmodul** (mis.
kredensial database di perangkat × buku append-only × RBAC di sisi klien) belum pernah dinilai
sebagai satu rantai.

Tujuan:
1. **Tidak bisa dibobol dari luar**: portal publik, login, lupa password, lisensi, deploy.
2. **Tidak bisa dicurangi dari dalam**: guru/staf memalsukan absensi, bendahara/TU mengubah buku,
   guru mengubah nilai yang sudah dibekukan, pegawai menyetujui pengajuannya sendiri.
3. **Kecurangan yang tidak bisa dicegah, minimal terlihat**: jejak audit yang tidak bisa dihapus
   oleh pelakunya.
4. **Setiap kelas celah dijaga gate otomatis** supaya tidak kembali (pola `scripts/audit-*.ts`).

## 2. Aktor ancaman (dipakai di setiap fase)

| Aktor | Akses | Contoh motif |
|---|---|---|
| Orang luar | Internet ke Web & `web-public` | ambil alih akun, curi data siswa, spam PMB |
| Wali/siswa | Portal wali (`sppg_wali`) | lihat data anak lain, ubah status bayar PMB |
| Guru | Desktop/Mobile/Web, izin terbatas | titip absen, ubah jam masuk, honor JP, nilai |
| Staf TU / operator scanner | Perangkat scanner | absen teman, jam perangkat dimundurkan |
| Bendahara | Modul keuangan & gaji | ubah/hapus pembayaran, kasbon, gaji |
| Admin non-Superadmin | Banyak izin | naikkan izin sendiri, setujui pengajuan sendiri |
| Pemegang perangkat | Akses OS ke PC/HP yang terpasang aplikasi | bongkar vault → token database |
| Pencuri cadangan | Berkas `.sppgbak`, image Docker, `.env` | baca seluruh data |

## 3. Keputusan pemilik

2026-11-29, pemilik menyetujui semua rekomendasi:

- **Q-1 → (a)**: arsitektur 2-tier tetap; mitigasi berlapis (trigger append-only, jejak audit cloud,
  token per perangkat yang bisa dicabut, daftar perangkat).
- **Q-2**: online → selisih jam perangkat vs. database diukur tiap siklus sync, scan ditolak bila
  selisih > 5 menit; offline → diterima tetapi ditandai dan tampil di dasbor kehadiran.
- **Q-3**: per fase (audit → keputusan → perbaikan → check).
- **Q-4**: tidak diport dalam PRD ini; register punya kolom "relevan perusahaan".
- **Q-5**: uji aktif boleh, hanya `localhost`/emulator, hanya untuk temuan Tinggi/Kritis.
- **Q-0.1**: penanda `akses_publik("alasan")` / `aksesPublik("alasan")` di kode bukan daftar
  pengecualian.
- **Q-1.1**: trigger append-only dipasang di cloud DAN SQLite lokal.

## 4. Fase

Urutan disusun dari yang menjadi dasar fase lain. Fase 1 duluan karena temuan T-01 melemahkan
hampir semua kontrol di fase berikutnya.

| Fase | Berkas | Cakupan | Bergantung |
|---|---|---|---|
| 0 | `fase-0.md` | Inventaris titik masuk, register temuan, gate baru, baseline dependensi | — |
| 1 | `fase-1.md` | Batas kepercayaan perangkat: token DB, vault, Tauri capability/CSP, integritas di tingkat DB | 0 |
| 2 | `fase-2.md` | Autentikasi & sesi (login, offline login, TOTP, lupa password, bootstrap, wali) | 0 |
| 3 | `fase-3.md` | Otorisasi & IDOR (RBAC per route/command, cakupan unit, "diri sendiri", pemisahan tugas) | 2 |
| 4 | `fase-4.md` | Anti-kecurangan absensi (jam perangkat, QR, GPS, IP, wajah, koreksi, impor, alfa, JP) | 1, 3 |
| 5 | `fase-5.md` | Integritas keuangan & gaji (append-only, pembayaran, kasbon, tutup buku, payroll, pajak) | 1, 3 |
| 6 | `fase-6.md` | Integritas akademik, HRIS, PMB (nilai, e-Rapor, leger, cuti/SP, bayar PMB) | 3 |
| 7 | `fase-7.md` | Input & output tak tepercaya (portal publik, upload, XSS cetak, injeksi formula ekspor) | 0 |
| 8 | `fase-8.md` | Sync, cadangan, deploy, lisensi, dependensi, log | 1 |

Fase 2 dan 7 bisa berjalan bersamaan dengan Fase 1 (berkas berbeda). Fase 4–6 menunggu keputusan
Fase 1 karena perbaikannya memakai mekanisme jejak audit yang sama.

## 5. Cara kerja tiap fase (sama untuk semua)

1. Baca `fase-N.md` + `references/` yang disebut di sana. Cek `MEMORY.md`.
2. Jalankan skill `audit-lalu-perbaiki` dengan cakupan fase itu. Setiap butir "Wajib diperiksa"
   dicatat hasilnya, **termasuk yang bersih** (bukti `file:baris`).
3. Laporan temuan → pemilik memutuskan per huruf → BERHENTI.
4. Kerjakan hanya yang disetujui: `web-desktop` dulu, paritas TS ↔ Rust, `sync-*.ts` ke Mobile,
   satu tes yang gagal bila celah dibuka lagi.
5. Temuan dicatat di `prd-audit-keamanan/temuan.md` (register, dibuat Fase 0) dengan status
   `Terbuka` / `Diputuskan: <huruf>` / `Diperbaiki <commit>` / `Diterima (alasan)`.
6. Gerbang akhir fase: pemilik menjalankan `jalankan-antislop` lalu `jalankan-check`.

Severity: **Kritis** (orang luar ambil alih/baca semua data), **Tinggi** (orang dalam mengubah uang,
absensi, nilai tanpa jejak), **Sedang** (butuh rantai atau akses khusus), **Rendah** (dampak kecil/
pertahanan berlapis), **Info**.

## 6. Di luar cakupan

- Fitur baru di luar kontrol keamanan (dikerjakan lewat `kerjakan-fitur-lintas-platform`).
- Tema/UI kecuali yang menyembunyikan informasi keamanan.
- Repo `C:\dev\perusahaan` (port terpisah, lihat Q-4).
- Keamanan fisik, jaringan sekolah, dan akun Turso/Vercel milik pemilik (hanya rekomendasi tertulis).
- Pengujian ke server produksi atau milik pihak lain. Uji aktif hanya di `localhost`.

## 7. Kriteria penerimaan umum

- Setiap butir "Wajib diperiksa" di tiap fase punya baris di register (bersih/temuan), tidak ada
  yang kosong.
- Setiap temuan Kritis/Tinggi berakhir `Diperbaiki` atau `Diterima` dengan alasan tertulis pemilik.
- Setiap perbaikan punya tes yang gagal bila perbaikannya dicabut; aturan yang dieja dua kali
  memakai vektor kembar TS ↔ Rust.
- Gate baru (Fase 0) masuk `check:quick` dan tidak punya daftar pengecualian (invarian
  `references/13`).
- Tidak ada perubahan yang melanggar invarian di tabel CLAUDE.md (mis. transport HTTP sync tidak
  dihidupkan lagi, tabel append-only tidak di-UPDATE).

## 8. Temuan awal dari kode (sapuan 2026-11-29, belum lengkap)

Sapuan cepat untuk menentukan urutan fase; audit penuh tiap fase bisa menambah atau menurunkan.
Status terkini dan temuan baru (T-09 dst.) ada di `prd-audit-keamanan/temuan.md`, bukan di sini.

**Ringkasan akhir program (Fase 0–8 ditulis 2026-11-29, belum di-commit).** Register berisi
51 temuan (T-01..T-51). Kritis: tidak ada. Tinggi: T-02, T-32, T-36 diperbaiki; T-16 diterima dengan fitur ganti token kartu; T-01
diputuskan Q-1 (a), yaitu terima 2-tier dengan mitigasi berlapis (trigger append-only dan
`jejak_mutasi` di cloud, registri perangkat, jam acuan scanner). Sedang: semuanya diperbaiki atau
diterima dengan alasan tertulis. Yang masih terbuka: T-10 (sebagian, paritas izin tiga command
pra-sesi) dan T-11 (Info, beda izin command ↔ route di `inventaris.md`). T-13/T-14 diterima
karena jalurnya hanya lewat stronghold yang ditahan. Gate baru `audit:command-guard` dan
`audit:route-auth` masuk `check:quick`. Sisa langkah: `jalankan-antislop` lalu `jalankan-check`
pemilik, uji browser/emulator untuk fitur yang menyentuh UI (kunci nilai, ganti token kartu,
kartu perangkat, honeypot PMB), dan port ke repo perusahaan (Q-4).

**Fase 0 ditulis 2026-11-29**: inventaris (`inventaris.md`), register, gate `audit:command-guard`
dan `audit:route-auth`, penanda `akses_publik`/`aksesPublik` di 20 command dan 18 handler pra-login,
`require_session` di 6 command yang hanya dipakai setelah login, command debug dihapus. Belum
di-commit; menunggu `jalankan-antislop` lalu `jalankan-check` pemilik.

| # | Sev. | Masalah | Bukti | Fase |
|---|---|---|---|---|
| T-01 | Tinggi | Setiap Desktop/Mobile menyimpan token database penuh; RBAC ditegakkan di aplikasi klien (`require_permission`). Siapa pun yang bisa membuka vault di perangkatnya sendiri mendapat akses baca-tulis ke SELURUH database, termasuk tabel khusus cloud (HRIS, SP, kinerja) dan buku keuangan. | [commands.rs:40](web-desktop/src-tauri/src/desktop/commands.rs#L40), [commands.rs:2229](web-desktop/src-tauri/src/desktop/commands.rs#L2229), `secrets.rs` | 1 |
| T-02 | Tinggi | Jam scan diambil dari jam OS perangkat (`'now'` SQLite lokal) dan cloud menyalin `timestamp_scan` apa adanya. Mengubah jam Windows/Android sebelum scan = masuk "tepat waktu". Tidak ada pengukur selisih jam perangkat vs. database. | [scanner.rs:795](web-desktop/src-tauri/src/desktop/scanner.rs#L795), [turso.rs:12738](web-desktop/src-tauri/src/desktop/turso.rs#L12738) | 4 |
| T-03 | Sedang | Geofence memakai `lat`/`lng` dari JS tanpa deteksi lokasi palsu (aplikasi fake GPS). Grep `isFromMockProvider`/mock location: 0 hasil. | [mobile scanner.rs:1357](mobile/src-tauri/src/mobile/scanner.rs#L1357) | 4 |
| T-04 | Sedang | Buku append-only hanya dijaga kode (`APPEND_ONLY_TABLES`); cloud tidak punya trigger `BEFORE UPDATE/DELETE` (grep `db-schema.ts`: 0). Dirantai dengan T-01, pembayaran/jurnal bisa diubah tanpa jejak. | [sync.rs:2018](web-desktop/src-tauri/src/desktop/sync.rs#L2018) | 1, 5 |
| T-05 | Sedang (proses) | `audit:route-guard` hanya memeriksa Origin, bukan izin; tidak ada gate setara untuk 466 command Tauri. Sapuan menemukan ±27 command tanpa `require_*` — sebagian besar pra-login yang sah, sisanya di T-06/T-07. | [audit-route-guard.ts:1](scripts/audit-route-guard.ts#L1) | 0 |
| T-06 | Rendah | `desktop_debug_template_sync` tanpa sesi di build rilis; membaca template kartu dari cloud. | [commands.rs:2172](web-desktop/src-tauri/src/desktop/commands.rs#L2172) | 3 |
| T-07 | Rendah | `desktop_save_file` tanpa sesi, tanpa batas ukuran atau ekstensi: menulis berkas apa pun (`.exe`, `.bat`) ke Unduhan. Berbahaya hanya bila dirantai dengan XSS di WebView. | [commands.rs:1950](web-desktop/src-tauri/src/desktop/commands.rs#L1950), [operational.rs:1752](web-desktop/src-tauri/src/desktop/operational.rs#L1752) | 1 |
| T-08 | Keputusan | QR personil berisi token tetap (`id|token`); foto kartu teman cukup untuk titip absen, dan wajah tak terbaca sengaja tidak menahan scan (`references/11`). Bukan bug, tetapi celah kebijakan. | [scanner.rs:1144](web-desktop/src-tauri/src/desktop/scanner.rs#L1144) | 4 |

**Sudah benar di sampel** (tetap diperiksa ulang penuh di fasenya): SQL dinamis yang dicek memakai
placeholder/konstanta ([turso.rs:8942](web-desktop/src-tauri/src/desktop/turso.rs#L8942),
[turso.rs:11936](web-desktop/src-tauri/src/desktop/turso.rs#L11936)); `innerHTML` cetak memakai
`esc` ([kuitansi.ts:104](web-desktop/src/components/keuangan/kuitansi.ts#L104)); header CSP/X-Frame
([next.config.ts:43](web-desktop/next.config.ts#L43)); cookie `httpOnly`+`sameSite=lax`
([web-session.ts:6](web-desktop/src/lib/auth/web-session.ts#L6)); alamat klien dari entri XFF paling
kanan ([request-security.ts](web-desktop/src/lib/server/http/request-security.ts)); rate limit portal
berbasis database; bootstrap Web dijaga `KOS_SETUP_TOKEN`; konfigurasi database hanya Superadmin;
`desktop_open_external_url` membatasi skema.

## 9. Pertanyaan terbuka (jawab sebelum Fase 1)

**Q-1. T-01 (token database di setiap perangkat).** Pilihan: (a) terima arsitektur 2-tier, lalu
mitigasi berlapis: trigger penolak UPDATE/DELETE di tabel append-only, jejak audit cloud yang tidak
bisa dihapus lewat jalur aplikasi, token per perangkat yang bisa dicabut (Turso: token per database
dengan masa berlaku; `sqld`: kunci JWT yang bisa dirotasi), daftar perangkat terdaftar; (b) Mobile
untuk peran non-admin hanya bicara ke server Web (tanpa token database di HP). *Rekomendasi: (a).
(b) bertentangan dengan janji offline-first dan larangan menghidupkan transport HTTP sync
(`references/08`). Catatan: pemegang token penuh tetap bisa `DROP TRIGGER`; (a) menaikkan biaya dan
meninggalkan jejak, tidak mustahil.*

**Q-2. T-02 (jam perangkat).** Saat online: tolak atau tandai scan bila jam perangkat bergeser lebih
dari N menit dari jam database? Saat offline: tandai "jam belum terverifikasi" untuk ditinjau admin?
*Rekomendasi: online → ukur selisih tiap siklus sync, tolak scan bila selisih > 5 menit; offline →
terima tetapi tandai, dan tampilkan di dasbor kehadiran. Tidak menolak saat offline supaya janji
offline-first tetap.*

**Q-3. Ritme kerja.** Per fase: audit → keputusan → perbaikan → check, baru fase berikutnya? Atau
audit Fase 1–8 semua dulu, lalu perbaikan? *Rekomendasi: per fase; temuan fase awal mengubah cara
memperbaiki fase berikutnya.*

**Q-4. Porting ke `C:\dev\perusahaan`.** Perbaikan ikut diport? *Rekomendasi: tidak di PRD ini;
catat di register kolom "relevan untuk perusahaan" supaya bisa diport sekali setelah Fase 8.*

**Q-5. Uji aktif.** Selain membaca kode, boleh menjalankan dev server lokal dan mencoba serangan
nyata (curl ke `localhost`, ubah jam VM, fake GPS di emulator)? *Rekomendasi: ya, hanya untuk
temuan Tinggi/Kritis, hanya `localhost`/emulator, dengan data seed.*
