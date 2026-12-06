# HASIL.md — hasil `bun run check`

- Waktu: 2026-12-06 18:10 WIB
- Commit: ec4e973 (+ 52 berkas berubah, belum commit)
- Perintah: `bun run check` (root)
- Exit code: 101
- Status: **GAGAL**
- Log penuh: `.claude/check.log`

## Gate yang gagal
| Gate | Status |
| --- | --- |
| Audit skema, kontrak, SQL, UI/page/route/command guard | lulus |
| `web-desktop` lint (`biome check .`) | lulus |
| `web-desktop` typecheck (`tsc --noEmit`) | lulus |
| `web-desktop` test JS (`bun scripts/run-tests.ts`) | lulus |
| `web-desktop` test Rust (`cargo test`) | GAGAL |
| `mobile` check (`lint`, `typecheck`, `test`, `test:rust`) | tidak sempat jalan |
| `web-public` check | tidak sempat jalan |

## Galat (maks 10, urutan kemunculan)
1. `web-desktop/src-tauri/src/desktop/grades.rs:1186` — `cargo test`: `desktop::grades::tests::kuota_bobot_penilaian_100_persen_dan_sunting` panicked (`CommandError { code: "DESKTOP_INTERNAL_ERROR", message: "Data lokal Desktop tidak dapat diproses." }`)

## Catatan
660 tes Rust `web-desktop` lulus dan 1 gagal; `mobile` serta `web-public` belum sempat dijalankan karena rantai perintah berhenti di `web-desktop` `test:rust`.
