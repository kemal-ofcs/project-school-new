# Klaster 6 — Akademik, Kesiswaan, Personil, Nilai/e-Rapor, ID Card, BK & UKS

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/05-business-logic-edge-cases.md`
  - `.agents/skills/absensi-sppg-rules/references/14-keuangan-nilai-inventaris.md`
  - `.agents/skills/absensi-sppg-rules/references/19-aturan-domain-rinci.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** `T-08` & `T-16` (QR token + fitur ganti token kartu), `T-47` (MIME foto personil), `T-49` (zip bomb impor `.xlsx` di peramban operator).
  - **Diperbaiki (cek regresi saja):** `T-17` (snapshot `wali_kredensial.password_hash` dikosongkan), `T-34` (cakupan guru `grades.manage` vs `grades.manage_all`), `T-40` (kunci nilai semester), `T-44` (netralisasi formula CSV).
  - **Terkait T-10/T-11 (Klaster 0):** `desktop_get_id_card_template`, `getJadwalMengajar`, `personnel-photo.ts`, `wali-credential.ts`.

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (9):** `akademik/page.tsx`, `siswa/page.tsx`, `guru/page.tsx`, `karyawan/page.tsx`, `riwayat-identitas-karyawan/page.tsx`, `nilai/page.tsx`, `id-cards/page.tsx`, `bimbingan-konseling/page.tsx`, `uks/page.tsx`.
- **Halaman `mobile/src/app/` (10):** seluruh 9 halaman di atas plus khusus Mobile `personil/page.tsx`.
- **Komponen UI:** `web-desktop/src/components/{akademik,siswa,personnel,nilai,id-cards,uks,berkas}/*`, `mobile/src/components/{akademik,siswa,personnel,karyawan,nilai,uks,berkas}/*`, `{web-desktop,mobile}/src/components/{PersonnelPhotoField.tsx,cetak-a4.ts}`.
- **Gateway (`web-desktop/src/lib/gateways/`, 14):** `academic.ts`, `student.ts`, `siswa-dapodik.ts`, `teacher.ts`, `employee.ts`, `employee-identity-history.ts`, `personnel-photo.ts`, `wali-credential.ts`, `grades.ts`, `id-card.ts`, `id-card-template.ts`, `counseling.ts`, `uks.ts`, `berkas-sekolah.ts`.
- **Service, Pustaka & Validasi (`web-desktop/src/lib/`):**
  - Service (15): `services/academic/{index,personnel,schedule,shared,structure}.ts`, `services/{employee,employee-identity-history,siswa-dapodik,grades,nilai-akhir,idcard,id-card-template,counseling,uks,berkas-sekolah}.ts`.
  - Pustaka & klien: `auth/wali-password.ts`, `constants/academic-levels.ts`, `client/{employee-workbook,personnel-workbook,id-card-renderer,print-layout-store,qr-code,image-optimizer,siapkan-berkas,xlsx}.ts`, `utils/personnel-initials.ts`, `hooks/useStatusFotoPersonil.ts`, `types/{grades,id-card,counseling}.ts`.
  - Validasi: `validations/{personnel,personnel-import,personnel-photo,employee-identity,siswa-dapodik,impor-dapodik,impor-data-diri,nilai-akhir,erapor,kunci-nilai,uks,berkas-sekolah,pilih-cari}.ts`, `validations/{jenis-nilai-bawaan.json,berkas-sekolah.vektor.json,siswa-dapodik.vektor.json}`.
- **Route API (`web-desktop/src/app/api/`, 63):**
  - Struktur akademik & jadwal (15): `academic/{years,units,departments,classes,subjects,assignments}` (`route.ts` + `query/route.ts`), `academic/{schedules,id-cards/backfill,wali-credentials}/route.ts`.
  - Penilaian & e-Rapor (13): `academic/grades/{config,delete,delete-type,erapor,get,query,recap,save,save-school-days,save-type,save-weights,scores,set-lock}/route.ts`.
  - Bimbingan Konseling (7): `academic/counseling/{cases/create,cases/delete,cases/get,cases/query,cases/update,sessions/create,sessions/delete}/route.ts`.
  - Personil, Dapodik, Berkas & Foto (18): `students/{route,query/route,dapodik/clear/route,dapodik/query/route,dapodik/save/route,files/delete/route,files/get/route,files/query/route,files/save/route}.ts`, `teachers/{route,query/route}.ts`, `employees/{route,query/route,identity-history/query/route}.ts`, `personnel/photo/{delete,query,status,upload}/route.ts`.
  - ID Card & UKS (10): `id-cards/{route,query/route,templates/route,templates/query/route}.ts`, `uks/{delete,form-data,medicines,open,query,save}/route.ts`.
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `academic.rs`, `siswa_dapodik.rs`, `grades.rs`, `nilai_akhir.rs`, `uks.rs`, `berkas_sekolah.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Mutasi multi-tabel personil & *zombie resurrection*:** tambah/edit/nonaktifkan siswa/guru/karyawan gagal menjaga atomisitas `master_data` ↔ `siswa_data`/`guru_data`, lupa membuat `token_absensi` + `qr_code = "{id}|{token}"`, atau cloud handler meng-hardcode `status_aktif = 'Aktif'` / membuang `id_shift`/`no_hp`/`lp`.
2. **Keunikan offline & status tunggal idempoten:** penegakan keunikan NIS/NISN/NIP/kode jurusan/mapel harus di lapisan aplikasi (`assert_unique`), bukan `UNIQUE` DB; aktivasi tahun ajaran (`is_aktif = 1`) harus mematikan baris aktif lain secara atomik di cloud (`WHERE id <> ?`).
3. **Nilai, e-Rapor & Kunci Nilai:** celah melewati cakupan guru (`grades.manage` vs `grades.manage_all`) pada `delete`, `save-weights`, `save-school-days`, atau `erapor`; celah mengubah nilai saat semester terkunci (`nilai_semester_terkunci`); perbedaan rumus bobot/pembulatan `nilai_akhir.rs` vs `nilai-akhir.ts` dan ketidakkonsistenan ekspor e-Rapor.
4. **Scoping RBAC & data sensitif siswa/personil:** `desktop_backfill_id_cards` menyentuh seluruh personil (`master_data`) wajib dijaga `employees.manage`; akses kasus BK (`counseling`), catatan medis UKS (`uks`), berkas siswa (`students/files`), dan cetak kredensial wali (`wali-credentials`) rawan IDOR atau bocor lintas unit/peran; stok obat UKS minus saat mutasi bersamaan.
5. **Alur bolak-balik Export → Sunting → Import & Media:** `employee-workbook.ts`, `personnel-workbook.ts`, `impor-dapodik.ts`, `impor-data-diri.ts` rawan korup pada angka nol-depan (NISN/NIK/NO HP), normalisasi kontak di luar `operators/contact.ts`, atau `siswa_foto` (*selective push*, maks 500 KB, whitelist MIME) gagal divalidasi di Rust sehingga memicu *outbox jam*.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Audit seluruh 63 route API & command Rust (`academic.*`, `students.*`, `teachers.*`, `employees.*`, `grades.*`, `counseling.*`, `uks.*`, `id_cards.*`, `wali_credentials`).
  - Cek konsistensi cakupan guru (`NILAI_CAKUPAN_SQL`), kunci nilai semester (`T-40`), proteksi `backfill` (`employees.manage`), dan kerahasiaan data BK, UKS, Dapodik, serta berkas siswa.
  - Verifikasi `wali-credentials` tidak pernah membocorkan hash password ke snapshot (`T-17`) dan reset/cetak password wali sesuai izin `students.reset_wali_password`.
- **Bug Logika & Edge Case:**
  - Uji alur bolak-balik Excel (export → edit → import) untuk siswa, Dapodik, guru, dan karyawan (cek NISN/NIK leading zero, duplikat, normalisasi `+62`, dan baris sebagian gagal).
  - Cek perhitungan `nilai-akhir` (bobot total ≠ 100%, nilai kosong vs 0, remedial, e-Rapor), stok obat UKS, perubahan identitas karyawan (`riwayat-identitas-karyawan`), dan promosi siswa antar rombel/tahun ajaran.
- **Integritas Sync & Lintas Platform:**
  - Cek seluruh tabel akademik/personil/nilai/BK/UKS/ID card pada 4 lapis skema, push selektif `siswa_foto` & berkas siswa (`berkas_sekolah.rs`), validasi MIME/ukuran (500 KB) identik Rust ↔ TS, serta parameter `camelCase` IPC Tauri.
  - Cek cetak ID card (`id-card-renderer.ts`, `print-layout-store.ts`, `@media print`) dan unduh workbook via `saveFileWithPicker` di Desktop, Web, dan Mobile (`personil/page.tsx`).
- **Kelengkapan & Konsistensi Fitur:**
  - Cek keselarasan perilaku & pesan galat di seluruh 9 halaman Web/Desktop vs 10 halaman Mobile (termasuk navigasi `personil/page.tsx` dan filter tidak ter-reset saat `sppg:sync-completed`).

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Presensi kelas & jurnal mengajar (Klaster 5), tagihan siswa (Klaster 3), pendaftaran PMB & portal wali `web-public` (Klaster 8, kecuali titik promosi PMB → siswa & kontrak `wali-credentials`/`wali-nilai`).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-08`/`T-16`/`T-47`/`T-49`.
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 6 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
