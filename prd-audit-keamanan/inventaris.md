# Inventaris titik masuk

Dihasilkan `bun scripts/inventaris-keamanan.ts`. Jangan disunting tangan.
Induk: `../prd-audit-keamanan.md` Fase 0.

## Ringkasan

| Titik masuk | Jumlah | Publik |
|---|---|---|
| Command Desktop terdaftar | 468 | 20 |
| Command Mobile terdaftar | 473 | 20 |
| … di antaranya khusus Mobile | 8 | 0 |
| Handler route `web-desktop` | 405 | 10 |
| Handler route `web-public` | 9 | 8 |
| Fungsi gateway command ↔ route | 241 | — |

Paritas izin: 193 sama, 13 BEDA, 0 BEDA publik, 35 konstanta, 0 tak terpetakan.

## Command publik (Desktop; Mobile menyalinnya)

| Command | Lokasi | Alasan |
|---|---|---|
| `desktop_get_session` | [commands.rs:127](../web-desktop/src-tauri/src/desktop/commands.rs#L127) | layar login menanyakan apakah sudah ada sesi |
| `desktop_get_runtime_status` | [commands.rs:136](../web-desktop/src-tauri/src/desktop/commands.rs#L136) | status runtime dibaca sebelum login |
| `desktop_get_license_status` | [commands.rs:154](../web-desktop/src-tauri/src/desktop/commands.rs#L154) | layar aktivasi lisensi tampil sebelum login |
| `desktop_install_license` | [commands.rs:165](../web-desktop/src-tauri/src/desktop/commands.rs#L165) | aktivasi sebelum ada yang bisa login; mengganti lisensi aktif dicek di license::install |
| `desktop_get_bootstrap_status` | [commands.rs:174](../web-desktop/src-tauri/src/desktop/commands.rs#L174) | layar provisioning Superadmin pertama |
| `desktop_bootstrap_superadmin` | [commands.rs:203](../web-desktop/src-tauri/src/desktop/commands.rs#L203) | provisioning Superadmin pertama, dijaga jendela bootstrap |
| `desktop_check_bootstrap_database` | [commands.rs:370](../web-desktop/src-tauri/src/desktop/commands.rs#L370) | provisioning, dijaga ensure_bootstrap_window_open |
| `desktop_link_bootstrap_database` | [commands.rs:402](../web-desktop/src-tauri/src/desktop/commands.rs#L402) | provisioning, dijaga ensure_bootstrap_window_open |
| `desktop_login` | [commands.rs:463](../web-desktop/src-tauri/src/desktop/commands.rs#L463) | login |
| `desktop_logout` | [commands.rs:708](../web-desktop/src-tauri/src/desktop/commands.rs#L708) | logout tanpa sesi tetap sah dan tidak berbuat apa pun |
| `desktop_password_recovery_with_code` | [commands.rs:763](../web-desktop/src-tauri/src/desktop/commands.rs#L763) | lupa password dengan kode pemulihan, dijaga rate limit login |
| `desktop_password_reset_route` | [commands.rs:793](../web-desktop/src-tauri/src/desktop/commands.rs#L793) | lupa password: jalur penyerahan token |
| `desktop_password_reset_lookup` | [commands.rs:879](../web-desktop/src-tauri/src/desktop/commands.rs#L879) | lupa password: cari akun, dijaga rate limit |
| `desktop_password_reset_confirm` | [commands.rs:891](../web-desktop/src-tauri/src/desktop/commands.rs#L891) | lupa password: konfirmasi identitas |
| `desktop_password_reset_swap_challenge` | [commands.rs:904](../web-desktop/src-tauri/src/desktop/commands.rs#L904) | lupa password: tantangan acak |
| `desktop_password_reset_verify` | [commands.rs:918](../web-desktop/src-tauri/src/desktop/commands.rs#L918) | lupa password: verifikasi foto |
| `desktop_password_reset_inspect` | [commands.rs:940](../web-desktop/src-tauri/src/desktop/commands.rs#L940) | lupa password: periksa token sekali pakai |
| `desktop_password_reset_complete` | [commands.rs:952](../web-desktop/src-tauri/src/desktop/commands.rs#L952) | lupa password: token sekali pakai 30 menit |
| `desktop_get_app_display_name` | [commands.rs:1794](../web-desktop/src-tauri/src/desktop/commands.rs#L1794) | nama aplikasi tampil di layar login |
| `desktop_get_public_branding` | [commands.rs:2160](../web-desktop/src-tauri/src/desktop/commands.rs#L2160) | branding tampil di layar login |

## Handler publik

| Situs | Metode | URL | Asal dicek | Batas laju | Alasan |
|---|---|---|---|---|---|
| web-desktop | POST | [/api/auth/bootstrap](../web-desktop/src/app/api/auth/bootstrap/route.ts#L75) | ya | ya | provisioning Superadmin pertama, dijaga KOS_SETUP_TOKEN |
| web-desktop | POST | [/api/auth/login](../web-desktop/src/app/api/auth/login/route.ts#L49) | ya | ya | login |
| web-desktop | POST | [/api/auth/provisioning-status](../web-desktop/src/app/api/auth/provisioning-status/route.ts#L45) | ya | tidak | layar login menanyakan status provisioning |
| web-desktop | POST | [/api/auth/session](../web-desktop/src/app/api/auth/session/route.ts#L21) | ya | tidak | layar login menanyakan apakah sudah ada sesi |
| web-desktop | DELETE | [/api/auth/session](../web-desktop/src/app/api/auth/session/route.ts#L54) | ya | tidak | logout tanpa sesi tetap sah |
| web-desktop | POST | [/api/license/install](../web-desktop/src/app/api/license/install/route.ts#L43) | ya | tidak | aktivasi saat lisensi belum aktif; mengganti lisensi aktif menuntut Superadmin |
| web-desktop | POST | [/api/license/status](../web-desktop/src/app/api/license/status/route.ts#L40) | ya | tidak | layar aktivasi lisensi tampil sebelum login |
| web-desktop | POST | [/api/password-reset](../web-desktop/src/app/api/password-reset/route.ts#L93) | ya | ya | lupa password, dijaga rate limit |
| web-desktop | POST | [/api/settings/app-name](../web-desktop/src/app/api/settings/app-name/route.ts#L29) | ya | tidak | nama aplikasi tampil di layar login |
| web-desktop | POST | [/api/settings/branding/query](../web-desktop/src/app/api/settings/branding/query/route.ts#L21) | ya | tidak | branding tampil di layar login |
| web-public | GET | [/api/konten/berita/[slug]/gambar](../web-public/src/app/api/konten/berita/[slug]/gambar/route.ts#L22) | **tidak** | tidak | gambar sampul berita situs publik |
| web-public | GET | [/api/konten/gambar/[id]](../web-public/src/app/api/konten/gambar/[id]/route.ts#L15) | **tidak** | tidak | gambar konten situs publik |
| web-public | POST | [/api/pmb/daftar](../web-public/src/app/api/pmb/daftar/route.ts#L40) | ya | ya | formulir PMB publik, dijaga rate limit |
| web-public | POST | [/api/pmb/status/minta-otp](../web-public/src/app/api/pmb/status/minta-otp/route.ts#L38) | ya | ya | OTP cek status PMB, dijaga rate limit |
| web-public | POST | [/api/pmb/status](../web-public/src/app/api/pmb/status/route.ts#L45) | ya | ya | cek status PMB, dijaga rate limit |
| web-public | POST | [/api/wali/keluar](../web-public/src/app/api/wali/keluar/route.ts#L22) | ya | tidak | logout wali tanpa sesi tetap sah |
| web-public | POST | [/api/wali/masuk](../web-public/src/app/api/wali/masuk/route.ts#L30) | ya | ya | login wali, dijaga rate limit |
| web-public | POST | [/api/wali/minta-otp](../web-public/src/app/api/wali/minta-otp/route.ts#L42) | ya | ya | OTP login wali, dijaga rate limit |

## Paritas izin yang perlu dilihat (Fase 3)

Hanya baris yang bukan `sama`. `BEDA` adalah KANDIDAT, bukan temuan: satu handler
yang melayani beberapa aksi (dibedakan isi body) menggabungkan semua izinnya, sehingga
satu aksi terlihat menuntut izin aksi lain. `tak terpetakan` biasanya URL dengan segmen
dinamis. `—` di Izin Rust berarti hanya `require_session` (atau publik).

| Gateway | Command | Route | Izin Rust | Izin TS | Status |
|---|---|---|---|---|---|
| `getJadwalMengajar` (academic.ts) | desktop_get_teaching_schedules | POST /api/academic/schedules | academic.view | academic.manage, academic.view | BEDA |
| `getAutoAlfaSetting` (alfa.ts) | desktop_get_alfa_settings | POST /api/settings/alfa | — | home.view | BEDA |
| `batalkanPenugasanBackup` (backup.ts) | desktop_cancel_backup | DELETE /api/backups | backups.manage | action | konstanta, cek manual |
| `hapusPenugasanBackup` (backup.ts) | desktop_delete_backup | DELETE /api/backups | operational.delete | action | konstanta, cek manual |
| `getLessonPeriods` (class-attendance.ts) | desktop_get_lesson_periods | POST /api/academic/periods | home.view | home.view, settings.manage | BEDA |
| `muatPengajuan` (hr-pengajuan.ts) | desktop_hr_requests | POST /api/pengajuan/query | hr.request.view | hr.request.view | konstanta, cek manual |
| `muatSaldoCuti` (hr-pengajuan.ts) | desktop_hr_leave_balance | POST /api/pengajuan/leave/query | hr.org.manage, hr.request.view | hr.org.manage, hr.request.view | konstanta, cek manual |
| `muatJpTerdampak` (hr-pengajuan.ts) | desktop_hr_affected_jp | POST /api/pengajuan/jp/query | hr.request.view, hr.substitute.manage | hr.request.view, hr.substitute.manage | konstanta, cek manual |
| `muatLampiran` (hr-pengajuan.ts) | desktop_hr_request_files | POST /api/pengajuan/files/query | hr.request.view | hr.request.view | konstanta, cek manual |
| `bukaLampiran` (hr-pengajuan.ts) | desktop_hr_request_file | POST /api/pengajuan/file/query | hr.request.view | hr.request.view | konstanta, cek manual |
| `hapusLampiran` (hr-pengajuan.ts) | desktop_hr_request_file_delete | DELETE /api/pengajuan/file | hr.request.decide, hr.request.decide_major, hr.request.submit | [...IZIN_LAMPIRAN] | konstanta, cek manual |
| `simpanBagian` (hris.ts) | desktop_hr_section_save | POST /api/kepegawaian/section | hr.org.manage | hr.org.manage | konstanta, cek manual |
| `gabungBagian` (hris.ts) | desktop_hr_section_merge | POST /api/kepegawaian/section/merge | hr.org.manage | hr.org.manage | konstanta, cek manual |
| `hapusMasterOrganisasi` (hris.ts) | desktop_hr_master_delete | POST /api/kepegawaian/master/delete | hr.org.manage | hr.org.manage | konstanta, cek manual |
| `simpanJabatan` (hris.ts) | desktop_hr_position_save | POST /api/kepegawaian/position | hr.org.manage | hr.org.manage | konstanta, cek manual |
| `muatSetupSurat` (hris.ts) | desktop_hr_letter_setup | POST /api/kepegawaian/letters/query | hr.duty.manage, hr.offboard.view, hr.performance.finalize, hr.performance.view, hr.warning.view | hr.duty.manage, hr.offboard.view, hr.performance.finalize, hr.performance.view, hr.warning.view | konstanta, cek manual |
| `getIdCardTemplate` (id-card-template.ts) | desktop_get_id_card_template | POST /api/id-cards/templates/query | — | employees.manage | BEDA |
| `getRoleRecords` (master-operator.ts) | desktop_get_roles | POST /api/roles/query | roles.view | roles.manage | BEDA |
| `saveSalaryConfig` (payroll.ts) | desktop_save_salary_config | PUT /api/payroll/config/salary | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deleteSalaryConfig` (payroll.ts) | desktop_delete_salary_config | DELETE /api/payroll/config/salary | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveOvertimeRule` (payroll.ts) | desktop_save_overtime_rule | PUT /api/payroll/config/overtime | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deleteOvertimeRule` (payroll.ts) | desktop_delete_overtime_rule | DELETE /api/payroll/config/overtime | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveOvertimeRules` (payroll.ts) | desktop_save_overtime_rules | PUT /api/payroll/config/overtime | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveJpRate` (payroll.ts) | desktop_save_jp_rate | PUT /api/payroll/config/jp-rates | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deleteJpRate` (payroll.ts) | desktop_delete_jp_rate | DELETE /api/payroll/config/jp-rates | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveTeacherOvertimePolicy` (payroll.ts) | desktop_save_teacher_overtime_policy | PUT /api/payroll/config/teacher-overtime | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `savePayrollComponent` (payroll.ts) | desktop_save_payroll_component | PUT /api/payroll/config/components | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deletePayrollComponent` (payroll.ts) | desktop_delete_payroll_component | DELETE /api/payroll/config/components | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveTaxRule` (payroll.ts) | desktop_save_tax_rule | PUT /api/payroll/config/tax | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deleteTaxRule` (payroll.ts) | desktop_delete_tax_rule | DELETE /api/payroll/config/tax | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveTaxRules` (payroll.ts) | desktop_save_tax_rules | PUT /api/payroll/config/tax | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveBpjsRule` (payroll.ts) | desktop_save_bpjs_rule | PUT /api/payroll/config/bpjs | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `deleteBpjsRule` (payroll.ts) | desktop_delete_bpjs_rule | DELETE /api/payroll/config/bpjs | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `saveBpjsRules` (payroll.ts) | desktop_save_bpjs_rules | PUT /api/payroll/config/bpjs | payroll.config.manage | payroll.config.manage | konstanta, cek manual |
| `createPayrollRun` (payroll.ts) | desktop_create_payroll_run | PUT /api/payroll/runs | payroll.run.create, payroll.view | payroll.run.create | konstanta, cek manual |
| `transitionPayrollStatus` (payroll.ts) | desktop_transition_payroll_status | PATCH /api/payroll/runs | required_permission | requiredPermission | konstanta, cek manual |
| `simpanFotoPersonil` (personnel-photo.ts) | desktop_save_personnel_photo | POST /api/personnel/photo/upload | kind.manage_permission() | — | konstanta, cek manual |
| `ambilFotoPersonil` (personnel-photo.ts) | desktop_get_personnel_photo | POST /api/personnel/photo/query | &kind.view_permissions() | — | konstanta, cek manual |
| `statusFotoPersonil` (personnel-photo.ts) | desktop_list_personnel_photo_status | POST /api/personnel/photo/status | &academic::PHOTO_STATUS_PERMISSIONS | — | konstanta, cek manual |
| `hapusFotoPersonil` (personnel-photo.ts) | desktop_delete_personnel_photo | POST /api/personnel/photo/delete | kind.manage_permission() | — | konstanta, cek manual |
| `jalankanAuditKualitasAbsensi` (report.ts) | desktop_trigger_generate_alfa | POST /api/attendance-audit | alfa.trigger | attendance_audit.view | BEDA |
| `getTwoFactorStatus` (two-factor.ts) | desktop_get_two_factor_status | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `issueRecoveryCodes` (two-factor.ts) | desktop_issue_recovery_codes | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `beginTwoFactorSetup` (two-factor.ts) | desktop_begin_two_factor_setup | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `confirmTwoFactorSetup` (two-factor.ts) | desktop_confirm_two_factor_setup | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `disableTwoFactor` (two-factor.ts) | desktop_disable_two_factor | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `getWaliCredentialStatus` (wali-credential.ts) | desktop_get_wali_credential_status | POST /api/academic/wali-credentials | students.view | students.reset_wali_password, students.view | BEDA |
| `getWaliCredentialsForPrinting` (wali-credential.ts) | desktop_get_wali_credentials_for_printing | POST /api/academic/wali-credentials | students.view | students.reset_wali_password, students.view | BEDA |

## Command khusus Mobile

| Command | Lokasi | Penjaga | Izin |
|---|---|---|---|
| `mobile_get_my_payroll_slips` | [payroll.rs:31](../mobile/src-tauri/src/mobile/payroll.rs#L31) | require_permission | PAYROLL_VIEW |
| `mobile_get_payroll_slip_detail` | [payroll.rs:95](../mobile/src-tauri/src/mobile/payroll.rs#L95) | require_permission | PAYROLL_VIEW |
| `mobile_share_file` | [share.rs:114](../mobile/src-tauri/src/mobile/share.rs#L114) | require_session | — |
| `mobile_export_database_to_device` | [share.rs:141](../mobile/src-tauri/src/mobile/share.rs#L141) | require_permission | database_backup.export |
| `mobile_save_file_to_device` | [share.rs:185](../mobile/src-tauri/src/mobile/share.rs#L185) | require_session | — |
| `mobile_list_wa_notifications` | [wa_review.rs:33](../mobile/src-tauri/src/mobile/wa_review.rs#L33) | require_permission | notification.view |
| `mobile_cancel_wa_notification` | [wa_review.rs:66](../mobile/src-tauri/src/mobile/wa_review.rs#L66) | require_permission | notification.delete |
| `mobile_queue_wa_notification` | [wa_review.rs:84](../mobile/src-tauri/src/mobile/wa_review.rs#L84) | require_permission | notification.manage |

## Semua command Desktop

| Command | Lokasi | Penjaga | Izin |
|---|---|---|---|
| `desktop_accounting_accounts` | [commands.rs:2907](../web-desktop/src-tauri/src/desktop/commands.rs#L2907) | require_permission | accounting.view |
| `desktop_accounting_close` | [commands.rs:2974](../web-desktop/src-tauri/src/desktop/commands.rs#L2974) | require_permission | accounting.close |
| `desktop_accounting_close_decide` | [commands.rs:2994](../web-desktop/src-tauri/src/desktop/commands.rs#L2994) | require_permission | accounting.close |
| `desktop_accounting_close_notify` | [commands.rs:3007](../web-desktop/src-tauri/src/desktop/commands.rs#L3007) | require_permission | accounting.view |
| `desktop_accounting_close_review` | [commands.rs:2984](../web-desktop/src-tauri/src/desktop/commands.rs#L2984) | require_permission | accounting.view |
| `desktop_accounting_close_revise` | [commands.rs:3014](../web-desktop/src-tauri/src/desktop/commands.rs#L3014) | require_permission | accounting.close |
| `desktop_accounting_close_status` | [commands.rs:2964](../web-desktop/src-tauri/src/desktop/commands.rs#L2964) | require_permission | accounting.view |
| `desktop_accounting_delete_account` | [commands.rs:2923](../web-desktop/src-tauri/src/desktop/commands.rs#L2923) | require_permission | accounting.account.delete |
| `desktop_accounting_journal` | [commands.rs:2943](../web-desktop/src-tauri/src/desktop/commands.rs#L2943) | require_permission | accounting.view |
| `desktop_accounting_journals` | [commands.rs:2932](../web-desktop/src-tauri/src/desktop/commands.rs#L2932) | require_permission | accounting.view |
| `desktop_accounting_ledger` | [commands.rs:3046](../web-desktop/src-tauri/src/desktop/commands.rs#L3046) | require_permission | accounting.view |
| `desktop_accounting_post_journal` | [commands.rs:2954](../web-desktop/src-tauri/src/desktop/commands.rs#L2954) | require_permission | accounting.manage |
| `desktop_accounting_reopen` | [commands.rs:3025](../web-desktop/src-tauri/src/desktop/commands.rs#L3025) | require_permission | accounting.close |
| `desktop_accounting_report_activity` | [commands.rs:3077](../web-desktop/src-tauri/src/desktop/commands.rs#L3077) | require_permission | accounting.view |
| `desktop_accounting_report_cashflow` | [commands.rs:3088](../web-desktop/src-tauri/src/desktop/commands.rs#L3088) | require_permission | accounting.view |
| `desktop_accounting_report_position` | [commands.rs:3067](../web-desktop/src-tauri/src/desktop/commands.rs#L3067) | require_permission | accounting.view |
| `desktop_accounting_reverse_journal` | [commands.rs:3036](../web-desktop/src-tauri/src/desktop/commands.rs#L3036) | require_permission | accounting.reverse |
| `desktop_accounting_save_account` | [commands.rs:2913](../web-desktop/src-tauri/src/desktop/commands.rs#L2913) | require_permission | accounting.manage |
| `desktop_accounting_trial_balance` | [commands.rs:3057](../web-desktop/src-tauri/src/desktop/commands.rs#L3057) | require_permission | accounting.view |
| `desktop_add_counseling_session` | [commands.rs:5725](../web-desktop/src-tauri/src/desktop/commands.rs#L5725) | require_permission | counseling.manage |
| `desktop_admin_disable_two_factor` | [commands.rs:1154](../web-desktop/src-tauri/src/desktop/commands.rs#L1154) | require_permission | two_factor.reset |
| `desktop_backfill_id_cards` | [commands.rs:5216](../web-desktop/src-tauri/src/desktop/commands.rs#L5216) | require_permission | employees.manage |
| `desktop_begin_two_factor_setup` | [commands.rs:1117](../web-desktop/src-tauri/src/desktop/commands.rs#L1117) | require_session | — |
| `desktop_billing_account` | [commands.rs:4652](../web-desktop/src-tauri/src/desktop/commands.rs#L4652) | require_any_permission | billing.collect, billing.view |
| `desktop_billing_cancel` | [commands.rs:4641](../web-desktop/src-tauri/src/desktop/commands.rs#L4641) | require_permission | billing.cancel |
| `desktop_billing_cancel_payment` | [commands.rs:4693](../web-desktop/src-tauri/src/desktop/commands.rs#L4693) | require_permission | billing.cancel |
| `desktop_billing_delete_rate` | [commands.rs:4489](../web-desktop/src-tauri/src/desktop/commands.rs#L4489) | require_permission | billing.manage |
| `desktop_billing_discounts` | [commands.rs:4498](../web-desktop/src-tauri/src/desktop/commands.rs#L4498) | require_permission | billing.view |
| `desktop_billing_issue` | [commands.rs:4541](../web-desktop/src-tauri/src/desktop/commands.rs#L4541) | require_permission | billing.manage |
| `desktop_billing_list` | [commands.rs:4562](../web-desktop/src-tauri/src/desktop/commands.rs#L4562) | require_permission | billing.view |
| `desktop_billing_master` | [commands.rs:4465](../web-desktop/src-tauri/src/desktop/commands.rs#L4465) | require_permission | billing.view |
| `desktop_billing_move_to_deposit` | [commands.rs:4704](../web-desktop/src-tauri/src/desktop/commands.rs#L4704) | require_permission | billing.cancel |
| `desktop_billing_pay` | [commands.rs:4663](../web-desktop/src-tauri/src/desktop/commands.rs#L4663) | require_permission | billing.collect |
| `desktop_billing_payment_detail` | [commands.rs:4683](../web-desktop/src-tauri/src/desktop/commands.rs#L4683) | require_any_permission | billing.view, billing.collect |
| `desktop_billing_payments` | [commands.rs:4672](../web-desktop/src-tauri/src/desktop/commands.rs#L4672) | require_permission | billing.view |
| `desktop_billing_preview` | [commands.rs:4521](../web-desktop/src-tauri/src/desktop/commands.rs#L4521) | require_permission | billing.manage |
| `desktop_billing_recap_receipts` | [commands.rs:4594](../web-desktop/src-tauri/src/desktop/commands.rs#L4594) | require_permission | billing.view |
| `desktop_billing_recap_rombel` | [commands.rs:4583](../web-desktop/src-tauri/src/desktop/commands.rs#L4583) | require_permission | billing.view |
| `desktop_billing_remind` | [commands.rs:4621](../web-desktop/src-tauri/src/desktop/commands.rs#L4621) | require_permission | billing.manage |
| `desktop_billing_remind_auto` | [commands.rs:4614](../web-desktop/src-tauri/src/desktop/commands.rs#L4614) | require_permission | billing.manage |
| `desktop_billing_review` | [commands.rs:4714](../web-desktop/src-tauri/src/desktop/commands.rs#L4714) | require_permission | billing.view |
| `desktop_billing_save_discount` | [commands.rs:4504](../web-desktop/src-tauri/src/desktop/commands.rs#L4504) | require_permission | billing.manage |
| `desktop_billing_save_portal` | [commands.rs:4604](../web-desktop/src-tauri/src/desktop/commands.rs#L4604) | require_permission | billing.manage |
| `desktop_billing_save_rate` | [commands.rs:4480](../web-desktop/src-tauri/src/desktop/commands.rs#L4480) | require_permission | billing.manage |
| `desktop_billing_save_series` | [commands.rs:4726](../web-desktop/src-tauri/src/desktop/commands.rs#L4726) | require_permission | billing.manage |
| `desktop_billing_save_type` | [commands.rs:4471](../web-desktop/src-tauri/src/desktop/commands.rs#L4471) | require_permission | billing.manage |
| `desktop_billing_series` | [commands.rs:4720](../web-desktop/src-tauri/src/desktop/commands.rs#L4720) | require_any_permission | billing.view, billing.collect |
| `desktop_billing_students` | [commands.rs:4515](../web-desktop/src-tauri/src/desktop/commands.rs#L4515) | require_any_permission | billing.manage, billing.collect |
| `desktop_bootstrap_superadmin` | [commands.rs:203](../web-desktop/src-tauri/src/desktop/commands.rs#L203) | publik: provisioning Superadmin pertama, dijaga jendela bootstrap | — |
| `desktop_bulk_issue_wali_passwords` | [commands.rs:2715](../web-desktop/src-tauri/src/desktop/commands.rs#L2715) | require_permission | students.reset_wali_password |
| `desktop_cancel_backup` | [commands.rs:1613](../web-desktop/src-tauri/src/desktop/commands.rs#L1613) | require_permission | backups.manage |
| `desktop_cancel_pmb_payment` | [commands.rs:5867](../web-desktop/src-tauri/src/desktop/commands.rs#L5867) | require_permission | pmb.manage |
| `desktop_cancel_wa_notification` | [commands.rs:5395](../web-desktop/src-tauri/src/desktop/commands.rs#L5395) | require_permission | notification.delete |
| `desktop_change_own_password` | [commands.rs:1040](../web-desktop/src-tauri/src/desktop/commands.rs#L1040) | require_session | — |
| `desktop_check_bootstrap_database` | [commands.rs:370](../web-desktop/src-tauri/src/desktop/commands.rs#L370) | publik: provisioning, dijaga ensure_bootstrap_window_open | — |
| `desktop_clear_failed_sync` | [commands.rs:1876](../web-desktop/src-tauri/src/desktop/commands.rs#L1876) | require_permission, desktop_get_sync_status | sync.retry, sync.view |
| `desktop_clear_student_dapodik` | [commands.rs:6054](../web-desktop/src-tauri/src/desktop/commands.rs#L6054) | require_permission | pmb.manage, students.manage |
| `desktop_clear_turso_config` | [commands.rs:2377](../web-desktop/src-tauri/src/desktop/commands.rs#L2377) | require_permission | settings.manage |
| `desktop_confirm_pmb_payment` | [commands.rs:5851](../web-desktop/src-tauri/src/desktop/commands.rs#L5851) | require_permission | pmb.manage |
| `desktop_confirm_two_factor_setup` | [commands.rs:1128](../web-desktop/src-tauri/src/desktop/commands.rs#L1128) | require_session | — |
| `desktop_create_backup` | [commands.rs:1604](../web-desktop/src-tauri/src/desktop/commands.rs#L1604) | require_permission | backups.manage |
| `desktop_create_correction` | [commands.rs:1586](../web-desktop/src-tauri/src/desktop/commands.rs#L1586) | require_permission | corrections.manage |
| `desktop_create_counseling_case` | [commands.rs:5685](../web-desktop/src-tauri/src/desktop/commands.rs#L5685) | require_permission | counseling.manage |
| `desktop_create_employee` | [commands.rs:1286](../web-desktop/src-tauri/src/desktop/commands.rs#L1286) | require_permission | employees.manage |
| `desktop_create_holiday` | [commands.rs:2002](../web-desktop/src-tauri/src/desktop/commands.rs#L2002) | require_permission | holidays.manage |
| `desktop_create_holiday_whitelist` | [commands.rs:2053](../web-desktop/src-tauri/src/desktop/commands.rs#L2053) | require_permission | holidays.manage |
| `desktop_create_holidays_bulk` | [commands.rs:2012](../web-desktop/src-tauri/src/desktop/commands.rs#L2012) | require_permission | holidays.manage |
| `desktop_create_operator` | [commands.rs:1193](../web-desktop/src-tauri/src/desktop/commands.rs#L1193) | require_permission | operators.manage |
| `desktop_create_payroll_run` | [commands.rs:1922](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1922) | require_permission, desktop_get_payroll_recap | payroll.run.create, payroll.view |
| `desktop_create_role` | [commands.rs:1233](../web-desktop/src-tauri/src/desktop/commands.rs#L1233) | require_permission | roles.manage |
| `desktop_create_shift` | [commands.rs:1338](../web-desktop/src-tauri/src/desktop/commands.rs#L1338) | require_permission | shifts.manage |
| `desktop_delete_academic_assignment` | [commands.rs:2625](../web-desktop/src-tauri/src/desktop/commands.rs#L2625) | require_permission | academic.manage |
| `desktop_delete_academic_class` | [commands.rs:2539](../web-desktop/src-tauri/src/desktop/commands.rs#L2539) | require_permission | academic.manage |
| `desktop_delete_academic_department` | [commands.rs:2512](../web-desktop/src-tauri/src/desktop/commands.rs#L2512) | require_permission | academic.manage |
| `desktop_delete_academic_subject` | [commands.rs:2565](../web-desktop/src-tauri/src/desktop/commands.rs#L2565) | require_permission | academic.manage |
| `desktop_delete_academic_unit` | [commands.rs:2486](../web-desktop/src-tauri/src/desktop/commands.rs#L2486) | require_permission | academic.manage |
| `desktop_delete_academic_year` | [commands.rs:2448](../web-desktop/src-tauri/src/desktop/commands.rs#L2448) | require_permission | academic.manage |
| `desktop_delete_article` | [commands.rs:6570](../web-desktop/src-tauri/src/desktop/commands.rs#L6570) | require_permission | content.delete |
| `desktop_delete_assessment` | [commands.rs:6453](../web-desktop/src-tauri/src/desktop/commands.rs#L6453) | require_permission | grades.delete |
| `desktop_delete_attendance` | [commands.rs:1652](../web-desktop/src-tauri/src/desktop/commands.rs#L1652) | require_permission | history.delete |
| `desktop_delete_attendance_photo` | [commands.rs:1449](../web-desktop/src-tauri/src/desktop/commands.rs#L1449) | require_permission | attendance_photo.delete |
| `desktop_delete_backup` | [commands.rs:1622](../web-desktop/src-tauri/src/desktop/commands.rs#L1622) | require_permission | operational.delete |
| `desktop_delete_bpjs_rule` | [commands.rs:1450](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1450) | require_permission | payroll.config.manage |
| `desktop_delete_class_attendance` | [commands.rs:2837](../web-desktop/src-tauri/src/desktop/commands.rs#L2837) | require_permission | class_attendance.delete |
| `desktop_delete_correction` | [commands.rs:1633](../web-desktop/src-tauri/src/desktop/commands.rs#L1633) | require_permission | operational.delete |
| `desktop_delete_counseling_case` | [commands.rs:5712](../web-desktop/src-tauri/src/desktop/commands.rs#L5712) | require_permission | counseling.delete |
| `desktop_delete_counseling_session` | [commands.rs:5738](../web-desktop/src-tauri/src/desktop/commands.rs#L5738) | require_permission | counseling.delete |
| `desktop_delete_face_template` | [commands.rs:1529](../web-desktop/src-tauri/src/desktop/commands.rs#L1529) | require_permission | face_template.manage |
| `desktop_delete_frozen_ledger` | [commands.rs:5198](../web-desktop/src-tauri/src/desktop/commands.rs#L5198) | require_permission | attendance_ledger.delete |
| `desktop_delete_holiday` | [commands.rs:2031](../web-desktop/src-tauri/src/desktop/commands.rs#L2031) | require_permission | holidays.manage |
| `desktop_delete_holiday_whitelist` | [commands.rs:2072](../web-desktop/src-tauri/src/desktop/commands.rs#L2072) | require_permission | holidays.manage |
| `desktop_delete_import_offline` | [commands.rs:1670](../web-desktop/src-tauri/src/desktop/commands.rs#L1670) | require_permission | operational.delete |
| `desktop_delete_jp_rate` | [commands.rs:945](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L945) | require_permission | payroll.config.manage |
| `desktop_delete_lesson_period` | [commands.rs:2801](../web-desktop/src-tauri/src/desktop/commands.rs#L2801) | require_permission | settings.manage |
| `desktop_delete_log_scan` | [commands.rs:1661](../web-desktop/src-tauri/src/desktop/commands.rs#L1661) | require_permission | history.delete |
| `desktop_delete_operator` | [commands.rs:1215](../web-desktop/src-tauri/src/desktop/commands.rs#L1215) | require_permission | operators.manage |
| `desktop_delete_overtime_rule` | [commands.rs:500](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L500) | require_permission | payroll.config.manage |
| `desktop_delete_password_reset_history` | [commands.rs:847](../web-desktop/src-tauri/src/desktop/commands.rs#L847) | require_permission | password_reset.delete |
| `desktop_delete_payroll_component` | [commands.rs:1165](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1165) | require_permission | payroll.config.manage |
| `desktop_delete_personnel_photo` | [commands.rs:5364](../web-desktop/src-tauri/src/desktop/commands.rs#L5364) | require_permission | kind.manage_permission() |
| `desktop_delete_pmb_file` | [commands.rs:6093](../web-desktop/src-tauri/src/desktop/commands.rs#L6093) | require_permission | pmb.manage |
| `desktop_delete_pmb_registrant` | [commands.rs:5895](../web-desktop/src-tauri/src/desktop/commands.rs#L5895) | require_permission | pmb.delete |
| `desktop_delete_pmb_wave` | [commands.rs:5770](../web-desktop/src-tauri/src/desktop/commands.rs#L5770) | require_permission | pmb.manage |
| `desktop_delete_role` | [commands.rs:1268](../web-desktop/src-tauri/src/desktop/commands.rs#L1268) | require_permission | roles.manage |
| `desktop_delete_salary_config` | [commands.rs:365](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L365) | require_permission | payroll.config.manage |
| `desktop_delete_shift` | [commands.rs:1357](../web-desktop/src-tauri/src/desktop/commands.rs#L1357) | require_permission | shifts.manage |
| `desktop_delete_student` | [commands.rs:2676](../web-desktop/src-tauri/src/desktop/commands.rs#L2676) | require_permission | students.manage |
| `desktop_delete_student_file` | [commands.rs:6147](../web-desktop/src-tauri/src/desktop/commands.rs#L6147) | require_permission | pmb.manage, students.manage |
| `desktop_delete_tax_rule` | [commands.rs:1296](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1296) | require_permission | payroll.config.manage |
| `desktop_delete_teacher` | [commands.rs:2649](../web-desktop/src-tauri/src/desktop/commands.rs#L2649) | require_permission | teachers.manage |
| `desktop_delete_teaching_journal` | [commands.rs:2897](../web-desktop/src-tauri/src/desktop/commands.rs#L2897) | require_permission | teaching_journal.delete |
| `desktop_delete_teaching_schedule` | [commands.rs:2596](../web-desktop/src-tauri/src/desktop/commands.rs#L2596) | require_permission | academic.manage |
| `desktop_disable_two_factor` | [commands.rs:1140](../web-desktop/src-tauri/src/desktop/commands.rs#L1140) | require_session | — |
| `desktop_drain_telegram` | [commands.rs:5583](../web-desktop/src-tauri/src/desktop/commands.rs#L5583) | require_session | — |
| `desktop_drain_wa_queue` | [commands.rs:5515](../web-desktop/src-tauri/src/desktop/commands.rs#L5515) | require_permission | notification.send |
| `desktop_export_database` | [commands.rs:1892](../web-desktop/src-tauri/src/desktop/commands.rs#L1892) | require_permission | database_backup.export |
| `desktop_extend_pmb_payment_deadline` | [commands.rs:5881](../web-desktop/src-tauri/src/desktop/commands.rs#L5881) | require_permission | pmb.manage |
| `desktop_find_telegram_groups` | [commands.rs:5560](../web-desktop/src-tauri/src/desktop/commands.rs#L5560) | require_telegram_admin | settings.manage |
| `desktop_force_resync_settings` | [commands.rs:2199](../web-desktop/src-tauri/src/desktop/commands.rs#L2199) | require_permission | sync.view |
| `desktop_freeze_attendance_ledger` | [commands.rs:5178](../web-desktop/src-tauri/src/desktop/commands.rs#L5178) | require_permission | attendance_ledger.manage |
| `desktop_generate_employee_tokens` | [commands.rs:1324](../web-desktop/src-tauri/src/desktop/commands.rs#L1324) | require_permission | employees.manage |
| `desktop_get_academic_assignments` | [commands.rs:2607](../web-desktop/src-tauri/src/desktop/commands.rs#L2607) | require_permission | academic.view |
| `desktop_get_academic_classes` | [commands.rs:2521](../web-desktop/src-tauri/src/desktop/commands.rs#L2521) | require_permission | academic.view |
| `desktop_get_academic_departments` | [commands.rs:2495](../web-desktop/src-tauri/src/desktop/commands.rs#L2495) | require_permission | academic.view |
| `desktop_get_academic_subjects` | [commands.rs:2548](../web-desktop/src-tauri/src/desktop/commands.rs#L2548) | require_permission | academic.view |
| `desktop_get_academic_units` | [commands.rs:2469](../web-desktop/src-tauri/src/desktop/commands.rs#L2469) | require_permission | academic.view |
| `desktop_get_academic_years` | [commands.rs:2433](../web-desktop/src-tauri/src/desktop/commands.rs#L2433) | require_permission | academic.view |
| `desktop_get_alfa_settings` | [commands.rs:2081](../web-desktop/src-tauri/src/desktop/commands.rs#L2081) | require_session | — |
| `desktop_get_app_display_name` | [commands.rs:1794](../web-desktop/src-tauri/src/desktop/commands.rs#L1794) | publik: nama aplikasi tampil di layar login | — |
| `desktop_get_article` | [commands.rs:6550](../web-desktop/src-tauri/src/desktop/commands.rs#L6550) | require_permission | content.view |
| `desktop_get_assessment` | [commands.rs:6423](../web-desktop/src-tauri/src/desktop/commands.rs#L6423) | require_permission | grades.view |
| `desktop_get_attendance_audit` | [commands.rs:2150](../web-desktop/src-tauri/src/desktop/commands.rs#L2150) | require_permission | attendance_audit.view |
| `desktop_get_attendance_dashboard_metrics` | [commands.rs:5375](../web-desktop/src-tauri/src/desktop/commands.rs#L5375) | require_permission | attendance_dashboard.view |
| `desktop_get_attendance_photo` | [commands.rs:1437](../web-desktop/src-tauri/src/desktop/commands.rs#L1437) | require_permission | attendance_photo.view |
| `desktop_get_attendance_reconciliation` | [commands.rs:2846](../web-desktop/src-tauri/src/desktop/commands.rs#L2846) | require_permission | class_attendance.view |
| `desktop_get_backups` | [commands.rs:1595](../web-desktop/src-tauri/src/desktop/commands.rs#L1595) | require_permission | backups.view |
| `desktop_get_bootstrap_status` | [commands.rs:174](../web-desktop/src-tauri/src/desktop/commands.rs#L174) | publik: layar provisioning Superadmin pertama | — |
| `desktop_get_bpjs_rules` | [commands.rs:1480](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1480) | require_permission | payroll.view |
| `desktop_get_class_attendance_detail` | [commands.rs:2745](../web-desktop/src-tauri/src/desktop/commands.rs#L2745) | require_permission | class_attendance.view |
| `desktop_get_class_attendance_sessions` | [commands.rs:2736](../web-desktop/src-tauri/src/desktop/commands.rs#L2736) | require_permission | class_attendance.view |
| `desktop_get_company_profile` | [commands.rs:2166](../web-desktop/src-tauri/src/desktop/commands.rs#L2166) | require_permission | settings.manage |
| `desktop_get_content_images` | [commands.rs:6612](../web-desktop/src-tauri/src/desktop/commands.rs#L6612) | require_permission | content.view |
| `desktop_get_corrections` | [commands.rs:1577](../web-desktop/src-tauri/src/desktop/commands.rs#L1577) | require_permission | corrections.view |
| `desktop_get_counseling_case` | [commands.rs:5672](../web-desktop/src-tauri/src/desktop/commands.rs#L5672) | require_permission | counseling.view |
| `desktop_get_dashboard_data` | [commands.rs:1697](../web-desktop/src-tauri/src/desktop/commands.rs#L1697) | require_permission | home.view, dashboard.view, dashboard.export |
| `desktop_get_data_folder` | [commands.rs:1977](../web-desktop/src-tauri/src/desktop/commands.rs#L1977) | require_permission | database_backup.export |
| `desktop_get_database_config` | [commands.rs:2236](../web-desktop/src-tauri/src/desktop/commands.rs#L2236) | require_permission | settings.view |
| `desktop_get_employees` | [commands.rs:1277](../web-desktop/src-tauri/src/desktop/commands.rs#L1277) | require_permission | employees.view |
| `desktop_get_frozen_ledger` | [commands.rs:5187](../web-desktop/src-tauri/src/desktop/commands.rs#L5187) | require_permission | attendance_ledger.view |
| `desktop_get_geofence_settings` | [commands.rs:1732](../web-desktop/src-tauri/src/desktop/commands.rs#L1732) | require_permission | branding.manage |
| `desktop_get_holiday_whitelist` | [commands.rs:2045](../web-desktop/src-tauri/src/desktop/commands.rs#L2045) | require_permission | holidays.view |
| `desktop_get_holidays` | [commands.rs:1996](../web-desktop/src-tauri/src/desktop/commands.rs#L1996) | require_permission | holidays.view |
| `desktop_get_id_card_template` | [commands.rs:2181](../web-desktop/src-tauri/src/desktop/commands.rs#L2181) | require_session | — |
| `desktop_get_id_cards` | [commands.rs:1714](../web-desktop/src-tauri/src/desktop/commands.rs#L1714) | require_permission | employees.manage |
| `desktop_get_imports` | [commands.rs:1679](../web-desktop/src-tauri/src/desktop/commands.rs#L1679) | require_permission | corrections.view |
| `desktop_get_jp_rates` | [commands.rs:745](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L745) | require_permission | payroll.view |
| `desktop_get_jp_settings` | [commands.rs:2814](../web-desktop/src-tauri/src/desktop/commands.rs#L2814) | require_permission | home.view |
| `desktop_get_ledger_preview` | [commands.rs:5167](../web-desktop/src-tauri/src/desktop/commands.rs#L5167) | require_permission | attendance_ledger.view |
| `desktop_get_lesson_periods` | [commands.rs:2784](../web-desktop/src-tauri/src/desktop/commands.rs#L2784) | require_permission | home.view |
| `desktop_get_license_status` | [commands.rs:154](../web-desktop/src-tauri/src/desktop/commands.rs#L154) | publik: layar aktivasi lisensi tampil sebelum login | — |
| `desktop_get_mail_config` | [commands.rs:972](../web-desktop/src-tauri/src/desktop/commands.rs#L972) | require_permission | settings.manage |
| `desktop_get_master_operators` | [commands.rs:1185](../web-desktop/src-tauri/src/desktop/commands.rs#L1185) | require_permission | operators.view |
| `desktop_get_overtime_rules` | [commands.rs:397](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L397) | require_permission | payroll.view |
| `desktop_get_page_content` | [commands.rs:6580](../web-desktop/src-tauri/src/desktop/commands.rs#L6580) | require_permission | content.view |
| `desktop_get_pajak_status_tidak_tetap` | [commands.rs:2748](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2748) | require_permission | payroll.view |
| `desktop_get_password_reset_photo` | [commands.rs:835](../web-desktop/src-tauri/src/desktop/commands.rs#L835) | require_permission | password_reset.view |
| `desktop_get_payroll_components` | [commands.rs:972](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L972) | require_permission | payroll.view |
| `desktop_get_payroll_recap` | [commands.rs:1581](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1581) | require_permission | payroll.view |
| `desktop_get_payroll_run_detail` | [commands.rs:2401](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2401) | require_permission | payroll.view |
| `desktop_get_personnel_photo` | [commands.rs:5254](../web-desktop/src-tauri/src/desktop/commands.rs#L5254) | require_any_permission | &kind.view_permissions() |
| `desktop_get_pmb_file` | [commands.rs:5821](../web-desktop/src-tauri/src/desktop/commands.rs#L5821) | require_permission | pmb.view |
| `desktop_get_pmb_registrant` | [commands.rs:5808](../web-desktop/src-tauri/src/desktop/commands.rs#L5808) | require_permission | pmb.view |
| `desktop_get_public_branding` | [commands.rs:2160](../web-desktop/src-tauri/src/desktop/commands.rs#L2160) | publik: branding tampil di layar login | — |
| `desktop_get_roles` | [commands.rs:1227](../web-desktop/src-tauri/src/desktop/commands.rs#L1227) | require_permission | roles.view |
| `desktop_get_roster_for_attendance` | [commands.rs:2754](../web-desktop/src-tauri/src/desktop/commands.rs#L2754) | require_permission | class_attendance.view |
| `desktop_get_runtime_status` | [commands.rs:136](../web-desktop/src-tauri/src/desktop/commands.rs#L136) | publik: status runtime dibaca sebelum login | — |
| `desktop_get_salary_configs` | [commands.rs:227](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L227) | require_permission | payroll.view |
| `desktop_get_scan_security` | [commands.rs:1546](../web-desktop/src-tauri/src/desktop/commands.rs#L1546) | require_session | — |
| `desktop_get_scanner_settings` | [commands.rs:1764](../web-desktop/src-tauri/src/desktop/commands.rs#L1764) | require_permission | branding.manage |
| `desktop_get_session` | [commands.rs:127](../web-desktop/src-tauri/src/desktop/commands.rs#L127) | publik: layar login menanyakan apakah sudah ada sesi | — |
| `desktop_get_shifts` | [commands.rs:1332](../web-desktop/src-tauri/src/desktop/commands.rs#L1332) | require_permission | shifts.view |
| `desktop_get_student_file` | [commands.rs:6114](../web-desktop/src-tauri/src/desktop/commands.rs#L6114) | require_permission | pmb.view |
| `desktop_get_students` | [commands.rs:2658](../web-desktop/src-tauri/src/desktop/commands.rs#L2658) | require_permission | students.view |
| `desktop_get_sync_conflicts` | [commands.rs:1840](../web-desktop/src-tauri/src/desktop/commands.rs#L1840) | require_permission | sync.view |
| `desktop_get_sync_status` | [commands.rs:1813](../web-desktop/src-tauri/src/desktop/commands.rs#L1813) | require_permission | sync.view |
| `desktop_get_tax_rules` | [commands.rs:1192](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1192) | require_permission | payroll.view |
| `desktop_get_teacher_overtime_policy` | [commands.rs:690](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L690) | require_permission | payroll.view |
| `desktop_get_teachers` | [commands.rs:2634](../web-desktop/src-tauri/src/desktop/commands.rs#L2634) | require_permission | teachers.view |
| `desktop_get_teaching_journal` | [commands.rs:2857](../web-desktop/src-tauri/src/desktop/commands.rs#L2857) | require_permission | teaching_journal.view |
| `desktop_get_teaching_schedules` | [commands.rs:2576](../web-desktop/src-tauri/src/desktop/commands.rs#L2576) | require_permission | academic.view |
| `desktop_get_telegram_config` | [commands.rs:5539](../web-desktop/src-tauri/src/desktop/commands.rs#L5539) | require_telegram_admin | settings.manage |
| `desktop_get_turso_url` | [commands.rs:2216](../web-desktop/src-tauri/src/desktop/commands.rs#L2216) | require_permission | settings.view |
| `desktop_get_two_factor_status` | [commands.rs:998](../web-desktop/src-tauri/src/desktop/commands.rs#L998) | require_session | — |
| `desktop_get_wa_config` | [commands.rs:5612](../web-desktop/src-tauri/src/desktop/commands.rs#L5612) | require_permission | notification.view |
| `desktop_get_wa_templates` | [commands.rs:5594](../web-desktop/src-tauri/src/desktop/commands.rs#L5594) | require_permission | notification.view |
| `desktop_get_wali_credential_status` | [commands.rs:2693](../web-desktop/src-tauri/src/desktop/commands.rs#L2693) | require_permission | students.view |
| `desktop_get_wali_credentials_for_printing` | [commands.rs:2725](../web-desktop/src-tauri/src/desktop/commands.rs#L2725) | require_permission | students.view |
| `desktop_grade_config` | [commands.rs:6463](../web-desktop/src-tauri/src/desktop/commands.rs#L6463) | require_permission | grades.view |
| `desktop_grade_delete_type` | [commands.rs:6480](../web-desktop/src-tauri/src/desktop/commands.rs#L6480) | require_permission | grades.configure |
| `desktop_grade_erapor` | [commands.rs:6522](../web-desktop/src-tauri/src/desktop/commands.rs#L6522) | require_permission | grades.view |
| `desktop_grade_recap` | [commands.rs:6509](../web-desktop/src-tauri/src/desktop/commands.rs#L6509) | require_permission | grades.view |
| `desktop_grade_save_school_days` | [commands.rs:6499](../web-desktop/src-tauri/src/desktop/commands.rs#L6499) | require_permission | grades.configure |
| `desktop_grade_save_type` | [commands.rs:6471](../web-desktop/src-tauri/src/desktop/commands.rs#L6471) | require_permission | grades.configure |
| `desktop_grade_save_weights` | [commands.rs:6489](../web-desktop/src-tauri/src/desktop/commands.rs#L6489) | require_permission | grades.configure |
| `desktop_hr_affected_jp` | [commands.rs:4362](../web-desktop/src-tauri/src/desktop/commands.rs#L4362) | require_any_permission | hr.request.view, hr.substitute.manage |
| `desktop_hr_applicant_delete` | [commands.rs:3923](../web-desktop/src-tauri/src/desktop/commands.rs#L3923) | require_permission | hr.recruit.delete |
| `desktop_hr_applicant_file` | [commands.rs:3899](../web-desktop/src-tauri/src/desktop/commands.rs#L3899) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_applicant_file_save` | [commands.rs:3911](../web-desktop/src-tauri/src/desktop/commands.rs#L3911) | require_permission | hr.recruit.manage |
| `desktop_hr_applicant_hire` | [commands.rs:4190](../web-desktop/src-tauri/src/desktop/commands.rs#L4190) | require_permission | hr.recruit.manage, hr.contract.manage |
| `desktop_hr_applicant_save` | [commands.rs:3875](../web-desktop/src-tauri/src/desktop/commands.rs#L3875) | require_permission | hr.recruit.manage |
| `desktop_hr_applicant_stage` | [commands.rs:3887](../web-desktop/src-tauri/src/desktop/commands.rs#L3887) | require_permission | hr.recruit.manage |
| `desktop_hr_applicants` | [commands.rs:3858](../web-desktop/src-tauri/src/desktop/commands.rs#L3858) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_attention` | [commands.rs:3584](../web-desktop/src-tauri/src/desktop/commands.rs#L3584) | require_any_permission | DESKTOP_ACCESS_DENIED, hari_ini, , items |
| `desktop_hr_certification_delete` | [commands.rs:3441](../web-desktop/src-tauri/src/desktop/commands.rs#L3441) | require_permission | teachers.manage |
| `desktop_hr_certification_save` | [commands.rs:3429](../web-desktop/src-tauri/src/desktop/commands.rs#L3429) | require_permission | teachers.manage |
| `desktop_hr_contract_cancel` | [commands.rs:3352](../web-desktop/src-tauri/src/desktop/commands.rs#L3352) | require_permission | hr.contract.manage |
| `desktop_hr_contract_create` | [commands.rs:3342](../web-desktop/src-tauri/src/desktop/commands.rs#L3342) | require_permission | hr.contract.manage |
| `desktop_hr_contracts` | [commands.rs:3335](../web-desktop/src-tauri/src/desktop/commands.rs#L3335) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_document_delete` | [commands.rs:3490](../web-desktop/src-tauri/src/desktop/commands.rs#L3490) | require_permission | hr.document.manage |
| `desktop_hr_document_file` | [commands.rs:3468](../web-desktop/src-tauri/src/desktop/commands.rs#L3468) | require_permission | hr.document.view |
| `desktop_hr_document_file_add` | [commands.rs:3500](../web-desktop/src-tauri/src/desktop/commands.rs#L3500) | require_permission | hr.document.manage |
| `desktop_hr_document_file_delete` | [commands.rs:3515](../web-desktop/src-tauri/src/desktop/commands.rs#L3515) | require_permission | hr.document.manage |
| `desktop_hr_document_save` | [commands.rs:3478](../web-desktop/src-tauri/src/desktop/commands.rs#L3478) | require_permission | hr.document.manage |
| `desktop_hr_document_types_save` | [commands.rs:3527](../web-desktop/src-tauri/src/desktop/commands.rs#L3527) | require_permission | hr.org.manage |
| `desktop_hr_documents` | [commands.rs:3454](../web-desktop/src-tauri/src/desktop/commands.rs#L3454) | require_any_permission | hr.document.view, hr.org.manage |
| `desktop_hr_duties` | [commands.rs:3307](../web-desktop/src-tauri/src/desktop/commands.rs#L3307) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_duty_cancel` | [commands.rs:3324](../web-desktop/src-tauri/src/desktop/commands.rs#L3324) | require_permission | hr.duty.manage |
| `desktop_hr_duty_save` | [commands.rs:3314](../web-desktop/src-tauri/src/desktop/commands.rs#L3314) | require_permission | hr.duty.manage |
| `desktop_hr_duty_types_save` | [commands.rs:3297](../web-desktop/src-tauri/src/desktop/commands.rs#L3297) | require_permission | hr.org.manage |
| `desktop_hr_education_delete` | [commands.rs:3417](../web-desktop/src-tauri/src/desktop/commands.rs#L3417) | require_permission | teachers.manage |
| `desktop_hr_education_save` | [commands.rs:3405](../web-desktop/src-tauri/src/desktop/commands.rs#L3405) | require_permission | teachers.manage |
| `desktop_hr_exit_reasons_save` | [commands.rs:3695](../web-desktop/src-tauri/src/desktop/commands.rs#L3695) | require_permission | hr.offboard.decide |
| `desktop_hr_leave_adjust` | [commands.rs:4351](../web-desktop/src-tauri/src/desktop/commands.rs#L4351) | require_permission | hr.leave.adjust |
| `desktop_hr_leave_balance` | [commands.rs:4326](../web-desktop/src-tauri/src/desktop/commands.rs#L4326) | require_any_permission | hr.request.view, hr.org.manage |
| `desktop_hr_leave_settings_save` | [commands.rs:4314](../web-desktop/src-tauri/src/desktop/commands.rs#L4314) | require_permission | hr.org.manage |
| `desktop_hr_letter_settings_save` | [commands.rs:3572](../web-desktop/src-tauri/src/desktop/commands.rs#L3572) | require_permission | hr.org.manage |
| `desktop_hr_letter_setup` | [commands.rs:3558](../web-desktop/src-tauri/src/desktop/commands.rs#L3558) | require_any_permission | hr.duty.manage, hr.warning.view, hr.offboard.view, hr.performance.view, hr.performance.finalize |
| `desktop_hr_master_delete` | [commands.rs:3276](../web-desktop/src-tauri/src/desktop/commands.rs#L3276) | require_permission | hr.org.manage |
| `desktop_hr_my_substitutions` | [commands.rs:4391](../web-desktop/src-tauri/src/desktop/commands.rs#L4391) | require_permission | class_attendance.view |
| `desktop_hr_offboarding` | [commands.rs:3661](../web-desktop/src-tauri/src/desktop/commands.rs#L3661) | require_any_permission | hr.offboard.view, hr.offboard.manage |
| `desktop_hr_offboarding_apply` | [commands.rs:3806](../web-desktop/src-tauri/src/desktop/commands.rs#L3806) | require_permission | hr.offboard.decide |
| `desktop_hr_offboarding_cancel` | [commands.rs:3823](../web-desktop/src-tauri/src/desktop/commands.rs#L3823) | require_permission | hr.offboard.decide |
| `desktop_hr_offboarding_save` | [commands.rs:3682](../web-desktop/src-tauri/src/desktop/commands.rs#L3682) | require_permission | hr.offboard.manage |
| `desktop_hr_offboardings` | [commands.rs:3649](../web-desktop/src-tauri/src/desktop/commands.rs#L3649) | require_any_permission | hr.offboard.view, hr.offboard.manage |
| `desktop_hr_org` | [commands.rs:3237](../web-desktop/src-tauri/src/desktop/commands.rs#L3237) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_performance_decide` | [commands.rs:3793](../web-desktop/src-tauri/src/desktop/commands.rs#L3793) | require_any_permission | hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_detail` | [commands.rs:3765](../web-desktop/src-tauri/src/desktop/commands.rs#L3765) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_list` | [commands.rs:3750](../web-desktop/src-tauri/src/desktop/commands.rs#L3750) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_save` | [commands.rs:3781](../web-desktop/src-tauri/src/desktop/commands.rs#L3781) | require_any_permission | hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_settings_save` | [commands.rs:3740](../web-desktop/src-tauri/src/desktop/commands.rs#L3740) | require_permission | hr.performance.config |
| `desktop_hr_performance_template_save` | [commands.rs:3728](../web-desktop/src-tauri/src/desktop/commands.rs#L3728) | require_permission | hr.performance.config |
| `desktop_hr_performance_templates` | [commands.rs:3708](../web-desktop/src-tauri/src/desktop/commands.rs#L3708) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize, hr.performance.config |
| `desktop_hr_position_save` | [commands.rs:3265](../web-desktop/src-tauri/src/desktop/commands.rs#L3265) | require_permission | hr.org.manage |
| `desktop_hr_profile` | [commands.rs:3368](../web-desktop/src-tauri/src/desktop/commands.rs#L3368) | require_any_permission | hr.personal.view, hr.finance.view, teachers.view |
| `desktop_hr_profile_save_finance` | [commands.rs:3392](../web-desktop/src-tauri/src/desktop/commands.rs#L3392) | require_permission | hr.finance.manage |
| `desktop_hr_profile_save_personal` | [commands.rs:3379](../web-desktop/src-tauri/src/desktop/commands.rs#L3379) | require_permission | hr.personal.manage |
| `desktop_hr_ptk_report` | [commands.rs:3537](../web-desktop/src-tauri/src/desktop/commands.rs#L3537) | require_permission | teachers.view |
| `desktop_hr_recruit_cleanup` | [commands.rs:4179](../web-desktop/src-tauri/src/desktop/commands.rs#L4179) | require_session | — |
| `desktop_hr_reimburse_decide` | [commands.rs:4115](../web-desktop/src-tauri/src/desktop/commands.rs#L4115) | require_any_permission | hr.reimburse.decide, hr.reimburse.submit |
| `desktop_hr_reimburse_file` | [commands.rs:4127](../web-desktop/src-tauri/src/desktop/commands.rs#L4127) | require_any_permission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay |
| `desktop_hr_reimburse_file_save` | [commands.rs:4142](../web-desktop/src-tauri/src/desktop/commands.rs#L4142) | require_permission | hr.reimburse.submit |
| `desktop_hr_reimburse_list` | [commands.rs:4086](../web-desktop/src-tauri/src/desktop/commands.rs#L4086) | require_any_permission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay |
| `desktop_hr_reimburse_pay` | [commands.rs:4154](../web-desktop/src-tauri/src/desktop/commands.rs#L4154) | require_permission | hr.reimburse.pay |
| `desktop_hr_reimburse_pay_cancel` | [commands.rs:4166](../web-desktop/src-tauri/src/desktop/commands.rs#L4166) | require_permission | hr.reimburse.pay |
| `desktop_hr_reimburse_save` | [commands.rs:4101](../web-desktop/src-tauri/src/desktop/commands.rs#L4101) | require_permission | hr.reimburse.submit |
| `desktop_hr_reimburse_types` | [commands.rs:4064](../web-desktop/src-tauri/src/desktop/commands.rs#L4064) | require_session | — |
| `desktop_hr_reimburse_types_save` | [commands.rs:4073](../web-desktop/src-tauri/src/desktop/commands.rs#L4073) | require_permission | hr.reimburse.config |
| `desktop_hr_request_decide` | [commands.rs:4289](../web-desktop/src-tauri/src/desktop/commands.rs#L4289) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_file` | [commands.rs:4411](../web-desktop/src-tauri/src/desktop/commands.rs#L4411) | require_permission | hr.request.view |
| `desktop_hr_request_file_add` | [commands.rs:4424](../web-desktop/src-tauri/src/desktop/commands.rs#L4424) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_file_delete` | [commands.rs:4449](../web-desktop/src-tauri/src/desktop/commands.rs#L4449) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_files` | [commands.rs:4399](../web-desktop/src-tauri/src/desktop/commands.rs#L4399) | require_permission | hr.request.view |
| `desktop_hr_request_save` | [commands.rs:4278](../web-desktop/src-tauri/src/desktop/commands.rs#L4278) | require_permission | hr.request.submit |
| `desktop_hr_request_types_save` | [commands.rs:4304](../web-desktop/src-tauri/src/desktop/commands.rs#L4304) | require_permission | hr.org.manage |
| `desktop_hr_requests` | [commands.rs:4266](../web-desktop/src-tauri/src/desktop/commands.rs#L4266) | require_permission | hr.request.view |
| `desktop_hr_section_merge` | [commands.rs:3254](../web-desktop/src-tauri/src/desktop/commands.rs#L3254) | require_permission | hr.org.manage |
| `desktop_hr_section_save` | [commands.rs:3244](../web-desktop/src-tauri/src/desktop/commands.rs#L3244) | require_permission | hr.org.manage |
| `desktop_hr_settings_save` | [commands.rs:3287](../web-desktop/src-tauri/src/desktop/commands.rs#L3287) | require_permission | hr.org.manage |
| `desktop_hr_substitute_save` | [commands.rs:4381](../web-desktop/src-tauri/src/desktop/commands.rs#L4381) | require_permission | hr.substitute.manage |
| `desktop_hr_teaching_load` | [commands.rs:3545](../web-desktop/src-tauri/src/desktop/commands.rs#L3545) | require_permission | teachers.view |
| `desktop_hr_training_certificate_file` | [commands.rs:4253](../web-desktop/src-tauri/src/desktop/commands.rs#L4253) | require_any_permission | hr.training.view, hr.training.manage |
| `desktop_hr_training_certificate_save` | [commands.rs:4241](../web-desktop/src-tauri/src/desktop/commands.rs#L4241) | require_permission | hr.training.manage |
| `desktop_hr_training_participants_save` | [commands.rs:4228](../web-desktop/src-tauri/src/desktop/commands.rs#L4228) | require_permission | hr.training.manage |
| `desktop_hr_training_save` | [commands.rs:4216](../web-desktop/src-tauri/src/desktop/commands.rs#L4216) | require_permission | hr.training.manage |
| `desktop_hr_trainings` | [commands.rs:4204](../web-desktop/src-tauri/src/desktop/commands.rs#L4204) | require_any_permission | hr.training.view, hr.training.manage |
| `desktop_hr_vacancies` | [commands.rs:3837](../web-desktop/src-tauri/src/desktop/commands.rs#L3837) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_vacancy_save` | [commands.rs:3846](../web-desktop/src-tauri/src/desktop/commands.rs#L3846) | require_permission | hr.recruit.manage |
| `desktop_hr_warning_revoke` | [commands.rs:3624](../web-desktop/src-tauri/src/desktop/commands.rs#L3624) | require_permission | hr.warning.cancel |
| `desktop_hr_warning_save` | [commands.rs:3612](../web-desktop/src-tauri/src/desktop/commands.rs#L3612) | require_permission | hr.warning.manage |
| `desktop_hr_warnings` | [commands.rs:3599](../web-desktop/src-tauri/src/desktop/commands.rs#L3599) | require_permission | hr.warning.view |
| `desktop_import_database` | [commands.rs:1918](../web-desktop/src-tauri/src/desktop/commands.rs#L1918) | require_permission | database_backup.restore |
| `desktop_import_database_bytes` | [commands.rs:1945](../web-desktop/src-tauri/src/desktop/commands.rs#L1945) | require_permission | database_backup.restore |
| `desktop_import_employees` | [commands.rs:1295](../web-desktop/src-tauri/src/desktop/commands.rs#L1295) | require_permission | employees.manage |
| `desktop_import_offline` | [commands.rs:1688](../web-desktop/src-tauri/src/desktop/commands.rs#L1688) | require_permission | corrections.manage |
| `desktop_install_license` | [commands.rs:165](../web-desktop/src-tauri/src/desktop/commands.rs#L165) | publik: aktivasi sebelum ada yang bisa login; mengganti lisensi aktif dicek di license::install | — |
| `desktop_installment_close` | [commands.rs:4978](../web-desktop/src-tauri/src/desktop/commands.rs#L4978) | require_permission | installment.cancel |
| `desktop_installment_list` | [commands.rs:4961](../web-desktop/src-tauri/src/desktop/commands.rs#L4961) | require_permission | accounting.view |
| `desktop_installment_payment` | [commands.rs:4989](../web-desktop/src-tauri/src/desktop/commands.rs#L4989) | require_permission | accounting.manage |
| `desktop_installment_payment_cancel` | [commands.rs:4999](../web-desktop/src-tauri/src/desktop/commands.rs#L4999) | require_permission | installment.cancel |
| `desktop_installment_reapprove` | [commands.rs:4968](../web-desktop/src-tauri/src/desktop/commands.rs#L4968) | require_permission | accounting.manage |
| `desktop_inventory_cancel_mutation` | [commands.rs:5124](../web-desktop/src-tauri/src/desktop/commands.rs#L5124) | require_permission | inventory.adjust |
| `desktop_inventory_delete_column` | [commands.rs:4784](../web-desktop/src-tauri/src/desktop/commands.rs#L4784) | require_permission | inventory.column.delete |
| `desktop_inventory_delete_item` | [commands.rs:4794](../web-desktop/src-tauri/src/desktop/commands.rs#L4794) | require_permission | inventory.item.delete |
| `desktop_inventory_document` | [commands.rs:4818](../web-desktop/src-tauri/src/desktop/commands.rs#L4818) | require_permission | inventory.view |
| `desktop_inventory_journal_pending` | [commands.rs:5022](../web-desktop/src-tauri/src/desktop/commands.rs#L5022) | require_permission | accounting.view |
| `desktop_inventory_journal_post` | [commands.rs:5033](../web-desktop/src-tauri/src/desktop/commands.rs#L5033) | require_permission | accounting.manage |
| `desktop_inventory_list` | [commands.rs:4737](../web-desktop/src-tauri/src/desktop/commands.rs#L4737) | require_permission | inventory.view |
| `desktop_inventory_loans` | [commands.rs:5109](../web-desktop/src-tauri/src/desktop/commands.rs#L5109) | require_permission | inventory.view |
| `desktop_inventory_opname_history` | [commands.rs:4827](../web-desktop/src-tauri/src/desktop/commands.rs#L4827) | require_permission | inventory.view |
| `desktop_inventory_procurement` | [commands.rs:4835](../web-desktop/src-tauri/src/desktop/commands.rs#L4835) | require_permission | inventory.view |
| `desktop_inventory_receipt_create` | [commands.rs:4921](../web-desktop/src-tauri/src/desktop/commands.rs#L4921) | require_permission | inventory.record |
| `desktop_inventory_receipt_photo` | [commands.rs:4932](../web-desktop/src-tauri/src/desktop/commands.rs#L4932) | require_any_permission | inventory.view, accounting.view |
| `desktop_inventory_recipients` | [commands.rs:4745](../web-desktop/src-tauri/src/desktop/commands.rs#L4745) | require_permission | inventory.record |
| `desktop_inventory_record_mutation` | [commands.rs:4803](../web-desktop/src-tauri/src/desktop/commands.rs#L4803) | require_permission | inventory::izin_untuk_alasan(alasan) |
| `desktop_inventory_record_opname` | [commands.rs:5115](../web-desktop/src-tauri/src/desktop/commands.rs#L5115) | require_permission | inventory.adjust |
| `desktop_inventory_register_units` | [commands.rs:5136](../web-desktop/src-tauri/src/desktop/commands.rs#L5136) | require_permission | inventory.manage |
| `desktop_inventory_request_cancel` | [commands.rs:4899](../web-desktop/src-tauri/src/desktop/commands.rs#L4899) | require_permission | inventory.record |
| `desktop_inventory_request_close` | [commands.rs:4910](../web-desktop/src-tauri/src/desktop/commands.rs#L4910) | require_permission | inventory.record |
| `desktop_inventory_request_decide` | [commands.rs:4951](../web-desktop/src-tauri/src/desktop/commands.rs#L4951) | require_permission | accounting.manage |
| `desktop_inventory_request_list` | [commands.rs:4878](../web-desktop/src-tauri/src/desktop/commands.rs#L4878) | require_any_permission | inventory.view, accounting.view |
| `desktop_inventory_request_save` | [commands.rs:4889](../web-desktop/src-tauri/src/desktop/commands.rs#L4889) | require_permission | inventory.record |
| `desktop_inventory_save_code_prefixes` | [commands.rs:4764](../web-desktop/src-tauri/src/desktop/commands.rs#L4764) | require_permission | inventory.manage |
| `desktop_inventory_save_column` | [commands.rs:4774](../web-desktop/src-tauri/src/desktop/commands.rs#L4774) | require_permission | inventory.manage |
| `desktop_inventory_save_item` | [commands.rs:4753](../web-desktop/src-tauri/src/desktop/commands.rs#L4753) | require_permission | inventory.manage |
| `desktop_inventory_save_unit` | [commands.rs:5146](../web-desktop/src-tauri/src/desktop/commands.rs#L5146) | require_permission | inventory.manage |
| `desktop_inventory_service_cancel` | [commands.rs:4866](../web-desktop/src-tauri/src/desktop/commands.rs#L4866) | require_permission | inventory.record |
| `desktop_inventory_service_close` | [commands.rs:4856](../web-desktop/src-tauri/src/desktop/commands.rs#L4856) | require_permission | inventory.record |
| `desktop_inventory_service_history` | [commands.rs:5010](../web-desktop/src-tauri/src/desktop/commands.rs#L5010) | require_permission | inventory.view |
| `desktop_inventory_service_save` | [commands.rs:4846](../web-desktop/src-tauri/src/desktop/commands.rs#L4846) | require_permission | inventory.record |
| `desktop_inventory_stock_card` | [commands.rs:5155](../web-desktop/src-tauri/src/desktop/commands.rs#L5155) | require_permission | inventory.view |
| `desktop_issue_recovery_codes` | [commands.rs:1018](../web-desktop/src-tauri/src/desktop/commands.rs#L1018) | require_session | — |
| `desktop_link_bootstrap_database` | [commands.rs:402](../web-desktop/src-tauri/src/desktop/commands.rs#L402) | publik: provisioning, dijaga ensure_bootstrap_window_open | — |
| `desktop_list_articles` | [commands.rs:6534](../web-desktop/src-tauri/src/desktop/commands.rs#L6534) | require_permission | content.view |
| `desktop_list_assessments` | [commands.rs:6402](../web-desktop/src-tauri/src/desktop/commands.rs#L6402) | require_permission | grades.view |
| `desktop_list_attendance_photos` | [commands.rs:1415](../web-desktop/src-tauri/src/desktop/commands.rs#L1415) | require_permission | attendance_photo.view |
| `desktop_list_counseling_cases` | [commands.rs:5647](../web-desktop/src-tauri/src/desktop/commands.rs#L5647) | require_permission | counseling.view |
| `desktop_list_devices` | [commands.rs:2390](../web-desktop/src-tauri/src/desktop/commands.rs#L2390) | require_permission | settings.manage |
| `desktop_list_employee_identity_history` | [commands.rs:822](../web-desktop/src-tauri/src/desktop/commands.rs#L822) | require_permission | employees.view |
| `desktop_list_face_templates` | [commands.rs:1510](../web-desktop/src-tauri/src/desktop/commands.rs#L1510) | require_permission | face_template.view |
| `desktop_list_password_reset_history` | [commands.rs:802](../web-desktop/src-tauri/src/desktop/commands.rs#L802) | require_permission | password_reset.view |
| `desktop_list_payroll_runs` | [commands.rs:2347](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2347) | require_permission | payroll.view |
| `desktop_list_personnel_photo_status` | [commands.rs:5330](../web-desktop/src-tauri/src/desktop/commands.rs#L5330) | require_any_permission | &academic::PHOTO_STATUS_PERMISSIONS |
| `desktop_list_pmb_registrants` | [commands.rs:5783](../web-desktop/src-tauri/src/desktop/commands.rs#L5783) | require_permission | pmb.view |
| `desktop_list_pmb_waves` | [commands.rs:5751](../web-desktop/src-tauri/src/desktop/commands.rs#L5751) | require_permission | pmb.view |
| `desktop_list_student_dapodik` | [commands.rs:6017](../web-desktop/src-tauri/src/desktop/commands.rs#L6017) | require_permission | pmb.view |
| `desktop_list_student_files` | [commands.rs:6104](../web-desktop/src-tauri/src/desktop/commands.rs#L6104) | require_permission | pmb.view |
| `desktop_list_teaching_journals` | [commands.rs:2866](../web-desktop/src-tauri/src/desktop/commands.rs#L2866) | require_permission | teaching_journal.view |
| `desktop_list_wa_notifications` | [commands.rs:5441](../web-desktop/src-tauri/src/desktop/commands.rs#L5441) | require_permission | notification.view |
| `desktop_loan_decide` | [commands.rs:3134](../web-desktop/src-tauri/src/desktop/commands.rs#L3134) | require_permission | loan.approve |
| `desktop_loan_defer` | [commands.rs:3168](../web-desktop/src-tauri/src/desktop/commands.rs#L3168) | require_permission | loan.manage |
| `desktop_loan_detail` | [commands.rs:3106](../web-desktop/src-tauri/src/desktop/commands.rs#L3106) | require_permission | loan.view |
| `desktop_loan_list` | [commands.rs:3100](../web-desktop/src-tauri/src/desktop/commands.rs#L3100) | require_permission | loan.view |
| `desktop_loan_pay_off` | [commands.rs:3151](../web-desktop/src-tauri/src/desktop/commands.rs#L3151) | require_permission | loan.manage |
| `desktop_loan_people` | [commands.rs:3117](../web-desktop/src-tauri/src/desktop/commands.rs#L3117) | require_permission | loan.manage |
| `desktop_loan_save` | [commands.rs:3123](../web-desktop/src-tauri/src/desktop/commands.rs#L3123) | require_permission | loan.manage |
| `desktop_loan_undefer` | [commands.rs:3185](../web-desktop/src-tauri/src/desktop/commands.rs#L3185) | require_permission | loan.manage |
| `desktop_login` | [commands.rs:463](../web-desktop/src-tauri/src/desktop/commands.rs#L463) | publik: login | — |
| `desktop_logout` | [commands.rs:708](../web-desktop/src-tauri/src/desktop/commands.rs#L708) | publik: logout tanpa sesi tetap sah dan tidak berbuat apa pun | — |
| `desktop_open_external_url` | [commands.rs:6630](../web-desktop/src-tauri/src/desktop/commands.rs#L6630) | require_session | — |
| `desktop_password_recovery_with_code` | [commands.rs:763](../web-desktop/src-tauri/src/desktop/commands.rs#L763) | publik: lupa password dengan kode pemulihan, dijaga rate limit login | — |
| `desktop_password_reset_approve` | [commands.rs:733](../web-desktop/src-tauri/src/desktop/commands.rs#L733) | require_permission | password_reset.approve |
| `desktop_password_reset_complete` | [commands.rs:952](../web-desktop/src-tauri/src/desktop/commands.rs#L952) | publik: lupa password: token sekali pakai 30 menit | — |
| `desktop_password_reset_confirm` | [commands.rs:891](../web-desktop/src-tauri/src/desktop/commands.rs#L891) | publik: lupa password: konfirmasi identitas | — |
| `desktop_password_reset_inspect` | [commands.rs:940](../web-desktop/src-tauri/src/desktop/commands.rs#L940) | publik: lupa password: periksa token sekali pakai | — |
| `desktop_password_reset_lookup` | [commands.rs:879](../web-desktop/src-tauri/src/desktop/commands.rs#L879) | publik: lupa password: cari akun, dijaga rate limit | — |
| `desktop_password_reset_route` | [commands.rs:793](../web-desktop/src-tauri/src/desktop/commands.rs#L793) | publik: lupa password: jalur penyerahan token | — |
| `desktop_password_reset_swap_challenge` | [commands.rs:904](../web-desktop/src-tauri/src/desktop/commands.rs#L904) | publik: lupa password: tantangan acak | — |
| `desktop_password_reset_verify` | [commands.rs:918](../web-desktop/src-tauri/src/desktop/commands.rs#L918) | publik: lupa password: verifikasi foto | — |
| `desktop_payroll_rapel_cancel` | [commands.rs:3225](../web-desktop/src-tauri/src/desktop/commands.rs#L3225) | require_permission | payroll.rapel.manage |
| `desktop_payroll_rapel_detect` | [commands.rs:3204](../web-desktop/src-tauri/src/desktop/commands.rs#L3204) | require_permission | payroll.rapel.manage |
| `desktop_payroll_rapel_list` | [commands.rs:3196](../web-desktop/src-tauri/src/desktop/commands.rs#L3196) | require_permission | payroll.view |
| `desktop_payroll_rapel_save` | [commands.rs:3216](../web-desktop/src-tauri/src/desktop/commands.rs#L3216) | require_permission | payroll.rapel.manage |
| `desktop_promote_pmb_registrant` | [commands.rs:5922](../web-desktop/src-tauri/src/desktop/commands.rs#L5922) | require_permission | pmb.promote, students.manage |
| `desktop_purge_attendance_photos` | [commands.rs:1469](../web-desktop/src-tauri/src/desktop/commands.rs#L1469) | require_permission | attendance_photo.delete |
| `desktop_purge_password_reset_history` | [commands.rs:859](../web-desktop/src-tauri/src/desktop/commands.rs#L859) | require_permission | password_reset.delete |
| `desktop_queue_wa_notification` | [commands.rs:5385](../web-desktop/src-tauri/src/desktop/commands.rs#L5385) | require_permission | notification.manage |
| `desktop_report_a1_yearly` | [commands.rs:4029](../web-desktop/src-tauri/src/desktop/commands.rs#L4029) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_bpjs_monthly` | [commands.rs:4017](../web-desktop/src-tauri/src/desktop/commands.rs#L4017) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_pph_monthly` | [commands.rs:4005](../web-desktop/src-tauri/src/desktop/commands.rs#L4005) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_setting` | [commands.rs:4041](../web-desktop/src-tauri/src/desktop/commands.rs#L4041) | require_permission | lapor_pajak::IZIN_PEMOTONG |
| `desktop_report_setting_save` | [commands.rs:4051](../web-desktop/src-tauri/src/desktop/commands.rs#L4051) | require_permission | lapor_pajak::IZIN_PEMOTONG |
| `desktop_reset_wali_password` | [commands.rs:2705](../web-desktop/src-tauri/src/desktop/commands.rs#L2705) | require_permission | students.reset_wali_password |
| `desktop_resolve_sync_conflicts` | [commands.rs:1856](../web-desktop/src-tauri/src/desktop/commands.rs#L1856) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_resolve_sync_conflicts_local` | [commands.rs:1866](../web-desktop/src-tauri/src/desktop/commands.rs#L1866) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_restore_device` | [commands.rs:2411](../web-desktop/src-tauri/src/desktop/commands.rs#L2411) | require_permission | settings.manage |
| `desktop_retry_failed_sync` | [commands.rs:1846](../web-desktop/src-tauri/src/desktop/commands.rs#L1846) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_revoke_device` | [commands.rs:2399](../web-desktop/src-tauri/src/desktop/commands.rs#L2399) | require_permission | settings.manage |
| `desktop_save_academic_assignment` | [commands.rs:2616](../web-desktop/src-tauri/src/desktop/commands.rs#L2616) | require_permission | academic.manage |
| `desktop_save_academic_class` | [commands.rs:2530](../web-desktop/src-tauri/src/desktop/commands.rs#L2530) | require_permission | academic.manage |
| `desktop_save_academic_department` | [commands.rs:2503](../web-desktop/src-tauri/src/desktop/commands.rs#L2503) | require_permission | academic.manage |
| `desktop_save_academic_subject` | [commands.rs:2556](../web-desktop/src-tauri/src/desktop/commands.rs#L2556) | require_permission | academic.manage |
| `desktop_save_academic_unit` | [commands.rs:2477](../web-desktop/src-tauri/src/desktop/commands.rs#L2477) | require_permission | academic.manage |
| `desktop_save_academic_year` | [commands.rs:2439](../web-desktop/src-tauri/src/desktop/commands.rs#L2439) | require_permission | academic.manage |
| `desktop_save_alfa_settings` | [commands.rs:2087](../web-desktop/src-tauri/src/desktop/commands.rs#L2087) | require_permission | settings.manage |
| `desktop_save_article` | [commands.rs:6560](../web-desktop/src-tauri/src/desktop/commands.rs#L6560) | require_permission | content.manage |
| `desktop_save_assessment` | [commands.rs:6433](../web-desktop/src-tauri/src/desktop/commands.rs#L6433) | require_permission | grades.manage |
| `desktop_save_bpjs_rule` | [commands.rs:1390](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1390) | require_permission | payroll.config.manage |
| `desktop_save_bpjs_rules` | [commands.rs:1519](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1519) | require_permission | payroll.config.manage |
| `desktop_save_class_attendance` | [commands.rs:2764](../web-desktop/src-tauri/src/desktop/commands.rs#L2764) | require_permission | class_attendance.manage |
| `desktop_save_class_attendance_gabungan` | [commands.rs:2774](../web-desktop/src-tauri/src/desktop/commands.rs#L2774) | require_permission | class_attendance.manage |
| `desktop_save_face_template` | [commands.rs:1518](../web-desktop/src-tauri/src/desktop/commands.rs#L1518) | require_permission | face_template.manage |
| `desktop_save_file` | [commands.rs:1986](../web-desktop/src-tauri/src/desktop/commands.rs#L1986) | require_session | — |
| `desktop_save_id_card_template` | [commands.rs:2190](../web-desktop/src-tauri/src/desktop/commands.rs#L2190) | require_permission | employees.manage |
| `desktop_save_jp_rate` | [commands.rs:786](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L786) | require_permission | payroll.config.manage |
| `desktop_save_jp_settings` | [commands.rs:2823](../web-desktop/src-tauri/src/desktop/commands.rs#L2823) | require_permission | settings.manage |
| `desktop_save_lesson_period` | [commands.rs:2790](../web-desktop/src-tauri/src/desktop/commands.rs#L2790) | require_permission | settings.manage |
| `desktop_save_mail_config` | [commands.rs:980](../web-desktop/src-tauri/src/desktop/commands.rs#L980) | require_permission | settings.manage |
| `desktop_save_overtime_rule` | [commands.rs:437](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L437) | require_permission | payroll.config.manage |
| `desktop_save_overtime_rules` | [commands.rs:530](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L530) | require_permission | payroll.config.manage |
| `desktop_save_page_content` | [commands.rs:6590](../web-desktop/src-tauri/src/desktop/commands.rs#L6590) | require_permission | content.manage |
| `desktop_save_pajak_status_tidak_tetap` | [commands.rs:2770](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2770) | require_permission | payroll.config.manage |
| `desktop_save_payroll_component` | [commands.rs:1013](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1013) | require_permission | payroll.config.manage |
| `desktop_save_personnel_photo` | [commands.rs:5228](../web-desktop/src-tauri/src/desktop/commands.rs#L5228) | require_permission | kind.manage_permission() |
| `desktop_save_pmb_file` | [commands.rs:6078](../web-desktop/src-tauri/src/desktop/commands.rs#L6078) | require_permission | pmb.manage |
| `desktop_save_pmb_wave` | [commands.rs:5760](../web-desktop/src-tauri/src/desktop/commands.rs#L5760) | require_permission | pmb.manage |
| `desktop_save_salary_config` | [commands.rs:277](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L277) | require_permission | payroll.config.manage |
| `desktop_save_scores` | [commands.rs:6443](../web-desktop/src-tauri/src/desktop/commands.rs#L6443) | require_permission | grades.manage |
| `desktop_save_student` | [commands.rs:2667](../web-desktop/src-tauri/src/desktop/commands.rs#L2667) | require_permission | students.manage |
| `desktop_save_student_dapodik` | [commands.rs:6028](../web-desktop/src-tauri/src/desktop/commands.rs#L6028) | require_permission | pmb.manage, students.manage |
| `desktop_save_student_file` | [commands.rs:6125](../web-desktop/src-tauri/src/desktop/commands.rs#L6125) | require_permission | pmb.manage, students.manage |
| `desktop_save_tax_rule` | [commands.rs:1231](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1231) | require_permission | payroll.config.manage |
| `desktop_save_tax_rules` | [commands.rs:1323](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1323) | require_permission | payroll.config.manage |
| `desktop_save_teacher` | [commands.rs:2640](../web-desktop/src-tauri/src/desktop/commands.rs#L2640) | require_permission | teachers.manage |
| `desktop_save_teacher_overtime_policy` | [commands.rs:699](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L699) | require_permission | payroll.config.manage |
| `desktop_save_teaching_journal` | [commands.rs:2888](../web-desktop/src-tauri/src/desktop/commands.rs#L2888) | require_permission | teaching_journal.manage |
| `desktop_save_teaching_schedule` | [commands.rs:2585](../web-desktop/src-tauri/src/desktop/commands.rs#L2585) | require_permission | academic.manage |
| `desktop_save_telegram_config` | [commands.rs:5549](../web-desktop/src-tauri/src/desktop/commands.rs#L5549) | require_telegram_admin | settings.manage |
| `desktop_save_turso_config` | [commands.rs:2254](../web-desktop/src-tauri/src/desktop/commands.rs#L2254) | require_permission | settings.manage |
| `desktop_save_wa_config` | [commands.rs:5619](../web-desktop/src-tauri/src/desktop/commands.rs#L5619) | require_permission | notification.manage |
| `desktop_save_wa_templates` | [commands.rs:5602](../web-desktop/src-tauri/src/desktop/commands.rs#L5602) | require_permission | notification.template |
| `desktop_send_telegram_test` | [commands.rs:5571](../web-desktop/src-tauri/src/desktop/commands.rs#L5571) | require_telegram_admin | settings.manage |
| `desktop_send_test_mail` | [commands.rs:966](../web-desktop/src-tauri/src/desktop/commands.rs#L966) | require_permission | settings.manage |
| `desktop_set_active_academic_year` | [commands.rs:2457](../web-desktop/src-tauri/src/desktop/commands.rs#L2457) | require_permission | academic.manage |
| `desktop_set_employee_status` | [commands.rs:1314](../web-desktop/src-tauri/src/desktop/commands.rs#L1314) | require_permission | employees.manage |
| `desktop_set_role_permissions` | [commands.rs:1255](../web-desktop/src-tauri/src/desktop/commands.rs#L1255) | require_permission | roles.manage |
| `desktop_submit_qr_scan` | [commands.rs:1366](../web-desktop/src-tauri/src/desktop/commands.rs#L1366) | require_permission | scanner.use |
| `desktop_sync_now` | [commands.rs:1821](../web-desktop/src-tauri/src/desktop/commands.rs#L1821) | require_permission | sync.view |
| `desktop_test_turso_connection` | [commands.rs:2293](../web-desktop/src-tauri/src/desktop/commands.rs#L2293) | require_permission | settings.view |
| `desktop_transfer_banks` | [commands.rs:3936](../web-desktop/src-tauri/src/desktop/commands.rs#L3936) | require_session | — |
| `desktop_transfer_export` | [commands.rs:3985](../web-desktop/src-tauri/src/desktop/commands.rs#L3985) | require_permission | transfer::IZIN_UNDUH[0], transfer::IZIN_UNDUH[1] |
| `desktop_transfer_preview` | [commands.rs:3972](../web-desktop/src-tauri/src/desktop/commands.rs#L3972) | require_permission | transfer::IZIN_UNDUH[0], transfer::IZIN_UNDUH[1] |
| `desktop_transfer_settings` | [commands.rs:3946](../web-desktop/src-tauri/src/desktop/commands.rs#L3946) | require_permission, require_any_permission | &[transfer::IZIN_PENGATURAN, transfer::IZIN_UNDUH[0]], transfer::IZIN_PENGATURAN, transfer::IZIN_UNDUH[1] |
| `desktop_transfer_settings_save` | [commands.rs:3959](../web-desktop/src-tauri/src/desktop/commands.rs#L3959) | require_permission | transfer::IZIN_PENGATURAN |
| `desktop_transition_payroll_status` | [commands.rs:2523](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2523) | require_permission | required_permission |
| `desktop_trigger_generate_alfa` | [commands.rs:2119](../web-desktop/src-tauri/src/desktop/commands.rs#L2119) | require_permission | alfa.trigger |
| `desktop_uks_adopt` | [commands.rs:5091](../web-desktop/src-tauri/src/desktop/commands.rs#L5091) | require_any_permission | uks.record, uks.delete |
| `desktop_uks_delete` | [commands.rs:5080](../web-desktop/src-tauri/src/desktop/commands.rs#L5080) | require_permission | uks.delete |
| `desktop_uks_form_data` | [commands.rs:5055](../web-desktop/src-tauri/src/desktop/commands.rs#L5055) | require_permission | uks.record |
| `desktop_uks_list` | [commands.rs:5044](../web-desktop/src-tauri/src/desktop/commands.rs#L5044) | require_permission | uks.view |
| `desktop_uks_medicines` | [commands.rs:5100](../web-desktop/src-tauri/src/desktop/commands.rs#L5100) | require_permission | uks.view |
| `desktop_uks_open` | [commands.rs:5061](../web-desktop/src-tauri/src/desktop/commands.rs#L5061) | require_permission | uks.record |
| `desktop_uks_save` | [commands.rs:5070](../web-desktop/src-tauri/src/desktop/commands.rs#L5070) | require_permission | uks.record |
| `desktop_update_app_display_name` | [commands.rs:1802](../web-desktop/src-tauri/src/desktop/commands.rs#L1802) | require_permission | settings.manage |
| `desktop_update_attendance` | [commands.rs:1642](../web-desktop/src-tauri/src/desktop/commands.rs#L1642) | require_permission | history.edit |
| `desktop_update_company_profile` | [commands.rs:2172](../web-desktop/src-tauri/src/desktop/commands.rs#L2172) | require_permission | settings.manage |
| `desktop_update_counseling_case` | [commands.rs:5698](../web-desktop/src-tauri/src/desktop/commands.rs#L5698) | require_permission | counseling.manage |
| `desktop_update_employee` | [commands.rs:1304](../web-desktop/src-tauri/src/desktop/commands.rs#L1304) | require_permission | employees.manage |
| `desktop_update_geofence_settings` | [commands.rs:1746](../web-desktop/src-tauri/src/desktop/commands.rs#L1746) | require_permission | branding.manage |
| `desktop_update_holiday` | [commands.rs:2021](../web-desktop/src-tauri/src/desktop/commands.rs#L2021) | require_permission | holidays.manage |
| `desktop_update_holiday_whitelist` | [commands.rs:2062](../web-desktop/src-tauri/src/desktop/commands.rs#L2062) | require_permission | holidays.manage |
| `desktop_update_id_card` | [commands.rs:1723](../web-desktop/src-tauri/src/desktop/commands.rs#L1723) | require_permission | employees.manage |
| `desktop_update_operator` | [commands.rs:1202](../web-desktop/src-tauri/src/desktop/commands.rs#L1202) | require_permission | operators.manage |
| `desktop_update_pmb_status` | [commands.rs:5831](../web-desktop/src-tauri/src/desktop/commands.rs#L5831) | require_permission | pmb.manage |
| `desktop_update_role` | [commands.rs:1245](../web-desktop/src-tauri/src/desktop/commands.rs#L1245) | require_permission | roles.manage |
| `desktop_update_scan_security` | [commands.rs:1559](../web-desktop/src-tauri/src/desktop/commands.rs#L1559) | require_permission | settings.manage |
| `desktop_update_scanner_settings` | [commands.rs:1776](../web-desktop/src-tauri/src/desktop/commands.rs#L1776) | require_permission | branding.manage |
| `desktop_update_shift` | [commands.rs:1347](../web-desktop/src-tauri/src/desktop/commands.rs#L1347) | require_permission | shifts.manage |
| `desktop_upload_content_image` | [commands.rs:6601](../web-desktop/src-tauri/src/desktop/commands.rs#L6601) | require_permission | content.manage |

## Semua handler route

| Situs | Metode | URL | Penjaga | Izin | Asal | Batas laju |
|---|---|---|---|---|---|---|
| web-desktop | POST | [/api/academic/assignments](../web-desktop/src/app/api/academic/assignments/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/assignments/query](../web-desktop/src/app/api/academic/assignments/query/route.ts#L14) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/delete](../web-desktop/src/app/api/academic/attendance/delete/route.ts#L15) | requireWebPermission | class_attendance.delete | ya | — |
| web-desktop | POST | [/api/academic/attendance/detail/query](../web-desktop/src/app/api/academic/attendance/detail/query/route.ts#L15) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/reconciliation/query](../web-desktop/src/app/api/academic/attendance/reconciliation/query/route.ts#L14) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/roster/query](../web-desktop/src/app/api/academic/attendance/roster/query/route.ts#L15) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/save](../web-desktop/src/app/api/academic/attendance/save/route.ts#L18) | requireWebPermission | class_attendance.manage | ya | — |
| web-desktop | POST | [/api/academic/attendance/save-gabungan](../web-desktop/src/app/api/academic/attendance/save-gabungan/route.ts#L51) | requireWebPermission | class_attendance.manage | ya | — |
| web-desktop | POST | [/api/academic/attendance/sessions/query](../web-desktop/src/app/api/academic/attendance/sessions/query/route.ts#L17) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/classes](../web-desktop/src/app/api/academic/classes/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/classes/query](../web-desktop/src/app/api/academic/classes/query/route.ts#L14) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/counseling/cases/create](../web-desktop/src/app/api/academic/counseling/cases/create/route.ts#L18) | requireWebPermission | counseling.manage | ya | — |
| web-desktop | POST | [/api/academic/counseling/cases/delete](../web-desktop/src/app/api/academic/counseling/cases/delete/route.ts#L17) | requireWebPermission | counseling.delete | ya | — |
| web-desktop | POST | [/api/academic/counseling/cases/get](../web-desktop/src/app/api/academic/counseling/cases/get/route.ts#L17) | requireWebPermission | counseling.view | ya | — |
| web-desktop | POST | [/api/academic/counseling/cases/query](../web-desktop/src/app/api/academic/counseling/cases/query/route.ts#L18) | requireWebPermission | counseling.view | ya | — |
| web-desktop | POST | [/api/academic/counseling/cases/update](../web-desktop/src/app/api/academic/counseling/cases/update/route.ts#L18) | requireWebPermission | counseling.manage | ya | — |
| web-desktop | POST | [/api/academic/counseling/sessions/create](../web-desktop/src/app/api/academic/counseling/sessions/create/route.ts#L18) | requireWebPermission | counseling.manage | ya | — |
| web-desktop | POST | [/api/academic/counseling/sessions/delete](../web-desktop/src/app/api/academic/counseling/sessions/delete/route.ts#L17) | requireWebPermission | counseling.delete | ya | — |
| web-desktop | POST | [/api/academic/dashboard/metrics/query](../web-desktop/src/app/api/academic/dashboard/metrics/query/route.ts#L14) | requireWebPermission | attendance_dashboard.view | ya | — |
| web-desktop | POST | [/api/academic/departments](../web-desktop/src/app/api/academic/departments/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/departments/query](../web-desktop/src/app/api/academic/departments/query/route.ts#L13) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/grades/config](../web-desktop/src/app/api/academic/grades/config/route.ts#L20) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/delete](../web-desktop/src/app/api/academic/grades/delete/route.ts#L17) | requireWebPermission | grades.delete | ya | — |
| web-desktop | POST | [/api/academic/grades/delete-type](../web-desktop/src/app/api/academic/grades/delete-type/route.ts#L24) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/erapor](../web-desktop/src/app/api/academic/grades/erapor/route.ts#L26) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/get](../web-desktop/src/app/api/academic/grades/get/route.ts#L17) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/query](../web-desktop/src/app/api/academic/grades/query/route.ts#L31) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/recap](../web-desktop/src/app/api/academic/grades/recap/route.ts#L27) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/save](../web-desktop/src/app/api/academic/grades/save/route.ts#L18) | requireWebPermission | grades.manage | ya | — |
| web-desktop | POST | [/api/academic/grades/save-school-days](../web-desktop/src/app/api/academic/grades/save-school-days/route.ts#L29) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/save-type](../web-desktop/src/app/api/academic/grades/save-type/route.ts#L18) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/save-weights](../web-desktop/src/app/api/academic/grades/save-weights/route.ts#L29) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/scores](../web-desktop/src/app/api/academic/grades/scores/route.ts#L18) | requireWebPermission | grades.manage | ya | — |
| web-desktop | POST | [/api/academic/id-cards/backfill](../web-desktop/src/app/api/academic/id-cards/backfill/route.ts#L13) | requireWebPermission | employees.manage | ya | — |
| web-desktop | POST | [/api/academic/journal/delete](../web-desktop/src/app/api/academic/journal/delete/route.ts#L15) | requireWebPermission | teaching_journal.delete | ya | — |
| web-desktop | POST | [/api/academic/journal/query](../web-desktop/src/app/api/academic/journal/query/route.ts#L17) | requireWebPermission | teaching_journal.view | ya | — |
| web-desktop | POST | [/api/academic/journal/save](../web-desktop/src/app/api/academic/journal/save/route.ts#L15) | requireWebPermission | teaching_journal.manage | ya | — |
| web-desktop | POST | [/api/academic/ledger/delete](../web-desktop/src/app/api/academic/ledger/delete/route.ts#L15) | requireWebPermission | attendance_ledger.delete | ya | — |
| web-desktop | POST | [/api/academic/ledger/freeze](../web-desktop/src/app/api/academic/ledger/freeze/route.ts#L18) | requireWebPermission | attendance_ledger.manage | ya | — |
| web-desktop | POST | [/api/academic/ledger/preview](../web-desktop/src/app/api/academic/ledger/preview/route.ts#L15) | requireWebPermission | attendance_ledger.view | ya | — |
| web-desktop | POST | [/api/academic/ledger/query](../web-desktop/src/app/api/academic/ledger/query/route.ts#L15) | requireWebPermission | attendance_ledger.view | ya | — |
| web-desktop | POST | [/api/academic/periods](../web-desktop/src/app/api/academic/periods/route.ts#L27) | requireWebPermission | settings.manage, home.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/delete](../web-desktop/src/app/api/academic/pmb/files/delete/route.ts#L20) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/get](../web-desktop/src/app/api/academic/pmb/files/get/route.ts#L24) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/save](../web-desktop/src/app/api/academic/pmb/files/save/route.ts#L24) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/delete](../web-desktop/src/app/api/academic/pmb/registrants/delete/route.ts#L17) | requireWebPermission | pmb.delete | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/get](../web-desktop/src/app/api/academic/pmb/registrants/get/route.ts#L17) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment](../web-desktop/src/app/api/academic/pmb/registrants/payment/route.ts#L33) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment-cancel](../web-desktop/src/app/api/academic/pmb/registrants/payment-cancel/route.ts#L26) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment-deadline](../web-desktop/src/app/api/academic/pmb/registrants/payment-deadline/route.ts#L30) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/promote](../web-desktop/src/app/api/academic/pmb/registrants/promote/route.ts#L54) | requireWebPermission | pmb.promote, students.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/query](../web-desktop/src/app/api/academic/pmb/registrants/query/route.ts#L18) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/status](../web-desktop/src/app/api/academic/pmb/registrants/status/route.ts#L26) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/delete](../web-desktop/src/app/api/academic/pmb/waves/delete/route.ts#L17) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/query](../web-desktop/src/app/api/academic/pmb/waves/query/route.ts#L16) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/save](../web-desktop/src/app/api/academic/pmb/waves/save/route.ts#L18) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/schedules](../web-desktop/src/app/api/academic/schedules/route.ts#L25) | requireWebPermission | academic.manage, academic.view | ya | — |
| web-desktop | POST | [/api/academic/subjects](../web-desktop/src/app/api/academic/subjects/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/subjects/query](../web-desktop/src/app/api/academic/subjects/query/route.ts#L13) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/units](../web-desktop/src/app/api/academic/units/route.ts#L15) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/units/query](../web-desktop/src/app/api/academic/units/query/route.ts#L13) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/wali-credentials](../web-desktop/src/app/api/academic/wali-credentials/route.ts#L101) | requireWebPermission | students.view, students.reset_wali_password | ya | — |
| web-desktop | POST | [/api/academic/years](../web-desktop/src/app/api/academic/years/route.ts#L19) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/years/query](../web-desktop/src/app/api/academic/years/query/route.ts#L13) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/accounting/accounts/delete](../web-desktop/src/app/api/accounting/accounts/delete/route.ts#L20) | requireWebPermission | accounting.account.delete | ya | — |
| web-desktop | POST | [/api/accounting/accounts/query](../web-desktop/src/app/api/accounting/accounts/query/route.ts#L16) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/accounts/save](../web-desktop/src/app/api/accounting/accounts/save/route.ts#L17) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/accounting/close](../web-desktop/src/app/api/accounting/close/route.ts#L20) | requireWebPermission | accounting.close | ya | — |
| web-desktop | POST | [/api/accounting/close-decide](../web-desktop/src/app/api/accounting/close-decide/route.ts#L26) | requireWebPermission | accounting.close | ya | — |
| web-desktop | POST | [/api/accounting/close-notify](../web-desktop/src/app/api/accounting/close-notify/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/close-review](../web-desktop/src/app/api/accounting/close-review/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/close-revise](../web-desktop/src/app/api/accounting/close-revise/route.ts#L25) | requireWebPermission | accounting.close | ya | — |
| web-desktop | POST | [/api/accounting/close-status](../web-desktop/src/app/api/accounting/close-status/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/journals/get](../web-desktop/src/app/api/accounting/journals/get/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/journals/post](../web-desktop/src/app/api/accounting/journals/post/route.ts#L17) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/accounting/journals/query](../web-desktop/src/app/api/accounting/journals/query/route.ts#L26) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/journals/reverse](../web-desktop/src/app/api/accounting/journals/reverse/route.ts#L22) | requireWebPermission | accounting.reverse | ya | — |
| web-desktop | POST | [/api/accounting/ledger](../web-desktop/src/app/api/accounting/ledger/route.ts#L26) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/reopen](../web-desktop/src/app/api/accounting/reopen/route.ts#L20) | requireWebPermission | accounting.close | ya | — |
| web-desktop | POST | [/api/accounting/report-activity](../web-desktop/src/app/api/accounting/report-activity/route.ts#L22) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/report-cashflow](../web-desktop/src/app/api/accounting/report-cashflow/route.ts#L26) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/report-position](../web-desktop/src/app/api/accounting/report-position/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/accounting/trial-balance](../web-desktop/src/app/api/accounting/trial-balance/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/alfa/trigger](../web-desktop/src/app/api/alfa/trigger/route.ts#L14) | requireWebPermission | alfa.trigger | ya | — |
| web-desktop | POST | [/api/attendance-audit](../web-desktop/src/app/api/attendance-audit/route.ts#L13) | requireWebPermission | attendance_audit.view | ya | — |
| web-desktop | POST | [/api/attendance-audit/query](../web-desktop/src/app/api/attendance-audit/query/route.ts#L14) | requireWebPermission | attendance_audit.view | ya | — |
| web-desktop | DELETE | [/api/attendance-photos](../web-desktop/src/app/api/attendance-photos/route.ts#L34) | requireWebPermission | attendance_photo.delete | ya | — |
| web-desktop | POST | [/api/attendance-photos/query](../web-desktop/src/app/api/attendance-photos/query/route.ts#L42) | requireWebPermission | attendance_photo.view | ya | — |
| web-desktop | POST | [/api/auth/bootstrap](../web-desktop/src/app/api/auth/bootstrap/route.ts#L75) | publik: provisioning Superadmin pertama, dijaga KOS_SETUP_TOKEN | — | ya | ya |
| web-desktop | POST | [/api/auth/change-password](../web-desktop/src/app/api/auth/change-password/route.ts#L37) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/auth/login](../web-desktop/src/app/api/auth/login/route.ts#L49) | publik: login | — | ya | ya |
| web-desktop | POST | [/api/auth/provisioning-status](../web-desktop/src/app/api/auth/provisioning-status/route.ts#L45) | publik: layar login menanyakan status provisioning | — | ya | — |
| web-desktop | DELETE | [/api/auth/session](../web-desktop/src/app/api/auth/session/route.ts#L54) | publik: logout tanpa sesi tetap sah | — | ya | — |
| web-desktop | POST | [/api/auth/session](../web-desktop/src/app/api/auth/session/route.ts#L21) | publik: layar login menanyakan apakah sudah ada sesi | — | ya | — |
| web-desktop | POST | [/api/auth/two-factor](../web-desktop/src/app/api/auth/two-factor/route.ts#L82) | requireWebPermission, requireWebSession | two_factor.reset | ya | — |
| web-desktop | DELETE | [/api/backups](../web-desktop/src/app/api/backups/route.ts#L62) | requireWebPermission | action | ya | — |
| web-desktop | POST | [/api/backups](../web-desktop/src/app/api/backups/route.ts#L20) | requireWebPermission | backups.manage | ya | — |
| web-desktop | POST | [/api/backups/query](../web-desktop/src/app/api/backups/query/route.ts#L14) | requireWebPermission | backups.view | ya | — |
| web-desktop | POST | [/api/billing/account](../web-desktop/src/app/api/billing/account/route.ts#L24) | requireAnyWebPermission | billing.collect, billing.view | ya | — |
| web-desktop | POST | [/api/billing/cancel](../web-desktop/src/app/api/billing/cancel/route.ts#L25) | requireWebPermission | billing.cancel | ya | — |
| web-desktop | POST | [/api/billing/cancel-payment](../web-desktop/src/app/api/billing/cancel-payment/route.ts#L25) | requireWebPermission | billing.cancel | ya | — |
| web-desktop | POST | [/api/billing/delete-rate](../web-desktop/src/app/api/billing/delete-rate/route.ts#L20) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/discounts](../web-desktop/src/app/api/billing/discounts/route.ts#L16) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/issue](../web-desktop/src/app/api/billing/issue/route.ts#L28) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/list](../web-desktop/src/app/api/billing/list/route.ts#L28) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/master](../web-desktop/src/app/api/billing/master/route.ts#L16) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/move-to-deposit](../web-desktop/src/app/api/billing/move-to-deposit/route.ts#L25) | requireWebPermission | billing.cancel | ya | — |
| web-desktop | POST | [/api/billing/pay](../web-desktop/src/app/api/billing/pay/route.ts#L18) | requireWebPermission | billing.collect | ya | — |
| web-desktop | POST | [/api/billing/payment-detail](../web-desktop/src/app/api/billing/payment-detail/route.ts#L24) | requireAnyWebPermission | billing.view, billing.collect | ya | — |
| web-desktop | POST | [/api/billing/payments](../web-desktop/src/app/api/billing/payments/route.ts#L26) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/preview](../web-desktop/src/app/api/billing/preview/route.ts#L27) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/recap-receipts](../web-desktop/src/app/api/billing/recap-receipts/route.ts#L20) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/recap-rombel](../web-desktop/src/app/api/billing/recap-rombel/route.ts#L25) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/remind](../web-desktop/src/app/api/billing/remind/route.ts#L27) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/remind-auto](../web-desktop/src/app/api/billing/remind-auto/route.ts#L20) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/review](../web-desktop/src/app/api/billing/review/route.ts#L20) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/save-discount](../web-desktop/src/app/api/billing/save-discount/route.ts#L17) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/save-portal](../web-desktop/src/app/api/billing/save-portal/route.ts#L20) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/save-rate](../web-desktop/src/app/api/billing/save-rate/route.ts#L17) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/save-series](../web-desktop/src/app/api/billing/save-series/route.ts#L26) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/save-type](../web-desktop/src/app/api/billing/save-type/route.ts#L17) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/series](../web-desktop/src/app/api/billing/series/route.ts#L20) | requireAnyWebPermission | billing.view, billing.collect | ya | — |
| web-desktop | POST | [/api/billing/students](../web-desktop/src/app/api/billing/students/route.ts#L16) | requireAnyWebPermission | billing.manage, billing.collect | ya | — |
| web-desktop | POST | [/api/content/articles/delete](../web-desktop/src/app/api/content/articles/delete/route.ts#L17) | requireWebPermission | content.delete | ya | — |
| web-desktop | POST | [/api/content/articles/get](../web-desktop/src/app/api/content/articles/get/route.ts#L17) | requireWebPermission | content.view | ya | — |
| web-desktop | POST | [/api/content/articles/query](../web-desktop/src/app/api/content/articles/query/route.ts#L18) | requireWebPermission | content.view | ya | — |
| web-desktop | POST | [/api/content/articles/save](../web-desktop/src/app/api/content/articles/save/route.ts#L18) | requireWebPermission | content.manage | ya | — |
| web-desktop | POST | [/api/content/images/query](../web-desktop/src/app/api/content/images/query/route.ts#L26) | requireWebPermission | content.view | ya | — |
| web-desktop | POST | [/api/content/images/upload](../web-desktop/src/app/api/content/images/upload/route.ts#L22) | requireWebPermission | content.manage | ya | — |
| web-desktop | POST | [/api/content/pages/query](../web-desktop/src/app/api/content/pages/query/route.ts#L17) | requireWebPermission | content.view | ya | — |
| web-desktop | POST | [/api/content/pages/save](../web-desktop/src/app/api/content/pages/save/route.ts#L18) | requireWebPermission | content.manage | ya | — |
| web-desktop | POST | [/api/corrections](../web-desktop/src/app/api/corrections/route.ts#L18) | requireWebPermission | corrections.manage | ya | — |
| web-desktop | POST | [/api/corrections/query](../web-desktop/src/app/api/corrections/query/route.ts#L14) | requireWebPermission | corrections.view | ya | — |
| web-desktop | POST | [/api/dashboard/query](../web-desktop/src/app/api/dashboard/query/route.ts#L24) | requireWebPermission | dashboard.view, dashboard.export | ya | — |
| web-desktop | PATCH | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L114) | prepare | employees.manage | **tidak** | — |
| web-desktop | POST | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L97) | prepare | employees.manage | **tidak** | — |
| web-desktop | PUT | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L134) | prepare | employees.manage | **tidak** | — |
| web-desktop | POST | [/api/employees/identity-history/query](../web-desktop/src/app/api/employees/identity-history/query/route.ts#L28) | requireWebPermission | employees.view | ya | — |
| web-desktop | POST | [/api/employees/query](../web-desktop/src/app/api/employees/query/route.ts#L21) | requireWebPermission | employees.view | ya | — |
| web-desktop | DELETE | [/api/face-template](../web-desktop/src/app/api/face-template/route.ts#L105) | requireWebPermission | face_template.manage | ya | — |
| web-desktop | POST | [/api/face-template](../web-desktop/src/app/api/face-template/route.ts#L33) | requireWebPermission | face_template.view | ya | — |
| web-desktop | PUT | [/api/face-template](../web-desktop/src/app/api/face-template/route.ts#L63) | requireWebPermission | face_template.manage | ya | — |
| web-desktop | DELETE | [/api/history](../web-desktop/src/app/api/history/route.ts#L61) | requireWebPermission | history.delete | ya | — |
| web-desktop | PATCH | [/api/history](../web-desktop/src/app/api/history/route.ts#L19) | requireWebPermission | history.edit | ya | — |
| web-desktop | DELETE | [/api/holidays](../web-desktop/src/app/api/holidays/route.ts#L106) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | PATCH | [/api/holidays](../web-desktop/src/app/api/holidays/route.ts#L65) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | POST | [/api/holidays](../web-desktop/src/app/api/holidays/route.ts#L49) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | POST | [/api/holidays/bulk](../web-desktop/src/app/api/holidays/bulk/route.ts#L17) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | POST | [/api/holidays/query](../web-desktop/src/app/api/holidays/query/route.ts#L13) | requireWebPermission | holidays.view | ya | — |
| web-desktop | DELETE | [/api/holidays/whitelist](../web-desktop/src/app/api/holidays/whitelist/route.ts#L81) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | PATCH | [/api/holidays/whitelist](../web-desktop/src/app/api/holidays/whitelist/route.ts#L65) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | POST | [/api/holidays/whitelist](../web-desktop/src/app/api/holidays/whitelist/route.ts#L50) | requireWebPermission | holidays.manage | ya | — |
| web-desktop | POST | [/api/holidays/whitelist/query](../web-desktop/src/app/api/holidays/whitelist/query/route.ts#L15) | requireWebPermission | holidays.view | ya | — |
| web-desktop | PUT | [/api/id-cards](../web-desktop/src/app/api/id-cards/route.ts#L17) | requireWebPermission | employees.manage | ya | — |
| web-desktop | POST | [/api/id-cards/query](../web-desktop/src/app/api/id-cards/query/route.ts#L13) | requireWebPermission | employees.manage | ya | — |
| web-desktop | POST | [/api/id-cards/templates](../web-desktop/src/app/api/id-cards/templates/route.ts#L25) | requireWebPermission | employees.manage | ya | — |
| web-desktop | PUT | [/api/id-cards/templates](../web-desktop/src/app/api/id-cards/templates/route.ts#L40) | prepare | employees.manage | **tidak** | — |
| web-desktop | POST | [/api/id-cards/templates/query](../web-desktop/src/app/api/id-cards/templates/query/route.ts#L14) | requireWebPermission | employees.manage | ya | — |
| web-desktop | POST | [/api/installment/close](../web-desktop/src/app/api/installment/close/route.ts#L25) | requireWebPermission | installment.cancel | ya | — |
| web-desktop | POST | [/api/installment/payment](../web-desktop/src/app/api/installment/payment/route.ts#L21) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/installment/payment-cancel](../web-desktop/src/app/api/installment/payment-cancel/route.ts#L25) | requireWebPermission | installment.cancel | ya | — |
| web-desktop | POST | [/api/installment/query](../web-desktop/src/app/api/installment/query/route.ts#L20) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/installment/reapprove](../web-desktop/src/app/api/installment/reapprove/route.ts#L21) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/inventory/code-prefixes](../web-desktop/src/app/api/inventory/code-prefixes/route.ts#L22) | requireWebPermission | inventory.manage | ya | — |
| web-desktop | POST | [/api/inventory/column](../web-desktop/src/app/api/inventory/column/route.ts#L20) | requireWebPermission | inventory.manage | ya | — |
| web-desktop | POST | [/api/inventory/column/delete](../web-desktop/src/app/api/inventory/column/delete/route.ts#L20) | requireWebPermission | inventory.column.delete | ya | — |
| web-desktop | POST | [/api/inventory/document](../web-desktop/src/app/api/inventory/document/route.ts#L20) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/item](../web-desktop/src/app/api/inventory/item/route.ts#L20) | requireWebPermission | inventory.manage | ya | — |
| web-desktop | POST | [/api/inventory/item/delete](../web-desktop/src/app/api/inventory/item/delete/route.ts#L20) | requireWebPermission | inventory.item.delete | ya | — |
| web-desktop | POST | [/api/inventory/journal](../web-desktop/src/app/api/inventory/journal/route.ts#L21) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/inventory/journal/query](../web-desktop/src/app/api/inventory/journal/query/route.ts#L22) | requireWebPermission | accounting.view | ya | — |
| web-desktop | POST | [/api/inventory/loans](../web-desktop/src/app/api/inventory/loans/route.ts#L20) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/mutation](../web-desktop/src/app/api/inventory/mutation/route.ts#L21) | requireWebPermission | izinUntukAlasan | ya | — |
| web-desktop | POST | [/api/inventory/mutation/cancel](../web-desktop/src/app/api/inventory/mutation/cancel/route.ts#L22) | requireWebPermission | inventory.adjust | ya | — |
| web-desktop | POST | [/api/inventory/opname](../web-desktop/src/app/api/inventory/opname/route.ts#L20) | requireWebPermission | inventory.adjust | ya | — |
| web-desktop | POST | [/api/inventory/opname-history](../web-desktop/src/app/api/inventory/opname-history/route.ts#L20) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/procurement](../web-desktop/src/app/api/inventory/procurement/route.ts#L22) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/query](../web-desktop/src/app/api/inventory/query/route.ts#L20) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/receipt](../web-desktop/src/app/api/inventory/receipt/route.ts#L26) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/receipt/photo](../web-desktop/src/app/api/inventory/receipt/photo/route.ts#L20) | requireAnyWebPermission | inventory.view, accounting.view | ya | — |
| web-desktop | POST | [/api/inventory/recipients](../web-desktop/src/app/api/inventory/recipients/route.ts#L20) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/request](../web-desktop/src/app/api/inventory/request/route.ts#L21) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/request/cancel](../web-desktop/src/app/api/inventory/request/cancel/route.ts#L25) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/request/close](../web-desktop/src/app/api/inventory/request/close/route.ts#L25) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/request/decide](../web-desktop/src/app/api/inventory/request/decide/route.ts#L21) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/inventory/request/query](../web-desktop/src/app/api/inventory/request/query/route.ts#L25) | requireAnyWebPermission | inventory.view, accounting.view | ya | — |
| web-desktop | POST | [/api/inventory/service](../web-desktop/src/app/api/inventory/service/route.ts#L21) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/service/cancel](../web-desktop/src/app/api/inventory/service/cancel/route.ts#L25) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/service/close](../web-desktop/src/app/api/inventory/service/close/route.ts#L21) | requireWebPermission | inventory.record | ya | — |
| web-desktop | POST | [/api/inventory/service/query](../web-desktop/src/app/api/inventory/service/query/route.ts#L26) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/stock-card](../web-desktop/src/app/api/inventory/stock-card/route.ts#L27) | requireWebPermission | inventory.view | ya | — |
| web-desktop | POST | [/api/inventory/units/register](../web-desktop/src/app/api/inventory/units/register/route.ts#L20) | requireWebPermission | inventory.manage | ya | — |
| web-desktop | POST | [/api/inventory/units/save](../web-desktop/src/app/api/inventory/units/save/route.ts#L20) | requireWebPermission | inventory.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/attention/query](../web-desktop/src/app/api/kepegawaian/attention/query/route.ts#L25) | requireAnyWebPermission, requireWebSession | IZIN_PENGINGAT | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/certification](../web-desktop/src/app/api/kepegawaian/certification/route.ts#L47) | requireWebPermission | teachers.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/certification](../web-desktop/src/app/api/kepegawaian/certification/route.ts#L22) | requireWebPermission | teachers.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/contracts](../web-desktop/src/app/api/kepegawaian/contracts/route.ts#L18) | requireWebPermission | hr.contract.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/contracts/cancel](../web-desktop/src/app/api/kepegawaian/contracts/cancel/route.ts#L18) | requireWebPermission | hr.contract.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/contracts/query](../web-desktop/src/app/api/kepegawaian/contracts/query/route.ts#L16) | requireAnyWebPermission | employees.view, teachers.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/document-types](../web-desktop/src/app/api/kepegawaian/document-types/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/documents](../web-desktop/src/app/api/kepegawaian/documents/route.ts#L41) | requireWebPermission | hr.document.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/documents](../web-desktop/src/app/api/kepegawaian/documents/route.ts#L18) | requireWebPermission | hr.document.manage | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/documents/file](../web-desktop/src/app/api/kepegawaian/documents/file/route.ts#L50) | requireWebPermission | hr.document.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/documents/file](../web-desktop/src/app/api/kepegawaian/documents/file/route.ts#L25) | requireWebPermission | hr.document.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/documents/file/query](../web-desktop/src/app/api/kepegawaian/documents/file/query/route.ts#L18) | requireWebPermission | hr.document.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/documents/query](../web-desktop/src/app/api/kepegawaian/documents/query/route.ts#L28) | requireAnyWebPermission | hr.document.view, hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/duties](../web-desktop/src/app/api/kepegawaian/duties/route.ts#L18) | requireWebPermission | hr.duty.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/duties/cancel](../web-desktop/src/app/api/kepegawaian/duties/cancel/route.ts#L18) | requireWebPermission | hr.duty.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/duties/query](../web-desktop/src/app/api/kepegawaian/duties/query/route.ts#L16) | requireAnyWebPermission | employees.view, teachers.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/duty-type](../web-desktop/src/app/api/kepegawaian/duty-type/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/education](../web-desktop/src/app/api/kepegawaian/education/route.ts#L45) | requireWebPermission | teachers.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/education](../web-desktop/src/app/api/kepegawaian/education/route.ts#L22) | requireWebPermission | teachers.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/letters/query](../web-desktop/src/app/api/kepegawaian/letters/query/route.ts#L23) | requireAnyWebPermission | hr.duty.manage, hr.warning.view, hr.offboard.view, hr.performance.view, hr.performance.finalize | ya | — |
| web-desktop | POST | [/api/kepegawaian/letters/settings](../web-desktop/src/app/api/kepegawaian/letters/settings/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/master/delete](../web-desktop/src/app/api/kepegawaian/master/delete/route.ts#L19) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/apply](../web-desktop/src/app/api/kepegawaian/offboarding/apply/route.ts#L22) | requireWebPermission | hr.offboard.decide | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/cancel](../web-desktop/src/app/api/kepegawaian/offboarding/cancel/route.ts#L19) | requireWebPermission | hr.offboard.decide | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/detail](../web-desktop/src/app/api/kepegawaian/offboarding/detail/route.ts#L22) | requireAnyWebPermission | hr.offboard.view, hr.offboard.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/query](../web-desktop/src/app/api/kepegawaian/offboarding/query/route.ts#L19) | requireAnyWebPermission | hr.offboard.view, hr.offboard.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/reasons](../web-desktop/src/app/api/kepegawaian/offboarding/reasons/route.ts#L22) | requireWebPermission | hr.offboard.decide | ya | — |
| web-desktop | POST | [/api/kepegawaian/offboarding/save](../web-desktop/src/app/api/kepegawaian/offboarding/save/route.ts#L23) | requireWebPermission | hr.offboard.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/org/query](../web-desktop/src/app/api/kepegawaian/org/query/route.ts#L16) | requireAnyWebPermission | employees.view, teachers.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/decide](../web-desktop/src/app/api/kepegawaian/performance/decide/route.ts#L19) | requireAnyWebPermission | hr.performance.assess, hr.performance.finalize | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/detail](../web-desktop/src/app/api/kepegawaian/performance/detail/route.ts#L19) | requireAnyWebPermission | hr.performance.view, hr.performance.assess, hr.performance.finalize | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/query](../web-desktop/src/app/api/kepegawaian/performance/query/route.ts#L19) | requireAnyWebPermission | hr.performance.view, hr.performance.assess, hr.performance.finalize | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/save](../web-desktop/src/app/api/kepegawaian/performance/save/route.ts#L19) | requireAnyWebPermission | hr.performance.assess, hr.performance.finalize | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/settings](../web-desktop/src/app/api/kepegawaian/performance/settings/route.ts#L19) | requireWebPermission | hr.performance.config | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/template-save](../web-desktop/src/app/api/kepegawaian/performance/template-save/route.ts#L22) | requireWebPermission | hr.performance.config | ya | — |
| web-desktop | POST | [/api/kepegawaian/performance/templates](../web-desktop/src/app/api/kepegawaian/performance/templates/route.ts#L19) | requireAnyWebPermission | hr.performance.view, hr.performance.assess, hr.performance.finalize, hr.performance.config | ya | — |
| web-desktop | POST | [/api/kepegawaian/position](../web-desktop/src/app/api/kepegawaian/position/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/profile/finance](../web-desktop/src/app/api/kepegawaian/profile/finance/route.ts#L18) | requireWebPermission | hr.finance.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/profile/personal](../web-desktop/src/app/api/kepegawaian/profile/personal/route.ts#L18) | requireWebPermission | hr.personal.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/profile/query](../web-desktop/src/app/api/kepegawaian/profile/query/route.ts#L24) | requireAnyWebPermission | hr.personal.view, hr.finance.view, teachers.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/ptk/query](../web-desktop/src/app/api/kepegawaian/ptk/query/route.ts#L17) | requireWebPermission | teachers.view | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/recruitment/applicants/delete](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/delete/route.ts#L19) | requireWebPermission | hr.recruit.delete | ya | — |
| web-desktop | DELETE | [/api/kepegawaian/recruitment/applicants/file](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/file/route.ts#L53) | requireWebPermission | hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/file](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/file/route.ts#L28) | requireWebPermission | hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/file/query](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/file/query/route.ts#L19) | requireAnyWebPermission | hr.recruit.view, hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/hire](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/hire/route.ts#L26) | requireWebPermission | hr.recruit.manage, hr.contract.manage, izinPersonil | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/query](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/query/route.ts#L19) | requireAnyWebPermission | hr.recruit.view, hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/save](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/save/route.ts#L19) | requireWebPermission | hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/applicants/stage](../web-desktop/src/app/api/kepegawaian/recruitment/applicants/stage/route.ts#L19) | requireWebPermission | hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/cleanup](../web-desktop/src/app/api/kepegawaian/recruitment/cleanup/route.ts#L19) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/vacancies/query](../web-desktop/src/app/api/kepegawaian/recruitment/vacancies/query/route.ts#L19) | requireAnyWebPermission | hr.recruit.view, hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/recruitment/vacancies/save](../web-desktop/src/app/api/kepegawaian/recruitment/vacancies/save/route.ts#L19) | requireWebPermission | hr.recruit.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/decide](../web-desktop/src/app/api/kepegawaian/reimburse/decide/route.ts#L19) | requireAnyWebPermission | hr.reimburse.decide, hr.reimburse.submit | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/file](../web-desktop/src/app/api/kepegawaian/reimburse/file/route.ts#L22) | requireWebPermission | hr.reimburse.submit | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/file/query](../web-desktop/src/app/api/kepegawaian/reimburse/file/query/route.ts#L19) | requireAnyWebPermission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/pay](../web-desktop/src/app/api/kepegawaian/reimburse/pay/route.ts#L19) | requireWebPermission | hr.reimburse.pay | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/pay/cancel](../web-desktop/src/app/api/kepegawaian/reimburse/pay/cancel/route.ts#L19) | requireWebPermission | hr.reimburse.pay | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/query](../web-desktop/src/app/api/kepegawaian/reimburse/query/route.ts#L19) | requireAnyWebPermission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/save](../web-desktop/src/app/api/kepegawaian/reimburse/save/route.ts#L19) | requireWebPermission | hr.reimburse.submit | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/types/query](../web-desktop/src/app/api/kepegawaian/reimburse/types/query/route.ts#L17) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/kepegawaian/reimburse/types/save](../web-desktop/src/app/api/kepegawaian/reimburse/types/save/route.ts#L19) | requireWebPermission | hr.reimburse.config | ya | — |
| web-desktop | POST | [/api/kepegawaian/section](../web-desktop/src/app/api/kepegawaian/section/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/section/merge](../web-desktop/src/app/api/kepegawaian/section/merge/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/settings](../web-desktop/src/app/api/kepegawaian/settings/route.ts#L18) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/teaching-load/query](../web-desktop/src/app/api/kepegawaian/teaching-load/query/route.ts#L19) | requireWebPermission | teachers.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/training/certificate](../web-desktop/src/app/api/kepegawaian/training/certificate/route.ts#L27) | requireWebPermission | hr.training.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/training/certificate/file/query](../web-desktop/src/app/api/kepegawaian/training/certificate/file/query/route.ts#L19) | requireAnyWebPermission | hr.training.view, hr.training.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/training/participants](../web-desktop/src/app/api/kepegawaian/training/participants/route.ts#L19) | requireWebPermission | hr.training.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/training/query](../web-desktop/src/app/api/kepegawaian/training/query/route.ts#L19) | requireAnyWebPermission | hr.training.view, hr.training.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/training/save](../web-desktop/src/app/api/kepegawaian/training/save/route.ts#L19) | requireWebPermission | hr.training.manage | ya | — |
| web-desktop | POST | [/api/kepegawaian/warnings/query](../web-desktop/src/app/api/kepegawaian/warnings/query/route.ts#L19) | requireWebPermission | hr.warning.view | ya | — |
| web-desktop | POST | [/api/kepegawaian/warnings/revoke](../web-desktop/src/app/api/kepegawaian/warnings/revoke/route.ts#L19) | requireWebPermission | hr.warning.cancel | ya | — |
| web-desktop | POST | [/api/kepegawaian/warnings/save](../web-desktop/src/app/api/kepegawaian/warnings/save/route.ts#L22) | requireWebPermission | hr.warning.manage | ya | — |
| web-public | GET | [/api/konten/berita/[slug]/gambar](../web-public/src/app/api/konten/berita/[slug]/gambar/route.ts#L22) | publik: gambar sampul berita situs publik | — | **tidak** | — |
| web-public | GET | [/api/konten/gambar/[id]](../web-public/src/app/api/konten/gambar/[id]/route.ts#L15) | publik: gambar konten situs publik | — | **tidak** | — |
| web-desktop | POST | [/api/license/install](../web-desktop/src/app/api/license/install/route.ts#L43) | publik: aktivasi saat lisensi belum aktif; mengganti lisensi aktif menuntut Superadmin | — | ya | — |
| web-desktop | POST | [/api/license/status](../web-desktop/src/app/api/license/status/route.ts#L40) | publik: layar aktivasi lisensi tampil sebelum login | — | ya | — |
| web-desktop | POST | [/api/loans/decide](../web-desktop/src/app/api/loans/decide/route.ts#L26) | requireWebPermission | loan.approve | ya | — |
| web-desktop | POST | [/api/loans/defer](../web-desktop/src/app/api/loans/defer/route.ts#L26) | requireWebPermission | loan.manage | ya | — |
| web-desktop | POST | [/api/loans/detail](../web-desktop/src/app/api/loans/detail/route.ts#L22) | requireWebPermission | loan.view | ya | — |
| web-desktop | POST | [/api/loans/pay-off](../web-desktop/src/app/api/loans/pay-off/route.ts#L26) | requireWebPermission | loan.manage | ya | — |
| web-desktop | POST | [/api/loans/people](../web-desktop/src/app/api/loans/people/route.ts#L16) | requireWebPermission | loan.manage | ya | — |
| web-desktop | POST | [/api/loans/query](../web-desktop/src/app/api/loans/query/route.ts#L16) | requireWebPermission | loan.view | ya | — |
| web-desktop | POST | [/api/loans/save](../web-desktop/src/app/api/loans/save/route.ts#L17) | requireWebPermission | loan.manage | ya | — |
| web-desktop | POST | [/api/loans/undefer](../web-desktop/src/app/api/loans/undefer/route.ts#L20) | requireWebPermission | loan.manage | ya | — |
| web-desktop | POST | [/api/notifications/wa/cancel](../web-desktop/src/app/api/notifications/wa/cancel/route.ts#L17) | requireWebPermission | notification.delete | ya | — |
| web-desktop | POST | [/api/notifications/wa/config/query](../web-desktop/src/app/api/notifications/wa/config/query/route.ts#L16) | requireWebPermission | notification.view | ya | — |
| web-desktop | POST | [/api/notifications/wa/config/save](../web-desktop/src/app/api/notifications/wa/config/save/route.ts#L18) | requireWebPermission | notification.manage | ya | — |
| web-desktop | POST | [/api/notifications/wa/drain](../web-desktop/src/app/api/notifications/wa/drain/route.ts#L20) | requireWebPermission | notification.send | ya | — |
| web-desktop | POST | [/api/notifications/wa/query](../web-desktop/src/app/api/notifications/wa/query/route.ts#L18) | requireWebPermission | notification.view | ya | — |
| web-desktop | POST | [/api/notifications/wa/queue](../web-desktop/src/app/api/notifications/wa/queue/route.ts#L18) | requireWebPermission | notification.manage | ya | — |
| web-desktop | POST | [/api/notifications/wa/templates/query](../web-desktop/src/app/api/notifications/wa/templates/query/route.ts#L16) | requireWebPermission | notification.view | ya | — |
| web-desktop | POST | [/api/notifications/wa/templates/save](../web-desktop/src/app/api/notifications/wa/templates/save/route.ts#L17) | requireWebPermission | notification.template | ya | — |
| web-desktop | POST | [/api/offline-import](../web-desktop/src/app/api/offline-import/route.ts#L18) | requireWebPermission | corrections.manage | ya | — |
| web-desktop | POST | [/api/offline-import/query](../web-desktop/src/app/api/offline-import/query/route.ts#L14) | requireWebPermission | corrections.view | ya | — |
| web-desktop | DELETE | [/api/operational](../web-desktop/src/app/api/operational/route.ts#L16) | requireWebPermission | operational.delete | ya | — |
| web-desktop | DELETE | [/api/operators](../web-desktop/src/app/api/operators/route.ts#L77) | prepareMutation | operators.manage | **tidak** | — |
| web-desktop | PATCH | [/api/operators](../web-desktop/src/app/api/operators/route.ts#L61) | prepareMutation | operators.manage | **tidak** | — |
| web-desktop | POST | [/api/operators](../web-desktop/src/app/api/operators/route.ts#L47) | prepareMutation | operators.manage | **tidak** | — |
| web-desktop | POST | [/api/operators/query](../web-desktop/src/app/api/operators/query/route.ts#L13) | requireWebPermission | operators.view | ya | — |
| web-desktop | POST | [/api/password-reset](../web-desktop/src/app/api/password-reset/route.ts#L93) | publik: lupa password, dijaga rate limit | — | ya | ya |
| web-desktop | DELETE | [/api/password-reset/history](../web-desktop/src/app/api/password-reset/history/route.ts#L33) | requireWebPermission | password_reset.delete | ya | — |
| web-desktop | POST | [/api/password-reset/history/approve](../web-desktop/src/app/api/password-reset/history/approve/route.ts#L34) | requireWebPermission | password_reset.approve | ya | — |
| web-desktop | POST | [/api/password-reset/history/query](../web-desktop/src/app/api/password-reset/history/query/route.ts#L39) | requireWebPermission | password_reset.view | ya | — |
| web-desktop | DELETE | [/api/payroll/config/bpjs](../web-desktop/src/app/api/payroll/config/bpjs/route.ts#L82) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/bpjs](../web-desktop/src/app/api/payroll/config/bpjs/route.ts#L17) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/bpjs](../web-desktop/src/app/api/payroll/config/bpjs/route.ts#L32) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | DELETE | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L158) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L44) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L59) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | DELETE | [/api/payroll/config/jp-rates](../web-desktop/src/app/api/payroll/config/jp-rates/route.ts#L128) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/jp-rates](../web-desktop/src/app/api/payroll/config/jp-rates/route.ts#L17) | requireWebPermission | payroll.view | ya | — |
| web-desktop | PUT | [/api/payroll/config/jp-rates](../web-desktop/src/app/api/payroll/config/jp-rates/route.ts#L42) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | DELETE | [/api/payroll/config/overtime](../web-desktop/src/app/api/payroll/config/overtime/route.ts#L84) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/overtime](../web-desktop/src/app/api/payroll/config/overtime/route.ts#L16) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/overtime](../web-desktop/src/app/api/payroll/config/overtime/route.ts#L31) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/pajak-status](../web-desktop/src/app/api/payroll/config/pajak-status/route.ts#L28) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/pajak-status/query](../web-desktop/src/app/api/payroll/config/pajak-status/query/route.ts#L20) | requireWebPermission | payroll.view | ya | — |
| web-desktop | DELETE | [/api/payroll/config/salary](../web-desktop/src/app/api/payroll/config/salary/route.ts#L125) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/salary](../web-desktop/src/app/api/payroll/config/salary/route.ts#L22) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/salary](../web-desktop/src/app/api/payroll/config/salary/route.ts#L49) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | DELETE | [/api/payroll/config/tax](../web-desktop/src/app/api/payroll/config/tax/route.ts#L83) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/tax](../web-desktop/src/app/api/payroll/config/tax/route.ts#L17) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/tax](../web-desktop/src/app/api/payroll/config/tax/route.ts#L32) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/teacher-overtime](../web-desktop/src/app/api/payroll/config/teacher-overtime/route.ts#L20) | requireWebPermission | payroll.view | ya | — |
| web-desktop | PUT | [/api/payroll/config/teacher-overtime](../web-desktop/src/app/api/payroll/config/teacher-overtime/route.ts#L42) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/rapel/cancel](../web-desktop/src/app/api/payroll/rapel/cancel/route.ts#L25) | requireWebPermission | payroll.rapel.manage | ya | — |
| web-desktop | POST | [/api/payroll/rapel/detect](../web-desktop/src/app/api/payroll/rapel/detect/route.ts#L25) | requireWebPermission | payroll.rapel.manage | ya | — |
| web-desktop | POST | [/api/payroll/rapel/query](../web-desktop/src/app/api/payroll/rapel/query/route.ts#L16) | requireWebPermission | payroll.view | ya | — |
| web-desktop | POST | [/api/payroll/rapel/save](../web-desktop/src/app/api/payroll/rapel/save/route.ts#L35) | requireWebPermission | payroll.rapel.manage | ya | — |
| web-desktop | POST | [/api/payroll/recap](../web-desktop/src/app/api/payroll/recap/route.ts#L23) | requireWebPermission | payroll.view | ya | — |
| web-desktop | POST | [/api/payroll/reports/a1/query](../web-desktop/src/app/api/payroll/reports/a1/query/route.ts#L19) | requireWebPermission | IZIN_LAPOR | ya | — |
| web-desktop | POST | [/api/payroll/reports/bpjs/query](../web-desktop/src/app/api/payroll/reports/bpjs/query/route.ts#L19) | requireWebPermission | IZIN_LAPOR | ya | — |
| web-desktop | POST | [/api/payroll/reports/pph/query](../web-desktop/src/app/api/payroll/reports/pph/query/route.ts#L19) | requireWebPermission | IZIN_LAPOR | ya | — |
| web-desktop | POST | [/api/payroll/reports/setting/query](../web-desktop/src/app/api/payroll/reports/setting/query/route.ts#L22) | requireWebPermission | IZIN_PEMOTONG | ya | — |
| web-desktop | POST | [/api/payroll/reports/setting/save](../web-desktop/src/app/api/payroll/reports/setting/save/route.ts#L19) | requireWebPermission | IZIN_PEMOTONG | ya | — |
| web-desktop | PATCH | [/api/payroll/runs](../web-desktop/src/app/api/payroll/runs/route.ts#L253) | requireWebPermission | requiredPermission | ya | — |
| web-desktop | POST | [/api/payroll/runs](../web-desktop/src/app/api/payroll/runs/route.ts#L43) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/runs](../web-desktop/src/app/api/payroll/runs/route.ts#L94) | requireWebPermission | payroll.run.create | ya | — |
| web-desktop | POST | [/api/payroll/transfer/banks/query](../web-desktop/src/app/api/payroll/transfer/banks/query/route.ts#L19) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/payroll/transfer/export](../web-desktop/src/app/api/payroll/transfer/export/route.ts#L19) | requireWebPermission | IZIN_UNDUH | ya | — |
| web-desktop | POST | [/api/payroll/transfer/preview](../web-desktop/src/app/api/payroll/transfer/preview/route.ts#L19) | requireWebPermission | IZIN_UNDUH | ya | — |
| web-desktop | POST | [/api/payroll/transfer/settings/query](../web-desktop/src/app/api/payroll/transfer/settings/query/route.ts#L27) | requireWebPermission, requireAnyWebPermission | [
      IZIN_PENGATURAN,
      IZIN_UNDUH[0], IZIN_UNDUH | ya | — |
| web-desktop | POST | [/api/payroll/transfer/settings/save](../web-desktop/src/app/api/payroll/transfer/settings/save/route.ts#L22) | requireWebPermission | IZIN_PENGATURAN | ya | — |
| web-desktop | POST | [/api/pengajuan/decide](../web-desktop/src/app/api/pengajuan/decide/route.ts#L19) | requireAnyWebPermission | hr.request.submit, hr.request.decide, hr.request.decide_major | ya | — |
| web-desktop | DELETE | [/api/pengajuan/file](../web-desktop/src/app/api/pengajuan/file/route.ts#L55) | requireAnyWebPermission | [...IZIN_LAMPIRAN] | ya | — |
| web-desktop | POST | [/api/pengajuan/file](../web-desktop/src/app/api/pengajuan/file/route.ts#L29) | requireAnyWebPermission | [...IZIN_LAMPIRAN] | ya | — |
| web-desktop | POST | [/api/pengajuan/file/query](../web-desktop/src/app/api/pengajuan/file/query/route.ts#L19) | requireWebPermission | hr.request.view | ya | — |
| web-desktop | POST | [/api/pengajuan/files/query](../web-desktop/src/app/api/pengajuan/files/query/route.ts#L19) | requireWebPermission | hr.request.view | ya | — |
| web-desktop | POST | [/api/pengajuan/jp/mine/query](../web-desktop/src/app/api/pengajuan/jp/mine/query/route.ts#L17) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/pengajuan/jp/query](../web-desktop/src/app/api/pengajuan/jp/query/route.ts#L19) | requireAnyWebPermission | hr.request.view, hr.substitute.manage | ya | — |
| web-desktop | POST | [/api/pengajuan/jp/substitute](../web-desktop/src/app/api/pengajuan/jp/substitute/route.ts#L19) | requireWebPermission | hr.substitute.manage | ya | — |
| web-desktop | POST | [/api/pengajuan/leave/adjust](../web-desktop/src/app/api/pengajuan/leave/adjust/route.ts#L19) | requireWebPermission | hr.leave.adjust | ya | — |
| web-desktop | POST | [/api/pengajuan/leave/query](../web-desktop/src/app/api/pengajuan/leave/query/route.ts#L25) | requireWebPermission, requireAnyWebPermission | hr.request.view, hr.org.manage | ya | — |
| web-desktop | POST | [/api/pengajuan/leave/settings](../web-desktop/src/app/api/pengajuan/leave/settings/route.ts#L19) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/pengajuan/query](../web-desktop/src/app/api/pengajuan/query/route.ts#L19) | requireWebPermission | hr.request.view | ya | — |
| web-desktop | POST | [/api/pengajuan/save](../web-desktop/src/app/api/pengajuan/save/route.ts#L19) | requireWebPermission | hr.request.submit | ya | — |
| web-desktop | POST | [/api/pengajuan/types](../web-desktop/src/app/api/pengajuan/types/route.ts#L19) | requireWebPermission | hr.org.manage | ya | — |
| web-desktop | POST | [/api/personnel/photo/delete](../web-desktop/src/app/api/personnel/photo/delete/route.ts#L23) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/query](../web-desktop/src/app/api/personnel/photo/query/route.ts#L23) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/status](../web-desktop/src/app/api/personnel/photo/status/route.ts#L22) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/upload](../web-desktop/src/app/api/personnel/photo/upload/route.ts#L28) | requireWebSession | — | ya | — |
| web-public | POST | [/api/pmb/daftar](../web-public/src/app/api/pmb/daftar/route.ts#L40) | publik: formulir PMB publik, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/pmb/status](../web-public/src/app/api/pmb/status/route.ts#L45) | publik: cek status PMB, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/pmb/status/minta-otp](../web-public/src/app/api/pmb/status/minta-otp/route.ts#L38) | publik: OTP cek status PMB, dijaga rate limit | — | ya | ya |
| web-desktop | DELETE | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L86) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | PATCH | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L55) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | POST | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L39) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | PUT | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L70) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | POST | [/api/roles/query](../web-desktop/src/app/api/roles/query/route.ts#L13) | requireWebPermission | roles.manage | ya | — |
| web-desktop | POST | [/api/scanner](../web-desktop/src/app/api/scanner/route.ts#L52) | requireWebPermission | scanner.use | ya | — |
| web-desktop | POST | [/api/settings/alfa](../web-desktop/src/app/api/settings/alfa/route.ts#L17) | requireWebPermission | home.view | ya | — |
| web-desktop | PUT | [/api/settings/alfa](../web-desktop/src/app/api/settings/alfa/route.ts#L29) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/app-name](../web-desktop/src/app/api/settings/app-name/route.ts#L29) | publik: nama aplikasi tampil di layar login | — | ya | — |
| web-desktop | PUT | [/api/settings/app-name](../web-desktop/src/app/api/settings/app-name/route.ts#L41) | prepare | settings.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/branding/query](../web-desktop/src/app/api/settings/branding/query/route.ts#L21) | publik: branding tampil di layar login | — | ya | — |
| web-desktop | PUT | [/api/settings/company-profile](../web-desktop/src/app/api/settings/company-profile/route.ts#L22) | prepare | settings.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/company-profile/query](../web-desktop/src/app/api/settings/company-profile/query/route.ts#L13) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/devices](../web-desktop/src/app/api/settings/devices/route.ts#L22) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/devices/query](../web-desktop/src/app/api/settings/devices/query/route.ts#L17) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/geofence](../web-desktop/src/app/api/settings/geofence/route.ts#L43) | prepare | branding.manage | **tidak** | — |
| web-desktop | PUT | [/api/settings/geofence](../web-desktop/src/app/api/settings/geofence/route.ts#L52) | prepare | branding.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/jp](../web-desktop/src/app/api/settings/jp/route.ts#L29) | requireWebPermission | home.view | ya | — |
| web-desktop | PUT | [/api/settings/jp](../web-desktop/src/app/api/settings/jp/route.ts#L44) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/mail](../web-desktop/src/app/api/settings/mail/route.ts#L39) | requireWebPermission | settings.manage | ya | — |
| web-desktop | PUT | [/api/settings/mail](../web-desktop/src/app/api/settings/mail/route.ts#L51) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/mail/query](../web-desktop/src/app/api/settings/mail/query/route.ts#L16) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/scan-security](../web-desktop/src/app/api/settings/scan-security/route.ts#L63) | requireWebSession | — | ya | — |
| web-desktop | PUT | [/api/settings/scan-security](../web-desktop/src/app/api/settings/scan-security/route.ts#L83) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/scanner](../web-desktop/src/app/api/settings/scanner/route.ts#L40) | prepare | branding.manage | **tidak** | — |
| web-desktop | PUT | [/api/settings/scanner](../web-desktop/src/app/api/settings/scanner/route.ts#L49) | prepare | branding.manage | **tidak** | — |
| web-desktop | PUT | [/api/settings/telegram](../web-desktop/src/app/api/settings/telegram/route.ts#L24) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/telegram/groups](../web-desktop/src/app/api/settings/telegram/groups/route.ts#L21) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/telegram/query](../web-desktop/src/app/api/settings/telegram/query/route.ts#L17) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/telegram/test](../web-desktop/src/app/api/settings/telegram/test/route.ts#L18) | requireWebPermission | settings.manage | ya | — |
| web-desktop | DELETE | [/api/shifts](../web-desktop/src/app/api/shifts/route.ts#L117) | prepare | shifts.manage | **tidak** | — |
| web-desktop | PATCH | [/api/shifts](../web-desktop/src/app/api/shifts/route.ts#L104) | prepare | shifts.manage | **tidak** | — |
| web-desktop | POST | [/api/shifts](../web-desktop/src/app/api/shifts/route.ts#L91) | prepare | shifts.manage | **tidak** | — |
| web-desktop | POST | [/api/shifts/query](../web-desktop/src/app/api/shifts/query/route.ts#L13) | requireWebPermission | shifts.view | ya | — |
| web-desktop | POST | [/api/students](../web-desktop/src/app/api/students/route.ts#L15) | requireWebPermission | students.manage | ya | — |
| web-desktop | POST | [/api/students/dapodik/clear](../web-desktop/src/app/api/students/dapodik/clear/route.ts#L24) | requireWebPermission | pmb.manage, students.manage | ya | — |
| web-desktop | POST | [/api/students/dapodik/query](../web-desktop/src/app/api/students/dapodik/query/route.ts#L30) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/students/dapodik/save](../web-desktop/src/app/api/students/dapodik/save/route.ts#L22) | requireWebPermission | pmb.manage, students.manage | ya | — |
| web-desktop | POST | [/api/students/files/delete](../web-desktop/src/app/api/students/files/delete/route.ts#L20) | requireWebPermission | pmb.manage, students.manage | ya | — |
| web-desktop | POST | [/api/students/files/get](../web-desktop/src/app/api/students/files/get/route.ts#L20) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/students/files/query](../web-desktop/src/app/api/students/files/query/route.ts#L23) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/students/files/save](../web-desktop/src/app/api/students/files/save/route.ts#L26) | requireWebPermission | pmb.manage, students.manage | ya | — |
| web-desktop | POST | [/api/students/query](../web-desktop/src/app/api/students/query/route.ts#L14) | requireWebPermission | students.view | ya | — |
| web-desktop | POST | [/api/teachers](../web-desktop/src/app/api/teachers/route.ts#L19) | requireWebPermission | teachers.manage | ya | — |
| web-desktop | POST | [/api/teachers/query](../web-desktop/src/app/api/teachers/query/route.ts#L13) | requireWebPermission | teachers.view | ya | — |
| web-desktop | POST | [/api/telegram/drain](../web-desktop/src/app/api/telegram/drain/route.ts#L25) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/uks/delete](../web-desktop/src/app/api/uks/delete/route.ts#L22) | requireWebPermission | uks.delete | ya | — |
| web-desktop | POST | [/api/uks/form-data](../web-desktop/src/app/api/uks/form-data/route.ts#L20) | requireWebPermission | uks.record | ya | — |
| web-desktop | POST | [/api/uks/medicines](../web-desktop/src/app/api/uks/medicines/route.ts#L22) | requireWebPermission | uks.view | ya | — |
| web-desktop | POST | [/api/uks/open](../web-desktop/src/app/api/uks/open/route.ts#L20) | requireWebPermission | uks.record | ya | — |
| web-desktop | POST | [/api/uks/query](../web-desktop/src/app/api/uks/query/route.ts#L26) | requireWebPermission | uks.view | ya | — |
| web-desktop | POST | [/api/uks/save](../web-desktop/src/app/api/uks/save/route.ts#L22) | requireWebPermission | uks.record | ya | — |
| web-public | POST | [/api/wali/ganti-password](../web-public/src/app/api/wali/ganti-password/route.ts#L21) | bacaSesiWali | — | ya | ya |
| web-public | POST | [/api/wali/keluar](../web-public/src/app/api/wali/keluar/route.ts#L22) | publik: logout wali tanpa sesi tetap sah | — | ya | — |
| web-public | POST | [/api/wali/masuk](../web-public/src/app/api/wali/masuk/route.ts#L30) | publik: login wali, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/wali/minta-otp](../web-public/src/app/api/wali/minta-otp/route.ts#L42) | publik: OTP login wali, dijaga rate limit | — | ya | ya |
