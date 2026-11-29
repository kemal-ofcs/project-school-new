# Fase 2 — Autentikasi & sesi

Induk: `../prd-audit-keamanan.md`. Rujukan: `references/01` §4, `references/09`, `15` (wali).

## Titik masuk

Web: `api/auth/{login,session,bootstrap,provisioning-status}`, `api/password-reset`,
`api/license/*`. Desktop/Mobile: `desktop_login`, `desktop_logout`, `desktop_bootstrap_*`,
`desktop_password_reset_*`, `desktop_password_recovery_with_code`. Portal: `api/wali/{masuk,keluar,
minta-otp,ganti-password}`, `api/pmb/status/*`.

## Wajib diperiksa

1. Hash password (algoritme, parameter, perbandingan waktu-konstan), kebijakan password TS = Rust.
2. Rate limit login: per akun DAN per alamat, atomik (klaim `references/01` §4), tidak bisa
   dilewati dengan variasi huruf besar/spasi pada username.
3. Enumerasi akun: pesan dan waktu respons sama untuk akun ada/tidak ada (login, lupa password,
   OTP wali, cek status PMB).
4. Login offline: vault identitas offline, akun yang dinonaktifkan/diganti password di cloud
   berapa lama masih bisa login offline; TOTP ditolak offline (`TOTP_REQUIRED_ONLINE`).
5. TOTP: jendela, pemakaian ulang kode dalam jendela yang sama (replay), kode cadangan sekali pakai,
   enrol paksa per role.
6. Lupa password: token sekali pakai 30 menit, hash di DB, jalur `in_app` vs email konsisten
   empat implementasi, persetujuan tidak bisa dilakukan peminta sendiri.
7. Sesi: rotasi ID setelah login, pencabutan saat role/izin berubah (`references/01` "session
   revocation"), logout menghapus sesi di server, masa berlaku, cookie (`secure` hanya di
   produksi: cek deploy self-host HTTP LAN).
8. Bootstrap: `KOS_SETUP_TOKEN` Web; jendela bootstrap Desktop (`ensure_bootstrap_window_open`)
   tidak bisa dibuka ulang setelah Superadmin ada.
9. Lisensi: `api/license/install` tanpa sesi saat lisensi tidak aktif: tidak bisa dipakai menimpa
   lisensi aktif, tidak membocorkan kode perangkat ke orang luar.
10. Sesi wali (`sppg_wali`): terpisah total dari sesi staf, OTP dibatasi, ganti password butuh
    password lama/OTP.

## Kriteria penerimaan

- Tabel hasil per butir di register; tiap kegagalan punya tes yang gagal bila dibuka lagi.
- Uji lokal: 20 login salah beruntun dari 2 alamat berbeda ke satu akun terkunci sesuai kebijakan.
- Akun dinonaktifkan di cloud tidak bisa login di perangkat yang sudah sync (sebut batas waktu bila
  offline, sebagai keputusan pemilik).

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 2.1 | Audit butir 1–10 → laporan | keputusan pemilik |
| 2.2 | Perbaikan TS + Rust kembar | `bun test` berkas auth, `cargo test turso::totp`/`commands` |
| 2.3 | Sync Mobile | grep literal di salinan |
