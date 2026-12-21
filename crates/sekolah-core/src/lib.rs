#![allow(dead_code)]

#[path = "../../../web-desktop/src-tauri/src/desktop/mod.rs"]
pub mod desktop;

pub use desktop::{
    anti_tamper, db_key, keamanan_canary, license, models, pairing, perangkat, sql_backend, sync,
    sync_client, telegram, tls_pinning, turso,
};
