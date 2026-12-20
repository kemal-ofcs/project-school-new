FROM rust:1.86-bookworm AS builder
WORKDIR /src
COPY Cargo.toml Cargo.lock* ./
COPY crates ./crates
COPY web-desktop/src-tauri/src/desktop ./web-desktop/src-tauri/src/desktop
COPY web-desktop/src/lib/validations ./web-desktop/src/lib/validations
RUN cargo build --manifest-path crates/sekolah-sync-server/Cargo.toml --profile release-dist

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin kos \
  && mkdir -p /var/log/kos && chown kos:kos /var/log/kos
COPY --from=builder /src/target/release-dist/sekolah-sync-server /usr/local/bin/sekolah-sync-server
USER kos
EXPOSE 8090
CMD ["/usr/local/bin/sekolah-sync-server"]
