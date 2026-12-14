# Product Requirements Document (PRD): Pembaruan Modul Penilaian & Jembatan e-Rapor Multi-Jenjang

| Atribut Dokumen | Keterangan |
| :--- | :--- |
| **Produk** | Manajemen Sekolah (Web, Desktop, Android) |
| **Modul** | Akademik & KBM — **Penilaian & e-Rapor** (Pembaruan dari v1.0.0) |
| **Pemilik Produk** | Kemal Office Studio |
| **Tanggal Dokumen** | 14 Desember 2026 |
| **Cakupan Jenjang** | Semua Jenjang: **SD/MI, SMP/MTs, SMA/MA, dan SMK/MAK** |
| **Status** | Draft v1.0 (Siap Tinjau Teknis & Skema Database) |

---

## 1. Latar Belakang & Tujuan Produk

### 1.1 Masalah Saat Ini
Modul **Penilaian** pada *Manajemen Sekolah v1.0.0* baru mencakup tiga fungsi dasar: *Pengaturan Nilai* (jenis penilaian dan bobot), *Penilaian* (input angka per mata pelajaran), dan *Rekap Nilai Akhir* berbasis bobot. Struktur ini belum memenuhi kebutuhan operasional sekolah di Indonesia yang wajib mengikuti alur **e-Rapor Kemendikdasmen (Kurikulum Nasional / Kurikulum Merdeka)**, yang mensyaratkan penilaian berbasis Tujuan Pembelajaran (TP), deskripsi capaian otomatis, komponen kokurikuler dan non-akademik per jenjang, serta kompatibilitas berkas impor `.xlsx` ke aplikasi e-Rapor resmi.

### 1.2 Visi & Strategi Produk
Menjadikan modul Penilaian sebagai **ruang kerja asesmen harian guru dan wali kelas** yang terintegrasi penuh dengan modul lain di *Manajemen Sekolah* (tanpa input ulang), sekaligus berfungsi sebagai **Jembatan e-Rapor** untuk mengekspor data ke aplikasi e-Rapor resmi pemerintah per jenjang dan menerbitkan rapor internal sekolah (PDF & Portal Wali).

### 1.3 Indikator Keberhasilan (KPI)
* **Kesesuaian Ekspor e-Rapor:** $\ge 98\%$ berkas `.xlsx` hasil ekspor diterima langsung oleh menu impor nilai e-Rapor resmi SD, SMP, SMA, dan SMK tanpa koreksi manual kolom identitas maupun batas karakter.
* **Efisiensi Kerja Guru & Wali Kelas:** Pengurangan waktu penyusunan deskripsi rapor dan rekap ketidakhadiran minimal $60\%$ berkat generator deskripsi TP dan penarikan otomatis `Leger Kehadiran` (*Leger Beku*).
* **Konsistensi Lintas Platform:** $0$ selisih angka pembulatan nilai akhir maupun teks deskripsi antara aplikasi Web (TypeScript) dan Desktop/Android (Rust).
* **Kompatibilitas Mundur:** Data nilai sekolah lama yang memakai skema bobot tetap terbaca tanpa kerusakan saat migrasi.

---

## 2. Ruang Lingkup & Matriks Multi-Jenjang

Tampilan formulir, kelompok mata pelajaran, komponen rapor, dan profil ekspor menyesuaikan otomatis berdasarkan atribut **Jenjang** pada setiap **Unit** sekolah di modul `Akademik` (sehingga satu yayasan yang memiliki unit SD, SMP, SMA, dan SMK sekaligus dalam satu database tetap terlayani secara presisi).

### 2.1 Matriks Fitur Per Jenjang

| Komponen / Aturan | SD / MI | SMP / MTs | SMA / MA | SMK / MAK |
| :--- | :--- | :--- | :--- | :--- |
| **Pemetaan Fase & Tingkat** | Fase A (Kls 1–2), Fase B (Kls 3–4), Fase C (Kls 5–6) | Fase D (Kls 7–9) | Fase E (Kls 10), Fase F (Kls 11–12) | Fase E (Kls 10), Fase F (Kls 11–12/13) |
| **Pengelompokan Mapel** | Wajib, Muatan Lokal | Wajib, Muatan Lokal | Umum, Pilihan/Peminatan (Fase F), Muatan Lokal | Umum (A), Kejuruan / Konsentrasi Keahlian (B), Pilihan, Muatan Lokal |
| **Format Nilai Intrakurikuler** | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian |
| **Kokurikuler / Projek (P5)** | Wajib (Skala: MB, SB, BSH, SAB + Catatan Proses) | Wajib (Skala: MB, SB, BSH, SAB + Catatan Proses) | Wajib (Skala: MB, SB, BSH, SAB + Catatan Proses) | Wajib (Skala: MB, SB, BSH, SAB + Catatan Proses) |
| **Ekstrakurikuler & Prestasi** | Wajib | Wajib | Wajib | Wajib |
| **Praktik Kerja Lapangan (PKL)** | Tidak tampil | Tidak tampil | Tidak tampil | **Wajib** (Mitra DUDI, lokasi, durasi bulan, nilai, keterangan) |
| **Tinggi/Berat Badan & Kesehatan** | **Wajib** (terhubung opsional ke `Kunjungan UKS`) | Opsional (nonaktif default) | Opsional (nonaktif default) | Opsional (nonaktif default) |
| **Keputusan Semester Genap** | Naik Kelas / Tinggal Kelas / Lulus (Kls 6) | Naik Kelas / Tinggal Kelas / Lulus (Kls 9) | Naik Kelas / Tinggal Kelas / Lulus (Kls 12) | Naik Kelas / Tinggal Kelas / Lulus (Kls 12/13) |
| **Preset Ekspor `.xlsx` e-Rapor** | Profil e-Rapor SD | Profil e-Rapor SMP | Profil e-Rapor SMA | Profil e-Rapor SMK |

### 2.2 Di Luar Ruang Lingkup (*Out of Scope*)
* Pengiriman data langsung (*direct API push*) ke server lokal DAPODIK/e-Rapor Kemendikdasmen (mengingat e-Rapor pemerintah beroperasi pada instalasi lokal tertutup dan menggunakan mekanisme impor file `.xlsx` resmi).
* Perhitungan ijazah/transkrip kelulusan nasional e-Ijazah (dicadangkan untuk iterasi lanjutan setelah arsip *Rapor Beku* lintas semester terkumpul).

---

## 3. Peran Pengguna & Hak Akses (RBAC)

Hak akses mengikuti sistem peran di modul `Operator` dengan validasi ganda di sisi antarmuka dan sisi server.

| Peran / Penugasan | Wewenang di Modul Penilaian |
| :--- | :--- |
| **Superadmin** | Seluruh akses; berwenang membuka kunci (*unfreeze*) **Rapor Beku** dengan alasan wajib tercatat di log audit, serta memperbarui profil mapper ekspor e-Rapor. |
| **Admin / TU / Wakasek Kurikulum** | Mengatur konfigurasi kurikulum per unit, skala KKTP, kelompok mapel, penugasan wali kelas/pembina/fasilitator, memantau progres input seluruh guru, mengunduh leger & paket ekspor e-Rapor sekolah, serta memvalidasi pembekuan rapor. |
| **Guru Mata Pelajaran** | Mengelola Master TP, mengisi asesmen formatif/sumatif, menyunting deskripsi capaian, dan mengekspor file impor e-Rapor khusus untuk rombel & mapel yang ditugaskan kepadanya. |
| **Wali Kelas** *(atribut baru di Rombel)* | Memantau kelengkapan nilai seluruh mapel di kelasnya, menarik *Leger Beku* kehadiran, mengisi catatan wali kelas, tanggapan orang tua, prestasi, data fisik (SD), keputusan kenaikan kelas, serta mengajukan pembekuan rapor rombel. |
| **Koordinator / Fasilitator Kokurikuler** | Mengelola tema/kegiatan kokurikuler (P5), memetakan dimensi/elemen, dan menginput capaian kualitatif serta catatan proses siswa pada kelompok projeknya. |
| **Pembina Ekstrakurikuler** | Mengelola daftar anggota ekskul per semester dan menginput predikat serta deskripsi kegiatan siswa. |
| **Pembimbing PKL** *(khusus SMK)* | Menginput mitra DUDI, periode, nilai, dan keterangan PKL untuk siswa bimbingannya. |
| **Wali Murid & Siswa** *(Portal Publik)* | Melihat dan mengunduh PDF rapor (*read-only*) hanya setelah rapor berstatus **Dibekukan & Dipublikasikan** oleh sekolah. |

---

## 4. Alur Kerja Utama (*End-to-End User Flow*)

1. **Konfigurasi Awal (Admin/Kurikulum):** Menentukan jenjang pada setiap Unit (`SD`/`SMP`/`SMA`/`SMK`), menetapkan Wali Kelas dan Fase pada tiap Rombel, mengelompokkan Mata Pelajaran, serta memilih mode hitung nilai dan rentang KKTP.
2. **Penyusunan TP (Guru Mapel):** Mengisi atau mengimpor daftar Tujuan Pembelajaran per mapel, fase, dan semester. TP ini otomatis tersedia saat guru mengisi `Jurnal Mengajar`.
3. **Pencatatan Asesmen Harian (Guru Mapel — Tahan Offline):** Guru mengisi ceklis ketercapaian formatif per TP serta skor sumatif lingkup materi dan STS/SAS melalui grid bergaya spreadsheet.
4. **Pengolahan Nilai & Deskripsi (Otomatis + Kurasi Guru):** Sistem menghitung 1 Nilai Akhir bulat (0–100) dan merakit otomatis 2 kalimat deskripsi (capaian tertinggi & area perlu bimbingan). Guru meninjau, mengedit bila perlu, dan menandai nilai mapel *Siap Verifikasi*.
5. **Input Non-Intrakurikuler (Paralel):** Fasilitator menginput Kokurikuler, Pembina menginput Ekskul, Pembimbing menginput PKL (SMK), dan Wali Kelas melengkapi Prestasi serta data Fisik/Kesehatan (SD).
6. **Konsolidasi Wali Kelas:** Wali kelas menarik rekap Sakit/Izin/Alfa dari `Leger Kehadiran` (*Leger Beku*), melihat ringkasan kelengkapan nilai, mengisi catatan wali kelas serta status kenaikan/kelulusan (semester genap).
7. **Pra-Validasi (*Pre-flight Check*) & Pembekuan:** Sistem memindai seluruh syarat wajib (NISN, nilai kosong, batas karakter deskripsi, kelengkapan kehadiran). Bila lolos, admin/wali membekukan data menjadi **Rapor Beku (Snapshot)**.
8. **Distribusi & Ekspor:**
   * **Ke Pemerintah:** Ekspor `.xlsx` format impor e-Rapor per mapel atau bundel `.zip` satu rombel/unit sesuai jenjang.
   * **Ke Internal & Wali:** Cetak PDF Rapor (STS / Akhir Semester / Kokurikuler), ekspor Leger Kelas (`.xlsx`/`.pdf`), serta publikasi ke **Portal Wali/Siswa** dan pengiriman pemberitahuan via antrean `Notifikasi WA`.

---

## 5. Spesifikasi Fungsional Detail

### 5.1 Penyesuaian Modul Prasyarat (`Akademik`)
Agar modul Penilaian mendukung semua jenjang tanpa duplikasi data, tambahkan atribut berikut pada modul `Akademik` yang sudah ada:
* **FR-01 (Unit Sekolah):** Penambahan field wajib `jenjang` (`SD`, `SMP`, `SMA`, `SMK`) dan `kurikulum_aktif` (`KURIKULUM_NASIONAL`, `K13_TRANSISI` opsional).
* **FR-02 (Rombel / Kelas):** Penambahan field `tingkat` (1–13), `fase` (otomatis terisi dari tingkat & jenjang, dapat disesuaikan), dan `wali_kelas_id` (relasi ke `Guru / PTK`).
* **FR-03 (Mata Pelajaran):** Penambahan field `kelompok_mapel` (sesuai jenjang), `kode_mapel_dapodik` (opsional untuk pencocokan ekspor e-Rapor), `urutan_cetak_rapor`, dan flag `is_mapel_pilihan` (untuk SMA Fase F / SMK).

### 5.2 Tab 1 — Pengaturan Penilaian & Kurikulum
* **FR-04 (Mode Perhitungan Nilai Akhir):** Menyediakan dua mode per unit/semester agar kompatibel dengan panduan pemerintah sekaligus kebijakan sekolah swasta:
  1. **Mode Kurikulum Nasional (Default):** Rata-rata murni dari seluruh nilai *Sumatif Lingkup Materi* + *Sumatif Akhir Semester (SAS)* (atau bobot proporsional Sumatif Lingkup Materi vs SAS yang bisa diatur, misalnya $60\% / 40\%$). Asesmen Formatif tidak masuk perhitungan angka.
  2. **Mode Bobot Internal Yayasan (Kompatibilitas v1.0):** Mempertahankan skema komponen kustom berbobot (misalnya Tugas, UH, STS, SAS dengan total $100\%$) yang tetap menghasilkan 1 Nilai Akhir bulat (0–100).
* **FR-05 (Konfigurasi KKTP):** Admin dapat menetapkan interval KKTP default per unit (misalnya `0–60: Perlu Bimbingan`, `61–75: Cukup`, `76–88: Baik`, `89–100: Sangat Baik`) beserta nilai ambang batas ketuntasan (default `70` atau `75`) sebagai pemicu penanda warna dan rekomendasi deskripsi.
* **FR-06 (Aturan Pembulatan & Batas Karakter):**
  * Pembulatan angka akhir dikunci memakai standar **half-up** ke bilangan bulat (`0–100`), misalnya $84.5 \rightarrow 85$.
  * Batas karakter deskripsi default **300 karakter** per blok (dapat disesuaikan per unit bila versi e-Rapor berubah).
* **FR-07 (Identitas Cetak Rapor):** Pengaturan tanggal rapor STS, tanggal rapor semester, tempat terbit, nama & NIP/NIY Kepala Sekolah, serta opsi tanda tangan digital/QR verifikasi cetak.

### 5.3 Tab 2 — Master Tujuan Pembelajaran (TP)
* **FR-08 (Bank TP Terstruktur):** CRUD TP berdasarkan `Tahun Ajaran`, `Semester`, `Unit/Jenjang`, `Fase/Tingkat`, dan `Mata Pelajaran`. Setiap TP memiliki kode singkat (misal `TP-01`) dan rumusan kalimat kompetensi.
* **FR-09 (Validasi Panjang TP):** Menampilkan penghitung karakter *real-time* (peringatan lunak jika $> 100$ karakter, peringatan keras jika $> 150$ karakter) serta tips penulisan diawali kata kerja operasional tanpa mengulang nama siswa agar kalimat deskripsi otomatis terbaca natural.
* **FR-10 (Efisiensi Input TP):** Mendukung **Salin TP dari Semester/Tahun Lalu** dan **Impor TP via Excel**.
* **FR-11 (Integrasi Jurnal Mengajar):** Formulir `Jurnal Mengajar` menampilkan dropdown multi-pilih TP yang aktif untuk mapel & kelas tersebut, sehingga ketercapaian mengajar langsung terhubung dengan peta asesmen.

### 5.4 Tab 3 — Penilaian Intrakurikuler (Grid Input Guru)
* **FR-12 (Pemisahan Formatif & Sumatif):**
  * **Tab/Mode Formatif:** Matriks Siswa $\times$ TP dengan status cepat (`Tercapai`, `Perlu Bimbingan`, atau kosong) serta catatan singkat opsional.
  * **Tab/Mode Sumatif:** Guru dapat membuat kolom penilaian fleksibel (*Sumatif Lingkup Materi 1..N* yang diikat ke 1 atau lebih TP, ditambah *STS* dan *SAS*).
* **FR-13 (Pengalaman Input Ala Spreadsheet):**
  * Navigasi antar-sel memakai tombol panah, `Enter`, dan `Tab`.
  * Mendukung **Copy-Paste multi-baris/kolom** langsung dari Microsoft Excel atau Google Sheets.
  * Validasi instan: menolak input $< 0$, $> 100$, atau bukan angka; mendukung opsi *"Terapkan ke siswa kosong"*.
  * Opsional impor skor langsung dari hasil ujian daring di **Portal Guru** apabila sekolah menggunakan fitur ujian daring.
* **FR-14 (Generator Deskripsi Capaian Otomatis):**
  * Sistem secara deterministik merangkai 2 blok teks per siswa:
    * **Deskripsi Capaian Tertinggi:** Mengambil 1–2 TP dengan skor tertinggi (atau yang ditandai *Tercapai* pada formatif) dengan awalan baku yang dapat dikonfigurasi (misal: *"Menunjukkan penguasaan yang sangat baik dalam [rumusan TP]."*).
    * **Deskripsi Perlu Bimbingan:** Mengambil 1–2 TP dengan skor terendah di bawah ambang KKTP (atau yang ditandai *Perlu Bimbingan*) dengan awalan baku (misal: *"Perlu pendampingan dan penguatan dalam [rumusan TP]."*). Jika semua TP di atas ambang tertinggi, blok kedua berisi kalimat pengayaan/penguatan positif.
  * Guru dapat mengedit manual deskripsi tiap siswa (*override*) dengan penanda visual `Diedit Manual` agar tidak tertimpa saat klik regenerasi massal, kecuali guru memilih *"Reset ke Otomatis"*.
  * Penghitung karakter aktif (misal `248 / 300`) berwarna merah jika melewati batas e-Rapor.

### 5.5 Tab 4 — Penilaian Kokurikuler / Projek (P5 / Kokurikuler Nasional)
* **FR-15 (Pengaturan Kegiatan Kokurikuler):** Membuat 1–3 proyek/kegiatan per semester per fase/tingkat, menentukan Tema, Judul Projek, Deskripsi Singkat, Koordinator/Fasilitator, serta memilih target **Dimensi, Elemen, dan Sub-elemen** dari master referensi nasional yang sudah disediakan (*pre-seeded*).
* **FR-16 (Input Capaian Kualitatif):** Grid Siswa $\times$ Sub-elemen dengan pilihan 4 tingkat capaian: `MB` (*Mulai Berkembang*), `SB` (*Sedang Berkembang*), `BSH` (*Berkembang Sesuai Harapan*), `SAB` (*Sangat Berkembang*), plus kolom **Catatan Proses** (tersedia template cepat yang bisa disesuaikan per siswa).

### 5.6 Tab 5 — Ekstrakurikuler, Prestasi & Modul Khusus Jenjang
* **FR-17 (Ekstrakurikuler):** Master daftar ekskul & pembina, pendaftaran anggota per semester (bisa tambah massal per rombel), input predikat (`Sangat Baik`, `Baik`, `Cukup`, `Kurang`) dan keterangan singkat.
* **FR-18 (Prestasi Siswa):** Input jenis prestasi (Akademik/Non-Akademik), tingkat (Sekolah/Kabupaten/Provinsi/Nasional/Internasional), dan keterangan untuk dicetak di rapor.
* **FR-19 (Khusus SMK — Praktik Kerja Lapangan / PKL):** Hanya aktif pada unit berjenjang `SMK`. Mencatat nama Mitra DUDI, lokasi/kota, tanggal mulai–selesai (otomatis hitung durasi bulan), nilai angka/predikat, serta keterangan capaian kompetensi di dunia kerja.
* **FR-20 (Khusus SD — Pertumbuhan Fisik & Kesehatan):** Hanya aktif pada unit berjenjang `SD`. Mencatat tinggi badan (cm), berat badan (kg), kondisi pendengaran, penglihatan, dan gigi per semester. Menyediakan tombol **"Tarik Data Terbaru dari UKS"** yang mengambil catatan pengukuran terakhir dari modul `Kunjungan UKS` tanpa menimpa isian manual wali kelas.

### 5.7 Tab 6 — Rekap Wali Kelas, Pembekuan & Rapor Beku
* **FR-21 (Dasbor Progres Kelengkapan Kelas):** Wali kelas melihat status seluruh mapel di rombelnya (berapa siswa sudah terisi nilai & deskripsi), status kokurikuler, ekskul, dan PKL (SMK).
* **FR-22 (Tarik Otomatis Leger Kehadiran):** Tombol **"Tarik dari Leger Beku"** mengambil jumlah **Sakit, Izin, dan Tanpa Keterangan (Alfa)** langsung dari `Leger Kehadiran` (tab *Leger Beku*) untuk semester berjalan. Jika *Leger Beku* belum dibuat, sistem menampilkan peringatan dan tautan langsung ke modul `Leger Kehadiran`.
* **FR-23 (Catatan Wali Kelas & Referensi BK Terjaga):**
  * Formulir catatan wali kelas, kolom tanggapan orang tua/wali, dan keputusan **Kenaikan Kelas / Kelulusan** (otomatis muncul hanya pada Semester Genap).
  * **Panel Referensi BK (Opsional & Online-Only):** Jika perangkat sedang daring dan wali kelas diberi izin baca ringkasan, tampilkan indikator jumlah catatan pendampingan dari `Bimbingan Konseling` sebagai bahan pertimbangan menulis catatan wali — **tidak pernah** dicetak mentah di rapor dan tidak disinkronkan ke SQLite lokal demi menjaga kerahasiaan data BK.
* **FR-24 (Alur Status & Pembekuan *Rapor Beku*):**
  * Siklus status per Rombel/Siswa: `Draft` $\rightarrow$ `Siap Verifikasi` $\rightarrow$ `Terverifikasi Wali` $\rightarrow$ `Dibekukan (Rapor Beku)` $\rightarrow$ `Dipublikasikan`.
  * Saat dibekukan, sistem menyimpan *immutable snapshot* seluruh komponen rapor (identitas siswa, rombel, wali kelas, kepala sekolah, nilai akhir, deskripsi, kokurikuler, ekskul, PKL/fisik, kehadiran S/I/A, catatan, keputusan). Perubahan master TP, bobot, nama mapel, atau presensi di kemudian hari **tidak akan mengubah** arsip `Rapor Beku`.
  * Pembukaan kunci (*Unfreeze*) hanya dapat dilakukan oleh `Superadmin` dengan alasan wajib yang direkam di log audit, lalu versi snapshot dinaikkan (`v1` $\rightarrow$ `v2`) saat dibekukan ulang.

### 5.8 Tab 7 — Jembatan e-Rapor (Ekspor `.xlsx`) & Cetak Dokumen
* **FR-25 (Pra-Validasi / *Pre-flight Check*):** Sebelum ekspor e-Rapor atau pembekuan, sistem menjalankan pengecekan otomatis dan mengelompokkan temuan menjadi **Error (Memblokir)** dan **Peringatan (Opsional)**:
  * *Error:* NISN kosong/tidak 10 digit, nilai akhir di luar rentang `0–100`, nilai mapel wajib kosong, deskripsi melebihi batas karakter profil e-Rapor, atau `Leger Beku` kehadiran belum tersedia.
  * *Peringatan:* Siswa belum memiliki nilai ekskul, catatan wali kelas masih kosong, atau ada TP yang belum dinilai.
* **FR-26 (Ekspor Format Impor e-Rapor Berbasis *Configurable Mapper*):**
  * Menyediakan ekspor `.xlsx` per mata pelajaran maupun paket `.zip` per rombel/unit untuk **e-Rapor SD, SMP, SMA, dan SMK**.
  * Definisi nama sheet, baris awal data, header kolom, urutan kolom, dan aturan format disimpan dalam skema JSON profil mapper (misalnya `erapor_sd_2026.json`, `erapor_smp_2026.json`, `erapor_sma_2026.json`, `erapor_smk_2026.json`).
  * Jika pemerintah mengubah struktur template `.xlsx` pada pembaruan semester berikutnya, Superadmin/Kemal Office Studio cukup memperbarui berkas profil mapper tanpa mengubah skema database utama.
* **FR-27 (Cetak PDF & Leger):**
  * **Rapor STS / Tengah Semester (PDF):** Rekap nilai sumatif berjalan + kehadiran paruh semester.
  * **Rapor Akhir Semester (PDF):** Format cetak resmi adaptif sesuai jenjang (SD/SMP/SMA/SMK), mendukung cetak satuan maupun cetak massal 1 rombel dalam 1 berkas PDF.
  * **Rapor Kokurikuler / Projek (PDF):** Lembar terpisah sesuai ketentuan rapor projek.
  * **Leger Nilai Kelas (`.xlsx` & `.pdf`):** Tabel matriks seluruh siswa $\times$ seluruh mapel + rata-rata, total, ketidakhadiran, dan status kenaikan.
* **FR-28 (Publikasi Portal & Notifikasi WA):**
  * Setelah status menjadi `Dipublikasikan`, rapor PDF/tampilan ringkasan muncul otomatis di **Portal Wali** dan **Portal Siswa** (terproteksi akun masing-masing).
  * Menyediakan tombol kirim pengumuman terbit rapor ke antrean `Notifikasi WA` wali murid (dengan opsi filter berdasarkan kebijakan sekolah).

---

## 6. Persyaratan Teknis, Arsitektur & Kepatuhan

### 6.1 Pemisahan Lapisan Data (SQLite Lokal & LibSQL Pusat)
Skema data baru dipisah menjadi tiga kelompok logis agar sinkronisasi ringan dan arsip rapor abadi:
1. **Tabel Konfigurasi & Master:** `penilaian_config`, `master_tp`, `kokurikuler_projek`, `kokurikuler_dimensi_ref`, `ekskul_master`, `erapor_export_profile`.
2. **Tabel Transaksi Harian (Offline-Syncable):** `asesmen_header`, `nilai_formatif_tp`, `nilai_sumatif_detail`, `nilai_akhir_mapel` (termasuk deskripsi otomatis & override), `kokurikuler_nilai`, `ekskul_anggota_nilai`, `prestasi_siswa`, `pkl_nilai_smk`, `fisik_kesehatan_sd`, `catatan_wali_kelas`.
3. **Tabel Arsip Beku (Immutable Snapshot):** `rapor_snapshot` (menyimpan payload terstruktur/JSON tervalidasi + metadata versi, penandatangan, timestamp WIB, hash integritas, serta status publikasi).

### 6.2 Aturan Bisnis Kembar (TypeScript & Rust)
Mengikuti standar arsitektur *Manajemen Sekolah*, seluruh logika deterministik di modul Penilaian **wajib diimplementasikan kembar di TypeScript (Web) dan Rust (Tauri Desktop/Android)** serta lulus **shared test vectors** yang identik:
* Fungsi pembulatan nilai akhir (`round_half_up_0_100`).
* Kalkulator nilai akhir untuk *Mode Kurikulum Nasional* maupun *Mode Bobot Internal*.
* Engine perakit deskripsi otomatis dari himpunan TP + pemotongan aman (*smart truncate*) sesuai batas karakter Unicode.
* Engine validator *Pre-flight Check* e-Rapor.

### 6.3 Kontrak Offline-First & Sinkronisasi
Untuk menjaga keandalan di jaringan tidak stabil tanpa menimbulkan konflik pembekuan ganda:
* **Diizinkan Offline (SQLite + Outbox Transaksional):** Pengelolaan TP, input nilai formatif/sumatif, penyuntingan deskripsi, input kokurikuler, ekskul, PKL, fisik SD, serta draf catatan wali kelas. Sinkronisasi outbox dilakukan pada level sel/entri (*granular upsert*) dengan prioritas setelah data absensi, dan tarikan dari server tidak boleh menimpa perubahan lokal yang masih berada di antrean outbox.
* **Wajib Online (Database Pusat):**
  * Pembacaan panel referensi `Bimbingan Konseling` (mengikuti kebijakan kerahasiaan data BK yang hanya berada di database pusat).
  * Tindakan **Pembekuan Final (`Rapor Beku`)**, **Unfreeze**, dan **Publikasi ke Portal Wali / Notifikasi WA**, untuk menjamin konsistensi satu sumber kebenaran (*single source of truth*) dan mencegah dua perangkat membekukan versi berbeda secara bersamaan.

### 6.4 Keamanan, Kinerja & Kepatuhan UU PDP
* **Validasi Ganda:** Seluruh payload input divalidasi dengan skema **Zod** di sisi klien/web dan validasi ketat di sisi **Rust**, menggunakan penyeragaman waktu **WIB**.
* **Kepatuhan PDP & ROPA:** Pemrosesan data nilai, deskripsi, dan fisik siswa dicatat dalam ruang lingkup `ROP-01` (Data Induk Peserta Didik, Akademik, KBM & Penilaian) serta integrasi UKS/BK tunduk pada batas kerahasiaan `ROP-06`. Data seluruhnya tetap disimpan di wilayah hukum Indonesia atau server mandiri sekolah (*self-hosted* `sqld`).
* **Target Kinerja:**
  * Render grid input nilai untuk $40$ siswa $\times 12$ kolom asesmen $< 150\text{ ms}$ pada perangkat Desktop maupun Android kelas menengah.
  * Pembuatan paket ekspor `.xlsx` satu rombel ($36$ siswa $\times 14$ mapel) $< 3\text{ detik}$.
  * Pembuatan PDF cetak massal 1 rombel ($36$ siswa) $< 8\text{ detik}$.

---

## 7. Kriteria Penerimaan Utama (*Acceptance Criteria*)

* **AC-01 (Multi-Jenjang Adaptif):** Saat berpindah dari unit `SD` ke unit `SMK` dalam database yayasan yang sama, tab *Fisik & Kesehatan* otomatis hilang dan berganti menjadi tab *PKL*, pemetaan Fase berubah dari A–C menjadi E–F, dan preset ekspor e-Rapor berubah otomatis ke profil SMK.
* **AC-02 (Nol Input Ulang Kehadiran):** Angka Sakit, Izin, dan Alfa pada lembar rapor dan leger kelas cocok $100\%$ dengan `Leger Beku` pada modul `Leger Kehadiran` tanpa pengetikan manual.
* **AC-03 (Deskripsi Valid e-Rapor):** Setiap deskripsi hasil generator otomatis memiliki panjang $\le$ batas karakter yang dikonfigurasi (default $300$ karakter) dan tidak menimpa deskripsi yang sudah disunting manual oleh guru saat regenerasi massal dijalankan.
* **AC-04 (Integritas Rapor Beku):** Setelah rapor Semester Ganjil dibekukan, perubahan nama mapel, bobot nilai, atau revisi presensi harian tidak mengubah isi cetak PDF maupun tampilan Portal Wali untuk rapor yang sudah dibekukan tersebut.
* **AC-05 (Kesesuaian Ekspor):** File `.xlsx` hasil ekspor melewati uji unggah (*import test*) pada instalasi resmi e-Rapor masing-masing jenjang (SD, SMP, SMA, SMK) dengan $0$ galat struktur kolom.

---

## 8. Rencana Rilis Bertahap (*Implementation Roadmap*)

| Fase | Target Deliverables | Ketergantungan Utama |
| :--- | :--- | :--- |
| **Fase 1: Fondasi Multi-Jenjang & Intrakurikuler** | Pembaruan atribut `Akademik` (jenjang, fase, wali kelas, kelompok mapel), Pengaturan Penilaian (2 mode + KKTP), Master TP + integrasi `Jurnal Mengajar`, Grid Input Formatif/Sumatif, Engine Nilai & Deskripsi Kembar (TS + Rust + test vectors). | Migrasi skema SQLite/LibSQL v1.1. |
| **Fase 2: Komponen Rapor Lengkap & Rapor Beku** | Modul Kokurikuler (P5), Ekskul & Prestasi, PKL (SMK), Fisik/Kesehatan (SD + tarik `Kunjungan UKS`), Rekap Wali Kelas + tarik `Leger Beku`, Panel Referensi BK (online-only), dan mekanisme *Rapor Beku* + Audit Log. | Penyelesaian Fase 1. |
| **Fase 3: Jembatan e-Rapor, Cetak PDF & Portal** | *Pre-flight Check*, Configurable `.xlsx` Mapper untuk 4 jenjang (SD/SMP/SMA/SMK), generator PDF Rapor (STS, Semester, Kokurikuler, Leger), publikasi ke Portal Wali/Siswa & antrean `Notifikasi WA`. | Sampel file template `.xlsx` impor nilai asli dari e-Rapor SD, SMP, SMA, dan SMK. |