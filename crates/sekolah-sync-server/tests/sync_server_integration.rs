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
        tls_mode: "public_ca".to_owned(),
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

#[tokio::test]
async fn e2e_kosp2_pairing_status_lisensi_pull_dan_revoke() {
    let dir = TempDir::new().unwrap();
    let (app, turso) = setup_app(&dir).await;

    // Seed lisensi teks dummy untuk memastikan pair/status menyertakannya setelah disetujui
    turso
        .query_one(
            "INSERT INTO setting_gex_system (key, value) VALUES ('app_license', 'LIS1.dummy.sig') ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            vec![],
        )
        .await
        .expect("seed lisensi");

    // 1. Web Admin memanggil /_internal/pair/generate
    let (st_unauth, _) = post_json(
        &app,
        "/_internal/pair/generate",
        json!({ "serverUrl": "https://sekolah.contoh.sch.id", "durasiMenit": 15 }),
        &[],
    )
    .await;
    assert_eq!(st_unauth, StatusCode::UNAUTHORIZED);

    let pin_tls = format!("spki:{}", "a".repeat(64));
    let (st_gen, body_gen) = post_json(
        &app,
        "/_internal/pair/generate",
        json!({
            "serverUrl": "https://sekolah.contoh.sch.id",
            "dibuatOleh": "superadmin",
            "durasiMenit": 15,
            "tlsMode": "internal_ca",
            "tlsPins": [pin_tls.clone()],
        }),
        &[("x-kos-internal-secret", INTERNAL_SECRET)],
    )
    .await;
    assert_eq!(st_gen, StatusCode::OK);
    let kode = body_gen["pairing"]["kodeTerenkripsi"].as_str().expect("kode");
    let pin = body_gen["pairing"]["pin"].as_str().expect("pin");
    assert!(kode.starts_with("KOSP2."));

    // 2. Klien mendekripsi KOSP2. dan memastikan nol token database
    let creds = sekolah_core::pairing::decrypt_kosp2_package(kode, pin).expect("decrypt kosp2");
    assert_eq!(creds.server_url, "https://sekolah.contoh.sch.id");
    assert_eq!(creds.tls_mode, "internal_ca");
    assert_eq!(creds.tls_pins, vec![pin_tls]);

    // 3. Redeem token sekali pakai
    let (st_red, body_red) = post_json(
        &app,
        "/_sync/pair/redeem",
        json!({
            "enrollmentToken": creds.enrollment_token.as_str(),
            "kodePerangkat": "D-KOSP2",
            "nama": "Laptop Tata Usaha",
            "platform": "windows",
        }),
        &[],
    )
    .await;
    assert_eq!(st_red, StatusCode::OK);
    assert_eq!(body_red["status"], "menunggu");
    let device_secret = body_red["deviceSecret"].as_str().expect("secret").to_owned();

    // Token tidak boleh dipakai ulang
    let (st_reuse, _) = post_json(
        &app,
        "/_sync/pair/redeem",
        json!({
            "enrollmentToken": creds.enrollment_token.as_str(),
            "kodePerangkat": "D-LAIN",
            "nama": "Perangkat Asing",
            "platform": "android",
        }),
        &[],
    )
    .await;
    assert_eq!(st_reuse, StatusCode::UNAUTHORIZED);

    // 4. Superadmin menyetujui perangkat -> pair/status mengembalikan disetujui + licenseText
    seed_approved_device(&turso, "D-ADMIN", "sec-admin").await;
    let (_, login_admin) = post_json(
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
    let admin_bearer = format!("Bearer {}", login_admin["accessToken"].as_str().unwrap());

    let (st_app, _) = post_json(
        &app,
        "/_sync/cloud/devices/approve",
        json!({ "kodePerangkat": "D-KOSP2" }),
        &[("authorization", &admin_bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st_app, StatusCode::OK);

    let (st_stat, body_stat) = post_json(
        &app,
        "/_sync/pair/status",
        json!({ "kodePerangkat": "D-KOSP2", "deviceSecret": device_secret }),
        &[],
    )
    .await;
    assert_eq!(st_stat, StatusCode::OK);
    assert_eq!(body_stat["status"], "disetujui");
    assert_eq!(body_stat["licenseText"], "LIS1.dummy.sig");

    // 5. Login, pull, lalu cabut -> refresh langsung DEVICE_REVOKED
    let (st_log, body_log) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-KOSP2",
            "deviceSecret": device_secret,
            "username": "superadmin",
            "password": "SangatRahasia!123",
        }),
        &[],
    )
    .await;
    assert_eq!(st_log, StatusCode::OK);
    let dev_bearer = format!("Bearer {}", body_log["accessToken"].as_str().unwrap());
    let dev_refresh = body_log["refreshToken"].as_str().unwrap().to_owned();

    let (st_pull, body_pull) = post_json(
        &app,
        "/_sync/pull",
        json!({ "lastRevision": 0, "tombstoneCursor": 0, "tableRevisions": {}, "appendCursors": {} }),
        &[("authorization", &dev_bearer), ("x-device-secret", &device_secret)],
    )
    .await;
    assert_eq!(st_pull, StatusCode::OK);
    assert!(body_pull["serverTimeEpoch"].as_i64().unwrap_or(0) > 0);

    // 5b. Dorong mutasi setting via /_sync/push dan verifikasi tersimpan di DB server
    let valid_event_id = format!("evt-{}", "a".repeat(64));
    let valid_client_id = format!("desktop-{}", "b".repeat(64));
    let (st_push, body_push) = post_json(
        &app,
        "/_sync/push",
        json!({
            "events": [{
                "eventId": valid_event_id,
                "clientId": valid_client_id,
                "domain": "setting",
                "operation": "update",
                "entityKey": "app_display_name",
                "payload": { "key": "app_display_name", "value": "SMA Negeri Uji" }
            }]
        }),
        &[("authorization", &dev_bearer), ("x-device-secret", &device_secret)],
    )
    .await;
    assert_eq!(st_push, StatusCode::OK, "push gagal: {body_push}");
    let saved_name = turso
        .query_one(
            "SELECT value FROM setting_gex_system WHERE key = 'app_display_name' LIMIT 1;",
            vec![],
        )
        .await
        .expect("query setting")
        .to_objects()
        .into_iter()
        .next()
        .and_then(|r| r.get("value").and_then(Value::as_str).map(str::to_owned));
    assert_eq!(saved_name.as_deref(), Some("SMA Negeri Uji"));

    // 5c. Verifikasi bundel rotasi pin TLS Ed25519 dari server
    let signing_seed_hex = "07".repeat(32);
    let new_pin = format!("spki:{}", "b".repeat(64));
    let bundle = sekolah_sync_server::auth::sign_tls_pins_bundle(
        &[new_pin.clone()],
        Some(&signing_seed_hex),
    )
    .expect("sign pin bundle");
    let verified = sekolah_core::tls_pinning::verify_signed_tls_pins_bundle(&bundle, None, 0)
        .expect("verify signed pin bundle");
    assert_eq!(verified.0, vec![new_pin]);

    let (st_rev, _) = post_json(
        &app,
        "/_sync/cloud/devices/revoke",
        json!({ "kodePerangkat": "D-KOSP2", "alasan": "Uji cabut E2E" }),
        &[("authorization", &admin_bearer), ("x-device-secret", "sec-admin")],
    )
    .await;
    assert_eq!(st_rev, StatusCode::OK);

    let (st_ref, body_ref) = post_json(
        &app,
        "/_sync/auth/refresh",
        json!({
            "kodePerangkat": "D-KOSP2",
            "deviceSecret": device_secret,
            "refreshToken": dev_refresh,
        }),
        &[],
    )
    .await;
    assert_eq!(st_ref, StatusCode::UNAUTHORIZED);
    assert_eq!(body_ref["code"], "DEVICE_REVOKED");
}

#[tokio::test]
async fn e2e_role_scoped_pull_dan_pc_bersama() {
    let dir = TempDir::new().expect("tempdir");
    let (app, turso) = setup_app(&dir).await;

    // Seed data lintas domain & setting sensitif vs operasional.
    turso
        .query_one(
            "INSERT INTO keu_akun (id_akun, kode, nama, kelompok, saldo_normal, is_aktif)
             VALUES ('akun-1', '1-1101', 'Kas Sekolah', 'Aset', 'Debit', 1);",
            vec![],
        )
        .await
        .expect("seed keu_akun");
    turso
        .query_one(
            "INSERT INTO setting_gex_system (key, value) VALUES ('web_instance_id', 'inst-rahasia-123')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            vec![],
        )
        .await
        .expect("seed web_instance_id");
    turso
        .query_one(
            "INSERT INTO setting_gex_system (key, value) VALUES ('anti_double_scan_seconds', '45')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            vec![],
        )
        .await
        .expect("seed anti_double_scan_seconds");

    turso
        .query_one(
            "INSERT INTO app_role (role_key, nama_role, is_system, is_superadmin, status, created_at, updated_at)
             VALUES ('scanner_uji', 'Scanner Uji', 0, 0, 'Aktif', datetime('now'), datetime('now'));",
            vec![],
        )
        .await
        .expect("seed scanner role");
    turso
        .query_one(
            "INSERT INTO app_role (role_key, nama_role, is_system, is_superadmin, status, created_at, updated_at)
             VALUES ('bendahara_uji', 'Bendahara Uji', 0, 0, 'Aktif', datetime('now'), datetime('now'));",
            vec![],
        )
        .await
        .expect("seed bendahara role");

    let scanner_role_id: i64 = turso
        .query_one("SELECT id FROM app_role WHERE role_key = 'scanner_uji' LIMIT 1;", vec![])
        .await
        .expect("query scanner role")
        .to_objects()
        .into_iter()
        .next()
        .and_then(|r| r.get("id").and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok())))
        .expect("scanner role id");
    let bendahara_role_id: i64 = turso
        .query_one("SELECT id FROM app_role WHERE role_key = 'bendahara_uji' LIMIT 1;", vec![])
        .await
        .expect("query bendahara role")
        .to_objects()
        .into_iter()
        .next()
        .and_then(|r| r.get("id").and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok())))
        .expect("bendahara role id");

    for perm in ["home.view", "scanner.use", "sync.view", "accounting.view", "billing.view"] {
        turso
            .query_one(
                "INSERT OR IGNORE INTO app_permission (permission_key, nama, grup, is_active, sort_order)
                 VALUES (?, ?, 'Uji', 1, 0);",
                vec![json!(perm), json!(perm)],
            )
            .await
            .expect("seed app_permission");
    }
    for perm in ["home.view", "scanner.use", "sync.view"] {
        turso
            .query_one(
                "INSERT OR REPLACE INTO role_permission (role_id, permission_key, is_allowed, updated_at)
                 VALUES (?, ?, 1, datetime('now'));",
                vec![json!(scanner_role_id), json!(perm)],
            )
            .await
            .expect("seed scanner perm");
    }
    for perm in ["accounting.view", "billing.view", "sync.view"] {
        turso
            .query_one(
                "INSERT OR REPLACE INTO role_permission (role_id, permission_key, is_allowed, updated_at)
                 VALUES (?, ?, 1, datetime('now'));",
                vec![json!(bendahara_role_id), json!(perm)],
            )
            .await
            .expect("seed bendahara perm");
    }

    let hash = sekolah_core::turso::hash_password_pbkdf2("RahasiaUji!123");
    turso
        .query_one(
            "INSERT INTO master_operator (kode_operator, nama_operator, username, email, no_hp, password_hash, role, role_id, status)
             VALUES ('OPRS01', 'Operator Scanner', 'scanner_uji', 'scanner@sekolah.sch.id', '081200000001', ?, 'Scanner', ?, 'Aktif');",
            vec![json!(hash), json!(scanner_role_id)],
        )
        .await
        .expect("seed scanner operator");
    turso
        .query_one(
            "INSERT INTO master_operator (kode_operator, nama_operator, username, email, no_hp, password_hash, role, role_id, status)
             VALUES ('OPRB01', 'Operator Bendahara', 'bendahara_uji', 'bendahara@sekolah.sch.id', '081200000002', ?, 'Operator', ?, 'Aktif');",
            vec![json!(hash), json!(bendahara_role_id)],
        )
        .await
        .expect("seed bendahara operator");

    seed_approved_device(&turso, "D-PC1", "sec-pc1").await;

    // 1. Login Scanner -> pull harus bebas finance/payroll/inventory/grades/wali & setting sensitif.
    let (st_s, body_s) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-PC1",
            "deviceSecret": "sec-pc1",
            "username": "scanner_uji",
            "password": "RahasiaUji!123",
        }),
        &[],
    )
    .await;
    assert_eq!(st_s, StatusCode::OK, "scanner login gagal: {body_s}");
    let scanner_bearer = format!("Bearer {}", body_s["accessToken"].as_str().unwrap());

    let (st_pull_s, pull_s) = post_json(
        &app,
        "/_sync/pull",
        json!({ "lastRevision": 0, "tombstoneCursor": 0 }),
        &[("authorization", &scanner_bearer), ("x-device-secret", "sec-pc1")],
    )
    .await;
    assert_eq!(st_pull_s, StatusCode::OK, "scanner pull gagal: {pull_s}");
    let snap_s = pull_s["snapshot"].as_object().expect("snapshot object");
    assert!(!snap_s.contains_key("accountingAccounts"));
    assert!(!snap_s.contains_key("payrollRuns"));
    assert!(!snap_s.contains_key("salaryConfigs"));
    assert!(!snap_s.contains_key("inventoryItems"));
    assert!(!snap_s.contains_key("gradeTypes"));
    assert!(!snap_s.contains_key("waliCredentials"));
    assert!(snap_s.contains_key("tombstoneCursor"));
    if let Some(pulse_s) = pull_s["pulse"].as_object() {
        assert!(!pulse_s.contains_key("keu_akun"));
        assert!(!pulse_s.contains_key("payroll_runs"));
    }
    let settings_s = snap_s["settings"].as_array().expect("settings array");
    assert!(!settings_s
        .iter()
        .any(|row| row["key"].as_str() == Some("web_instance_id")));
    assert!(settings_s
        .iter()
        .any(|row| row["key"].as_str() == Some("anti_double_scan_seconds")));

    // 2. Login Bendahara -> pull menerima keuangan, tetapi bukan payroll/inventaris/wali.
    let (st_b, body_b) = post_json(
        &app,
        "/_sync/auth/login",
        json!({
            "kodePerangkat": "D-PC1",
            "deviceSecret": "sec-pc1",
            "username": "bendahara_uji",
            "password": "RahasiaUji!123",
        }),
        &[],
    )
    .await;
    assert_eq!(st_b, StatusCode::OK, "bendahara login gagal: {body_b}");
    let bendahara_bearer = format!("Bearer {}", body_b["accessToken"].as_str().unwrap());

    let (st_pull_b, pull_b) = post_json(
        &app,
        "/_sync/pull",
        json!({ "lastRevision": 0, "tombstoneCursor": 0 }),
        &[("authorization", &bendahara_bearer), ("x-device-secret", "sec-pc1")],
    )
    .await;
    assert_eq!(st_pull_b, StatusCode::OK, "bendahara pull gagal: {pull_b}");
    let snap_b = pull_b["snapshot"].as_object().expect("snapshot object");
    assert!(snap_b
        .get("accountingAccounts")
        .and_then(Value::as_array)
        .is_some_and(|rows| !rows.is_empty()));
    assert!(!snap_b.contains_key("payrollRuns"));
    assert!(!snap_b.contains_key("salaryConfigs"));
    assert!(!snap_b.contains_key("inventoryItems"));
    assert!(!snap_b.contains_key("waliCredentials"));
}
