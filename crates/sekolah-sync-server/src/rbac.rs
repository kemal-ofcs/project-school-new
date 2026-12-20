use serde_json::Value;

pub const ROOT_SENSITIVE_PREFIXES: &[&str] = &[
    "payroll.",
    "billing.",
    "accounting.",
    "database_backup.",
    "roles.",
    "operators.",
    "settings.",
];

pub const SUPERADMIN_ONLY_SETTINGS: &[&str] = &[
    "app_license",
    "app_license_directive",
    "web_instance_id",
    "keamanan_blokir_root",
];

pub fn is_root_blocked_permission(permission: &str) -> bool {
    ROOT_SENSITIVE_PREFIXES
        .iter()
        .any(|prefix| permission.starts_with(prefix))
}

/// Daftar izin (salah satu cukup) yang wajib dimiliki operator untuk mendorong
/// event `(domain, operation)` pada `POST /_sync/push`.
///
/// Seluruh nama izin mengacu langsung pada `web-desktop/src/lib/rbac/catalog.ts`.
pub fn required_permissions_for_sync_route(domain: &str, operation: &str) -> Option<&'static [&'static str]> {
    let perms: &'static [&'static str] = match (domain, operation) {
        // Akademik & kurikulum
        ("academic-assignment", _)
        | ("academic-class", _)
        | ("academic-department", _)
        | ("academic-period", _)
        | ("academic-subject", _)
        | ("academic-unit", _)
        | ("academic-year", _)
        | ("teaching-schedule", _) => &["academic.manage"],

        // Nilai & rapor
        ("grade", "create" | "update")
        | ("grade-tp", _)
        | ("grade-tp-link", _)
        | ("grade-formative", _)
        | ("grade-description", _)
        | ("grade-detail", _) => &["grades.manage", "grades.manage_all"],
        ("grade", "delete") => &["grades.delete"],
        ("grade-type", _) | ("grade-config", _) => &["grades.configure"],
        ("cocurricular-project", _) | ("cocurricular-score", _) => &["grades.cocurricular"],
        ("extracurricular-master", _)
        | ("extracurricular-score", _)
        | ("achievement", _) => &["grades.extracurricular"],
        ("pkl-score", _) => &["grades.pkl"],
        ("physical-health", _) | ("homeroom-note", _) => &["grades.homeroom"],
        ("erapor-profile", _) => &["grades.erapor_mapper"],

        // Absensi & scanner
        ("attendance", "scan") => &["scanner.use", "operational.edit"],
        ("attendance", "create" | "update") => &["operational.edit", "history.edit"],
        ("attendance", "delete") => &["history.delete", "operational.delete"],
        ("attendance-ledger", "freeze") => &["attendance_ledger.manage"],
        ("attendance-ledger", "delete") => &["attendance_ledger.delete"],
        ("backup", _) => &["backups.manage"],
        ("class-attendance", "create" | "update") | ("class-attendance-detail", _) => {
            &["class_attendance.manage", "class_attendance.manage_all"]
        }
        ("class-attendance", "delete") => &["class_attendance.delete"],
        ("teaching-journal", "save") => {
            &["teaching_journal.manage", "teaching_journal.manage_all"]
        }
        ("teaching-journal", "delete") => &["teaching_journal.delete"],
        ("correction", _) => &["corrections.manage"],
        ("log-scan", "delete") => &["history.delete", "operational.delete"],
        ("offline-import", _) => &["operational.edit", "employees.manage"],

        // Personil, kartu, wajah, hari libur, shift
        ("employee", _) | ("id-card", _) | ("id-card-template", _) => &["employees.manage"],
        ("personnel-photo", _) => &["employees.manage", "students.manage", "teachers.manage"],
        ("face-template", _) => &["face_template.manage"],
        ("shift", _) => &["shifts.manage"],
        ("holiday", _) | ("holiday-whitelist", _) => &["holidays.manage"],
        ("student", _) => &["students.manage"],
        ("teacher", _) => &["teachers.manage"],
        ("wali-credential", _) => &["students.reset_wali_password"],

        // Profil & pengaturan
        ("company-profile", _) => &["branding.manage", "settings.manage"],
        ("setting", _) => &["settings.manage", "branding.manage"],

        // Inventaris, agenda, UKS
        ("inventory-item", _) | ("inventory-unit", _) | ("inventory-column", _) => {
            &["inventory.manage"]
        }
        ("inventory-mutation", _)
        | ("inventory-service", _)
        | ("inventory-request", _)
        | ("inventory-receipt", _)
        | ("inventory-receipt-photo", _)
        | ("inventory-plan", _) => &["inventory.record", "inventory.manage", "inventory.adjust"],
        ("agenda-event", _) | ("agenda-prep", _) => &["calendar.manage"],
        ("uks-visit", "save") => &["uks.record"],
        ("uks-visit", "delete") => &["uks.delete"],

        // Keuangan, tagihan, cicilan, kasbon
        ("installment", _) | ("installment-payment", _) | ("installment-payment-cancel", _) => {
            &["installment.cancel", "accounting.manage"]
        }
        ("accounting-account", _) | ("accounting-journal", _) => &["accounting.manage"],
        ("accounting-close", _) => &["accounting.close"],
        ("loan", _) | ("loan-deferral", _) | ("loan-mutation", _) => {
            &["loan.manage", "loan.approve"]
        }
        ("billing", _)
        | ("billing-discount", _)
        | ("billing-rate", _)
        | ("billing-series", _)
        | ("billing-type", _) => &["billing.manage"],
        ("billing-cancel", _) | ("billing-payment-cancel", _) => &["billing.cancel"],
        ("billing-payment", _) => &["billing.collect"],

        // Analitik & WA
        ("analytics-audit", _) => &["analytics.export", "analytics.dashboard.view"],
        ("wa-notification", "queue") => &["notification.send", "notification.manage"],
        ("wa-notification", "cancel") => &["notification.delete", "notification.manage"],

        // HRIS
        ("hr-contract", _) => &["hr.contract.manage"],
        ("hr-duty", _) | ("hr-duty-type", _) => &["hr.duty.manage"],
        ("hr-position", _) | ("hr-section", _) => &["hr.org.manage"],
        ("hr-leave-adjustment", _) => &["hr.leave.adjust"],
        ("hr-request", _) | ("hr-request-type", _) => &["hr.request.submit", "hr.request.decide"],
        ("hr-request-decision", _) => &["hr.request.decide", "hr.request.decide_major"],
        ("hr-substitute", _) => &["hr.substitute.manage"],

        // Payroll
        ("payroll", "bpjs-rule" | "jp-rate" | "overtime-rule" | "payroll-component" | "salary-config" | "tax-rule") => {
            &["payroll.config.manage"]
        }
        ("payroll", "create-run" | "delete") => &["payroll.run.create"],
        ("payroll", "transition-status") => {
            &["payroll.run.review", "payroll.run.approve", "payroll.run.disburse"]
        }
        ("payroll-rapel", _) => &["payroll.rapel.manage"],

        _ => return None,
    };
    Some(perms)
}

pub fn check_sync_event_permission(
    is_superadmin: bool,
    permissions: &[String],
    root_terdeteksi: bool,
    domain: &str,
    operation: &str,
    entity_key: &str,
    payload: &Value,
) -> Result<(), (&'static str, String)> {
    let Some((canon_domain, canon_op)) = sekolah_core::turso::canonical_sync_route(domain, operation)
    else {
        return Err(("FORBIDDEN", format!("Rute sinkronisasi {domain}/{operation} tidak dikenal.")));
    };

    if canon_domain == "setting" {
        let key = payload
            .get("key")
            .and_then(Value::as_str)
            .unwrap_or(entity_key)
            .trim();
        if sekolah_core::sync::DEVICE_LOCAL_SETTING_KEYS.contains(&key) {
            return Err((
                "FORBIDDEN",
                format!("Pengaturan '{key}' bersifat lokal per perangkat dan tidak boleh disinkronkan."),
            ));
        }
        if SUPERADMIN_ONLY_SETTINGS.contains(&key) && !is_superadmin {
            return Err((
                "FORBIDDEN",
                format!("Hanya Superadmin yang dapat mengubah pengaturan '{key}'."),
            ));
        }
    }

    let Some(allowed_any) = required_permissions_for_sync_route(canon_domain, canon_op) else {
        return Err((
            "FORBIDDEN",
            format!("Rute sinkronisasi {canon_domain}/{canon_op} belum memiliki aturan izin."),
        ));
    };

    if root_terdeteksi && allowed_any.iter().any(|p| is_root_blocked_permission(p)) {
        return Err((
            "ROOT_RESTRICTED",
            "Perangkat terdeteksi root: modul sensitif (keuangan/payroll/admin) diblokir.".to_owned(),
        ));
    }

    if is_superadmin {
        return Ok(());
    }

    if allowed_any
        .iter()
        .any(|needed| permissions.iter().any(|held| held == needed))
    {
        Ok(())
    } else {
        Err((
            "FORBIDDEN",
            format!("Anda tidak memiliki izin untuk sinkronisasi {canon_domain}/{canon_op}."),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semua_canonical_sync_routes_terpetakan_ke_izin() {
        for &(domain, operation) in sekolah_core::sync::CANONICAL_SYNC_ROUTES {
            assert!(
                required_permissions_for_sync_route(domain, operation).is_some(),
                "Rute kanonik {domain}/{operation} belum dipetakan di rbac.rs"
            );
        }
    }

    #[test]
    fn scanner_ditolak_payroll_dan_diizinkan_scan() {
        let perms = vec!["scanner.use".to_owned(), "home.view".to_owned()];
        assert!(check_sync_event_permission(
            false,
            &perms,
            false,
            "attendance",
            "scan",
            "sesi-1",
            &Value::Object(Default::default()),
        )
        .is_ok());
        let err = check_sync_event_permission(
            false,
            &perms,
            false,
            "payroll",
            "create-run",
            "run-1",
            &Value::Object(Default::default()),
        )
        .expect_err("scanner tidak boleh payroll");
        assert_eq!(err.0, "FORBIDDEN");
    }

    #[test]
    fn root_memblokir_modul_sensitif_walau_superadmin() {
        let err = check_sync_event_permission(
            true,
            &[],
            true,
            "payroll",
            "create-run",
            "run-1",
            &Value::Object(Default::default()),
        )
        .expect_err("root wajib blokir payroll");
        assert_eq!(err.0, "ROOT_RESTRICTED");

        assert!(check_sync_event_permission(
            true,
            &[],
            true,
            "attendance",
            "scan",
            "sesi-1",
            &Value::Object(Default::default()),
        )
        .is_ok());
    }
}
