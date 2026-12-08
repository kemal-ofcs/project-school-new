# PRD & Rencana Teknis: Pairing Perangkat Terenkripsi + Persetujuan Superadmin

Dokumen ini adalah spesifikasi siap-eksekusi untuk fitur **onboarding perangkat Desktop & Mobile secara aman** tanpa mengekspos URL maupun Auth Token database ke staf/guru, lengkap dengan **antrean persetujuan Superadmin**.

Semua keputusan produk dan arsitektur di dokumen ini **sudah disetujui** dan siap langsung dikerjakan di sesi baru tanpa perlu analisis ulang dari awal.

---

## 1. Latar Belakang & Tujuan

### Masalah
1. Saat aplikasi Desktop/Mobile baru di-install, pengguna langsung diminta memasukkan lisensi lalu URL & Auth Token database secara manual (`BootstrapPanel.tsx`), serta menampilkan `serverOrigin` sebelum login.
2. URL dan Auth Token database bersifat rahasia (memberi akses penuh ke LibSQL melewati RBAC). Jika disebar lewat chat/catatan untuk pemasangan di seluruh PC/HP staf dan guru, risikonya sangat tinggi.
3. Di sisi lain, aplikasi Desktop & Mobile tetap harus **2-tier offline-first** dan mendukung strategi lisensi yang sudah ada (`LIS1`).

### Tujuan
1. Superadmin di perangkat utama (Desktop/Mobile) dapat membuat **Paket Kode Koneksi Terenkripsi (`KOSP1`)** berbentuk **QR Code + teks salin** beserta **PIN akses acak** berbatas waktu.
2. Perangkat staf/guru yang baru di-install cukup **Scan QR / Tempel Kode + masukkan PIN** → aplikasi mendekripsi di Rust, menanamkan kredensial ke Vault lokal terenkripsi (`secrets.rs`), dan mendaftarkan perangkat berstatus **`menunggu`**.
3. Superadmin (dari Desktop, Mobile, maupun Web) meninjau perangkat di menu **Perangkat Terdaftar** lalu menekan **Setujui** atau **Tolak**.
4. **URL database, Auth Token, dan isi kode enkripsi tidak pernah ditampilkan** di UI staf/guru maupun layar pra-login biasa.
5. **Lisensi (`app_license`) tidak berubah format (`LIS1`)**: ikut ditarik otomatis dari database begitu perangkat disetujui. *(Operasional lapangan: gunakan lisensi tanpa `--perangkat` untuk site-license, atau `--perangkat` khusus PC kantor tanpa `--kunci-mobile` agar HP guru bebas tanpa terblokir saat ganti HP/reinstall).*

---

## 2. Keputusan Final (Disetujui User)

| ID | Topik | Keputusan Final |
| :--- | :--- | :--- |
| **A** | Bentuk PIN pembuka enkripsi | **8 karakter acak mudah dibaca** format `XXXX-XXXX` dari alfabet 32-simbol tanpa karakter mirip (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). Input menormalisasi huruf kecil, spasi, dan tanda hubung (`-`). |
| **B** | Masa berlaku kode koneksi | Pilihan durasi saat generate: **15 menit** (bawaan, untuk 1 perangkat), **1 jam**, atau **24 jam** (pasang massal staf/guru). Kedaluwarsa diverifikasi terhadap **jam database cloud** (`strftime('%s','now')`), bukan jam lokal perangkat. |
| **C** | Perangkat lama saat rotasi token | Jika `kode_perangkat` sudah terdaftar berstatus **`disetujui`** dan **`dicabut_pada IS NULL`**, pairing ulang memakai kode baru langsung tetap **`disetujui`** (tanpa antre ulang). Hanya perangkat baru, pernah **`ditolak`**, atau pernah **`dicabut`** yang masuk antrean **`menunggu`**. |
| **D** | Sumber generate & konfirmasi password | Generate kode koneksi hanya dari **Desktop/Mobile Superadmin** dan **wajib konfirmasi ulang password Superadmin** lebih dulu (bukan dari Web, karena `.env` Web Docker sering memakai alamat internal `http://database:8080`). Aksi **Setujui / Tolak / Cabut / Pulihkan** tersedia untuk Superadmin di **Desktop, Mobile, dan Web**. |

---

## 3. Alur End-to-End

```mermaid
sequenceDiagram
    actor SA as Superadmin (Desktop/Mobile)
    participant DB as Cloud LibSQL
    actor Staf as Perangkat Baru (Desktop/Mobile)

    SA->>SA: Pengaturan → Perangkat → Buat Kode Koneksi
    SA->>DB: Verifikasi password Superadmin + ambil waktu cloud (epoch)
    SA->>SA: Rust baca TursoConfig dari Vault → enkripsi KOSP1 (AES-256-GCM + Argon2id + PIN XXXX-XXXX)
    SA-->>Staf: Tampilkan QR / teks KOSP1 + PIN (terpisah)

    Staf->>Staf: Layar pertama "Hubungkan ke Sekolah": Scan QR / Tempel Kode + PIN
    Staf->>Staf: Rust dekripsi KOSP1 di memori (Zeroizing), tolak jika salah PIN/format
    Staf->>DB: Cek superadmin_exists + cek exp >= strftime('%s','now')
    Staf->>DB: Upsert perangkat_terdaftar (baru/ditolak/dicabut → 'menunggu'; lama disetujui → tetap 'disetujui')
    Staf->>Staf: Simpan TursoConfig ke Vault lokal (TANPA pull snapshot jika 'menunggu')

    alt Status == 'menunggu'
        Staf->>Staf: Tampilkan layar "Menunggu Persetujuan Superadmin" (login & sync diblokir)
        SA->>DB: Superadmin klik "Setujui" atau "Tolak" (Desktop/Mobile/Web)
        Staf->>DB: Staf klik "Periksa Status"
        alt Disetujui
            Staf->>DB: Tarik app_license & snapshot awal
            Staf->>Staf: Buka layar Login (tanpa pernah tampilkan URL/token)
        else Ditolak / Dicabut
            Staf->>Staf: lepaskan(state) — hapus Vault, sesi, dan cache lokal
            Staf->>Staf: Kembali ke layar awal dengan pesan ditolak
        end
    else Status == 'disetujui' (rotasi token perangkat lama)
        Staf->>DB: Tarik app_license & snapshot
        Staf->>Staf: Langsung ke layar Login
    end
```

---

## 4. Spesifikasi Kriptografi Paket Pairing (`KOSP1`)

Modul baru: `web-desktop/src-tauri/src/desktop/pairing.rs` (didaftarkan di `desktop/mod.rs`, `mobile/src-tauri/src/mobile/mod.rs`, dan `filesToSync` pada `mobile/scripts/sync-rust-modules.ts`).

### Dependensi
Tidak perlu tambah crate baru. Kedua `Cargo.toml` sudah memiliki:
`aes-gcm = "0.10.3"`, `argon2 = "0.5.3"`, `rand_core = "0.6.4"`, `base64 = "0.22"`, `zeroize = "1.8.2"`.

### Format Biner & Teks
- Prefix teks: `KOSP1.` diikuti `BASE64_URL_SAFE_NO_PAD(bytes)`.
- Whitespace pada input kode dibuang sebelum validasi (aman jika terpotong baris baru saat disalin lewat chat).
- Struktur `bytes`:
  - `bytes[0]`: versi paket = `1u8`
  - `bytes[1..17]`: `salt` acak 16 byte (`OsRng`)
  - `bytes[17..29]`: `nonce` acak 12 byte (`OsRng`)
  - `bytes[29..]`: ciphertext AES-256-GCM + 16-byte authentication tag
- **KDF:** Argon2id (`Algorithm::Argon2id`, `Version::V0x13`, `m_cost = 65536` [64 MiB], `t_cost = 3`, `p_cost = 1`, output 32 byte) atas `normalize_pairing_pin(pin)` + `salt`.
  - *Catatan performa tes:* gunakan helper internal berparameter `Params` agar unit test bisa menguji baik vektor penuh maupun skenario banyak kasus tanpa terlalu lambat, sementara fungsi produksi selalu memakai konstanta `65536 / 3 / 1`.
- **AAD (Associated Authenticated Data):** `b"KOSP1"` + `[1u8]` (mencegah modifikasi versi/header).
- **Plaintext JSON (compact):**
  ```json
  {
    "p": "turso" | "self_hosted",
    "u": "libsql://...",
    "t": "eyJ...",
    "i": false,
    "e": 1796793600
  }
  ```
  - Tolak `provider == "local_file"` saat generate (mode berkas lokal tidak bisa dihubungkan perangkat lain).
  - Tolak `database_url` kosong atau gagal `normalize_database_url`.
  - Semua buffer plaintext JSON, PIN, kunci 32-byte, dan `auth_token` wajib dibungkus `Zeroizing<...>`.
- **Konstanta PIN & Durasi (kembar di TS `validations/perangkat.ts` & Rust `pairing.rs`):**
  - Alfabet PIN: `"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"` (32 karakter).
  - Panjang PIN ternormalisasi: `8` karakter (tampilan `XXXX-XXXX`).
  - Durasi yang diizinkan (menit): `[15, 60, 1440]` (default `15`). Nilai di luar daftar ditolak validasi (`VALIDATION_ERROR`).
  - Batas panjang teks kode pairing: maksimal `4096` byte.

---

## 5. Perubahan Skema Database (v84 → v85, Cloud-Only)

Tabel `perangkat_terdaftar` adalah tabel **cloud-only** (tidak ada di SQLite lokal `storage.rs` dan tidak masuk `SNAPSHOT_TABLES`).

### Kolom Baru pada `perangkat_terdaftar`
Tambahkan di `CREATE TABLE IF NOT EXISTS perangkat_terdaftar` dan migrasi database lama (`ensure_column` di Rust + `ALTER TABLE` di TS):
- `status_persetujuan TEXT NOT NULL DEFAULT 'disetujui'`
- `disetujui_pada TEXT`
- `disetujui_oleh TEXT`

> **Kenapa `DEFAULT 'disetujui'`:** seluruh perangkat yang sudah terdaftar sebelum upgrade v85 (dan perangkat pertama yang melakukan bootstrap manual) tetap langsung aktif tanpa terkunci.

### Daftar Berkas Skema yang Wajib Disinkronkan
1. `web-desktop/src/lib/db-schema.ts`: `CURRENT_SCHEMA_VERSION = 85`.
2. `web-desktop/src-tauri/src/desktop/sync.rs`: `CLIENT_SCHEMA_VERSION: i64 = 85`.
3. `web-desktop/src/lib/db-migrations.ts`:
   - Tambah 3 kolom di `CREATE TABLE IF NOT EXISTS perangkat_terdaftar` (~baris 3907).
   - Tambah blok migrasi v85 (`ALTER TABLE` kolom bila belum ada + insert `schema_migration` versi `85`, nama `'perangkat-persetujuan'`).
4. `web-desktop/src-tauri/src/desktop/turso.rs`:
   - Tambah 3 kolom di `CREATE TABLE IF NOT EXISTS perangkat_terdaftar` (~baris 4612).
   - Panggil `ensure_column` untuk ketiga kolom pada `perangkat_terdaftar` di jalur migrasi.
   - Tambah seed `schema_migration` untuk `(85, 'perangkat-persetujuan')` dan sentinel `(-2065, 'perangkat-persetujuan-v1')` setelah `-2064` (~baris 6627), serta daftar seed awal (~baris 5697).
5. `web-desktop/src/lib/rbac/rbac-migration.test.ts`: tambahkan `85` ke daftar versi migrasi (~baris 230).

---

## 6. Kontrak SQL Kembar, Service TS, & Logika Rust

### SQL Kembar (`web-desktop/src/lib/validations/perangkat.ts` ↔ `web-desktop/src-tauri/src/desktop/perangkat.rs`)
Semua SQL di bawah dieja **identik harfiah** di kedua bahasa dan diverifikasi tes:

- **`SQL_DAFTAR_PERANGKAT`:**
  Urutkan prioritas agar perangkat **`menunggu`** selalu muncul paling atas, disusul aktif (`disetujui`), lalu `ditolak` / `dicabut`:
  ```sql
  SELECT kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat,
         status_persetujuan, disetujui_pada, disetujui_oleh,
         dicabut_pada, dicabut_oleh, alasan_cabut
  FROM perangkat_terdaftar
  ORDER BY
    CASE
      WHEN dicabut_pada IS NOT NULL THEN 3
      WHEN status_persetujuan = 'menunggu' THEN 0
      WHEN status_persetujuan = 'disetujui' THEN 1
      ELSE 2
    END,
    terakhir_terlihat DESC
  LIMIT 500;
  ```
- **`SQL_SETUJUI_PERANGKAT`:**
  ```sql
  UPDATE perangkat_terdaftar
  SET status_persetujuan = 'disetujui',
      disetujui_pada = datetime('now', '+7 hours'),
      disetujui_oleh = ?,
      dicabut_pada = NULL,
      dicabut_oleh = NULL,
      alasan_cabut = NULL
  WHERE kode_perangkat = ?;
  ```
- **`SQL_TOLAK_PERANGKAT`:**
  ```sql
  UPDATE perangkat_terdaftar
  SET status_persetujuan = 'ditolak',
      dicabut_pada = datetime('now', '+7 hours'),
      dicabut_oleh = ?,
      alasan_cabut = ?
  WHERE kode_perangkat = ?;
  ```
- **`SQL_CABUT_PERANGKAT`** dan **`SQL_PULIHKAN_PERANGKAT`**:
  - `SQL_PULIHKAN_PERANGKAT` juga memulihkan `status_persetujuan = 'disetujui', disetujui_pada = datetime('now', '+7 hours'), disetujui_oleh = ?` (atau tetap `disetujui` saat pulihkan) agar perangkat yang dipulihkan tidak tersangkut di `ditolak`.
- **SQL khusus Rust (`perangkat.rs`):**
  - `SQL_AJUKAN_PERANGKAT`: dipakai hanya oleh `desktop_pair_device`:
    ```sql
    INSERT INTO perangkat_terdaftar (
      kode_perangkat, nama, platform, operator_terakhir,
      terakhir_terlihat, status_persetujuan, created_at
    ) VALUES (?, ?, ?, NULL, datetime('now', '+7 hours'), 'menunggu', datetime('now', '+7 hours'))
    ON CONFLICT(kode_perangkat) DO UPDATE SET
      nama = excluded.nama,
      platform = excluded.platform,
      terakhir_terlihat = excluded.terakhir_terlihat,
      status_persetujuan = CASE
        WHEN perangkat_terdaftar.status_persetujuan = 'disetujui'
             AND perangkat_terdaftar.dicabut_pada IS NULL
        THEN 'disetujui'
        ELSE 'menunggu'
      END,
      dicabut_pada = CASE
        WHEN perangkat_terdaftar.status_persetujuan = 'disetujui'
             AND perangkat_terdaftar.dicabut_pada IS NULL
        THEN NULL
        ELSE perangkat_terdaftar.dicabut_pada
      END;
    ```
    > Perhatikan: untuk perangkat yang sebelumnya `dicabut`, `dicabut_pada` sengaja tidak dihapus otomatis oleh `SQL_AJUKAN_PERANGKAT` (atau dibersihkan hanya bila Superadmin menekan **Setujui**), dan selama `status_persetujuan = 'menunggu'` perangkat tetap tertahan di layar tunggu — **jangan** sampai `dicabut_pada` membuat perangkat langsung di-wipe saat baru mengajukan ulang!
    > **Solusi bersih:** saat `SQL_AJUKAN_PERANGKAT` dijalankan ulang pada perangkat yang sebelumnya `ditolak` atau `dicabut`, reset `status_persetujuan = 'menunggu', dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL` **hanya setelah validasi kode pairing + PIN + masa berlaku lolos** (karena kode pairing + PIN baru hanya bisa dibuat oleh Superadmin sendiri!). Dengan begitu, perangkat masuk antrean `menunggu` dengan bersih dan tidak langsung ter-wipe sendiri sebelum Superadmin sempat meninjau.
  - `SQL_STATUS`:
    ```sql
    SELECT status_persetujuan, dicabut_pada FROM perangkat_terdaftar WHERE kode_perangkat = ? LIMIT 1;
    ```

### Penegakan Gerbang Persetujuan (Rust — `perangkat.rs` & `commands.rs`)
1. **`desktop_login`:**
   - **Online:** `perangkat::periksa_diizinkan(&state, &turso, Some(&operator.username))` (pengganti `periksa_tidak_dicabut`):
     - Jika `dicabut_pada IS NOT NULL` atau `status_persetujuan == 'ditolak'` → panggil `lepaskan(state)` lalu kembalikan error `DEVICE_REVOKED` / `DEVICE_REJECTED`.
     - Jika `status_persetujuan == 'menunggu'` → **tolak login** dengan kode `DEVICE_PENDING_APPROVAL` (tanpa menghapus vault, karena masih menunggu).
   - **Offline fallback:** `DEVICE_PENDING_APPROVAL`, `DEVICE_REVOKED`, dan `DEVICE_REJECTED` **WAJIB dikembalikan langsung** (seperti `TOTP_*`), TIDAK boleh jatuh ke fallback login offline! Selain itu simpan flag lokal non-rahasia `device_approval_pending = "1"` di `system_settings` saat pairing berstatus `menunggu`, dan tolak login offline maupun sync selama flag tersebut aktif (dihapus saat cloud memastikan `status_persetujuan == 'disetujui'`).
2. **`perangkat::tegakkan_sebelum_sync`:**
   - Tolak sync bila `device_approval_pending == "1"` atau cloud menjawab `status_persetujuan != 'disetujui'`.
   - Bila cloud menjawab `'ditolak'` atau `dicabut_pada IS NOT NULL`, langsung panggil `lepaskan(state)`.
3. **`desktop_get_bootstrap_status`:**
   - Tambahkan field `approvalStatus: "approved" | "pending" | "rejected" | "revoked" | null` (atau command khusus `desktop_get_device_approval_status`).
   - **Keamanan UI:** ganti `message` yang berasal dari error jaringan/Turso agar **tidak membocorkan URL/IP/domain database** pada layar pra-login, dan jangan tampilkan `serverOrigin` di UI non-Superadmin.

### Command Tauri Baru (Desktop & Mobile)
Wajib didaftarkan di **KEDUA workspace** (`lib.rs`, `build.rs`, `capabilities/default.json`, dan `permissions/autogenerated/<nama>.toml`):

| Command | Otorisasi | Parameter (camelCase JS) | Hasil |
| :--- | :--- | :--- | :--- |
| `desktop_generate_device_pairing` | `wajib_superadmin` + verifikasi ulang `password` Superadmin (via `turso.authenticate_operator` / verifikasi hash) | `{ password, durasiMenit }` (`15 \| 60 \| 1440`) | `{ kodeTerenkripsi, pin, berlakuSampaiEpoch, berlakuSampaiWib, durasiMenit }` |
| `desktop_pair_device` | `akses_publik` (hanya saat belum ada sesi aktif) | `{ kodeTerenkripsi, pin }` | `{ status: "menunggu" \| "disetujui", kodePerangkat, namaPerangkat, namaSekolah }` |
| `desktop_get_device_approval_status` | `akses_publik` (saat database sudah terkonfigurasi) | `{}` | `{ status: "menunggu" \| "disetujui" \| "ditolak" \| "dicabut" \| "belum_terkonfigurasi", kodePerangkat, namaPerangkat, pesan }` |
| `desktop_cancel_device_pairing` | `akses_publik` (hanya saat belum ada sesi & status `menunggu`) | `{}` | Menghapus vault lokal (`lupakan_database` + hapus flag pending) agar staf bisa mengulang pairing |
| `desktop_approve_device` | `wajib_superadmin` | `{ kodePerangkat }` | `{ sukses: true }` |
| `desktop_reject_device` | `wajib_superadmin` | `{ kodePerangkat, alasan? }` | `{ sukses: true }` |

### Route Web & Gateway
- **`POST /api/settings/devices`** (`web-desktop/src/app/api/settings/devices/route.ts`):
  Perluas `aksiPerangkatSchema` dengan:
  - `{ aksi: "setujui", kodePerangkat }` (Superadmin, menuntut lisensi aktif via `assertWebLicense`)
  - `{ aksi: "tolak", kodePerangkat, alasan }` (Superadmin, tetap diizinkan saat baca-saja seperti `cabut`)
- **`web-desktop/src/lib/services/perangkat.ts`**: tambah `setujuiPerangkat` & `tolakPerangkat`, dan kembalikan kolom `status_persetujuan`, `disetujui_pada`, `disetujui_oleh` pada `daftarPerangkat`.
- **`web-desktop/src/lib/gateways/perangkat.ts`**: tambah `buatKodeKoneksiPerangkat`, `hubungkanPerangkatDenganKode`, `cekStatusPersetujuanPerangkat`, `batalkanPengajuanPerangkat`, `setujuiPerangkat`, `tolakPerangkat`.

---

## 7. Spesifikasi UI (Desktop, Mobile, & Web)

### A. `PerangkatTerdaftarCard.tsx` (kanonik di `web-desktop/src/components/`, disalin otomatis ke Mobile via `filesToCopy`)
1. **Panel "Tambah Perangkat Baru (Kode Koneksi Terenkripsi)"** — tampil hanya saat `isDesktopRuntime()` (Desktop/Mobile Superadmin):
   - Tombol **"Buat Kode Koneksi"** membuka form ringkas:
     - Input **Konfirmasi Password Superadmin** (dengan tombol tampil/sembunyi).
     - Pilihan durasi berlaku: **15 menit** (default) / **1 jam** / **24 jam**.
   - Setelah berhasil dibuat, tampilkan kartu hasil sementara (hanya di state React, hilang saat ditutup/halaman ditinggal):
     - **QR Code** (dirender memakai `createQrPng` dari `lib/client/qr-code.ts` yang sudah ada).
     - **PIN Akses** besar & mudah dibaca (`XXXX-XXXX`) + tombol **Salin PIN**.
     - Tombol **Salin Kode Koneksi** (tanpa perlu memajang teks mentah panjang di layar secara mencolok) + keterangan masa berlaku WIB.
     - Peringatan singkat: *"Berikan QR/Kode dan PIN melalui jalur terpisah. Kode otomatis hangus setelah masa berlaku habis."*
2. **Daftar Perangkat & Antrean Persetujuan** (jalan di Desktop, Mobile, dan Web):
   - Badge status jelas: **Menunggu Persetujuan** (amber, paling atas), **Aktif** (emerald), **Ditolak** / **Dicabut** (rose).
   - Untuk baris `menunggu`: tombol **Setujui** dan **Tolak** (dengan alasan opsional/singkat).
   - Tetap tampilkan `nama`, `kode_perangkat`, dan `platform` agar Superadmin mudah mengenali HP/PC milik siapa sekaligus mudah menyalin kode perangkat bila sewaktu-waktu dibutuhkan untuk lisensi.
   - Tombol **Muat Ulang** agar Superadmin dapat melihat perangkat yang baru saja scan QR tanpa refresh halaman.

### B. `DevicePairingPanel.tsx` (komponen baru di `web-desktop/src/components/`, tambahkan ke `filesToCopy` di `mobile/scripts/sync-frontend-lib.ts`)
Dua tampilan dalam satu komponen bersih (tidak pernah menyebut URL, token, atau detail database):
1. **Mode Hubungkan Perangkat:**
   - Judul: **"Hubungkan ke Sekolah"** + penjelasan 1 kalimat (*"Minta QR / Kode Koneksi dan PIN akses dari Superadmin sekolah Anda"*).
   - Tombol **"Pindai QR dengan Kamera"** (memakai `@zxing/browser` dengan cleanup kamera wajib di `useEffect(() => () => stopCamera(), [])`!) dan kolom **"Tempel Kode Koneksi"** (`type="password"` atau masked/tersembunyi agar tidak terbaca di layar).
   - Kolom **"PIN Akses"** (`XXXX-XXXX`).
   - Tombol **"Hubungkan Perangkat"**.
   - Tautan kecil di bagian bawah: *"Setup awal sekolah baru (Admin pertama)"* → membuka alur lama (lisensi + `BootstrapPanel`).
2. **Mode Menunggu Persetujuan:**
   - Tampil ketika perangkat sudah terhubung tetapi berstatus `menunggu`.
   - Menampilkan: **Nama Perangkat**, **Kode Perangkat**, status **"Menunggu Persetujuan Superadmin"**.
   - Tombol **"Periksa Status Persetujuan"** (cek ke cloud; jika sudah disetujui langsung tarik lisensi & snapshot lalu masuk ke Login; jika ditolak langsung bersihkan Vault dan kembali ke form).
   - Tombol **"Batalkan & Ganti Kode"** (memanggil `desktop_cancel_device_pairing`).

### C. Perubahan `login/page.tsx` (Desktop & Mobile) dan `BootstrapPanel.tsx` (Desktop & Mobile)
- **Prioritas layar instalasi baru** (di `web-desktop/src/app/login/page.tsx` dan `mobile/src/app/login/page.tsx`):
  1. Jika `!bootstrapStatus.configured` dan user belum memilih *"Setup awal sekolah baru"* → tampilkan **`DevicePairingPanel`** lebih dulu (bukan langsung cegat dengan `LicenseActivationPanel`!).
  2. Jika user memilih *"Setup awal sekolah baru"* → jalankan alur lama (cek lisensi → `BootstrapPanel`).
  3. Jika `configured` dan `approvalStatus === "pending"` → tampilkan **`DevicePairingPanel` mode Menunggu Persetujuan**.
  4. Jika `configured` dan `approvalStatus === "approved"` → cek lisensi → tampilkan form Login normal.
- **Penyembunyian URL & Token (Poin #4 User):**
  - Di `BootstrapPanel.tsx` (Desktop & Mobile): hilangkan tampilan raw `{status.serverOrigin}` ketika sudah terkonfigurasi; tampilkan status generik `"Server sekolah sudah terkonfigurasi"`.
  - Di `login/page.tsx` (Desktop & Mobile): ganti tombol `"Koneksi Database"` menjadi `"Hubungkan Ulang Perangkat"` (membuka `DevicePairingPanel`, dengan tautan kecil *"Pengaturan manual (Admin)"* di dalamnya), dan pastikan pesan saat offline/server tak terjangkau **tidak menampilkan URL/host**.
  - Pastikan semua input/form mengikuti aturan aksesibilitas repo (`htmlFor`/`id` atau `aria-label`, `isSubmittingRef`, kontras tema terang/gelap di `globals.css`).

---

## 8. Daftar Berkas yang Akan Disentuh

### Baru (`[NEW]`)
- `web-desktop/src-tauri/src/desktop/pairing.rs` (+ salinan otomatis ke `mobile/src-tauri/src/mobile/pairing.rs`)
- `web-desktop/src/components/DevicePairingPanel.tsx` (+ salinan otomatis ke `mobile/src/components/DevicePairingPanel.tsx`)
- `web-desktop/src/lib/validations/perangkat.test.ts` (vektor kembar PIN, durasi, SQL harfiah)
- 12 berkas `permissions/autogenerated/desktop_*.toml` (6 di `web-desktop/src-tauri/`, 6 di `mobile/src-tauri/`):
  - `desktop_generate_device_pairing.toml`
  - `desktop_pair_device.toml`
  - `desktop_get_device_approval_status.toml`
  - `desktop_cancel_device_pairing.toml`
  - `desktop_approve_device.toml`
  - `desktop_reject_device.toml`

### Diubah (`[MODIFY]`)
- **Skema & Sinkronisasi:**
  - `web-desktop/src/lib/db-schema.ts` (v85)
  - `web-desktop/src/lib/db-migrations.ts` (v85 kolom `perangkat_terdaftar`)
  - `web-desktop/src-tauri/src/desktop/turso.rs` (v85 kolom + `ensure_column` + sentinel `-2065`)
  - `web-desktop/src-tauri/src/desktop/sync.rs` (`CLIENT_SCHEMA_VERSION = 85`)
  - `web-desktop/src/lib/rbac/rbac-migration.test.ts` (daftar versi tambah `85`)
- **Rust Backend (kanonik + wiring Mobile):**
  - `web-desktop/src-tauri/src/desktop/perangkat.rs`
  - `web-desktop/src-tauri/src/desktop/commands.rs`
  - `web-desktop/src-tauri/src/desktop/mod.rs` & `mobile/src-tauri/src/mobile/mod.rs`
  - `web-desktop/src-tauri/src/lib.rs` & `mobile/src-tauri/src/lib.rs`
  - `web-desktop/src-tauri/build.rs` & `mobile/src-tauri/build.rs`
  - `web-desktop/src-tauri/capabilities/default.json` & `mobile/src-tauri/capabilities/default.json`
  - `mobile/scripts/sync-rust-modules.ts` (tambah `"pairing.rs"`)
  - `mobile/scripts/sync-frontend-lib.ts` (tambah `"components/DevicePairingPanel.tsx"`)
- **TypeScript Backend & Gateway:**
  - `web-desktop/src/lib/validations/perangkat.ts`
  - `web-desktop/src/lib/services/perangkat.ts`
  - `web-desktop/src/lib/services/perangkat.test.ts`
  - `web-desktop/src/app/api/settings/devices/route.ts`
  - `web-desktop/src/lib/gateways/perangkat.ts`
  - `web-desktop/src/lib/gateways/bootstrap.ts`
- **UI:**
  - `web-desktop/src/components/PerangkatTerdaftarCard.tsx`
  - `web-desktop/src/components/BootstrapPanel.tsx` & `mobile/src/components/BootstrapPanel.tsx`
  - `web-desktop/src/app/login/page.tsx` & `mobile/src/app/login/page.tsx`

---

## 9. Rencana Verifikasi

### Tes Otomatis Terarah
1. **Rust unit test (`pairing` & `perangkat`):**
   - Roundtrip enkripsi → dekripsi `KOSP1` untuk `turso` dan `self_hosted`.
   - Penolakan: PIN salah, teks rusak/dimodifikasi (tag GCM/AAD gagal), provider `local_file`, durasi di luar `[15, 60, 1440]`, kode kedaluwarsa (`now_epoch > exp`).
   - Normalisasi PIN (`k7m9 p4x2` == `K7M9-P4X2`).
   - Perintah:
     ```bash
     cargo test --manifest-path web-desktop/src-tauri/Cargo.toml --lib pairing
     cargo test --manifest-path web-desktop/src-tauri/Cargo.toml --lib perangkat
     cargo test --manifest-path mobile/src-tauri/Cargo.toml --lib pairing
     cargo test --manifest-path mobile/src-tauri/Cargo.toml --lib perangkat
     ```
2. **TypeScript unit & integrasi test:**
   - Vektor kembar validasi PIN, durasi, alasan, dan perbandingan harfiah SQL TS ↔ Rust (`perangkat.test.ts`).
   - Tes integrasi `file::memory:` (`services/perangkat.test.ts`): pengajuan `menunggu` → urutan daftar (menunggu paling atas) → `setujui` → `tolak` → `cabut` → `pulihkan`.
   - Perintah:
     ```bash
     bun test web-desktop/src/lib/validations/perangkat.test.ts web-desktop/src/lib/services/perangkat.test.ts web-desktop/src/lib/rbac/rbac-migration.test.ts
     ```
3. **Format, Sync Mobile, & Audit Gate:**
   ```bash
   bunx biome format --write .
   bun run sync:mobile
   bun run audit:schema
   bun run audit:contract
   bun run audit:ui-guard
   bun run audit:a11y
   bun run audit:kontras
   bun run --cwd web-desktop tsc --noEmit
   bun run --cwd mobile tsc --noEmit
   ```

### Uji Manual di Perangkat Asli
1. **Generate kode di Desktop/Mobile Superadmin:** konfirmasi password salah ditolak; password benar menghasilkan QR + PIN `XXXX-XXXX`; pastikan URL & token asli tidak tampil di UI maupun DevTools response.
2. **Pairing di HP/PC baru:** scan QR / tempel kode + masukkan PIN salah ditolak; PIN benar langsung masuk layar **Menunggu Persetujuan** tanpa menampilkan URL/token dan belum bisa login.
3. **Tolak dari Superadmin:** klik Tolak → di perangkat baru klik *Periksa Status* → otomatis kembali ke layar awal dan Vault lokal terhapus.
4. **Setujui dari Superadmin:** ajukan ulang → klik Setujui (uji dari Desktop maupun Web) → di perangkat baru klik *Periksa Status* → lisensi otomatis tertarik & layar Login terbuka; staf login sukses dan data tersinkronisasi.
5. **Rotasi token perangkat lama:** perangkat yang sudah `disetujui` melakukan pairing ulang memakai kode baru → langsung aktif tanpa masuk antrean `menunggu`.
