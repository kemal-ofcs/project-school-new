# Pedoman Kerja Agen AI (Ringkas)

Seluruh arsitektur, perintah, dan invarian teknis repo ini diringkas di `AGENTS.md` (inti) dan `CLAUDE.md` (indeks lengkap domain). Aturan rinci per domain berada di `.agents/skills/absensi-sppg-rules/SKILL.md` dan `.agents/skills/absensi-sppg-rules/references/*.md` — muat hanya referensi domain yang relevan dengan tugas saat ini.

## 4 Pilar Wajib

1. **Zero Guesswork:** Jangan menebak nama tabel, kolom, constraint, route outbox, atau payload; verifikasi langsung lewat `git grep` dan pembacaan potongan baris pada kode sumber (`storage.rs`, `turso.rs`, `db-schema.ts`, `sync-schema.ts`).
2. **Konservasi Struktur:** Jangan menghapus atau merombak arsitektur, tabel, gateway, atau alur stabil yang sudah ada tanpa konfirmasi eksplisit pengguna.
3. **Reuse First:** Cek helper, gateway, service, validasi, dan modul Rust yang sudah tersedia sebelum menulis fungsi baru.
4. **Paritas & Keamanan:** Terapkan validasi berlapis dan paritas TS ↔ Rust + tes vektor kembar + `bun run sync:mobile` pada setiap perubahan lintas platform; hormati disiplin hemat konteks (baca potongan baris untuk berkas >100 KB, delegasikan penelusuran baca-only besar ke subagent `research`).
