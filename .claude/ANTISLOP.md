# ANTISLOP.md — hasil antislop

- Waktu: 2026-12-10 04:18 WIB
- Commit: 3d52419 (+ 24 berkas berubah/baru, belum commit)
- Berkas disunting: 1 (`web-desktop/src/components/PrivacyPolicyView.tsx`, disinkronkan ke `mobile`)

## Disunting
- `web-desktop/src/components/PrivacyPolicyView.tsx` — teks UI — mengganti `&mdash;` pada subjudul penyelenggara menjadi koma agar sesuai R-02.

## Dilewati
- `mobile/src/components/PrivacyPolicyView.tsx`, `mobile/src/lib/constants/privacy-policy.ts`, `web-public/src/lib/constants/privacy-policy.ts` — salinan hasil skrip sinkronisasi.
- `hak-cipta/pdf/*.pdf`, `hak-cipta/PB-UMKU Sekolah.pdf` — berkas PDF biner.
- `hak-cipta/*.html` — dokumen legal/PSE resmi yang terikat ke PDF hasil cetak.
- Berkas UI/skrip berubah lainnya (`login/page.tsx`, `PerangkatTerdaftarCard.tsx`, `SiteChrome.tsx`, `IsiKebijakanPrivasi.tsx`, `privacy-policy.ts`, `buat-pdf.mjs`, `gaya.css`) — sudah bersih dari komentar slop dan teks generik.

## Perlu tindakan
- Tidak ada (`bun run sync:mobile` dan `bunx biome format --write .` sudah dijalankan).
