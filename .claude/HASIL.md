# HASIL.md — hasil `bun run check`

- Waktu: 2026-11-29 14:55 WIB
- Commit: 1c6b0e9 (+ 1 berkas berubah, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 0
- Status: **LULUS**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| :--- | :--- |
| `audit:schema` (`scripts/schema-audit.ts`) | Lulus |
| `audit:contract` (`scripts/audit-sync-contract.ts`) | Lulus |
| `audit:sql` (`scripts/audit-sql.ts`) | Lulus |
| `audit:ui-guard` (`scripts/audit-ui-guard.ts`) | Lulus |
| `audit:a11y` (`scripts/audit-a11y.ts`) | Lulus |
| `audit:kontras` (`scripts/audit-kontras.ts`) | Lulus |
| `audit:page-guard` (`scripts/audit-page-guard.ts`) | Lulus |
| `audit:dialog` (`scripts/audit-dialog.ts`) | Lulus |
| `audit:route-guard` (`scripts/audit-route-guard.ts`) | Lulus |
| `audit:confirm` (`scripts/audit-confirm.ts`) | Lulus |
| `audit:silent-catch` (`scripts/audit-silent-catch.ts`) | Lulus |
| `audit:list-bound` (`scripts/audit-list-bound.ts`) | Lulus |
| `audit:command-guard` (`scripts/audit-command-guard.ts`) | Lulus |
| `audit:route-auth` (`scripts/audit-route-auth.ts`) | Lulus |
| `web-desktop` (`lint` + `typecheck` + `test` + `test:rust`) | Lulus |
| `mobile` (`lint` + `typecheck` + `test` + `test:rust`) | Lulus |
| `web-public` (`lint` + `typecheck` + `test`) | Lulus |

## Galat (maks 10, urutan kemunculan)
Tidak ada.

## Catatan
- `web-desktop`: Biome `1123` berkas, `cargo test` `626 passed; 0 failed`.
- `mobile`: Biome `661` berkas, `cargo test` `627 passed; 0 failed`.
- `web-public`: Biome `151` berkas, seluruh unit test lulus.
