# Klaster 2 — Payroll Engine, PPh 21/BPJS, Pelaporan Pajak, Rapel, Transfer & Slip Email

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/06-payroll-and-system-hardening.md`
  - `.agents/skills/absensi-sppg-rules/references/14-keuangan-nilai-inventaris.md`
  - `.agents/skills/absensi-sppg-rules/references/17-gaji-unit-telegram-pajak.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** `T-35` ("Slip saya" Mobile memakai `payroll.view` — usulan izin sempit di luar audit).
  - **Diperbaiki (cek regresi saja):** `T-32`, `T-36` (laporan sesi luar jadwal, hari libur & tanpa scan masuk di halaman Payroll), `T-44` (netralisasi formula CSV; ekspor transfer bank sengaja tidak dinetralkan).

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (10):** `payroll/page.tsx`, `payroll/config/page.tsx`, `payroll/config/{bpjs-rules,jp-rates,overtime-rules,tax-rules}/page.tsx`, `payroll/pelaporan/page.tsx`, `payroll/rapel/page.tsx`, `payroll/runs/page.tsx`, `payroll/runs/detail/{page.tsx,RunDetailClient.tsx}`.
- **Halaman `mobile/src/app/` (10):** `payroll/page.tsx`, `payroll/config/{page,bpjs-rules/page,jp-rates/page,overtime-rules/page,tax-rules/page}.tsx`, `payroll/rapel/page.tsx`, `payroll/runs/page.tsx`, `payroll/runs/detail/{page.tsx,RunDetailClient.tsx}`, `payroll/slip/[id]/{page.tsx,SlipDetailClient.tsx}` *(catatan: `payroll/pelaporan` belum ada di Mobile)*.
- **Komponen UI:** `web-desktop/src/components/payroll/*`, `mobile/src/components/payroll/*`, `{web-desktop,mobile}/src/components/AutoSlipEmailRunner.tsx`, `web-desktop/src/components/settings/SlipEmailSettingsCard.tsx`.
- **Gateway (`web-desktop/src/lib/gateways/`, 4):** `payroll.ts`, `payroll-rapel.ts`, `payroll-slip-email.ts`, `sesi-luar-jadwal.ts`.
- **Service, Validasi & Client (`web-desktop/src/lib/`):**
  - Service (6): `services/{payroll-calculator,payroll-recap,payroll-rapel,payroll-slip-email,lapor-pajak,transfer}.ts`.
  - Validasi & data bawaan: `validations/{payroll-policy,payroll-rapel,payroll-slip-email,pajak,lapor-pajak,transfer,hari-kerja}.ts`, `validations/{tarif-payroll-bawaan,pajak-bawaan,bank-bawaan}.json`, `validations/{pajak,lapor-pajak,transfer,slip-email}.vektor.json`.
  - Ekspor & tipe: `client/{lapor-pajak-excel,transfer-excel}.ts`, `types/payroll-rapel.ts`.
- **Route API (`web-desktop/src/app/api/payroll/`, 33):**
  - Konfigurasi (10): `config/{bpjs,components,jp-rates,overtime,pajak-status,pajak-status/query,salary,salary/bulk,tax,teacher-overtime}/route.ts`.
  - Run, Rekap & Audit JP (3): `runs/route.ts`, `recap/route.ts`, `sesi-luar-jadwal/query/route.ts`.
  - Rapel (4): `rapel/{cancel,detect,query,save}/route.ts`.
  - Pelaporan Pajak (5): `reports/{a1/query,bpjs/query,pph/query,setting/query,setting/save}/route.ts`.
  - Slip Email (6): `slip-email/{cancel,drain,enqueue,settings/query,settings/save,status/query}/route.ts`.
  - Transfer Bank (5): `transfer/{banks/query,export,preview,settings/query,settings/save}/route.ts`.
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `payroll/{mod,models,engine,pajak,commands}.rs` (salinan Mobile: `mobile/payroll_admin/*`), `payroll_seed.rs`, `payroll_slip_email.rs`, `lapor_pajak.rs`, `rapel.rs`, `transfer.rs`, `hari_kerja.rs`; **khusus Mobile:** `mobile/src-tauri/src/mobile/payroll.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Divergensi hitung gaji & pajak TS ↔ Rust:** perbedaan pembulatan, TER/progresif PPh 21, potongan BPJS, tunjangan/potongan komponen, lembur bertingkat, atau hitungan `hari_kerja` antara `payroll-calculator.ts` (Web) dan `payroll/engine.rs` + `payroll/pajak.rs` (Desktop/Mobile); risiko penggunaan float alih-alih `INTEGER` / `rust_decimal`.
2. **Transisi status & pemisahan tugas payroll run:** `draft` → `reviewed` → `approved` → `paid`/`void` bisa dilompati, diubah setelah dikunci, atau disetujui/dibayar oleh pembuat run sendiri; perubahan `tax_rules`/`bpjs_rules`/`salary_configs` secara retroaktif mengubah histori run lama jika snapshot tidak terkunci.
3. **Sambungan lintas modul (Absensi, KBM, Kasbon, HRIS, Akuntansi):**
   - Honor JP guru (`jp-rates`, `sesi-luar-jadwal`) menghitung sesi tanpa scan masuk / hari libur / guru tidak terjadwal;
   - Rekap pegawai keluar (`payroll-recap-keluar`) & pengajuan cuti/izin (`hr_pengajuan`) tidak selaras prorata;
   - Potongan cicilan kasbon (`loan`) atau reimburse (`hr_reimburse`) terpotong ganda saat run dibatalkan/dihitung ulang;
   - Rapel (`payroll_rapel`) terhitung ganda di run berikutnya atau gagal dibatalkan setelah terbayar.
4. **Fitur baru Slip Gaji Email (`payroll_slip_email`, belum di-commit):** celah kebocoran slip ke email salah, *race condition* `AutoSlipEmailRunner` multi-tab/multi-perangkat mengirim email ganda, injeksi header/HTML pada subjek/isi email, tidak menghormati status run (mengirim slip `draft`), dan kebocoran kredensial/error SMTP.
5. **Transfer bank & Pelaporan Pajak (`1721-A1`, PPh, BPJS):** manipulasi rekening/nominal saat preview vs export, CSV/Excel format korup atau formula injection pada laporan pajak (`lapor-pajak-excel.ts`), dan ketiadaan halaman `payroll/pelaporan` di Mobile.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Cek pemisahan izin `payroll.view`, `payroll.config.manage`, `payroll.run.create`, transisi status (`PATCH /api/payroll/runs` vs `desktop_transition_payroll_status`), rapel, transfer bank, laporan pajak, dan 6 endpoint `slip-email`.
  - Periksa IDOR pada `payroll/runs/detail`, `mobile_get_payroll_slip_detail`, dan pengiriman `slip-email` (pastikan penerima sesuai karyawan di run dan run sudah berstatus layak kirim).
  - Cek audit trail (`payroll_audit_logs` + `jejak_mutasi`) pada setiap perubahan konfigurasi, status run, dan pembatalan rapel.
- **Bug Logika & Edge Case:**
  - Bandingkan rumus PPh 21 (TER bulanan + masa pajak Desember/1721-A1), BPJS (batas upah maks/min), lembur, JP guru, prorata masuk/keluar tengah bulan, dan rapel antara TS dan Rust memakai vektor uji.
  - Uji kasus batas: gaji 0, potongan > bruto (netto negatif), multi-unit sekolah, pembatalan run yang sudah punya potongan kasbon/rapel, dan pengiriman slip email ke karyawan tanpa email valid.
- **Integritas Sync & Lintas Platform:**
  - Cek seluruh tabel payroll (8 tabel snapshot + tabel rapel/transfer/slip-email/pajak) apakah sudah masuk skema 4 lapis, outbox atomik, dan `CANONICAL_SYNC_ROUTES` (serta apakah `payroll_slip_email` cloud-only atau ikut snapshot/outbox).
  - Cek paritas `web-desktop/src-tauri/src/desktop/payroll/*` ↔ `mobile/src-tauri/src/mobile/payroll_admin/*` dan parameter `camelCase` IPC Tauri.
- **Kelengkapan & Konsistensi Fitur:**
  - Cek perilaku UI & pesan galat di Web, Desktop, dan Mobile (`RunDetailClient`, `PanelSlipEmailRun`, `SlipEmailSettingsCard`, `payroll/rapel`, `payroll/pelaporan`), termasuk status ketiadaan `payroll/pelaporan` di Mobile.

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Konfigurasi server SMTP (`mail-store.ts` / `settings/mail`, dicakup Klaster 8 kecuali kontrak panggilannya dari `payroll_slip_email`), alur CRUD kasbon (Klaster 3), dan pencatatan presensi kelas (Klaster 5).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-35`.
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + vektor kembar + `sync:mobile` + `bun run check`, dan status Klaster 2 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
