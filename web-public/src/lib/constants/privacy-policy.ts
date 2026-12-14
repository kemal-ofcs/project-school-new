/**
 * Dokumen Kebijakan Privasi kanonik untuk pendaftaran PSE Lingkup Privat
 * (UU PDP No. 27 Tahun 2022, PP No. 71 Tahun 2019, Permenkominfo No. 5/2020 jo. 10/2021).
 *
 * `web-desktop` adalah sumber kebenaran; disalin ke `mobile` dan `web-public`
 * oleh skrip sinkronisasi masing-masing.
 */

export interface PrivacyDataCategory {
  kategori: string;
  rincian: string;
  tujuan: string;
}

export interface PrivacyPermissionItem {
  izin: string;
  platform: string;
  kegunaan: string;
}

export interface PrivacySection {
  id: string;
  judul: string;
  paragraf: readonly string[];
  poin?: readonly string[];
}

export interface PrivacyPolicyDocument {
  appName: string;
  providerName: string;
  dpoTitle: string;
  email: string;
  phoneDisplay: string;
  phoneHref: string;
  address: string;
  effectiveDate: string;
  version: string;
  ringkasan: string;
  dasarHukum: readonly string[];
  kategoriData: readonly PrivacyDataCategory[];
  izinPerangkat: readonly PrivacyPermissionItem[];
  bab: readonly PrivacySection[];
}

export const PRIVACY_POLICY: PrivacyPolicyDocument = {
  appName: "Manajemen Sekolah",
  providerName: "Kemal Office Studio",
  dpoTitle: "Pejabat Pelindungan Data Pribadi Kemal Office Studio",
  email: "kemalofficestudio@gmail.com",
  phoneDisplay: "085846153092",
  phoneHref: "tel:+6285846153092",
  address: "Bekasi, Jawa Barat, Indonesia",
  effectiveDate: "10 Desember 2026",
  version: "1.0",
  ringkasan:
    "Kebijakan Privasi ini menjelaskan bagaimana Kemal Office Studio selaku Penyelenggara Sistem Elektronik (PSE) Lingkup Privat bersama institusi sekolah pengguna mengelola, menyimpan, melindungi, dan memenuhi hak atas Data Pribadi pada sistem elektronik Manajemen Sekolah (aplikasi Web, Desktop Windows/macOS/Linux, Android, serta Situs Publik dan Portal Wali/Siswa/Guru).",
  dasarHukum: [
    "Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).",
    "Undang-Undang Nomor 11 Tahun 2008 tentang Informasi dan Transaksi Elektronik sebagaimana diubah terakhir dengan Undang-Undang Nomor 1 Tahun 2024.",
    "Peraturan Pemerintah Nomor 71 Tahun 2019 tentang Penyelenggaraan Sistem dan Transaksi Elektronik.",
    "Peraturan Menteri Komunikasi dan Informatika Nomor 5 Tahun 2020 tentang Penyelenggara Sistem Elektronik Lingkup Privat sebagaimana diubah dengan Permenkominfo Nomor 10 Tahun 2021.",
    "Peraturan Menteri Komunikasi dan Informatika Nomor 20 Tahun 2016 tentang Perlindungan Data Pribadi Dalam Sistem Elektronik.",
    "Peraturan Badan Siber dan Sandi Negara (BSSN) Nomor 8 Tahun 2020 tentang Sistem Pengamanan dalam Penyelenggaraan Sistem Elektronik.",
  ],
  kategoriData: [
    {
      kategori: "Identitas Umum & Kontak",
      rincian:
        "Nama lengkap, alamat email, nomor handphone/WhatsApp wali murid, alamat domisili, tempat dan tanggal lahir, NIS/NISN, NIP, serta data formulir pendaftaran PMB dan DAPODIK.",
      tujuan:
        "Administrasi peserta didik, pendidik, dan tenaga kependidikan, penerimaan murid baru, serta komunikasi resmi sekolah.",
    },
    {
      kategori: "Identitas Kependudukan & Kepegawaian",
      rincian:
        "NIK/KTP pegawai atau guru, alamat KTP, data kontrak kerja, penugasan, riwayat perubahan identitas, serta pengajuan cuti, izin, dan dinas luar.",
      tujuan:
        "Pengelolaan kepegawaian (HRIS), pemenuhan administrasi ketenagakerjaan, dan jejak audit perubahan data.",
    },
    {
      kategori: "Data Akademik & KBM",
      rincian:
        "Rombongan belajar, jadwal mengajar, presensi gerbang dan presensi kelas/KBM, jurnal mengajar, nilai tugas/ujian daring, capaian kompetensi, serta arsip rapor resmi terpublikasi (yang dapat diakses wali murid dan opsional siswa sesuai pengaturan sekolah).",
      tujuan:
        "Penyelenggaraan kegiatan belajar mengajar, evaluasi hasil belajar, dan pelaporan kehadiran akademik.",
    },
    {
      kategori: "Keuangan & Penggajian",
      rincian:
        "Data honor/gaji, tunjangan, potongan, PPh 21, NPWP, nomor dan nama rekening bank, nomor BPJS Kesehatan/Ketenagakerjaan, kasbon pegawai, serta tagihan SPP dan pembayaran siswa.",
      tujuan:
        "Perhitungan penggajian, pelaporan pajak dan jaminan sosial, pengelolaan kasbon, serta penagihan dan pembukuan keuangan sekolah.",
    },
    {
      kategori: "Data Biometrik & Visual",
      rincian:
        "Foto profil personil, foto bukti absensi beserta metadata waktu/alamat IP/operator, data vektor pengenalan wajah opsional untuk pencocokan 1:1, dan verifikasi wajah (liveness) saat pemulihan kata sandi.",
      tujuan:
        "Verifikasi kehadiran yang sah, pencegahan titip absen, serta verifikasi identitas pemulihan akses akun.",
    },
    {
      kategori: "Kesehatan & Konseling",
      rincian:
        "Catatan kunjungan Unit Kesehatan Sekolah (UKS), keluhan dan tindakan/obat, serta catatan Bimbingan Konseling (BK) siswa.",
      tujuan:
        "Layanan kesehatan sekolah, pendampingan siswa, dan koordinasi terbatas dengan wali murid atau petugas berwenang.",
    },
    {
      kategori: "Data Teknis & Log Aktivitas",
      rincian:
        "Username dan peran operator, status sesi, pengenal perangkat terdaftar, stempel waktu operasional (WIB), dan log audit aktivitas.",
      tujuan:
        "Keamanan akses berbasis peran, pencegahan penyalahgunaan akun, sinkronisasi luring-daring, dan audit kepatuhan.",
    },
  ],
  izinPerangkat: [
    {
      izin: "Kamera",
      platform: "Web, Desktop, Android",
      kegunaan:
        "Memindai kartu QR absensi dan label inventaris, mengambil foto bukti absensi, pendaftaran/pencocokan wajah opsional, serta verifikasi liveness saat pemulihan kata sandi.",
    },
    {
      izin: "Penyimpanan (Storage Access Framework)",
      platform: "Desktop & Android",
      kegunaan:
        "Menyimpan dan mengekspor laporan Excel/PDF, kartu QR, slip gaji, serta arsip cadangan basis data terenkripsi ke folder yang dipilih langsung oleh pengguna.",
    },
    {
      izin: "Jaringan / Internet",
      platform: "Web, Desktop, Android",
      kegunaan:
        "Menjalankan sinkronisasi dua arah antara SQLite lokal perangkat dan basis data bersama sekolah (LibSQL/Turso atau server sekolah) serta layanan pesan resmi.",
    },
  ],
  bab: [
    {
      id: "ruang-lingkup",
      judul: "1. Identitas Penyelenggara & Ruang Lingkup",
      paragraf: [
        "Aplikasi Manajemen Sekolah diselenggarakan oleh Kemal Office Studio yang berkedudukan di Bekasi, Jawa Barat, Indonesia, sebagai Penyelenggara Sistem Elektronik (PSE) Lingkup Privat.",
        "Dalam operasionalnya, masing-masing institusi sekolah pemegang lisensi bertindak sebagai Pengendali Data atas Data Pribadi peserta didik, wali murid, guru, dan pegawai pada basis data sekolahnya, sedangkan Kemal Office Studio bertindak sebagai penyelenggara sistem elektronik dan/atau pemroses sesuai perjanjian layanan.",
      ],
    },
    {
      id: "tujuan-pemrosesan",
      judul: "2. Tujuan & Dasar Pemrosesan Data Pribadi",
      paragraf: [
        "Setiap pemrosesan Data Pribadi dilakukan secara sah, terbatas, dan transparan berdasarkan perjanjian layanan dengan institusi sekolah, pemenuhan kewajiban kontrak kerja/pendidikan, kewajiban hukum yang berlaku, atau persetujuan eksplisit pemilik data/wali untuk fitur tertentu (seperti pendaftaran PMB, notifikasi WhatsApp, atau pencocokan wajah opsional).",
      ],
      poin: [
        "Menyelenggarakan absensi gerbang, presensi KBM, penilaian, ujian daring, dan administrasi akademik.",
        "Mengelola kepegawaian, penggajian, kasbon, inventaris, tagihan siswa, dan pembukuan sekolah.",
        "Menyediakan portal layanan resmi bagi guru, siswa, dan wali murid serta memproses pendaftaran calon peserta didik baru (PMB).",
        "Data Pribadi dilarang keras diperjualbelikan, disewakan, atau dimanfaatkan untuk periklanan maupun pemrofilan komersial pihak ketiga.",
      ],
    },
    {
      id: "penyimpanan-keamanan",
      judul: "3. Lokasi Penyimpanan, Arsitektur Luring-Daring & Keamanan Data",
      paragraf: [
        "Basis data dan layanan produksi dioperasikan pada infrastruktur yang berlokasi di wilayah hukum Republik Indonesia atau pada server internal yang dikelola sendiri oleh institusi sekolah pemegang lisensi.",
        "Aplikasi Desktop dan Android menerapkan arsitektur offline-first menggunakan basis data SQLite lokal sehingga operasional sekolah tetap berjalan saat jaringan terputus, lalu menyinkronkan perubahan secara transaksional melalui rute kanonik tervalidasi.",
      ],
      poin: [
        "Kata sandi pengguna disimpan dalam bentuk hash kriptografis, tidak pernah dalam teks polos.",
        "Kredensial basis data yang tersimpan di perangkat dienkripsi menggunakan AES-256-GCM dengan derivasi kunci Argon2id serta terikat pada perangkat.",
        "Seluruh komunikasi jaringan dilindungi enkripsi HTTPS/TLS, verifikasi lisensi menggunakan tanda tangan digital Ed25519, dan arsip cadangan dapat dienkripsi dengan frasa sandi.",
        "Penerapan kontrol akses berbasis peran (RBAC) di antarmuka dan sisi server, pembatasan percobaan masuk (rate limit), autentikasi dua langkah (TOTP), serta pencabutan akses perangkat yang hilang atau tidak berwenang.",
      ],
    },
    {
      id: "fitur-otomatis",
      judul: "4. Tata Kelola Fitur Otomatis & Pengawasan Manusia",
      paragraf: [
        "Fitur otomasi dalam Manajemen Sekolah dirancang sebagai alat bantu operasional di bawah kendali operator berwenang dan tidak mengambil keputusan berdampak hukum sepihak tanpa peninjauan manusia.",
      ],
      poin: [
        "Sinkronisasi dua arah luring-daring menjaga data tertunda di perangkat agar tidak tertimpa secara diam-diam.",
        "Antrean notifikasi WhatsApp atau email hanya memproses nomor/alamat terverifikasi dan dapat dijeda atau dibatalkan oleh admin sekolah.",
        "Pencocokan wajah opsional berfungsi sebagai verifikasi pendamping; kegagalan pembacaan kamera tidak memblokir pencatatan kehadiran oleh petugas manusia.",
        "Perhitungan draf honor, pajak PPh 21, dan BPJS pada modul penggajian wajib melalui pemeriksaan dan persetujuan berjenjang pejabat berwenang.",
      ],
    },
    {
      id: "pihak-ketiga",
      judul: "5. Pengungkapan kepada Pihak Ketiga & Aparat Penegak Hukum",
      paragraf: [
        "Kami tidak membagikan Data Pribadi kepada pihak ketiga untuk kepentingan komersial. Pengungkapan terbatas hanya dapat dilakukan dalam kondisi berikut:",
      ],
      poin: [
        "Kepada penyedia infrastruktur basis data atau gateway pesan (WhatsApp/email) yang dikonfigurasi secara sah oleh sekolah dengan kewajiban kerahasiaan dan standar keamanan data.",
        "Kepada Aparat Penegak Hukum (Kepolisian, Kejaksaan, Penyidik PNS) atau Kementerian/Lembaga terkait berdasarkan surat permintaan resmi atau penetapan hukum yang sah setelah diverifikasi oleh Pejabat Pelindungan Data Pribadi.",
      ],
    },
    {
      id: "retensi-pemusnahan",
      judul: "6. Masa Retensi & Pemusnahan Data",
      paragraf: [
        "Data operasional sekolah, kepegawaian, dan catatan transaksi keuangan disimpan sekurang-kurangnya 5 (lima) tahun atau selama jangka waktu yang dipersyaratkan oleh peraturan perundang-undangan dan perjanjian layanan dengan institusi sekolah.",
        "Data yang telah melampaui masa retensi, tidak lagi diperlukan untuk tujuan pemrosesan yang sah, atau dimohonkan penghapusannya secara sah akan dihapus permanen atau dianonimkan sehingga tidak lagi dapat mengidentifikasi individu, termasuk memastikan tidak dipulihkan kembali dari arsip cadangan.",
      ],
    },
    {
      id: "hak-subjek-data",
      judul: "7. Hak Subjek Data Pribadi",
      paragraf: [
        "Sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi, setiap pemilik data (atau wali sah bagi peserta didik di bawah umur) berhak:",
      ],
      poin: [
        "Memperoleh kejelasan identitas, dasar kepentingan hukum, tujuan permintaan, dan akuntabilitas pengelolaan data.",
        "Mengakses dan memperoleh salinan Data Pribadi miliknya melalui mekanisme yang ditetapkan institusi sekolah atau pengelola sistem.",
        "Melengkapi, memperbarui, dan/atau memperbaiki kesalahan atau ketidakakuratan Data Pribadi dalam waktu paling lambat 3×24 jam setelah permintaan perbaikan terverifikasi diterima.",
        "Mengakhiri pemrosesan, menghapus, dan/atau memusnahkan Data Pribadi, serta menarik kembali persetujuan pemrosesan sepanjang tidak bertentangan dengan kewajiban hukum penyimpanan.",
        "Mengajukan keberatan atas pemrosesan otomatis dan menyampaikan pengaduan atas dugaan pelanggaran pelindungan Data Pribadi.",
      ],
    },
    {
      id: "penanganan-insiden",
      judul: "8. Penanganan Insiden Kegagalan Pelindungan Data Pribadi",
      paragraf: [
        "Apabila terjadi dugaan kebocoran atau kegagalan pelindungan Data Pribadi, Kemal Office Studio segera melakukan isolasi akun dan perangkat terdampak, pencabutan sesi aktif, pengamanan log audit, serta investigasi penyebab insiden.",
        "Pemberitahuan tertulis mengenai data pribadi yang terungkap, waktu dan penyebab kejadian, serta langkah penanganan dan pemulihan akan disampaikan kepada Pemilik Data Pribadi dan otoritas berwenang paling lambat 3×24 jam sejak kegagalan diketahui sesuai Pasal 46 UU PDP.",
      ],
    },
    {
      id: "pembaruan-kontak",
      judul: "9. Pembaruan Kebijakan & Layanan Pengaduan Resmi",
      paragraf: [
        "Kebijakan Privasi ini dapat diperbarui sewaktu-waktu menyesuaikan perkembangan fitur aplikasi maupun peraturan perundang-undangan. Perubahan signifikan akan dicantumkan bersama tanggal berlaku terbaru pada halaman ini.",
        "Permintaan akses, koreksi, penghapusan data, maupun pengaduan dugaan pelanggaran pelindungan Data Pribadi dapat disampaikan melalui admin institusi sekolah terkait atau langsung kepada Pejabat Pelindungan Data Pribadi Kemal Office Studio pada kontak resmi yang tercantum di halaman ini.",
      ],
    },
  ],
};
