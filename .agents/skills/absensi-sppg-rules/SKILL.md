---
name: absensi-sppg-rules
description: >
  Indeks standar arsitektur, keamanan, sync dua arah, Android/Web/Desktop, UI 3D, dan gerbang kualitas
  proyek Manajemen Sekolah (Absensi SPPG). Muat HANYA berkas references/*.md milik domain yang sedang disentuh.
---

# Absensi SPPG — Indeks Aturan & Referensi Domain

Aturan inti ringkas sudah ada di `AGENTS.md` (selalu aktif) dan indeks lengkapnya di `CLAUDE.md`. **Jangan membaca seluruh `references/*.md` sekaligus** — buka hanya berkas referensi milik domain yang sedang diubah.

## 1. Pilar Wajib & Disiplin Hemat Konteks

1. **Zero Guesswork:** Jangan menebak nama tabel, kolom, constraint, route outbox (`CANONICAL_SYNC_ROUTES` di `web-desktop/src-tauri/src/desktop/sync.rs`), atau daftar snapshot (`SNAPSHOT_TABLES` di `sync.rs` & `SNAPSHOT_SOURCES` di `turso.rs`). Verifikasi langsung ke kode dengan `git grep` + `read_file` per potongan baris (`<=150` baris/blok).
2. **Konservasi Struktur:** Dilarang menghapus atau merombak arsitektur, tabel, gateway, atau alur stabil tanpa persetujuan eksplisit user.
3. **Reuse First:** Cek helper yang sudah ada di `@/lib/gateways/*`, `@/lib/services/*`, `@/lib/validations/*`, dan backend Rust sebelum menulis kode baru.
4. **Anti Baca 2x:** Jangan membaca utuh berkas >100 KB (`turso.rs`, `inventory.rs`, `commands.rs`, `sync.rs`, `operational.rs`, `administration.rs`, `scanner.rs`, `db-migrations.ts`). Untuk penelusuran lintas banyak berkas besar, delegasikan ke subagent `research`.
5. **Paritas & Delta Verification:** Setiap perubahan kode bersama di `web-desktop/` wajib disinkronkan via `bun run sync:mobile`. Verifikasi penuh (`bun run check` / `check:quick`) dijalankan **hanya sekali di akhir** setelah seluruh perubahan selesai (atau via `jalankan-check`).

## 2. Peta Referensi Domain (`references/`)

Buka **hanya** berkas yang relevan dengan tugas saat ini:

| Domain | Berkas |
|---|---|
| Vault Argon2id/AES-GCM, zero-secret build, RBAC, rate limit | [references/01-bootstrap-and-security.md](references/01-bootstrap-and-security.md) |
| Outbox, idempotensi, route kanonik, atomic receipt, empty-cloud safety | [references/02-sync-canonical-and-outbox.md](references/02-sync-canonical-and-outbox.md) |
| Konsistensi skema 4 lapis (DDL lokal, cloud, sync, Zod), rekonsiliasi shift | [references/03-schema-4layer-consistency.md](references/03-schema-4layer-consistency.md) |
| Kamera Android WebView, `webpki-roots` + `ring`, ProGuard R8, GPS cache | [references/04-hardware-and-android-lifecycle.md](references/04-hardware-and-android-lifecycle.md) |
| Shift malam, auto-alfa, koreksi admin, geofence | [references/05-business-logic-edge-cases.md](references/05-business-logic-edge-cases.md) |
| Payroll engine, PPh 21 TER, BPJS, `rust_decimal`, layered guards | [references/06-payroll-and-system-hardening.md](references/06-payroll-and-system-hardening.md) |
| Stack 3D offline-first (R3F, Spline, Motion, Rive, `detect-gpu`, Zustand) | [references/07-immersive-3d-ui-ux.md](references/07-immersive-3d-ui-ux.md) |
| Prioritas absensi, tarikan inkremental, gateway Mobile | [references/08-sync-arsitektur-lanjutan.md](references/08-sync-arsitektur-lanjutan.md) |
| Login, Superadmin pertama, Lupa Password, TOTP | [references/09-auth-provisioning-lupa-password-totp.md](references/09-auth-provisioning-lupa-password-totp.md) |
| Docker, paket Windows, lisensi, `web-public` berlisensi | [references/10-deploy-web-dan-lisensi.md](references/10-deploy-web-dan-lisensi.md) |
| Foto bukti, IP allowlist, verifikasi wajah, hari libur/whitelist | [references/11-keamanan-absensi-wajah-libur.md](references/11-keamanan-absensi-wajah-libur.md) |
| Build release, `gen/android`, SAF Android, WhatsApp, jalur data Mobile | [references/12-build-android-wa-mobile.md](references/12-build-android-wa-mobile.md) |
| Rasional audit gate (dilarang melonggarkan `scripts/audit-*.ts`) | [references/13-rasional-audit-gate.md](references/13-rasional-audit-gate.md) |
| Inventaris, jurnal, kasbon, cicilan, tagihan, nilai, e-Rapor, tutup buku | [references/14-keuangan-nilai-inventaris.md](references/14-keuangan-nilai-inventaris.md) |
| Konten publik & formulir/pembayaran PMB | [references/15-konten-publik-pmb.md](references/15-konten-publik-pmb.md) |
| Arsip teks domain terdahulu yang dipadatkan | [references/16-teks-asli-dipadatkan.md](references/16-teks-asli-dipadatkan.md) |
| Rapel gaji, unit & bel sekolah, notifikasi Telegram, PPh 21/BPJS per masa | [references/17-gaji-unit-telegram-pajak.md](references/17-gaji-unit-telegram-pajak.md) |
| HRIS kepegawaian (organisasi, kontrak, cuti, beban/SK, SP/keluar, kinerja) | [references/18-hris-kepegawaian.md](references/18-hris-kepegawaian.md) |
| Rincian aturan domain operasional & UI | [references/19-aturan-domain-rinci.md](references/19-aturan-domain-rinci.md) |
| Pola serangan keamanan & checklist pentest | [references/20-pola-serangan.md](references/20-pola-serangan.md) |
| Ringkasan kontrak sinkronisasi | [references/sync-contract.md](references/sync-contract.md) |

## 3. Gaya Komunikasi

- Gunakan markdown standar yang bersih dan ringkas tanpa emoji atau ikon dekoratif kecuali diminta eksplisit oleh user.
