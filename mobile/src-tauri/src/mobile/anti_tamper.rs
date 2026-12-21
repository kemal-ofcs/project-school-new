// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/anti_tamper.rs`.

//! Anti-repackaging APK, deteksi debugger/Frida aktif, dan deteksi root hybrid (K-9).
//!
//! - Build rilis Android (`target_os = "android"` + `!debug_assertions`):
//!   - Blokir keras jika tanda tangan APK berbeda dari hash keystore rilis resmi
//!     (`KOS_ANDROID_RELEASE_SIGNING_SHA256`).
//!   - Blokir keras jika debugger/Frida aktif (`TracerPid != 0`, `/proc/self/maps`,
//!     atau `Debug.isDebuggerConnected()`).
//!   - Deteksi root (`su`/Magisk/`test-keys`) secara hybrid: laporkan bendera
//!     `rootTerdeteksi` ke server dan blokir modul sensitif.
//! - Platform non-Android / build debug: fungsi murni tetap tersedia untuk unit
//!   test lintas platform.

use serde::Serialize;

use super::models::CommandError;

fn ct_eq_bytes(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    std::hint::black_box(diff) == 0
}

pub const ROOT_SENSITIVE_PREFIXES: &[&str] = &[
    "payroll.",
    "billing.",
    "accounting.",
    "database_backup.",
    "roles.",
    "operators.",
    "settings.",
];

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSecurityStatus {
    pub tamper_blocked: bool,
    pub tamper_reason: Option<String>,
    pub root_detected: bool,
    pub root_indicators: Vec<String>,
}

pub fn is_root_blocked_permission(permission: &str) -> bool {
    ROOT_SENSITIVE_PREFIXES
        .iter()
        .any(|prefix| permission.starts_with(prefix))
}

pub fn parse_tracer_pid(status_content: &str) -> i64 {
    for line in status_content.lines() {
        if let Some(rest) = line.strip_prefix("TracerPid:") {
            return rest.trim().parse::<i64>().unwrap_or(0);
        }
    }
    0
}

pub fn detect_frida_in_maps(maps_content: &str) -> Option<&'static str> {
    let lower = maps_content.to_ascii_lowercase();
    if lower.contains(obfstr::obfstr!("frida-agent")) {
        return Some("frida-agent");
    }
    if lower.contains(obfstr::obfstr!("frida-gadget")) {
        return Some("frida-gadget");
    }
    if lower.contains(obfstr::obfstr!("gum-js-loop")) {
        return Some("gum-js-loop");
    }
    if lower.contains(obfstr::obfstr!("libfrida")) {
        return Some("libfrida");
    }
    if lower.contains(obfstr::obfstr!("re.frida.server")) {
        return Some("re.frida.server");
    }
    None
}

pub fn verify_apk_signature_sha256(actual_hex: &str, expected_hex: &str) -> bool {
    let actual = actual_hex
        .trim()
        .replace(':', "")
        .to_ascii_lowercase();
    let expected = expected_hex
        .trim()
        .replace(':', "")
        .to_ascii_lowercase();
    if actual.len() != 64 || expected.len() != 64 {
        return false;
    }
    if !actual.bytes().all(|b| b.is_ascii_hexdigit())
        || !expected.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return false;
    }
    ct_eq_bytes(actual.as_bytes(), expected.as_bytes())
}

pub fn detect_root_indicators(
    existing_paths: &[&str],
    mounts_content: &str,
    build_props: &str,
) -> Vec<String> {
    let mut found = Vec::new();
    for path in existing_paths {
        if !path.trim().is_empty() {
            found.push(format!("path:{path}"));
        }
    }
    let mounts_lower = mounts_content.to_ascii_lowercase();
    for marker in ["magisk", "zygisk", "kernelsu"] {
        if mounts_lower.contains(marker) {
            found.push(format!("mount:{marker}"));
        }
    }
    for line in build_props.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("ro.build.tags=") {
            if val.to_ascii_lowercase().contains("test-keys") {
                found.push("build:test-keys".to_owned());
            }
        }
    }
    found
}

#[cfg(all(target_os = "android", not(debug_assertions), feature = "tauri-runtime"))]
mod android_checks {
    use super::*;
    use std::fs;
    use std::path::Path;

    const ROOT_PATHS: &[&str] = &[
        "/system/bin/su",
        "/system/xbin/su",
        "/sbin/su",
        "/su/bin/su",
        "/data/local/xbin/su",
        "/data/local/bin/su",
        "/system/app/Superuser.apk",
        "/system/app/SuperSU.apk",
        "/data/adb/magisk",
    ];

    fn call_security_bridge_string(method: &str, pass_context: bool) -> Option<String> {
        use tauri::tao::platform::android::prelude::{jni, main_android_context, JObject, JString};

        let context = main_android_context()?;
        let vm = unsafe { jni::JavaVM::from_raw(context.java_vm.cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        let activity = unsafe { JObject::from_raw(context.context_jobject.cast()) };

        let result = (|| -> jni::errors::Result<Option<String>> {
            let class_obj = env.get_object_class(&activity)?;
            let class_loader = env
                .call_method(
                    &class_obj,
                    "getClassLoader",
                    "()Ljava/lang/ClassLoader;",
                    &[],
                )?
                .l()?;
            let target_name = env.new_string(obfstr::obfstr!(
                "id.sekolah.manajemen.mobile.SecurityBridge"
            ))?;
            let bridge_cls_obj = env
                .call_method(
                    &class_loader,
                    "loadClass",
                    "(Ljava/lang/String;)Ljava/lang/Class;",
                    &[(&target_name).into()],
                )?
                .l()?;
            let bridge_cls = jni::objects::JClass::from(bridge_cls_obj);
            let value = if pass_context {
                env.call_static_method(
                    bridge_cls,
                    method,
                    "(Landroid/content/Context;)Ljava/lang/String;",
                    &[(&activity).into()],
                )?
                .l()?
            } else {
                env.call_static_method(bridge_cls, method, "()Ljava/lang/String;", &[])?
                    .l()?
            };
            if value.is_null() {
                return Ok(None);
            }
            Ok(Some(env.get_string(&JString::from(value))?.into()))
        })();

        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
        result.ok().flatten()
    }

    fn is_java_debugger_connected() -> bool {
        use tauri::tao::platform::android::prelude::{jni, main_android_context, JObject};

        let Some(context) = main_android_context() else {
            return false;
        };
        let Ok(vm) = (unsafe { jni::JavaVM::from_raw(context.java_vm.cast()) }) else {
            return false;
        };
        let Ok(mut env) = vm.attach_current_thread() else {
            return false;
        };
        let activity = unsafe { JObject::from_raw(context.context_jobject.cast()) };

        let result = (|| -> jni::errors::Result<bool> {
            let class_obj = env.get_object_class(&activity)?;
            let class_loader = env
                .call_method(
                    &class_obj,
                    "getClassLoader",
                    "()Ljava/lang/ClassLoader;",
                    &[],
                )?
                .l()?;
            let target_name = env.new_string(obfstr::obfstr!(
                "id.sekolah.manajemen.mobile.SecurityBridge"
            ))?;
            let bridge_cls_obj = env
                .call_method(
                    &class_loader,
                    "loadClass",
                    "(Ljava/lang/String;)Ljava/lang/Class;",
                    &[(&target_name).into()],
                )?
                .l()?;
            let bridge_cls = jni::objects::JClass::from(bridge_cls_obj);
            env.call_static_method(bridge_cls, "isDebuggerConnected", "()Z", &[])?
                .z()
        })();

        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
        result.unwrap_or(false)
    }

    pub fn evaluate() -> DeviceSecurityStatus {
        let mut status = DeviceSecurityStatus::default();

        if let Some(expected_hex) = option_env!("KOS_ANDROID_RELEASE_SIGNING_SHA256")
            .map(str::trim)
            .filter(|s| s.len() == 64)
        {
            let actual_hex =
                call_security_bridge_string("getSigningCertSha256", true).unwrap_or_default();
            if !verify_apk_signature_sha256(&actual_hex, expected_hex) {
                status.tamper_blocked = true;
                status.tamper_reason = Some(
                    "Integritas paket aplikasi tidak sah (signature APK tidak cocok). Pasang ulang aplikasi resmi dari sekolah."
                        .to_owned(),
                );
                return status;
            }
        }

        if let Ok(proc_status) = fs::read_to_string("/proc/self/status") {
            if parse_tracer_pid(&proc_status) != 0 {
                status.tamper_blocked = true;
                status.tamper_reason = Some(
                    "Debugger aktif terdeteksi pada perangkat. Aplikasi dihentikan demi keamanan data sekolah."
                        .to_owned(),
                );
                return status;
            }
        }

        if let Ok(maps) = fs::read_to_string("/proc/self/maps") {
            if detect_frida_in_maps(&maps).is_some() {
                status.tamper_blocked = true;
                status.tamper_reason = Some(
                    "Alat instrumentasi tidak sah terdeteksi pada aplikasi. Akses diblokir."
                        .to_owned(),
                );
                return status;
            }
        }

        if is_java_debugger_connected() {
            status.tamper_blocked = true;
            status.tamper_reason = Some(
                "Debugger aktif terdeteksi pada perangkat. Aplikasi dihentikan demi keamanan data sekolah."
                    .to_owned(),
            );
            return status;
        }

        let existing: Vec<&str> = ROOT_PATHS
            .iter()
            .copied()
            .filter(|p| Path::new(p).exists())
            .collect();
        let mounts = fs::read_to_string("/proc/self/mounts").unwrap_or_default();
        let build_props = fs::read_to_string("/system/build.prop").unwrap_or_default();
        let indicators = detect_root_indicators(&existing, &mounts, &build_props);
        if !indicators.is_empty() {
            status.root_detected = true;
            status.root_indicators = indicators;
        }

        status
    }
}

pub fn current_security_status() -> DeviceSecurityStatus {
    #[cfg(all(target_os = "android", not(debug_assertions), feature = "tauri-runtime"))]
    {
        android_checks::evaluate()
    }
    #[cfg(not(all(target_os = "android", not(debug_assertions), feature = "tauri-runtime")))]
    {
        DeviceSecurityStatus::default()
    }
}

pub fn is_device_rooted() -> bool {
    current_security_status().root_detected
}

pub async fn assert_runtime_integrity(
    state: &super::config::MobileState,
) -> Result<(), CommandError> {
    let status = current_security_status();
    if !status.tamper_blocked {
        return Ok(());
    }
    let reason = status
        .tamper_reason
        .unwrap_or_else(|| "Integritas aplikasi tidak sah.".to_owned());

    if state.is_app_server_mode() {
        if let Ok(client) = state.get_sync_client() {
            if client.has_access_token() {
                let _ = client
                    .cloud_action(
                        "keamanan/tamper-report",
                        serde_json::json!({
                            "jenis": "anti_tamper",
                            "ringkasan": reason,
                        }),
                    )
                    .await;
            }
        }
    }
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    Err(CommandError::new("APP_INTEGRITY_VIOLATION", reason))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deteksi_tracer_pid_dan_frida_maps() {
        assert_eq!(parse_tracer_pid("Name:\tapp\nTracerPid:\t0\nUid:\t1000"), 0);
        assert_eq!(parse_tracer_pid("Name:\tapp\nTracerPid:\t4242\nUid:\t1000"), 4242);
        assert_eq!(detect_frida_in_maps("7f00 /system/lib64/libc.so\n"), None);
        assert_eq!(
            detect_frida_in_maps("7f00 /data/local/tmp/frida-agent-64.so\n"),
            Some("frida-agent")
        );
        assert_eq!(
            detect_frida_in_maps("7f00 /data/app/libfrida-gadget.so\n"),
            Some("frida-gadget")
        );
    }

    #[test]
    fn verifikasi_sha256_signature_apk_constant_time() {
        let h = "a1b2c3d4".repeat(8);
        assert!(verify_apk_signature_sha256(&h.to_uppercase(), &h));
        assert!(verify_apk_signature_sha256("A1:B2:C3:D4".repeat(8).as_str(), &h));
        assert!(!verify_apk_signature_sha256(&"f".repeat(64), &h));
        assert!(!verify_apk_signature_sha256("pendek", &h));
    }

    #[test]
    fn deteksi_indikator_root_dan_izin_sensitif() {
        let indicators = detect_root_indicators(
            &["/system/xbin/su"],
            "tmpfs /sbin/.magisk tmpfs ro 0 0",
            "ro.build.tags=test-keys\n",
        );
        assert_eq!(indicators.len(), 3);
        assert!(is_root_blocked_permission("payroll.view"));
        assert!(is_root_blocked_permission("billing.collect"));
        assert!(is_root_blocked_permission("accounting.manage"));
        assert!(is_root_blocked_permission("settings.manage"));
        assert!(!is_root_blocked_permission("scanner.use"));
        assert!(!is_root_blocked_permission("attendance.view"));
    }
}
