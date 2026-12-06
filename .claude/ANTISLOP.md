# ANTISLOP.md — hasil antislop

- Waktu: 2026-12-06 17:22 WIB
- Commit: ec4e973 (+ 51 berkas berubah, belum commit)
- Berkas disunting: 9

## Disunting
- `web-desktop/src/app/nilai/page.tsx` — komentar — rapikan JSDoc & hapus em-dash/kapital berlebih
- `mobile/src/app/nilai/page.tsx` — komentar — ringkas JSDoc & hapus em-dash/kapital berlebih
- `web-desktop/src/components/nilai/rekapPdf.ts` — komentar — ringkas JSDoc pembuka
- `web-desktop/src/lib/services/grades.ts` — komentar — ringkas JSDoc modul & `deleteAssessment`
- `web-desktop/src/lib/services/nilai-akhir.ts` — komentar — hapus pemisah dekoratif `──`
- `web-desktop/src/lib/validations/nilai-akhir.ts` — komentar — hapus pemisah `──` & ringkas JSDoc
- `web-desktop/src/lib/validations/penilaian-rombel.ts` — komentar — ringkas JSDoc `saranBobotAwal`
- `web-desktop/src-tauri/src/desktop/grades.rs` — komentar — ringkas `///` & hapus em-dash/kapital berlebih
- `web-desktop/src-tauri/src/desktop/nilai_akhir.rs` — komentar — hapus pemisah `──` & ringkas doc

## Dilewati
- `.agents/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.gitignore`, `desktop-build.log` — konfigurasi agent, aturan, atau log
- `web-desktop/src/**/*.test.ts`, `mobile/src/**/*.test.ts` — berkas tes dan vektor uji
- `mobile/src/lib/**`, `mobile/src/components/nilai/**`, `mobile/src/types/**`, `mobile/src-tauri/src/mobile/**` — salinan turunan dari `web-desktop`

## Perlu tindakan
Sinkronisasi `bun run sync:mobile` sudah dijalankan ulang. Langkah berikutnya: format Biome lalu `jalankan-check`.
