mod administration;
pub mod commands;
pub mod config;
pub mod db_key;
pub mod models;
mod operational;
mod payroll_seed;
mod scanner;
pub mod secrets;
pub mod sql_backend;
pub mod storage;
pub mod sync;
pub mod sync_client;
pub mod tls_pinning;
mod time_policy;
pub mod turso;

pub mod academic;
pub mod academic_transition;
pub mod anti_tamper;
// Akuntansi (K1): SALINAN `desktop/accounting.rs` oleh sync-rust-modules.ts.
pub mod accounting;
// Kalender & Radar (v94): SALINAN `desktop/agenda_radar.rs` oleh sync-rust-modules.ts.
pub mod agenda_radar;
pub mod attendance_dashboard;
pub mod executive_analytics;
pub mod attendance_ledger;
// Tagihan siswa (K3a): SALINAN `desktop/billing.rs` oleh sync-rust-modules.ts.
pub mod billing;
pub mod tutup_buku;
pub mod class_attendance;
pub mod face_match;
pub mod grades;
pub mod hari_kerja;
pub mod hari_khusus;
// Rekap beban mengajar (HRIS Fase 3a): SALINAN `desktop/hr_beban.rs`.
pub mod hr_beban;
// SP dan pegawai keluar (HRIS Fase 4): SALINAN `desktop/hr_keluar.rs`.
pub mod hr_keluar;
pub mod hr_kinerja;
// Pelatihan (HRIS Fase 7b): SALINAN `desktop/hr_pelatihan.rs`.
pub mod hr_pelatihan;
// Pengajuan cuti/izin (HRIS Fase 2): SALINAN `desktop/hr_pengajuan.rs`.
pub mod hr_pengajuan;
// Pengingat kepegawaian (HRIS Fase 6): SALINAN `desktop/hr_pengingat.rs`.
pub mod hr_pengingat;
// Rekrutmen (HRIS Fase 7a): SALINAN `desktop/hr_rekrutmen.rs`.
pub mod hr_rekrutmen;
// Reimbursement (HRIS Fase 8): SALINAN `desktop/hr_reimburse.rs`.
pub mod hr_reimburse;
pub mod hris;
pub mod hris_cloud;
// Inventaris: SALINAN `desktop/inventory.rs` oleh sync-rust-modules.ts.
pub mod inventory;
// Pembelian cicilan: SALINAN `desktop/cicilan.rs`.
pub mod cicilan;
// Pengajuan pembelian: SALINAN `desktop/inventory_pengajuan.rs`.
pub mod inventory_pengajuan;
// Pengamanan akun jebakan (Canary) & log kejadian (v95): SALINAN `desktop/keamanan_canary.rs`.
pub mod keamanan_canary;
pub mod konten_gambar;
// Lisensi offline Ed25519: SALINAN `desktop/license.rs` oleh sync-rust-modules.ts.
pub mod license;
pub mod pairing;
pub mod perangkat;
// Kasbon karyawan (K2): SALINAN `desktop/loan.rs` oleh sync-rust-modules.ts.
pub mod loan;
pub mod intrakurikuler;
pub mod kokurikuler;
pub mod master_tp;
pub mod nilai_akhir;
pub mod non_intrakurikuler;
pub mod erapor_profile;
pub mod rapor_beku;
pub mod rapor_preflight;
pub mod payroll;
pub mod pmb_bayar;
pub mod siswa_dapodik;
// Kredensial ujian siswa (v81): SALINAN `desktop/siswa_kredensial.rs`.
pub mod siswa_kredensial;
pub mod berkas_sekolah;
// Administrasi payroll: SALINAN `desktop/payroll/*` oleh sync-rust-modules.ts.
pub mod payroll_admin;
// Kirim slip gaji ke email karyawan (v80): SALINAN `desktop/payroll_slip_email.rs`.
pub mod payroll_slip_email;
pub mod portability;
pub mod profil_saya;
// Rapel gaji (v51): SALINAN `desktop/rapel.rs` oleh sync-rust-modules.ts.
pub mod rapel;
pub mod share;
pub mod teaching_journal;
// Berkas transfer gaji (HRIS Fase 8a): SALINAN `desktop/transfer.rs`.
pub mod transfer;
// Rekap PPh 21/BPJS/A1 (HRIS Fase 8b): SALINAN `desktop/lapor_pajak.rs`.
pub mod lapor_pajak;
// Notifikasi grup Telegram (v66): SALINAN `desktop/telegram.rs` oleh sync-rust-modules.ts.
pub mod telegram;
// Buku Kunjungan UKS: SALINAN `desktop/uks.rs` oleh sync-rust-modules.ts.
pub mod uks;
pub mod wa_notification;
pub mod wa_sender;
pub mod wa_review;
pub use config::MobileState;
