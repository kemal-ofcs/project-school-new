# HASIL.md — hasil `bun run check`

- Waktu: 2026-12-22 23:39 WIB
- Commit: 9c6db0a (+ 9 berkas berubah, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 0
- Status: **LULUS**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| :--- | :--- |
| 14 audit root (`schema`, `contract`, `sql`, `ui-guard`, `a11y`, `kontras`, `page-guard`, `dialog`, `route-guard`, `confirm`, `silent-catch`, `list-bound`, `command-guard`, `route-auth`) | lulus |
| `web-desktop` (`lint` 1402 berkas, `typecheck`, `test`, `test:rust` 750 lulus) | lulus |
| `mobile` (`lint` 839 berkas, `typecheck`, `test`, `test:rust` 28 lulus) | lulus |
| `web-public` (`lint` 301 berkas, `typecheck`, `test`) | lulus |

## Galat (maks 10, urutan kemunculan)
Tidak ada.

## Catatan
Durasi penuh 1h24m59s; seluruh 14 audit root dan ketiga workspace lulus dengan exit code 0.
Perbaikan sebelum lulus:
- `EmergencyResetPanel.tsx`: ganti `text-white` menjadi `text-on-accent` pada tombol `bg-rose-500` agar lolos `audit:kontras`.
- `MigrasiServerAmanBanner.tsx` & `PasangServerKosp2Form.tsx`: ubah `res.totalUnsynced === 0` menjadi `res?.totalUnsynced === 0` agar lolos `tsc --noEmit`.
