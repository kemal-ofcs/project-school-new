export const PERMISSION_CATALOG = [
  { key: "home.view", name: "Lihat Home", group: "Utama" },
  { key: "scanner.use", name: "Gunakan QR Scanner", group: "Utama" },
  { key: "dashboard.view", name: "Lihat Dashboard", group: "Utama" },
  { key: "dashboard.export", name: "Export laporan", group: "Utama" },
  { key: "employees.view", name: "Lihat karyawan", group: "Manajemen" },
  { key: "employees.manage", name: "Kelola karyawan", group: "Manajemen" },
  { key: "shifts.view", name: "Lihat shift", group: "Manajemen" },
  { key: "shifts.manage", name: "Kelola shift", group: "Manajemen" },
  { key: "holidays.view", name: "Lihat hari libur", group: "Manajemen" },
  { key: "holidays.manage", name: "Kelola hari libur", group: "Manajemen" },
  {
    key: "corrections.view",
    name: "Lihat koreksi admin",
    group: "Operasional",
  },
  {
    key: "corrections.manage",
    name: "Kelola koreksi admin",
    group: "Operasional",
  },
  { key: "backups.view", name: "Lihat penugasan backup", group: "Operasional" },
  {
    key: "backups.manage",
    name: "Kelola penugasan backup",
    group: "Operasional",
  },
  {
    key: "alfa.trigger",
    name: "Jalankan Generate Alfa Manual",
    group: "Operasional",
  },
  {
    key: "attendance_audit.view",
    name: "Lihat audit absensi",
    group: "Operasional",
  },
  {
    key: "operational.edit",
    name: "Edit Data Operasional",
    group: "Operasional",
  },
  {
    key: "operational.delete",
    name: "Hapus Data Operasional",
    group: "Operasional",
  },
  {
    key: "history.edit",
    name: "Edit Riwayat Absensi",
    group: "Riwayat",
  },
  {
    key: "history.delete",
    name: "Hapus Riwayat Absensi",
    group: "Riwayat",
  },
  // MENGAJUKAN reset password tidak butuh izin apa pun — alur "Lupa Password"
  // memang terbuka untuk semua akun tanpa sesi login. Dua izin di bawah hanya
  // mengatur siapa yang boleh MELIHAT dan MENGHAPUS riwayat pengajuan itu,
  // karena riwayatnya menyimpan foto wajah pemohon.
  {
    key: "password_reset.view",
    name: "Lihat Riwayat Reset Password",
    group: "Sistem",
  },
  {
    key: "password_reset.delete",
    name: "Hapus Riwayat Reset Password",
    group: "Sistem",
  },
  // MENGAKTIFKAN 2FA untuk akun sendiri tidak butuh izin apa pun — setiap
  // operator berhak mengamankan akunnya, termasuk role paling terbatas.
  // Yang di-RBAC adalah MEMATIKAN 2FA milik orang lain.
  {
    key: "two_factor.reset",
    name: "Reset 2FA Operator Lain",
    group: "Sistem",
  },
  // Foto bukti absensi memperlihatkan wajah dan lokasi orang saat scan, jadi
  // membacanya adalah hak yang diberikan sadar — bukan bagian dari melihat
  // rekap absensi biasa. MENGAMBIL fotonya tidak butuh izin: kewajibannya
  // ditentukan sakelar role pada halaman Master Operator, bukan permission.
  {
    key: "attendance_photo.view",
    name: "Lihat Foto Bukti Absensi",
    group: "Sistem",
  },
  {
    key: "attendance_photo.delete",
    name: "Hapus Foto Bukti Absensi",
    group: "Sistem",
  },
  // Wajah terdaftar untuk verifikasi 1:1 saat scan. MENGELOLANYA sensitif:
  // wajah orang lain yang didaftarkan di nama seseorang membuat kartu yang
  // dipinjamkan lolos pemeriksaan.
  {
    key: "face_template.view",
    name: "Lihat Pendaftaran Wajah",
    group: "Sistem",
  },
  {
    key: "face_template.manage",
    name: "Kelola Pendaftaran Wajah",
    group: "Sistem",
  },
  // Portabilitas data. MEMBUAT cadangan tidak butuh izin khusus di luar ini,
  // tetapi berkasnya memuat hash password, rahasia TOTP, dan foto absensi —
  // jadi mengeluarkannya dari perangkat adalah tindakan yang harus diberikan
  // sadar, bukan ikut paket bawaan.
  {
    key: "password_reset.approve",
    name: "Setujui Pemulihan Password",
    group: "Sistem",
  },
  {
    key: "database_backup.export",
    name: "Ekspor Cadangan Database",
    group: "Sistem",
  },
  {
    key: "database_backup.restore",
    name: "Pulihkan Database dari Cadangan",
    group: "Sistem",
  },
  { key: "operators.view", name: "Lihat Master Operator", group: "Sistem" },
  { key: "operators.manage", name: "Kelola Master Operator", group: "Sistem" },
  { key: "roles.manage", name: "Kelola Role & Akses", group: "Sistem" },
  {
    key: "settings.manage",
    name: "Kelola Pengaturan Sistem & Auto Alfa",
    group: "Sistem",
  },
  {
    key: "branding.manage",
    name: "Kelola identitas aplikasi",
    group: "Sistem",
  },
  { key: "sync.view", name: "Lihat status sinkronisasi", group: "Sistem" },
  { key: "sync.retry", name: "Ulangi sinkronisasi", group: "Sistem" },
  { key: "diagnostics.view", name: "Lihat diagnostik", group: "Sistem" },
  {
    key: "payroll.view",
    name: "Lihat Rekap & Estimasi Gaji",
    group: "Penggajian",
  },
  {
    key: "payroll.run.create",
    name: "Buat & Jalankan Batch Payroll",
    group: "Penggajian",
  },
  {
    key: "payroll.run.review",
    name: "Review Batch Payroll",
    group: "Penggajian",
  },
  {
    key: "payroll.run.approve",
    name: "Setujui Batch Payroll",
    group: "Penggajian",
  },
  {
    key: "payroll.run.disburse",
    name: "Tandai Dibayar & Kunci Slip",
    group: "Penggajian",
  },
  {
    key: "payroll.config.manage",
    name: "Kelola Tarif, Lembur & Pajak",
    group: "Penggajian",
  },
  {
    key: "payroll.export",
    name: "Export Laporan & Slip Gaji",
    group: "Penggajian",
  },
  {
    key: "payroll.rapel.manage",
    name: "Hitung & Setujui Rapel Gaji",
    group: "Penggajian",
  },
  {
    key: "payroll.slip.send",
    name: "Kirim Slip Gaji ke Email Karyawan",
    group: "Penggajian",
  },
  { key: "academic.view", name: "Lihat Struktur Akademik", group: "Akademik" },
  {
    key: "academic.manage",
    name: "Kelola Struktur Akademik",
    group: "Akademik",
  },
  {
    key: "academic.transition",
    name: "Jalankan Transisi Tahun Ajaran & Kenaikan Kelas",
    group: "Akademik",
  },
  { key: "students.view", name: "Lihat Data Siswa", group: "Akademik" },
  { key: "students.manage", name: "Kelola Data Siswa", group: "Akademik" },
  {
    key: "students.reset_wali_password",
    name: "Reset / Terbitkan Password Wali",
    group: "Akademik",
  },
  { key: "teachers.view", name: "Lihat Data Guru & PTK", group: "Akademik" },
  { key: "teachers.manage", name: "Kelola Data Guru & PTK", group: "Akademik" },
  {
    key: "class_attendance.view",
    name: "Lihat Presensi Jam Mapel",
    group: "Akademik",
  },
  {
    key: "class_attendance.manage",
    name: "Kelola Presensi Jam Mapel",
    group: "Akademik",
  },
  {
    // Tanpa izin ini presensi dicatat atas nama akun sendiri (T-32).
    key: "class_attendance.manage_all",
    name: "Catat Presensi Mapel untuk Semua Guru",
    group: "Akademik",
  },
  {
    key: "class_attendance.delete",
    name: "Hapus Sesi Presensi Mapel",
    group: "Akademik",
  },
  {
    key: "teaching_journal.view",
    name: "Lihat Jurnal Mengajar",
    group: "Akademik",
  },
  {
    key: "teaching_journal.manage",
    name: "Kelola Jurnal Mengajar",
    group: "Akademik",
  },
  {
    // Tanpa izin ini jurnal hanya bisa diisi untuk sesi milik akun sendiri (T-63).
    key: "teaching_journal.manage_all",
    name: "Isi Jurnal Mengajar untuk Semua Guru",
    group: "Akademik",
  },
  {
    key: "teaching_journal.delete",
    name: "Hapus Jurnal Mengajar",
    group: "Akademik",
  },
  {
    key: "attendance_ledger.view",
    name: "Lihat Leger Kehadiran",
    group: "Akademik",
  },
  {
    key: "attendance_ledger.manage",
    name: "Kelola & Bekukan Leger Kehadiran",
    group: "Akademik",
  },
  {
    key: "attendance_ledger.delete",
    name: "Batalkan Pembekuan Leger Kehadiran",
    group: "Akademik",
  },
  {
    key: "attendance_dashboard.view",
    name: "Lihat Dasbor Audit Kehadiran",
    group: "Akademik",
  },
  {
    key: "notification.view",
    name: "Lihat Antrean Notifikasi WhatsApp",
    group: "Komunikasi",
  },
  {
    key: "notification.manage",
    name: "Kelola Pengaturan Notifikasi",
    group: "Komunikasi",
  },
  {
    key: "notification.send",
    name: "Kirim Pesan WhatsApp ke Wali Murid",
    group: "Komunikasi",
  },
  {
    key: "notification.delete",
    name: "Batalkan / Hapus Antrean Notifikasi",
    group: "Komunikasi",
  },
  {
    key: "notification.template",
    name: "Ubah Teks Pesan WhatsApp",
    group: "Komunikasi",
  },
  {
    key: "counseling.view",
    name: "Lihat Kasus Bimbingan Konseling (BK)",
    group: "Kesiswaan",
  },
  {
    key: "counseling.manage",
    name: "Kelola Kasus & Sesi Konseling (BK)",
    group: "Kesiswaan",
  },
  {
    key: "counseling.delete",
    name: "Hapus Kasus Bimbingan Konseling (BK)",
    group: "Kesiswaan",
  },
  {
    key: "pmb.view",
    name: "Lihat Pendaftar PMB",
    group: "Kesiswaan",
  },
  {
    key: "pmb.manage",
    name: "Kelola Gelombang & Verifikasi PMB",
    group: "Kesiswaan",
  },
  {
    key: "pmb.delete",
    name: "Hapus Pendaftar PMB",
    group: "Kesiswaan",
  },
  {
    key: "pmb.promote",
    name: "Jadikan Pendaftar Sebagai Siswa",
    group: "Kesiswaan",
  },
  {
    key: "grades.view",
    name: "Lihat Nilai Akademik",
    group: "Akademik",
  },
  {
    key: "grades.manage",
    name: "Kelola Penilaian & Input Nilai",
    group: "Akademik",
  },
  {
    // Tanpa izin ini nilai hanya untuk mapel/rombel yang ditugaskan (T-34).
    key: "grades.manage_all",
    name: "Kelola Nilai untuk Semua Guru",
    group: "Akademik",
  },
  {
    key: "grades.configure",
    name: "Atur Jenis & Bobot Nilai",
    group: "Akademik",
  },
  {
    key: "grades.delete",
    name: "Hapus Penilaian Beserta Nilainya",
    group: "Akademik",
  },
  {
    key: "grades.homeroom",
    name: "Kelola Rekap Wali Kelas",
    group: "Akademik",
  },
  {
    key: "grades.cocurricular",
    name: "Kelola Nilai Kokurikuler / Projek",
    group: "Akademik",
  },
  {
    key: "grades.extracurricular",
    name: "Kelola Nilai Ekstrakurikuler & Prestasi",
    group: "Akademik",
  },
  {
    key: "grades.pkl",
    name: "Kelola Nilai PKL (SMK)",
    group: "Akademik",
  },
  {
    key: "grades.freeze",
    name: "Bekukan Rapor Semester",
    group: "Akademik",
  },
  {
    key: "grades.publish",
    name: "Publikasikan Rapor ke Portal",
    group: "Akademik",
  },
  {
    key: "grades.unfreeze",
    name: "Buka Kunci Rapor Beku",
    group: "Akademik",
  },
  {
    key: "grades.erapor_mapper",
    name: "Atur Profil Mapper Ekspor e-Rapor",
    group: "Akademik",
  },
  {
    key: "content.view",
    name: "Lihat Konten & Berita CMS",
    group: "Situs Publik",
  },
  {
    key: "content.manage",
    name: "Kelola Konten & Berita CMS",
    group: "Situs Publik",
  },
  {
    key: "content.delete",
    name: "Hapus Konten & Berita CMS",
    group: "Situs Publik",
  },
  {
    key: "inventory.view",
    name: "Lihat Inventaris",
    group: "Sarpras",
  },
  {
    key: "inventory.manage",
    name: "Kelola Master Barang",
    group: "Sarpras",
  },
  {
    key: "inventory.record",
    name: "Catat Barang Masuk, Keluar & Pindah",
    group: "Sarpras",
  },
  {
    key: "inventory.adjust",
    name: "Koreksi & Batalkan Mutasi Inventaris",
    group: "Sarpras",
  },
  {
    key: "inventory.column.delete",
    name: "Hapus Permanen Kolom Tambahan",
    group: "Sarpras",
  },
  {
    key: "inventory.item.delete",
    name: "Hapus Barang Inventaris",
    group: "Sarpras",
  },
  {
    key: "uks.view",
    name: "Lihat Buku Kunjungan UKS",
    group: "UKS",
  },
  {
    key: "uks.record",
    name: "Catat Kunjungan UKS & Obat",
    group: "UKS",
  },
  {
    key: "uks.delete",
    name: "Hapus Kunjungan UKS",
    group: "UKS",
  },
  {
    key: "accounting.view",
    name: "Lihat Pembukuan",
    group: "Keuangan",
  },
  {
    key: "accounting.manage",
    name: "Kelola Akun & Catat Jurnal",
    group: "Keuangan",
  },
  {
    key: "accounting.reverse",
    name: "Batalkan Jurnal",
    group: "Keuangan",
  },
  {
    key: "accounting.close",
    name: "Tutup Buku",
    group: "Keuangan",
  },
  {
    key: "accounting.account.delete",
    name: "Hapus Akun",
    group: "Keuangan",
  },
  {
    key: "installment.cancel",
    name: "Batalkan Pembayaran & Tutup Kontrak Cicilan",
    group: "Keuangan",
  },
  {
    key: "loan.view",
    name: "Lihat Kasbon Karyawan",
    group: "Keuangan",
  },
  {
    key: "loan.manage",
    name: "Ajukan & Kelola Kasbon",
    group: "Keuangan",
  },
  {
    key: "loan.approve",
    name: "Setujui & Batalkan Kasbon",
    group: "Keuangan",
  },
  {
    key: "billing.view",
    name: "Lihat Tagihan Siswa",
    group: "Keuangan",
  },
  {
    key: "billing.manage",
    name: "Kelola & Terbitkan Tagihan",
    group: "Keuangan",
  },
  {
    key: "billing.collect",
    name: "Catat Pembayaran Tagihan",
    group: "Keuangan",
  },
  {
    key: "billing.cancel",
    name: "Batalkan Tagihan & Kuitansi",
    group: "Keuangan",
  },
  // HRIS Fase 1 (`prd-hris.md` §19.4).
  {
    key: "hr.org.manage",
    name: "Kelola Organisasi Kepegawaian",
    group: "Kepegawaian",
  },
  {
    key: "hr.contract.manage",
    name: "Kelola Kontrak & Status Kepegawaian",
    group: "Kepegawaian",
  },
  {
    key: "hr.duty.manage",
    name: "Kelola Tugas Tambahan",
    group: "Kepegawaian",
  },
  {
    key: "hr.personal.view",
    name: "Lihat Data Pribadi Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.personal.manage",
    name: "Ubah Data Pribadi Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.finance.view",
    name: "Lihat Data Keuangan Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.finance.manage",
    name: "Ubah Data Keuangan Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.document.view",
    name: "Lihat Dokumen Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.document.manage",
    name: "Kelola Dokumen Pegawai",
    group: "Kepegawaian",
  },
  // HRIS Fase 2 (`prd-hris.md` §20.4).
  {
    key: "hr.request.view",
    name: "Lihat Pengajuan Cuti & Izin",
    group: "Kepegawaian",
  },
  {
    key: "hr.request.submit",
    name: "Ajukan Cuti & Izin Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.request.urgent",
    name: "Setujui Pengajuan Urgent",
    group: "Kepegawaian",
  },
  {
    key: "hr.request.decide",
    name: "Putuskan Cuti & Izin",
    group: "Kepegawaian",
  },
  {
    key: "hr.request.decide_major",
    name: "Putuskan Cuti Panjang",
    group: "Kepegawaian",
  },
  {
    key: "hr.scope.all",
    name: "Semua Unit Kepegawaian",
    group: "Kepegawaian",
  },
  {
    key: "hr.substitute.manage",
    name: "Tangani Jam Kosong",
    group: "Kepegawaian",
  },
  {
    key: "hr.leave.adjust",
    name: "Sesuaikan Jatah Cuti",
    group: "Kepegawaian",
  },
  // HRIS Fase 4 (`prd-hris.md` §22.4).
  {
    key: "hr.warning.view",
    name: "Lihat Surat Peringatan",
    group: "Kepegawaian",
  },
  {
    key: "hr.warning.manage",
    name: "Buat Surat Peringatan",
    group: "Kepegawaian",
  },
  {
    key: "hr.warning.sp3",
    name: "Terbitkan SP3",
    group: "Kepegawaian",
  },
  {
    key: "hr.warning.cancel",
    name: "Cabut Surat Peringatan",
    group: "Kepegawaian",
  },
  {
    key: "hr.offboard.view",
    name: "Lihat Pegawai Keluar",
    group: "Kepegawaian",
  },
  {
    key: "hr.offboard.manage",
    name: "Siapkan Pegawai Keluar",
    group: "Kepegawaian",
  },
  {
    key: "hr.offboard.decide",
    name: "Berlakukan Pegawai Keluar",
    group: "Kepegawaian",
  },
  // HRIS Fase 5 (`prd-hris.md` §23.4).
  {
    key: "hr.performance.view",
    name: "Lihat Penilaian Kinerja",
    group: "Kepegawaian",
  },
  {
    key: "hr.performance.assess",
    name: "Nilai Kinerja Pegawai",
    group: "Kepegawaian",
  },
  {
    key: "hr.performance.finalize",
    name: "Finalkan Penilaian Kinerja",
    group: "Kepegawaian",
  },
  {
    key: "hr.performance.config",
    name: "Atur Template Kinerja",
    group: "Kepegawaian",
  },
  // HRIS Fase 7 (`prd-hris/fase-7.md` §25.4).
  {
    key: "hr.recruit.view",
    name: "Lihat Rekrutmen",
    group: "Kepegawaian",
  },
  {
    key: "hr.recruit.manage",
    name: "Kelola Rekrutmen",
    group: "Kepegawaian",
  },
  {
    key: "hr.recruit.delete",
    name: "Hapus Data Pelamar",
    group: "Kepegawaian",
  },
  {
    key: "hr.training.view",
    name: "Lihat Pelatihan",
    group: "Kepegawaian",
  },
  {
    key: "hr.training.manage",
    name: "Kelola Pelatihan",
    group: "Kepegawaian",
  },
  // HRIS Fase 8 (`prd-hris/fase-8.md` §26.4).
  {
    key: "hr.reimburse.view",
    name: "Lihat Reimbursement",
    group: "Kepegawaian",
  },
  {
    key: "hr.reimburse.submit",
    name: "Ajukan Reimbursement",
    group: "Kepegawaian",
  },
  {
    key: "hr.reimburse.decide",
    name: "Putuskan Reimbursement",
    group: "Kepegawaian",
  },
  {
    key: "hr.reimburse.pay",
    name: "Bayar Reimbursement",
    group: "Kepegawaian",
  },
  {
    key: "hr.reimburse.config",
    name: "Atur Jenis Reimbursement",
    group: "Kepegawaian",
  },
  // Analitik Eksekutif (/dasbor-eksekutif, v92).
  {
    key: "analytics.dashboard.view",
    name: "Lihat Dasbor Eksekutif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.attendance.view",
    name: "Analitik Kehadiran Eksekutif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.finance.view",
    name: "Analitik Keuangan Eksekutif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.inventory.view",
    name: "Analitik Inventaris Eksekutif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.drilldown.sensitive",
    name: "Drill-Down Analitik Sensitif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.export",
    name: "Ekspor Laporan Eksekutif",
    group: "Analitik Eksekutif",
  },
  {
    key: "analytics.scope.all",
    name: "Cakupan Lintas Unit Analitik",
    group: "Analitik Eksekutif",
  },
  {
    key: "calendar.view",
    name: "Lihat Kalender, Agenda & Radar",
    group: "Utama",
  },
  {
    key: "calendar.manage",
    name: "Kelola Agenda Kegiatan & Persiapan",
    group: "Utama",
  },
] as const;

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]["key"];

export const SUPERADMIN_ONLY_PERMISSIONS = new Set<PermissionKey>([
  "operators.view",
  "operators.manage",
  "roles.manage",
  "payroll.config.manage",
  // Isi ekspor Mode Database Lokal = seluruh hub, termasuk hash password dan
  // TOTP Superadmin serta data HRIS rahasia (T-50).
  "database_backup.export",
  // Pemulihan menimpa seluruh hub, termasuk `master_operator` dan `app_role`:
  // pemegangnya bisa memasang hub buatan dan menjadikan dirinya Superadmin
  // (T-55).
  "database_backup.restore",
  "grades.unfreeze",
  "grades.erapor_mapper",
]);

export const SENSITIVE_MUTATION_PERMISSIONS = new Set<PermissionKey>([
  "history.edit",
  "history.delete",
  "operational.edit",
  "operational.delete",
  // Menghapus riwayat reset menghilangkan satu-satunya jejak siapa yang pernah
  // mengajukan pemulihan beserta foto wajahnya. Tidak ikut paket bawaan Admin —
  // harus diberikan sadar lewat Role & Akses, sama seperti hak hapus data
  // operasional.
  "password_reset.delete",
  // Mematikan 2FA orang lain melucuti lapisan kedua akunnya. Berguna ketika
  // ponsel hilang, tetapi juga jalan pintas bagi siapa pun yang ingin
  // melemahkan akun sebelum menyerangnya — jadi harus diberikan sadar.
  "two_factor.reset",
  // Menghapus foto bukti absensi menghilangkan satu-satunya bukti visual bahwa
  // sebuah scan benar dilakukan orang yang bersangkutan.
  "attendance_photo.delete",
  // Wajah yang salah di nama seseorang meloloskan kartu yang dipinjamkan.
  "face_template.manage",
  // Menyetujui pemulihan berarti menyerahkan kendali sebuah akun kepada orang
  // yang sedang berdiri di depan layar. Peninjaunya WAJIB sadar memikul itu,
  // jadi tidak ikut paket bawaan Admin.
  "password_reset.approve",
  // Mencatat/menyunting presensi atau jurnal untuk guru mana pun memengaruhi
  // hitungan honor JP guru, jadi harus diberikan sadar lewat Role & Akses.
  "class_attendance.manage_all",
  "teaching_journal.manage_all",
  // Menghapus sesi presensi memusnahkan seluruh rekam jejak kehadiran kelas jam
  // tersebut beserta seluruh detail siswa.
  "class_attendance.delete",
  // Menghapus jurnal menghilangkan catatan kendala kelas dan bukti penyampaian materi.
  "teaching_journal.delete",
  // Membatalkan pembekuan leger membuka kembali angka kehadiran yang sudah disahkan untuk rapor.
  "attendance_ledger.delete",
  // Mengirim pesan langsung membebani kuota API/biaya dan mengirim komunikasi resmi ke wali.
  "notification.send",
  // Membatalkan/menghapus antrean notifikasi menghilangkan antrean pemberitahuan wali.
  "notification.delete",
  // Teks pesan otomatis dikirim atas nama sekolah ke setiap nomor wali, dan
  // pesan yang sudah terkirim tidak bisa ditarik kembali.
  "notification.template",
  // Menghapus kasus BK memusnahkan rekam jejak konseling dan kedisiplinan siswa.
  "counseling.delete",
  // Menghapus pendaftar PMB memusnahkan berkas identitas seorang anak — kartu
  // keluarga, akta kelahiran, ijazah — yang diunggah keluarganya dan tidak
  // tersimpan di tempat lain mana pun di sistem ini.
  "pmb.delete",
  // Mengangkat pendaftar menjadi siswa membuat baris `master_data`, `siswa_data`,
  // dan `id_card` sekaligus, lalu menyebarkannya ke SELURUH perangkat lewat
  // sinkronisasi. Ia juga menerbitkan token QR yang langsung bisa dipakai
  // memindai absensi. Bukan aksi yang pantas ikut paket bawaan Admin.
  "pmb.promote",
  // Mengisi nilai untuk mapel dan rombel milik guru mana pun, termasuk pada
  // semester terkunci, harus diberikan sadar lewat Role & Akses.
  "grades.manage_all",
  // Menghapus satu penilaian memusnahkan skor SELURUH kelas untuk peristiwa itu,
  // dan tidak ada jalan memulihkannya selain menilai ulang.
  "grades.delete",
  "grades.configure",
  "grades.freeze",
  "grades.publish",
  // Reset password wali menerbitkan kredensial login baru dan mencabut sesi wali yang sedang aktif.
  "students.reset_wali_password",
  // Transisi massal memindahkan, meluluskan, atau menonaktifkan seluruh siswa lintas rombel.
  "academic.transition",
  // Menghapus berita atau artikel dari CMS situs publik.
  "content.delete",
  // Pembatalan, opname, dan penghapusan stok mengurangi stok tanpa barangnya
  // diterima siapa pun — cara paling mudah menutupi barang yang diambil orang.
  "inventory.adjust",
  // Menghapus kolom tambahan memusnahkan isinya di SEMUA barang sekaligus, dan
  // tidak ada jalan mengembalikannya.
  "inventory.column.delete",
  // Menghapus barang mengeluarkannya dari daftar, label, dan impor di semua
  // perangkat, dan tidak bisa dikembalikan dari aplikasi.
  "inventory.item.delete",
  // Menghapus kunjungan UKS menghilangkan satu-satunya catatan siapa yang
  // ditangani, kapan, dan obat apa yang diberikan untuknya.
  "uks.delete",
  // Membatalkan jurnal mengubah saldo setiap akun yang disentuhnya. Jejaknya
  // tetap ada (jurnal pembalik), tetapi pembatalan yang tidak semestinya
  // adalah cara paling halus menghapus transaksi dari laporan.
  "accounting.reverse",
  // Menyetujui kasbon mencairkan uang sekolah ke tangan seseorang, dan
  // membatalkannya menghapus piutangnya dari pembukuan.
  "loan.approve",
  // Membatalkan tagihan menghapus piutang seorang siswa dari pembukuan.
  "billing.cancel",
  // Menutup buku membuat setiap perangkat menolak pencatatan di periode itu,
  // dan memutuskan bentrokan tutup buku menentukan potret saldo resmi.
  "accounting.close",
  // Menghapus akun mengeluarkannya dari bagan akun di semua perangkat, dan
  // tidak bisa dikembalikan dari aplikasi.
  "accounting.account.delete",
  // Menyetujui dan mencairkan batch gaji mengunci slip secara permanen,
  // membukukan jurnal, serta memotong angsuran kasbon — wajib pendelegasian sadar (A2-51).
  "payroll.run.approve",
  "payroll.run.disburse",
  // Menyetujui rapel berarti mengeluarkan uang sekolah di proses gaji berikutnya.
  "payroll.rapel.manage",
  // Mengirim rincian gaji pribadi ke email luar memakai kuota API dan tidak
  // dapat ditarik kembali bila salah alamat.
  "payroll.slip.send",
  // Membatalkan pembayaran cicilan membalik jurnalnya, dan menutup kontrak
  // membuat sisa utangnya hanya bisa dibereskan dengan jurnal manual.
  "installment.cancel",
  // Rekening, NPWP, dan BPJS pegawai menentukan ke mana gaji dibayar dan atas
  // nama siapa pajaknya dilaporkan.
  "hr.finance.manage",
  // HRIS Fase 2 (§20.4): memutus dan menyesuaikan jatah membayar hari
  // yang tidak hadir; urgent = menyetujui sekaligus (Q-49).
  "hr.request.urgent",
  "hr.request.decide",
  "hr.request.decide_major",
  "hr.scope.all",
  "hr.leave.adjust",
  // HRIS Fase 4 (§22.4): SP3 dan Berlakukan/Batalkan keluar adalah keputusan
  // Yayasan; mencabut SP menghapus dasar eskalasi.
  "hr.warning.sp3",
  "hr.warning.cancel",
  "hr.offboard.decide",
  // HRIS Fase 5 (§23.4): Final membekukan nilai; template, ambang, dan
  // predikat menentukan nilai setiap penilaian yang belum Final (Q-104).
  "hr.performance.finalize",
  "hr.performance.config",
  // HRIS Fase 7 (§25.4): menghapus pelamar permanen tidak bisa dibatalkan.
  "hr.recruit.delete",
  // HRIS Fase 8 (§26.4): memutus dan membayar klaim mengeluarkan uang;
  // pemutus dan pembayar sengaja dipisah (Q-164).
  "hr.reimburse.decide",
  "hr.reimburse.pay",
  // Analitik Eksekutif (v92): membuka filter lintas unit sekolah.
  "analytics.scope.all",
]);

/**
 * Izin data rahasia pegawai (Q-33): tidak sensitif, tetapi juga tidak ikut
 * paket bawaan Admin, yang memuat setiap izin tidak sensitif. NIK, rekening,
 * dan pindaian KTP diberikan sadar lewat Role & Akses atau role Kepegawaian.
 * `hr.finance.manage` ada di `SENSITIVE_MUTATION_PERMISSIONS`. Cermin
 * `ADMIN_DEFAULT_EXCLUDED_PERMISSIONS` di `turso.rs`.
 */
export const CONFIDENTIAL_PERMISSIONS = new Set<PermissionKey>([
  "hr.personal.view",
  "hr.personal.manage",
  "hr.finance.view",
  "hr.document.view",
  "hr.document.manage",
  // Isi SP dan pesangon (§22.4).
  "hr.warning.view",
  "hr.warning.manage",
  "hr.offboard.view",
  "hr.offboard.manage",
  // Nilai dan catatan penilai kinerja (§23.4).
  "hr.performance.view",
  "hr.performance.assess",
  // Data pribadi pelamar (§25.4).
  "hr.recruit.view",
  "hr.recruit.manage",
  // Klaim dan nota reimbursement pegawai (§26.4).
  "hr.reimburse.view",
  // Drill-down sensitif Analitik Eksekutif (v92): rincian individu & faktur.
  "analytics.drilldown.sensitive",
]);

export const SYSTEM_ROLE_KEYS = [
  "superadmin",
  "admin",
  "operator",
  "scanner",
  // HRIS Fase 1 (Q-34); Kepala TU dan Guru Piket di Fase 2 (§20.4).
  "yayasan",
  "kepala-sekolah",
  "kepegawaian",
  "kepala-tu",
  "guru-piket",
] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export const DEFAULT_ROLE_PERMISSIONS: Record<
  Exclude<SystemRoleKey, "superadmin">,
  readonly PermissionKey[]
> = {
  admin: PERMISSION_CATALOG.filter(
    ({ key }) =>
      !SUPERADMIN_ONLY_PERMISSIONS.has(key) &&
      key !== "diagnostics.view" &&
      !SENSITIVE_MUTATION_PERMISSIONS.has(key) &&
      !CONFIDENTIAL_PERMISSIONS.has(key),
  ).map(({ key }) => key),
  operator: [
    "home.view",
    "scanner.use",
    "dashboard.view",
    "employees.view",
    "shifts.view",
    "sync.view",
    "academic.view",
    "students.view",
    "teachers.view",
    "class_attendance.view",
    "teaching_journal.view",
    "attendance_ledger.view",
    "attendance_dashboard.view",
    "notification.view",
    "counseling.view",
    // Ikut paket bawaan operator supaya role yang sudah ada tidak terkunci dari
    // halaman yang akan mereka pakai begitu modulnya hidup.
    "grades.view",
    "content.view",
    "inventory.view",
    "calendar.view",
  ],
  scanner: ["home.view", "scanner.use", "sync.view"],
  // Cermin `ROLE_HRIS_BAWAAN` di `turso.rs`.
  yayasan: [
    "home.view",
    "employees.view",
    "teachers.view",
    "hr.org.manage",
    "hr.contract.manage",
    "hr.duty.manage",
    "hr.request.view",
    "hr.request.submit",
    "hr.request.decide",
    "hr.request.decide_major",
    "hr.scope.all",
    "hr.warning.view",
    "hr.warning.manage",
    "hr.warning.sp3",
    "hr.warning.cancel",
    "hr.offboard.view",
    "hr.offboard.manage",
    "hr.offboard.decide",
    "hr.performance.view",
    "hr.performance.assess",
    "hr.performance.finalize",
    "hr.performance.config",
    "hr.recruit.view",
    "hr.training.view",
    "hr.reimburse.view",
    "hr.reimburse.decide",
    "analytics.dashboard.view",
    "analytics.attendance.view",
    "analytics.finance.view",
    "analytics.inventory.view",
    "analytics.drilldown.sensitive",
    "analytics.export",
    "analytics.scope.all",
    "calendar.view",
    "calendar.manage",
  ],
  "kepala-sekolah": [
    "home.view",
    "employees.view",
    "teachers.view",
    "hr.duty.manage",
    "hr.request.view",
    "hr.request.submit",
    "hr.request.urgent",
    "hr.request.decide",
    "hr.substitute.manage",
    "hr.warning.view",
    "hr.warning.manage",
    "hr.performance.view",
    "hr.performance.assess",
    "hr.training.view",
    "hr.reimburse.view",
    "hr.reimburse.submit",
    "hr.reimburse.decide",
    "analytics.dashboard.view",
    "analytics.attendance.view",
    "analytics.finance.view",
    "analytics.inventory.view",
    "analytics.drilldown.sensitive",
    "analytics.export",
    "calendar.view",
    "calendar.manage",
  ],
  kepegawaian: [
    "home.view",
    "employees.view",
    "employees.manage",
    "teachers.view",
    "teachers.manage",
    "hr.org.manage",
    "hr.contract.manage",
    "hr.duty.manage",
    "hr.personal.view",
    "hr.personal.manage",
    "hr.finance.view",
    "hr.finance.manage",
    "hr.document.view",
    "hr.document.manage",
    "hr.request.view",
    "hr.request.submit",
    "hr.substitute.manage",
    "hr.leave.adjust",
    "hr.warning.view",
    "hr.offboard.view",
    "hr.offboard.manage",
    "hr.performance.view",
    "hr.performance.config",
    "hr.recruit.view",
    "hr.recruit.manage",
    "hr.recruit.delete",
    "hr.training.view",
    "hr.training.manage",
    "hr.reimburse.view",
    "hr.reimburse.submit",
    "hr.reimburse.config",
    "calendar.view",
  ],
  "kepala-tu": [
    "home.view",
    "employees.view",
    "hr.request.view",
    "hr.request.submit",
    "hr.request.urgent",
    "hr.request.decide",
    "hr.performance.assess",
    "hr.reimburse.submit",
    "calendar.view",
    "calendar.manage",
  ],
  "guru-piket": [
    "home.view",
    "sync.view",
    "hr.substitute.manage",
    "calendar.view",
  ],
};

export const PERMISSION_HINTS: Partial<Record<PermissionKey, string>> = {
  "class_attendance.manage":
    "Tanpa izin 'Semua Guru', hanya bisa mencatat dan menyunting presensi atas nama guru yang tertaut pada akun (maks. 7 hari lalu).",
  "class_attendance.manage_all":
    "Mencatat, menyunting, dan mengoreksi presensi KBM atas nama guru mana pun tanpa batas 7 hari.",
  "teaching_journal.manage":
    "Tanpa izin 'Semua Guru', hanya bisa mengisi dan memaraf jurnal untuk sesi milik guru yang tertaut pada akun (maks. 7 hari lalu).",
  "teaching_journal.manage_all":
    "Mengisi, menyunting, dan memaraf jurnal mengajar untuk sesi milik guru mana pun tanpa batas 7 hari.",
  "grades.manage":
    "Tanpa izin 'Semua Guru', hanya bisa mengisi nilai untuk mapel dan rombel yang ditugaskan.",
  "grades.manage_all":
    "Mengisi nilai untuk mapel dan rombel milik guru mana pun, termasuk pada semester terkunci.",
  "grades.homeroom":
    "Melihat dan mengelola rekap rapor rombel yang diampu sebagai wali kelas (atau semua rombel bila memegang grades.manage_all).",
  "grades.freeze":
    "Membekukan rapor rombel menjadi Rapor Beku (immutable snapshot) di server pusat.",
  "grades.publish":
    "Memublikasikan Rapor Beku ke Portal Wali/Siswa dan mengantrekan pengumuman.",
  "grades.unfreeze":
    "Khusus Superadmin: membuka kembali kunci Rapor Beku dengan alasan tercatat di audit log.",
  "grades.erapor_mapper":
    "Khusus Superadmin: memperbarui profil JSON mapper ekspor e-Rapor per jenjang.",
  "analytics.drilldown.sensitive":
    "Membuka rincian individu, faktur SPP, dan persetujuan pengadaan (tercatat di analitik_audit_log).",
  "analytics.scope.all":
    "Melihat dan memfilter analitik eksekutif lintas seluruh unit sekolah serta mengubah target kehadiran.",
};

export function normalizeRoleKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_CATALOG.some(({ key }) => key === value);
}
