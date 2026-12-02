# Inventaris titik masuk

Dihasilkan `bun scripts/inventaris-keamanan.ts`. Jangan disunting tangan.
Induk: `../prd-audit-keamanan.md` Fase 0.

## Ringkasan

| Titik masuk | Jumlah | Publik |
|---|---|---|
| Command Desktop terdaftar | 478 | 20 |
| Command Mobile terdaftar | 483 | 20 |
| … di antaranya khusus Mobile | 8 | 0 |
| Handler route `web-desktop` | 414 | 10 |
| Handler route `web-public` | 9 | 8 |
| Fungsi gateway command ↔ route | 333 | — |

Paritas izin: 302 sama, 15 BEDA, 0 BEDA superadmin, 0 BEDA publik, 16 konstanta, 0 tak terpetakan.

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
| `desktop_get_app_display_name` | [commands.rs:1818](../web-desktop/src-tauri/src/desktop/commands.rs#L1818) | nama aplikasi tampil di layar login |
| `desktop_get_public_branding` | [commands.rs:2195](../web-desktop/src-tauri/src/desktop/commands.rs#L2195) | branding tampil di layar login |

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
| web-public | POST | [/api/pmb/daftar](../web-public/src/app/api/pmb/daftar/route.ts#L41) | ya | ya | formulir PMB publik, dijaga rate limit |
| web-public | POST | [/api/pmb/status/minta-otp](../web-public/src/app/api/pmb/status/minta-otp/route.ts#L38) | ya | ya | OTP cek status PMB, dijaga rate limit |
| web-public | POST | [/api/pmb/status](../web-public/src/app/api/pmb/status/route.ts#L46) | ya | ya | cek status PMB, dijaga rate limit |
| web-public | POST | [/api/wali/keluar](../web-public/src/app/api/wali/keluar/route.ts#L22) | ya | tidak | logout wali tanpa sesi tetap sah |
| web-public | POST | [/api/wali/masuk](../web-public/src/app/api/wali/masuk/route.ts#L31) | ya | ya | login wali, dijaga rate limit |
| web-public | POST | [/api/wali/minta-otp](../web-public/src/app/api/wali/minta-otp/route.ts#L42) | ya | ya | OTP login wali, dijaga rate limit |

## Paritas izin yang perlu dilihat (Fase 3)

Hanya baris yang bukan `sama`. `BEDA` adalah KANDIDAT, bukan temuan: satu handler
yang melayani beberapa aksi (dibedakan isi body) menggabungkan semua izinnya, sehingga
satu aksi terlihat menuntut izin aksi lain. `tak terpetakan` biasanya URL dengan segmen
dinamis. `—` di Izin Rust berarti hanya `require_session` (atau publik).

| Gateway | Command | Route | Izin Rust | Izin TS | Status |
|---|---|---|---|---|---|
| `getJadwalMengajar` (academic.ts) | desktop_get_teaching_schedules | POST /api/academic/schedules | academic.view, class_attendance.view, teaching_journal.view | academic.manage, academic.view, class_attendance.view, teaching_journal.view | BEDA |
| `simpanJadwalMengajar` (academic.ts) | desktop_save_teaching_schedule | POST /api/academic/schedules | academic.manage | academic.manage, academic.view, class_attendance.view, teaching_journal.view | BEDA |
| `hapusJadwalMengajar` (academic.ts) | desktop_delete_teaching_schedule | POST /api/academic/schedules | academic.manage | academic.manage, academic.view, class_attendance.view, teaching_journal.view | BEDA |
| `batalkanPenugasanBackup` (backup.ts) | desktop_cancel_backup | DELETE /api/backups | backups.manage | action | konstanta, cek manual |
| `hapusPenugasanBackup` (backup.ts) | desktop_delete_backup | DELETE /api/backups | operational.delete | action | konstanta, cek manual |
| `getLessonPeriods` (class-attendance.ts) | desktop_get_lesson_periods | POST /api/academic/periods | class_attendance.view, home.view, teaching_journal.view | class_attendance.view, home.view, settings.manage, teaching_journal.view | BEDA |
| `saveLessonPeriod` (class-attendance.ts) | desktop_save_lesson_period | POST /api/academic/periods | settings.manage | class_attendance.view, home.view, settings.manage, teaching_journal.view | BEDA |
| `deleteLessonPeriod` (class-attendance.ts) | desktop_delete_lesson_period | POST /api/academic/periods | settings.manage | class_attendance.view, home.view, settings.manage, teaching_journal.view | BEDA |
| `tambahLampiran` (hr-pengajuan.ts) | desktop_hr_request_file_add | POST /api/pengajuan/file | hr.request.decide, hr.request.decide_major, hr.request.submit | [...IZIN_LAMPIRAN] | konstanta, cek manual |
| `hapusLampiran` (hr-pengajuan.ts) | desktop_hr_request_file_delete | DELETE /api/pengajuan/file | hr.request.decide, hr.request.decide_major, hr.request.submit | [...IZIN_LAMPIRAN] | konstanta, cek manual |
| `catatMutasiInventaris` (inventory.ts) | desktop_inventory_record_mutation | POST /api/inventory/mutation | inventory::izin_untuk_alasan(alasan) | izinUntukAlasan | konstanta, cek manual |
| `getSlipEmailSettingsGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_settings | POST /api/payroll/slip-email/settings/query | payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN | IZIN_SLIP_EMAIL_PENGATURAN | konstanta, cek manual |
| `saveSlipEmailSettingsGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_settings_save | POST /api/payroll/slip-email/settings/save | payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN | IZIN_SLIP_EMAIL_PENGATURAN | konstanta, cek manual |
| `getSlipEmailRunStatusGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_status | POST /api/payroll/slip-email/status/query | payroll_slip_email::IZIN_SLIP_EMAIL_LIHAT | IZIN_SLIP_EMAIL_LIHAT | konstanta, cek manual |
| `enqueueSlipEmailGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_enqueue | POST /api/payroll/slip-email/enqueue | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM | IZIN_SLIP_EMAIL_KIRIM | konstanta, cek manual |
| `cancelSlipEmailGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_cancel | POST /api/payroll/slip-email/cancel | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM | IZIN_SLIP_EMAIL_KIRIM | konstanta, cek manual |
| `drainSlipEmailGateway` (payroll-slip-email.ts) | desktop_payroll_slip_email_drain | POST /api/payroll/slip-email/drain | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM | IZIN_SLIP_EMAIL_KIRIM | konstanta, cek manual |
| `transitionPayrollStatus` (payroll.ts) | desktop_transition_payroll_status | PATCH /api/payroll/runs | required_permission | requiredPermission | konstanta, cek manual |
| `simpanFotoPersonil` (personnel-photo.ts) | desktop_save_personnel_photo | POST /api/personnel/photo/upload | kind.manage_permission() | — | konstanta, cek manual |
| `ambilFotoPersonil` (personnel-photo.ts) | desktop_get_personnel_photo | POST /api/personnel/photo/query | &kind.view_permissions() | — | konstanta, cek manual |
| `statusFotoPersonil` (personnel-photo.ts) | desktop_list_personnel_photo_status | POST /api/personnel/photo/status | &academic::PHOTO_STATUS_PERMISSIONS | — | konstanta, cek manual |
| `hapusFotoPersonil` (personnel-photo.ts) | desktop_delete_personnel_photo | POST /api/personnel/photo/delete | kind.manage_permission() | — | konstanta, cek manual |
| `getTwoFactorStatus` (two-factor.ts) | desktop_get_two_factor_status | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `issueRecoveryCodes` (two-factor.ts) | desktop_issue_recovery_codes | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `beginTwoFactorSetup` (two-factor.ts) | desktop_begin_two_factor_setup | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `confirmTwoFactorSetup` (two-factor.ts) | desktop_confirm_two_factor_setup | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `disableTwoFactor` (two-factor.ts) | desktop_disable_two_factor | POST /api/auth/two-factor | — | two_factor.reset | BEDA |
| `getWaliCredentialStatus` (wali-credential.ts) | desktop_get_wali_credential_status | POST /api/academic/wali-credentials | students.view | students.reset_wali_password, students.view | BEDA |
| `resetWaliPassword` (wali-credential.ts) | desktop_reset_wali_password | POST /api/academic/wali-credentials | students.reset_wali_password | students.reset_wali_password, students.view | BEDA |
| `bulkIssueWaliPasswords` (wali-credential.ts) | desktop_bulk_issue_wali_passwords | POST /api/academic/wali-credentials | students.reset_wali_password | students.reset_wali_password, students.view | BEDA |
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
| `desktop_accounting_accounts` | [commands.rs:3103](../web-desktop/src-tauri/src/desktop/commands.rs#L3103) | require_permission | accounting.view |
| `desktop_accounting_close` | [commands.rs:3170](../web-desktop/src-tauri/src/desktop/commands.rs#L3170) | require_permission | accounting.close |
| `desktop_accounting_close_decide` | [commands.rs:3190](../web-desktop/src-tauri/src/desktop/commands.rs#L3190) | require_permission | accounting.close |
| `desktop_accounting_close_notify` | [commands.rs:3203](../web-desktop/src-tauri/src/desktop/commands.rs#L3203) | require_permission | accounting.view |
| `desktop_accounting_close_review` | [commands.rs:3180](../web-desktop/src-tauri/src/desktop/commands.rs#L3180) | require_permission | accounting.view |
| `desktop_accounting_close_revise` | [commands.rs:3210](../web-desktop/src-tauri/src/desktop/commands.rs#L3210) | require_permission | accounting.close |
| `desktop_accounting_close_status` | [commands.rs:3160](../web-desktop/src-tauri/src/desktop/commands.rs#L3160) | require_permission | accounting.view |
| `desktop_accounting_delete_account` | [commands.rs:3119](../web-desktop/src-tauri/src/desktop/commands.rs#L3119) | require_permission | accounting.account.delete |
| `desktop_accounting_journal` | [commands.rs:3139](../web-desktop/src-tauri/src/desktop/commands.rs#L3139) | require_permission | accounting.view |
| `desktop_accounting_journals` | [commands.rs:3128](../web-desktop/src-tauri/src/desktop/commands.rs#L3128) | require_permission | accounting.view |
| `desktop_accounting_ledger` | [commands.rs:3242](../web-desktop/src-tauri/src/desktop/commands.rs#L3242) | require_permission | accounting.view |
| `desktop_accounting_post_journal` | [commands.rs:3150](../web-desktop/src-tauri/src/desktop/commands.rs#L3150) | require_permission | accounting.manage |
| `desktop_accounting_reopen` | [commands.rs:3221](../web-desktop/src-tauri/src/desktop/commands.rs#L3221) | require_permission | accounting.close |
| `desktop_accounting_report_activity` | [commands.rs:3273](../web-desktop/src-tauri/src/desktop/commands.rs#L3273) | require_permission | accounting.view |
| `desktop_accounting_report_cashflow` | [commands.rs:3284](../web-desktop/src-tauri/src/desktop/commands.rs#L3284) | require_permission | accounting.view |
| `desktop_accounting_report_position` | [commands.rs:3263](../web-desktop/src-tauri/src/desktop/commands.rs#L3263) | require_permission | accounting.view |
| `desktop_accounting_reverse_journal` | [commands.rs:3232](../web-desktop/src-tauri/src/desktop/commands.rs#L3232) | require_permission | accounting.reverse |
| `desktop_accounting_save_account` | [commands.rs:3109](../web-desktop/src-tauri/src/desktop/commands.rs#L3109) | require_permission | accounting.manage |
| `desktop_accounting_trial_balance` | [commands.rs:3253](../web-desktop/src-tauri/src/desktop/commands.rs#L3253) | require_permission | accounting.view |
| `desktop_add_counseling_session` | [commands.rs:6021](../web-desktop/src-tauri/src/desktop/commands.rs#L6021) | require_permission | counseling.manage |
| `desktop_admin_disable_two_factor` | [commands.rs:1167](../web-desktop/src-tauri/src/desktop/commands.rs#L1167) | require_permission | two_factor.reset |
| `desktop_backfill_id_cards` | [commands.rs:5512](../web-desktop/src-tauri/src/desktop/commands.rs#L5512) | require_permission | employees.manage |
| `desktop_begin_two_factor_setup` | [commands.rs:1130](../web-desktop/src-tauri/src/desktop/commands.rs#L1130) | require_session | — |
| `desktop_billing_account` | [commands.rs:4944](../web-desktop/src-tauri/src/desktop/commands.rs#L4944) | require_any_permission | billing.collect, billing.view |
| `desktop_billing_cancel` | [commands.rs:4932](../web-desktop/src-tauri/src/desktop/commands.rs#L4932) | require_permission | billing.cancel |
| `desktop_billing_cancel_payment` | [commands.rs:4985](../web-desktop/src-tauri/src/desktop/commands.rs#L4985) | require_permission | billing.cancel |
| `desktop_billing_delete_rate` | [commands.rs:4780](../web-desktop/src-tauri/src/desktop/commands.rs#L4780) | require_permission | billing.manage |
| `desktop_billing_discounts` | [commands.rs:4789](../web-desktop/src-tauri/src/desktop/commands.rs#L4789) | require_permission | billing.view |
| `desktop_billing_issue` | [commands.rs:4832](../web-desktop/src-tauri/src/desktop/commands.rs#L4832) | require_permission | billing.manage |
| `desktop_billing_list` | [commands.rs:4853](../web-desktop/src-tauri/src/desktop/commands.rs#L4853) | require_permission | billing.view |
| `desktop_billing_master` | [commands.rs:4756](../web-desktop/src-tauri/src/desktop/commands.rs#L4756) | require_permission | billing.view |
| `desktop_billing_move_to_deposit` | [commands.rs:4997](../web-desktop/src-tauri/src/desktop/commands.rs#L4997) | require_permission | billing.cancel |
| `desktop_billing_pay` | [commands.rs:4955](../web-desktop/src-tauri/src/desktop/commands.rs#L4955) | require_permission | billing.collect |
| `desktop_billing_payment_detail` | [commands.rs:4975](../web-desktop/src-tauri/src/desktop/commands.rs#L4975) | require_any_permission | billing.view, billing.collect |
| `desktop_billing_payments` | [commands.rs:4964](../web-desktop/src-tauri/src/desktop/commands.rs#L4964) | require_permission | billing.view |
| `desktop_billing_preview` | [commands.rs:4812](../web-desktop/src-tauri/src/desktop/commands.rs#L4812) | require_permission | billing.manage |
| `desktop_billing_recap_receipts` | [commands.rs:4885](../web-desktop/src-tauri/src/desktop/commands.rs#L4885) | require_permission | billing.view |
| `desktop_billing_recap_rombel` | [commands.rs:4874](../web-desktop/src-tauri/src/desktop/commands.rs#L4874) | require_permission | billing.view |
| `desktop_billing_remind` | [commands.rs:4912](../web-desktop/src-tauri/src/desktop/commands.rs#L4912) | require_permission | billing.manage |
| `desktop_billing_remind_auto` | [commands.rs:4905](../web-desktop/src-tauri/src/desktop/commands.rs#L4905) | require_permission | billing.manage |
| `desktop_billing_review` | [commands.rs:5008](../web-desktop/src-tauri/src/desktop/commands.rs#L5008) | require_permission | billing.view |
| `desktop_billing_save_discount` | [commands.rs:4795](../web-desktop/src-tauri/src/desktop/commands.rs#L4795) | require_permission | billing.manage |
| `desktop_billing_save_portal` | [commands.rs:4895](../web-desktop/src-tauri/src/desktop/commands.rs#L4895) | require_permission | billing.manage |
| `desktop_billing_save_rate` | [commands.rs:4771](../web-desktop/src-tauri/src/desktop/commands.rs#L4771) | require_permission | billing.manage |
| `desktop_billing_save_series` | [commands.rs:5020](../web-desktop/src-tauri/src/desktop/commands.rs#L5020) | require_permission | billing.manage |
| `desktop_billing_save_type` | [commands.rs:4762](../web-desktop/src-tauri/src/desktop/commands.rs#L4762) | require_permission | billing.manage |
| `desktop_billing_series` | [commands.rs:5014](../web-desktop/src-tauri/src/desktop/commands.rs#L5014) | require_any_permission | billing.view, billing.collect |
| `desktop_billing_students` | [commands.rs:4806](../web-desktop/src-tauri/src/desktop/commands.rs#L4806) | require_any_permission | billing.manage, billing.collect |
| `desktop_bootstrap_superadmin` | [commands.rs:203](../web-desktop/src-tauri/src/desktop/commands.rs#L203) | publik: provisioning Superadmin pertama, dijaga jendela bootstrap | — |
| `desktop_bulk_issue_wali_passwords` | [commands.rs:2880](../web-desktop/src-tauri/src/desktop/commands.rs#L2880) | require_permission | students.reset_wali_password |
| `desktop_cancel_backup` | [commands.rs:1637](../web-desktop/src-tauri/src/desktop/commands.rs#L1637) | require_permission | backups.manage |
| `desktop_cancel_pmb_payment` | [commands.rs:6163](../web-desktop/src-tauri/src/desktop/commands.rs#L6163) | require_permission | pmb.manage |
| `desktop_cancel_wa_notification` | [commands.rs:5691](../web-desktop/src-tauri/src/desktop/commands.rs#L5691) | require_permission | notification.delete |
| `desktop_change_own_password` | [commands.rs:1053](../web-desktop/src-tauri/src/desktop/commands.rs#L1053) | require_session | — |
| `desktop_check_bootstrap_database` | [commands.rs:370](../web-desktop/src-tauri/src/desktop/commands.rs#L370) | publik: provisioning, dijaga ensure_bootstrap_window_open | — |
| `desktop_clear_failed_sync` | [commands.rs:1900](../web-desktop/src-tauri/src/desktop/commands.rs#L1900) | require_permission, desktop_get_sync_status | sync.retry, sync.view |
| `desktop_clear_student_dapodik` | [commands.rs:6350](../web-desktop/src-tauri/src/desktop/commands.rs#L6350) | require_permission | pmb.manage, students.manage |
| `desktop_clear_turso_config` | [commands.rs:2412](../web-desktop/src-tauri/src/desktop/commands.rs#L2412) | require_permission | settings.manage |
| `desktop_confirm_pmb_payment` | [commands.rs:6147](../web-desktop/src-tauri/src/desktop/commands.rs#L6147) | require_permission | pmb.manage |
| `desktop_confirm_two_factor_setup` | [commands.rs:1141](../web-desktop/src-tauri/src/desktop/commands.rs#L1141) | require_session | — |
| `desktop_create_backup` | [commands.rs:1628](../web-desktop/src-tauri/src/desktop/commands.rs#L1628) | require_permission | backups.manage |
| `desktop_create_correction` | [commands.rs:1610](../web-desktop/src-tauri/src/desktop/commands.rs#L1610) | require_permission | corrections.manage |
| `desktop_create_counseling_case` | [commands.rs:5981](../web-desktop/src-tauri/src/desktop/commands.rs#L5981) | require_permission | counseling.manage |
| `desktop_create_employee` | [commands.rs:1300](../web-desktop/src-tauri/src/desktop/commands.rs#L1300) | require_permission | employees.manage |
| `desktop_create_holiday` | [commands.rs:2037](../web-desktop/src-tauri/src/desktop/commands.rs#L2037) | require_permission | holidays.manage |
| `desktop_create_holiday_whitelist` | [commands.rs:2088](../web-desktop/src-tauri/src/desktop/commands.rs#L2088) | require_permission | holidays.manage |
| `desktop_create_holidays_bulk` | [commands.rs:2047](../web-desktop/src-tauri/src/desktop/commands.rs#L2047) | require_permission | holidays.manage |
| `desktop_create_operator` | [commands.rs:1206](../web-desktop/src-tauri/src/desktop/commands.rs#L1206) | require_permission | operators.manage |
| `desktop_create_payroll_run` | [commands.rs:2168](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2168) | require_permission | payroll.run.create |
| `desktop_create_role` | [commands.rs:1247](../web-desktop/src-tauri/src/desktop/commands.rs#L1247) | require_permission | roles.manage |
| `desktop_create_shift` | [commands.rs:1362](../web-desktop/src-tauri/src/desktop/commands.rs#L1362) | require_permission | shifts.manage |
| `desktop_delete_academic_assignment` | [commands.rs:2776](../web-desktop/src-tauri/src/desktop/commands.rs#L2776) | require_permission | academic.manage |
| `desktop_delete_academic_class` | [commands.rs:2675](../web-desktop/src-tauri/src/desktop/commands.rs#L2675) | require_permission | academic.manage |
| `desktop_delete_academic_department` | [commands.rs:2640](../web-desktop/src-tauri/src/desktop/commands.rs#L2640) | require_permission | academic.manage |
| `desktop_delete_academic_subject` | [commands.rs:2709](../web-desktop/src-tauri/src/desktop/commands.rs#L2709) | require_permission | academic.manage |
| `desktop_delete_academic_unit` | [commands.rs:2614](../web-desktop/src-tauri/src/desktop/commands.rs#L2614) | require_permission | academic.manage |
| `desktop_delete_academic_year` | [commands.rs:2576](../web-desktop/src-tauri/src/desktop/commands.rs#L2576) | require_permission | academic.manage |
| `desktop_delete_article` | [commands.rs:6897](../web-desktop/src-tauri/src/desktop/commands.rs#L6897) | require_permission | content.delete |
| `desktop_delete_assessment` | [commands.rs:6767](../web-desktop/src-tauri/src/desktop/commands.rs#L6767) | require_permission | grades.delete |
| `desktop_delete_attendance` | [commands.rs:1676](../web-desktop/src-tauri/src/desktop/commands.rs#L1676) | require_permission | history.delete |
| `desktop_delete_attendance_photo` | [commands.rs:1473](../web-desktop/src-tauri/src/desktop/commands.rs#L1473) | require_permission | attendance_photo.delete |
| `desktop_delete_backup` | [commands.rs:1646](../web-desktop/src-tauri/src/desktop/commands.rs#L1646) | require_permission | operational.delete |
| `desktop_delete_bpjs_rule` | [commands.rs:1614](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1614) | require_permission | payroll.config.manage |
| `desktop_delete_class_attendance` | [commands.rs:3030](../web-desktop/src-tauri/src/desktop/commands.rs#L3030) | require_permission | class_attendance.delete |
| `desktop_delete_correction` | [commands.rs:1657](../web-desktop/src-tauri/src/desktop/commands.rs#L1657) | require_permission | operational.delete |
| `desktop_delete_counseling_case` | [commands.rs:6008](../web-desktop/src-tauri/src/desktop/commands.rs#L6008) | require_permission | counseling.delete |
| `desktop_delete_counseling_session` | [commands.rs:6034](../web-desktop/src-tauri/src/desktop/commands.rs#L6034) | require_permission | counseling.delete |
| `desktop_delete_face_template` | [commands.rs:1553](../web-desktop/src-tauri/src/desktop/commands.rs#L1553) | require_permission | face_template.manage |
| `desktop_delete_frozen_ledger` | [commands.rs:5494](../web-desktop/src-tauri/src/desktop/commands.rs#L5494) | require_permission | attendance_ledger.delete |
| `desktop_delete_holiday` | [commands.rs:2066](../web-desktop/src-tauri/src/desktop/commands.rs#L2066) | require_permission | holidays.manage |
| `desktop_delete_holiday_whitelist` | [commands.rs:2107](../web-desktop/src-tauri/src/desktop/commands.rs#L2107) | require_permission | holidays.manage |
| `desktop_delete_import_offline` | [commands.rs:1694](../web-desktop/src-tauri/src/desktop/commands.rs#L1694) | require_permission | operational.delete |
| `desktop_delete_jp_rate` | [commands.rs:1089](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1089) | require_permission | payroll.config.manage |
| `desktop_delete_lesson_period` | [commands.rs:2988](../web-desktop/src-tauri/src/desktop/commands.rs#L2988) | require_permission | settings.manage |
| `desktop_delete_log_scan` | [commands.rs:1685](../web-desktop/src-tauri/src/desktop/commands.rs#L1685) | require_permission | history.delete |
| `desktop_delete_operator` | [commands.rs:1228](../web-desktop/src-tauri/src/desktop/commands.rs#L1228) | require_permission | operators.manage |
| `desktop_delete_overtime_rule` | [commands.rs:644](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L644) | require_permission | payroll.config.manage |
| `desktop_delete_password_reset_history` | [commands.rs:847](../web-desktop/src-tauri/src/desktop/commands.rs#L847) | require_permission | password_reset.delete |
| `desktop_delete_payroll_component` | [commands.rs:1329](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1329) | require_permission | payroll.config.manage |
| `desktop_delete_personnel_photo` | [commands.rs:5660](../web-desktop/src-tauri/src/desktop/commands.rs#L5660) | require_permission | kind.manage_permission() |
| `desktop_delete_pmb_file` | [commands.rs:6389](../web-desktop/src-tauri/src/desktop/commands.rs#L6389) | require_permission | pmb.manage |
| `desktop_delete_pmb_registrant` | [commands.rs:6191](../web-desktop/src-tauri/src/desktop/commands.rs#L6191) | require_permission | pmb.delete |
| `desktop_delete_pmb_wave` | [commands.rs:6066](../web-desktop/src-tauri/src/desktop/commands.rs#L6066) | require_permission | pmb.manage |
| `desktop_delete_role` | [commands.rs:1282](../web-desktop/src-tauri/src/desktop/commands.rs#L1282) | require_permission | roles.manage |
| `desktop_delete_salary_config` | [commands.rs:509](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L509) | require_permission | payroll.config.manage |
| `desktop_delete_shift` | [commands.rs:1381](../web-desktop/src-tauri/src/desktop/commands.rs#L1381) | require_permission | shifts.manage |
| `desktop_delete_student` | [commands.rs:2841](../web-desktop/src-tauri/src/desktop/commands.rs#L2841) | require_permission | students.manage |
| `desktop_delete_student_file` | [commands.rs:6443](../web-desktop/src-tauri/src/desktop/commands.rs#L6443) | require_permission | pmb.manage, students.manage |
| `desktop_delete_tax_rule` | [commands.rs:1460](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1460) | require_permission | payroll.config.manage |
| `desktop_delete_teacher` | [commands.rs:2814](../web-desktop/src-tauri/src/desktop/commands.rs#L2814) | require_permission | teachers.manage |
| `desktop_delete_teaching_journal` | [commands.rs:3092](../web-desktop/src-tauri/src/desktop/commands.rs#L3092) | require_permission | teaching_journal.delete |
| `desktop_delete_teaching_schedule` | [commands.rs:2747](../web-desktop/src-tauri/src/desktop/commands.rs#L2747) | require_permission | academic.manage |
| `desktop_disable_two_factor` | [commands.rs:1153](../web-desktop/src-tauri/src/desktop/commands.rs#L1153) | require_session | — |
| `desktop_drain_telegram` | [commands.rs:5879](../web-desktop/src-tauri/src/desktop/commands.rs#L5879) | require_session | — |
| `desktop_drain_wa_queue` | [commands.rs:5811](../web-desktop/src-tauri/src/desktop/commands.rs#L5811) | require_permission | notification.send |
| `desktop_export_database` | [commands.rs:1916](../web-desktop/src-tauri/src/desktop/commands.rs#L1916) | require_permission | database_backup.export |
| `desktop_extend_pmb_payment_deadline` | [commands.rs:6177](../web-desktop/src-tauri/src/desktop/commands.rs#L6177) | require_permission | pmb.manage |
| `desktop_find_telegram_groups` | [commands.rs:5856](../web-desktop/src-tauri/src/desktop/commands.rs#L5856) | require_telegram_admin | settings.manage |
| `desktop_force_resync_settings` | [commands.rs:2234](../web-desktop/src-tauri/src/desktop/commands.rs#L2234) | require_permission | sync.view |
| `desktop_freeze_attendance_ledger` | [commands.rs:5474](../web-desktop/src-tauri/src/desktop/commands.rs#L5474) | require_permission | attendance_ledger.manage |
| `desktop_generate_employee_tokens` | [commands.rs:1338](../web-desktop/src-tauri/src/desktop/commands.rs#L1338) | require_permission | employees.manage |
| `desktop_get_academic_assignments` | [commands.rs:2758](../web-desktop/src-tauri/src/desktop/commands.rs#L2758) | require_permission | academic.view |
| `desktop_get_academic_classes` | [commands.rs:2649](../web-desktop/src-tauri/src/desktop/commands.rs#L2649) | require_any_permission | academic.view, class_attendance.view, teaching_journal.view, grades.view |
| `desktop_get_academic_departments` | [commands.rs:2623](../web-desktop/src-tauri/src/desktop/commands.rs#L2623) | require_permission | academic.view |
| `desktop_get_academic_subjects` | [commands.rs:2684](../web-desktop/src-tauri/src/desktop/commands.rs#L2684) | require_any_permission | academic.view, class_attendance.view, teaching_journal.view, grades.view |
| `desktop_get_academic_units` | [commands.rs:2597](../web-desktop/src-tauri/src/desktop/commands.rs#L2597) | require_permission | academic.view |
| `desktop_get_academic_years` | [commands.rs:2553](../web-desktop/src-tauri/src/desktop/commands.rs#L2553) | require_any_permission | academic.view, class_attendance.view, teaching_journal.view, grades.view |
| `desktop_get_alfa_settings` | [commands.rs:2116](../web-desktop/src-tauri/src/desktop/commands.rs#L2116) | require_any_permission | home.view, settings.manage, alfa.trigger |
| `desktop_get_app_display_name` | [commands.rs:1818](../web-desktop/src-tauri/src/desktop/commands.rs#L1818) | publik: nama aplikasi tampil di layar login | — |
| `desktop_get_article` | [commands.rs:6877](../web-desktop/src-tauri/src/desktop/commands.rs#L6877) | require_permission | content.view |
| `desktop_get_assessment` | [commands.rs:6719](../web-desktop/src-tauri/src/desktop/commands.rs#L6719) | require_permission | grades.view |
| `desktop_get_attendance_audit` | [commands.rs:2185](../web-desktop/src-tauri/src/desktop/commands.rs#L2185) | require_permission | attendance_audit.view |
| `desktop_get_attendance_dashboard_metrics` | [commands.rs:5671](../web-desktop/src-tauri/src/desktop/commands.rs#L5671) | require_permission | attendance_dashboard.view |
| `desktop_get_attendance_photo` | [commands.rs:1461](../web-desktop/src-tauri/src/desktop/commands.rs#L1461) | require_permission | attendance_photo.view |
| `desktop_get_attendance_reconciliation` | [commands.rs:3040](../web-desktop/src-tauri/src/desktop/commands.rs#L3040) | require_permission | class_attendance.view |
| `desktop_get_backups` | [commands.rs:1619](../web-desktop/src-tauri/src/desktop/commands.rs#L1619) | require_permission | backups.view |
| `desktop_get_bootstrap_status` | [commands.rs:174](../web-desktop/src-tauri/src/desktop/commands.rs#L174) | publik: layar provisioning Superadmin pertama | — |
| `desktop_get_bpjs_rules` | [commands.rs:1644](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1644) | require_permission | payroll.view |
| `desktop_get_class_attendance_detail` | [commands.rs:2910](../web-desktop/src-tauri/src/desktop/commands.rs#L2910) | require_permission | class_attendance.view |
| `desktop_get_class_attendance_sessions` | [commands.rs:2901](../web-desktop/src-tauri/src/desktop/commands.rs#L2901) | require_any_permission | class_attendance.view, teaching_journal.view |
| `desktop_get_company_profile` | [commands.rs:2201](../web-desktop/src-tauri/src/desktop/commands.rs#L2201) | require_permission | settings.manage |
| `desktop_get_content_images` | [commands.rs:6939](../web-desktop/src-tauri/src/desktop/commands.rs#L6939) | require_permission | content.view |
| `desktop_get_corrections` | [commands.rs:1601](../web-desktop/src-tauri/src/desktop/commands.rs#L1601) | require_permission | corrections.view |
| `desktop_get_counseling_case` | [commands.rs:5968](../web-desktop/src-tauri/src/desktop/commands.rs#L5968) | require_permission | counseling.view |
| `desktop_get_dashboard_data` | [commands.rs:1721](../web-desktop/src-tauri/src/desktop/commands.rs#L1721) | require_permission | home.view, dashboard.view, dashboard.export |
| `desktop_get_data_folder` | [commands.rs:2012](../web-desktop/src-tauri/src/desktop/commands.rs#L2012) | require_permission | database_backup.export |
| `desktop_get_database_config` | [commands.rs:2271](../web-desktop/src-tauri/src/desktop/commands.rs#L2271) | require_permission | settings.manage |
| `desktop_get_employees` | [commands.rs:1291](../web-desktop/src-tauri/src/desktop/commands.rs#L1291) | require_permission | employees.view |
| `desktop_get_frozen_ledger` | [commands.rs:5483](../web-desktop/src-tauri/src/desktop/commands.rs#L5483) | require_permission | attendance_ledger.view |
| `desktop_get_geofence_settings` | [commands.rs:1756](../web-desktop/src-tauri/src/desktop/commands.rs#L1756) | require_permission | branding.manage |
| `desktop_get_holiday_whitelist` | [commands.rs:2080](../web-desktop/src-tauri/src/desktop/commands.rs#L2080) | require_permission | holidays.view |
| `desktop_get_holidays` | [commands.rs:2031](../web-desktop/src-tauri/src/desktop/commands.rs#L2031) | require_permission | holidays.view |
| `desktop_get_id_card_template` | [commands.rs:2216](../web-desktop/src-tauri/src/desktop/commands.rs#L2216) | require_any_permission | employees.view, employees.manage |
| `desktop_get_id_cards` | [commands.rs:1738](../web-desktop/src-tauri/src/desktop/commands.rs#L1738) | require_permission | employees.manage |
| `desktop_get_imports` | [commands.rs:1703](../web-desktop/src-tauri/src/desktop/commands.rs#L1703) | require_permission | corrections.view |
| `desktop_get_jp_rates` | [commands.rs:889](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L889) | require_permission | payroll.view |
| `desktop_get_jp_settings` | [commands.rs:3000](../web-desktop/src-tauri/src/desktop/commands.rs#L3000) | require_any_permission | home.view, class_attendance.view, teaching_journal.view |
| `desktop_get_ledger_preview` | [commands.rs:5463](../web-desktop/src-tauri/src/desktop/commands.rs#L5463) | require_permission | attendance_ledger.view |
| `desktop_get_lesson_periods` | [commands.rs:2964](../web-desktop/src-tauri/src/desktop/commands.rs#L2964) | require_any_permission | home.view, class_attendance.view, teaching_journal.view |
| `desktop_get_license_status` | [commands.rs:154](../web-desktop/src-tauri/src/desktop/commands.rs#L154) | publik: layar aktivasi lisensi tampil sebelum login | — |
| `desktop_get_mail_config` | [commands.rs:985](../web-desktop/src-tauri/src/desktop/commands.rs#L985) | require_mail_admin | settings.manage |
| `desktop_get_master_operators` | [commands.rs:1198](../web-desktop/src-tauri/src/desktop/commands.rs#L1198) | require_permission | operators.view |
| `desktop_get_overtime_rules` | [commands.rs:541](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L541) | require_permission | payroll.view |
| `desktop_get_page_content` | [commands.rs:6907](../web-desktop/src-tauri/src/desktop/commands.rs#L6907) | require_permission | content.view |
| `desktop_get_pajak_status_tidak_tetap` | [commands.rs:3008](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L3008) | require_permission | payroll.view |
| `desktop_get_password_reset_photo` | [commands.rs:835](../web-desktop/src-tauri/src/desktop/commands.rs#L835) | require_permission | password_reset.view |
| `desktop_get_payroll_components` | [commands.rs:1116](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1116) | require_permission | payroll.view |
| `desktop_get_payroll_recap` | [commands.rs:1791](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1791) | require_permission | payroll.view |
| `desktop_get_payroll_run_detail` | [commands.rs:2654](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2654) | require_permission | payroll.view |
| `desktop_get_personnel_photo` | [commands.rs:5550](../web-desktop/src-tauri/src/desktop/commands.rs#L5550) | require_any_permission | &kind.view_permissions() |
| `desktop_get_pmb_file` | [commands.rs:6117](../web-desktop/src-tauri/src/desktop/commands.rs#L6117) | require_permission | pmb.view |
| `desktop_get_pmb_registrant` | [commands.rs:6104](../web-desktop/src-tauri/src/desktop/commands.rs#L6104) | require_permission | pmb.view |
| `desktop_get_public_branding` | [commands.rs:2195](../web-desktop/src-tauri/src/desktop/commands.rs#L2195) | publik: branding tampil di layar login | — |
| `desktop_get_roles` | [commands.rs:1241](../web-desktop/src-tauri/src/desktop/commands.rs#L1241) | require_permission | roles.manage |
| `desktop_get_roster_for_attendance` | [commands.rs:2919](../web-desktop/src-tauri/src/desktop/commands.rs#L2919) | require_permission | class_attendance.view |
| `desktop_get_runtime_status` | [commands.rs:136](../web-desktop/src-tauri/src/desktop/commands.rs#L136) | publik: status runtime dibaca sebelum login | — |
| `desktop_get_salary_configs` | [commands.rs:231](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L231) | require_permission | payroll.view |
| `desktop_get_scan_security` | [commands.rs:1570](../web-desktop/src-tauri/src/desktop/commands.rs#L1570) | require_session | — |
| `desktop_get_scanner_settings` | [commands.rs:1788](../web-desktop/src-tauri/src/desktop/commands.rs#L1788) | require_permission | branding.manage |
| `desktop_get_session` | [commands.rs:127](../web-desktop/src-tauri/src/desktop/commands.rs#L127) | publik: layar login menanyakan apakah sudah ada sesi | — |
| `desktop_get_shifts` | [commands.rs:1356](../web-desktop/src-tauri/src/desktop/commands.rs#L1356) | require_permission | shifts.view |
| `desktop_get_student_file` | [commands.rs:6410](../web-desktop/src-tauri/src/desktop/commands.rs#L6410) | require_permission | pmb.view |
| `desktop_get_students` | [commands.rs:2823](../web-desktop/src-tauri/src/desktop/commands.rs#L2823) | require_permission | students.view |
| `desktop_get_sync_conflicts` | [commands.rs:1864](../web-desktop/src-tauri/src/desktop/commands.rs#L1864) | require_permission | sync.view |
| `desktop_get_sync_status` | [commands.rs:1837](../web-desktop/src-tauri/src/desktop/commands.rs#L1837) | require_permission | sync.view |
| `desktop_get_tax_rules` | [commands.rs:1356](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1356) | require_permission | payroll.view |
| `desktop_get_teacher_overtime_policy` | [commands.rs:834](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L834) | require_permission | payroll.view |
| `desktop_get_teachers` | [commands.rs:2785](../web-desktop/src-tauri/src/desktop/commands.rs#L2785) | require_permission, require_any_permission | teachers.view, class_attendance.view, teaching_journal.view |
| `desktop_get_teaching_journal` | [commands.rs:3051](../web-desktop/src-tauri/src/desktop/commands.rs#L3051) | require_permission | teaching_journal.view |
| `desktop_get_teaching_schedules` | [commands.rs:2720](../web-desktop/src-tauri/src/desktop/commands.rs#L2720) | require_any_permission | academic.view, class_attendance.view, teaching_journal.view |
| `desktop_get_telegram_config` | [commands.rs:5835](../web-desktop/src-tauri/src/desktop/commands.rs#L5835) | require_telegram_admin | settings.manage |
| `desktop_get_turso_url` | [commands.rs:2251](../web-desktop/src-tauri/src/desktop/commands.rs#L2251) | require_permission | settings.manage |
| `desktop_get_two_factor_status` | [commands.rs:1011](../web-desktop/src-tauri/src/desktop/commands.rs#L1011) | require_session | — |
| `desktop_get_wa_config` | [commands.rs:5908](../web-desktop/src-tauri/src/desktop/commands.rs#L5908) | require_permission | notification.view |
| `desktop_get_wa_templates` | [commands.rs:5890](../web-desktop/src-tauri/src/desktop/commands.rs#L5890) | require_permission | notification.view |
| `desktop_get_wali_credential_status` | [commands.rs:2858](../web-desktop/src-tauri/src/desktop/commands.rs#L2858) | require_permission | students.view |
| `desktop_get_wali_credentials_for_printing` | [commands.rs:2890](../web-desktop/src-tauri/src/desktop/commands.rs#L2890) | require_permission | students.view |
| `desktop_grade_config` | [commands.rs:6778](../web-desktop/src-tauri/src/desktop/commands.rs#L6778) | require_permission | grades.view |
| `desktop_grade_delete_type` | [commands.rs:6795](../web-desktop/src-tauri/src/desktop/commands.rs#L6795) | require_permission | grades.configure |
| `desktop_grade_erapor` | [commands.rs:6849](../web-desktop/src-tauri/src/desktop/commands.rs#L6849) | require_permission | grades.view |
| `desktop_grade_recap` | [commands.rs:6836](../web-desktop/src-tauri/src/desktop/commands.rs#L6836) | require_permission | grades.view |
| `desktop_grade_save_school_days` | [commands.rs:6814](../web-desktop/src-tauri/src/desktop/commands.rs#L6814) | require_permission | grades.configure |
| `desktop_grade_save_type` | [commands.rs:6786](../web-desktop/src-tauri/src/desktop/commands.rs#L6786) | require_permission | grades.configure |
| `desktop_grade_save_weights` | [commands.rs:6804](../web-desktop/src-tauri/src/desktop/commands.rs#L6804) | require_permission | grades.configure |
| `desktop_grade_set_lock` | [commands.rs:6824](../web-desktop/src-tauri/src/desktop/commands.rs#L6824) | require_permission | grades.configure |
| `desktop_hr_affected_jp` | [commands.rs:4653](../web-desktop/src-tauri/src/desktop/commands.rs#L4653) | require_any_permission | hr.request.view, hr.substitute.manage |
| `desktop_hr_applicant_delete` | [commands.rs:4131](../web-desktop/src-tauri/src/desktop/commands.rs#L4131) | require_permission | hr.recruit.delete |
| `desktop_hr_applicant_file` | [commands.rs:4107](../web-desktop/src-tauri/src/desktop/commands.rs#L4107) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_applicant_file_save` | [commands.rs:4119](../web-desktop/src-tauri/src/desktop/commands.rs#L4119) | require_permission | hr.recruit.manage |
| `desktop_hr_applicant_hire` | [commands.rs:4481](../web-desktop/src-tauri/src/desktop/commands.rs#L4481) | require_permission | hr.recruit.manage, hr.contract.manage |
| `desktop_hr_applicant_save` | [commands.rs:4083](../web-desktop/src-tauri/src/desktop/commands.rs#L4083) | require_permission | hr.recruit.manage |
| `desktop_hr_applicant_stage` | [commands.rs:4095](../web-desktop/src-tauri/src/desktop/commands.rs#L4095) | require_permission | hr.recruit.manage |
| `desktop_hr_applicants` | [commands.rs:4066](../web-desktop/src-tauri/src/desktop/commands.rs#L4066) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_attention` | [commands.rs:3792](../web-desktop/src-tauri/src/desktop/commands.rs#L3792) | require_any_permission | DESKTOP_ACCESS_DENIED, hari_ini, , items |
| `desktop_hr_certification_delete` | [commands.rs:3649](../web-desktop/src-tauri/src/desktop/commands.rs#L3649) | require_permission | teachers.manage |
| `desktop_hr_certification_save` | [commands.rs:3637](../web-desktop/src-tauri/src/desktop/commands.rs#L3637) | require_permission | teachers.manage |
| `desktop_hr_contract_cancel` | [commands.rs:3560](../web-desktop/src-tauri/src/desktop/commands.rs#L3560) | require_permission | hr.contract.manage |
| `desktop_hr_contract_create` | [commands.rs:3550](../web-desktop/src-tauri/src/desktop/commands.rs#L3550) | require_permission | hr.contract.manage |
| `desktop_hr_contracts` | [commands.rs:3543](../web-desktop/src-tauri/src/desktop/commands.rs#L3543) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_document_delete` | [commands.rs:3698](../web-desktop/src-tauri/src/desktop/commands.rs#L3698) | require_permission | hr.document.manage |
| `desktop_hr_document_file` | [commands.rs:3676](../web-desktop/src-tauri/src/desktop/commands.rs#L3676) | require_permission | hr.document.view |
| `desktop_hr_document_file_add` | [commands.rs:3708](../web-desktop/src-tauri/src/desktop/commands.rs#L3708) | require_permission | hr.document.manage |
| `desktop_hr_document_file_delete` | [commands.rs:3723](../web-desktop/src-tauri/src/desktop/commands.rs#L3723) | require_permission | hr.document.manage |
| `desktop_hr_document_save` | [commands.rs:3686](../web-desktop/src-tauri/src/desktop/commands.rs#L3686) | require_permission | hr.document.manage |
| `desktop_hr_document_types_save` | [commands.rs:3735](../web-desktop/src-tauri/src/desktop/commands.rs#L3735) | require_permission | hr.org.manage |
| `desktop_hr_documents` | [commands.rs:3662](../web-desktop/src-tauri/src/desktop/commands.rs#L3662) | require_any_permission | hr.document.view, hr.org.manage |
| `desktop_hr_duties` | [commands.rs:3515](../web-desktop/src-tauri/src/desktop/commands.rs#L3515) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_duty_cancel` | [commands.rs:3532](../web-desktop/src-tauri/src/desktop/commands.rs#L3532) | require_permission | hr.duty.manage |
| `desktop_hr_duty_save` | [commands.rs:3522](../web-desktop/src-tauri/src/desktop/commands.rs#L3522) | require_permission | hr.duty.manage |
| `desktop_hr_duty_types_save` | [commands.rs:3505](../web-desktop/src-tauri/src/desktop/commands.rs#L3505) | require_permission | hr.org.manage |
| `desktop_hr_education_delete` | [commands.rs:3625](../web-desktop/src-tauri/src/desktop/commands.rs#L3625) | require_permission | teachers.manage |
| `desktop_hr_education_save` | [commands.rs:3613](../web-desktop/src-tauri/src/desktop/commands.rs#L3613) | require_permission | teachers.manage |
| `desktop_hr_exit_reasons_save` | [commands.rs:3903](../web-desktop/src-tauri/src/desktop/commands.rs#L3903) | require_permission | hr.offboard.decide |
| `desktop_hr_leave_adjust` | [commands.rs:4642](../web-desktop/src-tauri/src/desktop/commands.rs#L4642) | require_permission | hr.leave.adjust |
| `desktop_hr_leave_balance` | [commands.rs:4617](../web-desktop/src-tauri/src/desktop/commands.rs#L4617) | require_any_permission | hr.request.view, hr.org.manage |
| `desktop_hr_leave_settings_save` | [commands.rs:4605](../web-desktop/src-tauri/src/desktop/commands.rs#L4605) | require_permission | hr.org.manage |
| `desktop_hr_letter_settings_save` | [commands.rs:3780](../web-desktop/src-tauri/src/desktop/commands.rs#L3780) | require_permission | hr.org.manage |
| `desktop_hr_letter_setup` | [commands.rs:3766](../web-desktop/src-tauri/src/desktop/commands.rs#L3766) | require_any_permission | hr.duty.manage, hr.warning.view, hr.offboard.view, hr.performance.view, hr.performance.finalize |
| `desktop_hr_master_delete` | [commands.rs:3484](../web-desktop/src-tauri/src/desktop/commands.rs#L3484) | require_permission | hr.org.manage |
| `desktop_hr_my_substitutions` | [commands.rs:4682](../web-desktop/src-tauri/src/desktop/commands.rs#L4682) | require_permission | class_attendance.view |
| `desktop_hr_offboarding` | [commands.rs:3869](../web-desktop/src-tauri/src/desktop/commands.rs#L3869) | require_any_permission | hr.offboard.view, hr.offboard.manage |
| `desktop_hr_offboarding_apply` | [commands.rs:4014](../web-desktop/src-tauri/src/desktop/commands.rs#L4014) | require_permission | hr.offboard.decide |
| `desktop_hr_offboarding_cancel` | [commands.rs:4031](../web-desktop/src-tauri/src/desktop/commands.rs#L4031) | require_permission | hr.offboard.decide |
| `desktop_hr_offboarding_save` | [commands.rs:3890](../web-desktop/src-tauri/src/desktop/commands.rs#L3890) | require_permission | hr.offboard.manage |
| `desktop_hr_offboardings` | [commands.rs:3857](../web-desktop/src-tauri/src/desktop/commands.rs#L3857) | require_any_permission | hr.offboard.view, hr.offboard.manage |
| `desktop_hr_org` | [commands.rs:3445](../web-desktop/src-tauri/src/desktop/commands.rs#L3445) | require_any_permission | employees.view, teachers.view |
| `desktop_hr_performance_decide` | [commands.rs:4001](../web-desktop/src-tauri/src/desktop/commands.rs#L4001) | require_any_permission | hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_detail` | [commands.rs:3973](../web-desktop/src-tauri/src/desktop/commands.rs#L3973) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_list` | [commands.rs:3958](../web-desktop/src-tauri/src/desktop/commands.rs#L3958) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_save` | [commands.rs:3989](../web-desktop/src-tauri/src/desktop/commands.rs#L3989) | require_any_permission | hr.performance.assess, hr.performance.finalize |
| `desktop_hr_performance_settings_save` | [commands.rs:3948](../web-desktop/src-tauri/src/desktop/commands.rs#L3948) | require_permission | hr.performance.config |
| `desktop_hr_performance_template_save` | [commands.rs:3936](../web-desktop/src-tauri/src/desktop/commands.rs#L3936) | require_permission | hr.performance.config |
| `desktop_hr_performance_templates` | [commands.rs:3916](../web-desktop/src-tauri/src/desktop/commands.rs#L3916) | require_any_permission | hr.performance.view, hr.performance.assess, hr.performance.finalize, hr.performance.config |
| `desktop_hr_position_save` | [commands.rs:3473](../web-desktop/src-tauri/src/desktop/commands.rs#L3473) | require_permission | hr.org.manage |
| `desktop_hr_profile` | [commands.rs:3576](../web-desktop/src-tauri/src/desktop/commands.rs#L3576) | require_any_permission | hr.personal.view, hr.finance.view, teachers.view |
| `desktop_hr_profile_save_finance` | [commands.rs:3600](../web-desktop/src-tauri/src/desktop/commands.rs#L3600) | require_permission | hr.finance.manage |
| `desktop_hr_profile_save_personal` | [commands.rs:3587](../web-desktop/src-tauri/src/desktop/commands.rs#L3587) | require_permission | hr.personal.manage |
| `desktop_hr_ptk_report` | [commands.rs:3745](../web-desktop/src-tauri/src/desktop/commands.rs#L3745) | require_permission | teachers.view |
| `desktop_hr_recruit_cleanup` | [commands.rs:4470](../web-desktop/src-tauri/src/desktop/commands.rs#L4470) | require_session | — |
| `desktop_hr_reimburse_decide` | [commands.rs:4406](../web-desktop/src-tauri/src/desktop/commands.rs#L4406) | require_any_permission | hr.reimburse.decide, hr.reimburse.submit |
| `desktop_hr_reimburse_file` | [commands.rs:4418](../web-desktop/src-tauri/src/desktop/commands.rs#L4418) | require_any_permission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay |
| `desktop_hr_reimburse_file_save` | [commands.rs:4433](../web-desktop/src-tauri/src/desktop/commands.rs#L4433) | require_permission | hr.reimburse.submit |
| `desktop_hr_reimburse_list` | [commands.rs:4377](../web-desktop/src-tauri/src/desktop/commands.rs#L4377) | require_any_permission | hr.reimburse.view, hr.reimburse.submit, hr.reimburse.decide, hr.reimburse.pay |
| `desktop_hr_reimburse_pay` | [commands.rs:4445](../web-desktop/src-tauri/src/desktop/commands.rs#L4445) | require_permission | hr.reimburse.pay |
| `desktop_hr_reimburse_pay_cancel` | [commands.rs:4457](../web-desktop/src-tauri/src/desktop/commands.rs#L4457) | require_permission | hr.reimburse.pay |
| `desktop_hr_reimburse_save` | [commands.rs:4392](../web-desktop/src-tauri/src/desktop/commands.rs#L4392) | require_permission | hr.reimburse.submit |
| `desktop_hr_reimburse_types` | [commands.rs:4355](../web-desktop/src-tauri/src/desktop/commands.rs#L4355) | require_session | — |
| `desktop_hr_reimburse_types_save` | [commands.rs:4364](../web-desktop/src-tauri/src/desktop/commands.rs#L4364) | require_permission | hr.reimburse.config |
| `desktop_hr_request_decide` | [commands.rs:4580](../web-desktop/src-tauri/src/desktop/commands.rs#L4580) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_file` | [commands.rs:4702](../web-desktop/src-tauri/src/desktop/commands.rs#L4702) | require_permission | hr.request.view |
| `desktop_hr_request_file_add` | [commands.rs:4715](../web-desktop/src-tauri/src/desktop/commands.rs#L4715) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_file_delete` | [commands.rs:4740](../web-desktop/src-tauri/src/desktop/commands.rs#L4740) | require_any_permission | hr.request.submit, hr.request.decide, hr.request.decide_major |
| `desktop_hr_request_files` | [commands.rs:4690](../web-desktop/src-tauri/src/desktop/commands.rs#L4690) | require_permission | hr.request.view |
| `desktop_hr_request_save` | [commands.rs:4569](../web-desktop/src-tauri/src/desktop/commands.rs#L4569) | require_permission | hr.request.submit |
| `desktop_hr_request_types_save` | [commands.rs:4595](../web-desktop/src-tauri/src/desktop/commands.rs#L4595) | require_permission | hr.org.manage |
| `desktop_hr_requests` | [commands.rs:4557](../web-desktop/src-tauri/src/desktop/commands.rs#L4557) | require_permission | hr.request.view |
| `desktop_hr_section_merge` | [commands.rs:3462](../web-desktop/src-tauri/src/desktop/commands.rs#L3462) | require_permission | hr.org.manage |
| `desktop_hr_section_save` | [commands.rs:3452](../web-desktop/src-tauri/src/desktop/commands.rs#L3452) | require_permission | hr.org.manage |
| `desktop_hr_settings_save` | [commands.rs:3495](../web-desktop/src-tauri/src/desktop/commands.rs#L3495) | require_permission | hr.org.manage |
| `desktop_hr_substitute_save` | [commands.rs:4672](../web-desktop/src-tauri/src/desktop/commands.rs#L4672) | require_permission | hr.substitute.manage |
| `desktop_hr_teaching_load` | [commands.rs:3753](../web-desktop/src-tauri/src/desktop/commands.rs#L3753) | require_permission | teachers.view |
| `desktop_hr_training_certificate_file` | [commands.rs:4544](../web-desktop/src-tauri/src/desktop/commands.rs#L4544) | require_any_permission | hr.training.view, hr.training.manage |
| `desktop_hr_training_certificate_save` | [commands.rs:4532](../web-desktop/src-tauri/src/desktop/commands.rs#L4532) | require_permission | hr.training.manage |
| `desktop_hr_training_participants_save` | [commands.rs:4519](../web-desktop/src-tauri/src/desktop/commands.rs#L4519) | require_permission | hr.training.manage |
| `desktop_hr_training_save` | [commands.rs:4507](../web-desktop/src-tauri/src/desktop/commands.rs#L4507) | require_permission | hr.training.manage |
| `desktop_hr_trainings` | [commands.rs:4495](../web-desktop/src-tauri/src/desktop/commands.rs#L4495) | require_any_permission | hr.training.view, hr.training.manage |
| `desktop_hr_vacancies` | [commands.rs:4045](../web-desktop/src-tauri/src/desktop/commands.rs#L4045) | require_any_permission | hr.recruit.view, hr.recruit.manage |
| `desktop_hr_vacancy_save` | [commands.rs:4054](../web-desktop/src-tauri/src/desktop/commands.rs#L4054) | require_permission | hr.recruit.manage |
| `desktop_hr_warning_revoke` | [commands.rs:3832](../web-desktop/src-tauri/src/desktop/commands.rs#L3832) | require_permission | hr.warning.cancel |
| `desktop_hr_warning_save` | [commands.rs:3820](../web-desktop/src-tauri/src/desktop/commands.rs#L3820) | require_permission | hr.warning.manage |
| `desktop_hr_warnings` | [commands.rs:3807](../web-desktop/src-tauri/src/desktop/commands.rs#L3807) | require_permission | hr.warning.view |
| `desktop_import_database` | [commands.rs:1951](../web-desktop/src-tauri/src/desktop/commands.rs#L1951) | require_permission | database_backup.restore |
| `desktop_import_database_bytes` | [commands.rs:1979](../web-desktop/src-tauri/src/desktop/commands.rs#L1979) | require_permission | database_backup.restore |
| `desktop_import_employees` | [commands.rs:1309](../web-desktop/src-tauri/src/desktop/commands.rs#L1309) | require_permission | employees.manage |
| `desktop_import_offline` | [commands.rs:1712](../web-desktop/src-tauri/src/desktop/commands.rs#L1712) | require_permission | corrections.manage |
| `desktop_install_license` | [commands.rs:165](../web-desktop/src-tauri/src/desktop/commands.rs#L165) | publik: aktivasi sebelum ada yang bisa login; mengganti lisensi aktif dicek di license::install | — |
| `desktop_installment_close` | [commands.rs:5272](../web-desktop/src-tauri/src/desktop/commands.rs#L5272) | require_permission | installment.cancel |
| `desktop_installment_list` | [commands.rs:5255](../web-desktop/src-tauri/src/desktop/commands.rs#L5255) | require_permission | accounting.view |
| `desktop_installment_payment` | [commands.rs:5283](../web-desktop/src-tauri/src/desktop/commands.rs#L5283) | require_permission | accounting.manage |
| `desktop_installment_payment_cancel` | [commands.rs:5293](../web-desktop/src-tauri/src/desktop/commands.rs#L5293) | require_permission | installment.cancel |
| `desktop_installment_reapprove` | [commands.rs:5262](../web-desktop/src-tauri/src/desktop/commands.rs#L5262) | require_permission | accounting.manage |
| `desktop_inventory_cancel_mutation` | [commands.rs:5419](../web-desktop/src-tauri/src/desktop/commands.rs#L5419) | require_permission | inventory.adjust |
| `desktop_inventory_delete_column` | [commands.rs:5078](../web-desktop/src-tauri/src/desktop/commands.rs#L5078) | require_permission | inventory.column.delete |
| `desktop_inventory_delete_item` | [commands.rs:5088](../web-desktop/src-tauri/src/desktop/commands.rs#L5088) | require_permission | inventory.item.delete |
| `desktop_inventory_document` | [commands.rs:5112](../web-desktop/src-tauri/src/desktop/commands.rs#L5112) | require_permission | inventory.view |
| `desktop_inventory_journal_pending` | [commands.rs:5317](../web-desktop/src-tauri/src/desktop/commands.rs#L5317) | require_permission | accounting.view |
| `desktop_inventory_journal_post` | [commands.rs:5328](../web-desktop/src-tauri/src/desktop/commands.rs#L5328) | require_permission | accounting.manage |
| `desktop_inventory_list` | [commands.rs:5031](../web-desktop/src-tauri/src/desktop/commands.rs#L5031) | require_permission | inventory.view |
| `desktop_inventory_loans` | [commands.rs:5404](../web-desktop/src-tauri/src/desktop/commands.rs#L5404) | require_permission | inventory.view |
| `desktop_inventory_opname_history` | [commands.rs:5121](../web-desktop/src-tauri/src/desktop/commands.rs#L5121) | require_permission | inventory.view |
| `desktop_inventory_procurement` | [commands.rs:5129](../web-desktop/src-tauri/src/desktop/commands.rs#L5129) | require_permission | inventory.view |
| `desktop_inventory_receipt_create` | [commands.rs:5215](../web-desktop/src-tauri/src/desktop/commands.rs#L5215) | require_permission | inventory.record |
| `desktop_inventory_receipt_photo` | [commands.rs:5226](../web-desktop/src-tauri/src/desktop/commands.rs#L5226) | require_any_permission | inventory.view, accounting.view |
| `desktop_inventory_recipients` | [commands.rs:5039](../web-desktop/src-tauri/src/desktop/commands.rs#L5039) | require_permission | inventory.record |
| `desktop_inventory_record_mutation` | [commands.rs:5097](../web-desktop/src-tauri/src/desktop/commands.rs#L5097) | require_permission | inventory::izin_untuk_alasan(alasan) |
| `desktop_inventory_record_opname` | [commands.rs:5410](../web-desktop/src-tauri/src/desktop/commands.rs#L5410) | require_permission | inventory.adjust |
| `desktop_inventory_register_units` | [commands.rs:5432](../web-desktop/src-tauri/src/desktop/commands.rs#L5432) | require_permission | inventory.manage |
| `desktop_inventory_request_cancel` | [commands.rs:5193](../web-desktop/src-tauri/src/desktop/commands.rs#L5193) | require_permission | inventory.record |
| `desktop_inventory_request_close` | [commands.rs:5204](../web-desktop/src-tauri/src/desktop/commands.rs#L5204) | require_permission | inventory.record |
| `desktop_inventory_request_decide` | [commands.rs:5245](../web-desktop/src-tauri/src/desktop/commands.rs#L5245) | require_permission | accounting.manage |
| `desktop_inventory_request_list` | [commands.rs:5172](../web-desktop/src-tauri/src/desktop/commands.rs#L5172) | require_any_permission | inventory.view, accounting.view |
| `desktop_inventory_request_save` | [commands.rs:5183](../web-desktop/src-tauri/src/desktop/commands.rs#L5183) | require_permission | inventory.record |
| `desktop_inventory_save_code_prefixes` | [commands.rs:5058](../web-desktop/src-tauri/src/desktop/commands.rs#L5058) | require_permission | inventory.manage |
| `desktop_inventory_save_column` | [commands.rs:5068](../web-desktop/src-tauri/src/desktop/commands.rs#L5068) | require_permission | inventory.manage |
| `desktop_inventory_save_item` | [commands.rs:5047](../web-desktop/src-tauri/src/desktop/commands.rs#L5047) | require_permission | inventory.manage |
| `desktop_inventory_save_unit` | [commands.rs:5442](../web-desktop/src-tauri/src/desktop/commands.rs#L5442) | require_permission | inventory.manage |
| `desktop_inventory_service_cancel` | [commands.rs:5160](../web-desktop/src-tauri/src/desktop/commands.rs#L5160) | require_permission | inventory.record |
| `desktop_inventory_service_close` | [commands.rs:5150](../web-desktop/src-tauri/src/desktop/commands.rs#L5150) | require_permission | inventory.record |
| `desktop_inventory_service_history` | [commands.rs:5305](../web-desktop/src-tauri/src/desktop/commands.rs#L5305) | require_permission | inventory.view |
| `desktop_inventory_service_save` | [commands.rs:5140](../web-desktop/src-tauri/src/desktop/commands.rs#L5140) | require_permission | inventory.record |
| `desktop_inventory_stock_card` | [commands.rs:5451](../web-desktop/src-tauri/src/desktop/commands.rs#L5451) | require_permission | inventory.view |
| `desktop_issue_recovery_codes` | [commands.rs:1031](../web-desktop/src-tauri/src/desktop/commands.rs#L1031) | require_session | — |
| `desktop_link_bootstrap_database` | [commands.rs:402](../web-desktop/src-tauri/src/desktop/commands.rs#L402) | publik: provisioning, dijaga ensure_bootstrap_window_open | — |
| `desktop_list_articles` | [commands.rs:6861](../web-desktop/src-tauri/src/desktop/commands.rs#L6861) | require_permission | content.view |
| `desktop_list_assessments` | [commands.rs:6698](../web-desktop/src-tauri/src/desktop/commands.rs#L6698) | require_permission | grades.view |
| `desktop_list_attendance_photos` | [commands.rs:1439](../web-desktop/src-tauri/src/desktop/commands.rs#L1439) | require_permission | attendance_photo.view |
| `desktop_list_counseling_cases` | [commands.rs:5943](../web-desktop/src-tauri/src/desktop/commands.rs#L5943) | require_permission | counseling.view |
| `desktop_list_devices` | [commands.rs:2425](../web-desktop/src-tauri/src/desktop/commands.rs#L2425) | require_permission | settings.manage |
| `desktop_list_employee_identity_history` | [commands.rs:822](../web-desktop/src-tauri/src/desktop/commands.rs#L822) | require_permission | employees.view |
| `desktop_list_face_templates` | [commands.rs:1534](../web-desktop/src-tauri/src/desktop/commands.rs#L1534) | require_permission | face_template.view |
| `desktop_list_password_reset_history` | [commands.rs:802](../web-desktop/src-tauri/src/desktop/commands.rs#L802) | require_permission | password_reset.view |
| `desktop_list_payroll_runs` | [commands.rs:2600](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2600) | require_permission | payroll.view |
| `desktop_list_personnel_photo_status` | [commands.rs:5626](../web-desktop/src-tauri/src/desktop/commands.rs#L5626) | require_any_permission | &academic::PHOTO_STATUS_PERMISSIONS |
| `desktop_list_pmb_registrants` | [commands.rs:6079](../web-desktop/src-tauri/src/desktop/commands.rs#L6079) | require_permission | pmb.view |
| `desktop_list_pmb_waves` | [commands.rs:6047](../web-desktop/src-tauri/src/desktop/commands.rs#L6047) | require_permission | pmb.view |
| `desktop_list_student_dapodik` | [commands.rs:6313](../web-desktop/src-tauri/src/desktop/commands.rs#L6313) | require_permission | pmb.view |
| `desktop_list_student_files` | [commands.rs:6400](../web-desktop/src-tauri/src/desktop/commands.rs#L6400) | require_permission | pmb.view |
| `desktop_list_teaching_journals` | [commands.rs:3060](../web-desktop/src-tauri/src/desktop/commands.rs#L3060) | require_permission | teaching_journal.view |
| `desktop_list_wa_notifications` | [commands.rs:5737](../web-desktop/src-tauri/src/desktop/commands.rs#L5737) | require_permission | notification.view |
| `desktop_loan_decide` | [commands.rs:3330](../web-desktop/src-tauri/src/desktop/commands.rs#L3330) | require_permission | loan.approve |
| `desktop_loan_defer` | [commands.rs:3376](../web-desktop/src-tauri/src/desktop/commands.rs#L3376) | require_permission | loan.manage |
| `desktop_loan_detail` | [commands.rs:3302](../web-desktop/src-tauri/src/desktop/commands.rs#L3302) | require_permission | loan.view |
| `desktop_loan_list` | [commands.rs:3296](../web-desktop/src-tauri/src/desktop/commands.rs#L3296) | require_permission | loan.view |
| `desktop_loan_pay_off` | [commands.rs:3359](../web-desktop/src-tauri/src/desktop/commands.rs#L3359) | require_permission | loan.manage |
| `desktop_loan_people` | [commands.rs:3313](../web-desktop/src-tauri/src/desktop/commands.rs#L3313) | require_permission | loan.manage |
| `desktop_loan_save` | [commands.rs:3319](../web-desktop/src-tauri/src/desktop/commands.rs#L3319) | require_permission | loan.manage |
| `desktop_loan_undefer` | [commands.rs:3393](../web-desktop/src-tauri/src/desktop/commands.rs#L3393) | require_permission | loan.manage |
| `desktop_login` | [commands.rs:463](../web-desktop/src-tauri/src/desktop/commands.rs#L463) | publik: login | — |
| `desktop_logout` | [commands.rs:708](../web-desktop/src-tauri/src/desktop/commands.rs#L708) | publik: logout tanpa sesi tetap sah dan tidak berbuat apa pun | — |
| `desktop_open_external_url` | [commands.rs:6957](../web-desktop/src-tauri/src/desktop/commands.rs#L6957) | require_session | — |
| `desktop_password_recovery_with_code` | [commands.rs:763](../web-desktop/src-tauri/src/desktop/commands.rs#L763) | publik: lupa password dengan kode pemulihan, dijaga rate limit login | — |
| `desktop_password_reset_approve` | [commands.rs:733](../web-desktop/src-tauri/src/desktop/commands.rs#L733) | require_permission | password_reset.approve |
| `desktop_password_reset_complete` | [commands.rs:952](../web-desktop/src-tauri/src/desktop/commands.rs#L952) | publik: lupa password: token sekali pakai 30 menit | — |
| `desktop_password_reset_confirm` | [commands.rs:891](../web-desktop/src-tauri/src/desktop/commands.rs#L891) | publik: lupa password: konfirmasi identitas | — |
| `desktop_password_reset_inspect` | [commands.rs:940](../web-desktop/src-tauri/src/desktop/commands.rs#L940) | publik: lupa password: periksa token sekali pakai | — |
| `desktop_password_reset_lookup` | [commands.rs:879](../web-desktop/src-tauri/src/desktop/commands.rs#L879) | publik: lupa password: cari akun, dijaga rate limit | — |
| `desktop_password_reset_route` | [commands.rs:793](../web-desktop/src-tauri/src/desktop/commands.rs#L793) | publik: lupa password: jalur penyerahan token | — |
| `desktop_password_reset_swap_challenge` | [commands.rs:904](../web-desktop/src-tauri/src/desktop/commands.rs#L904) | publik: lupa password: tantangan acak | — |
| `desktop_password_reset_verify` | [commands.rs:918](../web-desktop/src-tauri/src/desktop/commands.rs#L918) | publik: lupa password: verifikasi foto | — |
| `desktop_payroll_rapel_cancel` | [commands.rs:3433](../web-desktop/src-tauri/src/desktop/commands.rs#L3433) | require_permission | payroll.rapel.manage |
| `desktop_payroll_rapel_detect` | [commands.rs:3412](../web-desktop/src-tauri/src/desktop/commands.rs#L3412) | require_permission | payroll.rapel.manage |
| `desktop_payroll_rapel_list` | [commands.rs:3404](../web-desktop/src-tauri/src/desktop/commands.rs#L3404) | require_permission | payroll.view |
| `desktop_payroll_rapel_save` | [commands.rs:3424](../web-desktop/src-tauri/src/desktop/commands.rs#L3424) | require_permission | payroll.rapel.manage |
| `desktop_payroll_sesi_luar_jadwal` | [commands.rs:1753](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1753) | require_permission | payroll.view |
| `desktop_payroll_slip_email_cancel` | [commands.rs:4326](../web-desktop/src-tauri/src/desktop/commands.rs#L4326) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM |
| `desktop_payroll_slip_email_drain` | [commands.rs:4338](../web-desktop/src-tauri/src/desktop/commands.rs#L4338) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM |
| `desktop_payroll_slip_email_enqueue` | [commands.rs:4306](../web-desktop/src-tauri/src/desktop/commands.rs#L4306) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM |
| `desktop_payroll_slip_email_settings` | [commands.rs:4271](../web-desktop/src-tauri/src/desktop/commands.rs#L4271) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN |
| `desktop_payroll_slip_email_settings_save` | [commands.rs:4282](../web-desktop/src-tauri/src/desktop/commands.rs#L4282) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN |
| `desktop_payroll_slip_email_status` | [commands.rs:4294](../web-desktop/src-tauri/src/desktop/commands.rs#L4294) | require_permission | payroll_slip_email::IZIN_SLIP_EMAIL_LIHAT |
| `desktop_promote_pmb_registrant` | [commands.rs:6218](../web-desktop/src-tauri/src/desktop/commands.rs#L6218) | require_permission | pmb.promote, students.manage |
| `desktop_purge_attendance_photos` | [commands.rs:1493](../web-desktop/src-tauri/src/desktop/commands.rs#L1493) | require_permission | attendance_photo.delete |
| `desktop_purge_password_reset_history` | [commands.rs:859](../web-desktop/src-tauri/src/desktop/commands.rs#L859) | require_permission | password_reset.delete |
| `desktop_queue_wa_notification` | [commands.rs:5681](../web-desktop/src-tauri/src/desktop/commands.rs#L5681) | require_permission | notification.manage |
| `desktop_report_a1_yearly` | [commands.rs:4237](../web-desktop/src-tauri/src/desktop/commands.rs#L4237) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_bpjs_monthly` | [commands.rs:4225](../web-desktop/src-tauri/src/desktop/commands.rs#L4225) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_pph_monthly` | [commands.rs:4213](../web-desktop/src-tauri/src/desktop/commands.rs#L4213) | izin_lapor | lapor_pajak::IZIN_LAPOR[0], lapor_pajak::IZIN_LAPOR[1] |
| `desktop_report_setting` | [commands.rs:4249](../web-desktop/src-tauri/src/desktop/commands.rs#L4249) | require_permission | lapor_pajak::IZIN_PEMOTONG |
| `desktop_report_setting_save` | [commands.rs:4259](../web-desktop/src-tauri/src/desktop/commands.rs#L4259) | require_permission | lapor_pajak::IZIN_PEMOTONG |
| `desktop_reset_wali_password` | [commands.rs:2870](../web-desktop/src-tauri/src/desktop/commands.rs#L2870) | require_permission | students.reset_wali_password |
| `desktop_resolve_sync_conflicts` | [commands.rs:1880](../web-desktop/src-tauri/src/desktop/commands.rs#L1880) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_resolve_sync_conflicts_local` | [commands.rs:1890](../web-desktop/src-tauri/src/desktop/commands.rs#L1890) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_restore_device` | [commands.rs:2446](../web-desktop/src-tauri/src/desktop/commands.rs#L2446) | require_permission | settings.manage |
| `desktop_retry_failed_sync` | [commands.rs:1870](../web-desktop/src-tauri/src/desktop/commands.rs#L1870) | require_permission, desktop_sync_now | sync.retry, sync.view |
| `desktop_revoke_device` | [commands.rs:2434](../web-desktop/src-tauri/src/desktop/commands.rs#L2434) | require_permission | settings.manage |
| `desktop_rotate_employee_token` | [commands.rs:1347](../web-desktop/src-tauri/src/desktop/commands.rs#L1347) | require_permission | employees.manage |
| `desktop_save_academic_assignment` | [commands.rs:2767](../web-desktop/src-tauri/src/desktop/commands.rs#L2767) | require_permission | academic.manage |
| `desktop_save_academic_class` | [commands.rs:2666](../web-desktop/src-tauri/src/desktop/commands.rs#L2666) | require_permission | academic.manage |
| `desktop_save_academic_department` | [commands.rs:2631](../web-desktop/src-tauri/src/desktop/commands.rs#L2631) | require_permission | academic.manage |
| `desktop_save_academic_subject` | [commands.rs:2700](../web-desktop/src-tauri/src/desktop/commands.rs#L2700) | require_permission | academic.manage |
| `desktop_save_academic_unit` | [commands.rs:2605](../web-desktop/src-tauri/src/desktop/commands.rs#L2605) | require_permission | academic.manage |
| `desktop_save_academic_year` | [commands.rs:2567](../web-desktop/src-tauri/src/desktop/commands.rs#L2567) | require_permission | academic.manage |
| `desktop_save_alfa_settings` | [commands.rs:2122](../web-desktop/src-tauri/src/desktop/commands.rs#L2122) | require_permission | settings.manage |
| `desktop_save_article` | [commands.rs:6887](../web-desktop/src-tauri/src/desktop/commands.rs#L6887) | require_permission | content.manage |
| `desktop_save_assessment` | [commands.rs:6729](../web-desktop/src-tauri/src/desktop/commands.rs#L6729) | require_permission | grades.manage |
| `desktop_save_bpjs_rule` | [commands.rs:1554](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1554) | require_permission | payroll.config.manage |
| `desktop_save_bpjs_rules` | [commands.rs:1683](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1683) | require_permission | payroll.config.manage |
| `desktop_save_class_attendance` | [commands.rs:2929](../web-desktop/src-tauri/src/desktop/commands.rs#L2929) | require_permission | class_attendance.manage |
| `desktop_save_class_attendance_gabungan` | [commands.rs:2946](../web-desktop/src-tauri/src/desktop/commands.rs#L2946) | require_permission | class_attendance.manage |
| `desktop_save_face_template` | [commands.rs:1542](../web-desktop/src-tauri/src/desktop/commands.rs#L1542) | require_permission | face_template.manage |
| `desktop_save_file` | [commands.rs:2021](../web-desktop/src-tauri/src/desktop/commands.rs#L2021) | require_session | — |
| `desktop_save_id_card_template` | [commands.rs:2225](../web-desktop/src-tauri/src/desktop/commands.rs#L2225) | require_permission | employees.manage |
| `desktop_save_jp_rate` | [commands.rs:930](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L930) | require_permission | payroll.config.manage |
| `desktop_save_jp_settings` | [commands.rs:3016](../web-desktop/src-tauri/src/desktop/commands.rs#L3016) | require_permission | settings.manage |
| `desktop_save_lesson_period` | [commands.rs:2977](../web-desktop/src-tauri/src/desktop/commands.rs#L2977) | require_permission | settings.manage |
| `desktop_save_mail_config` | [commands.rs:993](../web-desktop/src-tauri/src/desktop/commands.rs#L993) | require_mail_admin | settings.manage |
| `desktop_save_overtime_rule` | [commands.rs:581](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L581) | require_permission | payroll.config.manage |
| `desktop_save_overtime_rules` | [commands.rs:674](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L674) | require_permission | payroll.config.manage |
| `desktop_save_page_content` | [commands.rs:6917](../web-desktop/src-tauri/src/desktop/commands.rs#L6917) | require_permission | content.manage |
| `desktop_save_pajak_status_tidak_tetap` | [commands.rs:3030](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L3030) | require_permission | payroll.config.manage |
| `desktop_save_payroll_component` | [commands.rs:1159](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1159) | require_permission | payroll.config.manage |
| `desktop_save_personnel_photo` | [commands.rs:5524](../web-desktop/src-tauri/src/desktop/commands.rs#L5524) | require_permission | kind.manage_permission() |
| `desktop_save_pmb_file` | [commands.rs:6374](../web-desktop/src-tauri/src/desktop/commands.rs#L6374) | require_permission | pmb.manage |
| `desktop_save_pmb_wave` | [commands.rs:6056](../web-desktop/src-tauri/src/desktop/commands.rs#L6056) | require_permission | pmb.manage |
| `desktop_save_salary_config` | [commands.rs:281](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L281) | require_permission | payroll.config.manage |
| `desktop_save_salary_configs_bulk` | [commands.rs:500](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L500) | require_permission | payroll.config.manage |
| `desktop_save_scores` | [commands.rs:6750](../web-desktop/src-tauri/src/desktop/commands.rs#L6750) | require_permission | grades.manage |
| `desktop_save_student` | [commands.rs:2832](../web-desktop/src-tauri/src/desktop/commands.rs#L2832) | require_permission | students.manage |
| `desktop_save_student_dapodik` | [commands.rs:6324](../web-desktop/src-tauri/src/desktop/commands.rs#L6324) | require_permission | pmb.manage, students.manage |
| `desktop_save_student_file` | [commands.rs:6421](../web-desktop/src-tauri/src/desktop/commands.rs#L6421) | require_permission | pmb.manage, students.manage |
| `desktop_save_tax_rule` | [commands.rs:1395](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1395) | require_permission | payroll.config.manage |
| `desktop_save_tax_rules` | [commands.rs:1487](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L1487) | require_permission | payroll.config.manage |
| `desktop_save_teacher` | [commands.rs:2805](../web-desktop/src-tauri/src/desktop/commands.rs#L2805) | require_permission | teachers.manage |
| `desktop_save_teacher_overtime_policy` | [commands.rs:843](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L843) | require_permission | payroll.config.manage |
| `desktop_save_teaching_journal` | [commands.rs:3082](../web-desktop/src-tauri/src/desktop/commands.rs#L3082) | require_permission | teaching_journal.manage |
| `desktop_save_teaching_schedule` | [commands.rs:2736](../web-desktop/src-tauri/src/desktop/commands.rs#L2736) | require_permission | academic.manage |
| `desktop_save_telegram_config` | [commands.rs:5845](../web-desktop/src-tauri/src/desktop/commands.rs#L5845) | require_telegram_admin | settings.manage |
| `desktop_save_turso_config` | [commands.rs:2289](../web-desktop/src-tauri/src/desktop/commands.rs#L2289) | require_permission | settings.manage |
| `desktop_save_wa_config` | [commands.rs:5915](../web-desktop/src-tauri/src/desktop/commands.rs#L5915) | require_permission | notification.manage |
| `desktop_save_wa_templates` | [commands.rs:5898](../web-desktop/src-tauri/src/desktop/commands.rs#L5898) | require_permission | notification.template |
| `desktop_send_telegram_test` | [commands.rs:5867](../web-desktop/src-tauri/src/desktop/commands.rs#L5867) | require_telegram_admin | settings.manage |
| `desktop_send_test_mail` | [commands.rs:979](../web-desktop/src-tauri/src/desktop/commands.rs#L979) | require_mail_admin | settings.manage |
| `desktop_set_active_academic_year` | [commands.rs:2585](../web-desktop/src-tauri/src/desktop/commands.rs#L2585) | require_permission | academic.manage |
| `desktop_set_employee_status` | [commands.rs:1328](../web-desktop/src-tauri/src/desktop/commands.rs#L1328) | require_permission | employees.manage |
| `desktop_set_role_permissions` | [commands.rs:1269](../web-desktop/src-tauri/src/desktop/commands.rs#L1269) | require_permission | roles.manage |
| `desktop_submit_qr_scan` | [commands.rs:1390](../web-desktop/src-tauri/src/desktop/commands.rs#L1390) | require_permission | scanner.use |
| `desktop_sync_now` | [commands.rs:1845](../web-desktop/src-tauri/src/desktop/commands.rs#L1845) | require_permission | sync.view |
| `desktop_test_turso_connection` | [commands.rs:2328](../web-desktop/src-tauri/src/desktop/commands.rs#L2328) | require_permission | settings.manage |
| `desktop_transfer_banks` | [commands.rs:4144](../web-desktop/src-tauri/src/desktop/commands.rs#L4144) | require_session | — |
| `desktop_transfer_export` | [commands.rs:4193](../web-desktop/src-tauri/src/desktop/commands.rs#L4193) | require_permission | transfer::IZIN_UNDUH[0], transfer::IZIN_UNDUH[1] |
| `desktop_transfer_preview` | [commands.rs:4180](../web-desktop/src-tauri/src/desktop/commands.rs#L4180) | require_permission | transfer::IZIN_UNDUH[0], transfer::IZIN_UNDUH[1] |
| `desktop_transfer_settings` | [commands.rs:4154](../web-desktop/src-tauri/src/desktop/commands.rs#L4154) | require_permission, require_any_permission | &[transfer::IZIN_PENGATURAN, transfer::IZIN_UNDUH[0]], transfer::IZIN_PENGATURAN, transfer::IZIN_UNDUH[1] |
| `desktop_transfer_settings_save` | [commands.rs:4167](../web-desktop/src-tauri/src/desktop/commands.rs#L4167) | require_permission | transfer::IZIN_PENGATURAN |
| `desktop_transition_payroll_status` | [commands.rs:2776](../web-desktop/src-tauri/src/desktop/payroll/commands.rs#L2776) | require_permission | required_permission |
| `desktop_trigger_generate_alfa` | [commands.rs:2154](../web-desktop/src-tauri/src/desktop/commands.rs#L2154) | require_permission | alfa.trigger |
| `desktop_uks_adopt` | [commands.rs:5386](../web-desktop/src-tauri/src/desktop/commands.rs#L5386) | require_any_permission | uks.record, uks.delete |
| `desktop_uks_delete` | [commands.rs:5375](../web-desktop/src-tauri/src/desktop/commands.rs#L5375) | require_permission | uks.delete |
| `desktop_uks_form_data` | [commands.rs:5350](../web-desktop/src-tauri/src/desktop/commands.rs#L5350) | require_permission | uks.record |
| `desktop_uks_list` | [commands.rs:5339](../web-desktop/src-tauri/src/desktop/commands.rs#L5339) | require_permission | uks.view |
| `desktop_uks_medicines` | [commands.rs:5395](../web-desktop/src-tauri/src/desktop/commands.rs#L5395) | require_permission | uks.view |
| `desktop_uks_open` | [commands.rs:5356](../web-desktop/src-tauri/src/desktop/commands.rs#L5356) | require_permission | uks.record |
| `desktop_uks_save` | [commands.rs:5365](../web-desktop/src-tauri/src/desktop/commands.rs#L5365) | require_permission | uks.record |
| `desktop_update_app_display_name` | [commands.rs:1826](../web-desktop/src-tauri/src/desktop/commands.rs#L1826) | require_permission | settings.manage |
| `desktop_update_attendance` | [commands.rs:1666](../web-desktop/src-tauri/src/desktop/commands.rs#L1666) | require_permission | history.edit |
| `desktop_update_company_profile` | [commands.rs:2207](../web-desktop/src-tauri/src/desktop/commands.rs#L2207) | require_permission | settings.manage |
| `desktop_update_counseling_case` | [commands.rs:5994](../web-desktop/src-tauri/src/desktop/commands.rs#L5994) | require_permission | counseling.manage |
| `desktop_update_employee` | [commands.rs:1318](../web-desktop/src-tauri/src/desktop/commands.rs#L1318) | require_permission | employees.manage |
| `desktop_update_geofence_settings` | [commands.rs:1770](../web-desktop/src-tauri/src/desktop/commands.rs#L1770) | require_permission | branding.manage |
| `desktop_update_holiday` | [commands.rs:2056](../web-desktop/src-tauri/src/desktop/commands.rs#L2056) | require_permission | holidays.manage |
| `desktop_update_holiday_whitelist` | [commands.rs:2097](../web-desktop/src-tauri/src/desktop/commands.rs#L2097) | require_permission | holidays.manage |
| `desktop_update_id_card` | [commands.rs:1747](../web-desktop/src-tauri/src/desktop/commands.rs#L1747) | require_permission | employees.manage |
| `desktop_update_operator` | [commands.rs:1215](../web-desktop/src-tauri/src/desktop/commands.rs#L1215) | require_permission | operators.manage |
| `desktop_update_pmb_status` | [commands.rs:6127](../web-desktop/src-tauri/src/desktop/commands.rs#L6127) | require_permission | pmb.manage |
| `desktop_update_role` | [commands.rs:1259](../web-desktop/src-tauri/src/desktop/commands.rs#L1259) | require_permission | roles.manage |
| `desktop_update_scan_security` | [commands.rs:1583](../web-desktop/src-tauri/src/desktop/commands.rs#L1583) | require_permission | settings.manage |
| `desktop_update_scanner_settings` | [commands.rs:1800](../web-desktop/src-tauri/src/desktop/commands.rs#L1800) | require_permission | branding.manage |
| `desktop_update_shift` | [commands.rs:1371](../web-desktop/src-tauri/src/desktop/commands.rs#L1371) | require_permission | shifts.manage |
| `desktop_upload_content_image` | [commands.rs:6928](../web-desktop/src-tauri/src/desktop/commands.rs#L6928) | require_permission | content.manage |

## Semua handler route

| Situs | Metode | URL | Penjaga | Izin | Asal | Batas laju |
|---|---|---|---|---|---|---|
| web-desktop | POST | [/api/academic/assignments](../web-desktop/src/app/api/academic/assignments/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/assignments/query](../web-desktop/src/app/api/academic/assignments/query/route.ts#L14) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/delete](../web-desktop/src/app/api/academic/attendance/delete/route.ts#L19) | requireWebPermission | class_attendance.delete | ya | — |
| web-desktop | POST | [/api/academic/attendance/detail/query](../web-desktop/src/app/api/academic/attendance/detail/query/route.ts#L15) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/reconciliation/query](../web-desktop/src/app/api/academic/attendance/reconciliation/query/route.ts#L14) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/roster/query](../web-desktop/src/app/api/academic/attendance/roster/query/route.ts#L15) | requireWebPermission | class_attendance.view | ya | — |
| web-desktop | POST | [/api/academic/attendance/save](../web-desktop/src/app/api/academic/attendance/save/route.ts#L26) | requireWebPermission | class_attendance.manage | ya | — |
| web-desktop | POST | [/api/academic/attendance/save-gabungan](../web-desktop/src/app/api/academic/attendance/save-gabungan/route.ts#L58) | requireWebPermission | class_attendance.manage | ya | — |
| web-desktop | POST | [/api/academic/attendance/sessions/query](../web-desktop/src/app/api/academic/attendance/sessions/query/route.ts#L17) | requireAnyWebPermission | class_attendance.view, teaching_journal.view | ya | — |
| web-desktop | POST | [/api/academic/classes](../web-desktop/src/app/api/academic/classes/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/classes/query](../web-desktop/src/app/api/academic/classes/query/route.ts#L14) | requireAnyWebPermission | academic.view, class_attendance.view, teaching_journal.view, grades.view | ya | — |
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
| web-desktop | POST | [/api/academic/grades/delete](../web-desktop/src/app/api/academic/grades/delete/route.ts#L18) | requireWebPermission | grades.delete | ya | — |
| web-desktop | POST | [/api/academic/grades/delete-type](../web-desktop/src/app/api/academic/grades/delete-type/route.ts#L24) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/erapor](../web-desktop/src/app/api/academic/grades/erapor/route.ts#L26) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/get](../web-desktop/src/app/api/academic/grades/get/route.ts#L17) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/query](../web-desktop/src/app/api/academic/grades/query/route.ts#L31) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/recap](../web-desktop/src/app/api/academic/grades/recap/route.ts#L27) | requireWebPermission | grades.view | ya | — |
| web-desktop | POST | [/api/academic/grades/save](../web-desktop/src/app/api/academic/grades/save/route.ts#L22) | requireWebPermission | grades.manage | ya | — |
| web-desktop | POST | [/api/academic/grades/save-school-days](../web-desktop/src/app/api/academic/grades/save-school-days/route.ts#L29) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/save-type](../web-desktop/src/app/api/academic/grades/save-type/route.ts#L18) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/save-weights](../web-desktop/src/app/api/academic/grades/save-weights/route.ts#L29) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/grades/scores](../web-desktop/src/app/api/academic/grades/scores/route.ts#L22) | requireWebPermission | grades.manage | ya | — |
| web-desktop | POST | [/api/academic/grades/set-lock](../web-desktop/src/app/api/academic/grades/set-lock/route.ts#L27) | requireWebPermission | grades.configure | ya | — |
| web-desktop | POST | [/api/academic/id-cards/backfill](../web-desktop/src/app/api/academic/id-cards/backfill/route.ts#L13) | requireWebPermission | employees.manage | ya | — |
| web-desktop | POST | [/api/academic/journal/delete](../web-desktop/src/app/api/academic/journal/delete/route.ts#L19) | requireWebPermission | teaching_journal.delete | ya | — |
| web-desktop | POST | [/api/academic/journal/query](../web-desktop/src/app/api/academic/journal/query/route.ts#L17) | requireWebPermission | teaching_journal.view | ya | — |
| web-desktop | POST | [/api/academic/journal/save](../web-desktop/src/app/api/academic/journal/save/route.ts#L19) | requireWebPermission | teaching_journal.manage | ya | — |
| web-desktop | POST | [/api/academic/ledger/delete](../web-desktop/src/app/api/academic/ledger/delete/route.ts#L15) | requireWebPermission | attendance_ledger.delete | ya | — |
| web-desktop | POST | [/api/academic/ledger/freeze](../web-desktop/src/app/api/academic/ledger/freeze/route.ts#L18) | requireWebPermission | attendance_ledger.manage | ya | — |
| web-desktop | POST | [/api/academic/ledger/preview](../web-desktop/src/app/api/academic/ledger/preview/route.ts#L15) | requireWebPermission | attendance_ledger.view | ya | — |
| web-desktop | POST | [/api/academic/ledger/query](../web-desktop/src/app/api/academic/ledger/query/route.ts#L15) | requireWebPermission | attendance_ledger.view | ya | — |
| web-desktop | POST | [/api/academic/periods](../web-desktop/src/app/api/academic/periods/route.ts#L30) | requireWebPermission, requireAnyWebPermission | settings.manage, home.view, class_attendance.view, teaching_journal.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/delete](../web-desktop/src/app/api/academic/pmb/files/delete/route.ts#L20) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/get](../web-desktop/src/app/api/academic/pmb/files/get/route.ts#L24) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/files/save](../web-desktop/src/app/api/academic/pmb/files/save/route.ts#L24) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/delete](../web-desktop/src/app/api/academic/pmb/registrants/delete/route.ts#L17) | requireWebPermission | pmb.delete | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/get](../web-desktop/src/app/api/academic/pmb/registrants/get/route.ts#L17) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment](../web-desktop/src/app/api/academic/pmb/registrants/payment/route.ts#L33) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment-cancel](../web-desktop/src/app/api/academic/pmb/registrants/payment-cancel/route.ts#L28) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/payment-deadline](../web-desktop/src/app/api/academic/pmb/registrants/payment-deadline/route.ts#L30) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/promote](../web-desktop/src/app/api/academic/pmb/registrants/promote/route.ts#L54) | requireWebPermission | pmb.promote, students.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/query](../web-desktop/src/app/api/academic/pmb/registrants/query/route.ts#L18) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/registrants/status](../web-desktop/src/app/api/academic/pmb/registrants/status/route.ts#L26) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/delete](../web-desktop/src/app/api/academic/pmb/waves/delete/route.ts#L17) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/query](../web-desktop/src/app/api/academic/pmb/waves/query/route.ts#L16) | requireWebPermission | pmb.view | ya | — |
| web-desktop | POST | [/api/academic/pmb/waves/save](../web-desktop/src/app/api/academic/pmb/waves/save/route.ts#L18) | requireWebPermission | pmb.manage | ya | — |
| web-desktop | POST | [/api/academic/schedules](../web-desktop/src/app/api/academic/schedules/route.ts#L28) | requireWebPermission, requireAnyWebPermission | academic.manage, academic.view, class_attendance.view, teaching_journal.view | ya | — |
| web-desktop | POST | [/api/academic/subjects](../web-desktop/src/app/api/academic/subjects/route.ts#L18) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/subjects/query](../web-desktop/src/app/api/academic/subjects/query/route.ts#L13) | requireAnyWebPermission | academic.view, class_attendance.view, teaching_journal.view, grades.view | ya | — |
| web-desktop | POST | [/api/academic/units](../web-desktop/src/app/api/academic/units/route.ts#L15) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/units/query](../web-desktop/src/app/api/academic/units/query/route.ts#L13) | requireWebPermission | academic.view | ya | — |
| web-desktop | POST | [/api/academic/wali-credentials](../web-desktop/src/app/api/academic/wali-credentials/route.ts#L101) | requireWebPermission | students.view, students.reset_wali_password | ya | — |
| web-desktop | POST | [/api/academic/years](../web-desktop/src/app/api/academic/years/route.ts#L19) | requireWebPermission | academic.manage | ya | — |
| web-desktop | POST | [/api/academic/years/query](../web-desktop/src/app/api/academic/years/query/route.ts#L13) | requireAnyWebPermission | academic.view, class_attendance.view, teaching_journal.view, grades.view | ya | — |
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
| web-desktop | POST | [/api/attendance-audit](../web-desktop/src/app/api/attendance-audit/route.ts#L13) | requireWebPermission | alfa.trigger | ya | — |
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
| web-desktop | POST | [/api/billing/cancel](../web-desktop/src/app/api/billing/cancel/route.ts#L27) | requireWebPermission | billing.cancel | ya | — |
| web-desktop | POST | [/api/billing/cancel-payment](../web-desktop/src/app/api/billing/cancel-payment/route.ts#L27) | requireWebPermission | billing.cancel | ya | — |
| web-desktop | POST | [/api/billing/delete-rate](../web-desktop/src/app/api/billing/delete-rate/route.ts#L20) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/discounts](../web-desktop/src/app/api/billing/discounts/route.ts#L16) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/issue](../web-desktop/src/app/api/billing/issue/route.ts#L28) | requireWebPermission | billing.manage | ya | — |
| web-desktop | POST | [/api/billing/list](../web-desktop/src/app/api/billing/list/route.ts#L28) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/master](../web-desktop/src/app/api/billing/master/route.ts#L16) | requireWebPermission | billing.view | ya | — |
| web-desktop | POST | [/api/billing/move-to-deposit](../web-desktop/src/app/api/billing/move-to-deposit/route.ts#L27) | requireWebPermission | billing.cancel | ya | — |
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
| web-desktop | PATCH | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L115) | prepare | employees.manage | **tidak** | — |
| web-desktop | POST | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L98) | prepare | employees.manage | **tidak** | — |
| web-desktop | PUT | [/api/employees](../web-desktop/src/app/api/employees/route.ts#L135) | prepare | employees.manage | **tidak** | — |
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
| web-desktop | POST | [/api/id-cards/templates](../web-desktop/src/app/api/id-cards/templates/route.ts#L28) | requireAnyWebPermission | employees.view, employees.manage | ya | — |
| web-desktop | PUT | [/api/id-cards/templates](../web-desktop/src/app/api/id-cards/templates/route.ts#L46) | prepare | employees.manage | **tidak** | — |
| web-desktop | POST | [/api/id-cards/templates/query](../web-desktop/src/app/api/id-cards/templates/query/route.ts#L14) | requireAnyWebPermission | employees.view, employees.manage | ya | — |
| web-desktop | POST | [/api/installment/close](../web-desktop/src/app/api/installment/close/route.ts#L25) | requireWebPermission | installment.cancel | ya | — |
| web-desktop | POST | [/api/installment/payment](../web-desktop/src/app/api/installment/payment/route.ts#L21) | requireWebPermission | accounting.manage | ya | — |
| web-desktop | POST | [/api/installment/payment-cancel](../web-desktop/src/app/api/installment/payment-cancel/route.ts#L27) | requireWebPermission | installment.cancel | ya | — |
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
| web-desktop | POST | [/api/inventory/mutation/cancel](../web-desktop/src/app/api/inventory/mutation/cancel/route.ts#L24) | requireWebPermission | inventory.adjust | ya | — |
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
| web-desktop | POST | [/api/loans/decide](../web-desktop/src/app/api/loans/decide/route.ts#L27) | requireWebPermission | loan.approve | ya | — |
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
| web-desktop | DELETE | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L168) | requireWebPermission | payroll.config.manage | ya | — |
| web-desktop | POST | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L47) | requireWebPermission | payroll.view | **tidak** | — |
| web-desktop | PUT | [/api/payroll/config/components](../web-desktop/src/app/api/payroll/config/components/route.ts#L62) | requireWebPermission | payroll.config.manage | ya | — |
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
| web-desktop | POST | [/api/payroll/config/salary/bulk](../web-desktop/src/app/api/payroll/config/salary/bulk/route.ts#L36) | requireWebPermission | payroll.config.manage | ya | — |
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
| web-desktop | POST | [/api/payroll/sesi-luar-jadwal/query](../web-desktop/src/app/api/payroll/sesi-luar-jadwal/query/route.ts#L27) | requireWebPermission | payroll.view | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/cancel](../web-desktop/src/app/api/payroll/slip-email/cancel/route.ts#L26) | requireWebPermission | IZIN_SLIP_EMAIL_KIRIM | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/drain](../web-desktop/src/app/api/payroll/slip-email/drain/route.ts#L26) | requireWebPermission | IZIN_SLIP_EMAIL_KIRIM | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/enqueue](../web-desktop/src/app/api/payroll/slip-email/enqueue/route.ts#L28) | requireWebPermission | IZIN_SLIP_EMAIL_KIRIM | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/settings/query](../web-desktop/src/app/api/payroll/slip-email/settings/query/route.ts#L18) | requireWebPermission | IZIN_SLIP_EMAIL_PENGATURAN | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/settings/save](../web-desktop/src/app/api/payroll/slip-email/settings/save/route.ts#L32) | requireWebPermission | IZIN_SLIP_EMAIL_PENGATURAN | ya | — |
| web-desktop | POST | [/api/payroll/slip-email/status/query](../web-desktop/src/app/api/payroll/slip-email/status/query/route.ts#L26) | requireWebPermission | IZIN_SLIP_EMAIL_LIHAT | ya | — |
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
| web-desktop | POST | [/api/personnel/photo/delete](../web-desktop/src/app/api/personnel/photo/delete/route.ts#L26) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/query](../web-desktop/src/app/api/personnel/photo/query/route.ts#L23) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/status](../web-desktop/src/app/api/personnel/photo/status/route.ts#L22) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/personnel/photo/upload](../web-desktop/src/app/api/personnel/photo/upload/route.ts#L31) | requireWebSession | — | ya | — |
| web-public | POST | [/api/pmb/daftar](../web-public/src/app/api/pmb/daftar/route.ts#L41) | publik: formulir PMB publik, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/pmb/status](../web-public/src/app/api/pmb/status/route.ts#L46) | publik: cek status PMB, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/pmb/status/minta-otp](../web-public/src/app/api/pmb/status/minta-otp/route.ts#L38) | publik: OTP cek status PMB, dijaga rate limit | — | ya | ya |
| web-desktop | DELETE | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L86) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | PATCH | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L55) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | POST | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L39) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | PUT | [/api/roles](../web-desktop/src/app/api/roles/route.ts#L70) | prepareMutation | roles.manage | **tidak** | — |
| web-desktop | POST | [/api/roles/query](../web-desktop/src/app/api/roles/query/route.ts#L13) | requireWebPermission | roles.manage | ya | — |
| web-desktop | POST | [/api/scanner](../web-desktop/src/app/api/scanner/route.ts#L52) | requireWebPermission | scanner.use | ya | — |
| web-desktop | POST | [/api/settings/alfa](../web-desktop/src/app/api/settings/alfa/route.ts#L20) | requireAnyWebPermission | home.view, settings.manage, alfa.trigger | ya | — |
| web-desktop | PUT | [/api/settings/alfa](../web-desktop/src/app/api/settings/alfa/route.ts#L36) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/app-name](../web-desktop/src/app/api/settings/app-name/route.ts#L29) | publik: nama aplikasi tampil di layar login | — | ya | — |
| web-desktop | PUT | [/api/settings/app-name](../web-desktop/src/app/api/settings/app-name/route.ts#L41) | prepare | settings.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/branding/query](../web-desktop/src/app/api/settings/branding/query/route.ts#L21) | publik: branding tampil di layar login | — | ya | — |
| web-desktop | PUT | [/api/settings/company-profile](../web-desktop/src/app/api/settings/company-profile/route.ts#L22) | prepare | settings.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/company-profile/query](../web-desktop/src/app/api/settings/company-profile/query/route.ts#L13) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/devices](../web-desktop/src/app/api/settings/devices/route.ts#L22) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/devices/query](../web-desktop/src/app/api/settings/devices/query/route.ts#L17) | requireWebPermission | settings.manage | ya | — |
| web-desktop | POST | [/api/settings/geofence](../web-desktop/src/app/api/settings/geofence/route.ts#L43) | prepare | branding.manage | **tidak** | — |
| web-desktop | PUT | [/api/settings/geofence](../web-desktop/src/app/api/settings/geofence/route.ts#L52) | prepare | branding.manage | **tidak** | — |
| web-desktop | POST | [/api/settings/jp](../web-desktop/src/app/api/settings/jp/route.ts#L32) | requireAnyWebPermission | home.view, class_attendance.view, teaching_journal.view | ya | — |
| web-desktop | PUT | [/api/settings/jp](../web-desktop/src/app/api/settings/jp/route.ts#L51) | requireWebPermission | settings.manage | ya | — |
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
| web-desktop | POST | [/api/teachers/query](../web-desktop/src/app/api/teachers/query/route.ts#L17) | requireWebPermission, requireAnyWebPermission | teachers.view, class_attendance.view, teaching_journal.view | ya | — |
| web-desktop | POST | [/api/telegram/drain](../web-desktop/src/app/api/telegram/drain/route.ts#L25) | requireWebSession | — | ya | — |
| web-desktop | POST | [/api/uks/delete](../web-desktop/src/app/api/uks/delete/route.ts#L22) | requireWebPermission | uks.delete | ya | — |
| web-desktop | POST | [/api/uks/form-data](../web-desktop/src/app/api/uks/form-data/route.ts#L20) | requireWebPermission | uks.record | ya | — |
| web-desktop | POST | [/api/uks/medicines](../web-desktop/src/app/api/uks/medicines/route.ts#L22) | requireWebPermission | uks.view | ya | — |
| web-desktop | POST | [/api/uks/open](../web-desktop/src/app/api/uks/open/route.ts#L20) | requireWebPermission | uks.record | ya | — |
| web-desktop | POST | [/api/uks/query](../web-desktop/src/app/api/uks/query/route.ts#L26) | requireWebPermission | uks.view | ya | — |
| web-desktop | POST | [/api/uks/save](../web-desktop/src/app/api/uks/save/route.ts#L22) | requireWebPermission | uks.record | ya | — |
| web-public | POST | [/api/wali/ganti-password](../web-public/src/app/api/wali/ganti-password/route.ts#L21) | bacaSesiWali | — | ya | ya |
| web-public | POST | [/api/wali/keluar](../web-public/src/app/api/wali/keluar/route.ts#L22) | publik: logout wali tanpa sesi tetap sah | — | ya | — |
| web-public | POST | [/api/wali/masuk](../web-public/src/app/api/wali/masuk/route.ts#L31) | publik: login wali, dijaga rate limit | — | ya | ya |
| web-public | POST | [/api/wali/minta-otp](../web-public/src/app/api/wali/minta-otp/route.ts#L42) | publik: OTP login wali, dijaga rate limit | — | ya | ya |
