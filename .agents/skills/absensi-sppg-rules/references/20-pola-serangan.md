# 20. Pola serangan per stack (checklist audit keamanan)

Dibuka oleh skill `audit-lalu-perbaiki` untuk setiap audit keamanan, "cari celah", atau "apakah
aman dari hacker". Register temuan ada di `prd-audit-keamanan/temuan.md` (T-01..T-61); keputusan
yang sudah `Diterima` di sana tidak ditawarkan ulang, cukup disebut nomornya.

Cara pakai: untuk area yang diaudit, ambil baris yang relevan. **Di mana** = tempat yang di-Grep
dulu; **Celah** = yang dicari; **Invarian** = yang harus tetap benar (melanggarnya = temuan). Setiap
kelas dicatat di laporan, termasuk yang bersih.

Uji aktif (curl, skrip, emulator) HANYA ke `localhost`/emulator dengan data seed, dan hanya untuk
dugaan Tinggi/Kritis (keputusan Q-5). Tidak pernah ke server produksi atau milik orang lain.

## 1. Database & penyimpanan

| Kelas | Di mana | Celah | Invarian |
|---|---|---|---|
| SQL injection TS | `src/lib/services/**`, `src/app/api/**` | `${…}` berisi input di string SQL | Nilai lewat `args`; yang dirangkai hanya konstanta, daftar `?`, atau angka hasil `Math.min/max` (`audit:sql`) |
| SQL injection Rust | `format!(` + `WHERE/LIKE/SET/VALUES` di `src-tauri/src/desktop/*.rs` | Nilai dari `text(filter, …)` ditempel, walau di-escape `''` | `params![…]`/`rows_as_json_dengan`; escape `''` hanya sisa lama (T-59) |
| Port & kredensial DB | `deploy/docker-compose.yml`, `Caddyfile`, `.env.example` | Port 8080 terbuka, `sqld` tanpa `SQLD_AUTH_JWT_KEY`, token lewat HTTP polos | Port tertutup; Desktop/Mobile lewat HTTPS proxy atau VPN (T-60) |
| Secret di bundle/git | `NEXT_PUBLIC_*`, `git ls-files`, berkas `public/` | Token Turso/WA/Telegram di klien atau ter-commit | Hanya `NEXT_PUBLIC_SPPG_RUNTIME`/`SITE_URL`; config dibaca tulis-saja (`hasApiKey`, `authTokenSaved`) |
| Hak akses DB berlebih | `turso.rs`, `buat-token-database.mjs` | Token penuh di setiap perangkat | Diterima T-01 (mitigasi: trigger append-only, `jejak_mutasi`, `perangkat_terdaftar`) |
| Cadangan | `portability.rs`, `deploy/cadangkan.sh`, `Cadangkan.cmd` | Ekspor tanpa frasa sandi, restore oleh non-Superadmin, trigger/view dari berkas | Frasa sandi wajib (T-19), ekspor + restore Superadmin (T-50, T-55), `bersihkan_objek_skema` (T-51), jadwal harian + salinan luar server (T-61) |

## 2. Autentikasi, sesi, hak akses

| Kelas | Di mana | Celah | Invarian |
|---|---|---|---|
| Route/command tanpa penjaga | `src/app/api/**/route.ts`, `#[tauri::command]` | Handler tanpa `requireWebPermission`/`require_permission` | `audit:route-auth`, `audit:command-guard`; pra-login hanya dengan `aksesPublik("alasan")`/`akses_publik("alasan")` |
| IDOR | Route/command yang menerima `id_*` | Data orang lain lewat ganti id | Portal wali: `id_siswa` HANYA dari sesi (`wali-session.ts`); "diri sendiri" dari sesi, tidak dari payload |
| Naik hak akses | `role-admin.ts`, `turso.rs::set_role_permissions`, `catalog.ts` | Admin memberi dirinya izin Superadmin, restore hub buatan | `SUPERADMIN_ONLY_PERMISSIONS` kembar TS ↔ Rust, dibuang saat simpan role; command operator/role `wajib_superadmin` (T-31) |
| Pemisahan tugas | Gerbang batal/setujui (kasbon, kuitansi, PMB, reset password) | Pelaku menyetujui atau membatalkan catatannya sendiri | `pembatal_ditolak`, `pemutus_kasbon_ditolak`, `RESET_TARGET_IZIN_LEBIH_SQL` (T-24, T-33, T-39, T-41) |
| Brute force | `login-rate-limit.ts`, `web-public/.../rate-limit.ts` | Batas hanya per IP; login sukses mereset kuota orang lain | Per IP + per akun/nomor (T-25, T-42, T-52); kunci IP dari entri XFF paling kanan |
| Hash password | `auth/password.ts`, `turso.rs::verify_password` | MD5/SHA/teks polos, iterasi rendah | PBKDF2-SHA256 600.000 atau Argon2; minimum 100.000, tanpa fallback teks polos (T-23) |
| Kekuatan password | `validatePasswordStrength`, `aturanPasswordWali` | Password bisa ditebak dari dokumen (NIS, NISN, tanggal lahir) | Operator 12 karakter campur; wali 10, bukan hanya angka, tanpa NIS/NISN |
| Sesi | `session-store.ts`, `wali-auth.ts`, `web-session.ts` | Sesi hidup setelah ganti/reset password atau akun nonaktif | Token di-hash; cookie `httpOnly`+`sameSite=lax`+`secure`; dicabut saat ganti/reset password (T-53) dan pegawai keluar |
| 2FA / OTP | `security/totp.ts`, `turso.rs` (TOTP), `wali_otp` | Kode dipakai ulang, gagal 2FA jatuh ke offline, OTP tanpa batas percobaan | `totp_last_step` (T-26); batas percobaan + kedaluwarsa OTP; balasan seragam untuk nomor ada/tidak (T-54) |
| Lupa password | `server/auth/password-reset.ts` + Rust | Setujui pengajuan sendiri, target berizin lebih | Lihat `references/09` |
| Offline login | `commands.rs` login, `sync.rs` snapshot | Akun nonaktif tetap masuk offline | Cache dihapus saat cloud memastikan nonaktif (T-27) |

## 3. Sisi klien & input

| Kelas | Di mana | Celah | Invarian |
|---|---|---|---|
| XSS | `innerHTML`, `dangerouslySetInnerHTML`, `insertAdjacentHTML` | Nama/keterangan masuk HTML tanpa escape | Hanya skrip tema dan template cetak yang memakai `esc`/`escapeAttr`; CSP tanpa `script-src` disengaja, jadi escape wajib |
| Tautan | `href={…}` dari data | `javascript:` di situs profil | Lewat `tautanLuar` (T-48) |
| CSRF | `assertSameOriginMutation` | Mutasi tanpa cek Origin | Tanpa header `Origin` = tolak; cookie `sameSite=lax` |
| Open redirect | `searchParams.get("next"/"redirect")` | Pengalihan ke host luar | Tidak ada parameter tujuan pasca-login |
| Upload | Foto, berkas PMB/HRIS, sampul | SVG/HTML berbaju gambar, ukuran tanpa batas | MIME persis CHECK, magic bytes di portal publik, batas KB; dilayani `nosniff` dari database (T-47) |
| Injeksi formula | `excel-export.ts`, `xlsx.ts` | Sel `=`, `+`, `-`, `@` dijalankan Excel | `netralkanFormula` di CSV (T-44); `.xlsx` memakai `inlineStr` |
| Path traversal | `desktop_save_file`, command bertipe `path`/`file_name` | `../`, ekstensi `.exe` | Nama dibersihkan, 14 ekstensi, 50 MB (T-07) |

## 4. API, logika bisnis, infrastruktur

| Kelas | Di mana | Celah | Invarian |
|---|---|---|---|
| Mass assignment | Zod di route, `draft: Value` di Rust | Field `is_superadmin`, `status` ikut tersimpan | Zod `.strict()`; Rust membaca field satu per satu |
| Race condition | Pembayaran, titipan, stok, nomor kuitansi | Dua permintaan serentak menggandakan uang/stok | Transaksi `write` libSQL / transaksi rusqlite; saldo dan stok selalu diturunkan, tidak disimpan |
| Logika bisnis | Presensi kelas, honor JP, nilai, kasbon | Sesi fiktif, tanggal lampau, nilai setelah kunci | Cakupan dari sesi + `*.manage_all` (T-32, T-34, T-36, T-40) |
| Jam perangkat | `scanner.rs`, `time_policy.rs` | Jam OS dimundurkan sebelum scan | Jam acuan dari sync + `Instant`, tolak selisih > 5 menit (T-02) |
| SSRF | `wa-provider.ts`, `url_gateway_ditolak` | URL gateway ke loopback/169.254/sqld internal | Validasi host kembar TS ↔ Rust, redirect tidak diikuti (T-45) |
| DoS | `readJsonBody`, `bacaJsonBerbatas`, daftar data | Body raksasa, `limit` tanpa batas | Body dibatasi (bawaan 2 MB); `audit:list-bound`; tidak ada `request.json()` mentah |
| Bocoran galat | `toApiErrorResponse`, `console.error` | Stack trace, path, SQL ke klien | Galat tak terduga dibalas 500 umum (T-46); secret tidak pernah dicetak |
| Header/TLS | `next.config.ts` kedua situs, `Caddyfile` | Tanpa `X-Frame-Options`/`nosniff`/HSTS | Header ada di kedua Next; HSTS lewat `KOS_HSTS` hanya untuk sertifikat resmi (T-56) |
| CORS | Grep `Access-Control-Allow` | Wildcard di endpoint bersesi | Tidak ada header CORS sama sekali |
| Lisensi | `license/install`, `license-gate.ts` | Lisensi diganti tanpa login | Tanda tangan Ed25519; mengganti lisensi aktif menuntut Superadmin |

## 5. Khusus stack ini

| Kelas | Di mana | Celah | Invarian |
|---|---|---|---|
| Next.js `proxy.ts` | `web-public/src/proxy.ts` | Otorisasi diletakkan di proxy (bisa dilewati) | Proxy hanya untuk lisensi dan membuang header kiriman klien; izin selalu di handler |
| Static export | `src/app/api/**` | `GET` handler tidak ikut export | Hanya `POST`/`PUT`/`PATCH`/`DELETE` |
| Tauri IPC | `capabilities/*.json`, `build.rs`, `tauri.conf.json` | Command tanpa sesi bisa dipanggil skrip WebView | Gate command; `freezePrototype`; CSP Desktop ketat, emulator hanya di `devCsp` Mobile (T-58) |
| Tauri buka URL | `desktop_open_external_url` | Skema `file:`/`ms-msdt:` | Skema dibatasi |
| Vault perangkat | `secrets.rs` | Token database terbaca dari folder profil | AES-256-GCM + kunci di keychain OS; Android = sandbox (T-22) |
| Sync | `sync.rs`, `turso.rs` handler push | Outbox memalsukan baris, UPDATE tabel append-only | Kunci payload = kunci `SnapshotTable`; trigger append-only cloud ber-`WHEN` (T-04) |
| Android | `AndroidManifest.xml`, `patch-android-release.ts` | `allowBackup`, cleartext, berkas di penyimpanan bersama | `allowBackup="false"`; berkas lewat SAF `android_fs_async()`; jangan sunting `gen/android` tangan |
| Rust umum | `&s[a..b]` pada string | Panik di tengah karakter multibyte | Pakai `chars()`/`split` (lihat `CLAUDE.md`) |

## 6. Dependensi & rantai pasok

- `bun audit` di `web-desktop`, `mobile`, `web-public`; `cargo audit` di kedua `src-tauri`.
  Yang tertahan dan alasannya: memori `dependency-upgrade-blockers`, T-13/T-14/T-57.
- Image Docker dikunci versinya (`libsql-server:v0.24.33`); skill/plugin pihak ketiga dibaca isinya
  sebelum dipasang dan tidak menjalankan server/skrip tanpa persetujuan pemilik.
