import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { susunLingkungan } from "../deploy/windows/mulai.mjs";
import { imagePendukung, isiNamaImage } from "./build-images";

const rootDir = path.resolve(import.meta.dir, "..");
const read = (rel: string) => readFileSync(path.join(rootDir, rel), "utf8");

describe("konfigurasi hardening deploy Fase 2", () => {
  test("isiNamaImage mengisi KOS_WEB_IMAGE, KOS_PUBLIC_IMAGE, KOS_PROXY_IMAGE, dan KOS_SYNC_IMAGE", () => {
    const contoh = read("deploy/.env.example");
    const hasil = isiNamaImage(contoh, "2.3.0");
    expect(hasil).toContain("KOS_WEB_IMAGE=manajemen-sekolah-web:2.3.0");
    expect(hasil).toContain("KOS_PUBLIC_IMAGE=manajemen-sekolah-situs:2.3.0");
    expect(hasil).toContain("KOS_PROXY_IMAGE=manajemen-sekolah-proxy:2.3.0");
    expect(hasil).toContain("KOS_SYNC_IMAGE=manajemen-sekolah-sync:2.3.0");
  });

  test("semua image Docker dan Dockerfile mengunci versi (tanpa :latest)", () => {
    const compose = read("deploy/docker-compose.yml");
    const pendukung = imagePendukung(compose);
    expect(pendukung).toContain("ghcr.io/tursodatabase/libsql-server:v0.24.33");
    expect(pendukung).not.toContain("caddy:2-alpine");
    expect(compose).toContain('profiles: ["keamanan"]');
    const composeActiveLines = compose
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
    expect(composeActiveLines).not.toContain(":latest");
    expect(composeActiveLines).not.toContain("docker.sock");
    expect(compose).toContain(
      "KOS_SECURITY_LOG_FILE=/var/log/kos/security.jsonl",
    );
    expect(compose).toContain("KOS_WAF_MODE=$" + "{KOS_WAF_MODE:-On}");

    const dockerfile = read("deploy/proxy/Dockerfile");
    expect(dockerfile).not.toContain(":latest");
    expect(dockerfile).toContain("coraza-caddy/v2@v2.7.1");
    expect(dockerfile).toContain("caddy-crowdsec-bouncer/crowdsec@v0.15.1");
    expect(dockerfile).toContain("caddy-crowdsec-bouncer/http@v0.15.1");
  });

  test("Caddyfile menjaga seluruh invarian dan memasang URL umpan", () => {
    const caddyfile = read("deploy/Caddyfile");
    expect(caddyfile).toContain("default_sni {$KOS_SITE_HOST}");
    expect(caddyfile).toContain("skip_install_trust");
    expect(caddyfile).toContain("admin off");
    expect(caddyfile).toContain("{$KOS_AUTO_HTTPS}");
    const idxHttpRedirect = caddyfile.indexOf("http_redirect");
    const idxTls = caddyfile.indexOf("\t\t\ttls");
    expect(idxHttpRedirect).toBeGreaterThan(-1);
    expect(idxTls).toBeGreaterThan(idxHttpRedirect);

    for (const umpan of [
      "/.env",
      "/.git",
      "/phpmyadmin",
      "/pma",
      "/wp-login.php",
      "/wp-admin",
      "/xmlrpc.php",
      "/backup.sql",
      "/dump.sql",
      "/database.sql",
      "/actuator",
      "/vendor/phpunit",
      "/cgi-bin/*",
    ]) {
      expect(caddyfile).toContain(umpan);
    }
    expect(caddyfile).toContain('respond "" 404');
    expect(caddyfile).toContain("format json");
    expect(caddyfile).toContain("handle /_sync/*");
    expect(caddyfile).toContain("handle /_internal/*");
  });

  test("service sync Docker & Dockerfile tidak membuka port host", () => {
    const compose = read("deploy/docker-compose.yml");
    expect(compose).toContain("KOS_SYNC_IMAGE");
    expect(compose).toContain("KOS_SYNC_INTERNAL_URL=http://sync:8090");
    const syncDockerfile = read("deploy/sync/Dockerfile");
    expect(syncDockerfile).not.toContain(":latest");
    expect(syncDockerfile).toContain("rust:1.86-bookworm");
    expect(syncDockerfile).toContain("debian:bookworm-slim");
    expect(syncDockerfile).toContain("--profile release-dist");
  });

  test("skrip shell memakai akhiran baris LF murni", () => {
    for (const rel of [
      "deploy/proxy/entrypoint.sh",
      "deploy/crowdsec/start.sh",
    ]) {
      const isi = read(rel);
      expect(isi.includes("\r")).toBe(false);
    }
  });

  test("skenario, parser, dan profil CrowdSec cocok dengan event Fase 1", () => {
    const required = [
      "deploy/crowdsec/acquis.yaml",
      "deploy/crowdsec/profiles.yaml",
      "deploy/crowdsec/parsers/s01-parse/kos-security-logs.yaml",
      "deploy/crowdsec/parsers/s01-parse/kos-caddy-logs.yaml",
      "deploy/crowdsec/scenarios/kos-canary-trap.yaml",
      "deploy/crowdsec/scenarios/kos-decoy-path.yaml",
      "deploy/crowdsec/scenarios/kos-login-bruteforce.yaml",
      "deploy/crowdsec/notifications/http.yaml",
      "deploy/KEAMANAN-SERVER.md",
    ];
    for (const rel of required) {
      expect(existsSync(path.join(rootDir, rel))).toBe(true);
    }

    const parserSec = read(
      "deploy/crowdsec/parsers/s01-parse/kos-security-logs.yaml",
    );
    expect(parserSec).toContain("JsonExtract(evt.Line.Raw, 'event')");
    expect(parserSec).toContain("JsonExtract(evt.Line.Raw, 'ip')");

    const canary = read("deploy/crowdsec/scenarios/kos-canary-trap.yaml");
    expect(canary).toContain("type: trigger");
    expect(canary).toContain("SECURITY_CANARY");

    const decoy = read("deploy/crowdsec/scenarios/kos-decoy-path.yaml");
    expect(decoy).toContain("type: leaky");
    expect(decoy).toContain("capacity: 1");
    expect(decoy).toContain('leakspeed: "5m"');

    const brute = read("deploy/crowdsec/scenarios/kos-login-bruteforce.yaml");
    expect(brute).toContain("SECURITY_BRUTEFORCE");
    expect(brute).toContain("SECURITY_2FA_FAIL");
    expect(brute).toContain("429");

    const profiles = read("deploy/crowdsec/profiles.yaml");
    expect(profiles).toContain("duration: 24h");
    expect(profiles).toContain("duration: 12h");
    expect(profiles).toContain("duration: 4h");
  });

  test("susunLingkungan Windows menyuntik path WAF bawaan dan log keamanan berslash maju", () => {
    const snippetPath = path.join(
      rootDir,
      "deploy/windows/snippets/site-waf-windows.caddy",
    );
    expect(existsSync(snippetPath)).toBe(true);
    const snippet = readFileSync(snippetPath, "utf8");
    expect(snippet).toContain("max_size 12MB");
    expect(snippet).toContain('respond "" 403');

    const aktif = susunLingkungan(
      {
        KOS_SITE_ADDRESS: "192.168.1.10",
        KOS_PUBLIC_ADDRESS: "192.168.1.10:8443",
        KOS_TLS: "internal",
      },
      "C:\\ManajemenSekolah",
    );
    expect(aktif.masalah).toHaveLength(0);
    expect(aktif.admin.KOS_SECURITY_LOG_FILE).toContain("security.jsonl");
    expect(aktif.proxy.KOS_WAF_MODE).toBe("On");
    expect(aktif.proxy.KOS_CADDY_SNIPPET_DIR).toBe(
      "C:/ManajemenSekolah/snippets",
    );
    expect(aktif.proxy.KOS_CADDY_ACCESS_LOG).toBe(
      "C:/ManajemenSekolah/log/access.log",
    );
    expect(aktif.proxy.KOS_CADDY_RUNTIME_DIR).toBe(
      "C:/ManajemenSekolah/data/caddy-runtime",
    );
    expect(aktif.proxy.KOS_SYNC_UPSTREAM).toBe("127.0.0.1:8090");
    expect(aktif.admin.KOS_SYNC_INTERNAL_URL).toBe("http://127.0.0.1:8090");
    expect(aktif.sync.KOS_SYNC_BIND_ADDR).toBe("127.0.0.1:8090");
    expect(aktif.sync.KOS_SYNC_INTERNAL_SECRET).toBe(
      aktif.admin.KOS_SYNC_INTERNAL_SECRET,
    );

    const nonaktif = susunLingkungan(
      {
        KOS_SITE_ADDRESS: "192.168.1.10",
        KOS_PUBLIC_ADDRESS: "192.168.1.10:8443",
        KOS_TLS: "internal",
        KOS_WAF_MODE: "Off",
      },
      "C:\\ManajemenSekolah",
    );
    expect(nonaktif.proxy.KOS_WAF_MODE).toBe("Off");
    expect(nonaktif.proxy.KOS_CADDY_SNIPPET_DIR).toBe(
      "C:/ManajemenSekolah/data/caddy-runtime",
    );
  });
});
