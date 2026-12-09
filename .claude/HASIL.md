# HASIL.md — hasil `bun run check`

- Waktu: 2026-12-10 04:59 WIB
- Commit: 3d52419 (+ 33 berkas berubah/baru, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 1
- Status: **GAGAL**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| --- | --- |
| Audit root (14 skrip) | lulus |
| `web-desktop` (`bun run check`) | lulus |
| `mobile` (`bun run check`) | lulus |
| `web-public` (`bun run check`) | GAGAL (`bun test`) |

## Galat (maks 10, urutan kemunculan)
1. `web-public/src/lib/services/halaman-unit.test.ts:60` — `web-public` (`bun test`): `alamat halaman unit > daftar rute terpakai sama dengan folder src/app` gagal karena rute `kebijakan-privasi` dan `privacy-policy` belum ada di daftar ekspektasi.

## Catatan
- `web-desktop` `cargo test`: 689 passed, 0 failed.
- `mobile` `cargo test`: 28 passed, 0 failed, 662 filtered out.
- `web-public` `bun test`: gagal hanya pada 1 kasus di `halaman-unit.test.ts` (7 pass, 1 fail).
