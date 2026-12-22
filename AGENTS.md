# AGENTS.md

Panduan ringkas agen AI untuk repo **Manajemen Sekolah** (offline-first 3-tier: Web Next.js, Desktop Tauri/Rust, Mobile Android Tauri/Rust, `crates/sekolah-sync-server`, dan `web-public`).
**Sumber kebenaran lengkap** ada di `CLAUDE.md` (tabel rujukan domain & aturan terbaru) dan `.agents/skills/absensi-sppg-rules/references/*.md` — **buka hanya berkas referensi milik domain yang sedang disentuh**, jangan dibaca sekaligus.

## Arsitektur & Batas Kanonik

- **`web-desktop/` adalah satu-satunya sumber kebenaran** kode bersama. `mobile/src/lib/**` dan modul Rust salinan di `mobile/src-tauri/src/mobile/**` dihasilkan `bun run sync:mobile` (`mobile/scripts/sync-frontend-lib.ts` & `sync-rust-modules.ts`) — jangan pernah menyunting salinan langsung. Berkas Mobile **non-sync** (`config.rs`, `secrets.rs`, `models.rs`, `mod.rs`, `lib.rs`, `build.rs`, `capabilities/default.json`, `Cargo.toml`, `BootstrapPanel.tsx`) wajib dicerminkan manual di kedua workspace; modul Rust baru untuk `sekolah-sync-server` wajib di-re-export di `crates/sekolah-core/src/lib.rs`.
- **3-tier via `sekolah-sync-server` (`server_aplikasi` / `KOSP2`) + `local_file`:** provider disimpan eksplisit di `TursoConfig.provider` (`server_aplikasi` | `local_file` | legacy `turso` | `self_hosted` yang hanya aktif saat debug atau feature `legacy-direct-db`), tidak pernah ditebak dari URL.
- **4 lapisan skema wajib identik** saat mengubah tabel tersinkron: `storage.rs` (SQLite lokal), `turso.rs` (DDL cloud + `SNAPSHOT_SOURCES` + push handler), `sync.rs` (`SNAPSHOT_TABLES` + `SNAPSHOT_TABLE_SCOPE` + `CANONICAL_SYNC_ROUTES`), dan `web-desktop/src/lib/db-schema.ts` + `db-migrations.ts` + `sync-schema.ts`.

## Perintah Utama

```bash
bunx biome format --write .  # format seluruh repo sebelum lint/cek
bunx biome check --write <berkas-TS/TSX-diubah>  # wajib bila edit import (termasuk organizeImports)
bun run sync:mobile       # salin kode bersama web-desktop -> mobile
bun run audit:schema      # validasi DDL 4 lapisan di SQLite nyata
bun run audit:contract    # route kanonik, snapshot, permission, command Tauri
bun run check:quick       # audit + lint + typecheck + test JS kedua workspace
bun run check             # check:quick + cargo test kedua workspace (hanya jika diminta user)
cargo test --manifest-path web-desktop/src-tauri/Cargo.toml --lib <modul>  # tes Rust terarah
```

## Disiplin Hemat Konteks & Anti Baca 2x

- **Jangan membaca utuh berkas >100 KB** (`turso.rs`, `inventory.rs`, `commands.rs`, `sync.rs`, `operational.rs`, `administration.rs`, `scanner.rs`, `db-migrations.ts`, `references/14-*.md`, dll.) — pakai `git grep` lalu `read_file` potongan baris (<=150 baris per blok). Jika perlu melacak banyak berkas besar sekaligus, delegasikan pencarian baris ke subagent `research`.
- **Anti baca 2x:** Baca blok yang akan disunting utuh sekali (tanpa terpotong), jangan membaca ulang baris yang sudah dibaca, dan jangan menyunting pakai CLI (`sed`) lalu `edit_file`.
- **Tes terarah (jangan jalankan semua tes):** Jangan menjalankan `cargo test` atau `bun run check` penuh kecuali diminta eksplisit oleh user. Jalankan hanya tes fitur, bug, atau modul yang baru ditambahkan/diubah (`bun test <file>.test.ts` dan `cargo test --manifest-path web-desktop/src-tauri/Cargo.toml --lib <modul>`).
- **Anti timeout & sintaks shell Windows:** Jangan jalankan `tsc --noEmit` atau `audit:contract` paralel saat kompilasi `cargo` berat sedang berjalan (perebutan CPU/disk di Windows). Jangan pakai `bunx --cwd <dir>` (dianggap nama paket npm); masuk folder dulu (`Set-Location <dir>; bunx ...`) atau gunakan parameter `cwd` tool.
- **Wajib Biome (format + import):** Selalu jalankan `bunx biome format --write .` dari root dan `bunx biome check --write <berkas-TS/TSX-diubah>` setelah menyunting kode (agar `organizeImports` lolos), lalu `bun run sync:mobile` ulang bila ada berkas bersama yang berubah sebelum cek akhir.
- **Jangan menjalankan `graphify`** (nonaktif karena sering error/hang).

## Disiplin Pra-Sunting & Paritas TS ↔ Rust

- **Higiene `.gitignore` sebelum build baru:** Setiap menambah workspace/tooling baru atau direktori artefak build (mis. root `Cargo.toml` → `/target/`, cache, log), WAJIB perbarui `.gitignore` SEBELUM menjalankan build/tes pertama dan cek `git status --short` agar folder besar tidak memacetkan `git add .` atau mengotori `.git/objects/`.
- **Pasangan versi skema:** Setiap menaikkan `CURRENT_SCHEMA_VERSION` / `REQUIRED_TABLE_COUNT` (`web-desktop/src/lib/db-schema.ts`), termasuk tabel cloud-only, WAJIB menaikkan `CLIENT_SCHEMA_VERSION` (`web-desktop/src-tauri/src/desktop/sync.rs`) serta memperbarui daftar versi di `web-desktop/src/lib/rbac/rbac-migration.test.ts` dan daftar tabel di `web-desktop/src/lib/server/operational/schema-consistency.test.ts` pada langkah yang sama lalu `bun run sync:mobile`.
- **Vektor tes tanpa tebakan:** Hitung nilai harapan vektor tes (hash/digest/encoding) dengan `bun -e` atau skrip deterministik terlebih dulu; jangan menebak string hasil dengan tangan.
- **Cek definisi sebelum menulis:** Verifikasi nama field tipe TS (`*Draft`), literal union UI (`IconName`), nama kolom/CHECK DDL (`app_role.id`, `master_operator.status`), serta **signature/helper/validasi Rust** (`hash_password_pbkdf2`, format ID `evt-<64-hex>`/`desktop-<64-hex>`, return `Option`/`Result`, `Clone`, `#[cfg(test)]`, `SPD001`, `email`/`no_hp`) sebelum menulis pemanggil atau fixture tes. Di Bun: mock `globalThis.fetch` pakai `as unknown as typeof fetch`, modul `server-only` pakai `mock.module("server-only", () => ({}))` sebelum `await import(...)`, dan `requestHost(req)` butuh header `host` eksplisit. Modul bersama non-`server-only` yang diimpor statis oleh tes (mis. `operator-admin.ts`) DILARANG mengimpor dari layanan `server-only` (mis. `keamanan.ts`); letakkan helper DB bersama di modul non-`server-only` lalu re-export dari layanannya.
- **Rust borrow, `obfstr!`, feature gate & urutan kunci JSON kembar:** Ikat nilai sementara fungsi ke variabel `let` lokal sebelum meminjam `&s` ke struct literal (`E0716`), **kecuali `obfstr!(...)`** yang wajib dipakai inline agar tidak jatuh di semicolon. Hanya pasang `#[cfg(feature = "tauri-runtime")]` pada kode yang benar-benar mengimpor `tauri::*`. Saat mem-gating modul/fitur dengan `#[cfg(feature = "...")]`, grep juga brace-import (`use super::{..., mod_name}`) dan deklarasikan feature di `[features]` `Cargo.toml` tiap crate pemakai (`crates/sekolah-core`, `web-desktop/src-tauri`, `mobile/src-tauri`). Untuk string JSON vektor kembar TS ↔ Rust, susun urutan kunci eksplisit atau bandingkan via `serde_json::Value`.
- **Biome import sorting:** `biome format --write` tidak mengurutkan import; jalankan `bunx biome check --write <berkas-TS/TSX-diubah>` sebelum `bun run sync:mobile` agar `bun run lint` tidak gagal `organizeImports`.
- **Edit unik & verifikasi biner segar:** Sertakan konteks unik saat menyunting berkas besar; saat memverifikasi string/obfuskasi (`obfstr!`) di hasil kompilasi, cek artefak terbaru berdasarkan timestamp (bukan `.rlib` lama di `target/debug/deps/`).

## Invarian Keras (Dilarang Dilanggar)

1. **Gateway wajib:** UI tidak pernah memanggil `invoke()` atau `fetch("/api/...")` langsung; selalu lewat `src/lib/gateways/*`.
2. **Static export:** `src/app/api/**/route.ts` DILARANG mengekspor `GET` (pakai `POST /.../query`).
3. **RBAC, Registrasi Command & Sesi SPA:** Setiap `#[tauri::command]` wajib cek sesi/izin (`require_permission`/`require_any_permission`) dan didaftarkan di **3 tempat per workspace** (`lib.rs`, `build.rs`, `capabilities/default.json`) serta dipanggil dari `src/lib/gateways/*`. Halaman privat Web/Desktop wajib `canAccessArea` → `/forbidden`, Mobile pakai `useEffect` → `router.replace("/dashboard" | "/login")`. Setelah Rust mengosongkan sesi (mis. migrasi 3-tier), UI wajib memanggil `logout()` dari `useAuth()` agar memori `desktop-session-store` ikut bersih.
4. **Sync & Outbox:** Mutasi lokal + outbox wajib satu transaksi; hanya route di `CANONICAL_SYNC_ROUTES`; mutasi kosong = `conflict`; kunci payload absen = tidak berubah; `delete_missing` hormati `desktop_entity_revision` & pending outbox; tanpa `UNIQUE` bisnis di tabel tersinkron (pakai `assert_unique`); validasi Zod `.strict()` & enum/MIME di Rust sebelum tulis lokal; `SNAPSHOT_SOURCES` == `SNAPSHOT_TABLES` == `SNAPSHOT_TABLE_SCOPE`; di `sync_pull` wajib filter `pulse` & `tombstones` sesuai izin, pertahankan seluruh metadata (`appendCursors`, `appendTruncated`, `windows`, `tombstoneCursor`, `partialKeys`), dan saring kunci sensitif `setting_gex_system` (`is_excluded_from_pull_setting`).
5. **Paritas & Format:** Aturan bisnis dieja kembar TS ↔ Rust dengan tes vektor kembar; argumen IPC Tauri pakai `camelCase` di JS; doc comment `///` selalu SEBELUM `#[tauri::command]`; jangan slice byte `&s[a..b]` di Rust (pakai `.chars()`); tanggal operasional selalu WIB `date('now','+7 hours')`; uang integer/`rust_decimal` (bukan float); QR personil format `id|token`.
6. **Keamanan, Deploy & Android:** Kredensial hanya di vault terenkripsi (token kosong saat simpan = pertahankan lama); timestamp reset password/2FA dari DB `datetime('now')`; error TOTP tidak boleh jatuh ke fallback offline; paket Windows DILARANG mengompilasi/menyematkan `coraza-coreruleset` (false positive Windows Defender — lihat `references/10-deploy-web-dan-lisensi.md`); Android `isMinifyEnabled = false`, `webpki-roots` + `ring`, simpan berkas via SAF `android_fs_async()` (cek `isDesktopRuntime()` sebelum `showSaveFilePicker`), cleanup kamera di `useEffect(() => () => stopCamera(), [])`.
7. **Audit gate & Aset:** DILARANG melonggarkan/whitelist `scripts/audit-*.ts`; overlay layar penuh (`fixed inset-0`) wajib `<Modal>` atau `<dialog>` native (bukan `<div role="alertdialog">`); aset 3D/visual offline di `public/3d/` tanpa CDN; base JSX dark mode, tema terang via `globals.css`.
8. **Playwright (`web-desktop/` saja):** credential hanya dari `.env.test`, selector `#id`, pakai `storageState`, mock API berbayar/rate-limit, tidak dimasukkan ke `bun run check`.

Detail per domain (auth/2FA, lisensi, payroll, keuangan/inventaris, HRIS, absensi/KBM, PMB, Android, 3D) lihat indeks di `CLAUDE.md` dan `.agents/skills/absensi-sppg-rules/references/*.md`.

## Skill Bantu

- **antislop (Manual Only):** Jangan muat/jalankan otomatis; aktifkan hanya saat user memanggil `/antislop` atau `jalankan-antislop`.
- **ponytail:** Tulis perubahan terkecil yang menyelesaikan tugas (YAGNI, reuse helper yang ada). Lihat `.agents/rules/ponytail.md` & `.agents/skills/ponytail*/`.
- **context7:** Gunakan MCP `context7_context7` hanya untuk API baru/asing atau error versi spesifik (lihat `.agents/rules/context7.md`).
