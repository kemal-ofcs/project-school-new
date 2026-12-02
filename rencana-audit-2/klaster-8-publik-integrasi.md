# Klaster 8 — Portal Publik (`web-public`), PMB, Portal Wali, WA, Telegram, SMTP, Backup & Pengaturan

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/10-deploy-web-dan-lisensi.md`
  - `.agents/skills/absensi-sppg-rules/references/12-build-android-wa-mobile.md`
  - `.agents/skills/absensi-sppg-rules/references/15-konten-publik-pmb.md`
  - `.agents/skills/absensi-sppg-rules/references/17-gaji-unit-telegram-pajak.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
  - *(Pendukung UI/SAF: `04-hardware-and-android-lifecycle.md`, `07-immersive-3d-ui-ux.md`)*
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** `T-29` (password terbitan wali 10 kar acak — password pilihan sudah ditutup di `T-52`), `T-47` (MIME sampul berita).
  - **Diperbaiki (cek regresi saja):** `T-07`, `T-09`, `T-12`, `T-19`, `T-41`, `T-42`, `T-43`, `T-45`, `T-48`, `T-50`, `T-51`, `T-52`, `T-53`, `T-54` *(catatan sisa info `nomorTersamar`)*, `T-55`, `T-56`, `T-61`.

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Portal Publik `web-public/src/`:**
  - Halaman: `app/{layout,not-found,robots,sitemap}.{tsx,ts}`, `app/(umum)/{page,layout,profil/page,program/page,kontak/page,berita/page,berita/[slug]/page,pmb/page,pmb/daftar/{page,FormPendaftaran},pmb/status/{page,FormCekStatus},wali/{page,layout,FormMasuk,PesanGagal,TombolKeluar,ganti-password/{page,FormGantiPassword},kehadiran/page,nilai/page,presensi/page,profil/page,rapor/page,tagihan/page}}.tsx`, `app/[unit]/{layout,page,profil/page,program/page,kontak/page}.tsx`.
  - Route API `web-public/src/app/api/` (9): `konten/berita/[slug]/gambar`, `konten/gambar/[id]`, `pmb/{daftar,status,status/minta-otp}`, `wali/{masuk,keluar,minta-otp,ganti-password}` (masing-masing `/route.ts`).
  - Proxy, Server, Service & Validasi `web-public/src/`: `proxy.ts`, `lib/server/{db,database-config,license,license-gate,lingkup-data,schema-readiness,site-url,halaman-tidak-tersedia,content-data,pmb-data,pmb-status-mode,school-data,wali-session,http/json-body,http/request-security}.ts`, `lib/services/{content,gambar-konten,halaman-unit,landing-collections,pmb,rate-limit,school-profile,wa-provider,wali-auth,wali-data,wali-nilai,wali-tagihan}.ts`, `lib/validations/{pmb,pmb-dapodik,pmb-pembayaran,gateway-wa,database-endpoint,berkas-sekolah}.ts`, `lib/{auth/request-origin,client/image-optimizer,client/siapkan-berkas,operators/contact,teks,utils}.ts`, `components/{halaman/*,landing/*,pmb/*,visual/*,KepalaHalaman,MediaSosial,MobileNav,SiteChrome,StatusData,ThemeToggle}.tsx`.
- **Halaman Admin (`web-desktop/src/app/` & `mobile/src/app/`):** `pmb/page.tsx`, `konten/page.tsx`, `notifikasi-wa/page.tsx`, `settings/page.tsx` (+ khusus Mobile: `settings/sistem/page.tsx`).
- **Komponen Admin:** `{web-desktop,mobile}/src/components/{pmb,content,notifikasi-wa,settings,visual}/*`, `{AutoPemberitahuanRunner,AutoTelegramRunner,AutoWaSenderRunner,DatabaseBackupCard,MailSettingsCard}.tsx`; Mobile: `{ThemeProvider,ThemeSettingsCard,ThemeToggle}.tsx`.
- **Gateway (`web-desktop/src/lib/gateways/`, 8):** `pmb.ts`, `content.ts`, `wa-notification.ts`, `telegram.ts`, `mail-config.ts`, `database-portability.ts`, `company-profile.ts`, `app-setting.ts`.
- **Service & Pustaka (`web-desktop/src/lib/`):** `services/{pmb-admin,content-admin,content-images,wa-notification,wa-provider,wa-sender,telegram,company-profile,app-setting}.ts`, `mail/mail-config.ts`, `server/mail/mail-store.ts`, `constants/{branding,landing-cms-fields}.ts`, `client/{download,open-url}.ts`, `context/ThemeContext.tsx`, `hooks/{branding-mirror,useAppLogo,useAppName,useCompanyName,useConfirmDialog,useDebounce,useDialogFocus,useHydrated,useClock}.ts`, `stores/visual-store.ts`, `visual/{cn,device-profile,gpu-tier}.ts`, `validations/{konten-gambar,pmb-dapodik,pmb-pembayaran,gateway-wa,wa-notification,telegram}.ts` (+ `telegram.vektor.json`), `types/{pmb,content,company-profile,wa-notification}.ts`.
- **Route API `web-desktop/src/app/api/` (41):** `academic/pmb/{files/delete,files/get,files/save,registrants/delete,registrants/get,registrants/payment,registrants/payment-cancel,registrants/payment-deadline,registrants/promote,registrants/query,registrants/status,waves/delete,waves/query,waves/save}/route.ts` (14), `content/{articles/delete,articles/get,articles/query,articles/save,images/query,images/upload,pages/query,pages/save}/route.ts` (8), `notifications/wa/{cancel,config/query,config/save,drain,query,queue,templates/query,templates/save}/route.ts` (8), `settings/telegram/{groups,query,route,test}/route.ts` + `telegram/drain/route.ts` (5), `settings/mail/{route,query/route}.ts`, `settings/company-profile/{route,query/route}.ts`, `settings/{app-name,branding/query}/route.ts` (6).
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & `mobile/src-tauri/src/mobile/`):** `pmb_bayar.rs`, `konten_gambar.rs`, `wa_notification.rs`, `wa_sender.rs`, `telegram.rs`, `portability.rs`; **khusus Mobile:** `mobile/src-tauri/src/mobile/{share,wa_review}.rs`; **Deploy backup:** `deploy/{cadangkan.sh,README.md,windows/*}`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Eksposur publik `web-public` (tanpa sesi operator):** IDOR portal wali (satu wali membaca nilai/rapor/presensi/tagihan anak lain via manipulasi cookie/unit/query); XSS pada konten berita/halaman CMS/profil (`IsiKontak`/`IsiProfil`/`IsiProgram`); enumerasi akun pada OTP wali & cek status PMB (`T-54`); bypass `license-gate.ts` atau `proxy.ts` di rute `[unit]`/`(umum)`.
2. **PMB end-to-end (daftar → bayar → promosi siswa):** spam/flood berkas PMB melewati rate limit atau `periksaPendaftarGanda`; pembatalan bayar PMB oleh pencatat sendiri (`T-41`); `registrants/promote` gagal membuat `token_absensi` + `qr_code` pada `master_data` atau menduplikasi siswa saat diklik ulang.
3. **SSRF, kebocoran kredensial & pengiriman ganda (WA, Telegram, SMTP):** celah SSRF/DNS rebinding pada URL gateway WA (`T-45`) atau API Telegram; token WA/bot Telegram/password SMTP bocor ke frontend atau log, atau tertimpa kosong saat simpan config tanpa mengisi ulang; `AutoWaSenderRunner` / `AutoTelegramRunner` mengirim pesan ganda lintas tab/perangkat.
4. **Portabilitas `.sppgbak` & Android SAF (`share.rs`, `download.ts`):** celah restore menimpa data tanpa izin Superadmin (`T-50`/`T-55`), menyelipkan trigger/view (`T-51`), atau gagal mencadangkan DB lama berdampingan; di `download.ts`, `showSaveFilePicker` diperiksa sebelum `isDesktopRuntime()` menyebabkan *silent abort* di Android WebView; pemakaian `android_fs()` sinkron membekukan UI Android.
5. **Profil sekolah & aset offline-first:** `company_profile` (`default_company`) tidak boleh di-seed saat provisioning (risiko menimpa identitas asli saat sync); aset 3D/visual & font harus 100% lokal tanpa request keluar; preferensi tema/visual harus device-local di `localStorage`.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Audit seluruh 9 route publik `web-public` (origin check, rate limit, cookie HttpOnly/Secure/SameSite, sesi wali, sanitasi HTML/URL, validasi ukuran/tipe berkas PMB, `nosniff` gambar konten).
  - Audit seluruh 41 route API `web-desktop` + command Rust + 5 command khusus Mobile (`share.rs`, `wa_review.rs`), terutama `pmb`, `wa`, `telegram`, `mail`, `portability` (`SUPERADMIN_ONLY`).
  - Cek perlindungan kredensial di `wa_notification`, `telegram`, `mail-store` (token kosong = pertahankan lama, tidak pernah dikembalikan dalam plaintext).
- **Bug Logika & Edge Case:**
  - Cek alur PMB multi-unit, kuota gelombang, batas tenggat bayar (`payment-deadline`), promosi ke siswa, serta tampilan portal wali (nilai/rapor/tagihan/presensi konsisten dengan data Klaster 3, 5, 6).
  - Cek fallback antrean WA/Telegram/SMTP saat offline/timeout (retry backoff, cancel, drain, normalisasi `+62`), serta enkripsi/dekripsi & rollback `.sppgbak`.
- **Integritas Sync & Lintas Platform:**
  - Cek isolasi `app_mail_config` (cloud-only), `company_profile` (dibuat saat disunting, bukan di-seed), `pmb_pendaftar` (`JEJAK_LUAR_SNAPSHOT`), dan sinkronisasi `web-public/scripts/sync-shared-lib.ts`.
  - Cek urutan `isDesktopRuntime()` sebelum `showSaveFilePicker` di `download.ts`, penggunaan `android_fs_async()` di `share.rs`, dan larangan menulis ke `/storage/emulated/0/Download`.
- **Kelengkapan & Konsistensi Fitur:**
  - Cek konsistensi tema terang/gelap (`ThemeContext`, `ThemeSettingsCard`), preferensi visual (`visual-store.ts`), serta perilaku `settings/page.tsx` vs `settings/sistem/page.tsx` di Mobile.

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Mesin sync inti & autentikasi operator (Klaster 1), pembuatan antrean slip gaji email (Klaster 2, kecuali kontrak `mail-store`), kalkulasi nilai/tagihan (Klaster 3 & 6).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-29`/`T-47`.
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 8 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
