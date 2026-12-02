# Klaster 5 — Absensi Gerbang, Scanner QR/Wajah, Geofence, Shift, Libur & KBM

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/04-hardware-and-android-lifecycle.md`
  - `.agents/skills/absensi-sppg-rules/references/05-business-logic-edge-cases.md`
  - `.agents/skills/absensi-sppg-rules/references/11-keamanan-absensi-wajah-libur.md`
  - `.agents/skills/absensi-sppg-rules/references/12-build-android-wa-mobile.md`
  - `.agents/skills/absensi-sppg-rules/references/19-aturan-domain-rinci.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** `T-03` (geofence koordinat JS tanpa deteksi mock GPS native), `T-08` & `T-16` (QR token tetap & SQLite lokal tak terenkripsi, dimitigasi ganti token kartu + foto/wajah/jam acuan), `T-37` (vektor wajah JS), `T-38` (allowlist IP lokal Desktop), `T-47` (MIME foto absensi).
  - **Diperbaiki (cek regresi saja):** `T-02` (jam acuan sync + `Instant`), `T-30` (`alfa.trigger` di `/api/attendance-audit`), `T-32` & `T-36` (cakupan guru & batas 7 hari presensi kelas), `T-44` (netralisasi CSV riwayat absensi), `T-59` (SQL placeholder `dashboard_data` — cek pemanggil lain di `administration.rs` yang masih escape `''`), `T-62`, `T-63`, `T-64` (sunting/hapus presensi KBM & jurnal mengajar, kunci `paraf_nama`, `manage_all`).

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (14):** `dashboard/page.tsx`, `scanner/page.tsx`, `wajah/page.tsx`, `shift/page.tsx`, `holidays/page.tsx`, `operational/page.tsx`, `history/page.tsx`, `audit-absensi/page.tsx`, `dasbor-kehadiran/page.tsx`, `foto-absensi/page.tsx`, `presensi-kelas/page.tsx`, `jurnal-mengajar/page.tsx`, `leger-kehadiran/page.tsx`, `jam-kosong/page.tsx`.
- **Halaman `mobile/src/app/` (17):** seluruh 14 halaman di atas (+ `history/history-export.ts`), plus khusus Mobile: `operasional-hub/page.tsx`, `settings/keamanan-absensi/page.tsx`, `settings/struktur-jadwal/page.tsx`.
- **Komponen UI:** `web-desktop/src/components/{dashboard,shift,holiday,operational,wajah}/*`, `mobile/src/components/{dashboard,shift,holiday,operational,wajah}/*`, `mobile/src/components/ScannerView.tsx`, `{web-desktop,mobile}/src/components/{AutoAlfaRunner,BelPerangkatPanel,BelSekolahRunner,HolidayWhitelistPanel,JamPelajaranCard}.tsx`.
- **Gateway (`web-desktop/src/lib/gateways/`, 19):** `scanner.ts`, `scanner-settings.ts`, `scan-security.ts`, `face-template.ts`, `geofence.ts`, `shift.ts`, `holiday.ts`, `holiday-whitelist.ts`, `correction.ts`, `backup.ts`, `alfa.ts`, `offline-import.ts`, `report.ts`, `attendance-audit.ts`, `attendance-dashboard.ts`, `attendance-photo.ts`, `attendance-ledger.ts`, `class-attendance.ts`, `teaching-journal.ts`.
- **Service, Pustaka & Validasi (`web-desktop/src/lib/`):**
  - Service (21): `services/{scanner,scanner-settings,scan-security,geofence,shift,holiday,holiday-whitelist,correction,backup,alfa-audit,offline-import,report,attendance,attendance-processor,attendance-audit,attendance-dashboard,attendance-ledger,class-attendance,teaching-journal,cakupan-guru,history-mutation}.ts`.
  - Pustaka absensi & klien: `attendance/{photo-history,rebuild-from-logs,sesi-lanjutan,time-policy}.ts`, `server/operational/{attendance-photo,face-template}.ts`, `contracts/scanner.ts`, `client/{face-engine,geolocation,scan-photo,qr-release-gate,fullscreen,bel-perangkat,excel-export}.ts`, `utils/{audio,date-display,date-presets,stat-card}.ts`.
  - Validasi: `validations/{scanner,scanner-settings,scan-security,face-match,geofence,ip-allowlist,holiday-whitelist,operational,class-attendance,cakupan-guru,laporan-kehadiran}.ts`, `validations/{libur-nasional.json,presensi-gabungan.vektor.json,sesi-lanjutan.vektor.json}`.
- **Route API (`web-desktop/src/app/api/`, 44):** `scanner/route.ts`, `face-template/route.ts`, `shifts/{route,query/route}.ts`, `holidays/{route,bulk/route,query/route,whitelist/route,whitelist/query/route}.ts`, `corrections/{route,query/route}.ts`, `backups/{route,query/route}.ts`, `operational/route.ts`, `offline-import/{route,query/route}.ts`, `alfa/trigger/route.ts`, `attendance-audit/{route,query/route}.ts`, `attendance-photos/{route,query/route}.ts`, `dashboard/query/route.ts`, `history/route.ts`, `academic/dashboard/metrics/query/route.ts`, `academic/attendance/{delete,detail/query,reconciliation/query,roster/query,save,save-gabungan,sessions/query}/route.ts`, `academic/journal/{delete,query,save}/route.ts`, `academic/ledger/{delete,freeze,preview,query}/route.ts`, `academic/periods/route.ts`, `settings/{alfa,geofence,jp,scanner,scan-security}/route.ts`.
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `scanner.rs`, `face_match.rs`, `time_policy.rs`, `operational.rs`, `administration.rs`, `attendance_dashboard.rs`, `attendance_ledger.rs`, `class_attendance.rs`, `teaching_journal.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Manipulasi waktu & WIB vs UTC:** query memakai `date('now')` atau `localtime` alih-alih kanonik WIB `date('now','+7 hours')` menyebabkan salah tanggal pukul 00:00–07:00 WIB; shift malam lintas hari & sesi lanjutan (`sesi-lanjutan.ts`) memotong scan pulang atau salah hitung keterlambatan.
2. **Duplikasi baris multi-sesi & presensi KBM:** join langsung `absensi_harian` tanpa agregasi `GATE_SUMMARY_SUBQUERY` menggandakan jumlah siswa/anomali pada shift multi-sesi; simpan ulang presensi kelas (`save`, `save-gabungan`) lupa mem-prune baris detail siswa pindah rombel (`class-attendance-detail` `delete`); fallback status tidak dikenal diam-diam ke `"Hadir"`; pengurutan `jam_ke` leksikografis (`1, 10, 2`) alih-alih `CAST(jam_ke AS INTEGER)`.
3. **Regresi keamanan KBM & SQL escape:** celah pada `save-gabungan`, `ledger/freeze`, `corrections`, `offline-import`, atau `backups` untuk memalsukan kehadiran/honor JP (sambungan ke Klaster 2); sisa pemanggil di `administration.rs` yang masih memakai SQL escape `''` alih-alih placeholder (`T-59`).
4. **Siklus hidup kamera & media Android (`half-sync`):** `stopCamera()` di `useEffect` berdependensi state mematikan kamera WebView; TTS `getVoices()` tanpa `voiceschanged`; `absensi_foto` (di luar `SNAPSHOT_TABLES`) tidak didorong via outbox (`attendance/scan`) atau gagal validasi MIME/ukuran (maks 2 MB) di Rust sehingga memicu *outbox jam*.
5. **Sambungan lintas modul:** auto-alfa (`AutoAlfaRunner`) bentrok dengan hari libur/whitelist atau pengajuan cuti/izin (Klaster 4); leger beku (`attendance-ledger`) tidak tersinkron ke rapor/portal wali (Klaster 6 & 8); reload `sppg:sync-completed` mereset filter pengguna.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Cek seluruh 44 route API & command Rust (`scanner`, `face-template`, `corrections`, `backups`, `offline-import`, `alfa`, `attendance-audit`, `class-attendance`, `teaching-journal`, `attendance-ledger`, `settings/{alfa,geofence,jp,scanner,scan-security}`).
  - Verifikasi `class_attendance.delete`, `class_attendance.manage_all`, `teaching_journal.manage_all` di TS ↔ Rust, termasuk alur baru `save-gabungan` dan `ledger/freeze`/`delete`.
  - Cek seluruh query SQL di `administration.rs` dan `operational.rs` agar bebas string-escaped SQL (`T-59`).
- **Bug Logika & Edge Case:**
  - Cek WIB `+7 hours`, shift lintas hari, multi-sesi, cooldown anti-double scan, whitelist hari libur, rebuild dari `log_scan`, dan impor offline (format tanggal/ID/duplikat).
  - Cek penolakan ketat status presensi di luar 5 status kanonik, prune detail basi, dan urutan numerik `jam_ke`.
- **Integritas Sync & Lintas Platform:**
  - Cek scan multi-perangkat bersamaan (`event_id` unik + `ON CONFLICT`), push `absensi_foto` (selective push + batas 2 MB & whitelist MIME identik Rust ↔ TS), dan tidak ada *half-sync*.
  - Cek siklus unmount kamera (`useEffect(() => () => stopCamera(), [])`), fallback `{ video: true }`, dan guard halaman Mobile (`operasional-hub`, `settings/keamanan-absensi`, `settings/struktur-jadwal`).
- **Kelengkapan & Konsistensi Fitur:**
  - Cek keselarasan perilaku & pesan galat `scanner`, `wajah`, `presensi-kelas`, `jurnal-mengajar`, `leger-kehadiran`, `jam-kosong`, `dasbor-kehadiran`, dan `audit-absensi` di Web, Desktop, dan Mobile.

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Perhitungan honor JP & payroll (Klaster 2), master jadwal/rombel/personil (Klaster 6), pengajuan cuti/pengganti JP (Klaster 4), dan pengiriman notifikasi WA absensi (Klaster 8).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-03`/`T-08`/`T-16`/`T-37`/`T-38`/`T-47`.
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 5 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
