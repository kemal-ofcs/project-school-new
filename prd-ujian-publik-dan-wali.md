# PRD — Portal Guru (Bank Soal, CBT, Statistik) & Perluasan Portal Wali (BK) di `web-public`

Status: **Seluruh Keputusan K-1 s.d. K-14 Disetujui (7 Des 2026)** — Siap dieksekusi di sesi baru mulai **Fase 1**.

Kondisi kode saat dokumen ditulis (diverifikasi langsung ke sumber):
- Versi migrasi skema terakhir (`db-migrations.ts`): **v80** (`PAYROLL_SLIP_EMAIL_MIGRATION_VERSION`)
- Workspace target utama UI publik: `web-public/` (Next.js 16 App Router, berbicara ke database LibSQL/Turso/`sqld` yang sama dengan `web-desktop/` dan `mobile/`)
- Sumber kebenaran penugasan mengajar, jenis nilai, buku nilai, BK, dan akun massal: `web-desktop/`

---

## 1. Latar Belakang & Tujuan

Saat ini `web-public` sudah melayani Landing Page multi-unit, PMB berformat DAPODIK, serta **Portal Wali (`/wali`)** untuk memantau kehadiran gerbang, presensi jam pelajaran, nilai, rapor, dan tagihan. Sementara itu, di `web-desktop` dan `mobile`, guru dan operator sudah mengelola penugasan mengajar (`akademik_guru_mapel`), pengaturan jenis & bobot nilai (`nilai_jenis`), input skor manual (`nilai_penilaian` + `nilai_siswa`), serta pencatatan Bimbingan Konseling (`bk_kasus` + `bk_sesi`).

Masih ada dua celah besar dalam alur akademik harian sekolah:

1. **Pemberian soal, koreksi, dan analisis nilai masih terpisah dari buku nilai.** Guru masih membuat kuis/ulangan di platform luar (misalnya Google Forms atau kertas), kesulitan mengetik rumus/angka Matematika & IPA serta mengunggah gambar soal, menghitung skor manual, lalu menyalin ulang angkanya satu per satu ke halaman **Penilaian (`/nilai`)** tanpa memiliki statistik analisis butir soal.
2. **Transparansi Bimbingan Konseling (BK) ke orang tua belum tersedia di Portal Wali.** Orang tua sudah bisa melihat absensi dan nilai di `/wali`, tetapi belum mengetahui apakah anaknya sedang memiliki catatan pembinaan/konseling BK, berapa kali masuk BK, dan apa tindak lanjut yang diharapkan dari rumah.

Dokumen ini merancang solusi terpadu di `web-public` yang terikat ketat ke aturan bisnis `web-desktop` tanpa merusak arsitektur sinkronisasi 2-tier yang sudah stabil.

---

## 2. Audit Kondisi Eksisting di Kode Sumber (Zero Guesswork)

Sebelum menambah tabel atau halaman baru, berikut komponen yang **sudah tersedia** di repo dan wajib dipakai ulang (*Reuse First*):

| Area | Status di Kode Saat Ini | Berkas & Tabel Rujukan |
| :--- | :--- | :--- |
| **Akun Massal Guru & Staf** | **Sudah ada.** Halaman Operator memiliki modal Buat Akun Massal yang membuat baris `master_operator` bertaut `id_karyawan = id_guru` dengan hash PBKDF2-SHA256 (600.000 iterasi) dan ekspor Excel password sementara. | `web-desktop/src/components/operators/BuatAkunMassal.tsx`, tabel `master_operator` |
| **Akun Massal Wali Murid** | **Sudah ada.** Halaman Peserta Didik memiliki fitur "Terbitkan Massal" & Cetak Slip ke tabel `wali_kredensial` (`id_siswa`, `password_hash`, `changed_at`), mendukung login NIS/NISN + Password maupun OTP WhatsApp. | `web-desktop/src/app/siswa/page.tsx`, `wali-credentials/route.ts`, `web-public/src/lib/services/wali-auth.ts` |
| **Penugasan Guru** | **Sudah ada.** Tab Penugasan Guru di halaman Akademik menyimpan pemetaan guru ke tahun ajaran, rombel, dan mapel, lengkap dengan SQL penjaga cakupan `NILAI_CAKUPAN_SQL`. | Tabel `akademik_guru_mapel`, `web-desktop/src/lib/validations/cakupan-guru.ts` |
| **Pengaturan Jenis Nilai** | **Sudah ada (bahkan lebih fleksibel dari enum biasa).** Lima jenis bawaan (`jns-tugas`, `jns-uh`, `jns-praktik`, `jns-uts`, `jns-uas`) ditanam dari `jenis-nilai-bawaan.json`, ditambah tabel dinamis `nilai_jenis` untuk jenis buatan sekolah dengan total bobot 100%. | Tabel `nilai_jenis`, `nilai_penilaian` (`jenis` CHECK warisan + `id_jenis`), `PengaturanNilai.tsx` |
| **Kunci Nilai Semester** | **Sudah ada.** Setting tersinkron `nilai_semester_terkunci` mencegah perubahan nilai pada semester yang sudah dikunci admin. | `web-desktop/src/lib/validations/kunci-nilai.ts` (T-40) |
| **Portal Wali: Absensi & Nilai** | **Sudah ada.** `/wali/kehadiran` (gerbang), `/wali/presensi` (per jam pelajaran), `/wali/nilai` (per mapel), `/wali/rapor`, `/wali/tagihan`, `/wali/profil`. | `web-public/src/app/(umum)/wali/**`, `wali-data.ts`, `wali-nilai.ts` |
| **Data BK (Bimbingan Konseling)** | **Sudah ada di Admin, belum ada di `/wali`.** Tabel tersinkron `bk_kasus` (kategori: `kedisiplinan`, `akademik`, `kehadiran`, `sosial`; status: `Terbuka`, `Dalam Bimbingan`, `Selesai`) dan `bk_sesi` (`tanggal`, `catatan_konseling`, `tindak_lanjut`, `konselor`). | `db-migrations.ts` (v20), halaman `bimbingan-konseling` di `web-desktop` |
| **Kompresi & Penyimpanan Gambar Publik** | **Sudah ada.** Kompresi klien ke WebP/JPEG (maks 400 KB) lewat `image-optimizer.ts` dan deduplikasi SHA-256 di tabel cloud-only `konten_gambar`. | `web-public/src/lib/client/image-optimizer.ts`, `gambar-konten.ts` |
| **Gerbang Lisensi `web-public`** | **Sudah ada.** `web-public/src/proxy.ts` menegakkan mode `terbuka`, `baca-saja`, dan `terblokir` tanpa membocorkan istilah lisensi ke publik. | `web-public/src/proxy.ts`, `license-gate.ts` |

---

## 3. Evaluasi Ide, Saran Peningkatan, & Rekomendasi Strategis

Berikut adalah telaah kritis dan rekomendasi peningkatan atas rencana awal agar sistem aman di lapangan, nyaman dipakai guru eksakta, dan tidak membebani sinkronisasi perangkat:

### R-1. Jenis Penilaian: Gunakan Referensi `nilai_jenis` Aktif + Helper `jenisWarisan` (Bukan Enum Statis Baru)
- **Ide awal:** Membuat enum jenis soal sesuai tab "Pengaturan Nilai" agar nilai otomatis masuk ke halaman Penilaian.
- **Temuan di kode:** Di `web-desktop`, tab "Pengaturan Nilai" sudah menggunakan kombinasi **5 jenis bawaan** (`Tugas`, `Ulangan Harian`, `Praktik`, `UTS`, `UAS` sebagai CHECK di `nilai_penilaian.jenis`) **ditambah tabel dinamis `nilai_jenis`** (`id_jenis`) sehingga sekolah bisa membuat komponen kustom (misalnya *"Kuis"*, *"Sumatif Lingkup Materi"*, *"Asesmen Diagnostik"*).
- **Rekomendasi:** Jangan membuat enum statis terpisah di `web-public` yang justru tidak mengenal jenis nilai buatan sekolah. Saat guru menjadwalkan soal di `web-public`, dropdown **Jenis Penilaian** langsung membaca `SELECT id_jenis, nama, bobot FROM nilai_jenis WHERE is_aktif = 1 ORDER BY urutan ASC`. Saat hasil ujian dikirim ke buku nilai, sistem mengisi `nilai_penilaian.id_jenis` sekaligus mengisi kolom warisan `nilai_penilaian.jenis` memakai fungsi kanonik `jenisWarisan(id_jenis)` (disalin lewat `sync-shared-lib.ts`). Dengan cara ini, nilai otomatis masuk ke **Daftar Penilaian**, **Rekap Nilai Akhir berbobot**, **Ekspor e-Rapor**, dan **Portal Wali** tanpa mengubah skema `nilai_penilaian` sedikit pun.
- **Perbaikan sekalian (Bonus):** Saat ini `web-public/src/lib/services/wali-nilai.ts` masih membaca `p.jenis` mentah tanpa `LEFT JOIN nilai_jenis`, sehingga jenis nilai kustom sekolah tampil sebagai `"Tugas"` di layar wali murid. Ini wajib ikut diselaraskan.

### R-2. Pisahkan "Bank Soal" dari "Jadwal Ujian Rombel" (Hemat Kerja Guru Paralel)
- **Masalah nyata di sekolah:** Seorang guru Matematika biasanya ditugaskan di `akademik_guru_mapel` untuk mengajar 4–6 kelas paralel (misal VII-A s.d. VII-E). Jika soal langsung menempel ke satu rombel, guru harus membuat atau menyalin paket soal 5 kali, dan tahun depan tidak bisa dipakai ulang.
- **Rekomendasi:** Bagi menjadi dua lapis sederhana:
  1. **Paket Bank Soal (`ujian_paket` + `ujian_butir`)**: terikat pada `id_guru` dan `id_mapel` (divalidasi terhadap penugasan guru di `akademik_guru_mapel`). Bisa dipakai lintas rombel dan lintas tahun ajaran.
  2. **Penugasan / Jadwal Ujian (`ujian_jadwal`)**: memilih satu Paket Soal, memilih **1 atau banyak Rombel sekaligus** yang diajar guru pada Tahun Ajaran & Semester aktif, memilih **Jenis Penilaian (`id_jenis`)**, mengatur jendela waktu buka–tutup, durasi menit, dan KKTP. Satu rombel menghasilkan satu baris `nilai_penilaian` tersendiri di buku nilai.

### R-3. Pisahkan Akun Ujian Siswa (`/siswa`) dari Akun Portal Wali (`/wali`)
- **Masalah bila disatukan:** Jika siswa login mengerjakan soal memakai kredensial `wali_kredensial` yang sama dengan orang tua:
  1. Siswa bisa membuka `/wali/bk` dan `/wali/tagihan` yang ditujukan untuk orang tua.
  2. Saat orang tua mengganti password di rumah, siswa di ruang ujian sekolah tiba-tiba gagal login (atau sebaliknya, reset password dadakan oleh pengawas ujian memutus sesi orang tua di rumah).
  3. Login OTP WhatsApp milik wali tidak bisa dipakai siswa di kelas yang tidak membawa ponsel orang tuanya.
- **Rekomendasi:**
  - **Guru** login di `/guru` pada `web-public` memakai **akun `master_operator` yang sudah ada** (dibuat lewat `BuatAkunMassal` di halaman Operator, wajib bertaut `id_karyawan` ke `guru_data` aktif). Tidak perlu akun guru baru.
  - **Orang Tua** tetap login di `/wali` memakai OTP WhatsApp atau `wali_kredensial` yang sudah berjalan.
  - **Siswa** login mengerjakan ujian di `/siswa` memakai tabel baru `siswa_kredensial` (`NIS/NISN` + Password/PIN Siswa). Modal **"Terbitkan Massal & Cetak Slip"** yang sudah ada di halaman **Peserta Didik (`web-desktop/src/app/siswa/page.tsx`)** cukup diperluas menjadi dua tab: **Akun Wali** dan **Akun Ujian Siswa** (lengkap dengan cetak kartu peserta ujian).

### R-4. Pengalaman Mengetik Soal Hitung-hitungan & Angka Tanpa Wajib Hafal LaTeX
Guru eksakta (Matematika, Fisika, Kimia, Ekonomi, IPA SD–SMA) membutuhkan kecepatan input angka, pecahan, dan rumus tanpa harus mempelajari kode LaTeX teknis:
1. **Palet Rumus Visual 1-Klik + KaTeX Lokal:** Bilah alat di atas editor soal menyediakan tombol visual untuk Pecahan ($\frac{a}{b}$), Pangkat ($x^n$), Subskrip/Rumus Kimia ($x_n$, $\text{H}_2\text{O}$), Akar ($\sqrt{x}$, $\sqrt[n]{x}$), Simbol Operasi ($\times, \div, \pm, \approx, \neq, \le, \ge, ^\circ, \pi, \%$), Sistem Persamaan, dan Satuan Umum ($\text{cm}^2, \text{m/s}^2$). Klik tombol membuka kotak isian kecil (pembilang/penyebut) yang menyisipkan blok rumus `$...$` dengan pratinjau KaTeX instan. Pustaka KaTeX dan font-nya dibundel lokal di `web-public` tanpa CDN.
2. **Sub-tipe Khusus `Isian Angka` (Eksak & Toleransi Desimal Indonesia):** Berbeda dari isian teks biasa, tipe `Isian Angka` punya kecerdasan khusus:
   - **Normalisasi format angka Indonesia:** Jawaban siswa `12,5`, `12.5`, `12,50`, atau `1.250,5` dibaca secara kanonik menjadi nilai numerik yang sama sehingga siswa tidak disalahkan hanya karena mengetik koma alih-alih titik.
   - **Dukungan bentuk pecahan opsional:** Guru bisa mengizinkan bentuk pecahan seperti `3/4` dinilai setara dengan `0,75` (atau sebaliknya mewajibkan pecahan paling sederhana).
   - **Toleransi pembulatan (`toleransi`):** Guru Fisika/Matematika dapat mengisi kunci `31,4` dengan toleransi `±0,05` sehingga siswa yang memakai $\pi = 3{,}14$ (`31,4`) maupun $\pi = \frac{22}{7}$ (`31,43`) sama-sama dinilai benar secara otomatis.
   - **Label satuan di luar kotak angka:** Guru dapat mengisi satuan tetap di sebelah kanan kotak input (misal `[   ] cm²`), sehingga siswa fokus mengetik angkanya saja tanpa gagal cocok gara-gara mengetik `"25 cm2"` vs `"25cm²"`.
3. **Fitur "Duplikat Cepat & Ubah Angka":** Tombol 1-klik pada butir soal hitung-hitungan untuk menduplikasi soal beserta format rumusnya sehingga guru bisa membuat variasi soal latihan berhitung atau paket soal cadangan dengan sangat cepat.
4. **Opsional Unggah Foto Cara Hitung pada Soal Uraian:** Untuk soal Uraian Matematika/Fisika, guru dapat menyalakan opsi *"Izinkan siswa melampirkan 1 foto kertas coretan/cara pengerjaan"* (dikompres otomatis maks 300 KB di ponsel siswa) agar siswa tidak tersiksa mengetik langkah aljabar panjang di layar ponsel.

### R-5. Aturan Aman Sinkronisasi Nilai ke Halaman Penilaian (Jangan Merusak Rata-rata Anak)
Di kode `db-migrations.ts`, terdapat aturan emas modul nilai: **`skor = NULL` berarti BELUM DINILAI, bukan `0`**. Jika sistem menulis skor ke `nilai_siswa` terlalu dini:
- Siswa yang belum ikut ujian tidak boleh ditulis `0` selama jendela ujian masih buka (harus tetap `NULL`).
- Jika paket ujian memiliki **Soal Uraian** yang belum dikoreksi guru, menulis skor PG-nya saja ke `nilai_siswa` akan membuat orang tua di `/wali/nilai` melihat nilai anaknya anjlok (misal baru masuk 60 dari bobot PG, padahal 40 poin uraian belum dinilai).
- **Solusi:**
  - Baris header `nilai_penilaian` dibuat saat ujian diterbitkan ke rombel.
  - Baris `nilai_siswa` **hanya ditulis/diperbarui** untuk siswa yang seluruh butir soalnya sudah memiliki skor final (otomatis seketika saat siswa mengumpulkan ujian jika **100% PG + Isian Otomatis**, atau setelah status koreksi uraian siswa tersebut selesai oleh guru, ditambah tombol **"Sinkronkan ke Buku Nilai"** untuk mendorong pembaruan/ralat kunci).
  - Sebelum menulis ke `nilai_penilaian` / `nilai_siswa`, backend `web-public` **wajib** memeriksa `semesterTerkunci` (`nilai_semester_terkunci`, T-40). Bila semester sudah dikunci di `web-desktop`, mutasi ke buku nilai ditolak dengan pesan jelas.

### R-6. Penempatan Tabel di Arsitektur Sync: Bank Soal `Cloud-Only`, Nilai Akhir `Tersinkron`
- Tabel `ujian_*` (paket soal, butir soal, gambar soal, sesi pengerjaan, dan ratusan ribu baris jawaban per butir) ditetapkan sebagai **tabel `CLOUD-ONLY`** (seperti `pmb_pendaftar`, `konten_publik`, `konten_gambar`, `wali_session`, dan `siswa_dapodik`), dibuat di kedua jalur provisioning (`db-migrations.ts` dan `turso.rs::ensure_schema`), dan **TIDAK dimasukkan ke `SNAPSHOT_TABLES`**.
- **Alasan kuat:** Terminal pemindai QR di gerbang sekolah dan ponsel Android guru lain tidak pernah memerlukan ribuan gambar soal atau log jawaban PG tiap siswa di SQLite lokalnya. Namun, begitu nilai matang ditulis oleh `web-public` ke `nilai_penilaian` dan `nilai_siswa`, trigger `sync_pulse` di database cloud **otomatis menaikkan penghitung perubahan**, sehingga seluruh aplikasi `web-desktop` dan `mobile` langsung menarik nilai tersebut pada siklus sinkronisasi berikutnya.

### R-7. Etika & Privasi Data BK di Portal Wali (`/wali/bk`)
- Di tabel `bk_kasus` dan `bk_sesi` saat ini terdapat kolom `kronologi` dan `catatan_konseling`. Dalam praktik Bimbingan Konseling sekolah, catatan konselor sering memuat curhat rahasia anak (termasuk masalah keluarga) atau menyebut nama teman lain yang terlibat.
- **Rekomendasi:**
  1. Tampilkan **Ringkasan Statistik BK** di `/wali` dan `/wali/bk`: jumlah kasus & jumlah pertemuan/sesi konseling pada Tahun Ajaran berjalan (serta riwayat tahun sebelumnya), dikelompokkan per kategori (`Kedisiplinan`, `Akademik`, `Kehadiran`, `Sosial`) dan status (`Terbuka`, `Dalam Bimbingan`, `Selesai`).
  2. Untuk setiap kasus, tampilkan ke wali: **Tanggal**, **Kategori**, **Ringkasan Kasus (`ringkasan`)**, **Status**, **Nama Konselor**, daftar **Tanggal Sesi Pertemuan**, serta **Tindak Lanjut (`tindak_lanjut`)**.
  3. Kolom `kronologi` dan `catatan_konseling` internal **TIDAK ditampilkan ke Portal Wali** secara bawaan demi kode etik konseling dan perlindungan privasi siswa lain. Sebagai gantinya, tambahkan kolom opsional `pesan_untuk_wali` (atau sakelar per sesi/kasus bila guru BK ingin membagikan ringkasan khusus orang tua), ditambah sakelar global sekolah `portal_wali_bk` (seperti `portal_wali_tagihan`) di halaman BK Admin agar sekolah memegang kendali penuh.

---

## 4. Arsitektur Pengguna & Rute Baru di `web-public`

Seluruh rute tingkat atas baru di `web-public/src/app/(umum)/` wajib didaftarkan ke konstanta `RUTE_TERPAKAI` di `web-public/src/lib/services/halaman-unit.ts` agar tidak pernah bentrok dengan alamat situs unit sekolah (`/<unit>`).

| Ruang | Rute di `web-public` | Pengguna | Autentikasi & Cookie Sesi | Sumber Akun |
| :--- | :--- | :--- | :--- | :--- |
| **Portal Guru** | `/guru`, `/guru/bank-soal`, `/guru/ujian`, `/guru/ujian/[id]/koreksi`, `/guru/ujian/[id]/statistik` | Guru Mata Pelajaran | Username/Email + Password `master_operator` (+ TOTP bila `require_totp = 1` pada role-nya), cookie HttpOnly `sppg_guru` | Halaman **Operator -> Buat Akun Massal** (`master_operator.id_karyawan` wajib menunjuk `guru_data` aktif) |
| **Portal Ujian Siswa** | `/siswa`, `/siswa/ujian/[id]`, `/siswa/riwayat` | Peserta Didik Aktif | NIS/NISN + Password/PIN `siswa_kredensial` (+ Token Ruang 6 karakter opsional saat mulai ujian), cookie HttpOnly `sppg_siswa` | Halaman **Peserta Didik -> Terbitkan Massal (Tab Akun Siswa)** |
| **Portal Wali** | `/wali`, `/wali/kehadiran`, `/wali/presensi`, `/wali/nilai`, `/wali/rapor`, `/wali/tagihan`, **`/wali/bk` (Baru)** | Orang Tua / Wali | OTP WhatsApp atau NIS/NISN + Password `wali_kredensial` (tetap seperti sekarang), cookie `sppg_wali` | Halaman **Peserta Didik -> Terbitkan Massal (Tab Akun Wali)** |

---

## 5. Spesifikasi Fitur Rinci

### 5.1 Portal Guru di `web-public` (`/guru`)

1. **Konteks Akademik Terkunci Penugasan (`akademik_guru_mapel`):**
   - Setelah login, sistem memuat daftar pasangan `(id_tahun_ajaran, id_mapel, id_rombel)` milik `id_guru` dari sesi.
   - Jika akun operator belum tertaut ke `id_guru` atau belum punya penugasan di `akademik_guru_mapel` pada tahun ajaran aktif, halaman menampilkan panduan jelas untuk menghubungi operator akademik.
   - Semua endpoint API `/api/guru/**` memverifikasi ulang `NILAI_CAKUPAN_SQL` di sisi server pada setiap pembacaan maupun penyimpanan; klien tidak pernah dipercaya mengirim `id_guru`.

2. **Pembuat Soal & Bank Soal (`/guru/bank-soal`):**
   - Pengelompokan per **Paket Soal** (Mapel, Tingkat opsional, Judul Paket, Deskripsi/Topik).
   - **Empat Mode Butir Soal:**
     - `pg`: Pilihan Ganda (4 atau 5 opsi A–D / A–E, satu kunci benar, dukung teks/rumus dan/atau gambar pada setiap opsi).
     - `isian_angka`: Isian Hitung-hitungan / Angka Eksak (kunci numerik kanonik, `toleransi` desimal >= 0, opsi izinkan pecahan `a/b`, label satuan tampilan seperti `cm`, `%`, `Rp`, `°C`).
     - `isian_singkat`: Isian Singkat Teks (daftar variasi jawaban benar dipisah baris, misal `"Soekarno"` / `"Ir. Soekarno"`, pencocokan tanpa peka huruf besar/kecil dan spasi ganda).
     - `uraian`: Uraian / Esai (pedoman penskoran/kunci pembahasan untuk pegangan guru saat menilai, skor maksimum/bobot butir, sakelar opsional izinkan siswa unggah 1 foto cara pengerjaan).
   - **Editor Soal Ramah Eksakta:**
     - Toolbar rumus klik-langsung (pecahan, pangkat, akar, subskrip, derajat, simbol perbandingan/operasi, matriks sederhana) + pratinjau KaTeX instan.
     - Tabel sederhana (baris × kolom) untuk soal statistika/ekonomi/data angka.
     - Unggah gambar soal & gambar opsi (kompresi otomatis sisi klien <= 400 KB WebP/JPEG, validasi magic-bytes server `image/jpeg|png|webp`, disimpan di tabel cloud-only `ujian_gambar` ber-ID SHA-256).
     - Pengaturan **Bobot Poin per Butir** (bawaan 1 untuk PG/Isian, bebas diatur untuk Uraian; sistem menghitung proyeksi konversi ke skala `nilai_maks`, bawaan 100).
     - Tombol **"Duplikat & Ubah Angka"** untuk mempercepat pembuatan soal hitung-hitungan sejenis, serta pratinjau tampilan soal persis layar ponsel siswa.

3. **Penjadwalan Ujian & Pengaitan Jenis Nilai (`/guru/ujian`):**
   - Guru memilih Paket Soal -> memilih Tahun Ajaran & Semester -> memilih satu atau beberapa Rombel yang diampunya untuk mapel tersebut.
   - **Wajib memilih Jenis Penilaian (`id_jenis`)** dari daftar aktif `nilai_jenis` (otomatis selaras dengan halaman **Penilaian -> Pengaturan Nilai** di `web-desktop`).
   - Mengatur: Nama Penilaian (otomatis mengisi `nilai_penilaian.nama_penilaian`), Tanggal buku nilai, Waktu Mulai & Waktu Selesai (WIB, dibandingkan terhadap jam database), Durasi pengerjaan (menit), KKTP (otomatis terisi bawaan dari `akademik_mapel.kkm` dan dibekukan), Acak Soal (`0/1`), Acak Opsi PG (`0/1`), Pakai Token Ruang 6 Karakter (`0/1`), serta kebijakan tampilan hasil ke siswa/wali (`sembunyikan` | `skor_saja` | `skor_dan_pembahasan_setelah_ditutup`).

4. **Koreksi & Penilaian (`/guru/ujian/[id]/koreksi`):**
   - `pg`, `isian_angka`, dan `isian_singkat` dinilai **otomatis di server** begitu jawaban masuk/dikumpulkan.
   - Mode **Koreksi per Soal** dan **Koreksi per Siswa** untuk butir `uraian` (guru bisa menilai seluruh jawaban Nomor 5 untuk 32 siswa berurutan dalam satu layar menggunakan tombol skor cepat + kolom komentar singkat — jauh lebih cepat dan lebih adil daripada membuka siswa satu per satu).
   - Guru juga dapat meng-override skor `isian_singkat`/`isian_angka` bila menemukan jawaban ejaan alternatif siswa yang layak dibenarkan.
   - **Ralat Kunci / Bonus Soal:** Bila setelah ujian guru menyadari kunci PG nomor 12 salah ketik, guru cukup mengubah kunci atau menandai butir sebagai *Bonus/Anulir*; sistem menghitung ulang seluruh skor siswa secara deterministik dan memperbarui `nilai_siswa`.
   - Status pengiriman ke halaman Penilaian ditampilkan terang: `Terhubung ke Penilaian: [Jenis] — 30/32 siswa masuk buku nilai`.

5. **Statistik Nilai & Analisis Butir Soal (`/guru/ujian/[id]/statistik`):**
   - **Statistik Kelas per Rombel:** Jumlah peserta hadir/belum mengerjakan, Rata-rata, Median, Nilai Tertinggi, Nilai Terendah, Simpangan Baku, Histogram sebaran nilai (0–100), serta **Ringkasan Ketuntasan KKTP** (jumlah & daftar siswa Tuntas vs Perlu Remedial).
   - **Analisis Butir Soal:**
     - **Tingkat Kesukaran ($P$):** proporsi siswa menjawab benar per nomor (`Mudah` > 0,70; `Sedang` 0,30–0,70; `Sukar` < 0,30).
     - **Analisis Pengecoh (Distractor) PG:** persentase pemilih opsi A, B, C, D, E pada tiap soal sehingga guru tahu opsi pengecoh mana yang menjebak mayoritas siswa (indikator miskonsepsi materi).
     - **Jawaban Tersering pada Isian Angka/Singkat:** menampilkan 5 jawaban salah yang paling banyak diketik siswa (sangat berguna bagi guru Matematika untuk mendeteksi pola salah hitung, misalnya lupa membagi 2 pada rumus luas segitiga).
     - **Peringatan Butir Anomali:** penanda otomatis untuk soal dengan tingkat benar < 20% atau daya pembeda negatif agar guru dapat memeriksa kemungkinan salah kunci.
   - **Ekspor Excel Ringkasan Nilai & Analisis Butir** menggunakan utilitas spreadsheet tanpa dependensi berat (`xlsx.ts`).

### 5.2 Portal Ujian Siswa di `web-public` (`/siswa`)

1. **Ergonomi Mobile-First (`DESIGN.md`):** Mayoritas sekolah mengadakan kuis/ulangan memakai ponsel siswa sendiri (*BYOD*) maupun PC lab. Seluruh target sentuh minimal 48 × 48 px, font input >= 16 px (mencegah auto-zoom iOS), navigasi nomor soal lewat *Bottom Sheet* di ponsel dan panel samping di layar lebar, tanpa horizontal scroll halaman.
2. **Keamanan & Ketahanan Koneksi:**
   - **Jam ujian murni dari server (`datetime('now')` SQLite):** Mengubah jam ponsel tidak menambah waktu ujian sedetik pun. Batas akhir efektif siswa = `MIN(waktu_tutup_jadwal, waktu_mulai_peserta + durasi_menit)`.
   - **Auto-save jawaban per butir + antrean lokal peramban:** Setiap perpindahan nomor menyimpan jawaban ke server; bila sinyal terputus sementara, jawaban ditahan di `sessionStorage` per sesi dan dikirim ulang otomatis saat koneksi pulih, dilengkapi indikator status simpan (`Tersimpan` / `Menyimpan...` / `Koneksi terputus — jawaban diamankan di perangkat`).
   - **Urutan acak deterministik (`HMAC/SHA-256(id_jadwal_rombel : id_siswa)`):** Urutan soal dan urutan opsi A–E berbeda antar-siswa di bangku bersebelahan, tetapi tetap sama bila siswa me-refresh halaman atau berganti perangkat.
   - **Kunci jawaban TIDAK PERNAH dikirim ke peramban siswa** selama ujian berlangsung maupun melalui respons API soal; penilaian selalu dihitung di server.
   - **Pencatat perpindahan tab (`jumlah_pindah_tab`):** Mendeteksi `visibilitychange` dan mencatat penghitung wajar untuk informasi pengawas/guru tanpa memutus pengerjaan secara sewenang-wenang.

### 5.3 Perluasan Portal Wali di `web-public` (`/wali/bk` & Penyempurnaan `/wali`)

1. **Halaman Baru `/wali/bk` (Bimbingan Konseling):**
   - Hanya muncul bila tabel `bk_kasus` & `bk_sesi` tersedia di database DAN sakelar pengaturan sekolah `portal_wali_bk` menyala (pola yang sama dengan `portal_wali_tagihan` di `/wali/tagihan`).
   - `idSiswa` selalu dibaca dari sesi `sppg_wali`, tidak pernah dari parameter URL/body.
   - **Kartu Ringkasan Atas:**
     - Total kasus tercatat pada Tahun Ajaran aktif (dan total pertemuan/sesi konseling: *"Tercatat 2 kasus dengan 3 sesi pembinaan pada Tahun Ajaran 2026/2027"*).
     - Rincian per kategori (`Kedisiplinan`, `Akademik`, `Kehadiran`, `Sosial`) dan status (`Terbuka`, `Dalam Bimbingan`, `Selesai`).
   - **Daftar Riwayat Pembinaan (ber-`LIMIT` sesuai `audit:list-bound`):**
     - Menampilkan Tanggal, lencana Kategori, Status, Ringkasan Kasus (`bk_kasus.ringkasan`), Nama Konselor, serta daftar tanggal sesi pertemuan dan `tindak_lanjut` yang relevan bagi orang tua.
     - Bila anak memiliki `0` catatan BK, tampilkan pesan positif yang menenangkan (*"Tidak ada catatan pembinaan khusus pada tahun ajaran ini"*).
2. **Kartu Ringkas di Beranda `/wali`:**
   - Menambahkan ringkasan satu baris untuk status BK aktif (misal jika ada kasus berstatus `Terbuka` atau `Dalam Bimbingan`) di samping kartu Kehadiran dan Nilai yang sudah ada.
3. **Penyempurnaan `/wali/nilai`:**
   - Membaca nama jenis penilaian efektif lewat `LEFT JOIN nilai_jenis` agar nama jenis di Portal Wali identik 100% dengan tab "Pengaturan Nilai" di `web-desktop`.
   - Menambahkan lencana kecil bila nilai berasal dari Ujian Online beserta rincian skor/pembahasan apabila guru mengizinkannya setelah ujian ditutup.

---

## 6. Rancangan Model Data & Aliran Sinkronisasi

### 6.1 Klasifikasi Tabel Baru (Semua `CLOUD-ONLY`, Provisioning Kembar TS + Rust)

Tabel baru dibuat identik di `web-desktop/src/lib/db-migrations.ts` dan `web-desktop/src-tauri/src/desktop/turso.rs::ensure_schema` (menaikkan sentinel skema cloud), **tanpa** menambah `SNAPSHOT_TABLES` di SQLite perangkat lokal:

1. `guru_portal_session`: sesi login guru di `web-public` (`session_id`, `operator_id`, `id_guru`, `token_hash`, `created_at`, `expires_at`, `last_seen_at`, `revoked_at`, `revoked_reason`). Terpisah dari `app_session` panel admin agar logout atau batas umur sesi portal publik tidak saling mengganggu.
2. `siswa_kredensial`: kredensial ujian siswa (`id_siswa` PK, `password_hash` PBKDF2-SHA256 600k iterasi, `changed_at`, `created_at`, `updated_at`). Dikelola dari halaman Peserta Didik Admin/Desktop lewat klien cloud (sama seperti `wali_kredensial`).
3. `siswa_portal_session`: sesi login ujian siswa di `web-public` (`session_id`, `id_siswa`, `token_hash`, `created_at`, `expires_at`, `last_seen_at`, `revoked_at`, `revoked_reason`).
4. `ujian_gambar`: penyimpanan gambar soal, opsi, dan foto jawaban uraian (`id_gambar` PK 32 hex SHA-256, `mime_type` CHECK `'image/jpeg'|'image/png'|'image/webp'`, `ukuran_byte` CHECK `<= 409600`, `data_base64` atau BLOB sesuai pola `konten_gambar`, `diunggah_oleh`, `created_at`). Disajikan hanya lewat route terautentikasi `/api/ujian/gambar/[id]` (guru pengampu atau siswa pemilik sesi ujian aktif).
5. `ujian_paket`: header bank soal (`id_paket` PK, `id_guru`, `id_mapel`, `judul`, `deskripsi`, `tingkat`, `is_arsip` CHECK `0|1`, `created_at`, `updated_at`).
6. `ujian_butir`: butir soal dalam paket (`id_butir` PK, `id_paket`, `urutan`, `tipe` CHECK `'pg'|'isian_angka'|'isian_singkat'|'uraian'`, `pertanyaan_teks`, `id_gambar_soal`, `opsi_json`, `kunci_json`, `pembahasan_teks`, `bobot_poin` REAL/INTEGER > 0, `izinkan_foto_jawaban` CHECK `0|1`, `is_anulir` CHECK `0|1`, `created_at`, `updated_at`).
7. `ujian_jadwal`: penugasan paket soal ke satu rombel & buku nilai (`id_jadwal` PK, `id_paket`, `id_tahun_ajaran`, `semester` CHECK `'Ganjil'|'Genap'`, `id_rombel`, `id_mapel`, `id_guru`, `id_jenis`, `id_penilaian` tertaut ke `nilai_penilaian`, `nama_penilaian`, `tanggal_nilai`, `mulai_at`, `selesai_at`, `durasi_menit`, `nilai_maks`, `kkm`, `acak_soal` CHECK `0|1`, `acak_opsi` CHECK `0|1`, `token_ruang`, `mode_hasil` CHECK `'sembunyikan'|'skor_saja'|'skor_pembahasan'`, `status` CHECK `'Draf'|'Terbit'|'Ditutup'`, `created_at`, `updated_at`).
8. `ujian_peserta`: sesi pengerjaan satu siswa pada satu jadwal (`id_peserta` PK deterministik `ups-<id_jadwal>-<id_siswa>`, `id_jadwal`, `id_siswa`, `mulai_at`, `kumpul_at`, `batas_at`, `jumlah_pindah_tab` INTEGER DEFAULT 0, `status_koreksi` CHECK `'Belum_Mulai'|'Mengerjakan'|'Menunggu_Uraian'|'Selesai'`, `skor_akhir` REAL, `disinkron_nilai_at`, `updated_at`).
9. `ujian_jawaban`: jawaban per butir (`id_jawaban` PK deterministik `ujw-<id_peserta>-<id_butir>`, `id_peserta`, `id_butir`, `jawaban_json`, `id_gambar_jawaban`, `skor_poin` REAL, `dinilai_otomatis` CHECK `0|1`, `catatan_guru`, `updated_at`).

### 6.2 Jembatan Otomatis ke Halaman Penilaian (`web-desktop` & `mobile`)

```
[Guru menerbitkan Ujian di web-public]
        │
        ├── Validasi: akun tertaut id_guru, lolos NILAI_CAKUPAN_SQL (akademik_guru_mapel),
        │             semester TIDAK terkunci (nilai_semester_terkunci), id_jenis sah di nilai_jenis
        ▼
[Tulis header nilai_penilaian di Cloud (id_penilaian = "pnl-ujn-<id_jadwal>")]
        │   • jenis = jenisWarisan(id_jenis)
        │   • id_jenis = pilihan guru dari Pengaturan Nilai
        │   • kkm = dibekukan dari akademik_mapel.kkm / input jadwal
        ▼
[Siswa mengumpulkan jawaban & (bila ada uraian) Guru selesai menilai]
        │
        ├── Hitung skor_akhir = round((Σ skor_poin / Σ bobot_poin_aktif) × nilai_maks, 2)
        ▼
[Upsert nilai_siswa di Cloud (id_nilai = "ns-ujn-<id_jadwal>-<id_siswa>")]
        │
        ├── Trigger SQLite `sync_pulse` otomatis menaikkan counter `nilai_penilaian` & `nilai_siswa`
        ▼
[web-desktop & mobile menarik perubahan secara inkremental]
        ├── Tampil otomatis di halaman Penilaian (/nilai)
        ├── Masuk perhitungan Rekap Nilai Akhir berbobot & Ekspor e-Rapor
        └── Tampil otomatis di Portal Wali (/wali/nilai & /wali/rapor)
```

**Perlindungan Konflik Edit Silang:**
- `nilai_penilaian.catatan` diberi penanda asal ujian online. Di halaman `/nilai` pada `web-desktop`, penilaian yang berasal dari ujian online diberi lencana keterangan sehingga guru tahu nilainya terhubung ke ujian `web-public` (guru tetap bisa melihat rekap dan mengekspor e-Rapor seperti penilaian biasa).

---

## 7. Keamanan & Kepatuhan Invarian Repo

1. **Gerbang Lisensi (`web-public/src/proxy.ts`):** Saat status lisensi `baca-saja`, seluruh mutasi baru (`/api/guru/**` selain baca, `/api/siswa/ujian/**` simpan/kumpul) ikut ditolak di `proxy.ts` dengan pesan netral publik tanpa menyebut kata lisensi, sewa, atau pembayaran (mematuhi `references/10-deploy-web-dan-lisensi.md`).
2. **Isolasi Identitas Berbasis Sesi:**
   - `/api/guru/**`: `idGuru` selalu dari `guru_portal_session` -> cek ulang `master_operator.status = 'Aktif'` dan `master_data.status_aktif = 'Aktif'` pada setiap permintaan. Jika akun operator guru dinonaktifkan admin, akses `/guru` gugur seketika.
   - `/api/siswa/**`: `idSiswa` selalu dari `siswa_portal_session` -> cek `siswa_data.status = 'Aktif'` dan siswa benar-benar anggota `id_rombel` pada `ujian_jadwal`.
   - `/api/wali/bk`: `idSiswa` selalu dari `wali_session` (`bacaSesiWali`).
3. **Anti Brute-Force & Rate Limit:** Endpoint `/api/guru/masuk` dan `/api/siswa/masuk` wajib melewati `rate-limit.ts` per IP DAN per identitas login (sama dengan kebijakan login operator & cek status PMB T-42).
4. **Sanitasi Rumus & Teks (Anti-XSS):** KaTeX wajib dijalankan dengan `trust: false` dan `throwOnError: false` atas teks soal; tidak pernah menggunakan `dangerouslySetInnerHTML` atas input HTML mentah guru maupun siswa.
5. **Paritas Validasi:** Fungsi murni perhitungan skor butir (`hitungSkorIsianAngka`, `hitungSkorUjian`), pemetaan `jenisWarisan`, dan pemeriksaan kunci semester `semesterTerkunci` dibagikan dari `web-desktop/src/lib/validations/*` ke `web-public` melalui `web-public/scripts/sync-shared-lib.ts` dengan tes unit bervektor.
6. **Batas Kueri (`audit:list-bound`):** Setiap `SELECT` pada daftar soal, daftar peserta ujian, analisis jawaban, dan riwayat BK wajib memiliki klausa `LIMIT` eksplisit.

---

## 8. Usulan Pembagian Fase Pengerjaan

Agar perubahan terukur, mudah diuji, dan setiap fase langsung memberi manfaat nyata, pengerjaan dipecah menjadi **5 Fase**:

| Fase | Cakupan Pekerjaan | Ubah Skema DB? | Menyentuh Rust (`web-desktop`/`mobile`)? |
| :--- | :--- | :---: | :---: |
| **Fase 1 — Portal Wali BK & Perbaikan Nama Jenis Nilai Wali** | Sakelar `portal_wali_bk` di halaman BK Admin (`web-desktop` + `mobile`), halaman baru `/wali/bk` + ringkasan BK di `/wali`, serta penyelarasan `wali-nilai.ts` dengan `nilai_jenis`. | Opsional (Tanpa skema baru bila memakai kolom `bk_kasus` & `bk_sesi` yang ada + setting `portal_wali_bk`) | Ya (kecil: sakelar setting `portal_wali_bk` di halaman BK) |
| **Fase 2 — Akun Ujian Siswa Massal & Fondasi Login `/guru` + `/siswa`** | Tabel cloud-only `guru_portal_session`, `siswa_kredensial`, `siswa_portal_session`; perluasan modal **Terbitkan Massal & Cetak Slip** di halaman Peserta Didik (`web-desktop`) untuk Akun Ujian Siswa; halaman login & dasbor `/guru` (membaca `akademik_guru_mapel`) dan `/siswa` di `web-public`; pendaftaran `RUTE_TERPAKAI` & `proxy.ts`. | Ya (v81, cloud-only) | Ya (`turso.rs` DDL + command kelola `siswa_kredensial` kembar `wali_kredensial`) |
| **Fase 3 — Bank Soal Guru, Editor Hitung-hitungan (KaTeX), & Gambar Soal** | Tabel cloud-only `ujian_paket`, `ujian_butir`, `ujian_gambar`; UI `/guru/bank-soal` dengan 4 tipe soal (`pg`, `isian_angka`, `isian_singkat`, `uraian`), Palet Rumus 1-Klik + KaTeX lokal, normalisasi angka/pecahan/toleransi Indonesia, kompresi & unggah gambar, duplikasi cepat soal angka, dan pratinjau soal. | Ya (v82, cloud-only) | Hanya `turso.rs::ensure_schema` (agar paritas DDL cloud 100% lulus `audit:contract` / `audit:schema`) |
| **Fase 4 — Pelaksanaan Ujian Siswa (`/siswa`), Koreksi Uraian, & Sinkron Otomatis ke Penilaian** | Tabel cloud-only `ujian_jadwal`, `ujian_peserta`, `ujian_jawaban`; penjadwalan lintas rombel + pemilihan jenis dari `nilai_jenis`; ruang pengerjaan ujian mobile-first di `/siswa/ujian/[id]` (timer server, auto-save, acak deterministik, token ruang); ruang koreksi uraian cepat + ralat kunci di `/guru`; jembatan otomatis ke `nilai_penilaian` & `nilai_siswa` (menghormati `nilai_semester_terkunci`). | Ya (v83, cloud-only) | Hanya `turso.rs::ensure_schema` |
| **Fase 5 — Statistik Nilai, Analisis Butir Soal, & Ekspor** | Halaman `/guru/ujian/[id]/statistik` (rata-rata, median, sebaran, ketuntasan KKTP & daftar remedial, tingkat kesukaran butir, analisis pengecoh PG A–E, jawaban salah tersering untuk soal angka, deteksi soal anomali) + ekspor Excel, serta tampilan pembahasan opsional di `/siswa` dan `/wali/nilai`. | Tidak | Tidak |

---

## 9. Di Luar Lingkup (Sengaja Tidak Dibangun di Tahap Ini)

- **Proctoring kamera/rekam layar paksa atau Safe Exam Browser (SEB) khusus:** Terlalu berat untuk perangkat ponsel murid beragam spesifikasi dan menimbulkan isu privasi rekaman wajah anak di bawah umur; cukup token ruang, acak soal/opsi deterministik, timer server, dan penghitung pindah tab.
- **Materi belajar panjang / video streaming / forum diskusi (LMS penuh):** Tetap di luar cakupan sesuai garis produk agar database LibSQL sekolah tetap ramping dan cepat.
- **Sinkronisasi offline pengerjaan ujian saat internet/LAN sekolah mati total:** Ujian di `web-public` terhubung ke server sekolah (Turso Cloud atau `sqld` LAN lokal sekolah); toleransi putus koneksi sesaat ditangani oleh antrean auto-save di peramban siswa.

---

## 10. Keputusan Pemilik & Pertanyaan Pelengkap

### 10.1 Keputusan Terkonfirmasi (K-1 s.d. K-10 — Disetujui)

| Kode | Keputusan | Status |
| :--- | :--- | :---: |
| **K-1** | Pisahkan akun ujian `/siswa` (`siswa_kredensial`) dari `/wali` (`wali_kredensial`), keduanya dikelola dari modal Terbitkan Massal di halaman Peserta Didik. | **Disetujui** |
| **K-2** | Guru login ke `/guru` di `web-public` memakai akun `master_operator` yang dibuat dari Buat Akun Massal halaman Operator (+ TOTP bila aktif). | **Disetujui** |
| **K-3** | Dropdown jenis soal di `/guru` membaca langsung tabel dinamis `nilai_jenis` aktif dari Pengaturan Nilai (`id_jenis` + `jenisWarisan`). | **Disetujui** |
| **K-4** | Nilai otomatis masuk ke `nilai_siswa` saat kumpul (jika 100% PG/Isian) dan setelah koreksi uraian selesai (jika ada Uraian). | **Disetujui** |
| **K-5** | Di `/wali/bk`, tampilkan statistik jumlah masuk BK, kategori, status, ringkasan, dan tindak lanjut saja; sembunyikan `kronologi` & `catatan_konseling` internal, dijaga sakelar `portal_wali_bk`. | **Disetujui** |
| **K-6** | Rilis pertama fokus 4 tipe soal (`PG`, `Isian Angka`, `Isian Singkat`, `Uraian`). | **Disetujui** |
| **K-7** | Sediakan sakelar opsional per butir Uraian agar siswa bisa mengunggah 1 foto kertas cara hitung. | **Disetujui** |
| **K-8** | Dukung sesi Remedial dengan pilihan kebijakan nilai (`Maksimal KKTP`, `Nilai Terbaik`, `Nilai Terakhir`). | **Disetujui** |
| **K-9** | Pembuatan & koreksi soal cukup di `web-public` (`/guru`), tidak diduplikasi ke UI `web-desktop`. | **Disetujui** |
| **K-10** | Eksekusi bertahap urut **Fase 1 -> Fase 2 -> Fase 3 -> Fase 4 -> Fase 5**. | **Disetujui** |

### 10.2 Keputusan Pelengkap Terkonfirmasi (K-11 s.d. K-14 — Disetujui)

| Kode | Keputusan | Status |
| :--- | :--- | :---: |
| **K-11** | Di `/wali/bk` cukup menampilkan jumlah kasus & sesi BK per kategori/status (tanpa sistem poin baru). | **Disetujui** |
| **K-12** | `/guru` di `web-public` selalu terkunci ke penugasan `akademik_guru_mapel` milik guru yang login. | **Disetujui** |
| **K-13** | `siswa_kredensial` memakai password acak + cetak kartu ujian tanpa fitur ganti password mandiri oleh siswa. | **Disetujui** |
| **K-14** | Tidak mengirim notifikasi WA otomatis saat ujian terbit/nilai keluar; cukup tampil di `/siswa` & `/wali/nilai`. | **Disetujui** |
