# HASIL.md — hasil `bun run check`

- Waktu: 2026-12-21 13:56 WIB
- Commit: 38ee0e8 (+ 14 berkas berubah, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 0
- Status: **LULUS**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| :--- | :--- |
| 14 audit root (`schema`, `contract`, `sql`, `ui-guard`, `a11y`, `kontras`, `page-guard`, `dialog`, `route-guard`, `confirm`, `silent-catch`, `list-bound`, `command-guard`, `route-auth`) | lulus |
| `web-desktop` (`lint` 1400 berkas, `typecheck`, `test`, `test:rust` 748 lulus) | lulus |
| `mobile` (`lint` 837 berkas, `typecheck`, `test`, `test:rust` 28 lulus) | lulus |
| `web-public` (`lint` 301 berkas, `typecheck`, `test`) | lulus |

## Galat (maks 10, urutan kemunculan)
Tidak ada.

## Catatan
Durasi penuh 1h6m43s; seluruh 14 audit root dan ketiga workspace lulus dengan exit code 0.
Perbaikan sebelum lulus:
- Antislop: `db_key.rs` (narasi langkah, panah `→`, em dash `—`) dan `patch-android-release.ts` (banner blok 4g).
- `DeviceSecurityNotice.tsx`: ganti `div[role="alertdialog"]` ke `<dialog>` native agar lolos `audit:dialog`.
- `operator-admin.ts` & `keamanan.ts`: pindah `assertNotCanaryUsername` ke `operator-admin.ts` (re-export di `keamanan.ts`) agar bebas `server-only`.
- `rbac-migration.test.ts` & `schema-consistency.test.ts`: tambahkan versi migrasi `95`, `96` dan 4 tabel v95/v96 (`app_security_canary`, `keamanan_log_kejadian`, `sync_device_session`, `pairing_enrollment_token`).
