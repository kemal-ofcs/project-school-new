# Klaster 4 — HRIS & Kepegawaian (Organisasi, Rekrutmen, Pengajuan, Reimburse, Kinerja, Pelatihan, Keluar)

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/18-hris-kepegawaian.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** *(tidak ada keputusan `Diterima` khusus domain HRIS)*.
  - **Diperbaiki (cek regresi saja):** `T-19`, `T-50` (kerahasiaan data pribadi HRIS pada ekspor/izin), `T-21` (`jejak_mutasi`), pola pemisahan tugas `T-33`/`T-39` (cek penerapannya di alur persetujuan & pembatalan HRIS).
  - **Terkait T-11 (Klaster 0):** 11 baris konstanta izin pada `hr-pengajuan.ts` & `hris.ts` di `inventaris.md`.

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (2):** `kepegawaian/page.tsx`, `pengajuan/page.tsx`.
- **Halaman `mobile/src/app/` (0):** *(belum ada halaman `kepegawaian` maupun `pengajuan` di `mobile/src/app/`; cek komponen `mobile/src/components/kepegawaian/*` dan navigasi mobile agar tidak ada tautan mati atau kode yatim)*.
- **Komponen UI:** `web-desktop/src/components/kepegawaian/*`, `mobile/src/components/kepegawaian/*`.
- **Gateway (`web-desktop/src/lib/gateways/`, 2):** `hris.ts`, `hr-pengajuan.ts`.
- **Service & Validasi (`web-desktop/src/lib/`):**
  - Service (9): `services/{hris,hr-pengajuan,hr-reimburse,hr-rekrutmen,hr-beban,hr-kinerja,hr-pelatihan,hr-keluar,hr-pengingat}.ts` (+ tes sambungan `hr-pengajuan-absensi.test.ts`, `hr-pengajuan-jp.test.ts`).
  - Validasi & data bawaan: `validations/{hris,hr-pengajuan,hr-reimburse,hr-rekrutmen,hr-beban,hr-kinerja,hr-pelatihan,hr-keluar,hr-pengingat}.ts`, `validations/{hr-jenis-bawaan,hr-keluar-alasan-bawaan,hr-kinerja-template-bawaan,hr-surat-bawaan}.json`, `validations/{hris,hr-pengajuan,hr-reimburse,hr-rekrutmen,hr-beban,hr-kinerja,hr-pelatihan,hr-keluar,hr-pengingat,hr-surat}.vektor.json`.
- **Route API (`web-desktop/src/app/api/`, 81):**
  - `kepegawaian/` (68): `attention/query`, `certification`, `contracts/{route,query,cancel}`, `documents/{route,query,file,file/query}`, `document-types`, `duties/{route,query,cancel}`, `duty-type`, `education`, `letters/{query,settings}`, `master/delete`, `offboarding/{apply,cancel,detail,query,reasons,save}`, `org/query`, `performance/{decide,detail,query,save,settings,templates,template-save}`, `position`, `profile/{finance,personal,query}`, `ptk/query`, `recruitment/{applicants/delete,applicants/file,applicants/file/query,applicants/hire,applicants/query,applicants/save,applicants/stage,cleanup,vacancies/query,vacancies/save}`, `reimburse/{decide,file,file/query,pay,pay/cancel,query,save,types/query,types/save}`, `section/{route,merge}`, `settings`, `teaching-load/query`, `training/{certificate,certificate/file/query,participants,query,save}`, `warnings/{query,revoke,save}` (masing-masing `/route.ts`).
  - `pengajuan/` (13): `{decide,file,file/query,files/query,query,save,types}`, `jp/{mine/query,query,substitute}`, `leave/{adjust,query,settings}` (masing-masing `/route.ts`).
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `hris.rs`, `hris_cloud.rs`, `hr_pengajuan.rs`, `hr_reimburse.rs`, `hr_rekrutmen.rs`, `hr_beban.rs`, `hr_kinerja.rs`, `hr_pelatihan.rs`, `hr_keluar.rs`, `hr_pengingat.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Pemisahan tugas & IDOR data rahasia HRIS:** pemohon menyetujui pengajuan cuti/izin, reimburse, penilaian kinerja (`performance/decide`), atau offboarding miliknya sendiri; operator berizin sempit (`hr.request.view` / `hr.request.submit`) membaca profil personal/finansial (`profile/personal`, `profile/finance`), surat peringatan, lampiran pelamar/reimburse, atau dokumen pegawai lain.
2. **Kebocoran & validasi berkas lampiran (`hris_cloud.rs`):** lampiran dokumen HR, berkas pelamar, bukti reimburse, sertifikat pelatihan, dan lampiran pengajuan disimpan cloud-only / on-demand; cek batas ukuran, whitelist MIME, penghapusan lampiran yatim (`recruitment/cleanup`), serta pencegahan *outbox jam* atau kegagalan sinkronisasi saat offline.
3. **Sambungan ke Absensi, Jadwal/JP, Payroll & Akuntansi:**
   - Pengajuan cuti/izin disetujui (`pengajuan/decide`) & penunjukan guru pengganti (`pengajuan/jp/substitute`) gagal merefleksikan status izin di absensi/presensi kelas atau saldo cuti terpotong ganda/negatif;
   - Reimburse dibayar & dibatalkan (`reimburse/pay`, `reimburse/pay/cancel`) meninggalkan ketidaksinkronan dengan jurnal akuntansi (Klaster 3) atau payroll;
   - `recruitment/applicants/hire` (baru disentuh di `hr_rekrutmen.rs` uncommitted!) gagal membuat `token_absensi` + `qr_code = "{id}|{token}"` pada `master_data` atau gagal mengisi relasi profil;
   - `offboarding/apply` gagal menonaktifkan `master_data.status_aktif = 'Nonaktif'` secara atomik (risiko *zombie resurrection*) atau tidak mencabut akses operator terkait.
4. **Celah *merge* & *delete* organisasi:** `section/merge` atau `master/delete` memutus referensi FK di kontrak, jabatan, beban kerja, atau data pegawai aktif; pembatalan kontrak/tugas/peringatan tidak konsisten statusnya antara TS dan Rust.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Audit pemisahan izin rahasia (`CONFIDENTIAL` / `SENSITIVE_MUTATION_PERMISSIONS`) untuk seluruh 81 route API dan command Rust (`hr.*`: `org`, `profile`, `request`, `reimburse`, `recruitment`, `performance`, `training`, `offboard`, `warning`, `duty`, `substitute`).
  - Cek aturan *self-approval* / *self-cancel* di `pengajuan/decide`, `reimburse/decide`, `reimburse/pay/cancel`, `performance/decide`, `offboarding/apply` — pastikan identik di TS dan Rust.
  - Verifikasi akses berkas biner (`documents/file`, `recruitment/applicants/file`, `reimburse/file`, `training/certificate`, `pengajuan/file`) memeriksa kepemilikan & batas ukuran/MIME.
- **Bug Logika & Edge Case:**
  - Cek perhitungan saldo cuti (`leave/adjust`, lintas tahun, tanggal mundur/overlap dengan hari libur), beban mengajar (`hr_beban`), nominal reimburse (integer, batas plafon, pembatalan), dan alur status pelamar → `hire` (termasuk QR token).
  - Cek konsistensi seluruh vektor uji (`*.vektor.json`) antara implementasi TS dan Rust pada 10 modul HRIS.
- **Integritas Sync & Lintas Platform:**
  - Cek pemetaan tabel HRIS: mana yang ikut `SNAPSHOT_TABLES` + `SNAPSHOT_SOURCES`, mana yang cloud-only (`hris_cloud.rs`), dan mana yang *selective push* (lampiran) — pastikan tidak ada *half-sync* maupun *outbox jam*.
  - Verifikasi apakah Mobile sengaja belum mengekspos halaman `kepegawaian`/`pengajuan` atau ada menu/tautan di `navigation-items.ts` yang memicu 404 di Mobile.
- **Kelengkapan & Konsistensi Fitur:**
  - Cek alur cetak surat (`letters/query`, `hr-surat-bawaan.json`), pengingat HR (`attention/query`, `hr_pengingat`), dan konsistensi pesan galat Web vs Desktop.

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Kalkulasi gaji/pajak/rapel (Klaster 2), pembukuan umum & tutup buku (Klaster 3), dan pencatatan harian presensi kelas/scanner (Klaster 5, kecuali titik integrasi cuti/pengganti JP).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md).
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 4 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
