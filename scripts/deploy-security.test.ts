import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnvAman, susunLingkungan } from "../deploy/windows/mulai.mjs";
import {
  analisisJalurCgnat,
  formatLaporan,
  formatRencana,
  perbaruiIsiEnv,
  pilihPortKosong,
} from "../deploy/windows/siapkan.mjs";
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
    expect(compose).not.toContain("KOS_GOWA_BASIC_AUTH:?");
    expect(compose).toContain("KOS_GOWA_BASIC_AUTH:-");
    expect(compose).not.toContain("wget -qO- http://127.0.0.1:8080/health");
    expect(compose).toContain("/dev/tcp/127.0.0.1/8080");
    expect(compose).toContain("database.internal");
    expect(compose).not.toContain("KOS_DATABASE_URL=http://database:8080");
    expect(compose).toContain('profiles: ["libsql"]');
    expect(compose).toContain("file:/var/lib/kos/db/sekolah.db");
    expect(compose).toContain('user: "1000:1000"');
    const corazaConf = read("deploy/proxy/coraza/coraza.conf");
    expect(corazaConf).not.toContain("(?!");
    expect(corazaConf).not.toMatch(/^\s*SecDefaultAction\b/m);
    expect(corazaConf).toContain(
      "tx.allowed_methods=|GET| |HEAD| |POST| |PUT| |PATCH| |DELETE| |OPTIONS|",
    );

    const dockerfile = read("deploy/proxy/Dockerfile");
    expect(dockerfile).not.toContain(":latest");
    expect(dockerfile).toContain("coraza-caddy/v2@v2.7.1");
    expect(dockerfile).toContain("caddy-crowdsec-bouncer/crowdsec@v0.15.2");
    expect(dockerfile).toContain("caddy-crowdsec-bouncer/http@v0.15.2");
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
    expect(syncDockerfile).toContain("rust:1-bookworm");
    expect(syncDockerfile).toContain("debian:bookworm-slim");
    expect(syncDockerfile).toContain("--profile release-dist");
  });

  test("skrip shell memakai akhiran baris LF murni", () => {
    for (const rel of [
      "deploy/proxy/entrypoint.sh",
      "deploy/crowdsec/start.sh",
      "deploy/siapkan-server.sh",
      "deploy/cadangkan.sh",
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
    expect(decoy).toContain("matches `^/");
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

    const denganBom = parseEnvAman(
      "\uFEFFKOS_SITE_ADDRESS=192.168.1.10\r\nKOS_PUBLIC_ADDRESS=192.168.1.10:8443\r\n",
    );
    expect(denganBom.KOS_SITE_ADDRESS).toBe("192.168.1.10");
    expect(denganBom.KOS_PUBLIC_ADDRESS).toBe("192.168.1.10:8443");
    const envBersih = perbaruiIsiEnv(
      "\uFEFFKOS_SITE_ADDRESS=lama\r\nKOS_TLS=internal\r\n",
      { KOS_SITE_ADDRESS: "baru" },
    );
    expect(envBersih.startsWith("\uFEFF")).toBe(false);
    expect(envBersih).toContain("KOS_SITE_ADDRESS=baru");
  });

  test("wizard siapkan.mjs memilih port kosong, memperbarui .env, dan menyusun rencana + laporan tanpa membocorkan token ke file", () => {
    expect(existsSync(path.join(rootDir, "deploy/windows/Siapkan.cmd"))).toBe(
      true,
    );
    expect(existsSync(path.join(rootDir, "deploy/siapkan-server.sh"))).toBe(
      true,
    );
    const linuxWizard = read("deploy/siapkan-server.sh");
    expect(linuxWizard).toContain("Windows + WSL 2 (Docker)");
    expect(linuxWizard).toContain("powershell.exe");
    expect(linuxWizard).toContain("New-NetFirewallRule");
    expect(linuxWizard).toContain("fDenyTSConnections");
    expect(linuxWizard).toContain("TERDETEKSI CGNAT");
    expect(linuxWizard).toContain("tailscale.com/install.sh");
    expect(linuxWizard).toContain("cloudflared service install");
    expect(linuxWizard).toContain('DEF_ADMIN="$' + '{LAMA_ADMIN:-localhost}"');
    expect(linuxWizard).toContain("PERINGATAN PERFORMA WSL 2");
    expect(linuxWizard).toContain("tunggu_kunci_apt");
    expect(linuxWizard).toContain("docker load -i");

    const dockerReadme = read("deploy/README.md");
    expect(dockerReadme).toContain("Bila ada yang tidak jalan");
    expect(dockerReadme).toContain("DPkg::Lock::Timeout=300");
    expect(dockerReadme).toContain("/opt/manajemen-sekolah");

    expect(
      existsSync(path.join(rootDir, "deploy/Pasang-Prasyarat-Windows.cmd")),
    ).toBe(true);
    const prasyaratPs1 = read("deploy/pasang-prasyarat-windows.ps1");
    expect(prasyaratPs1).toContain("docker-compose.yml");
    expect(prasyaratPs1).toContain("wsl.exe --install -d Ubuntu");
    expect(prasyaratPs1).toContain("Docker.DockerDesktop");
    expect(prasyaratPs1).toContain("Cloudflare.cloudflared");
    expect(prasyaratPs1).toContain("Tailscale.tailscale");
    expect(prasyaratPs1).toContain("HASIL-PRASYARAT.txt");
    expect(prasyaratPs1).toContain("[PERLU RESTART]");
    expect(prasyaratPs1).toContain("DPkg::Lock::Timeout=180");
    expect(prasyaratPs1).toContain("Get-Service -Name 'Cloudflared'");

    const terpakai = new Set([443, 8090]);
    expect(pilihPortKosong([443, 9443, 9445], terpakai)).toBe(9443);
    expect(pilihPortKosong([8090, 8091, 8092], terpakai)).toBe(8091);
    expect(terpakai.has(9443)).toBe(true);
    expect(terpakai.has(8091)).toBe(true);

    const contoh = read("deploy/windows/.env.example");
    const diperbarui = perbaruiIsiEnv(contoh, {
      KOS_SITE_ADDRESS: "192.168.100.7:9443",
      KOS_PUBLIC_ADDRESS: "192.168.100.7:8443",
      KOS_SETUP_TOKEN: "token-uji-rahasia-12345678901234567890",
      KOS_PORT_SYNC: "8091",
    });
    expect(diperbarui).toContain("KOS_SITE_ADDRESS=192.168.100.7:9443");
    expect(diperbarui).toContain("KOS_PORT_SYNC=8091");
    expect(diperbarui).toContain("# Salin berkas ini menjadi");

    const infoPerangkat = {
      hostname: "SERVER-SEKOLAH",
      osLabel: "Windows 11 Pro (10.0.22631)",
      arch: "x64",
      isAdmin: true,
      cgnat: analisisJalurCgnat(
        "  1     2 ms     1 ms     1 ms  192.168.100.1\r\n  2     9 ms     8 ms     8 ms  100.64.12.1\r\n  3    15 ms    14 ms    15 ms  36.86.63.1\r\n",
      ),
    };
    expect(infoPerangkat.cgnat.status).toBe("cgnat");
    expect(infoPerangkat.cgnat.ipHop2).toBe("100.64.12.1");
    expect(
      analisisJalurCgnat(
        "  1     1 ms     1 ms     1 ms  192.168.1.1\n  2    10 ms     9 ms     9 ms  36.86.63.1\n",
      ).status,
    ).toBe("publik");
    expect(
      analisisJalurCgnat("  1     *        *        *     Request timed out.\n")
        .status,
    ).toBe("tidak_terdeteksi");
    const rencana = formatRencana({
      infoPerangkat,
      alamatAdmin: "192.168.100.7:9443",
      alamatSitus: "192.168.100.7:8443",
      portAdminHttps: 9443,
      portSitusHttps: 8443,
      tls: "internal",
      databaseUrl: "",
      portAdmin: 3000,
      portSitus: 3001,
      portSync: 8091,
      wafMode: "On",
      pakaiTokenLama: false,
      mauFirewall: true,
      mauMatikanRdp: true,
      mauPasangOtomatis: true,
    });
    expect(rencana).toContain("SERVER-SEKOLAH");
    expect(rencana).toContain("BUKA inbound TCP 9443, 8443");
    expect(rencana).toContain("MATIKAN (port 3389 ditutup)");

    const dataLaporan = {
      infoPerangkat,
      berkasEnv: "C:\\ManajemenSekolah\\.env",
      cadanganEnv: "",
      konfig: {
        alamatAdmin: "192.168.100.7:9443",
        alamatSitus: "192.168.100.7:8443",
        tls: "internal",
        databaseUrl: "",
        portAdmin: 3000,
        portSitus: 3001,
        portSync: 8091,
        wafMode: "On",
        setupToken: "token-uji-rahasia-12345678901234567890",
      },
      langkah: [
        { nama: "Membuat .env", status: "berhasil", detail: "OK" },
        { nama: "Firewall", status: "gagal", detail: "Akses ditolak" },
      ],
      statusSistem: {
        firewall: "Gagal",
        rdp: "Dimatikan",
        jadwal: "Aktif",
      },
    };
    const layar = formatLaporan(dataLaporan, { sertakanRahasia: true });
    const berkas = formatLaporan(dataLaporan, { sertakanRahasia: false });
    expect(layar).toContain("[BERHASIL] Membuat .env");
    expect(layar).toContain("[GAGAL]    Firewall");
    expect(layar).toContain("token-uji-rahasia-12345678901234567890");
    expect(berkas).not.toContain("token-uji-rahasia-12345678901234567890");
    expect(berkas).toContain("CARA & LOKASI UBAH MANUAL");
    expect(berkas).toContain("wf.msc");
    expect(berkas).toContain("TERDETEKSI CGNAT");
    expect(berkas).toContain("Cloudflare Tunnel");
    expect(berkas).toContain("http://127.0.0.1:8091");
  });
});
