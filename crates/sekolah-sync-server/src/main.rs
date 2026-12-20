use sekolah_sync_server::{build_router, config::ServerConfig};

#[tokio::main]
async fn main() {
    let _ = rustls::crypto::ring::default_provider().install_default();

    let config = match ServerConfig::from_env() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("Konfigurasi sekolah-sync-server tidak valid: {e}");
            std::process::exit(1);
        }
    };

    let http = match ServerConfig::build_http_client() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    };

    let turso = match config.build_turso_client(http.clone()) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("Koneksi database gagal disiapkan: {e}");
            std::process::exit(1);
        }
    };

    if let Err(e) = turso.ensure_schema_current().await {
        eprintln!("Migrasi skema database gagal: {}", e.message);
        std::process::exit(1);
    }

    let bind_addr = config.bind_addr.clone();
    let app = build_router(config, std::sync::Arc::new(turso), http);

    let listener = match tokio::net::TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Gagal mendengarkan pada {bind_addr}: {e}");
            std::process::exit(1);
        }
    };
    eprintln!("sekolah-sync-server berjalan di {bind_addr}");

    if let Err(e) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        eprintln!("Server berhenti dengan galat: {e}");
        std::process::exit(1);
    }
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    eprintln!("Menerima sinyal berhenti, menutup sekolah-sync-server...");
}
