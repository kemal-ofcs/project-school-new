import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const desktopSrc = join(__dirname, "../../web-desktop/src");
const mobileSrc = join(__dirname, "../src");

const desktopIcons = join(__dirname, "../../web-desktop/src-tauri/icons");
const mobileIcons = join(__dirname, "../src-tauri/icons");

if (existsSync(desktopIcons)) {
  mkdirSync(mobileIcons, { recursive: true });
  cpSync(desktopIcons, mobileIcons, { recursive: true });
  console.log("Copied icons to src-tauri/icons");
}

/**
 * Berkas tunggal yang disalin apa adanya dari web-desktop.
 *
 * Tiga komponen di bawah SUDAH identik byte-per-byte di kedua workspace, dan
 * daftar ini yang membuat kesamaan itu terjaga alih-alih kebetulan. Sebelumnya
 * seluruh folder `components/` berada di luar sinkronisasi, sehingga sebuah
 * perbaikan bisa mendarat di satu sisi saja tanpa apa pun yang menyadarinya —
 * dan komponen seperti `AutoSyncRunner` menggerakkan mesin sinkronisasi.
 *
 * JANGAN menambahkan komponen yang memang BERBEDA antar-platform ke sini:
 * `DatabaseBackupCard` memakai dialog Storage Access Framework khusus Android,
 * `Modal`, `FeedbackBanner`, dan `StatusBadge` punya kontrak props sendiri,
 * dan `BrandLogo` memakai ukuran bawaan yang berbeda. Menyalinnya akan
 * mematahkan salah satu build.
 */
const filesToCopy = [
  "lib/db.ts",
  "lib/db-schema.ts",
  "lib/db-migrations.ts",
  "components/AutoAlfaRunner.tsx",
  "components/AutoWaSenderRunner.tsx",
  "components/AutoTelegramRunner.tsx",
  "components/AutoSlipEmailRunner.tsx",
  "components/AutoPemberitahuanRunner.tsx",
  "components/AutoSyncRunner.tsx",
  // Audit keamanan Fase 1b: daftar perangkat dan sakelar cabut (T-18).
  "components/PerangkatTerdaftarCard.tsx",
  // Pairing perangkat baru terenkripsi (`KOSP2`/`KOSP1`) + layar menunggu persetujuan.
  "components/DevicePairingPanel.tsx",
  // Reset koneksi darurat pra-login khusus Superadmin (saat server lama mati permanen).
  "components/EmergencyResetPanel.tsx",
  // Layar pemulihan saat kunci OS Keychain/Android Keystore hilang/korup (Fase 4).
  "components/DbKeyRecoveryPanel.tsx",
  // Penjaga integritas perangkat (anti-repackaging/Frida) & banner root (K-9).
  "components/DeviceSecurityNotice.tsx",
  // Banner migrasi 1-klik dari 2-tier lama ke Server Aplikasi 3-Tier (KOSP2).
  "components/settings/MigrasiServerAmanBanner.tsx",
  // Form 1-langkah pasang/ganti Server Aplikasi 3-Tier (KOSP2) dari Pengaturan Superadmin.
  "components/settings/PasangServerKosp2Form.tsx",
  // Bel sekolah per perangkat (v60): runner di shell dan panel pengaturannya.
  "components/BelSekolahRunner.tsx",
  "components/BelPerangkatPanel.tsx",
  "components/LivenessCapture.tsx",
  "components/GantiPasswordForm.tsx",
  "components/profil/ProfilSayaWorkspace.tsx",
  // Konfirmasi sebelum menyimpan formulir, dipasang di kedua shell.
  "components/KonfirmasiSimpan.tsx",
  // Nol di depan input angka ("0300" → "300"), dipasang di kedua shell.
  "components/NolDepanAngka.tsx",
  "components/NolDepanAngka.test.ts",
  // Dropdown berpencarian untuk daftar panjang.
  "components/ui/PilihCari.tsx",
  "components/ui/Sakelar.tsx",
  // Baris tab navy + emas; dipakai Inventaris, Keuangan, Tagihan, Libur Massal.
  "components/ui/TabBar.tsx",
  "components/ui/TooltipCepat.tsx",
  // Daftar dan kelompok menu sidebar, dipakai ulang halaman Menu Mobile.
  // Ikonnya wajib ada di `Icon` Mobile (komponen itu tidak ikut disalin).
  "components/navigation-items.ts",
  // UI inventaris: satu komponen untuk ketiga build. Hanya bergantung pada
  // kontrak `Modal` yang sama dan gateway tersinkron; pesan sukses/galat ditulis
  // di dalamnya karena `FeedbackBanner` kedua workspace berbeda props.
  // Ekspor laporan kehadiran per orang × tanggal dari dasbor.
  "components/dashboard/EksporLaporanKehadiran.tsx",
  "components/dashboard/laporanKehadiranExcel.ts",
  // Hari kerja shift dan hari libur massal (v50).
  "components/shift/PilihHariKerja.tsx",
  "components/holiday/LiburMassalDialog.tsx",
  "components/holiday/HariKhususPanel.tsx",
  // Kalender, Agenda Kegiatan & Radar Terpadu (v94).
  "components/kalender/RadarBellButton.tsx",
  "components/kalender/KalenderWorkspace.tsx",
  "components/kalender/RadarNotificationRunner.tsx",
  "components/settings/PengaturanRadarCard.tsx",
  "components/inventory/InventarisWorkspace.tsx",
  "components/inventory/PanelPemantauan.tsx",
  "components/inventory/gaya.ts",
  "components/inventory/beritaAcara.ts",
  "components/PrivacyPolicyView.tsx",
  // Pembantu cetak A4 (HRIS Fase 3b), dipakai `beritaAcara.ts` di atas.
  "components/cetak-a4.ts",
  "components/inventory/ekspor.ts",
  // Dialog ekspor Excel berkolom pilihan, misalnya lembar validasi stok.
  "components/inventory/DialogEkspor.tsx",
  // Pemindai label (kamera + pemindai USB) dan dialog cetak label QR.
  "components/inventory/LabelQr.tsx",
  // Registri aset per unit: daftarkan unit dan ubah nomor seri.
  "components/inventory/UnitAset.tsx",
  // Kolom tambahan barang (v53): tambah, ganti nama, nonaktifkan.
  "components/inventory/KolomTambahan.tsx",
  // Servis aset (v63): tab Servis, rincian barang, dan dialognya.
  "components/inventory/Servis.tsx",
  // Pengajuan pembelian (v64): tab Pengajuan dan bagian persetujuan di Keuangan.
  "components/inventory/Pengajuan.tsx",
  // Pembelian cicilan (v65): isian syarat di pengajuan dan tab Cicilan.
  "components/inventory/SyaratCicilan.tsx",
  // Pembukuan (K1): satu UI untuk kedua build, bergantung pada `Modal` dan
  // gaya `components/inventory/gaya.ts` yang juga disalin.
  "components/keuangan/KeuanganWorkspace.tsx",
  // Kasbon (K2) dan pemilih akun kas/bank yang dipakai juga halaman payroll.
  "components/keuangan/KasbonWorkspace.tsx",
  // Rapel gaji (v51): satu UI untuk Web/Desktop dan Mobile.
  "components/payroll/PayrollNavTabs.tsx",
  "components/payroll/RapelWorkspace.tsx",
  // Tinjauan sesi mengajar di luar jadwal & berkas transfer gaji bank (A2-63).
  "components/payroll/SesiLuarJadwalPanel.tsx",
  "components/payroll/DialogBerkasTransfer.tsx",
  // Konstanta PPh 21 dan catatan batas JP (v67), identik di kedua build.
  "components/payroll/KonstantaPajak.tsx",
  // HRIS Fase 1a: pilihan bagian, jabatan, dan atasan di form Karyawan dan Guru.
  "components/personnel/IsianOrganisasi.tsx",
  // HRIS Fase 2c: Jam Kosong guru piket, satu UI untuk kedua build (Q-50).
  "components/kepegawaian/JamKosongWorkspace.tsx",
  "components/keuangan/PilihAkunBayar.tsx",
  // Tab Cicilan di Keuangan (v65).
  "components/keuangan/CicilanWorkspace.tsx",
  // Tagihan siswa (K3a).
  "components/keuangan/TagihanWorkspace.tsx",
  // Pembayaran dan kuitansi (K3b): tab Bayar, Kuitansi, Tinjauan, Seri, dan
  // cetak/teks WhatsApp kuitansi.
  "components/keuangan/PembayaranPanel.tsx",
  "components/keuangan/kuitansi.ts",
  // Laporan keuangan ISAK 35 dan ekspor Excel/PDF (K4a).
  "components/keuangan/LaporanKeuangan.tsx",
  "components/keuangan/eksporKeuangan.ts",
  // Rekap tagihan per rombel dan penerimaan per bulan (lanjutan K4).
  "components/keuangan/RekapTagihan.tsx",
  // Tutup buku / kunci periode (v45).
  "components/keuangan/TutupBukuPanel.tsx",
  // Jurnal pengadaan dan hibah inventaris (v62), tab "Dari Inventaris".
  "components/keuangan/JurnalInventaris.tsx",
  // Nilai akhir (N2a): tab Pengaturan Nilai dan Rekap Nilai Akhir.
  "components/nilai/aturanNavigasiNilai.ts",
  "components/nilai/NavigasiNilai.tsx",
  "components/nilai/AksiBarisPenilaian.tsx",
  "components/nilai/PengaturanNilai.tsx",
  "components/nilai/MasterTpWorkspace.tsx",
  "components/nilai/FormatifTpPanel.tsx",
  "components/nilai/DeskripsiCapaianPanel.tsx",
  "components/nilai/KokurikulerWorkspace.tsx",
  "components/nilai/NonIntrakurikulerWorkspace.tsx",
  "components/nilai/RekapWaliWorkspace.tsx",
  "components/nilai/JembatanEraporWorkspace.tsx",
  "components/nilai/RekapNilai.tsx",
  // Ekspor format e-Rapor (N3).
  "components/nilai/EksporErapor.tsx",
  "components/nilai/PilihKelasRombelDropdown.tsx",
  "components/nilai/rekapPdf.ts",
  // UI Buku Kunjungan UKS, termasuk pemberitahuan offline dan "sinkronisasi
  // terakhir"; bergantung pada `Modal` dan gaya inventaris yang ikut tersalin.
  "components/uks/UksWorkspace.tsx",
  // Pendaftaran wajah (verifikasi 1:1): bergantung pada `Modal`, gaya
  // inventaris, dan gateway tersinkron saja.
  "components/wajah/WajahWorkspace.tsx",
  // Editor koleksi berulang CMS landing. Tidak punya perilaku khusus platform
  // dan bentuk datanya adalah kontrak dengan situs publik, jadi ia disalin
  // apa adanya alih-alih diduplikasi - dua salinan akan saling menyimpang
  // persis di tempat yang paling mahal, yaitu nama field JSON-nya.
  "components/content/CollectionRepeater.tsx",
  "components/content/HeroImageUploader.tsx",
  "components/content/GambarKontenInput.tsx",
  "components/content/FotoJurusanEditor.tsx",
  "components/content/PemilihUnitKonten.tsx",
  "components/pmb/DataDapodikPmb.tsx",
  // Data DAPODIK per siswa di halaman Siswa (v57): modal isian, lencana, ekspor.
  "components/siswa/DapodikSiswa.tsx",
  // Lihat, unggah/ganti, dan hapus berkas pendaftar dan siswa (v59).
  "components/berkas/KelolaBerkas.tsx",
  // Blok pembayaran biaya pendaftaran PMB (v52), identik di kedua panel.
  "components/pmb/PembayaranPmb.tsx",
  // Foto personil di daftar dan Detail. Hanya bergantung pada kontrak `Modal`
  // yang sama di kedua workspace (`isOpen`/`onClose`/`title`/`titleId`) dan
  // pada gateway foto yang ikut tersinkron, jadi tidak ada perilaku khusus
  // platform yang bisa patah.
  "components/personnel/PersonnelAvatar.tsx",
  "components/personnel/PersonnelPhotoDialog.tsx",
  "components/personnel/PersonnelPortrait.tsx",
  "components/personnel/ChipFilterAktif.tsx",
  // UI lisensi. Satu gateway, satu aturan: layar aktivasi yang berbeda antara
  // Desktop dan Mobile hanya akan menerima teks lisensi dengan cara berbeda.
  // Hanya bergantung pada kontrak `Modal` yang sama dan `AuthContext` tersinkron.
  "components/license/LicenseActivationPanel.tsx",
  "components/license/LicenseBootstrapField.tsx",
  "components/license/LicenseCard.tsx",
  "components/license/LicenseNotice.tsx",
  // Penyunting teks pesan WhatsApp. Aturan isian dan teks bawaannya hidup di
  // `lib/validations` yang tersinkron; dialog yang berbeda antar build akan
  // menampilkan pratinjau yang tidak sama dengan pesan yang benar terkirim.
  "components/notifikasi-wa/WaTemplateDialog.tsx",
  // Pemilih personil halaman Operasional: cari, pilih banyak, pilih sekelas.
  // Hanya bergantung pada gateway tersinkron.
  "components/operational/PilihPersonil.tsx",
  "components/operational/aturanPilihPersonil.ts",
  // Bilah "Ubah massal" halaman Karyawan, Guru, dan Siswa.
  "components/personnel/UbahMassal.tsx",
  "components/personnel/aturanUbahMassal.ts",
  // Generator rombel massal 3 kolom (Kelas | Jurusan/Kode | Akhiran), identik di kedua build.
  "components/akademik/RombelMassalFields.tsx",
  // Daftar centang multi-rombel per tingkat (Penugasan Guru & Penilaian Baru).
  "components/akademik/PilihRombelBanyak.tsx",
  // Dropdown multi-pilih mata pelajaran untuk Penugasan Guru Cepat.
  "components/akademik/PilihMapelDropdown.tsx",
  // Dasbor Eksekutif (/dasbor-eksekutif): mesin grafik SVG zero-dep & workspace.
  "components/analytics/chart-layout.ts",
  "components/analytics/chart-layout.test.ts",
  "components/analytics/ChartCardShell.tsx",
  "components/analytics/TimeSeriesChart.tsx",
  "components/analytics/CategoryChart.tsx",
  "components/analytics/CalendarHeatmap.tsx",
  "components/analytics/MiniSparkline.tsx",
  "components/analytics/ExecutiveAnalyticsView.tsx",
];

for (const file of filesToCopy) {
  const src = join(desktopSrc, file);
  const dest = join(mobileSrc, file);
  if (existsSync(src)) {
    cpSync(src, dest);
    console.log(`Copied ${file} to mobile`);
  }
}

const dirsToCopy = [
  "lib/attendance",
  "lib/auth",
  "lib/client",
  "lib/constants",
  "lib/context",
  "lib/contracts",
  "lib/gateways",
  "lib/hooks",
  // Bentuk data lisensi: tipe murni, dipakai gateway di kedua workspace.
  "lib/license",
  // Konfigurasi pengirim email sistem dan mesin liveness "Lupa Password":
  // keduanya murni logika lintas platform dan WAJIB identik di kedua workspace
  // karena Web menghitung ulang vonis liveness dengan modul yang sama.
  "lib/mail",
  "lib/operators",
  "lib/rapor",
  "lib/rbac",
  "lib/runtime",
  "lib/security",
  "lib/server",
  "lib/services",
  "lib/utils",
  "lib/validations",
  "types",
];

/**
 * Berkas yang HANYA ada di Mobile padahal berada di dalam direktori yang ikut
 * disinkronkan.
 *
 * `cpSync` menyalin per nama dan tidak pernah menghapus, sehingga berkas ini
 * selamat setiap kali sinkronisasi berjalan — sampai suatu hari `web-desktop`
 * membuat berkas dengan nama yang sama. Saat itu terjadi, versi Mobile-nya
 * tertimpa TANPA SUARA, dan ke-43 titik impor di halaman Mobile mulai memanggil
 * implementasi milik platform lain.
 *
 * Daftar ini mengubah penimpaan senyap itu menjadi kegagalan lantang. Ia BUKAN
 * daftar pengecualian: tidak ada yang dilewati atau disembunyikan — setiap
 * nama di sini justru diperiksa lebih keras daripada berkas lainnya.
 */
const MOBILE_ONLY_IN_SYNCED_DIRS = [
  "lib/client/audio.ts",
  "lib/client/haptics.ts",
  "lib/client/share.ts",
  "lib/client/wakelock.ts",
];

const bentrok = MOBILE_ONLY_IN_SYNCED_DIRS.filter((file) =>
  existsSync(join(desktopSrc, file)),
);
if (bentrok.length > 0) {
  console.error(
    "\nSinkronisasi DIBATALKAN: web-desktop kini memiliki berkas yang selama ini\n" +
      "hanya ada di Mobile. Menyalinnya akan menimpa implementasi Mobile tanpa\n" +
      "suara dan mematahkan halaman yang mengimpornya:\n" +
      bentrok.map((file) => `  • ${file}`).join("\n") +
      "\n\nPindahkan versi Mobile-nya ke luar direktori tersinkronisasi lebih dulu,\n" +
      "lalu hapus namanya dari MOBILE_ONLY_IN_SYNCED_DIRS.\n",
  );
  process.exit(1);
}

for (const dir of dirsToCopy) {
  const src = join(desktopSrc, dir);
  const dest = join(mobileSrc, dir);
  if (existsSync(src)) {
    mkdirSync(dest, { recursive: true });
    cpSync(src, dest, { recursive: true });
    console.log(`Copied ${dir} to mobile`);
  }
}
