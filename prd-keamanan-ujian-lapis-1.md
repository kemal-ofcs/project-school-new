# PRD — Keamanan Ruang Ujian Lapis 1 (Anti-Curang Browser Tanpa Install) di `web-public`

Status: **Disetujui — Keputusan D-1 s.d. D-3 Terkunci (Siap Eksekusi Fase 1 s.d. Fase 4)**

Kondisi kode saat dokumen disusun:
- Versi migrasi skema terakhir (`web-desktop/src/lib/db-schema.ts`): **v83** (`ujian_jadwal`, `ujian_peserta`, `ujian_jawaban`).
- Seluruh tabel `ujian_*` berstatus **`CLOUD-ONLY`** (dibuat identik di `web-desktop/src/lib/db-migrations.ts` dan `web-desktop/src-tauri/src/desktop/turso.rs`, disalin ke `mobile/` via `bun run sync:mobile`, dan tidak masuk `SNAPSHOT_TABLES`).
- Validasi bersama ujian hidup di `web-desktop/src/lib/validations/ujian-pelaksanaan.ts` lalu disalin ke `web-public/src/lib/validations/ujian-pelaksanaan.ts` via `web-public/scripts/sync-shared-lib.ts`.
- Workspace target utama UI & API: `web-public/` (Next.js App Router).

---

## 1. Latar Belakang, Tujuan & Batas Realistis Browser

### 1.1 Masalah Saat Ini
Saat ini portal ujian siswa di `web-public` ([RuangUjianSiswa.tsx](file:///c:/dev/sekolah/web-public/src/app/(umum)/siswa/ujian/[id]/RuangUjianSiswa.tsx)) baru mencatat `document.visibilitychange` secara pasif ke penghitung `jumlah_pindah_tab`:
1. Tidak ada peringatan, tirai penutup soal, atau penguncian saat siswa keluar dari layar ujian.
2. Tidak mendeteksi **split-screen (2 layar HP)**, **floating window**, **tarik notifikasi / balas chat cepat**, **Circle to Search / Gemini overlay (tahan Home)** yang memicu `window.blur`, **sidebar AI browser**, maupun **multi-monitor**.
3. Tidak memblokir **copy-paste soal**, klik kanan, cetak halaman (`Ctrl+P`), atau Inspect Element (`F12`).
4. Tidak mencegah **login ganda / joki** (1 akun siswa dibuka bersamaan di 2 HP/laptop) atau 2 tab ujian sekaligus.
5. Penghitung pelanggaran masih mengandalkan angka delta yang dikirim client (`tambahPindahTab`), sehingga mudah dimanipulasi lewat DevTools.
6. Guru belum memiliki panel pengawasan langsung untuk melihat peserta yang melanggar, membuka kunci ujian, atau mereset perangkat siswa yang HP-nya bermasalah.

### 1.2 Tujuan Produk (Lapis 1 — Zero Install)
Menghadirkan **pengamanan ujian ketat langsung di browser biasa (Chrome, Edge, Safari)** pada HP maupun Laptop **tanpa mengharuskan siswa meng-install aplikasi tambahan**, dengan prinsip:
> **Paksa Fokus Layar Penuh → Deteksi Multi-Sinyal → Tutup Konten Soal Seketika → Penegakan Sanksi di Sisi Server → Kendali Penuh di Tangan Pengawas.**

### 1.3 Batas Realistis Browser vs Exam Browser (Transparansi)
| Vektor Kecurangan | Perlindungan Lapis 1 (Browser Biasa — PRD Ini) | Catatan Teknis / Rencana Lapis 2 |
| :--- | :--- | :--- |
| Pindah tab (`Ctrl+T`), `Alt+Tab`, `Alt+F4`, tombol Home | **Terdeteksi instan** (`visibilitychange` + `blur` + `fullscreenchange` + `beforeunload`) → soal langsung tertutup & pelanggaran tercatat ke server → terkunci setelah melewati batas. | Browser melarang situs mematikan tombol OS. Pemblokiran total tombol OS akan ditangani di **Lapis 2 (Safe Exam Browser / APK Exam Browser)** sebagai opsi tambahan jadwal. |
| HP Split-Screen (2 layar) & Floating Window | **Terdeteksi kuat** lewat rasio `outerHeight`/`outerWidth` terhadap `screen.avail*`, `resize`, dan `blur` → soal dibekukan sampai layar penuh kembali. | Dibedakan secara cerdas dari kemunculan **keyboard virtual HP** agar mengetik jawaban uraian tidak memicu *false positive*. |
| Tahan tombol Home (Circle to Search / Gemini / Assistant) | **Terdeteksi lewat `window.blur`** (dan perubahan fokus/fullscreen) → langsung menutup soal & mencatat pelanggaran. | Di sebagian kecil ROM Android, overlay sistem tertentu sangat cepat; penguncian mutlak tombol Home butuh Android Screen Pinning (Lapis 2). |
| Copy-paste, klik kanan, drag teks, Print PDF, shortcut DevTools | **Diblokir aktif** di halaman ujian + `@media print` menyembunyikan seluruh soal. | Diblokir tanpa langsung mengunci ujian untuk menghindari *false positive* sentuhan tidak sengaja di HP. |
| Login 1 akun di 2 HP/Laptop (joki) & 2 tab bersamaan | **Diblokir 100% di sisi server** (ikatan perangkat via cookie `HttpOnly` + hash di DB) & `BroadcastChannel` antar-tab. | Pengawas dapat melakukan **Reset Perangkat** bila HP siswa rusak/hang. |
| Foto layar pakai HP kedua / Screenshot | **Diperkecil dampaknya** dengan **Watermark dinamis** (`Nama • NIS • Jadwal`) di seluruh area soal + acak soal & opsi. | Pemblokiran screenshot tingkat OS (`FLAG_SECURE`) masuk cakupan Lapis 2. |

---

## 2. Audit Kondisi Eksisting (Zero Guesswork)

| Komponen | Lokasi Eksisting | Status & Rencana Pemakaian Ulang |
| :--- | :--- | :--- |
| DDL Tabel Ujian (v83) | `web-desktop/src/lib/db-migrations.ts` (`L3448-L3516`) & `web-desktop/src-tauri/src/desktop/turso.rs` (`L5522-L5590`) | Diperluas lewat **migrasi v84** (`ALTER TABLE` idempoten + tabel baru `ujian_pelanggaran`, tetap `CLOUD-ONLY`). |
| Konstanta Versi Skema | `web-desktop/src/lib/db-schema.ts` (`CURRENT_SCHEMA_VERSION = 83`) | Dinaikkan menjadi `84` (selaras dengan `turso.rs` dan tes konsistensi skema). |
| Validasi Bersama Ujian | `web-desktop/src/lib/validations/ujian-pelaksanaan.ts` → disalin ke `web-public/` via `sync-shared-lib.ts` | Tambah enum & skema Zod `.strict()` untuk konfigurasi keamanan jadwal dan jenis pelanggaran. |
| Form Jadwal Guru | `web-public/src/app/(umum)/guru/ujian/ModalBuatJadwal.tsx` & `DaftarJadwalUjian.tsx` | Tambah bagian **"Keamanan Ruang Ujian"** (preset Standar/Ketat + rincian opsi). |
| Halaman Koreksi & Kelola Jadwal Guru | `web-public/src/app/(umum)/guru/ujian/[id]/koreksi/WorkspaceKoreksiUjian.tsx` | **Reuse First:** tambah tab **`Pengawasan`** di halaman yang sudah ada (tanpa membuat rute top-level baru). |
| Layanan Jadwal & Peserta | `web-public/src/lib/services/ujian-jadwal.ts` & `ujian-siswa.ts` | Perluas query jadwal/peserta, tambah layanan penegakan kunci, perangkat, log pelanggaran, dan aksi pengawas. |
| Ruang Ujian Siswa | `web-public/src/app/(umum)/siswa/ujian/[id]/RuangUjianSiswa.tsx` | Tambah mesin pengawas client (`usePengawasUjian`), layar pra-masuk, tirai pelanggaran, layar terkunci, dan watermark. |
| Unggah Foto Cara Hitung | `RuangUjianSiswa.tsx` (`handleUnggahFotoJawaban`) & `/api/siswa/ujian/[id]/gambar` | Wajib diberi **jendela izin kamera terbatas** agar membuka kamera HP pada soal uraian berizin tidak dihitung sebagai pelanggaran. |
| Gerbang Lisensi `modeBacaSaja` | `web-public/src/proxy.ts` & `RuangUjianSiswa.tsx` | Semua endpoint baru wajib menghormati status baca-saja/terblokir secara konsisten. |

---

## 3. Keputusan Desain & Spesifikasi Aturan Bisnis (K-1 s.d. K-8)

### K-1. Pengaturan Keamanan Per Jadwal Ujian (`ujian_jadwal`)
Setiap jadwal ujian memiliki konfigurasi keamanan sendiri agar guru bisa membedakan kuis latihan santai dengan ulangan/UTS/UAS ketat:

| Pengaturan | Nilai | Bawaan Preset **Standar** | Bawaan Preset **Ketat** |
| :--- | :--- | :---: | :---: |
| `mode_keamanan` | `'standar'` \| `'ketat'` | `'standar'` | `'ketat'` |
| `batas_pelanggaran` | Integer `1..20` | `5` | `3` |
| `aksi_pelanggaran` | `'peringatan'` \| `'kunci_pengawas'` \| `'auto_kumpul'` | `'peringatan'` | `'kunci_pengawas'` |
| `wajib_fullscreen` | `0` \| `1` | `0` | `1` |
| `kunci_perangkat` | `0` \| `1` | `0` | `1` |
| `blokir_salin_tempel` | `0` \| `1` | `0` | `1` |
| `watermark_layar` | `0` \| `1` | `0` | `1` |

- **Kompatibilitas Mundur (Migrasi Aman):** Jadwal lama yang sudah ada sebelum v84 otomatis bernilai `mode_keamanan = 'standar'` dan `aksi_pelanggaran = 'peringatan'` agar ujian yang sedang berjalan tidak terganggu.
- **Preset Bawaan di Form Guru (Keputusan D-1):** Saat guru membuat jadwal baru di `ModalBuatJadwal`, **bawaan langsung `Ketat`** (Fullscreen wajib, Kunci 1 Perangkat, Blokir Salin-Tempel, Watermark, Batas 3x, Aksi *Kunci Pengawas*), dengan opsi 1-klik untuk pindah ke preset **Standar (Latihan / PR)** (hanya mencatat pindah tab pasif). Guru tetap dapat menyesuaikan batas pelanggaran (`1..20`) atau mengubah aksi menjadi *Kumpulkan Otomatis* atau *Peringatan Saja*.
- **Aturan Ubah Pengaturan Saat Ujian Berjalan (Keputusan D-3 — Hanya Melonggarkan):**
  - Selama jadwal masih `Draf` atau belum ada peserta yang mulai, guru bebas mengubah pengaturan keamanan secara penuh.
  - Begitu jadwal berstatus `Terbit` dan **sudah ada minimal 1 peserta mulai**, server dan UI **hanya mengizinkan pelonggaran** (untuk menyelamatkan situasi lapangan bila banyak HP bermasalah) dan **menolak pengetatan**:
    - `mode_keamanan`: boleh `ketat` → `standar`, ditolak `standar` → `ketat`.
    - `batas_pelanggaran`: hanya boleh naik (`baru >= lama`), tidak boleh turun.
    - `aksi_pelanggaran`: hanya boleh ke arah lebih longgar (`auto_kumpul` → `kunci_pengawas` → `peringatan`).
    - Sakelar `wajib_fullscreen`, `kunci_perangkat`, `blokir_salin_tempel`, `watermark_layar`: hanya boleh dimatikan (`1` → `0`), tidak boleh dinyalakan (`0` → `1`).
  - Helper validasi pelonggaran diletakkan di `ujian-pelaksanaan.ts` dan ditegakkan di server (`ujian-jadwal.ts`).
- **Ekstensibilitas Lapis 2:** Kolom `mode_keamanan` dirancang agar di masa depan dapat diperluas menambah `'exam_browser'` tanpa merombak tabel.

---

### K-2. Klasifikasi Pelanggaran: Berat vs Ringan & Anti-False-Positive

Agar sistem tegas terhadap kecurangan **namun tidak menghukum siswa yang tidak sengaja salah sentuh**, pelanggaran dibagi menjadi dua tingkat:

#### A. Pelanggaran Berat (`tingkat = 'berat'` — Menambah Kuota Kunci/Auto-Submit + Menutup Soal)
| Kode (`jenis`) | Pemicu Deteksi | Perilaku di Layar Siswa |
| :--- | :--- | :--- |
| `pindah_tab` | `document.visibilityState === 'hidden'` (pindah tab, minimize, tekan tombol Home, buka aplikasi lain). | Tirai gelap menutup soal + catat ke server. |
| `hilang_fokus` | `window.blur` (Alt+Tab, tarik notifikasi / quick reply WA, floating window, Circle to Search / Gemini overlay, klik monitor lain). | Tirai gelap menutup soal + catat ke server. |
| `keluar_fullscreen` | Keluar dari layar penuh (`document.fullscreenElement === null`) saat `wajib_fullscreen = 1` pada perangkat yang mendukung Fullscreen API. | Tirai gelap menutup soal sampai siswa klik **"Kembali ke Layar Penuh"**. |
| `split_screen` | Deteksi layar terbagi (2 layar HP), jendela desktop diperkecil drastis, Edge/Chrome AI Sidebar, atau DevTools docked. | Tirai gelap menutup soal sampai jendela kembali memenuhi layar. |
| `akses_perangkat_lain` | Server mendeteksi peserta membuka/memanggil API ujian dari perangkat/browser lain saat `kunci_perangkat = 1`. | Perangkat kedua langsung ditolak (`409`); insiden tercatat ke log pengawas. |

#### B. Pelanggaran Ringan / Aksi Diblokir (`tingkat = 'ringan'` — Diblokir + Dicatat di Log, TIDAK Memicu Kunci Otomatis)
| Kode (`jenis`) | Pemicu Deteksi | Perilaku di Layar Siswa |
| :--- | :--- | :--- |
| `salin_tempel` | Upaya `copy`, `cut`, `paste`, `contextmenu` (klik kanan / tekan lama menu salin), atau `dragstart` saat `blokir_salin_tempel = 1`. | Event dicegah (`preventDefault`), muncul banner/toast peringatan singkat; dicatat ke log (rate-limited maks 1x per 10 detik) tanpa langsung mengunci ujian. |
| `shortcut_terlarang` | Tombol `F12`, `Ctrl/Cmd+Shift+I/J/C`, `Ctrl/Cmd+U`, `Ctrl/Cmd+P`, `Ctrl/Cmd+S`, `PrintScreen`. | Event dicegah + toast peringatan + dicatat di log ringan. |
| `multi_monitor` | `window.screen.isExtended === true` (laptop terhubung 2 layar pada browser Chromium). | Muncul peringatan *"Terdeteksi layar tambahan"* + dicatat di log pengawas (1x per sesi). |
| `multi_tab_browser` | Siswa membuka tab kedua ke ujian yang sama di browser yang sama (terdeteksi via `BroadcastChannel` + `localStorage`). | Tab kedua langsung diblokir dengan pesan *"Ujian sudah dibuka di tab lain"*. |
| `manipulasi_tampilan` | `MutationObserver` mendeteksi elemen watermark dihapus/disembunyikan lewat Inspect Element. | Watermark langsung dipasang ulang otomatis + dicatat di log. |

#### C. Mekanisme Anti-False-Positive (Wajib)
1. **Deduplikasi & Cooldown 2.500 ms:** Satu aksi `Alt+Tab` atau tombol Home biasanya memicu `blur` + `visibilitychange` + `fullscreenchange` dalam rentang <300 ms. Mesin pengawas menggabungkan rentetan event dalam 2,5 detik menjadi **1 insiden pelanggaran berat** (memilih kode yang paling spesifik: `split_screen` > `pindah_tab` > `keluar_fullscreen` > `hilang_fokus`).
2. **Pengecualian Keyboard Virtual HP:** Saat `document.activeElement` adalah `<input>` atau `<textarea>` pada perangkat layar sentuh (`pointer: coarse`), penyusutan tinggi `visualViewport.height` akibat keyboard naik **tidak pernah dihitung sebagai `split_screen`**. Deteksi split-screen HP membandingkan:
   - Portrait: `window.outerHeight < screen.availHeight * 0.78` (atau `window.innerHeight < screen.availHeight * 0.68` **hanya jika** tidak ada input fokus dan `Math.abs(window.innerHeight - (visualViewport?.height ?? window.innerHeight)) < 40`).
   - Landscape / Desktop: `window.outerWidth < screen.availWidth * 0.78` atau `(window.outerWidth - window.innerWidth) > 180` (sidebar AI / DevTools docked).
3. **Jendela Izin Kamera Foto Cara Hitung:** Ketika siswa menekan tombol unggah foto jawaban pada soal uraian dengan `izinkanFotoJawaban = true`, sistem membuka *grace window* maksimal **45 detik** (maksimal 3 kali per butir soal, otomatis berakhir saat file dipilih atau halaman kembali fokus) agar membuka aplikasi kamera HP tidak dihitung pelanggaran.
4. **Adaptasi iOS Safari (iPhone):** iPhone Safari tidak mendukung Fullscreen API standar. Sistem mendeteksi `Boolean(document.documentElement.requestFullscreen)` — jika tidak tersedia, gerbang `wajib_fullscreen` otomatis masuk ke mode fokus maksimal (tetap menegakkan `visibilitychange`, `blur`, `split_screen`, `kunci_perangkat`, `watermark`, dan `blokir_salin_tempel`) tanpa memblokir siswa iPhone mengerjakan ujian.
5. **Masa Tenggang Transisi 3 Detik:** Selama 3 detik setelah klik *"Masuk Layar Penuh"*, event `resize`/`blur` transisi animasi browser diabaikan.

---

### K-3. Penegakan Sanksi Berbasis Server (Anti-Bypass DevTools)

1. **Pencatatan Real-Time (`POST /api/siswa/ujian/[id]/pelanggaran`):**
   - Setiap pelanggaran langsung dikirim ke server (bukan menunggu auto-save 10 detik).
   - Bila koneksi internet siswa sedang putus sesaat, insiden diantrekan ke `sessionStorage` bersama antrean jawaban, lalu disinkronkan begitu `online` kembali.
2. **Evaluasi Atomik di Server:**
   - Server menghitung jumlah pelanggaran `tingkat = 'berat'` milik `id_peserta` sejak `dibuka_kunci_terakhir_at` (jika guru memilih *reset hitungan* saat buka kunci) atau total kumulatif (jika guru hanya memberi tambahan kesempatan).
   - Untuk menjaga kesederhanaan (YAGNI) dan kejelasan angka di layar siswa maupun guru:
     - `ujian_peserta` menyimpan kolom `pelanggaran_efektif` (jumlah pelanggaran berat yang sedang dihitung menuju `batas_pelanggaran`), sementara `ujian_pelanggaran` menyimpan seluruh riwayat permanen dan `jumlah_pindah_tab` tetap bertambah untuk kompatibilitas laporan lama.
   - Ketika `pelanggaran_efektif >= jadwal.batas_pelanggaran`:
     - Jika `aksi_pelanggaran === 'kunci_pengawas'`: server langsung menetapkan `is_terkunci = 1`, `terkunci_at = datetime('now')`, `alasan_terkunci = <jenis terakhir>`.
     - Jika `aksi_pelanggaran === 'auto_kumpul'`: server langsung mengeksekusi logika finalisasi pengumpulan ujian (`kumpulkanUjianSiswa`) di dalam transaksi yang sama dan mengembalikan status akhir (`Menunggu_Uraian` / `Selesai`) ke client.
3. **Blokade Total Saat `is_terkunci = 1`:**
   - Halaman SSR `/siswa/ujian/[id]` **tidak mengirim daftar butir soal** selama `is_terkunci = 1` (hanya mengirim metadata status terkunci + sisa waktu). Dengan demikian, me-refresh halaman atau memanipulasi DOM tidak akan membocorkan soal.
   - Endpoint `POST /jawaban`, `POST /gambar`, dan `POST /kumpul` (oleh siswa) **menolak dengan HTTP `423 Locked`** selama `is_terkunci = 1`.
   - **Timer Tetap Berjalan (Keputusan D-2):** Waktu ujian (`batas_at`) tetap berjalan sesuai jam server selama `is_terkunci = 1` (tanpa pause dan tanpa perpanjangan waktu saat buka kunci) agar siswa tidak menyalahgunakan status terkunci untuk menghentikan timer.

---

### K-4. Kunci 1 Perangkat Aktif (Anti-Joki) & Single-Tab Lock

1. **Cookie Perangkat `HttpOnly` (`sppg_ujn_dev`):**
   - Saat siswa memanggil `POST /api/siswa/ujian/[id]/mulai` (atau masuk ke ruang ujian pertama kali setelah *Reset Perangkat*):
     - Jika browser belum memiliki cookie `sppg_ujn_dev`, server membangkitkan token acak 32 karakter hex dan memasangnya sebagai cookie `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` (di production), berumur 7 hari.
     - Server menghitung `SHA-256(tokenCookie + ":" + idPeserta)` dan menyimpannya ke `ujian_peserta.token_perangkat_hash`.
   - Karena cookie bersifat `HttpOnly`, skrip di halaman maupun `document.cookie` di DevTools tidak dapat menyalin nilainya ke perangkat lain.
2. **Verifikasi di Setiap Akses (ketika `kunci_perangkat = 1`):**
   - Pada muat halaman `/siswa/ujian/[id]` serta semua endpoint `/jawaban`, `/gambar`, `/pelanggaran`, `/kumpul`:
     - Jika `token_perangkat_hash` sudah terisi dan tidak cocok dengan cookie request saat ini → server menolak (`409 PERANGKAT_BERBEDA`) dan mencatat 1 baris `akses_perangkat_lain` di `ujian_pelanggaran` (dibatasi 1 log per menit per peserta agar tidak spam).
     - Siswa di perangkat kedua melihat layar jelas: *"Ujian ini sedang aktif di perangkat lain. Jika perangkat Anda sebelumnya bermasalah, minta pengawas melakukan Reset Perangkat."*
3. **Reset Perangkat oleh Guru/Pengawas:**
   - Guru menekan **"Reset Perangkat"** pada peserta tersebut → server mengosongkan `token_perangkat_hash = NULL` dan menaikkan `jumlah_reset_perangkat += 1`.
   - Perangkat baru yang dibuka siswa berikutnya otomatis mengikat hash perangkat baru tersebut dan melanjutkan dari jawaban tersimpan terakhir.
4. **Anti-Multi-Tab di Browser yang Sama:**
   - `RuangUjianSiswa` membuka kanal `BroadcastChannel("sppg_ujian_" + idPeserta)` (dengan fallback `localStorage` event). Jika tab baru dibuka saat tab lama aktif, tab baru langsung menonaktifkan tampilan soal dan menampilkan pesan *"Ruang ujian sudah aktif di tab lain."*

---

### K-5. Watermark Layar & Anti-Print

1. **Watermark Dinamis:**
   - Saat `watermark_layar = 1`, area pengerjaan soal diberi lapisan transparan (`pointer-events-none select-none`, rotasi `-24deg`, opacity rendah ~`0.07` agar nyaman dibaca di mode terang maupun gelap) berpola diagonal berisi:
     `{namaSiswa} • {nis} • {kodeJadwalRingkas}`.
   - Dijaga `MutationObserver` ringan agar jika dihapus lewat DevTools langsung terpasang kembali + dicatat `manipulasi_tampilan`.
2. **Anti-Print CSS:**
   - Saat ruang ujian aktif, aturan `@media print` menyembunyikan kontainer soal (`display: none !important`) dan hanya menampilkan blok pemberitahuan bahwa dokumen soal ujian tidak dapat dicetak.

---

### K-6. Pengalaman Ruang Ujian Siswa (`RuangUjianSiswa.tsx`)

1. **Gerbang Pra-Masuk (Mode Ketat):**
   - Sebelum soal dirender pertama kali (atau setelah reload), tampil kartu briefing singkat:
     - Daftar aturan aktif (Layar Penuh wajib, dilarang pindah tab/aplikasi/split-screen, batas pelanggaran `N` kali, sanksi kunci/kumpul otomatis).
     - Tombol utama **"Masuk Layar Penuh & Kerjakan Soal"**.
2. **Indikator Keamanan di Top Bar:**
   - Badge ringkas di sebelah timer: `Aman (0/3)` (hijau), `Peringatan (2/3)` (amber), atau `Terkunci` (merah).
3. **Tirai Pelanggaran (Overlay Penutup Soal):**
   - Begitu pelanggaran berat terjadi dan belum melampaui batas, soal langsung ditutup tirai penuh menampilkan:
     - Jenis pelanggaran dalam bahasa jelas (mis. *"Terdeteksi pindah aplikasi / tab"* atau *"Terdeteksi layar terbagi (Split-Screen)"*).
     - Penghitung pelanggaran terbaru dari server (`Pelanggaran 2 dari 3`).
     - Tombol **"Kembali ke Layar Penuh & Lanjutkan"** (untuk `split_screen`, tombol baru aktif setelah jendela kembali penuh).
4. **Layar Terkunci (Menunggu Pengawas):**
   - Menampilkan ikon gembok, alasan kunci, jumlah pelanggaran, sisa waktu ujian, tombol **"Cek Status Buka Kunci"**, serta auto-polling ringan tiap **5 detik** ke `/api/siswa/ujian/[id]/status-kunci` (berhenti saat tab tidak aktif) agar begitu guru membuka kunci, ruang ujian otomatis terbuka kembali.
5. **Konfirmasi Tutup Tab (`beforeunload`):**
   - Memasang `beforeunload` saat `statusKoreksi === 'Mengerjakan'` agar `Alt+F4`, `Ctrl+W`, atau klik tutup tab memunculkan dialog konfirmasi bawaan browser.

---

### K-7. Panel Pengawasan Langsung untuk Guru (`/guru/ujian/[id]/koreksi`)

Menambah tab **`Pengawasan`** di [WorkspaceKoreksiUjian.tsx](file:///c:/dev/sekolah/web-public/src/app/(umum)/guru/ujian/[id]/koreksi/WorkspaceKoreksiUjian.tsx) (tab aktif bawaan saat jadwal masih berstatus `Terbit` dan ada peserta aktif):

1. **Header Ringkasan Live** (auto-refresh setiap 10 detik saat tab `Pengawasan` dibuka + tombol manual *Segarkan*):
   - Total Peserta, Sedang Mengerjakan, **Terkunci** (highlight merah bila > 0), Sudah Kumpul, Total Pelanggaran Berat.
2. **Filter Cepat:** `Semua` | `Terkunci` | `Ada Pelanggaran` | `Mengerjakan` | `Selesai`.
3. **Tabel Pengawasan Peserta:**
   - Nama & NIS siswa.
   - Status pengerjaan (`Belum Mulai`, `Mengerjakan`, `Terkunci`, `Menunggu Uraian`, `Selesai`).
   - Progres jawaban (`14/25 soal`) & sisa waktu.
   - Pelanggaran (`2/3` + badge jenis pelanggaran terakhir + jam WIB).
   - Status Perangkat (`Terikat` / `Reset 1x`).
   - **Aksi Pengawas:**
     - **Buka Kunci** (bila `is_terkunci = 1`): dialog konfirmasi dengan 2 pilihan:
       1. *Buka Kunci & Reset Hitungan ke 0* (direkomendasikan bila siswa terkena telepon masuk / salah pencet).
       2. *Buka Kunci & Beri 1 Kesempatan Terakhir* (`pelanggaran_efektif = batas - 1`).
     - **Reset Perangkat** (bila `kunci_perangkat = 1` dan status `Mengerjakan`): melepas ikatan perangkat dengan konfirmasi singkat.
     - **Log Pelanggaran**: modal linimasa lengkap seluruh pelanggaran berat & ringan peserta tersebut (waktu WIB, jenis, detail).
     - **Paksa Kumpulkan**: mengumpulkan ujian peserta tertentu secara paksa dengan konfirmasi ganda (berguna bagi siswa yang terbukti curang berat di kelas).

---

### K-8. Perubahan Skema Database (Migrasi v84 — `CLOUD-ONLY`)

Wajib diterapkan **identik** pada kedua jalur provisioning:
- `web-desktop/src/lib/db-migrations.ts`
- `web-desktop/src-tauri/src/desktop/turso.rs`
- `web-desktop/src/lib/db-schema.ts` (`CURRENT_SCHEMA_VERSION = 84`)
- Disinkronkan ke `mobile/` via `bun run sync:mobile` (tidak masuk `storage.rs` maupun `SNAPSHOT_TABLES`).

#### 1. Kolom Tambahan pada `ujian_jadwal`
```sql
ALTER TABLE ujian_jadwal ADD COLUMN mode_keamanan TEXT NOT NULL DEFAULT 'standar' CHECK (mode_keamanan IN ('standar', 'ketat'));
ALTER TABLE ujian_jadwal ADD COLUMN batas_pelanggaran INTEGER NOT NULL DEFAULT 3 CHECK (batas_pelanggaran >= 1 AND batas_pelanggaran <= 20);
ALTER TABLE ujian_jadwal ADD COLUMN aksi_pelanggaran TEXT NOT NULL DEFAULT 'peringatan' CHECK (aksi_pelanggaran IN ('peringatan', 'kunci_pengawas', 'auto_kumpul'));
ALTER TABLE ujian_jadwal ADD COLUMN wajib_fullscreen INTEGER NOT NULL DEFAULT 0 CHECK (wajib_fullscreen IN (0, 1));
ALTER TABLE ujian_jadwal ADD COLUMN kunci_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (kunci_perangkat IN (0, 1));
ALTER TABLE ujian_jadwal ADD COLUMN blokir_salin_tempel INTEGER NOT NULL DEFAULT 0 CHECK (blokir_salin_tempel IN (0, 1));
ALTER TABLE ujian_jadwal ADD COLUMN watermark_layar INTEGER NOT NULL DEFAULT 0 CHECK (watermark_layar IN (0, 1));
```

#### 2. Kolom Tambahan pada `ujian_peserta`
```sql
ALTER TABLE ujian_peserta ADD COLUMN pelanggaran_efektif INTEGER NOT NULL DEFAULT 0 CHECK (pelanggaran_efektif >= 0);
ALTER TABLE ujian_peserta ADD COLUMN is_terkunci INTEGER NOT NULL DEFAULT 0 CHECK (is_terkunci IN (0, 1));
ALTER TABLE ujian_peserta ADD COLUMN terkunci_at TEXT;
ALTER TABLE ujian_peserta ADD COLUMN alasan_terkunci TEXT;
ALTER TABLE ujian_peserta ADD COLUMN jumlah_buka_kunci INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_buka_kunci >= 0);
ALTER TABLE ujian_peserta ADD COLUMN token_perangkat_hash TEXT;
ALTER TABLE ujian_peserta ADD COLUMN jumlah_reset_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_reset_perangkat >= 0);
```

#### 3. Tabel Baru `ujian_pelanggaran` (`CLOUD-ONLY`)
```sql
CREATE TABLE IF NOT EXISTS ujian_pelanggaran (
  id_pelanggaran TEXT PRIMARY KEY,
  id_peserta TEXT NOT NULL,
  id_jadwal TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN (
    'pindah_tab',
    'hilang_fokus',
    'keluar_fullscreen',
    'split_screen',
    'akses_perangkat_lain',
    'salin_tempel',
    'shortcut_terlarang',
    'multi_monitor',
    'multi_tab_browser',
    'manipulasi_tampilan'
  )),
  tingkat TEXT NOT NULL DEFAULT 'berat' CHECK (tingkat IN ('ringan', 'berat')),
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ujian_pelanggaran_peserta ON ujian_pelanggaran(id_peserta, created_at);
CREATE INDEX IF NOT EXISTS idx_ujian_pelanggaran_jadwal ON ujian_pelanggaran(id_jadwal, created_at);
```

---

## 4. Kontrak API Baru & Perubahan Endpoint (`web-public`)

Seluruh endpoint mutasi wajib melalui proteksi CSRF same-origin (`isSameOriginRequest`), rate limiting, validasi Zod `.strict()`, pengecekan sesi (`wajibSesiSiswa` / `wajibSesiGuru`), dan pengecekan cakupan `id_guru` / `id_siswa`.

| Endpoint | Method | Aktor | Fungsi Utama |
| :--- | :---: | :---: | :--- |
| `/api/siswa/ujian/[id]/pelanggaran` | `POST` | Siswa | Mencatat pelanggaran real-time, menaikkan `pelanggaran_efektif` (untuk `berat`), dan mengeksekusi kunci/auto-kumpul atomik di server bila mencapai `batas_pelanggaran`. |
| `/api/siswa/ujian/[id]/status-kunci` | `GET` | Siswa | Polling ringan (tiap 5 detik saat terkunci) untuk mengecek apakah pengawas sudah membuka kunci dan memeriksa sisa waktu. |
| `/api/siswa/ujian/[id]/mulai` *(diperbarui)* | `POST` | Siswa | Memasang cookie `sppg_ujn_dev` (`HttpOnly`) dan mengikat `token_perangkat_hash` bila `kunci_perangkat = 1`. |
| `/api/siswa/ujian/[id]/jawaban`, `/gambar`, `/kumpul` *(diperbarui)* | `POST` | Siswa | Menolak dengan `423` bila `is_terkunci = 1`, dan menolak dengan `409` (+ catat `akses_perangkat_lain`) bila `token_perangkat_hash` tidak cocok. |
| `/api/guru/ujian/[id]/pengawasan` | `GET` | Guru | Mengambil ringkasan live peserta + log pelanggaran terbaru untuk tab Pengawasan. |
| `/api/guru/ujian/[id]/pengawasan/buka-kunci` | `POST` | Guru | Membuka kunci peserta (`mode: 'reset_nol' \| 'satu_kesempatan'`). |
| `/api/guru/ujian/[id]/pengawasan/reset-perangkat` | `POST` | Guru | Mengosongkan `token_perangkat_hash` peserta dan mencatat `jumlah_reset_perangkat += 1`. |
| `/api/guru/ujian/[id]/pengawasan/paksa-kumpul` | `POST` | Guru | Memaksa finalisasi pengumpulan ujian peserta tertentu (menjalankan alur koreksi otomatis & sinkron nilai bila 100% objektif). |

---

## 5. Rencana Fase Implementasi & Kriteria Penerimaan

### Fase 1 — Skema v84 & Validasi Kanonik
- Tambah migrasi idempoten v84 di `web-desktop/src/lib/db-migrations.ts` dan `web-desktop/src-tauri/src/desktop/turso.rs` + naikkan `CURRENT_SCHEMA_VERSION = 84`.
- Tambah konstanta, label bahasa Indonesia, helper klasifikasi pelanggaran, dan skema Zod `.strict()` di `web-desktop/src/lib/validations/ujian-pelaksanaan.ts`.
- Jalankan `bun run sync:mobile` dan `bun run sync:shared` (di `web-public`) + tes konsistensi skema (`audit:schema`, `schema-consistency.test.ts`, tes unit validasi).

### Fase 2 — Backend Pengamanan, Kunci Perangkat & API Pengawas
- Perbarui `ujian-jadwal.ts` dan `ujian-siswa.ts` untuk membaca/menyimpan konfigurasi keamanan jadwal, memeriksa `is_terkunci` & `token_perangkat_hash`, mencatat `ujian_pelanggaran`, serta menjalankan `kunci_pengawas` / `auto_kumpul`.
- Tambahkan layanan & route API baru untuk pelanggaran, cek status kunci, buka kunci, reset perangkat, dan paksa kumpul.
- Tulis tes integrasi LibSQL in-memory di `web-public/src/lib/services/ujian-keamanan.test.ts` (mencakup: batas pelanggaran → terkunci → `423` saat simpan jawaban → buka kunci → lanjut normal; `auto_kumpul`; perangkat berbeda → `409` + log → reset perangkat → klaim ulang; isolasi akses antar guru/siswa).

### Fase 3 — Mesin Pengawas Client & UI Ruang Ujian Siswa
- Buat hook/modul terpisah `web-public/src/lib/client/pengawas-ujian.ts` (deteksi multi-sinyal, deduplikasi 2,5 detik, anti-false-positive keyboard HP, deteksi split-screen, multi-tab `BroadcastChannel`, grace window kamera 45 detik, fallback iOS Safari) + tes unit logika heuristiknya.
- Perbarui `RuangUjianSiswa.tsx` & halaman `/siswa/ujian/[id]/page.tsx`: layar pra-masuk mode ketat, watermark dinamis + `MutationObserver`, `@media print` guard, tirai pelanggaran, layar terkunci + auto-polling, layar perangkat berbeda, dan indikator keamanan di header.

### Fase 4 — UI Guru (Form Jadwal + Tab Pengawasan Live) & Verifikasi Akhir
- Perbarui `ModalBuatJadwal.tsx`, `DaftarJadwalUjian.tsx` (edit jadwal), dan `ModalBuatRemedial.tsx` (mewarisi pengaturan keamanan jadwal induk) untuk pengaturan keamanan ujian.
- Tambahkan tab **`Pengawasan`** di `WorkspaceKoreksiUjian.tsx` lengkap dengan kartu ringkasan live, filter, tombol Buka Kunci / Reset Perangkat / Paksa Kumpulkan, dan modal linimasa log pelanggaran.
- Format Biome (`bunx biome format --write .`), sinkronisasi modul bersama, serta uji terarah di `web-desktop` dan `web-public`.

---

## 6. Kriteria Penerimaan (Acceptance Criteria)

1. **Pindah tab / `Alt+Tab` / Home / Split-Screen** pada jadwal bermode `ketat` langsung menutup soal dalam <300 ms, hanya dihitung **1 kali** per insiden (tidak berganda), dan tercatat permanen di `ujian_pelanggaran`.
2. **Mengetik uraian di HP** (keyboard virtual naik) dan **mengunggah foto cara hitung** pada soal berizin **tidak memicu** pelanggaran `split_screen` maupun `hilang_fokus`.
3. Ketika pelanggaran berat mencapai `batas_pelanggaran` pada mode `kunci_pengawas`, **server langsung mengunci peserta**: reload halaman tidak lagi menampilkan soal, dan pengiriman jawaban lewat API ditolak (`423`).
4. Guru menekan **Buka Kunci** di tab Pengawasan → dalam ≤5 detik layar siswa otomatis terbuka kembali tanpa kehilangan jawaban sebelumnya.
5. Login akun siswa yang sama dari HP/browser kedua saat `kunci_perangkat = 1` langsung ditolak (`409`) dan tercatat di log pengawas; setelah guru klik **Reset Perangkat**, HP pengganti dapat melanjutkan ujian dengan mulus.
6. Jadwal lama (sebelum migrasi v84) tetap berjalan normal tanpa error dan tanpa mengubah perilaku ujian yang sudah berjalan.

---

## 7. Keputusan Final (Terkunci)

Seluruh keputusan desain berikut telah disetujui dan menjadi acuan wajib saat eksekusi:

| ID | Topik | Keputusan Final |
| :--- | :--- | :--- |
| **D-1** | Bawaan jadwal baru | Langsung **Mode Ketat** (`wajib_fullscreen = 1`, `kunci_perangkat = 1`, `blokir_salin_tempel = 1`, `watermark_layar = 1`, `batas_pelanggaran = 3`, `aksi_pelanggaran = 'kunci_pengawas'`), tetap bisa diubah ke `Standar` di form. |
| **D-2** | Timer saat peserta terkunci | Waktu ujian (`batas_at`) **tetap berjalan** sesuai jam server (tanpa pause dan tanpa perpanjangan waktu saat buka kunci). |
| **D-3** | Edit keamanan saat ujian berjalan | Setelah ada peserta yang mulai, guru **hanya boleh melonggarkan** pengaturan keamanan (turunkan `ketat` → `standar`, naikkan `batas_pelanggaran`, longgarkan `aksi_pelanggaran`, matikan sakelar `1` → `0`) dan tidak boleh memperketat. |
