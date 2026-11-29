# Fase 7 — Input & output tak tepercaya

Induk: `../prd-audit-keamanan.md`. Rujukan: `references/11` (foto, MIME), `15` (konten publik),
`DESIGN.md` hanya untuk konteks `web-public`.

## Wajib diperiksa

1. **XSS**: semua `innerHTML`/`dangerouslySetInnerHTML` (saat ditulis: `layout.tsx:46` skrip tema
   konstan, `cetak-a4.ts:101`, `kuitansi.ts:104`, `id-card-renderer.ts:948/976/1124`). Untuk tiap
   pemanggil `cetakDiAkar`/`cetakA4`: setiap nilai dari database lewat `esc`. Atribut `src`/`href`
   dari data (logo, tautan berita) tidak menerima `javascript:`.
2. **Konten CMS publik**: berita/halaman unit dirender sebagai teks atau HTML? Sanitasi di mana.
   Halaman publik dibaca siapa saja, jadi XSS di sini mengenai pengunjung dan admin yang
   mempratinjau.
3. **Upload**: foto siswa, foto absensi, konten gambar, berkas PMB, berkas sekolah, berkas
   pelamar: batas ukuran, MIME diperiksa dari isi (magic bytes), bukan dari nama; SVG ditolak.
4. **Injeksi formula** di ekspor `xlsx.ts`/`excel-export.ts`/CSV: sel yang diawali `=`, `+`, `-`,
   `@` dari data pengguna (nama siswa, keterangan) dinetralkan.
5. **Impor**: xlsx/CSV impor siswa, nilai, absensi offline: batas baris, validasi Zod `.strict()`,
   tidak ada `eval`, ukuran berkas.
6. **Portal publik `web-public`**: spam PMB (rate limit + honeypot), OTP flood ke nomor orang lain
   (biaya WA), enumerasi status PMB, `api/konten/gambar/[id]` tanpa batas laju.
7. **SSRF**: URL yang dimasukkan pengguna lalu di-fetch server/Rust (logo, webhook, Telegram,
   alamat database saat bootstrap `desktop_check_bootstrap_database`).
8. **Pesan galat**: tidak membocorkan SQL, path, token, atau stack ke klien.

## Kriteria penerimaan

- Tes: nama siswa `"><img src=x onerror=alert(1)>` tercetak sebagai teks di kuitansi, kartu, A4.
- Tes: ekspor sel `=HYPERLINK(...)` tersimpan sebagai teks.
- Unggahan `.svg` dan `.html` berganti nama `.jpg` ditolak di Rust dan TS.
- Gate `audit:ui-guard`/`audit:sql` tetap hijau; bila perlu gate baru `audit:html-sink`
  (setiap `innerHTML =` wajib berasal dari template yang hanya memakai `esc`).

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 7.1 | Audit butir 1–8 → laporan | keputusan pemilik |
| 7.2 | Perbaikan + tes per sink | `bun test` berkas |
