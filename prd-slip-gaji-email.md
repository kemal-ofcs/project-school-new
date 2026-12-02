# PRD — Kirim Slip Gaji Otomatis ke Email Karyawan

Status (2026-12-01): **Sudah dibangun lengkap (Sub-fase 1a–1c, skema v80, sentinel `-2056`, §10).** Belum di-commit; menunggu `jalankan-antislop` → `jalankan-check` (termasuk `cargo test` penuh kedua workspace) dan uji kirim nyata (Brevo/Resend) oleh pemilik.

---

## 1. Masalah dan tujuan

### Masalah
Modul penggajian (`payroll`) sudah menghitung gaji pokok per jam, lembur, honor mengajar JP, tunjangan, potongan, kasbon, rapel, PPh 21 per masa, dan BPJS, lalu membekukan rincian setiap pegawai di `payroll_items` saat batch berstatus `PAID`. Namun distribusi slip gaji kepada masing-masing guru dan karyawan masih manual:
- Bendahara/TU harus membuka modal cetak satu per satu di detail batch (`/payroll/runs/detail`) atau membagikan teks lewat Mobile, lalu mengirimkannya manual ke pegawai.
- Pegawai tidak otomatis menerima salinan slip pribadi saat gaji dibayarkan, sehingga pertanyaan mengenai rincian potongan, lembur, atau pajak harus dijawab manual oleh bendahara.
- Sebagian pegawai sudah memiliki alamat email di `master_data.email` (sejak v56) dan aplikasi sudah memiliki infrastruktur pengirim email sistem (`app_mail_config` via Resend/Brevo), tetapi keduanya belum terhubung ke modul payroll.

### Tujuan
1. Mengirim slip gaji pribadi secara **otomatis** ke alamat email masing-masing pegawai begitu batch payroll ditandai **`PAID`** (dibayar dan dikunci), tanpa membebani transaksi perubahan status maupun melanggar batas laju API penyedia email.
2. Menyediakan **kontrol manual dan transparansi penuh** di halaman detail batch payroll: ringkasan jumlah terkirim/menunggu/gagal/tanpa email, tombol kirim ulang per pegawai atau massal, serta pembatalan antrean yang belum terkirim.
3. Menjaga **kerahasiaan data gaji** dan **paritas lintas platform** (Web, Desktop, Mobile) sesuai arsitektur 2-tier offline-first: tidak menyimpan data email/riwayat kirim slip di SQLite terminal scanner, tidak pernah mengirim ulang run `PAID` historis secara tak sengaja, dan memakai aturan serta format pesan yang identik antara TypeScript dan Rust.

---

## 2. Keputusan pemilik

| Tanggal | Keputusan / Prinsip yang Sudah Berlaku |
| :-- | :-- |
| 2026-10-15 | Pengiriman email aplikasi memakai **HTTP API** penyedia (`Resend` / `Brevo`, `app_mail_config`), **bukan SMTP**, karena Vercel dan WebView Tauri Android tidak menjamin soket keluar port 587 (`references/09`, `mail-store.ts:134-136`, `turso.rs:17526-17528`). |
| 2026-11-18 | Email personil (`master_data.email`) bersifat **opsional** karena banyak data guru/staf belum memilikinya (`operators/contact.ts:56-57`). |
| 2026-11-29 | Fitur "Portal Guru / Slip Saya" tetap terpisah dan ditunda (`prd-hris.md` K-5; `prd-audit-keamanan/temuan.md` T-35); pengiriman email slip menjadi jalur distribusi slip langsung tanpa membuka akun login untuk setiap pegawai. |
| Aturan repo | Sakelar baru yang mengirim data ke luar aplikasi **wajib bawaan MATI** (`kerjakan-fitur-lintas-platform`, `references/12`). Tidak boleh ada teks "SPPG" yang terlihat pengguna pada subjek/isi email (`CLAUDE.md`). |
| 2026-12-01 | **Q-1 (a):** Isi email berupa HTML rapi (siap *Save as PDF* dari klien email) + teks polos tanpa lampiran PDF dulu. |
| 2026-12-01 | **Q-2 (a):** Alamat tujuan hanya dari `master_data.email` (satu sumber kebenaran). |
| 2026-12-01 | **Q-3 (a):** Izin baru sensitif `payroll.slip.send` (di luar paket bawaan Admin). |
| 2026-12-01 | **Q-4 (a):** Runner latar hanya aktif pada sesi pemegang `payroll.slip.send` / Superadmin. |
| 2026-12-01 | **Q-5 (a):** Layar pengaturan & kontrol kirim manual di Web/Desktop; Mobile tetap sinkron & memicu antrean otomatis pasca-`PAID`. |
| 2026-12-01 | **Sakelar on/off & edit teks email:** Pengiriman otomatis bisa diaktifkan/dinonaktifkan kapan saja (bawaan MATI; mematikan sakelar menghentikan kirim otomatis tanpa mematikan kirim manual). Superadmin dapat mengedit **subjek**, **teks pembuka**, dan **teks penutup** email slip memakai *placeholder* tervalidasi (pola `validateWaTemplate`), sementara tabel rincian angka slip tetap dirender otomatis dari `payroll_items` beku. |

---

## 3. Alur pengguna

| Peran | Alur Utama |
| :-- | :-- |
| **Superadmin** | 1. Memastikan penyedia email sistem (Resend atau Brevo) aktif dan lolos **Kirim email uji** di **Pengaturan → Notifikasi & Email** (`MailSettingsCard`).<br>2. Di **Pengaturan → Gaji & Pajak**, membuka kartu **Email Slip Gaji**, menyalakan atau mematikan sakelar **Kirim otomatis saat batch dibayar (PAID)** (bawaan MATI), mengisi `Reply-To` opsional, serta menyunting **subjek**, **teks pembuka**, dan **teks penutup** email (dengan pratinjau langsung dan tombol kembalikan ke bawaan).<br>3. Memberikan izin kirim slip (`payroll.slip.send`, `Q-3 (a)`) kepada role Bendahara/Admin Gaji melalui **Role & Akses**. |
| **Bendahara / Admin Gaji** | 1. Menjalankan alur persetujuan batch seperti biasa (`DRAFT → SUBMITTED → REVIEWED → APPROVED`). Selama belum `PAID`, slip tidak pernah dikirim.<br>2. Menekan **Tandai Dibayar & Kunci Slip (`PAID`)**. Jika sakelar otomatis aktif, sistem segera menyinkronkan (pada Desktop/Mobile) lalu mengantrekan dan mengirim slip untuk seluruh pegawai dalam batch tersebut secara bertahap di latar.<br>3. Membuka tab/panel **Pengiriman Email Slip** di detail batch untuk memantau progres (`Terkirim`, `Menunggu`, `Gagal`, `Tanpa Email`, `Dibatalkan`), melihat pesan kegagalan penyedia yang mudah dipahami, membatalkan baris `Menunggu` bila perlu, atau menekan **Kirim Ulang** (per pegawai / semua yang belum terkirim) setelah TU melengkapi alamat email yang kosong atau salah. |
| **Admin TU / Kepegawaian** | Memperbarui `master_data.email` pegawai yang ditandai `Tanpa Email` atau gagal bounce melalui halaman **Guru** (`IsianGuru`) atau **Karyawan** (`IsianKaryawan`), lalu memberi tahu Bendahara untuk menekan **Kirim Ulang**. |
| **Guru & Karyawan (Penerima)** | Menerima email slip gaji pribadi di kotak masuk masing-masing dengan nama instansi sebagai pengirim, berisi rincian penghasilan, potongan, PPh 21, BPJS, dan Take Home Pay yang identik dengan angka beku di aplikasi (dan siap dicetak / *Save as PDF* dari klien email). |
| **Operator Scanner / Role Tanpa Izin Payroll** | Tidak dapat melihat riwayat pengiriman slip, tidak melihat tombol kirim, dan (bila `Q-4 (a)`) perangkatnya tidak ikut menguras antrean email slip gaji. |

---

## 4. Cakupan fitur

### Wajib ada
1. **Pengaturan Pengiriman & Teks Email Slip Gaji (khusus cloud, Superadmin):**
   - Sakelar `Kirim slip gaji otomatis saat batch berstatus PAID` (bawaan **MATI**), bisa diaktifkan dan dinonaktifkan kapan saja. Saat dimatikan, batch `PAID` baru tidak diantre otomatis (tombol kirim manual di detail batch tetap dapat dipakai); saat dinyalakan kembali, `aktif_sejak` diperbarui ke `datetime('now')` cloud agar batch `PAID` yang lewat selama sakelar mati tidak terkirim mendadak.
   - Isian opsional `reply_to` (validasi format email, agar balasan pegawai masuk ke bendahara bukan alamat `no-reply`).
   - **Sunting teks pesan email slip** (teks polos ber-*placeholder*, pola `validateWaTemplate` di `wa-notification.ts:321-450`; kosong = pakai bawaan, dilengkapi tombol **Kembalikan ke bawaan** & **Pratinjau contoh slip**):
     - `subjek_template` (maks 150 karakter, tanpa `\r`/`\n` anti header injection; bawaan: `Slip Gaji {periode} - {instansi}`).
     - `pesan_pembuka` (maks 600 karakter; bawaan: `Halo {nama},\n\nBerikut rincian slip gaji Anda untuk periode {periode}.`).
     - `pesan_penutup` (maks 600 karakter; bawaan: `Apabila terdapat pertanyaan terkait rincian slip gaji ini, silakan hubungi Bagian Keuangan / Tata Usaha.\n\nEmail ini bersifat rahasia dan dikirim otomatis untuk penerima yang bersangkutan.`).
     - Daftar isian (*placeholder*) yang diizinkan (`SLIP_EMAIL_PLACEHOLDERS`): `{nama}`, `{id_karyawan}`, `{divisi}`, `{periode}`, `{instansi}`, `{gaji_bersih}`. Isian asing atau kurung `{` tak tertutup **ditolak saat disimpan**; template tersimpan yang tak valid otomatis jatuh ke bawaan saat mengirim; pengisian dilakukan **satu lintasan** (*single-pass*).
   - Indikator status ketergantungan ke **Email Sistem (`app_mail_config`)**: menampilkan peringatan tegas bila penyedia email sistem masih nonaktif atau belum punya API key, disertai tautan cepat ke tab Notifikasi & Email.
2. **Deteksi & Antrean Otomatis Khusus Cloud:**
   - Hanya berlaku untuk batch payroll berstatus **`PAID`**.
   - Pengantrean otomatis mendeteksi batch `PAID` dari `payroll_audit_logs` × `payroll_runs` di cloud yang waktu transisi `PAID`-nya `>= aktif_sejak` dan berumur maks 7 hari (pola `TELEGRAM_SQL_GAJI_STATUS`), serta belum memiliki baris antrean otomatis untuk `payroll_item_id` terkait.
   - ID baris otomatis deterministik (`auto:<payroll_item_id>`), sehingga beberapa perangkat/sesi yang berjalan bersamaan tidak pernah membuat dua antrean untuk slip yang sama.
   - Pegawai tanpa email atau berformat email tidak valid langsung dicatat dengan status **`Tanpa Email`** (tidak memanggil API penyedia dan tidak macet di antrean).
3. **Pengirim Bertahap, Klaim Atomik, & Penghentian Cerdas:**
   - Klaim atomik per baris (`klaim_oleh`, `klaim_sampai = datetime('now', '+5 minutes')`) persis pola `wa-sender.ts:278-282`.
   - Batch terbatas (**maks 20 email per siklus**) dengan jeda antar kirim (**700 ms**) agar aman dari batas timeout serverless (Vercel) dan rate limit Resend/Brevo.
   - Maks **3 percobaan** untuk galat sementara (jaringan/5xx).
   - **Penghentian siklus pada galat global**: jika penyedia mengembalikan `HTTP 401`, `HTTP 403`, `HTTP 429`, atau konfigurasi email dimatikan, pengirim langsung menghentikan siklus batch tersebut (baris yang belum dicoba tetap `Menunggu`, baris yang kena `429` kembali `Menunggu` dengan jeda tunda sementara / tanpa membakar percobaan, sehingga bila kuota harian gratis 300/hari Brevo atau 100/hari Resend habis, sisa pegawai otomatis terkirim lanjut esok harinya tanpa mengirim ulang yang sudah `Terkirim`).
   - Galat validasi alamat penerima (`HTTP 400`/`422` pada penerima) langsung ditandai `Gagal` tanpa mengulang percobaan.
   - **Pemicu dua lapis**: (a) dipicu langsung (best-effort) setelah transisi `PAID` (dan setelah `syncNow()` di Desktop/Mobile), plus (b) runner latar periodik (`AutoSlipEmailRunner` atau digabung ke `AutoPemberitahuanRunner`) selama aplikasi terbuka untuk menuntaskan sisa batch >20 pegawai dan menangkap run `PAID` yang baru tersinkronisasi dari perangkat offline.
4. **Format Isi Email Slip Gaji (TS ↔ Rust Identik):**
   - Mendukung **HTML terformat** (tabel inline CSS yang rapi di Gmail, Outlook, Apple Mail, dan cetak PDF) + **teks polos (`text`)** yang memuat rincian lengkap.
   - Memperluas `TursoClient::deliver_mail` di Rust agar mengirim `html` (Resend) dan `htmlContent` (Brevo), sejajar dengan `sendMail` di TS (`mail-store.ts:138-189`).
   - Membaca kop instansi dari `company_profile` (`company_name`, `branch_name`, `address`, `phone`) dengan fallback `BRANDING` (tanpa teks "SPPG").
   - Menyajikan seluruh angka beku dari `payroll_items` & `breakdown_snapshot` (gaji pokok, `cuti_dibayar`, lembur, honor JP, tunjangan/rapel, total bruto, BPJS karyawan, PPh 21 dengan `labelPph` termasuk nilai negatif Desember, potongan/kasbon, total potongan, dan Take Home Pay) tanpa menghitung ulang.
   - Semua teks dinamis (nama pegawai, divisi, nama komponen, kop, subjek, teks pembuka, dan teks penutup hasil suntingan) wajib di-escape (`escapeHtml` ↔ `escape_html`, baris baru pada pembuka/penutup dirender aman ke `<br>`/`<p>`). Tabel rincian angka slip tetap dirender otomatis dari `payroll_items` beku agar tidak dapat rusak atau terhapus saat mengedit teks.
   - Isi HTML tidak disimpan di kolom database; dirender *on-the-fly* saat pengiriman dari `payroll_items` beku.
5. **Kontrol Manual & Pemantauan di Detail Batch Payroll (`/payroll/runs/detail`):**
   - Ringkasan status email slip untuk batch `PAID` (Terkirim / Menunggu / Gagal / Tanpa Email / Dibatalkan).
   - Status pengiriman terbaru per baris karyawan (beserta alamat email tujuan pengiriman terakhir dan pesan galat yang diterjemahkan lewat `describeMailFailure`).
   - Aksi manual (hanya pada run `PAID` dan pemegang izin kirim):
     - **Kirim Slip Belum Terkirim** (dialog konfirmasi menampilkan jumlah penerima siap kirim, jumlah tanpa email, serta peringatan bahwa email tidak dapat ditarik kembali) — sekaligus dapat dipakai untuk run `PAID` lama sebelum fitur otomatis dinyalakan.
     - **Kirim Ulang** per karyawan (membaca `master_data.email` terbaru saat tombol ditekan; ditolak jika masih ada baris `Menunggu` untuk slip yang sama).
     - **Proses Antrean Sekarang** (memicu satu siklus drain langsung dari layar agar bendahara melihat progres tanpa menunggu timer).
     - **Batalkan** untuk baris berstatus `Menunggu`.
   - Mencatat jejak aksi manual ke `payroll_audit_logs` (`action = 'SLIP_EMAIL_ENQUEUE'`) langsung di cloud.
6. **Perbaikan kecil di jalur yang sama:**
   - Memperbarui teks kartu `MailSettingsCard.tsx` (`:134-140, :208, :228`) yang saat ini masih menyebut "satu-satunya konsumennya Lupa Password" dan masih memakai placeholder `sppg.id` agar selaras dengan branding "Manajemen Sekolah" dan menjelaskan bahwa konfigurasi ini juga dipakai pengiriman slip gaji.
   - Meneruskan `company_profile` ke `<SlipGajiPrintView />` di `RunDetailClient.tsx:562` agar pratinjau cetak Web/Desktop menampilkan nama sekolah yang sama persis dengan email slip gaji.

### Di luar cakupan
- Pengiriman melalui **SMTP** (port 587/465) atau menambah penyedia email baru di luar `resend` dan `brevo`.
- Pengiriman slip gaji melalui **WhatsApp** atau **Telegram** (Telegram khusus grup internal dan melarang isi nominal per individu, `references/17`; WA khusus wali murid).
- **Portal Guru / Slip Saya** (login mandiri pegawai untuk mengunduh riwayat slip — tetap di backlog `prd-hris.md` K-5).
- **Lampiran PDF terenkripsi kata sandi** pada tahap awal (kecuali pemilik memilih `Q-1 (b)`).
- **Sunting kode HTML mentah / tata letak tabel slip** (pengguna hanya menyunting teks polos subjek, pembuka, dan penutup ber-*placeholder* aman agar tata letak di Gmail/Outlook tidak rusak dan bebas celah XSS). Email **Lupa Password** tetap tidak dapat disunting (`references/12`).
- Pelacakan *open tracking* / *read receipt* (tracking pixel merusak privasi pegawai dan sering diblokir klien email).
- Pengiriman otomatis dari server tanpa satu pun aplikasi terbuka (tidak ada cron server mandiri di arsitektur 2-tier; sama dengan batasan `AutoWaSenderRunner` dan `AutoTelegramRunner`).

---

## 5. Kriteria penerimaan yang bisa diuji

| # | Kriteria | Platform |
| :-- | :-- | :-- |
| AC-1 | Saat sakelar kirim otomatis **MATI** (keadaan bawaan sesudah migrasi v80 maupun setelah dimatikan kembali oleh Superadmin), menandai batch menjadi `PAID` **tidak** membuat baris di `payroll_slip_email` dan **tidak** memanggil API Resend/Brevo, sedangkan tombol kirim manual tetap bekerja. | Web, Desktop, Mobile |
| AC-2 | Saat sakelar dinyalakan (pertama kali atau dinyalakan ulang), batch `PAID` lama yang dibuat sebelum `aktif_sejak` **tidak** masuk antrean otomatis. Hanya batch baru yang ditandai `PAID` sesudah `aktif_sejak` (maks 7 hari) yang masuk antrean otomatis. | Web, Desktop, Mobile |
| AC-2b | Superadmin dapat menyunting `subjek_template`, `pesan_pembuka`, dan `pesan_penutup` lalu melihat pratinjau contoh slip secara langsung; isian `{...}` asing, `{` tak tertutup, baris baru di subjek, atau panjang melebihi batas ditolak saat disimpan (TS & Rust kembar); mengosongkan isian mengembalikan teks bawaan. | Web, Desktop |
| AC-3 | Batch berstatus `DRAFT`, `SUBMITTED`, `REVIEWED`, `APPROVED`, atau `REJECTED` **ditolak** oleh backend (TS dan Rust) untuk antre maupun kirim manual. | Web, Desktop, Mobile |
| AC-4 | Pegawai dengan `master_data.email` valid menerima email HTML + teks yang angkanya 100% cocok dengan `payroll_items` beku (termasuk lembur, honor JP, cuti dibayar, rapel, kasbon, BPJS karyawan, dan PPh 21 positif/negatif). Semua karakter `< > & " '` pada nama/divisi/catatan ter-escape aman. | Web, Desktop |
| AC-5 | Pegawai tanpa email atau berformat email tidak valid dicatat dengan status `Tanpa Email` tanpa memanggil API penyedia dan tidak menghentikan pengiriman pegawai lain dalam batch yang sama. | Web, Desktop, Mobile |
| AC-6 | Dua sesi/perangkat yang menguras antrean bersamaan tidak pernah mengirim dua email untuk satu `id_kirim` (dibuktikan oleh tes klaim atomik & ID deterministik `auto:<payroll_item_id>`). | Web, Desktop |
| AC-7 | Bila penyedia mengembalikan `HTTP 401`/`403`/`429` di tengah batch, siklus berhenti segera, sisa baris tidak langsung berubah `Gagal`, dan UI menampilkan penjelasan yang mudah ditindaklanjuti (`describeMailFailure`). | Web, Desktop |
| AC-8 | Setelah TU mengisi/memperbaiki `master_data.email` pegawai yang sebelumnya `Tanpa Email`/`Gagal`, klik **Kirim Ulang** membuat baris baru dengan email terbaru, memblokir klik ganda saat baris `Menunggu` masih ada, dan tidak mengubah `email_tujuan` pada riwayat percobaan sebelumnya. | Web, Desktop |
| AC-9 | Operator tanpa izin kirim (`Q-3`) tidak melihat tombol kirim/batal dan pemanggilan langsung ke route API / Tauri command ditolak dengan error otorisasi. | Web, Desktop, Mobile |
| AC-10 | Desktop yang menandai `PAID` dalam keadaan offline tetap menyimpan transisi lokal ke outbox tanpa error; setelah online dan `syncNow()` selesai, batch `PAID` otomatis terantre dan terkirim. Saat cloud tidak terjangkau (`local_file` / offline), panel status email slip menampilkan `PESAN_LURING` yang jelas (bukan tabel kosong palsu). | Desktop, Mobile |
| AC-11 | Output `renderSlipEmail` (TS) dan `render_slip_email` (Rust) menghasilkan subjek, teks polos, dan HTML yang **identik** untuk seluruh kasus pada vektor uji `slip-email.vektor.json`. | Tes TS + `cargo test` Desktop & Mobile |
| AC-12 | Seluruh gerbang integritas (`audit:schema`, `audit:contract`, `audit:sql`, `audit:route-auth`, `audit:command-guard`, `audit:ui-guard`, `audit:a11y`, `audit:page-guard`, `audit:list-bound`, `tsc`, `biome`, dan `cargo test` kedua workspace) lulus tanpa melonggarkan satu pun skrip audit. | Repo root |

---

## 6. Catatan teknis

### 6.1 Skema database (versi 79 → 80, sentinel `-2055` → `-2056`)
Seluruh tabel baru **KHUSUS CLOUD** (tidak masuk `SNAPSHOT_TABLES`, tidak masuk `SNAPSHOT_SOURCES`, tidak ada di SQLite lokal `storage.rs`, tanpa rute outbox baru) untuk melindungi kerahasiaan data gaji dan menjaga kompatibilitas terminal scanner offline.

| Tabel | Status | Kolom & Constraint Utama |
| :-- | :-- | :-- |
| `app_payroll_slip_setting` | Khusus cloud | `kunci TEXT PRIMARY KEY`, `nilai TEXT NOT NULL`, `diubah_oleh TEXT`, `updated_at TEXT NOT NULL DEFAULT (datetime('now'))`. Kunci valid: `aktif` (`'0'`/`'1'`, bawaan `'0'`), `aktif_sejak` (UTC `datetime('now')`), `reply_to` (email opsional), `subjek_template` (maks 150 char, kosong = bawaan), `pesan_pembuka` (maks 600 char, kosong = bawaan), `pesan_penutup` (maks 600 char, kosong = bawaan). |
| `payroll_slip_email` | Khusus cloud | `id_kirim TEXT PRIMARY KEY`, `payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE`, `payroll_item_id TEXT NOT NULL`, `id_karyawan TEXT NOT NULL`, `nama_karyawan TEXT NOT NULL`, `email_tujuan TEXT NOT NULL DEFAULT ''`, `jenis TEXT NOT NULL CHECK (jenis IN ('Otomatis', 'Manual'))`, `status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Terkirim', 'Gagal', 'Tanpa Email', 'Dibatalkan'))`, `attempt_count INTEGER NOT NULL DEFAULT 0`, `last_error TEXT`, `klaim_oleh TEXT`, `klaim_sampai TEXT`, `dipicu_oleh TEXT`, `created_at TEXT NOT NULL DEFAULT (datetime('now'))`, `updated_at TEXT NOT NULL DEFAULT (datetime('now'))`, `sent_at TEXT`. |

Indeks baru (ditaruh sesudah DDL/migrasi kolom sesuai aturan #20):
- `idx_payroll_slip_email_run` pada `payroll_slip_email(payroll_run_id, created_at DESC)`
- `idx_payroll_slip_email_status` pada `payroll_slip_email(status, created_at ASC)`
- `idx_payroll_slip_email_item` pada `payroll_slip_email(payroll_item_id, created_at DESC)`

Dampak skema:
- `CURRENT_SCHEMA_VERSION` (`db-schema.ts:5`) & `CLIENT_SCHEMA_VERSION` (`sync.rs:23`): `79 → 80`.
- `REQUIRED_TABLE_COUNT` (`db-schema.ts:6`): `149 → 151` (+ daftar nama di `isDatabaseSchemaReady` dan `schema-consistency.test.ts`).
- Sentinel cloud di `turso.rs` (`ensure_schema` & `ensure_schema_current`): `-2055 → -2056` (`payroll-slip-email-v1`).
- `db-migrations.ts` + `turso.rs` wajib menghasilkan DDL identik (diverifikasi `audit:schema`).
- `storage.rs` (Desktop & Mobile) tidak ditambah tabel baru karena khusus cloud.

### 6.2 RBAC & `DEFAULT_ROLE_PERMISSIONS`
*(Berdasarkan rekomendasi `Q-3 (a)` — disesuaikan bila pemilik memilih `Q-3 (b)`.)*

| Izin | Klasifikasi | Paket Bawaan | Dipakai Untuk |
| :-- | :-- | :-- | :-- |
| `payroll.slip.send` *(baru)* | `SENSITIVE_MUTATION_PERMISSIONS` + `ADMIN_DEFAULT_EXCLUDED_PERMISSIONS` (Rust `turso.rs:663`) | Tidak ikut `admin` bawaan; otomatis pada `superadmin`; diberikan sadar ke Bendahara/Admin Gaji | Antre manual, kirim ulang, batalkan antrean, dan jalankan drain (`Q-4 (a)`) |
| `payroll.config.manage` *(lama)* | `SUPERADMIN_ONLY_PERMISSIONS` (`catalog.ts:674`) | Hanya `superadmin` | Membaca & mengubah pengaturan `app_payroll_slip_setting` |
| `payroll.view` *(lama)* | Standar (`catalog.ts:143`) | Ikut `admin` & `superadmin` | Melihat ringkasan & riwayat status email slip di detail batch |

Tidak ada role lama yang terkunci: halaman `/payroll/runs/detail` tetap dijaga area `payroll` (`payroll.view`); hanya tombol kirim/batal yang muncul bagi pemegang `payroll.slip.send`.

### 6.3 Aturan, konstanta, dan SQL kembar TS ↔ Rust
Modul baru:
- **TS:** `web-desktop/src/lib/validations/payroll-slip-email.ts` + `web-desktop/src/lib/services/payroll-slip-email.ts`
- **Rust:** `web-desktop/src-tauri/src/desktop/payroll_slip_email.rs` (didaftarkan di `desktop/mod.rs`, `mobile/mod.rs`, dan `filesToSync` di `mobile/scripts/sync-rust-modules.ts`)
- **Vektor kembar:** `web-desktop/src/lib/validations/slip-email.vektor.json` (dibaca Rust via `include_str!`)

Yang wajib identik harfiah (diuji oleh `payroll-slip-email.test.ts` terhadap kedua salinan Rust, pola `hr-reimburse.test.ts` & `transfer.test.ts`):
1. Konstanta: `SLIP_EMAIL_STATUSES`, `SLIP_EMAIL_JENIS`, `SLIP_EMAIL_PLACEHOLDERS`, `SLIP_EMAIL_BATCH = 20`, `SLIP_EMAIL_BATAS_PERCOBAAN = 3`, `SLIP_EMAIL_JEDA_MS = 700`, `SLIP_EMAIL_KLAIM_MENIT = 5`, `SLIP_EMAIL_JENDELA_HARI = 7`, `SLIP_EMAIL_MAKS_SUBJEK = 150`, `SLIP_EMAIL_MAKS_PESAN = 600`, `SLIP_EMAIL_SUBJEK_BAWAAN`, `SLIP_EMAIL_PEMBUKA_BAWAAN`, `SLIP_EMAIL_PENUTUP_BAWAAN`, `SLIP_EMAIL_KUNCI_*`.
2. Fungsi murni:
   - `validasiTemplateSlipEmail` ↔ `validasi_template_slip_email` dan `renderTemplateSlip` ↔ `render_template_slip` (pengisian *single-pass*, tolak placeholder asing & `{` tak tertutup, tolak `\r`/`\n` pada subjek, pola `wa-notification.ts:371-450`)
   - `validasiPengaturanSlipEmail` ↔ `validasi_pengaturan_slip_email`
   - `idAntreanOtomatis(itemId)` ↔ `id_antrean_otomatis` (`auto:<item_id>`)
   - `klasifikasiGalatEmail(statusHttp, detail)` ↔ `klasifikasi_galat_email` → `"hentikan_batch"` (`401`/`403`/`429`/nonaktif) | `"gagal_permanen"` (`400`/`422`) | `"coba_lagi"` (jaringan/`5xx`)
   - `statusSetelahGagalSlip(percobaanSebelumnya, jenisGalat)` ↔ `status_setelah_gagal_slip`
   - `renderSlipEmail(bahan)` ↔ `render_slip_email` → `{ subject, text, html }` (termasuk `escapeHtml` ↔ `escape_html`, pemformatan Rupiah konsisten `Rp 1.250.000`, `labelPph`, komponen tunjangan/potongan/BPJS/cuti dibayar)
3. SQL kembar:
   - `SLIP_EMAIL_DETEKSI_PAID_SQL` (membaca `payroll_runs` `PAID` + `payroll_audit_logs` `>= aktif_sejak` dan `>= datetime('now', '-7 days')` × `payroll_items` × `master_data.email` yang belum punya `auto:<item.id>`)
   - `SLIP_EMAIL_INSERT_ANTREAN_SQL` (`INSERT OR IGNORE`)
   - `SLIP_EMAIL_KLAIM_SQL` (`WHERE id_kirim = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'))`)
   - `SLIP_EMAIL_RIWAYAT_RUN_SQL` (berbatas `LIMIT`, lolos `audit:list-bound`)
   - `SLIP_EMAIL_BATAL_SQL` (hanya `status = 'Menunggu'` & tidak sedang diklaim)

### 6.4 Perluasan transport email & kontrak API/IPC
- **Transport email Rust (`turso.rs:17428`):** tambah helper `deliver_mail_rich(to, subject, body_text, body_html, reply_to)` (atau perluas `deliver_mail`) yang mengirim `html` + `reply_to` ke Resend dan `htmlContent` + `replyTo` ke Brevo. Padanan TS di `mail-store.ts:138` juga ditambah parameter opsional `replyTo`.
- **Rute Web (semua `POST`, `assertSameOriginMutation`, `requireWebPermission`, Zod `.strict()`):**
  - `POST /api/payroll/slip-email/settings/query` (`payroll.config.manage`)
  - `POST /api/payroll/slip-email/settings/save` (`payroll.config.manage`)
  - `POST /api/payroll/slip-email/status/query` (`payroll.view`) — ringkasan & daftar pengiriman untuk satu `runId`
  - `POST /api/payroll/slip-email/enqueue` (`payroll.slip.send`) — antre manual satu run atau satu `payrollItemId`
  - `POST /api/payroll/slip-email/cancel` (`payroll.slip.send`) — batalkan satu `idKirim` berstatus `Menunggu`
  - `POST /api/payroll/slip-email/drain` (`payroll.slip.send` bila `Q-4 (a)`, atau sesi bila `Q-4 (b)`) — deteksi run `PAID` baru + kuras maks 20 baris
- **Command Tauri** (terdaftar di `lib.rs`, `build.rs`, `capabilities/default.json`, dan `permissions/autogenerated/*.toml` di kedua workspace):
  - `desktop_payroll_slip_email_settings`
  - `desktop_payroll_slip_email_settings_save`
  - `desktop_payroll_slip_email_status`
  - `desktop_payroll_slip_email_enqueue`
  - `desktop_payroll_slip_email_cancel`
  - `desktop_payroll_slip_email_drain`
- **Gateway tunggal:** `web-desktop/src/lib/gateways/payroll-slip-email.ts` (tersalin otomatis ke Mobile lewat `sync-frontend-lib.ts`).
- **Runner:** `AutoSlipEmailRunner.tsx` (atau satu panggilan tambahan `useKetukBerkala` di `AutoPemberitahuanRunner.tsx`, masuk `filesToCopy` agar identik di Web/Desktop dan Mobile) + pemicu cepat di `RunDetailClient.tsx` Web dan Mobile sesudah transisi `PAID`.

### 6.5 Invarian `references/` yang berlaku (rujukan, tidak disalin)
- `references/06-payroll-and-system-hardening.md`: tidak ada float untuk uang; angka slip dibekukan per run, tidak dihitung ulang; state machine payroll tidak dilonggarkan; `idempotency` anti kirim ganda.
- `references/09-auth-provisioning-lupa-password-totp.md`: `app_mail_config` cloud-only, kunci API tidak pernah kembali ke klien, stempel waktu perbandingan selalu dari database (`datetime('now')`), bukan `new Date()`/jam lokal.
- `references/12-build-android-wa-mobile.md`: sakelar kirim keluar bawaan MATI; pembatalan/antrean di Mobile menulis ke cloud; email tidak memakai template bebas sunting yang bisa merusak isi wajib.
- `references/13-rasional-audit-gate.md`: semua audit gate wajib lulus tanpa melonggarkan atau memberi pengecualian.
- `references/17-gaji-unit-telegram-pajak.md`: pola antrean cloud-only + `aktif_sejak` + jendela 7 hari + klaim atomik; baca PPh 21 & BPJS dari `breakdown_snapshot` beku tanpa hitung ulang.
- `references/18-hris-kepegawaian.md`: tabel sensitif kepegawaian/keuangan khusus cloud (`PESAN_LURING` saat offline); SQL kembar diperiksa harfiah oleh tes; izin dinilai dari sesi.
- `references/19-aturan-domain-rinci.md`: stempel waktu tampilan WIB (`+7 hours`), Zod `.strict()`, IPC parameter `camelCase`, doc comment `///` sebelum `#[tauri::command]`, pemotongan string Rust pakai `.chars()`.

---

## 7. Temuan dari kode

Diverifikasi langsung pada basis kode (2026-12-01).

### Perlu diubah atau celah yang ditemukan
1. **Pengirim email Rust hanya mendukung teks polos.** `TursoClient::deliver_mail` (`web-desktop/src-tauri/src/desktop/turso.rs:17428-17492`) hanya mengirim `text` (Resend) dan `textContent` (Brevo), belum mengirim `html`/`htmlContent` maupun `reply_to`/`replyTo`, berbeda dari TS `sendMail` (`web-desktop/src/lib/server/mail/mail-store.ts:138-189`). Wajib diseragamkan agar email slip gaji dari Desktop/Mobile berformat sama dengan Web.
2. **Pratinjau cetak slip Web/Desktop tidak meneruskan `company_profile`.** `RunDetailClient.tsx:562` memanggil `<SlipGajiPrintView run={run} item={selectedSlip} />` tanpa prop `companyName`/`branchName`/`address`/`phone`, sehingga memakai nilai bawaan `BRANDING`. Email slip harus membaca `company_profile` dari cloud, dan layar cetak diselaraskan agar tidak berbeda dengan email yang diterima pegawai.
3. **Salinan teks dan placeholder lama di `MailSettingsCard.tsx`.** Judul dan deskripsi (`web-desktop/src/components/MailSettingsCard.tsx:133-140`) menyebut kartu ini khusus untuk "Lupa Password", dan placeholder input masih `no-reply@sppg.id` / `https://absensi.sppg.id` (`:208`, `:228`), melanggar aturan branding "tanpa SPPG di UI".
4. **Tidak ada crate PDF di Rust.** `web-desktop/src-tauri/Cargo.toml` tidak memiliki crate generator PDF (hanya `base64 = "0.22"` di `:39`), sedangkan `web-desktop/package.json` hanya memiliki `jspdf` (`:49`) untuk klien. Karena itu format HTML + teks murni adalah satu-satunya opsi lintas platform yang identik tanpa membengkakkan build Rust/APK (`Q-1`).
5. **Izin `payroll.run.disburse` dan `payroll.export` masuk paket `admin` bawaan.** Di `web-desktop/src/lib/rbac/catalog.ts:143-179,670-857`, hanya `payroll.config.manage` (Superadmin) dan `payroll.rapel.manage` (Sensitif) yang dikecualikan dari `admin`. Bila kirim slip memakai izin sensitif baru `payroll.slip.send` (`Q-3 (a)`), ia wajib ditambahkan ke `SENSITIVE_MUTATION_PERMISSIONS` (`catalog.ts:684`) DAN `ADMIN_DEFAULT_EXCLUDED_PERMISSIONS` (`turso.rs:663`) secara serentak.

### Sudah ada dan dipakai ulang (tidak dibuat dua kali)
- **Konfigurasi & transport email sistem:** `app_mail_config` (`db-migrations.ts:417-428`, `turso.rs:2417-2432`), `mail-config.ts` (`MAIL_PROVIDERS`, `escapeHtml`, `describeMailFailure` `:169-234`), `mail-store.ts` (`sendMail` `:138-211`), `MailSettingsCard.tsx` (Web `settings/page.tsx:1407` dan Mobile `mobile/src/components/MailSettingsCard.tsx`).
- **Email masing-masing pegawai:** `master_data.email` sudah ada di 4 lapis sejak v56 (`db-schema.ts:102-104`, `storage.rs:632-633`, `db-migrations.ts:771`, `turso.rs:5622`), editable di `IsianGuru.tsx:406-417` dan `IsianKaryawan.tsx:295-312`, serta divalidasi/dinormalisasi lewat `emailPersonil` / `turso::email_personil` (`academic.rs:1753`, `operational.rs:238,438,639`) dan `operators/contact.ts:12-44`.
- **Data slip beku & format label pajak:** `payroll_runs` (`db-migrations.ts:1195-1208`), `payroll_items` (`db-migrations.ts:1212-1235` + migrasi `:1367,1374,2515,2520`), `payroll_audit_logs` (`:1239-1248`), penjaga cloud agar `PAID` tidak tertimpa (`turso.rs:14128`), serta `bacaPajakSnapshot` / `labelPph` (`validations/pajak.ts`) dan `SlipGajiPrintView.tsx:61-311` sebagai acuan isi slip.
- **Pola template pesan tervalidasi (*single-pass*):** `WA_TEMPLATE_PLACEHOLDERS`, `renderWaTemplate`, `validateWaTemplate`, `composeWaMessage` (`web-desktop/src/lib/validations/wa-notification.ts:321-450`) sebagai acuan langsung penyuntingan subjek/pembuka/penutup email slip gaji.
- **Pola antrean khusus cloud & runner periodik:** `notifikasi_telegram` (`db-migrations.ts:3562-3577`), `TELEGRAM_SQL_GAJI_STATUS` (`validations/telegram.ts:222-233`), `aktif_sejak` (`services/telegram.ts:269-274`), klaim atomik 5 menit & retry 3× (`services/wa-sender.ts:45-48,275-304`), tab Pengaturan **Gaji & Pajak** (`settings/page.tsx:157,1482-1487`), serta pemicu pascatransisi di `RunDetailClient.tsx` Web (`:122-129`) dan Mobile (`:206-208`).

---

## 8. Urutan pengerjaan

Dibagi 3 sub-fase yang dapat diselesaikan satu sesi per sub-fase (mengikuti disiplin hemat konteks di `CLAUDE.md`: tulis seluruh langkah satu sub-fase dulu, lalu satu putaran gerbang di akhir).

### Sub-fase 1a — Skema v80, RBAC, dan modul aturan kembar TS ↔ Rust
| # | Langkah | Gerbang (tes / audit bukti selesai) |
| :-- | :-- | :-- |
| 1 | Catat angka `audit:contract` sebelum perubahan. Tambah tabel khusus cloud `app_payroll_slip_setting` dan `payroll_slip_email` (+ 3 indeks) di `db-migrations.ts` dan `turso.rs`; naikkan `CURRENT_SCHEMA_VERSION` & `CLIENT_SCHEMA_VERSION` `79 → 80`, sentinel `-2055 → -2056`, `REQUIRED_TABLE_COUNT` `149 → 151`, `isDatabaseSchemaReady`, `schema-consistency.test.ts`, serta uji migrasi sentinel `-2055 → -2056` di `turso.rs`. | `audit:schema`; `bun test schema-consistency.test.ts`; `cargo test sentinel` (Desktop) |
| 2 | Tambah izin `payroll.slip.send` (bila `Q-3 (a)`) di `rbac/catalog.ts` (`SENSITIVE_MUTATION_PERMISSIONS`), `db-migrations.ts`, dan `turso.rs` (`app_permission` + `ADMIN_DEFAULT_EXCLUDED_PERMISSIONS` + `rbac-migration.test.ts` versi 80). | `bun test rbac-migration.test.ts`; tes seed Admin Rust (`ADMIN_DEFAULT_EXCLUDED_PERMISSIONS`) |
| 3 | Tulis modul murni kembar `validations/payroll-slip-email.ts` ↔ `desktop/payroll_slip_email.rs` (validasi pengaturan + template subjek/pembuka/penutup ber-*placeholder* aman, `id_antrean_otomatis`, klasifikasi galat HTTP, `render_slip_email` HTML+teks dengan escaping ketat, seluruh konstanta & SQL kembar) + vektor `slip-email.vektor.json`. | `bun test payroll-slip-email.test.ts` (vektor + perbandingan harfiah SQL/konstanta terhadap Rust); `cargo test payroll_slip_email` (Desktop) |

### Sub-fase 1b — Transport HTML, service cloud TS + Rust, command, route, dan gateway
| # | Langkah | Gerbang (tes / audit bukti selesai) |
| :-- | :-- | :-- |
| 4 | Perluas `sendMail` (`mail-store.ts`) dengan `replyTo` opsional dan `TursoClient::deliver_mail` (`turso.rs`) dengan `body_html` + `reply_to` (Resend `html`/`reply_to`, Brevo `htmlContent`/`replyTo`); pastikan uji kirim & Lupa Password tidak berubah perilakunya. | `bun test mail-config.test.ts`; tes unit payload Resend/Brevo di Rust (`cargo test deliver_mail`) |
| 5 | Implementasikan service cloud `services/payroll-slip-email.ts` dan padanan Rust di `desktop/payroll_slip_email.rs` (`get/save_settings`, `status_run`, `enqueue_manual`, `cancel`, `drain` dengan deteksi `PAID >= aktif_sejak`, klaim atomik, jeda 700 ms, batch 20, hentikan siklus pada 401/403/429, serta `SLIP_EMAIL_ENQUEUE` di `payroll_audit_logs`). | `bun test services/payroll-slip-email.test.ts` (DB memori: run non-PAID ditolak, run lama pra-`aktif_sejak` dilewati, tanpa email → `Tanpa Email`, klaim ganda aman, 429 menghentikan batch); `cargo test payroll_slip_email` (Desktop `local_file`) |
| 6 | Daftarkan 6 command `desktop_payroll_slip_email_*` di `commands.rs`, `lib.rs`, `build.rs`, `capabilities/default.json`, `permissions/autogenerated/` (Web/Desktop + Mobile), buat 6 route `POST /api/payroll/slip-email/*` (Zod `.strict()`, `assertSameOriginMutation`, `requireWebPermission`), dan buat gateway `gateways/payroll-slip-email.ts`. | `tsc --noEmit` (Web + Mobile); `audit:contract`; `audit:route-auth`; `audit:command-guard`; `audit:sql`; `audit:list-bound` |

### Sub-fase 1c — UI, runner, sinkronisasi Mobile, dan dokumentasi
| # | Langkah | Gerbang (tes / audit bukti selesai) |
| :-- | :-- | :-- |
| 7 | Tambah kartu pengaturan **Email Slip Gaji** di Pengaturan → tab **Gaji & Pajak** (`settings/page.tsx`, hanya `payroll.config.manage`), pakai komponen `Sakelar` resmi untuk aktif/nonaktif kirim otomatis, form edit subjek + pembuka + penutup dengan daftar *placeholder*, tombol kembalikan ke bawaan, dan pratinjau langsung contoh slip; rapikan teks/placeholder `MailSettingsCard.tsx` (hapus `sppg.id`); teruskan `company_profile` ke `SlipGajiPrintView` di `RunDetailClient.tsx`. | `tsc --noEmit`; Biome; `audit:a11y`; `audit:ui-guard`; `audit:kontras` |
| 8 | Tambah panel **Pengiriman Email Slip** di `web-desktop/src/app/payroll/runs/detail/RunDetailClient.tsx` (ringkasan status, kolom status per pegawai, tombol kirim belum terkirim / kirim ulang / proses sekarang / batalkan dengan dialog konfirmasi + `isSubmittingRef`, tampilkan `PESAN_LURING` saat offline). Tambah pemicu `drain` sesudah transisi `PAID` di `RunDetailClient.tsx` Web dan Mobile, serta pasang runner berkala di `AppShell.tsx` & `MobileAppShell.tsx`. *(Bila `Q-5 (b)`, bangun juga tampilan Mobile.)* | `tsc --noEmit` (Web + Mobile); Biome berkas berubah; `audit:ui-guard`; `audit:a11y`; `audit:page-guard` |
| 9 | Jalankan `sync-rust-modules.ts` (+ `payroll_slip_email.rs`) dan `sync-frontend-lib.ts` dari `mobile/`. Tambahkan paragraf ringkas invarian fitur ini di `references/17-gaji-unit-telegram-pajak.md` dan catat "Sudah dibangun" di berkas PRD ini. | `audit:contract`; `audit:schema`; lalu serahkan ke pemilik untuk `jalankan-antislop` → `jalankan-check` (termasuk `cargo test` penuh kedua workspace) dan uji kirim nyata (Resend/Brevo). |

---

## 9. Keputusan atas pertanyaan terbuka (disetujui 2026-12-01)

Seluruh pertanyaan `Q-1` sampai `Q-5` disetujui pemilik mengikuti rekomendasi:

| No | Pertanyaan | Rekomendasi | Alasan |
| :-- | :-- | :-- | :-- |
| **Q-1** | Format isi email slip gaji: **(a)** Email HTML rapi (layout tabel mirip cetak slip, siap *Save as PDF* dari klien email) + teks polos tanpa lampiran; atau **(b)** Lampiran PDF berpassword (mis. tanggal lahir)? | **(a)** | Bisa dirender identik di TS dan Rust tanpa menambah crate PDF di Rust (menjaga compile time & ukuran APK), ringan (<20 KB), dan tidak terganjal data tanggal lahir `hr_profil` yang banyak kosong. Lampiran PDF bisa jadi Fase 2 jika nanti dibutuhkan. |
| **Q-2** | Sumber alamat email penerima: **(a)** Hanya `master_data.email`; atau **(b)** `master_data.email` dengan cadangan `master_operator.email` (akun tertaut `id_karyawan`) bila kosong? | **(a)** | Satu sumber kebenaran yang sudah ada di form Guru & Karyawan; mencegah slip pribadi terkirim ke email akun sistem/TU bersama. |
| **Q-3** | Izin RBAC kirim slip gaji: **(a)** Izin baru sensitif `payroll.slip.send` (di luar paket `admin` bawaan, diberikan eksplisit ke Bendahara/Admin Gaji); atau **(b)** Pakai izin yang sudah ada `payroll.run.disburse`? | **(a)** | Konsisten dengan `notification.send` dan `payroll.rapel.manage`; email gaji keluar berisi data pribadi sensitif, memakai kuota API, dan tidak bisa ditarik kembali. |
| **Q-4** | Siapa yang menjalankan runner penguras antrean di latar: **(a)** Hanya sesi pemegang izin kirim (`payroll.slip.send` / Superadmin, pola `AutoWaSenderRunner`); atau **(b)** Setiap sesi login (pola `AutoTelegramRunner`)? | **(a)** | Menjaga *least privilege* (terminal pemindai lobi tidak mengeksekusi pengiriman data gaji); pemicu langsung sesudah `PAID` sudah langsung menguras batch pertama saat bendahara masih membuka layar. |
| **Q-5** | Cakupan layar Mobile: **(a)** Layar pengaturan & kontrol kirim manual di Web/Desktop saja (Mobile tetap ikut sinkronisasi + memicu antrean otomatis setelah `PAID`); atau **(b)** Paritas penuh tampilan kirim manual juga di Mobile? | **(a)** | Konsisten dengan HRIS Fase 8 (`Q-166`: transfer bank & pelaporan pajak hanya Web/Desktop); peninjauan daftar email & kirim massal puluhan/ratusan pegawai lebih aman di layar lebar. |

---

## 10. Sudah dibangun (2026-12-01)

Belum di-commit.

- **Skema v80 / sentinel `-2056` (`REQUIRED_TABLE_COUNT = 151`):** tabel khusus cloud `app_payroll_slip_setting` dan `payroll_slip_email` (+ 3 indeks) di `db-migrations.ts` dan `turso.rs`; `CURRENT_SCHEMA_VERSION`/`CLIENT_SCHEMA_VERSION = 80`; tanpa tabel snapshot atau rute outbox baru.
- **RBAC:** izin sensitif baru `payroll.slip.send` di `rbac/catalog.ts` (`SENSITIVE_MUTATION_PERMISSIONS`), `db-migrations.ts`, dan `turso.rs` (`app_permission` + `ADMIN_DEFAULT_EXCLUDED_PERMISSIONS`).
- **Transport email HTML + `reply_to`:** `sendMail` (`mail-store.ts`) dan `TursoClient::deliver_mail_rich` + `build_mail_provider_payload` (`turso.rs`) mendukung `html`/`htmlContent` dan `reply_to`/`replyTo` untuk Resend dan Brevo.
- **Modul kembar TS ↔ Rust:** `validations/payroll-slip-email.ts` + `services/payroll-slip-email.ts` ↔ `desktop/payroll_slip_email.rs` (tersalin ke `mobile/src-tauri/src/mobile/payroll_slip_email.rs`), vektor `slip-email.vektor.json`. Mendukung sakelar on/off (`aktif`, bawaan MATI, `aktif_sejak` cloud), sunting teks subjek/pembuka/penutup ber-*placeholder* aman satu lintasan, deteksi batch `PAID` baru (jendela 7 hari, ID deterministik `auto:<item_id>`), klaim atomik 5 menit, jeda 700 ms, batch maks 20, penghentian siklus + tunda 15 menit pada galat global (`401`/`403`/`429`/nonaktif), kirim manual per batch/pegawai + audit `SLIP_EMAIL_ENQUEUE`, dan batal baris `Menunggu`.
- **Command, rute, gateway:** 6 command `desktop_payroll_slip_email_*` (Desktop & Mobile lengkap `lib.rs`, `build.rs`, `capabilities/default.json`, `permissions/autogenerated/*.toml`), 6 route `POST /api/payroll/slip-email/*` (Zod `.strict()`, `assertSameOriginMutation`, `requireWebPermission`), dan gateway `gateways/payroll-slip-email.ts`.
- **UI & runner:** `SlipEmailSettingsCard.tsx` di Pengaturan → Gaji & Pajak (sakelar `Sakelar`, editor subjek/pembuka/penutup + chip placeholder + pratinjau contoh slip dalam `iframe` terisolasi), `PanelSlipEmailRun.tsx` di tab **Email Slip Gaji** detail batch `PAID` (`RunDetailClient.tsx`), `AutoSlipEmailRunner.tsx` (di `filesToCopy`, dipasang di `AppShell.tsx` & `MobileAppShell.tsx`), pemicu langsung pasca-`PAID` di Web/Desktop dan Mobile; perbaikan teks/placeholder `MailSettingsCard.tsx` (hapus `sppg.id`) dan penerusan `company_profile` ke `SlipGajiPrintView`.
- **Verifikasi:** `tsc --noEmit` Web + Mobile (0 galat), Biome bersih, `audit:schema` (151 tabel), `audit:contract` (478 Desktop / 482 Mobile command, 146 izin, 81 snapshot, 149 rute), `audit:sql`, `audit:route-auth`, `audit:command-guard`, `audit:ui-guard`, `audit:page-guard`, `audit:list-bound`, `audit:kontras` semuanya lulus (`audit:a11y` 0 pelanggaran pada berkas baru/diubah; 2 pelanggaran lama di `NolDepanAngka.tsx` tak disentuh). Tes TS lulus: `payroll-slip-email.test.ts` (5), `services/payroll-slip-email.test.ts` (3), `schema-consistency.test.ts` (1), `rbac-migration.test.ts` (10), `mail-config.test.ts` (15). Tes Rust Desktop lulus: 4/4 (`vektor_aturan_kembar_ts_dan_rust`, `alur_cloud_local_file_menolak_non_paid_dan_menjaga_aktif_sejak`, `sentinel_2055_memicu_skema_slip_email`, `deliver_mail_payload_resend_dan_brevo_memuat_html_dan_reply_to`).
- **Belum dijalankan (tugas pemilik):** `jalankan-antislop` → `jalankan-check` penuh (termasuk tes salinan Mobile & `cargo test` penuh kedua workspace) serta uji kirim nyata lewat Brevo/Resend.
