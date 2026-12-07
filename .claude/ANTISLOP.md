# ANTISLOP.md — hasil antislop

- Waktu: 2026-12-07 18:24 WIB
- Commit: a39fe94 (+ 178 berkas berubah, belum commit)
- Berkas disunting: 1

## Disunting
- `web-desktop/src/app/scanner/page.tsx` — komentar — ganti karakter em dash (`—`) pada komentar cache GPS dengan koma.

## Dilewati
- `.claude/**` — direktori status/log kerja.
- `rencana-audit-2.md`, `rencana-audit-2/temuan.md` — dokumen audit, bukan kode/UI.
- `mobile/src/lib/**`, `mobile/src-tauri/src/mobile/**` — salinan hasil `bun run sync:mobile`.
- `*.lock`, `*.test.ts`, `*.test.tsx` — berkas kunci dan berkas tes/vektor.

## Perlu tindakan
- Sudah dijalankan: `bunx biome format --write .` dan `bun run sync:mobile` setelah penyuntingan.
