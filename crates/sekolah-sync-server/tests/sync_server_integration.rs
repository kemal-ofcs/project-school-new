use std::sync::Arc;
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use sekolah_core::turso::{BootstrapSuperadminDraft, DatabaseProvider, TursoClient};
use sekolah_sync_server::{
    auth::{now_epoch_secs, sha256_hex},
    build_router,
    config::ServerConfig,
};
use serde_json::{json, Value};
use tempfile::TempDir;
use tower::ServiceExt;
use url::Url;

const INTERNAL_SECRET: &str = "rahasia-internal-uji-32-karakter";
const TOKEN_SECRET: &[u8] = b"kunci-token-uji-minimal-32-byte!";

async fn setup_app(dir: &TempDir) -> (axum::Router, Arc<TursoClient>) {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let db_path = dir.path().join("hub.db");
    let log_path = dir.path().join("security.jsonl");
    let http = ServerConfig::build_http_client().expect("http client");
    let turso = TursoClient::local_file(
        Url::parse("https://local-file.sppg.invalid").unwrap(),
        &db_path,
        http.clone(),
    );
    turso.ensure_schema().await.expect("ensure_schema");

    // Seed superadmin
    let _ = turso
        .bootstrap_superadmin(BootstrapSuperadminDraft {
            kode_operator: "SPD001".into(),
            nama_operator: "Superadmin Uji".into(),
            username: "superadmin".into(),
            email: "superadmin@sekolah.sch.id".into(),
            no_hp: "081234567890".into(),
            password: "SangatRahasia!123".into(),
        })
        .await
        .expect("bootstrap superadmin");

    let cfg = ServerConfig {
        bind_addr: "127.0.0.1:0".to_owned(),
        database_provider: DatabaseProvider::LocalFile,
        database_url: db_path.to_string_lossy().into_owned(),
        database_auth_token: String::new(),
        allow_insecure_database: true,
        internal_secret: INTERNAL_SECRET.to_owned(),
        token_secret: TOKEN_SECRET.to_vec(),
        security_log_file: Some(log_path),
        license_enforced: false,
        tls_pins: vec![],
        pin_signing_key_hex: None,
    };

    let turso = Arc::new(turso);
    (build_router(cfg, Arc::clone(&turso), http), turso)
}

async fn post_json(
    app: &axum::Router,
    uri: &str,
    body: Value,
    headers: &[(&str, &str)],
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method("POST")
        .uri(uri)
        .header("content-type", "application/json");
    for (k, v) in headers {
        builder = builder.header(*k, *v);
    }
    let req = builder
        .body(Body::from(serde_json::to_vec(&body).unwrap()))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

async fn seed_approved_device(turso: &TursoClient, kode: &str, secret: &str) {
    let secret_hash = sha256_hex(secret);
    turso
        .query_one(
            "INSERT INTO perangkat_terdaftar (kode_perangkat, nama, platform, terakhir_terlihat, status_persetujuan, device_secret_hash, created_at)
             VALUES (?, 'PC Uji', 'windows', datetime('now', '+7 hours'), 'disetujui', ?, datetime('now', '+7 hours'));",
            vec![json!(kode), json!(secret_hash)],
        )
        .await
        .expect("seed device");
}

#[tokio::test]
async fn pairing_redeem_sekali_pakai_dan_approve() {
    let dir = TempDir::new().unwrap();
    let (app, turso) = setup_app(&dir).await;
    seed_approved_device(&turso, "D-ADMIN", "sec-admin").await;

    let (_, login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-ADMIN",
            "deviceSecret": "sec-admin",
            "username": "superadmin",
            "password": "SangatRahasia!123",
        }),
        &[],
    )
    .await;
    let admin_token = login["accessToken"].as_str().unwrap();
    let bearer = format!("Bearer {admin_token}");

    // Buat token pendaftaran
    let (st, enroll) = post_json(
        &app,
        "/_sync/cloud/pair/create-enrollment",
        json!({ "durasiMenit": 15 }),
        &[("authorization", &bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let enroll_token = enroll["enrollmentToken"].as_str().unwrap();

    // Redeem pertama berhasil
    let (st, redeemed) = post_json(
        &app,
        "/_sync/pair/redeem",
        json!({
            "enrollmentToken": enroll_token,
            "kodePerangkat": "D-NEW",
            "nama": "Laptop Baru",
            "platform": "windows",
        }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(redeemed["status"], "menunggu");
    let dev_secret = redeemed["deviceSecret"].as_str().unwrap();

    // Redeem ulang token yang sama harus ditolak
    let (st_dup, _) = post_json(
        &app,
        "/_sync/pair/redeem",
        json!({
            "enrollmentToken": enroll_token,
            "kodePerangkat": "D-OTHER",
            "nama": "Penyusup",
            "platform": "windows",
        }),
        &[],
    )
    .await;
    assert_eq!(st_dup, StatusCode::UNAUTHORIZED);

    // Status menunggu -> approve -> disetujui
    let (st, status_res) = post_json(
        &app,
        "/_sync/pair/status",
        json!({ "kodePerangkat": "D-NEW", "deviceSecret": dev_secret }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(status_res["status"], "menunggu");

    let (st, _) = post_json(
        &app,
        "/_sync/cloud/devices/approve",
        json!({ "kodePerangkat": "D-NEW" }),
        &[("authorization", &bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    let (st, status_after) = post_json(
        &app,
        "/_sync/pair/status",
        json!({ "kodePerangkat": "D-NEW", "deviceSecret": dev_secret }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(status_after["status"], "disetujui");
}

#[tokio::test]
async fn canary_login_ditolak_generik_dan_tercatat_jsonl() {
    let dir = TempDir::new().unwrap();
    let (app, turso) = setup_app(&dir).await;
    seed_approved_device(&turso, "D-DEV1", "sec-dev1").await;

    turso
        .query_one(
            "INSERT INTO app_security_canary (username_norm, catatan, aktif, dibuat_oleh, created_at)
             VALUES ('admin_jebakan', 'uji', 1, 'superadmin', datetime('now'));",
            vec![],
        )
        .await
        .unwrap();

    let (st, body) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-DEV1",
            "deviceSecret": "sec-dev1",
            "username": "Admin_Jebakan",
            "password": "apa saja",
        }),
        &[("x-forwarded-for", "203.0.113.55")],
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    assert_eq!(body["code"], "LOGIN_REJECTED");

    let log_text = std::fs::read_to_string(dir.path().join("security.jsonl")).unwrap();
    assert!(log_text.contains("SECURITY_CANARY"));
    assert!(log_text.contains("203.0.113.55"));

    let rows = turso
        .query_one(
            "SELECT jenis FROM keamanan_log_kejadian WHERE jenis = 'keamanan_canary';",
            vec![],
        )
        .await
        .unwrap()
        .to_objects();
    assert_eq!(rows.len(), 1);
}

#[tokio::test]
async fn refresh_rotasi_token_dan_pencabutan_perangkat() {
    let dir = TempDir::new().unwrap();
    let (app, turso) = setup_app(&dir).await;
    seed_approved_device(&turso, "D-ADMIN", "sec-admin").await;
    seed_approved_device(&turso, "D-TARGET", "sec-target").await;

    let (_, admin_login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-ADMIN",
            "deviceSecret": "sec-admin",
            "username": "superadmin",
            "password": "SangatRahasia!123",
        }),
        &[],
    )
    .await;
    let admin_bearer = format!("Bearer {}", admin_login["accessToken"].as_str().unwrap());

    let (st, target_login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-TARGET",
            "deviceSecret": "sec-target",
            "username": "superadmin",
            "password": "SangatRahasia!123",
        }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let old_refresh = target_login["refreshToken"].as_str().unwrap();

    // Refresh pertama berhasil dan merotasi refresh token
    let (st, refreshed) = post_json(
        &app,
        "/_sync/auth/refresh",
        json!({
            "kodePerangkat": "D-TARGET",
            "deviceSecret": "sec-target",
            "refreshToken": old_refresh,
        }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let new_refresh = refreshed["refreshToken"].as_str().unwrap();
    assert_ne!(new_refresh, old_refresh);
    let new_bearer = format!("Bearer {}", refreshed["accessToken"].as_str().unwrap());

    // Refresh lama tidak berlaku lagi
    let (st_old, _) = post_json(
        &app,
        "/_sync/auth/refresh",
        json!({
            "kodePerangkat": "D-TARGET",
            "deviceSecret": "sec-target",
            "refreshToken": old_refresh,
        }),
        &[],
    )
    .await;
    assert_eq!(st_old, StatusCode::UNAUTHORIZED);

    // Superadmin mencabut D-TARGET
    let (st_rev, _) = post_json(
        &app,
        "/_sync/cloud/devices/revoke",
        json!({ "kodePerangkat": "D-TARGET", "alasan": "Perangkat hilang di lapangan" }),
        &[("authorization", &admin_bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st_rev, StatusCode::OK);

    // Refresh dan push langsung ditolak DEVICE_REVOKED
    let (st_r, body_r) = post_json(
        &app,
        "/_sync/auth/refresh",
        json!({
            "kodePerangkat": "D-TARGET",
            "deviceSecret": "sec-target",
            "refreshToken": new_refresh,
        }),
        &[],
    )
    .await;
    assert_eq!(st_r, StatusCode::UNAUTHORIZED);
    assert_eq!(body_r["code"], "DEVICE_REVOKED");

    let (st_p, body_p) = post_json(
        &app,
        "/_sync/push",
        json!({ "events": [] }),
        &[("authorization", &new_bearer), ("x-device-secret", "sec-target")],
    )
    .await;
    assert_eq!(st_p, StatusCode::UNAUTHORIZED);
    assert_eq!(body_p["code"], "DEVICE_REVOKED");
}

#[tokio::test]
async fn push_rbac_dan_kebijakan_root_hybrid() {
    let dir = TempDir::new().unwrap();
    let (app, turso) = setup_app(&dir).await;
    seed_approved_device(&turso, "D-ADMIN", "sec-admin").await;
    seed_approved_device(&turso, "D-SCAN", "sec-scan").await;

    // Buat operator Scanner
    let (_, admin_login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-ADMIN",
            "deviceSecret": "sec-admin",
            "username": "superadmin",
            "password": "SangatRahasia!123",
        }),
        &[],
    )
    .await;
    let admin_bearer = format!("Bearer {}", admin_login["accessToken"].as_str().unwrap());

    let scanner_role_id: i64 = turso
        .query_one("SELECT id FROM app_role WHERE role_key = 'scanner' LIMIT 1;", vec![])
        .await
        .unwrap()
        .to_objects()[0]["id"]
        .as_i64()
        .unwrap();

    turso
        .create_operator(&json!({
            "kode_operator": "SCN01",
            "nama_operator": "Petugas Scanner",
            "username": "scanner1",
            "email": "scanner1@sekolah.sch.id",
            "no_hp": "081234567891",
            "password": "ScannerPassword!123",
            "role_id": scanner_role_id,
            "status": "Aktif",
        }))
        .await
        .expect("create scanner operator");

    // 1. Login non-root sebagai scanner mendorong payroll -> ditolak FORBIDDEN oleh RBAC
    let (st_nr, scan_nr_login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-SCAN",
            "deviceSecret": "sec-scan",
            "username": "scanner1",
            "password": "ScannerPassword!123",
            "rootTerdeteksi": false,
        }),
        &[],
    )
    .await;
    assert_eq!(st_nr, StatusCode::OK);
    let scan_nr_bearer = format!("Bearer {}", scan_nr_login["accessToken"].as_str().unwrap());
    let (st_rbac, body_rbac) = post_json(
        &app,
        "/_sync/push",
        json!({
            "events": [{
                "event_id": "ev-payroll-rbac",
                "client_id": "c-1",
                "domain": "payroll",
                "operation": "create-run",
                "entity_key": "run-1",
                "payload": {},
            }]
        }),
        &[("authorization", &scan_nr_bearer), ("x-device-secret", "sec-scan")],
    )
    .await;
    assert_eq!(st_rbac, StatusCode::FORBIDDEN);
    assert_eq!(body_rbac["code"], "FORBIDDEN");

    // 2. Login terdeteksi root -> modul sensitif ditolak ROOT_RESTRICTED
    let (st, scan_login) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-SCAN",
            "deviceSecret": "sec-scan",
            "username": "scanner1",
            "password": "ScannerPassword!123",
            "rootTerdeteksi": true,
        }),
        &[],
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let scan_bearer = format!("Bearer {}", scan_login["accessToken"].as_str().unwrap());

    // Push payroll oleh scanner ditolak 403
    let (st_pay, body_pay) = post_json(
        &app,
        "/_sync/push",
        json!({
            "events": [{
                "event_id": "ev-payroll-1",
                "client_id": "c-1",
                "domain": "payroll",
                "operation": "create-run",
                "entity_key": "run-1",
                "payload": {},
            }]
        }),
        &[("authorization", &scan_bearer), ("x-device-secret", "sec-scan")],
    )
    .await;
    assert_eq!(st_pay, StatusCode::FORBIDDEN);
    assert_eq!(body_pay["code"], "ROOT_RESTRICTED");

    // Aktifkan blokir total perangkat root
    let (st_pol, _) = post_json(
        &app,
        "/_sync/cloud/keamanan/root-policy-save",
        json!({ "blokirRoot": true }),
        &[("authorization", &admin_bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st_pol, StatusCode::OK);

    let (st_blk, body_blk) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-SCAN",
            "deviceSecret": "sec-scan",
            "username": "scanner1",
            "password": "ScannerPassword!123",
            "rootTerdeteksi": true,
        }),
        &[],
    )
    .await;
    assert_eq!(st_blk, StatusCode::FORBIDDEN);
    assert_eq!(body_blk["code"], "DEVICE_ROOT_BLOCKED");

    // Endpoint SQL mentah tidak pernah ada
    let (st_sql, _) = post_json(&app, "/v2/pipeline", json!({}), &[]).await;
    assert_eq!(st_sql, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn internal_license_check_dan_tanpa_secret() {
    let dir = TempDir::new().unwrap();
    let (app, _turso) = setup_app(&dir).await;

    let (st_unauth, _) = post_json(
        &app,
        "/_internal/license/check",
        json!({ "host": "admin.sekolah.sch.id", "createInstance": true }),
        &[],
    )
    .await;
    assert_eq!(st_unauth, StatusCode::UNAUTHORIZED);

    let (st_ok, body) = post_json(
        &app,
        "/_internal/license/check",
        json!({ "host": "admin.sekolah.sch.id", "createInstance": true }),
        &[("x-kos-internal-secret", INTERNAL_SECRET)],
    )
    .await;
    assert_eq!(st_ok, StatusCode::OK);
    assert_eq!(body["evaluation"]["state"], "missing");
    assert!(body["context"]["instanceCode"]
        .as_str()
        .is_some_and(|s| s.starts_with("S-")));
    assert!(now_epoch_secs() > 0);
}
