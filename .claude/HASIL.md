# HASIL.md — hasil `bun run check`

- Waktu: 2026-12-20 21:24 WIB
- Commit: d40b83a (bersih, 0 berkas belum commit)
- Perintah: `bun run check` (root)
- Exit code: 0
- Status: **LULUS**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| :--- | :--- |
| 14 audit root (`schema`, `contract`, `sql`, `ui-guard`, `a11y`, `kontras`, `page-guard`, `dialog`, `route-guard`, `confirm`, `silent-catch`, `list-bound`, `command-guard`, `route-auth`) | lulus |
| `web-desktop` (`lint` 1381 berkas, `typecheck`, `test`, `test:rust` 724 lulus) | lulus |
| `mobile` (`lint` 824 berkas, `typecheck`, `test`, `test:rust` 28 lulus) | lulus |
| `web-public` (`lint` 301 berkas, `typecheck`, `test`) | lulus |

## Galat (maks 10, urutan kemunculan)
Tidak ada.

## Catatan
Durasi penuh 51m58s; seluruh 14 audit root dan ketiga workspace lulus dengan exit code 0.
