# Klaster 1 — Mesin Sync 4 Lapis, Auth/2FA/Reset Password, RBAC, Lisensi & Perangkat

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/01-bootstrap-and-security.md`
  - `.agents/skills/absensi-sppg-rules/references/02-sync-canonical-and-outbox.md`
  - `.agents/skills/absensi-sppg-rules/references/03-schema-4layer-consistency.md`
  - `.agents/skills/absensi-sppg-rules/references/08-sync-arsitektur-lanjutan.md`
  - `.agents/skills/absensi-sppg-rules/references/09-auth-provisioning-lupa-password-totp.md`
  - `.agents/skills/absensi-sppg-rules/references/10-deploy-web-dan-lisensi.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
  - `.agents/skills/absensi-sppg-rules/references/sync-contract.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima / Diputuskan (jangan ditawarkan ulang):** `T-01` (mitigasi berlapis Q-1a), `T-22` (vault Android sandbox), `T-28` (provisioning tanpa sesi).
  - **Diperbaiki (cek regresi saja):** `T-04`, `T-05`, `T-06`, `T-18`, `T-20`, `T-21`, `T-23`, `T-24`, `T-25`, `T-26`, `T-27`, `T-31`, `T-46`, `T-50`, `T-55`, `T-58`, `T-60`.

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (8):** `page.tsx`, `layout.tsx`, `login/page.tsx`, `setup/page.tsx`, `forbidden/page.tsx`, `lupa-password/page.tsx`, `lupa-password/reset/page.tsx`, `riwayat-reset-password/page.tsx`, `operators/page.tsx`.
- **Halaman `mobile/src/app/` (10):** `page.tsx`, `layout.tsx`, `login/page.tsx`, `lupa-password/page.tsx`, `lupa-password/reset/page.tsx`, `riwayat-reset-password/page.tsx`, `operators/page.tsx`, `sync/page.tsx`, `menu/page.tsx`, `settings/akun/page.tsx`.
- **Komponen UI inti:** `web-desktop/src/components/{AppShell,AppSidebar,HeaderBar,navigation-items,AutoSyncRunner,BootstrapPanel,DatabaseNotConfiguredNotice,GantiPasswordForm,LivenessCapture,PasswordRecoveryCard,PerangkatTerdaftarCard,TwoFactorCard}.tsx`, `components/{operators,license}/*`, `components/visual/SyncPulse.tsx`; Mobile: `mobile/src/components/{MobileAppShell,MobileBottomNav,MobileHeader,PullToRefresh}.tsx`.
- **Gateway (`web-desktop/src/lib/gateways/`, 10):** `bootstrap.ts`, `license.ts`, `master-operator.ts`, `password-reset.ts`, `password-reset-history.ts`, `password-saya.ts`, `perangkat.ts`, `sync-status.ts`, `turso-config.ts`, `two-factor.ts`.
- **Service & Pustaka Inti (`web-desktop/src/lib/`):**
  - Skema & DB: `db.ts`, `db-schema.ts`, `db-migrations.ts`, `server/{db,database-config,database-promotion,database-retry,license}.ts`, `server/operational/{schema-consistency,constraint-guard,constraint-guard-v12,constraint-guard-v13,constraint-guard-v21,autoincrement-sequence}.test.ts` *(catatan: tidak ada berkas terpisah `sync-schema.ts`; validasi payload tersebar di `src/lib/validations/*.ts`)*.
  - Auth & HTTP: `auth/{access,desktop-session-store,login-rate-limit,logout-marker,logout-navigation,operator-user,password,permission-assertion,request-origin,session-store,session-token,web-session,web-session-store}.ts`, `server/auth/{authenticate,authorize,password-reset,password-reset-audit,session,setup-token,two-factor}.ts`, `server/http/{api-response,json-body,request-security}.ts`.
  - RBAC, Operator & Runtime: `rbac/{catalog,role-admin,types}.ts`, `operators/{akun-massal,contact,operator-admin,password-reset-history,types}.ts`, `security/{face-liveness,liveness-codec,totp}.ts`, `runtime/{app-runtime,desktop-commands,security-mutation}.ts`, `services/{perangkat,pemisahan-tugas}.ts`, `validations/{database-endpoint,pemisahan-tugas,perangkat,stabilization}.ts`, `context/AuthContext.tsx`, `stores/sync-pulse-store.ts`, `client/api-client.ts`, `utils/bootstrap-check.ts`, `hooks/{useLicenseStatus,useOnlineStatus}.ts`, `license/types.ts`.
- **Route API (`web-desktop/src/app/api/`, 18):** `auth/{bootstrap,change-password,login,provisioning-status,session,two-factor}/route.ts`, `password-reset/route.ts`, `password-reset/history/{route,approve/route,query/route}.ts`, `operators/{route,query/route}.ts`, `roles/{route,query/route}.ts`, `license/{install,status}/route.ts`, `settings/devices/{route,query/route}.ts`.
- **Modul Rust (`web-desktop/src-tauri/src/` & salinan `mobile/`):** `lib.rs`, `main.rs`, `desktop/{mod,models,commands,config,secrets,sql_backend,storage,sync,turso,license,perangkat}.rs` + `web-desktop/scripts/{bootstrap-superadmin,reset-superadmin,migrate-old-db}.ts`, `deploy/{Caddyfile,docker-compose.yml,buat-token-database.mjs}`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Outbox jam & schema drift 4 lapis:** ketidaksesuaian kolom/CHECK/enum antara `storage.rs`, `turso.rs`, `sync.rs`, `db-schema.ts`, dan `db-migrations.ts` (termasuk tabel terbaru) dapat membuat event push gagal permanen (`next_retry_at = NULL`), atau mutasi kosong ditandai `applied`.
2. **Zombie resurrection & hapus data legacy:** `apply_table` / `delete_missing` salah menimpa baris `pending`/`conflict` atau menghapus baris tanpa `desktop_entity_revision`; `SNAPSHOT_SOURCES` vs `SNAPSHOT_TABLES` tidak identik.
3. **Bypass 2FA / offline login / lupa password:** kode `TOTP_REQUIRED`/`TOTP_INVALID`/`TOTP_ENROLLMENT_REQUIRED` jatuh ke fallback offline; perbedaan jalur `resolvePasswordResetRoute` TS ↔ Rust; stempel waktu kedaluwarsa memakai jam klien alih-alih `datetime('now')` DB; celah *privilege escalation* saat `password_reset.approve`, ganti password, atau hapus operator yang masih punya riwayat reset (`CASCADE`).
4. **Eskalasi RBAC & perangkat dicabut:** perbedaan daftar `SUPERADMIN_ONLY` / `SENSITIVE_MUTATION_PERMISSIONS` / `CONFIDENTIAL` antara `catalog.ts` (TS) dan `turso.rs`/`commands.rs` (Rust); perangkat yang sudah dicabut di `perangkat_terdaftar` masih bisa login atau sync; akun massal (`akun-massal.ts`) melanggar aturan role/password.
5. **Switch DB & provider transport:** `TursoConfig.provider` ditebak dari URL (bukan eksplisit); perpindahan database lupa membersihkan tabel lokal (`every_local_table_is_classified_for_database_switch`); menyimpan config dengan token kosong menimpa token lama di vault `secrets.rs`.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Audit alur `login`, `bootstrap`, `change-password`, `two-factor`, `password-reset` (seluruh 7 aksi), `roles`, `operators`, `akun-massal`, `license`, `perangkat` di jalur Web (TS) maupun Desktop/Mobile (Rust).
  - Cek konsistensi `SUPERADMIN_ONLY`, `SENSITIVE_MUTATION_PERMISSIONS`, rate limit lintas IP/akun, CSRF/origin check (`request-origin.ts`, `request-security.ts`), HttpOnly/SameSite cookie, dan pencegahan token scrubbing di log/error.
  - Verifikasi `jejak_mutasi` & trigger append-only mencakup tabel sensitif baru dan tidak bisa dilewati jalur Web maupun Turso pipeline.
- **Bug Logika & Edge Case:**
  - Cek seluruh perbandingan waktu/kedaluwarsa token reset, sesi, 2FA, dan lisensi memakai waktu DB/server, bukan `new Date()` lokal.
  - Cek urutan indeks hasil migrasi (`INDEX_MIGRATIONS` & setelah `ensure_column` di `turso.rs`) serta sentinel `ensure_schema_current` agar database lama tidak terkunci.
  - Cek batas gagal push tidak membatalkan pull, dan `max_rev` selalu monoton (`unwrap_or(0).max(last_revision)`).
- **Integritas Sync & Lintas Platform:**
  - Cocokkan daftar tabel di `SNAPSHOT_TABLES` (`sync.rs`), `SNAPSHOT_SOURCES` (`turso.rs`), `DEVICE_LOCAL_SETTING_KEYS`, tabel cloud-only (`password_reset_request`, `app_mail_config`, `master_operator`), dan `CANONICAL_SYNC_ROUTES` (`sync.rs` ↔ `turso.rs`).
  - Cek guard halaman Web (`canAccessArea` → `/forbidden`) vs Mobile static export (`useEffect` → `router.replace("/dashboard")` / `/login`) serta tidak adanya `redirect("/forbidden")` di Mobile.
  - Cek TLS Android (`webpki-roots`, `ring::default_provider().install_default()` di `lib.rs`) dan `isMinifyEnabled = false`.
- **Kelengkapan & Konsistensi Fitur:**
  - Cek paritas perilaku & pesan galat antara Web, Desktop, dan Mobile untuk aktivasi lisensi, ganti database, cabut perangkat, lupa password (jalur email vs `in_app`), dan pembuatan akun massal.

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Logika domain bisnis payroll, keuangan, HRIS, absensi, akademik, inventaris, dan `web-public` (kecuali antarmuka RBAC/sync/session bersama).
- **Kriteria selesai:**
  1. Seluruh berkas di Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-01`/`T-22`/`T-28`.
  2. Status Klaster 1 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md) → keputusan pemilik diambil → perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`.
