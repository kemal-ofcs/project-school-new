---
trigger: always_on
description: Aturan pengujian terarah (hanya fitur/bug yang berubah) dan pemformatan wajib Biome.
---

## Tes Terarah & Pemformatan Biome

- **Jangan menjalankan seluruh suite tes (`cargo test` penuh atau `bun run check` penuh)** karena sangat lama — jalankan HANYA tes untuk fitur, bug, atau modul yang baru ditambahkan atau diubah:
  - Rust: `cargo test --manifest-path web-desktop/src-tauri/Cargo.toml --lib <nama_modul_atau_tes>`
  - TypeScript: `bun test <path/ke/file.test.ts>`
  - Jalankan `bun run check` / `cargo test` penuh HANYA jika user memintanya secara eksplisit.
- **Wajib format Biome:** Setelah menyunting kode TS/TSX/JSON, selalu jalankan `bunx biome format --write .` dari root sebelum menjalankan lint/typecheck/tes (lalu jalankan `bun run sync:mobile` bila ada berkas bersama di `web-desktop/src/` yang ikut terformat) agar tidak gagal di gerbang format/lint.
