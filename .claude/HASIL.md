# HASIL.md — hasil `bun run check`

- Waktu: 2026-11-29 13:55 WIB
- Commit: a8ae55d (+ 163 berkas berubah, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 1
- Status: **GAGAL**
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
| `web-desktop` (`lint`: `biome check .`) | GAGAL |
| `web-desktop` (`typecheck` + `test` + `test:rust`) | Tidak sempat jalan |
| `mobile` (`check`) | Tidak sempat jalan |
| `web-public` (`check`) | Tidak sempat jalan |

## Galat (maks 10, urutan kemunculan)
1. `web-desktop/scripts/capture-promosi.ts:1` — `web-desktop:lint`: urutan import belum diurutkan Biome (`assist/source/organizeImports`)

## Catatan
- Seluruh 14 audit root lulus (termasuk `audit:command-guard` 944 command, 0 pelanggaran dan `audit:route-auth` 415 handler, 0 pelanggaran).
- `web-desktop` (`biome check .`) mencatat 1 error pada `web-desktop/scripts/capture-promosi.ts:1` (urutan import) dan 12 warning `noExplicitAny` pada `web-desktop/scripts/seed-demo-promosi.ts`.
