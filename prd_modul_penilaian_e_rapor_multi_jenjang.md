# Product Requirements Document (PRD): Pembaruan Modul Penilaian & Jembatan e-Rapor Multi-Jenjang

| Atribut Dokumen | Keterangan |
| :--- | :--- |
| **Produk** | Manajemen Sekolah (Web, Desktop, Android, & Portal Publik `web-public`) |
| **Modul** | Akademik & KBM — **Penilaian & e-Rapor** (Evolusi dari Fase N1–N3 eksisting) |
| **Pemilik Produk** | Kemal Office Studio |
| **Tanggal Dokumen** | 14 Desember 2026 |
| **Cakupan Jenjang** | Fokus 4 Jenjang Kemendikdasmen: **SD/MI, SMP/MTs, SMA/MA, dan SMK/MAK** *(unit PAUD/TK & Umum tetap aman dalam mode kompatibilitas)* |
| **Baseline Teknis** | Skema DB `v86` (`163` tabel), Modul Nilai N1–N3 + Kunci Semester `T-40` + Ujian Daring `v82–v86` |
| **Status** | **Revisi v1.1** (Diselaraskan dengan Arsitektur, Skema & Codebase Eksisting) |

---

## 1. Latar Belakang, Baseline Eksisting & Tujuan Produk

### 1.1 Evaluasi Kondisi Eksisting (Audit Codebase Saat Ini)
Modul **Penilaian** (`/nilai` pada Web, Desktop, dan Mobile) dan ekosistem terkait di *Manajemen Sekolah* sebenarnya sudah memiliki fondasi operasional yang kuat (Fase N1–N3, T-32/T-34, T-40, dan integrasi Ujian Daring `v82–v86`), yaitu:
* **Manajemen Penilaian & Jenis Dinamis:** Tabel `nilai_jenis` (5 jenis bawaan dari `jenis-nilai-bawaan.json` + jenis buatan sekolah), `nilai_penilaian` (mendukung pembuatan multi-rombel sekaligus, kuota bobot internal `100%` per jenis, dan pembekuan `kkm` saat dibuat), serta `nilai_siswa` (`NULL` = belum dinilai).
* **Pengaturan Nilai & Keamanan:** Bobot global lintas jenis + `nilai_bobot_kehadiran`, pengaturan `hari_sekolah` per `akademik_unit`, cakupan guru mapel berbasis `akademik_guru_mapel` (`grades.manage` vs `grades.manage_all`), serta **Kunci Nilai Semester** (`nilai_semester_terkunci` di `setting_gex_system`).
* **Rekap Nilai Akhir & PDF:** Perhitungan live kembar TS ↔ Rust (`nilai-akhir.ts` ↔ `nilai_akhir.rs`) dengan pembulatan *half-up* (`bulatAkhir`), integrasi kehadiran (`kehadiranSiswa`), ekspor Excel zero-dependency (`xlsx-writer.ts`), dan ekspor PDF per mapel (`rekapPdf.ts` memakai `jspdf` + `jspdf-autotable` offline + Android SAF).
* **Jembatan e-Rapor Awal (Fase N3):** `EksporErapor.tsx` & `validations/erapor.ts` sudah mengekspor `.xlsx`/`.txt` bertab dengan pemetaan jenis `LM/STS/SAS`, peringatan pra-ekspor dasar, dan deskripsi otomatis dari nama penilaian LM.
* **Integrasi Ujian Daring & Portal Publik:** Jadwal ujian di `/guru/ujian` (`web-public`) sudah otomatis membuat baris `nilai_penilaian` (`pnl-ujn-*`) dan menyinkronkan skor peserta ke `nilai_siswa` (menghormati kebijakan remedial & `nilai_semester_terkunci`). Portal Wali sudah memiliki `/wali/nilai` (skor asesmen harian) dan `/wali/rapor` (saat ini baru menampilkan **Rekap Kehadiran Rapor** dari `leger_kehadiran`).

### 1.2 Celah Utama yang Diselesaikan Pembaruan Ini
Meski fondasinya kuat, implementasi saat ini masih memiliki **7 celah struktural** untuk memenuhi alur **e-Rapor Kemendikdasmen (Kurikulum Nasional / Kurikulum Merdeka)** secara utuh lintas jenjang:
1. **Belum Ada Atribut Jenjang Eksplisit & Fase:** `akademik_unit` menyimpan daftar tingkat sebagai JSON di kolom `keterangan` (preset SMA dan SMK masih digabung), dan `akademik_rombel` belum memiliki atribut `fase` maupun penegakan cakupan otorisasi `id_wali_kelas` di modul Nilai.
2. **Bobot Masih Global Satu Sekolah:** `nilai_jenis.bobot` dan `nilai_bobot_kehadiran` berlaku seragam satu database, sehingga yayasan multi-unit (misalnya SD memakai Kurikulum Nasional tanpa bobot kehadiran, sementara SMK memakai bobot internal) tidak bisa diatur berbeda per unit.
3. **Belum Ada Master TP & Pemisahan Formatif–Sumatif:** Kolom `Kode_TP_Tercapai` dan `Kode_TP_Perlu_Bimbingan` di ekspor e-Rapor N3 masih kosong; guru belum bisa mengikat penilaian atau `Jurnal Mengajar` ke Tujuan Pembelajaran (TP) maupun menyunting deskripsi capaian per siswa di aplikasi.
4. **Input Skor Masih Per-Penilaian (Belum Grid Spreadsheet):** Input nilai dilakukan lewat modal satu penilaian per waktu dan belum mendukung navigasi spreadsheet / copy-paste multi-sel dari Excel pada Web/Desktop.
5. **Komponen Rapor Non-Intrakurikuler Belum Ada:** Belum ada modul Kokurikuler/Projek (P5), Ekstrakurikuler, Prestasi, PKL (khusus SMK), Fisik/Kesehatan (khusus SD), Catatan Wali Kelas, maupun Keputusan Kenaikan Kelas/Kelulusan.
6. **Belum Ada Rapor Beku (*Immutable Snapshot*) & Cetak Rapor Lengkap:** Rekap nilai masih dihitung live tanpa arsip rapor beku, belum ada cetak PDF Rapor STS/Akhir Semester/Kokurikuler maupun Leger Nilai lintas mapel, dan `/wali/rapor` baru menampilkan rekap kehadiran (bukan rapor akademik lengkap).
7. **Format Ekspor e-Rapor Belum Adaptif 4 Jenjang:** `erapor.ts` masih memakai 1 struktur kolom tetap (belum berbasis profil mapper JSON per jenjang SD/SMP/SMA/SMK dan belum mendukung bundel `.zip` satu rombel/unit).

### 1.3 Strategi Reuse-First (Dipertahankan vs Diperluas vs Baru)

| Komponen | Keputusan Arsitektur | Alasan Teknis |
| :--- | :--- | :--- |
| `nilai_penilaian` & `nilai_siswa` | **Dipertahankan & Diperluas** (bukan diganti tabel baru) | Menjaga 100% kompatibilitas data v1.0, sinkronisasi otomatis **Ujian Daring** (`pnl-ujn-*`), **Portal Wali `/wali/nilai`**, dan mekanisme kuota bobot/KKM eksisting. |
| `nilai_jenis`, `hari_sekolah`, `nilai_semester_terkunci` | **Dipertahankan** + dilengkapi `penilaian_config` per unit | Sekolah lama tetap berjalan tanpa migrasi paksa; yayasan multi-unit mendapat konfigurasi independen per unit. |
| `bulatAkhir`, `kehadiranSiswa`, `leger_kehadiran` | **Dipakai Ulang Langsung** | Sudah teruji paritas TS ↔ Rust dengan vektor kembar dan sudah dipakai `Leger Kehadiran`. |
| `EksporErapor.tsx` & `validations/erapor.ts` | **Ditingkatkan** menjadi *Configurable Mapper* 4 jenjang | Tetap memakai penulis `.xlsx` zero-dependency (`xlsx-writer.ts`, tanpa `ExcelJS`) dan `saveFileWithPicker` (mendukung Android SAF). |
| `web-public` `/wali/rapor` | **Ditingkatkan** menampilkan `rapor_snapshot` terpublikasi | Tetap menampilkan arsip `leger_kehadiran` untuk semester lama yang belum memiliki `rapor_snapshot`. |
| Master TP, Formatif, Deskripsi Override, Kokurikuler, Ekskul, Prestasi, PKL, Fisik SD, Catatan Wali, `rapor_snapshot` | **Dibangun Baru** | Entitas baru yang belum ada di skema `v86`. |

### 1.4 Indikator Keberhasilan (KPI)
* **Kesesuaian Ekspor e-Rapor:** $\ge 98\%$ berkas `.xlsx` hasil ekspor diterima langsung oleh menu impor nilai e-Rapor resmi SD, SMP, SMA, dan SMK tanpa koreksi manual kolom identitas maupun batas karakter.
* **Efisiensi Kerja Guru & Wali Kelas:** Pengurangan waktu penyusunan deskripsi rapor dan rekap ketidakhadiran minimal $60\%$ berkat generator deskripsi TP dan penarikan otomatis `leger_kehadiran` (*Leger Beku*).
* **Konsistensi Lintas Platform:** $0$ selisih angka pembulatan nilai akhir maupun teks deskripsi antara Web (TypeScript) dan Desktop/Android (Rust).
* **Kompatibilitas Mundur Penuh:** $100\%$ data nilai v1.0, jadwal Ujian Daring (`pnl-ujn-*`), dan arsip `leger_kehadiran` tetap terbaca utuh tanpa kerusakan setelah migrasi dari skema `v86`.

---

## 2. Ruang Lingkup & Matriks Multi-Jenjang

Tampilan formulir, label kelompok mata pelajaran, komponen rapor, dan profil ekspor menyesuaikan otomatis berdasarkan atribut **`jenjang`** pada setiap **`akademik_unit`** (sehingga satu yayasan yang memiliki unit SD, SMP, SMA, dan SMK sekaligus dalam satu database tetap terlayani secara presisi).

### 2.1 Matriks Fitur Per Jenjang

| Komponen / Aturan | SD / MI | SMP / MTs | SMA / MA | SMK / MAK |
| :--- | :--- | :--- | :--- | :--- |
| **Pemetaan Fase & Tingkat** | Fase A (Kls 1–2), Fase B (Kls 3–4), Fase C (Kls 5–6) | Fase D (Kls 7–9) | Fase E (Kls 10), Fase F (Kls 11–12) | Fase E (Kls 10), Fase F (Kls 11–12/13) |
| **Kelompok Mapel (Label Adaptif)** | Wajib, Muatan Lokal | Wajib, Muatan Lokal | Umum (`Wajib`), Pilihan (`Peminatan` Fase F), Muatan Lokal | Umum (`Wajib`), Kejuruan / Konsentrasi Keahlian (`Kejuruan`), Pilihan (`Peminatan`), Muatan Lokal |
| **Format Nilai Intrakurikuler** | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian | 1 Nilai Akhir (bulat 0–100) + Deskripsi Capaian |
| **Kokurikuler / Projek (P5)** | Wajib (Skala: `MB`, `SB`, `BSH`, `SAB` + Catatan Proses) | Wajib (Skala: `MB`, `SB`, `BSH`, `SAB` + Catatan Proses) | Wajib (Skala: `MB`, `SB`, `BSH`, `SAB` + Catatan Proses) | Wajib (Skala: `MB`, `SB`, `BSH`, `SAB` + Catatan Proses) |
| **Ekstrakurikuler & Prestasi** | Wajib | Wajib | Wajib | Wajib |
| **Praktik Kerja Lapangan (PKL)** | Tidak tampil | Tidak tampil | Tidak tampil | **Wajib** (Mitra DUDI, lokasi, durasi bulan, nilai, keterangan) |
| **Tinggi/Berat Badan & Kesehatan** | **Wajib** (input wali + tarik opsional online dari UKS) | Opsional (nonaktif default) | Opsional (nonaktif default) | Opsional (nonaktif default) |
| **Keputusan Semester Genap** | Naik Kelas / Tinggal Kelas / Lulus (Kls 6) | Naik Kelas / Tinggal Kelas / Lulus (Kls 9) | Naik Kelas / Tinggal Kelas / Lulus (Kls 12) | Naik Kelas / Tinggal Kelas / Lulus (Kls 12/13) |
| **Preset Ekspor `.xlsx` e-Rapor** | Profil e-Rapor SD | Profil e-Rapor SMP | Profil e-Rapor SMA | Profil e-Rapor SMK |

> **Kompatibilitas Unit Non-4-Jenjang (`PAUD/TK` & `UMUM`):** Karena `academic-levels.ts` saat ini sudah mendukung preset TK/PAUD dan Perguruan Tinggi/Umum, unit dengan `jenjang = 'PAUD'`, `'UMUM'`, atau `NULL` (data lama sebelum dikonfigurasi) tetap berjalan aman memakai Mode Bobot Internal v1.0 tanpa menampilkan tab khusus SD/SMK dan menampilkan banner pengingat agar Admin melengkapi pilihan jenjang unit.

### 2.2 Di Luar Ruang Lingkup (*Out of Scope*)
* Pengiriman data langsung (*direct API push*) ke server lokal DAPODIK/e-Rapor Kemendikdasmen (e-Rapor pemerintah beroperasi pada instalasi lokal tertutup dan menggunakan mekanisme impor berkas `.xlsx` resmi).
* Rapor naratif khusus PAUD/TK (ceklis perkembangan anak usia dini) dan transkrip SKS/IPK Perguruan Tinggi.
* Perhitungan ijazah/transkrip kelulusan nasional e-Ijazah (dicadangkan untuk iterasi lanjutan setelah arsip `rapor_snapshot` lintas semester terkumpul).

---

## 3. Peran Pengguna, Penugasan & Hak Akses (RBAC)

Sistem *Manajemen Sekolah* memiliki 9 peran sistem bawaan (`superadmin`, `admin`, `operator`, `scanner`, `yayasan`, `kepala-sekolah`, `kepegawaian`, `kepala-tu`, `guru-piket`), sedangkan peran operasional sekolah seperti **Guru Mapel**, **Wali Kelas**, **Wakasek Kurikulum**, **Koordinator Kokurikuler**, **Pembina Ekskul**, dan **Pembimbing PKL** dibentuk melalui **kombinasi Role Kustom + Izin RBAC + Penugasan Relasional** (terhubung ke `id_personil` akun operator).

### 3.1 Cakupan Wewenang Berbasis Penugasan & Izin

| Peran / Penugasan | Dasar Cakupan Data | Wewenang Utama di Modul Penilaian & e-Rapor |
| :--- | :--- | :--- |
| **Superadmin** | Seluruh sekolah | Seluruh akses; **satu-satunya** yang berwenang melakukan **Unfreeze** `Rapor Beku` (dengan alasan wajib tercatat di `rapor_audit_log`) serta memperbarui profil mapper ekspor e-Rapor. |
| **Admin / TU / Wakasek Kurikulum** *(pemegang `grades.configure` / `grades.manage_all` / `grades.freeze`)* | Seluruh unit/rombel | Mengatur `penilaian_config` per unit, KKTP, jenis & bobot, penugasan wali kelas/pembina/fasilitator, memantau progres seluruh guru, mengunduh leger & paket e-Rapor, memvalidasi pembekuan & publikasi rapor. |
| **Guru Mata Pelajaran** *(pemegang `grades.manage` tanpa `grades.manage_all`)* | Terbatas pada `(id_guru, id_mapel, id_rombel)` di `akademik_guru_mapel` | Mengelola Master TP, mengisi asesmen formatif & sumatif, menyunting deskripsi capaian, menandai mapel *Siap Verifikasi*, dan mengekspor `.xlsx` e-Rapor khusus mapel/rombel tugasnya. |
| **Wali Kelas** *(pemegang `grades.homeroom` atau `grades.manage`)* | Terbatas pada rombel di mana `akademik_rombel.id_wali_kelas = id_guru_akun` | Memantau kelengkapan nilai seluruh mapel di rombelnya, menarik `leger_kehadiran` beku, mengisi catatan wali, tanggapan ortu, prestasi, data fisik (SD), keputusan kenaikan kelas, serta menandai *Terverifikasi Wali* / mengajukan pembekuan. |
| **Koordinator / Fasilitator Kokurikuler** *(pemegang `grades.cocurricular`)* | Proyek yang ditugaskan (`id_koordinator`) atau semua bila `grades.manage_all` | Mengelola proyek kokurikuler (P5), memetakan dimensi/elemen, menginput skala `MB/SB/BSH/SAB` dan catatan proses siswa. |
| **Pembina Ekstrakurikuler** *(pemegang `grades.extracurricular`)* | Ekskul yang dibina (`id_pembina`) atau semua bila `grades.manage_all` | Mengelola anggota ekskul per semester dan menginput predikat serta keterangan kegiatan siswa. |
| **Pembimbing PKL** *(khusus SMK, pemegang `grades.pkl`)* | Siswa bimbingan (`id_pembimbing`) atau semua bila `grades.manage_all` | Menginput mitra DUDI, lokasi, periode, nilai, dan keterangan PKL siswa bimbingannya. |
| **Wali Murid & Siswa** *(Portal `web-public`)* | Hanya `sesi.idSiswa` sendiri | Melihat & mengunduh PDF rapor (*read-only*) pada `/wali/rapor` (dan opsional `/siswa/rapor`) **hanya** setelah `rapor_snapshot` berstatus `Dipublikasikan`. |

### 3.2 Penambahan Izin RBAC (`web-desktop/src/lib/rbac/catalog.ts`)
* **Izin Eksisting (tetap dipertahankan):** `grades.view`, `grades.manage`, `grades.manage_all` *(sensitif)*, `grades.configure` *(sensitif)*, `grades.delete` *(sensitif)*.
* **Izin Baru yang Ditambahkan:**
  * `grades.homeroom` — Akses konsolidasi wali kelas (dibatasi `akademik_rombel.id_wali_kelas` kecuali memegang `grades.manage_all`).
  * `grades.cocurricular` — Pengelolaan & input nilai kokurikuler/P5.
  * `grades.extracurricular` — Pengelolaan & input nilai ekstrakurikuler + prestasi.
  * `grades.pkl` — Pengelolaan & input nilai PKL (SMK).
  * `grades.freeze` *(masuk `SENSITIVE_MUTATION_PERMISSIONS`)* — Membekukan rapor menjadi `Rapor Beku`.
  * `grades.publish` *(masuk `SENSITIVE_MUTATION_PERMISSIONS`)* — Memublikasikan `Rapor Beku` ke Portal Wali/Siswa dan mengantrekan notifikasi WA.
  * `grades.unfreeze` *(masuk `SUPERADMIN_ONLY_PERMISSIONS`)* — Membuka kunci `Rapor Beku` dengan alasan wajib & audit log.
  * `grades.erapor_mapper` *(masuk `SUPERADMIN_ONLY_PERMISSIONS`)* — Memperbarui profil JSON mapper e-Rapor.
* **Guard Halaman & Backend:** Setiap `#[tauri::command]` dan API route Web (`POST`) wajib menegakkan `require_permission` / `require_any_permission` + verifikasi cakupan relasional dari **sesi** (bukan payload klien). Halaman Web/Desktop dijaga `canAccessArea → redirect("/forbidden")`; Mobile memakai `useEffect → router.replace("/dashboard" | "/login")`.

---

## 4. Alur Kerja Utama (*End-to-End User Flow*)

1. **Konfigurasi Awal (Admin/Kurikulum):** Menetapkan `jenjang` pada tiap `akademik_unit` (`SD`/`SMP`/`SMA`/`SMK`), melengkapi `fase` dan `id_wali_kelas` pada `akademik_rombel`, mengatur `urutan_cetak_rapor` & `kode_mapel_dapodik` di `akademik_mapel`, serta mengatur `penilaian_config` per unit (mode hitung, KKTP, batas karakter, identitas cetak rapor).
2. **Penyusunan Master TP (Guru Mapel):** Mengisi, menyalin dari semester sebelumnya, atau mengimpor daftar Tujuan Pembelajaran (`.xlsx`/`.csv`) per unit/fase/mapel/semester. Daftar TP ini otomatis muncul di formulir `Jurnal Mengajar`.
3. **Pencatatan Asesmen Harian (Guru Mapel — Offline-First):**
   * Mengisi ceklis **Formatif** per TP (`nilai_formatif_tp`).
   * Membuat dan mengisi skor **Sumatif** (*Sumatif LM 1..N* terikat TP, *STS*, *SAS*) di `nilai_penilaian` & `nilai_siswa` lewat grid spreadsheet (Web/Desktop) atau mode kartu cepat (Mobile).
   * Skor hasil **Ujian Daring** (`/guru/ujian`) tetap mengalir otomatis ke `nilai_penilaian`/`nilai_siswa` (`pnl-ujn-*`) dan dapat diikat ke TP/peran kurikulum.
4. **Pengolahan Nilai & Deskripsi (Otomatis + Kurasi Guru):** Sistem menghitung 1 Nilai Akhir bulat (`0–100`) secara live dan merakit otomatis 2 blok deskripsi capaian dari TP. Guru meninjau, mengedit bila perlu (*override*), dan menandai mapel *Siap Verifikasi*.
5. **Input Non-Intrakurikuler (Paralel — Offline-First):** Fasilitator mengisi Kokurikuler (P5), Pembina mengisi Ekskul, Pembimbing mengisi PKL (khusus SMK), dan Wali Kelas mengisi Prestasi serta data Fisik/Kesehatan (khusus SD, dengan opsi tarik online dari UKS bila tersedia).
6. **Konsolidasi Wali Kelas:** Wali kelas memantau progres rombelnya, menarik angka Sakit/Izin/Alfa dari `leger_kehadiran` (*Leger Beku*), meninjau panel referensi BK *(opsional & online-only)*, mengisi catatan wali, tanggapan ortu, dan keputusan kenaikan/kelulusan (Semester Genap), lalu menandai *Terverifikasi Wali*.
7. **Pra-Validasi (*Pre-flight Check*) & Pembekuan (Wajib Online):** Sistem memindai seluruh syarat wajib (Error memblokir vs Peringatan). Bila bebas Error, pemegang `grades.freeze` membekukan rombel menjadi **`Rapor Beku` (`rapor_snapshot`)** di database pusat.
8. **Distribusi & Ekspor:**
   * **Ke e-Rapor Pemerintah:** Ekspor `.xlsx` (atau `.txt` bertab) per mapel maupun bundel `.zip` satu rombel/unit memakai profil mapper sesuai jenjang (simpan via `saveFileWithPicker` / Android SAF).
   * **Ke Internal & Portal:** Cetak PDF Rapor (STS / Akhir Semester / Kokurikuler) dan Leger Nilai Kelas (`.xlsx`/`.pdf`), publikasi ke `/wali/rapor` (dan opsional `/siswa/rapor`), serta kirim pemberitahuan via antrean `notifikasi_wa` (`jenis = 'rapor'`).

---

## 5. Spesifikasi Fungsional Detail

### 5.1 Penyesuaian Modul Prasyarat (`Akademik`)
Perubahan minimal pada tabel `akademik_*` eksisting (tanpa memutus data lama maupun `academic-levels.ts`):
* **FR-01 (`akademik_unit`):**
  * Tambah kolom eksplisit `jenjang TEXT` (`CHECK (jenjang IS NULL OR jenjang IN ('PAUD','SD','SMP','SMA','SMK','UMUM'))`) terpisah dari JSON `daftar_tingkat` di kolom `keterangan`.
  * Pisahkan preset `smk_sma` di `web-desktop/src/lib/constants/academic-levels.ts` menjadi preset `sma` (`Kelas 10–12`, `jenjang = 'SMA'`) dan `smk` (`Kelas 10–12`, `jenjang = 'SMK'`) plus `smk_4th` (`Kelas 10–13`, `jenjang = 'SMK'`).
* **FR-02 (`akademik_rombel`):**
  * Kolom `tingkat` (`INTEGER NOT NULL`) dan `id_wali_kelas` (`TEXT`) **sudah ada di DB**.
  * Tambah kolom `fase TEXT` (`CHECK (fase IS NULL OR fase IN ('Fondasi','A','B','C','D','E','F'))`), otomatis terisi dari pasangan `(jenjang, tingkat)` saat rombel dibuat/diubah, namun tetap dapat disesuaikan manual.
  * Aktifkan penegakan cakupan otorisasi `id_wali_kelas` pada modul Penilaian & Rapor (sebelumnya hanya dibaca oleh HRIS).
* **FR-03 (`akademik_mapel`):**
  * Pertahankan kolom `kelompok` eksisting (`CHECK ('Wajib','Peminatan','Muatan Lokal','Kejuruan')`) agar 100% bebas migrasi destruktif; tampilkan label ramah jenjang pada UI & cetakan rapor (mis. di SMA/SMK: `Wajib` → *Kelompok Umum*, `Peminatan` → *Mata Pelajaran Pilihan*; di SMK: `Kejuruan` → *Kelompok Kejuruan / Konsentrasi Keahlian*).
  * Tambah kolom `kode_mapel_dapodik TEXT` (opsional untuk pencocokan profil e-Rapor) dan `urutan_cetak_rapor INTEGER NOT NULL DEFAULT 0`.

### 5.2 Tab 1 — Pengaturan Penilaian & Kurikulum (Perluasan `PengaturanNilai.tsx`)
* **FR-04 (Konfigurasi Per Unit & 2 Mode Perhitungan Nilai Akhir):**
  * Pengaturan disimpan per `id_unit` di tabel `penilaian_config` (dengan fallback otomatis ke konfigurasi global v1.0 `nilai_jenis` + `nilai_bobot_kehadiran` bila unit belum dikonfigurasi):
    1. **Mode Kurikulum Nasional (`kurikulum_nasional`):** Rata-rata murni dari seluruh nilai `sumatif_lm` + `sas` (dan opsional `sts`), **atau** rasio bobot proporsional yang dapat dikonfigurasi (misal `Sumatif LM 60% / STS 15% / SAS 25%` atau `Sumatif LM 60% / SAS 40%`). Asesmen Formatif **tidak pernah** masuk perhitungan angka, dan `bobot_kehadiran` default `0%`.
    2. **Mode Bobot Internal Yayasan (`bobot_internal` — Kompatibilitas v1.0):** Menggunakan `nilai_jenis` (bawaan + kustom) + `nilai_bobot_kehadiran` dengan total wajib tepat `100%` dan aturan kuota bobot `100%` per jenis seperti v1.0.
  * Tetap mempertahankan pengaturan **`hari_sekolah` per unit** dan **`nilai_semester_terkunci`** yang sudah ada.
* **FR-05 (Konfigurasi KKTP Per Unit):** Admin menetapkan 4 interval KKTP default per unit (misal `0–60: Perlu Bimbingan`, `61–75: Cukup`, `76–88: Baik`, `89–100: Sangat Baik`) beserta ambang batas ketuntasan default (misal `70` atau `75`) sebagai acuan pewarnaan grid dan generator deskripsi. Kolom DB `nilai_penilaian.kkm` tetap dipertahankan (dibekukan saat penilaian dibuat), sementara seluruh label UI konsisten memakai istilah **KKTP**.
* **FR-06 (Pembulatan & Batas Karakter):**
  * Pembulatan nilai akhir memakai fungsi kembar eksisting `bulatAkhir` / `bulat_akhir` (`floor(x + 0.5 + 1e-9)`, *half-up* ke bilangan bulat `0–100`).
  * Batas karakter deskripsi default **`300` karakter Unicode** per blok (`Array.from(s).length` di TS ↔ `s.chars().count()` di Rust), dapat dikonfigurasi per unit (`150–500`).
* **FR-07 (Identitas Cetak Rapor Per Unit):** Pengaturan tempat terbit, tanggal rapor STS, tanggal rapor akhir semester, nama & NIP/NIY Kepala Sekolah (bisa berbeda per unit SD/SMP/SMA/SMK dalam satu yayasan), serta sakelar tampilkan QR/kode verifikasi cetak rapor.

### 5.3 Tab 2 — Master Tujuan Pembelajaran (TP)
* **FR-08 (Bank TP Terstruktur):** CRUD TP pada tabel `master_tp` berdasarkan `id_tahun_ajaran`, `semester`, `id_unit`, `fase`, `tingkat` (opsional), dan `id_mapel`. Setiap TP memuat `kode_tp` (misal `TP-01`), `rumusan` (kalimat kompetensi), `urutan`, dan `is_aktif`.
* **FR-09 (Validasi Panjang & Gaya Penulisan TP):** Penghitung karakter Unicode *real-time* (peringatan lunak $> 100$ karakter, peringatan keras $> 150$ karakter, tolak $> 250$ karakter) beserta panduan singkat penulisan diawali kata kerja operasional tanpa nama siswa.
* **FR-10 (Efisiensi Input TP):**
  * **Salin TP dari Semester/Tahun Ajaran Lain** (menyalin ke periode target tanpa duplikasi `kode_tp`).
  * **Impor TP via `.xlsx`/`.csv`** memakai pembaca zero-dependency eksisting `readWorkbookTable` (`web-desktop/src/lib/client/xlsx.ts`).
* **FR-11 (Integrasi `Jurnal Mengajar`):** Tambah kolom opsional `tp_ids TEXT` (JSON array `id_tp` tervalidasi) pada `jurnal_mengajar`. Formulir `/jurnal-mengajar` menampilkan pemilih multi-TP aktif milik `(mapel, rombel/fase, semester)` tersebut tanpa mengubah aturan pembekuan paraf maupun perhitungan honor JP payroll.

### 5.4 Tab 3 — Penilaian Intrakurikuler (Grid Input Guru)
* **FR-12 (Pemisahan Formatif & Sumatif dengan Reuse `nilai_penilaian`):**
  * **Sub-tab Formatif:** Matriks Siswa $\times$ TP (`nilai_formatif_tp`) dengan status cepat (`tercapai`, `perlu_bimbingan`, atau kosong) serta catatan singkat opsional. Tidak memengaruhi nilai angka.
  * **Sub-tab Sumatif:** Memperluas `nilai_penilaian` & `nilai_siswa` eksisting dengan:
    * Kolom opsional `peran_kurikulum` (`'sumatif_lm' | 'sts' | 'sas' | 'lainnya'`) — nilai lama otomatis diturunkan dari pemetaan `id_jenis` (`jns-uh` → `sumatif_lm`, `jns-uts` → `sts`, `jns-uas` → `sas`).
    * Tabel tautan `nilai_penilaian_tp` (`id_penilaian`, `id_tp`) agar satu *Sumatif Lingkup Materi* dapat mengikat 1 atau lebih TP.
    * Tetap mempertahankan fitur **buat penilaian multi-rombel** (`PilihKelasRombelDropdown`) dan lencana `Ujian Online` (`pnl-ujn-*`).
* **FR-13 (Pengalaman Input Adaptif Per Platform & Integrasi Ujian Daring):**
  * **Web & Desktop (Mode Grid Spreadsheet):** Matriks Siswa $\times$ Kolom Penilaian (LM 1..N, STS, SAS) dengan navigasi panah/`Enter`/`Tab`, **Copy-Paste multi-baris/kolom** dari Excel/Google Sheets, validasi instan (`0..nilai_maks` atau kosong = `null` belum dinilai), serta aksi cepat *"Isi siswa kosong"*.
  * **Mobile Android (Mode Kartu & Input Cepat):** Mempertahankan pola responsif kartu per penilaian + daftar siswa ramah sentuh (target tap $\ge 44\text{px}$), ditambah tombol simpan batch cepat dan pratinjau nilai akhir tanpa memaksa horizontal scroll spreadsheet yang berat di layar HP.
  * **Integrasi Ujian Daring (Sudah Ada — Diselaraskan):** Penilaian otomatis dari `/guru/ujian` (`pnl-ujn-*`) otomatis tampil di grid sumatif (read-only/terlacak asal ujian, tetap menghormati `nilai_semester_terkunci` dan status `Dibekukan`), dan guru dapat menautkannya ke TP/`peran_kurikulum` agar masuk perhitungan Kurikulum Nasional & deskripsi otomatis.
* **FR-14 (Generator Deskripsi Capaian Otomatis + Override Manual):**
  * Meningkatkan logika `deskripsiCapaian` (`erapor.ts`) menjadi engine kembar **TS ↔ Rust** berbasis Master TP & interval KKTP:
    * **Capaian Tertinggi:** Memilih 1–2 TP dengan skor sumatif tertinggi (atau status formatif `tercapai` bila sumatif belum diikat TP) dengan awalan baku sesuai interval KKTP (mis. *"Menunjukkan penguasaan sangat baik dalam [rumusan TP]."*).
    * **Perlu Bimbingan:** Memilih 1–2 TP dengan skor terendah di bawah ambang KKTP (atau status formatif `perlu_bimbingan`). Jika seluruh TP di atas ambang tertinggi, blok kedua menghasilkan kalimat penguatan/pengayaan positif.
    * **Smart Unicode Truncate:** Memotong aman di batas kata pada panjang maksimum terkonfigurasi (default `300` karakter Unicode, tidak pernah memotong di tengah karakter multibyte).
  * Hasil override manual dan status *Siap Verifikasi* per `(tahun_ajaran, semester, rombel, mapel)` disimpan di `nilai_deskripsi_mapel` (dengan flag `is_manual_tertinggi` / `is_manual_terendah`). Regenerasi massal **tidak menimpa** sel berflag manual kecuali guru memilih *"Reset ke Otomatis"*. Penghitung karakter (mis. `248 / 300`) berubah merah bila melewati batas profil e-Rapor.

### 5.5 Tab 4 — Penilaian Kokurikuler / Projek (P5 / Kokurikuler Nasional)
* **FR-15 (Master Dimensi & Pengaturan Kegiatan Kokurikuler):**
  * Referensi **Dimensi, Elemen, dan Sub-elemen** Profil Pelajar Pancasila / Kokurikuler Nasional ditanam dari **1 berkas JSON sumber tunggal** (`web-desktop/src/lib/validations/dimensi-kokurikuler-bawaan.json`, dibaca TS & Rust via `include_str!` — sama persis dengan pola `jenis-nilai-bawaan.json` & `tarif-payroll-bawaan.json`, tidak boleh duplikat seed).
  * Membuat 1–3 proyek/kegiatan per semester per unit/fase/rombel (`kokurikuler_projek`) berisi Tema, Judul, Deskripsi Singkat, `id_koordinator`, dan daftar sub-elemen target.
* **FR-16 (Input Capaian Kualitatif):** Grid Siswa $\times$ Sub-elemen (`kokurikuler_nilai`) dengan 4 pilihan baku: `MB` (*Mulai Berkembang*), `SB` (*Sedang Berkembang*), `BSH` (*Berkembang Sesuai Harapan*), `SAB` (*Sangat Berkembang*), ditambah kolom **Catatan Proses** per siswa per proyek dengan template kalimat cepat yang dapat disunting.

### 5.6 Tab 5 — Ekstrakurikuler, Prestasi & Modul Khusus Jenjang
* **FR-17 (Ekstrakurikuler):** Master `ekskul_master` (nama, `id_unit`, `id_pembina`, `is_aktif`) dan `ekskul_anggota_nilai` per `(tahun_ajaran, semester, ekskul, siswa)` dengan pendaftaran massal per rombel, predikat (`Sangat Baik`, `Baik`, `Cukup`, `Kurang`), serta keterangan kegiatan.
* **FR-18 (Prestasi Siswa):** Tabel `prestasi_siswa` per `(tahun_ajaran, semester, siswa)` mencatat kategori (`Akademik` / `Non-Akademik`), tingkat (`Sekolah` / `Kecamatan` / `Kabupaten/Kota` / `Provinsi` / `Nasional` / `Internasional`), nama kejuaraan/prestasi, dan keterangan cetak rapor.
* **FR-19 (Khusus `SMK` — Praktik Kerja Lapangan / PKL):** Hanya tampil pada unit `jenjang = 'SMK'`. Tabel `pkl_nilai_smk` mencatat `id_pembimbing`, nama Mitra DUDI, lokasi/kota, `tanggal_mulai`, `tanggal_selesai` (durasi bulan dihitung deterministik kembar TS ↔ Rust), nilai angka/predikat, serta keterangan capaian kompetensi di dunia kerja.
* **FR-20 (Khusus `SD` — Pertumbuhan Fisik & Kesehatan):** Hanya tampil pada unit `jenjang = 'SD'` (opsional bila diaktifkan di `penilaian_config` jenjang lain).
  * Tabel `fisik_kesehatan_sd` (offline-syncable) mencatat tinggi badan (`cm`), berat badan (`kg`), kondisi pendengaran, penglihatan, dan gigi per `(tahun_ajaran, semester, siswa)`.
  * **Integrasi Opsional UKS (Selaras Arsitektur `uks_kunjungan` & `ROP-06`):** Karena `uks_kunjungan` saat ini belum memiliki kolom pengukuran tinggi/berat badan **dan** berarsitektur *outbox-only tanpa snapshot* (tidak ada di SQLite perangkat lain demi privasi data kesehatan anak), fitur **"Tarik Data Terbaru dari UKS"** dirancang secara aman sebagai berikut:
    1. Menambahkan kolom opsional `tinggi_cm REAL` dan `berat_kg REAL` pada `uks_kunjungan` (di luar skema wajib kunjungan sakit, diisi saat skrining/kunjungan bila diukur).
    2. Aksi *"Tarik Data Terbaru dari UKS"* bersifat **online-only** (membaca dari database pusat), **hanya muncul bila pengguna memiliki izin `uks.view`**, dan hanya mengisi kolom `tinggi_cm`/`berat_kg` yang masih kosong di `fisik_kesehatan_sd` tanpa menimpa isian manual wali kelas.

### 5.7 Tab 6 — Rekap Wali Kelas, Pembekuan & Rapor Beku
* **FR-21 (Dasbor Progres Kelengkapan Rombel):** Wali kelas (berdasarkan `akademik_rombel.id_wali_kelas`) dan pemegang `grades.manage_all` melihat matriks progres seluruh mapel di rombel (jumlah siswa dinilai, kelengkapan deskripsi, status *Siap Verifikasi* per mapel), progres Kokurikuler, Ekskul, PKL (SMK), dan Fisik (SD).
* **FR-22 (Tarik Otomatis `Leger Kehadiran` Beku):** Tombol **"Tarik dari Leger Beku"** membaca langsung baris `leger_kehadiran` untuk `(id_tahun_ajaran, semester, id_rombel)` dan menampilkan jumlah **Sakit, Izin, dan Alfa** (hari bolos sudah otomatis tergabung ke Alfa oleh `leger_kehadiran`). Jika belum dibekukan, tampilkan peringatan dengan tautan langsung ke `/leger-kehadiran`.
* **FR-23 (Catatan Wali Kelas, Keputusan Semester Genap & Panel Referensi BK):**
  * Tabel `catatan_wali_kelas` menyimpan catatan wali kelas, kolom tanggapan orang tua/wali, dan keputusan **Semester Genap** (`Naik Kelas`, `Tinggal Kelas`, `Lulus`, `Tidak Lulus` + tujuan kelas/keterangan) yang otomatis muncul hanya pada `semester = 'Genap'`.
  * **Panel Referensi BK (Opsional, Online-Only & Terjaga `ROP-06`):** Hanya tampil bila perangkat daring **dan** pengguna memegang izin `counseling.view`. Membaca **agregat ringkas** jumlah kasus `bk_kasus` per kategori/status dari database pusat (tanpa `kronologi` maupun `catatan_konseling` internal). Data BK **tidak pernah** disalin ke SQLite lokal dan **tidak pernah** dicetak pada rapor maupun masuk payload `rapor_snapshot`.
* **FR-24 (Siklus Status, Harmonisasi Kunci Semester & `Rapor Beku`):**
  * Siklus status per Rombel/Semester (`rapor_status_rombel` / metadata `rapor_snapshot`): `Draft` $\rightarrow$ `Siap Verifikasi` $\rightarrow$ `Terverifikasi Wali` $\rightarrow$ `Dibekukan (Rapor Beku)` $\rightarrow$ `Dipublikasikan`.
  * **Pembekuan (`Rapor Beku` — Wajib Online):** Menyimpan *immutable snapshot* ke tabel cloud `rapor_snapshot` (berisi payload JSON tervalidasi versi skema `payload_version`: identitas sekolah/unit/jenjang/kepala sekolah, rombel/fase/wali kelas, seluruh siswa + NISN/NIS, nilai akhir bulat & deskripsi per mapel, kokurikuler, ekskul, prestasi, PKL/fisik, S/I/A dari `leger_kehadiran`, catatan wali, keputusan kenaikan, stempel waktu WIB `datetime('now','+7 hours')`, penandatangan, serta hash SHA-256 integritas). Perubahan master TP, bobot, nama mapel, atau presensi harian sesudahnya **tidak akan mengubah** isi `rapor_snapshot`.
  * **Harmonisasi dengan `nilai_semester_terkunci` (T-40):**
    * `nilai_semester_terkunci` tetap berfungsi sebagai sakelar kunci cepat tingkat semester (kompatibilitas v1.0).
    * Begitu rombel berstatus `Dibekukan`, **seluruh mutasi nilai, formatif, deskripsi, kokurikuler, ekskul, PKL, fisik SD, catatan wali, dan sinkronisasi Ujian Daring** untuk rombel+semester tersebut diblokir baik di aplikasi maupun di **cloud sync push handler** (push luring yang terlambat akan ditolak sebagai `conflict` di outbox, bukan menimpa data beku).
  * **Unfreeze (Khusus Superadmin — `grades.unfreeze`):** Wajib mengisi alasan pembukaan kunci; dicatat ke `rapor_audit_log` (siapa, kapan WIB, rombel/semester, versi lama, alasan). Pembekuan ulang menaikkan `versi` (`v1` $\rightarrow$ `v2`) sambil menyimpan arsip versi sebelumnya untuk jejak audit.

### 5.8 Tab 7 — Jembatan e-Rapor (Ekspor `.xlsx`), Cetak PDF & Publikasi Portal
* **FR-25 (Pra-Validasi / *Pre-flight Check* Kembar TS ↔ Rust):** Memperluas `PeringatanErapor` eksisting menjadi dua tingkat:
  * **Error (Memblokir Pembekuan & Ekspor Resmi):** `jenjang` unit belum diatur, NISN kosong atau tidak 10 digit angka, nilai akhir di luar `0–100`, ada siswa belum memiliki nilai pada mapel wajib, deskripsi melebihi batas karakter profil e-Rapor, `leger_kehadiran` beku belum tersedia, atau (khusus Semester Genap) keputusan kenaikan/kelulusan belum diisi.
  * **Peringatan (Boleh Lanjut dengan Konfirmasi):** Siswa belum punya ekskul, catatan wali kosong, ada TP belum dinilai di formatif, atau mapel tanpa STS/SAS.
* **FR-26 (Ekspor e-Rapor Berbasis *Configurable Mapper* — Zero-Dependency):**
  * Memperluas `EksporErapor.tsx` & `validations/erapor.ts` (Fase N3) agar mendukung:
    * **Profil Mapper JSON Per Jenjang:** `erapor_sd_2026.json`, `erapor_smp_2026.json`, `erapor_sma_2026.json`, `erapor_smk_2026.json` (plus profil warisan `erapor_generik_v1` agar format N3 lama tetap tersedia). Setiap profil mendefinisikan `nama_sheet`, `baris_header`, `baris_mulai_data`, daftar kolom + sumber field (`nisn`, `kode_mapel_dapodik`, `nilai_akhir`, `kode_tp_max`, `deskripsi_tertinggi`, `deskripsi_terendah`, dll.), tipe sel (`teks` agar NISN tidak hilang nol depan vs `angka`), serta batas karakter.
    * **Ekspor Satuan & Bundel `.zip`:** Ekspor `.xlsx` per mapel, multi-mapel 1 rombel, bundel `.zip` satu rombel/unit, serta tetap mempertahankan ekspor `.txt` bertab.
    * **Kepatuhan Utilitas Repo:** Tetap memakai `src/lib/client/xlsx-writer.ts` (**dilarang menambah `ExcelJS`**) dengan perluasan ringan (`barisAwal`/`prefixRows` pada sheet dan mengekspor helper `createZipArchive` yang sudah ada) serta menyimpan lewat `saveFileWithPicker` (otomatis melewati SAF `android_fs_async()` di Android).
* **FR-27 (Cetak PDF Resmi & Leger Nilai — Offline di 3 Platform):**
  * Menggunakan **`jspdf` + `jspdf-autotable`** (lazy-loaded offline tanpa CDN, huruf WinAnsi/Latin-1, logo dari data URL lokal, disimpan via `saveFileWithPicker` agar bekerja identik di Web, Desktop, dan **Android SAF** — tidak bergantung pada `window.print()` yang absen di WebView Android):
    1. **Rapor STS / Tengah Semester (PDF):** Nilai sumatif berjalan + kehadiran paruh semester + tanda tangan.
    2. **Rapor Akhir Semester (PDF):** Tata letak resmi adaptif 4 jenjang (SD/SMP/SMA/SMK), mendukung cetak satuan per siswa maupun cetak massal 1 rombel dalam 1 berkas PDF (diambil dari `rapor_snapshot` bila sudah dibekukan, atau berwatermark *"DRAF — BELUM DIBEKUKAN"* bila masih pratinjau).
    3. **Rapor Kokurikuler / Projek (PDF):** Lembar terpisah menampilkan judul proyek, deskripsi, capaian `MB/SB/BSH/SAB` per dimensi/sub-elemen, dan catatan proses.
    4. **Leger Nilai Kelas (`.xlsx` & `.pdf`):** Matriks seluruh siswa $\times$ seluruh mapel + total, rata-rata, ketidakhadiran S/I/A, dan status kenaikan/kelulusan.
  * Tetap mempertahankan PDF **Rekap Nilai Akhir per Mapel** (`rekapPdf.ts`) pada tab Rekap.
* **FR-28 (Publikasi ke Portal Publik `web-public` & Antrean Notifikasi WA):**
  * **Peningkatan `/wali/rapor` (`web-public`):** Halaman `/wali/rapor` yang sebelumnya hanya menampilkan `leger_kehadiran` ditingkatkan menjadi **Arsip Rapor Resmi** yang membaca `rapor_snapshot` berstatus `Dipublikasikan` milik `sesi.idSiswa` (menampilkan nilai akhir, deskripsi, kokurikuler, ekskul, prestasi, PKL/fisik, kehadiran S/I/A, catatan wali, keputusan kenaikan, serta tombol **Unduh PDF Rapor** menggunakan builder `jspdf` bersama agar tata letak 100% identik dengan cetakan sekolah). Untuk semester lama yang belum memiliki `rapor_snapshot`, tetap tampilkan kartu **Rekap Kehadiran Rapor** dari `leger_kehadiran` (*backward compatible*).
  * **Portal Siswa (Opsional):** Menambahkan rute `/siswa/rapor` (read-only) yang dikendalikan sakelar konfigurasi unit (`izinkan_siswa_lihat_rapor`, default nonaktif agar sekolah tetap memegang kontrol).
  * **Notifikasi WA (`notifikasi_wa`):** Menambahkan nilai `'rapor'` pada CHECK constraint `notifikasi_wa.jenis` di 4 lapisan skema (TS + Rust + `wa-notification`), sehingga tombol *"Kirim Pengumuman Terbit Rapor"* mengantrekan pesan ke `notifikasi_wa` sesuai template sekolah (di Mobile, penulisan antrean WA langsung ke cloud sesuai aturan `references/12`).

---

## 6. Persyaratan Teknis, Arsitektur & Kepatuhan

### 6.1 Peta Skema Database & Sinkronisasi (Migrasi dari Skema `v86`)
Seluruh perubahan skema wajib mematuhi **paritas 4 lapisan identik** (`storage.rs`, `turso.rs` + `SNAPSHOT_SOURCES`, `sync.rs` + `SNAPSHOT_TABLES` + `CANONICAL_SYNC_ROUTES`, serta `web-desktop/src/lib/db-schema.ts` + `db-migrations.ts` + `sync-schema.ts`), **tanpa `UNIQUE` bisnis** pada tabel tersinkron (keunikan ditegakkan via `assert_unique`), dan seluruh tabel snapshot memakai `delete_missing: false` + `payload_key` unik:

1. **Perluasan Kolom Tabel Eksisting (Backward-Compatible, `ALTER TABLE` + `ensure_column`):**
   * `akademik_unit`: `+ jenjang TEXT`
   * `akademik_rombel`: `+ fase TEXT`
   * `akademik_mapel`: `+ kode_mapel_dapodik TEXT`, `+ urutan_cetak_rapor INTEGER DEFAULT 0`
   * `nilai_penilaian`: `+ peran_kurikulum TEXT` *(nullable; nilai lama tetap sah)*
   * `jurnal_mengajar`: `+ tp_ids TEXT` *(nullable JSON array `id_tp`)*
   * `uks_kunjungan`: `+ tinggi_cm REAL`, `+ berat_kg REAL` *(opsional)*
   * `notifikasi_wa`: perluas CHECK `jenis` menambahkan `'rapor'` (di migrasi tabel cloud + validasi TS/Rust)
2. **Tabel Baru Tersinkronisasi (SQLite Lokal + Outbox Transaksional + Snapshot LibSQL):**
   * Konfigurasi & Master: `penilaian_config`, `master_tp`, `nilai_penilaian_tp`, `kokurikuler_projek`, `ekskul_master`, `erapor_export_profile` *(referensi dimensi P5 dari berkas JSON seed `dimensi-kokurikuler-bawaan.json`)*
   * Transaksi Harian (Offline-First): `nilai_formatif_tp`, `nilai_deskripsi_mapel` *(override deskripsi & status siap verifikasi; angka nilai akhir TIDAK disimpan di sini sebelum beku — selalu diturunkan live sesuai invarian `references/14`)*, `kokurikuler_nilai`, `ekskul_anggota_nilai`, `prestasi_siswa`, `pkl_nilai_smk`, `fisik_kesehatan_sd`, `catatan_wali_kelas`
3. **Tabel Baru Cloud-Only (Hanya di LibSQL Pusat, Tidak Ada di SQLite Lokal):**
   * `rapor_snapshot` — arsip *immutable* `Rapor Beku` per `(id_tahun_ajaran, semester, id_rombel, versi)` + `status` (`Dibekukan` | `Dipublikasikan` | `Dibatalkan`), `payload_json`, `sha256_hash`, `dibekukan_oleh`, `dibekukan_at`, `dipublikasikan_oleh`, `dipublikasikan_at`.
   * `rapor_audit_log` — jejak audit permanen *append-only* untuk aksi `freeze`, `unfreeze`, `publish`, `unpublish`, dan pembaruan profil mapper e-Rapor.
   * *(Menghindari konflik pembekuan ganda di perangkat luring dan langsung terbaca oleh `web-public` `/wali/rapor` tanpa jalur sync tambahan; Desktop/Mobile membaca `rapor_snapshot` secara daring saat cetak final/lihat arsip).*

### 6.2 Aturan Bisnis Kembar (TypeScript ↔ Rust) & Invarian Implementasi Repo
Seluruh logika deterministik **wajib ditulis kembar** di `web-desktop/src/lib/validations/*` (TS) dan `web-desktop/src-tauri/src/desktop/*` (Rust), lalu disalin ke `mobile/` melalui `bun run sync:mobile` (tidak pernah menyunting salinan `mobile/src/lib/**` atau `mobile/src-tauri/src/mobile/**` secara langsung) dan dibuktikan dengan **shared test vectors**:
* `bulatAkhir` / `bulat_akhir` *(sudah ada, dipertahankan)*.
* `hitungNilaiAkhirKurikulumNasional` & `hitungNilaiAkhir` (2 mode perhitungan + validasi KKTP).
* `rakitDeskripsiCapaian` & `potongKarakterUnicode` (menggunakan `Array.from(s)` di TS dan `.chars()` di Rust — **dilarang** byte-slicing `&s[a..b]` di Rust).
* `hitungDurasiPklBulan` (SMK) dan `turunkanFaseDariTingkat` (multi-jenjang).
* `validasiPreflightRapor` (daftar Error memblokir vs Peringatan).
* **Invarian Implementasi Wajib:**
  * **Gateway Wajib:** UI hanya memanggil `src/lib/gateways/*`, tidak pernah `invoke()` atau `fetch("/api/...")` langsung.
  * **Static Export API:** Seluruh endpoint di `web-desktop/src/app/api/**/route.ts` menggunakan `POST` (tidak pernah mengekspor `GET`).
  * **Konvensi Rust/Tauri:** Argumen IPC `camelCase` di JS; doc comment `///` selalu **sebelum** `#[tauri::command]`; stempel waktu operasional selalu **WIB** (`date('now','+7 hours')` / `datetime('now','+7 hours')`).
  * **Validasi Ganda:** Zod `.strict()` di TS + validasi rentang/enum/panjang Unicode identik di Rust **sebelum** menulis ke SQLite lokal.
  * **Tema & UI:** Base JSX dark mode (tema terang via `globals.css` / `:root[data-theme="light"]` Mobile); dropdown data dinamis memakai `PilihCari.tsx`; konfirmasi simpan mengikuti `KonfirmasiSimpan.tsx`.

### 6.3 Kontrak Offline-First, Sinkronisasi & Aksi Wajib Online
* **Diizinkan Penuh Offline (SQLite + Outbox Transaksional satu transaksi):** Pengelolaan Master TP, input formatif & sumatif, penyuntingan deskripsi override, input kokurikuler, ekskul, prestasi, PKL, fisik SD, serta draf catatan wali kelas. Rute outbox wajib didaftarkan ke `CANONICAL_SYNC_ROUTES` dalam *hyphen-case* (mis. `grade-tp/save`, `grade-formative/save`, `grade-description/save`, `cocurricular-score/save`, dst.), dengan prioritas sinkronisasi setelah data absensi, dan tarikan snapshot tidak pernah menimpa entri outbox yang `pending`/`conflict`.
* **Proteksi Konflik Rapor Beku di Cloud Push:** Jika perangkat luring masih mengirim outbox mutasi nilai/catatan untuk rombel+semester yang ternyata sudah `Dibekukan` di cloud, handler push cloud menolaknya dengan kode galat deterministik sehingga entri ditandai `conflict` di perangkat lokal (tidak pernah diam-diam mengubah data rapor beku).
* **Wajib Online (Akses Langsung LibSQL Pusat):**
  1. Pembacaan **Panel Referensi BK** (`bk_kasus` adalah cloud-only).
  2. Aksi **"Tarik Data Terbaru dari UKS"** (`uks_kunjungan` adalah outbox-only tanpa snapshot).
  3. Aksi **Pembekuan (`Rapor Beku`)**, **Unfreeze**, **Publikasi ke Portal Wali/Siswa**, dan pembacaan `rapor_audit_log`.
  4. Penulisan antrean **Notifikasi WA** dari aplikasi Mobile (sesuai aturan `references/12`).

### 6.4 Keamanan, Kinerja, Gerbang Audit & Kepatuhan UU PDP
* **Kepatuhan UU PDP & RoPA:** Pemrosesan data TP, nilai, deskripsi, kokurikuler, ekskul, PKL, dan arsip rapor berada dalam cakupan **`ROP-01`** (*Data Induk Peserta Didik, Akademik, KBM & Penilaian*) pada `hak-cipta/5-dokumen-ropa-pdp.html`. Integrasi opsional ringkasan UKS dan referensi BK tunduk pada batas kerahasiaan **`ROP-06`** (*Layanan Kesehatan Sekolah & Bimbingan Konseling*). Apabila kolom/kategori baru berdampak pada informasi publik wali, perbarui pula `web-desktop/src/lib/constants/privacy-policy.ts` dan `web-public/src/app/(umum)/kebijakan-privasi/page.tsx`. Data tetap tersimpan di wilayah hukum Indonesia atau server mandiri sekolah (`sqld` self-hosted).
* **Target Kinerja:**
  * Render grid input nilai untuk $40$ siswa $\times 12$ kolom asesmen $< 150\text{ ms}$ pada Desktop kelas menengah; daftar kartu Mobile untuk $40$ siswa $< 120\text{ ms}$.
  * Pembuatan paket ekspor `.xlsx` satu rombel ($36$ siswa $\times 14$ mapel) $< 3\text{ detik}$.
  * Pembuatan PDF cetak massal 1 rombel ($36$ siswa) memakai `jspdf` $< 8\text{ detik}$ (tanpa membekukan UI).
* **Gerbang Kualitas Wajib (Tidak Boleh Dilonggarkan):** Setiap fase wajib lulus `bunx biome format --write .`, `bun run sync:mobile`, `bun run audit:schema`, `bun run audit:contract`, `bun run audit:sql`, `audit:ui-guard`, `audit:page-guard`, `audit:a11y`, `audit:kontras`, `audit:dialog`, `audit:route-guard`, `audit:confirm`, `audit:silent-catch`, serta tes vektor kembar TS ↔ Rust (`bun run check` di akhir fase).

---

## 7. Kriteria Penerimaan Utama (*Acceptance Criteria*)

* **AC-01 (Multi-Jenjang Adaptif & Kompatibilitas Unit Lain):** Saat berpindah dari unit `SD` ke unit `SMK` dalam database yayasan yang sama, tab *Fisik & Kesehatan* otomatis hilang dan berganti menjadi tab *PKL*, pemetaan Fase berubah dari A–C menjadi E–F, label kelompok mapel menyesuaikan jenjang, dan preset ekspor e-Rapor berubah otomatis ke profil SMK. Unit `PAUD`/`UMUM` atau tanpa jenjang tetap dapat membuka nilai lama tanpa error.
* **AC-02 (Nol Input Ulang Kehadiran):** Angka Sakit, Izin, dan Alfa pada lembar rapor, `rapor_snapshot`, dan leger kelas cocok $100\%$ dengan `leger_kehadiran` (*Leger Beku*) tanpa pengetikan manual.
* **AC-03 (Deskripsi Valid e-Rapor & Aman Unicode):** Setiap deskripsi hasil generator otomatis memiliki panjang $\le$ batas karakter Unicode terkonfigurasi (default `300`), identik antara TS dan Rust, serta tidak menimpa deskripsi berflag manual saat regenerasi massal dijalankan.
* **AC-04 (Integritas Rapor Beku & Proteksi Sync):** Setelah rombel Semester Ganjil dibekukan, perubahan nama mapel, bobot nilai, presensi harian, maupun outbox luring yang terlambat tidak dapat mengubah isi `rapor_snapshot`, cetakan PDF, maupun tampilan `/wali/rapor`. `Unfreeze` hanya bisa dilakukan Superadmin dengan alasan tercatat di `rapor_audit_log`.
* **AC-05 (Kesesuaian Ekspor & Android SAF):** Berkas `.xlsx` (satuan maupun bundel `.zip`) hasil ekspor tanpa `ExcelJS` lolos uji impor pada e-Rapor resmi jenjang SD, SMP, SMA, dan SMK dengan $0$ galat struktur kolom dan tersimpan normal melalui SAF di Android.
* **AC-06 (Kompatibilitas Mundur v1.0 & Ujian Daring):** Data `nilai_penilaian`/`nilai_siswa` v1.0, pengaturan `nilai_jenis` + `nilai_bobot_kehadiran`, kunci `nilai_semester_terkunci`, dan sinkronisasi otomatis skor **Ujian Daring** (`pnl-ujn-*`) tetap bekerja tanpa regresi.
* **AC-07 (Portal Wali `/wali/rapor` & Notifikasi WA):** Rapor yang berstatus `Dipublikasikan` langsung muncul di `/wali/rapor` (beserta unduh PDF identik) dan dapat diantrekan ke `notifikasi_wa` (`jenis = 'rapor'`), sementara semester lama tanpa `rapor_snapshot` tetap menampilkan arsip `leger_kehadiran`.
* **AC-08 (Kepatuhan Privasi BK/UKS & Audit Gate):** Data `bk_kasus` dan `uks_kunjungan` tidak pernah tersalin ke SQLite perangkat wali kelas maupun tercetak di PDF rapor; seluruh audit gate repo lulus dengan $0$ pelanggaran.

---

## 8. Rencana Rilis Bertahap (*Implementation Roadmap*)

Setiap fase dikerjakan dengan prinsip **paritas 4 lapisan skema**, **TS ↔ Rust + shared test vectors**, **`bun run sync:mobile`**, dan lulus **audit gate** sebelum lanjut ke fase berikutnya.

| Fase | Sub-Fase & Target Deliverables | Skema & Ketergantungan Utama |
| :--- | :--- | :--- |
| **Fase 1: Fondasi Multi-Jenjang, Master TP & Intrakurikuler** | **1A:** Perluasan `akademik_unit.jenjang`, `akademik_rombel.fase`, `akademik_mapel` (`kode_mapel_dapodik`, `urutan_cetak_rapor`), pisah preset SMA/SMK di `academic-levels.ts`, penegakan cakupan `id_wali_kelas` + izin RBAC baru.<br>**1B:** `penilaian_config` per unit (2 mode hitung + interval KKTP + identitas cetak), mempertahankan kompatibilitas v1.0 & `nilai_semester_terkunci`.<br>**1C:** `master_tp` + impor `.xlsx` + salin semester lalu + tautan `jurnal_mengajar.tp_ids`.<br>**1D:** `nilai_formatif_tp`, perluasan `nilai_penilaian` (`peran_kurikulum` + `nilai_penilaian_tp`), Grid Spreadsheet (Web/Desktop) + Mode Kartu (Mobile), `nilai_deskripsi_mapel`, serta engine Nilai & Deskripsi Kembar (TS + Rust + test vectors). | Migrasi skema **`v86` → `v87`** (4 lapis identik + `audit:schema` + `audit:contract`). Menjaga penuh jalur sinkron Ujian Daring (`pnl-ujn-*`). |
| **Fase 2: Komponen Rapor Lengkap, Konsolidasi Wali & Rapor Beku** | **2A:** Seed JSON tunggal `dimensi-kokurikuler-bawaan.json`, `kokurikuler_projek`, `kokurikuler_nilai` (P5).<br>**2B:** `ekskul_master`, `ekskul_anggota_nilai`, `prestasi_siswa`, `pkl_nilai_smk` (SMK), `fisik_kesehatan_sd` (SD) + kolom opsional `uks_kunjungan` (`tinggi_cm`, `berat_kg`) + tarik online-only UKS.<br>**2C:** Tab Rekap Wali Kelas (dasbor progres, tarik `leger_kehadiran` beku, `catatan_wali_kelas`, panel referensi BK online-only).<br>**2D:** Tabel cloud-only `rapor_snapshot` & `rapor_audit_log`, alur status `Draft → Dipublikasikan`, proteksi cloud push sync terhadap rombel beku, serta aksi `Unfreeze` Superadmin. | Migrasi skema **`v87` → `v88`** (termasuk `rapor_snapshot` & `rapor_audit_log` cloud-only). Bergantung pada Fase 1. |
| **Fase 3: Jembatan e-Rapor 4 Jenjang, Cetak PDF & Publikasi Portal** | **3A:** Engine *Pre-flight Check* kembar (TS + Rust) & perluasan `xlsx-writer.ts` (`barisAwal`, `prefixRows`, ekspor `createZipArchive`).<br>**3B:** Profil mapper JSON (`erapor_sd/smp/sma/smk_2026.json`) + peningkatan `EksporErapor.tsx` (satuan & bundel `.zip`, kompatibel Android SAF).<br>**3C:** Generator PDF `jspdf` offline bersama untuk Rapor STS, Rapor Akhir Semester (4 jenjang, satuan & massal), Rapor Kokurikuler, dan Leger Nilai Kelas (`.xlsx`/`.pdf`).<br>**3D:** Peningkatan `web-public` `/wali/rapor` (+ unduh PDF bersama, fallback `leger_kehadiran` lama), opsional `/siswa/rapor`, serta perluasan CHECK `notifikasi_wa.jenis` (`'rapor'`) + tombol kirim pengumuman WA. | Migrasi skema **`v88` → `v89`** (CHECK `notifikasi_wa.jenis` + `erapor_export_profile`). Membutuhkan sampel berkas template `.xlsx` impor nilai resmi dari e-Rapor SD, SMP, SMA, dan SMK untuk validasi profil mapper. |
