// Wizard persiapan otomatis server Windows (tanpa Docker) untuk Manajemen Sekolah.
//
// Alur kerja:
//   1. Deteksi perangkat, OS, hak Administrator, IP LAN, dan port kosong
//   2. Kumpulkan pilihan konfigurasi (semua ada bawaan, tinggal tekan Enter)
//   3. Tampilkan RENCANA PERUBAHAN bernomor dan minta konfirmasi:
//      [1] Jalankan semua | [2] Ulangi pengaturan | [3] Keluar tanpa mengubah apa pun
//   4. Jalankan tiap langkah, lalu cetak laporan lengkap (BERHASIL / GAGAL /
//      DILEWATI, daftar perubahan, serta lokasi & cara ubah manual) dan simpan
//      ke `HASIL-SIAPKAN.txt` (tanpa menuliskan nilai rahasia token ke berkas).

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseEnvAman, susunLingkungan } from "./mulai.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const NAMA_ATURAN_FIREWALL = "Manajemen Sekolah (Caddy HTTPS)";

/** Cek apakah string adalah alamat IPv4 polos (tanpa port). */
export function adalahIpv4(host) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host.trim());
}

/**
 * Cek apakah IPv4 termasuk rentang CGNAT (100.64.0.0/10) atau privat RFC 1918
 * (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16).
 */
export function klasifikasiIpHop(ip) {
  const bagian = ip.trim().split(".").map(Number);
  if (
    bagian.length !== 4 ||
    bagian.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return "tidak_valid";
  }
  const [a, b] = bagian;
  if (a === 100 && b >= 64 && b <= 127) return "cgnat";
  if (a === 10) return "privat";
  if (a === 172 && b >= 16 && b <= 31) return "privat";
  if (a === 192 && b === 168) return "privat";
  if (a === 127 || (a === 169 && b === 254)) return "lokal";
  return "publik";
}

/**
 * Analisis keluaran `tracert -d -h 3 8.8.8.8` untuk mendeteksi CGNAT / double-NAT.
 * Hop 1 adalah router lokal; bila hop 2 atau hop 3 masih memakai IP CGNAT
 * (100.64-127.x.x) atau IP privat ISP (10.x / 172.16-31.x / 192.168.x), maka
 * koneksi berada di belakang CGNAT sehingga port forwarding router tidak bekerja.
 */
export function analisisJalurCgnat(keluaranTracert) {
  const hops = [];
  for (const baris of keluaranTracert.split(/\r?\n/)) {
    const cocok = baris.match(/^\s*(\d+)\s+.*?(\d{1,3}(?:\.\d{1,3}){3})\s*$/);
    if (cocok) {
      hops.push({ hop: Number(cocok[1]), ip: cocok[2] });
    }
  }
  const hopLuar = hops.filter((h) => h.hop >= 2);
  if (hopLuar.length === 0) {
    return {
      status: "tidak_terdeteksi",
      ringkasan:
        "Tidak dapat dipastikan (offline atau router ISP memblokir ICMP tracert)",
      ipHop2: "",
    };
  }
  for (const h of hopLuar) {
    const jenis = klasifikasiIpHop(h.ip);
    if (jenis === "cgnat" || jenis === "privat") {
      return {
        status: "cgnat",
        ringkasan: `TERDETEKSI CGNAT / Double-NAT (hop ${h.hop}: ${h.ip})`,
        ipHop2: h.ip,
      };
    }
  }
  return {
    status: "publik",
    ringkasan: `Bukan CGNAT (hop ${hopLuar[0].hop} sudah IP publik: ${hopLuar[0].ip})`,
    ipHop2: hopLuar[0].ip,
  };
}

/** Pisahkan `host` dan `port` dari alamat seperti `192.168.1.10:9443`. */
export function pisahHostPort(alamat, portBawaan = 443) {
  const bersih = alamat
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  const cocok = bersih.match(/^(.+):(\d{1,5})$/);
  if (cocok) return { host: cocok[1], port: Number(cocok[2]) };
  return { host: bersih, port: portBawaan };
}

/** Gabungkan host dan port; port 443 tidak perlu ditulis. */
export function gabungHostPort(host, port) {
  return Number(port) === 443 ? host : `${host}:${port}`;
}

/** Pilih port pertama dari `kandidat` yang belum ada di `terpakai`. */
export function pilihPortKosong(kandidat, terpakai) {
  for (const port of kandidat) {
    if (!terpakai.has(port)) {
      terpakai.add(port);
      return port;
    }
  }
  let coba = Math.max(...kandidat) + 1;
  while (terpakai.has(coba) && coba < 65000) coba += 1;
  terpakai.add(coba);
  return coba;
}

/**
 * Perbarui isi berkas `.env` dengan mempertahankan komentar dan urutan baris
 * yang sudah ada. Kunci yang belum ada ditambahkan di bagian bawah.
 */
export function perbaruiIsiEnv(isiAsal, nilaiBaru) {
  const bersih = String(isiAsal ?? "").replace(/^\uFEFF/, "");
  const akhiran = bersih.includes("\r\n") ? "\r\n" : "\n";
  const sisa = new Map(Object.entries(nilaiBaru));
  const barisHasil = bersih.split(/\r?\n/).map((baris) => {
    const cocok = baris.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!cocok) return baris;
    const kunci = cocok[1];
    if (!sisa.has(kunci)) return baris;
    const nilai = sisa.get(kunci);
    sisa.delete(kunci);
    return `${kunci}=${nilai}`;
  });
  for (const [kunci, nilai] of sisa) {
    barisHasil.push(`${kunci}=${nilai}`);
  }
  return barisHasil.join(akhiran).replace(/(\r?\n)*$/, akhiran);
}

/** Susun pratinjau rencana perubahan bernomor sebelum eksekusi dimulai. */
export function formatRencana(rencana) {
  const garis = "=".repeat(70);
  const portCaddy = [
    ...new Set([rencana.portAdminHttps, rencana.portSitusHttps]),
  ].join(", ");
  const out = [
    garis,
    "RENCANA PERUBAHAN YANG AKAN DIJALANKAN",
    garis,
    `Perangkat : ${rencana.infoPerangkat.hostname} (${rencana.infoPerangkat.osLabel} / ${rencana.infoPerangkat.arch})`,
    `Hak akses : ${rencana.infoPerangkat.isAdmin ? "Administrator" : "User biasa (langkah sistem dilewati)"}`,
    ...(rencana.infoPerangkat.cgnat
      ? [`Jaringan  : ${rencana.infoPerangkat.cgnat.ringkasan}`]
      : []),
    "",
    "1. Buat/perbarui berkas .env:",
    `   - Aplikasi admin : https://${rencana.alamatAdmin}`,
    `   - Situs publik   : https://${rencana.alamatSitus}`,
    `   - Mode TLS       : ${rencana.tls}`,
    `   - Database       : ${rencana.databaseUrl || "file lokal data\\sekolah.db"}`,
    `   - Port internal  : admin=${rencana.portAdmin}, situs=${rencana.portSitus}, sync=${rencana.portSync}`,
    `   - Mode WAF Caddy : ${rencana.wafMode}`,
    `   - Setup token    : ${rencana.pakaiTokenLama ? "pertahankan token yang sudah ada di .env" : "buat token acak baru (32 byte)"}`,
    `2. Windows Defender Firewall : ${
      !rencana.infoPerangkat.isAdmin
        ? "DILEWATI (butuh Run as administrator)"
        : rencana.mauFirewall
          ? `BUKA inbound TCP ${portCaddy} (profil Private saja)`
          : "DILEWATI (pilihan pengguna)"
    }`,
    `3. Remote Desktop (RDP)      : ${
      !rencana.infoPerangkat.isAdmin
        ? "DILEWATI (butuh Run as administrator)"
        : rencana.mauMatikanRdp
          ? "MATIKAN (port 3389 ditutup)"
          : "DILEWATI (pilihan pengguna)"
    }`,
    `4. Auto-start & backup 02.00 : ${
      !rencana.infoPerangkat.isAdmin
        ? "DILEWATI (butuh Run as administrator)"
        : rencana.mauPasangOtomatis
          ? "DAFTARKAN ke Windows Task Scheduler"
          : "DILEWATI (pilihan pengguna)"
    }`,
    garis,
  ];
  return out.join("\r\n");
}

/** Susun laporan lengkap untuk layar dan berkas `HASIL-SIAPKAN.txt`. */
export function formatLaporan(data, { sertakanRahasia = false } = {}) {
  const garis = "=".repeat(70);
  const sub = "-".repeat(70);
  const out = [];

  out.push(garis);
  out.push("LAPORAN PERSIAPAN OTOMATIS - MANAJEMEN SEKOLAH (WINDOWS)");
  out.push(garis);
  if (data.infoPerangkat) {
    out.push(
      `Perangkat : ${data.infoPerangkat.hostname} (${data.infoPerangkat.osLabel} / ${data.infoPerangkat.arch})`,
    );
    out.push(
      `Hak akses : ${data.infoPerangkat.isAdmin ? "Administrator" : "User biasa"}`,
    );
    if (data.infoPerangkat.cgnat) {
      out.push(`Jaringan  : ${data.infoPerangkat.cgnat.ringkasan}`);
    }
  }
  out.push("");

  out.push("1. RINGKASAN STATUS");
  out.push(sub);
  for (const item of data.langkah) {
    const label =
      item.status === "berhasil"
        ? "[BERHASIL]"
        : item.status === "gagal"
          ? "[GAGAL]   "
          : "[DILEWATI]";
    out.push(`${label} ${item.nama}`);
    if (item.detail) out.push(`           ${item.detail}`);
  }
  out.push("");

  out.push("2. PERUBAHAN YANG SUDAH DILAKUKAN");
  out.push(sub);
  out.push(`- Berkas konfigurasi : ${data.berkasEnv}`);
  if (data.cadanganEnv) {
    out.push(`- Cadangan .env lama : ${data.cadanganEnv}`);
  }
  out.push(`- Aplikasi admin     : https://${data.konfig.alamatAdmin}`);
  out.push(`- Situs publik       : https://${data.konfig.alamatSitus}`);
  out.push(`- Mode TLS           : ${data.konfig.tls}`);
  out.push(
    `- Database           : ${data.konfig.databaseUrl || "file lokal data\\sekolah.db"}`,
  );
  out.push(
    `- Port internal      : admin=${data.konfig.portAdmin}, situs=${data.konfig.portSitus}, sync=${data.konfig.portSync}`,
  );
  out.push(`- Mode WAF Caddy     : ${data.konfig.wafMode}`);
  out.push(
    `- KOS_SETUP_TOKEN    : ${
      sertakanRahasia
        ? data.konfig.setupToken
        : "(tersimpan di berkas .env - jangan dibagikan)"
    }`,
  );
  out.push(`- Aturan Firewall    : ${data.statusSistem.firewall}`);
  out.push(`- Status RDP         : ${data.statusSistem.rdp}`);
  out.push(`- Jadwal otomatis    : ${data.statusSistem.jadwal}`);
  out.push("");

  out.push("3. CARA & LOKASI UBAH MANUAL (BILA DIPERLUKAN NANTI)");
  out.push(sub);
  out.push(
    "- Ubah IP/domain, port, database, atau WAF:\n" +
      `  Edit berkas: ${data.berkasEnv}\n` +
      "  Lalu jalankan Hentikan.cmd diikuti Mulai.cmd.",
  );
  out.push(
    "- Tutup halaman /setup setelah akun Superadmin dibuat (WAJIB):\n" +
      `  Buka ${data.berkasEnv}, kosongkan baris menjadi: KOS_SETUP_TOKEN=\n` +
      "  Lalu jalankan Hentikan.cmd diikuti Mulai.cmd.",
  );
  out.push(
    "- Ubah/hapus aturan Windows Firewall:\n" +
      `  Tekan Win+R -> ketik wf.msc -> Inbound Rules -> cari "${NAMA_ATURAN_FIREWALL}"\n` +
      `  Atau via PowerShell Admin: Remove-NetFirewallRule -DisplayName "${NAMA_ATURAN_FIREWALL}"`,
  );
  out.push(
    "- Nyalakan/matikan Remote Desktop (RDP):\n" +
      "  Buka Settings -> System -> Remote Desktop -> ubah tombol On/Off.",
  );
  out.push(
    "- Ubah/hapus jadwal auto-start & cadangan harian:\n" +
      "  Tekan Win+R -> ketik taskschd.msc -> cari 'Manajemen Sekolah' dan\n" +
      "  'Manajemen Sekolah - Cadangan', atau jalankan Copot-otomatis.cmd (Run as administrator).",
  );
  out.push("");

  out.push("4. LANGKAH BERIKUTNYA & YANG PERLU DIKERJAKAN MANUAL");
  out.push(sub);
  out.push(
    `1. Jalankan Mulai.cmd (bila belum menyala), tunggu ~10 detik pada start pertama,\n   lalu buka: https://${data.konfig.alamatAdmin}/setup`,
  );
  out.push(
    "2. Setelah Superadmin dibuat, kosongkan KOS_SETUP_TOKEN= di .env lalu restart (Hentikan.cmd -> Mulai.cmd).",
  );
  out.push(
    "3. Aktifkan BitLocker secara manual agar Recovery Key bisa Anda simpan di tempat terpisah.",
  );
  out.push(
    "4. (Opsional) Pasang Tailscale bila perlu akses dari luar sekolah, dan salin folder\n   cadangan\\ secara berkala ke HDD eksternal/cloud (strategi 3-2-1).",
  );
  if (data.infoPerangkat?.cgnat?.status !== "publik") {
    out.push(
      "5. KONEKSI CGNAT / TANPA IP PUBLIK (IndiHome / Biznet / ISP rumahan):\n" +
        "   - Akses dari Wi-Fi / LAN sekolah TETAP normal tanpa setting tambahan.\n" +
        "   - Untuk akses dari LUAR sekolah, port forwarding router TIDAK bekerja.\n" +
        "   - Pilih salah satu solusi gratis penembus CGNAT:\n" +
        "     a) Akses internal staf (tanpa domain): pasang Tailscale di server & perangkat\n" +
        `        staf, lalu akses lewat https://<ip-tailscale>:${pisahHostPort(data.konfig.alamatAdmin, 443).port} (lihat KEAMANAN-SERVER.md Bag. 3).\n` +
        "     b) Akses publik pakai domain sekolah: pasang Cloudflare Tunnel (cloudflared)\n" +
        `        di server ini, arahkan subdomain admin (path _sync/* di atas) ke http://127.0.0.1:${data.konfig.portSync},\n` +
        `        subdomain admin (path kosong) ke http://127.0.0.1:${data.konfig.portAdmin},\n` +
        `        dan situs publik ke http://127.0.0.1:${data.konfig.portSitus}\n` +
        '        (langkah lengkap ada di README.md bagian "Cloudflare Tunnel").',
    );
  }
  out.push(
    "   Bila ada kendala: jalankan runtime\\node.exe mulai.mjs --periksa, cek folder log\\,\n" +
      "   dan lihat README.md bagian 'Bila ada yang tidak jalan' serta KEAMANAN-SERVER.md.",
  );
  out.push(garis);

  return `${out.join("\n").replace(/\r?\n/g, "\r\n")}\r\n`;
}

function deteksiIpLan() {
  const daftar = [];
  const antarmuka = os.networkInterfaces();
  for (const [nama, alamatList] of Object.entries(antarmuka)) {
    if (!alamatList) continue;
    const namaKecil = nama.toLowerCase();
    const virtual =
      namaKecil.includes("vethernet") ||
      namaKecil.includes("wsl") ||
      namaKecil.includes("hyper-v") ||
      namaKecil.includes("virtual") ||
      namaKecil.includes("vmware") ||
      namaKecil.includes("docker") ||
      namaKecil.includes("loopback");
    for (const info of alamatList) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      daftar.push({ ip: info.address, virtual });
    }
  }
  daftar.sort((a, b) => Number(a.virtual) - Number(b.virtual));
  return daftar[0]?.ip ?? "127.0.0.1";
}

function cekPortTerpakai(port) {
  return new Promise((selesai) => {
    const soket = net.connect({ port, host: "127.0.0.1" });
    const jawab = (terpakai) => {
      soket.destroy();
      selesai(terpakai);
    };
    soket.setTimeout(600);
    soket.once("connect", () => jawab(true));
    soket.once("error", () => jawab(false));
    soket.once("timeout", () => jawab(false));
  });
}

function jalankanPowerShell(perintah) {
  const hasil = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", perintah],
    { encoding: "utf8" },
  );
  return {
    ok: !hasil.error && hasil.status === 0,
    stdout: (hasil.stdout ?? "").trim(),
    stderr: (hasil.stderr ?? hasil.error?.message ?? "").trim(),
  };
}

function apakahAdminWindows() {
  if (process.platform !== "win32") return false;
  const cek = jalankanPowerShell(
    "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
  );
  return cek.ok && cek.stdout.toLowerCase() === "true";
}

function deteksiCgnatWindows() {
  if (process.platform !== "win32") {
    return {
      status: "tidak_terdeteksi",
      ringkasan: "Tidak diperiksa di luar Windows",
      ipHop2: "",
    };
  }
  const hasil = spawnSync(
    "tracert",
    ["-d", "-h", "3", "-w", "800", "8.8.8.8"],
    {
      encoding: "utf8",
      timeout: 6000,
    },
  );
  return analisisJalurCgnat(hasil.stdout ?? "");
}

function deteksiInfoPerangkat(isAdmin, ipTerdeteksi) {
  const wslCek =
    process.platform === "win32"
      ? spawnSync("wsl", ["--status"], { encoding: "utf8" })
      : { status: 1 };
  const cgnat = deteksiCgnatWindows();
  return {
    hostname: os.hostname(),
    osLabel: `${os.version ? os.version() : os.type()} (${os.release()})`,
    arch: os.arch(),
    isAdmin,
    ipTerdeteksi,
    wslTersedia: wslCek.status === 0,
    cgnat,
  };
}

async function tanya(rl, pertanyaan, bawaan) {
  const label = bawaan !== undefined ? ` [${bawaan}]` : "";
  const jawaban = (await rl.question(`${pertanyaan}${label}: `)).trim();
  return jawaban === "" && bawaan !== undefined ? String(bawaan) : jawaban;
}

async function tanyaYaTidak(rl, pertanyaan, bawaanYa = true) {
  const petunjuk = bawaanYa ? "Y/t" : "y/T";
  const jawaban = (await rl.question(`${pertanyaan} [${petunjuk}]: `))
    .trim()
    .toLowerCase();
  if (!jawaban) return bawaanYa;
  return jawaban === "y" || jawaban === "ya" || jawaban === "yes";
}

async function utama() {
  const modeOtomatis = process.argv.includes("--otomatis");
  const berkasEnv = path.join(root, ".env");
  const berkasContoh = path.join(root, ".env.example");

  console.log(
    "======================================================================",
  );
  console.log("WIZARD PERSIAPAN OTOMATIS - MANAJEMEN SEKOLAH (WINDOWS)");
  console.log(
    "======================================================================",
  );
  console.log("Mendeteksi perangkat, OS, IP LAN, dan port lokal...");

  const isAdmin = apakahAdminWindows();
  const ipTerdeteksi = deteksiIpLan();
  const infoPerangkat = deteksiInfoPerangkat(isAdmin, ipTerdeteksi);

  const kandidatCek = [
    443, 9443, 9445, 10443, 8443, 9444, 8445, 10444, 3000, 3010, 3100, 3001,
    3011, 3101, 8090, 8091, 8092, 8095,
  ];
  const portSibukAwal = new Set();
  await Promise.all(
    kandidatCek.map(async (p) => {
      if (await cekPortTerpakai(p)) portSibukAwal.add(p);
    }),
  );

  console.log("");
  console.log("HASIL DETEKSI PERANGKAT:");
  console.log(`  - Nama komputer : ${infoPerangkat.hostname}`);
  console.log(
    `  - Sistem OS     : ${infoPerangkat.osLabel} (${infoPerangkat.arch})`,
  );
  console.log(
    `  - Mode paket    : Windows Standalone (tanpa Docker)${infoPerangkat.wslTersedia ? " [WSL 2 terdeteksi]" : ""}`,
  );
  console.log(
    `  - Hak akses     : ${isAdmin ? "Administrator (penuh)" : 'User biasa (klik kanan -> "Run as administrator" untuk Firewall/RDP/Jadwal)'}`,
  );
  console.log(`  - IP LAN        : ${ipTerdeteksi}`);
  console.log(`  - Cek CGNAT     : ${infoPerangkat.cgnat.ringkasan}`);
  if (infoPerangkat.cgnat.status === "cgnat") {
    console.log(
      "    [INFO] LAN sekolah tetap jalan normal. Untuk akses dari luar sekolah,\n" +
        "           port forwarding router tidak bekerja -> gunakan Tailscale atau\n" +
        "           Cloudflare Tunnel (langkahnya tercetak di laporan akhir).",
    );
  }
  console.log(
    `  - Port terpakai : ${portSibukAwal.size > 0 ? [...portSibukAwal].sort((a, b) => a - b).join(", ") : "tidak ada yang bentrok"}`,
  );

  const isiLama = existsSync(berkasEnv)
    ? parseEnvAman(readFileSync(berkasEnv, "utf8"))
    : {};
  const templateDasar = existsSync(berkasEnv)
    ? readFileSync(berkasEnv, "utf8")
    : existsSync(berkasContoh)
      ? readFileSync(berkasContoh, "utf8")
      : [
          "KOS_SITE_ADDRESS=",
          "KOS_PUBLIC_ADDRESS=",
          "KOS_TLS=internal",
          "KOS_SETUP_TOKEN=",
          "KOS_DATABASE_URL=",
          "KOS_DATABASE_AUTH_TOKEN=",
          "KOS_DATABASE_PROVIDER=",
          "KOS_PORT_ADMIN=3000",
          "KOS_PORT_SITUS=3001",
          "KOS_PORT_SYNC=8090",
          "KOS_WAF_MODE=On",
        ].join("\r\n");

  const terpakai = new Set(portSibukAwal);
  const lamaAdmin = isiLama.KOS_SITE_ADDRESS
    ? pisahHostPort(isiLama.KOS_SITE_ADDRESS, 443)
    : null;
  const hostDefault = lamaAdmin?.host || ipTerdeteksi;
  const portAdminHttpsDefault = pilihPortKosong(
    lamaAdmin
      ? [lamaAdmin.port, 9443, 443, 9445, 10443]
      : [443, 9443, 9445, 10443],
    terpakai,
  );
  const portSitusHttpsDefault = pilihPortKosong(
    [8443, 9444, 8445, 10444],
    terpakai,
  );
  const portAdminInt = pilihPortKosong([3000, 3010, 3100], terpakai);
  const portSitusInt = pilihPortKosong([3001, 3011, 3101], terpakai);
  const portSyncInt = pilihPortKosong([8090, 8091, 8092, 8095], terpakai);

  const databaseUrl = isiLama.KOS_DATABASE_URL?.trim() || "";
  const databaseToken = isiLama.KOS_DATABASE_AUTH_TOKEN?.trim() || "";
  const databaseProvider = databaseUrl
    ? isiLama.KOS_DATABASE_PROVIDER?.trim() || "self_hosted"
    : "";
  const wafMode = isiLama.KOS_WAF_MODE?.trim() || "On";
  const pakaiTokenLama = Boolean(isiLama.KOS_SETUP_TOKEN?.trim());

  let hostAdmin = hostDefault;
  let portAdminHttps = portAdminHttpsDefault;
  let alamatSitus = gabungHostPort(hostDefault, portSitusHttpsDefault);
  let tls = isiLama.KOS_TLS?.trim() || "internal";
  let mauFirewall = isAdmin;
  let mauMatikanRdp = isAdmin;
  let mauPasangOtomatis = isAdmin;

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!modeOtomatis) {
      let disetujui = false;
      while (!disetujui) {
        console.log(
          "\nTekan Enter langsung untuk menerima nilai bawaan di dalam [ ].\n",
        );
        hostAdmin = (
          await tanya(
            rl,
            "1. Alamat IP LAN atau domain aplikasi admin",
            hostDefault,
          )
        )
          .replace(/^https?:\/\//i, "")
          .replace(/\/.*$/, "");

        const pisahInput = pisahHostPort(hostAdmin, portAdminHttpsDefault);
        hostAdmin = pisahInput.host;
        const portMasukan = Number(
          await tanya(
            rl,
            "2. Port HTTPS aplikasi admin (443 sering dipakai Dapodik)",
            pisahInput.port,
          ),
        );
        portAdminHttps =
          Number.isInteger(portMasukan) &&
          portMasukan >= 1 &&
          portMasukan <= 65535
            ? portMasukan
            : pisahInput.port;

        const saranSitus = adalahIpv4(hostAdmin)
          ? gabungHostPort(hostAdmin, portSitusHttpsDefault)
          : `www.${hostAdmin.replace(/^admin\./, "")}`;
        alamatSitus = (
          await tanya(
            rl,
            "3. Alamat situs publik sekolah (tanpa https://)",
            saranSitus,
          )
        )
          .replace(/^https?:\/\//i, "")
          .replace(/\/.*$/, "");

        if (!adalahIpv4(hostAdmin)) {
          tls = await tanya(
            rl,
            "4. Sertifikat HTTPS ('internal' untuk LAN, atau email untuk domain publik)",
            tls,
          );
        } else {
          tls = "internal";
        }

        if (isAdmin) {
          const portSitusPreview = pisahHostPort(alamatSitus, 443).port;
          mauFirewall = await tanyaYaTidak(
            rl,
            `5. Atur Windows Firewall (izinkan inbound hanya port ${portAdminHttps} & ${portSitusPreview} di jaringan Private)?`,
            true,
          );
          mauMatikanRdp = await tanyaYaTidak(
            rl,
            "6. Matikan Remote Desktop (RDP) demi keamanan server?",
            true,
          );
          mauPasangOtomatis = await tanyaYaTidak(
            rl,
            "7. Daftarkan menyala otomatis saat Windows hidup + backup harian jam 02.00?",
            true,
          );
        }

        const pratinjau = formatRencana({
          infoPerangkat,
          alamatAdmin: gabungHostPort(hostAdmin, portAdminHttps),
          alamatSitus,
          portAdminHttps,
          portSitusHttps: pisahHostPort(alamatSitus, 443).port,
          tls,
          databaseUrl,
          portAdmin: portAdminInt,
          portSitus: portSitusInt,
          portSync: portSyncInt,
          wafMode,
          pakaiTokenLama,
          mauFirewall,
          mauMatikanRdp,
          mauPasangOtomatis,
        });
        console.log(`\n${pratinjau}\n`);
        console.log("Apakah semua pengaturan di atas sudah ingin dijalankan?");
        console.log("  [1] Ya, jalankan semua sekarang");
        console.log("  [2] Ulangi pengaturan dari awal");
        console.log("  [3] Keluar (batal, tidak ada yang diubah)");
        const pilihan =
          (await rl.question("Pilihan [1/2/3] [1]: ")).trim() || "1";

        if (pilihan === "1") {
          disetujui = true;
        } else if (pilihan === "3") {
          console.log(
            "\nDibatalkan. Tidak ada berkas atau pengaturan sistem yang diubah.",
          );
          return;
        } else {
          console.log("\nMengulang pengaturan dari awal...");
        }
      }
    }
  } finally {
    rl.close();
  }

  const alamatAdmin = gabungHostPort(hostAdmin, portAdminHttps);
  const portSitusHttps = pisahHostPort(alamatSitus, 443).port;
  const setupToken =
    isiLama.KOS_SETUP_TOKEN?.trim() || randomBytes(32).toString("base64url");

  const langkah = [];
  let cadanganEnv = "";
  const statusSistem = {
    firewall: "Belum diubah",
    rdp: "Belum diubah",
    jadwal: "Belum diubah",
  };

  // Tulis .env
  try {
    if (existsSync(berkasEnv)) {
      const cap = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      cadanganEnv = path.join(root, `.env.bak-${cap}`);
      copyFileSync(berkasEnv, cadanganEnv);
    }
    const isiEnvBaru = perbaruiIsiEnv(templateDasar, {
      KOS_SITE_ADDRESS: alamatAdmin,
      KOS_PUBLIC_ADDRESS: alamatSitus,
      KOS_TLS: tls,
      KOS_SETUP_TOKEN: setupToken,
      KOS_DATABASE_URL: databaseUrl,
      KOS_DATABASE_AUTH_TOKEN: databaseToken,
      KOS_DATABASE_PROVIDER: databaseProvider,
      KOS_PORT_ADMIN: String(portAdminInt),
      KOS_PORT_SITUS: String(portSitusInt),
      KOS_PORT_SYNC: String(portSyncInt),
      KOS_WAF_MODE: wafMode,
    });
    writeFileSync(berkasEnv, isiEnvBaru, "utf8");

    const cek = susunLingkungan(parseEnvAman(isiEnvBaru), root);
    if (cek.masalah.length > 0) {
      langkah.push({
        nama: "Membuat & memeriksa berkas .env",
        status: "gagal",
        detail: cek.masalah.join(" | "),
      });
    } else {
      langkah.push({
        nama: "Membuat & memeriksa berkas .env",
        status: "berhasil",
        detail: `Port otomatis terpilih: admin=${portAdminInt}, situs=${portSitusInt}, sync=${portSyncInt}.`,
      });
    }
  } catch (galat) {
    langkah.push({
      nama: "Membuat & memeriksa berkas .env",
      status: "gagal",
      detail: galat instanceof Error ? galat.message : String(galat),
    });
  }

  // Windows Defender Firewall
  if (!isAdmin) {
    langkah.push({
      nama: "Mengatur Windows Defender Firewall",
      status: "dilewati",
      detail:
        'Butuh hak Administrator. Klik kanan Siapkan.cmd -> "Run as administrator".',
    });
    statusSistem.firewall = "Dilewati (bukan Administrator)";
  } else if (!mauFirewall) {
    langkah.push({
      nama: "Mengatur Windows Defender Firewall",
      status: "dilewati",
      detail: "Dipilih untuk tidak diubah oleh pengguna.",
    });
    statusSistem.firewall = "Dilewati oleh pengguna";
  } else {
    const portCaddy = [...new Set([portAdminHttps, portSitusHttps])].join(",");
    const psFirewall = `
      $ErrorActionPreference = 'Stop';
      $nama = '${NAMA_ATURAN_FIREWALL}';
      $lama = Get-NetFirewallRule -DisplayName $nama -ErrorAction SilentlyContinue;
      if ($lama) { Remove-NetFirewallRule -DisplayName $nama | Out-Null }
      New-NetFirewallRule -DisplayName $nama -Direction Inbound -Protocol TCP -LocalPort ${portCaddy} -Action Allow -Profile Private | Out-Null;
      Write-Output "TCP ${portCaddy} (Private)"
    `;
    const hasilFw = jalankanPowerShell(psFirewall);
    if (hasilFw.ok) {
      langkah.push({
        nama: "Mengatur Windows Defender Firewall",
        status: "berhasil",
        detail: `Aturan "${NAMA_ATURAN_FIREWALL}" dibuka untuk port ${hasilFw.stdout}. Port internal (3000/3001/8090) tetap tertutup.`,
      });
      statusSistem.firewall = `Aktif: "${NAMA_ATURAN_FIREWALL}" (TCP ${portCaddy}, profil Private)`;
    } else {
      langkah.push({
        nama: "Mengatur Windows Defender Firewall",
        status: "gagal",
        detail: hasilFw.stderr || "Gagal membuat aturan Firewall.",
      });
      statusSistem.firewall = "Gagal diatur (cek manual lewat wf.msc)";
    }
  }

  // Matikan RDP
  if (!isAdmin) {
    langkah.push({
      nama: "Mematikan Remote Desktop (RDP)",
      status: "dilewati",
      detail:
        'Butuh hak Administrator. Klik kanan Siapkan.cmd -> "Run as administrator".',
    });
    statusSistem.rdp = "Dilewati (bukan Administrator)";
  } else if (!mauMatikanRdp) {
    langkah.push({
      nama: "Mematikan Remote Desktop (RDP)",
      status: "dilewati",
      detail: "Dipilih untuk tidak diubah oleh pengguna.",
    });
    statusSistem.rdp = "Dilewati oleh pengguna";
  } else {
    const psRdp = `
      $ErrorActionPreference = 'Stop';
      Set-ItemProperty -Path 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server' -Name 'fDenyTSConnections' -Value 1;
      Disable-NetFirewallRule -DisplayGroup 'Remote Desktop' -ErrorAction SilentlyContinue | Out-Null;
      Write-Output 'RDP dinonaktifkan'
    `;
    const hasilRdp = jalankanPowerShell(psRdp);
    if (hasilRdp.ok) {
      langkah.push({
        nama: "Mematikan Remote Desktop (RDP)",
        status: "berhasil",
        detail: "Koneksi Remote Desktop (port 3389) dimatikan.",
      });
      statusSistem.rdp = "Dimatikan (fDenyTSConnections=1)";
    } else {
      langkah.push({
        nama: "Mematikan Remote Desktop (RDP)",
        status: "gagal",
        detail: hasilRdp.stderr || "Gagal mematikan RDP.",
      });
      statusSistem.rdp =
        "Gagal diubah (cek manual di Settings -> Remote Desktop)";
    }
  }

  // Jadwal auto-start & backup harian (Task Scheduler)
  if (!isAdmin) {
    langkah.push({
      nama: "Menjadwalkan auto-start & backup harian (02.00)",
      status: "dilewati",
      detail:
        "Butuh hak Administrator. Atau jalankan Pasang-otomatis.cmd sebagai Administrator.",
    });
    statusSistem.jadwal = "Dilewati (bukan Administrator)";
  } else if (!mauPasangOtomatis) {
    langkah.push({
      nama: "Menjadwalkan auto-start & backup harian (02.00)",
      status: "dilewati",
      detail:
        "Dipilih untuk tidak dipasang. Anda tetap bisa menjalankan Mulai.cmd & Cadangkan.cmd manual.",
    });
    statusSistem.jadwal = "Tidak dipasang (manual)";
  } else {
    const t1 = spawnSync(
      "schtasks",
      [
        "/Create",
        "/TN",
        "Manajemen Sekolah",
        "/TR",
        `"${path.join(root, "Mulai.cmd")}"`,
        "/SC",
        "ONSTART",
        "/RU",
        "SYSTEM",
        "/RL",
        "HIGHEST",
        "/F",
      ],
      { encoding: "utf8" },
    );
    const t2 = spawnSync(
      "schtasks",
      [
        "/Create",
        "/TN",
        "Manajemen Sekolah - Cadangan",
        "/TR",
        `"${path.join(root, "Cadangkan.cmd")}"`,
        "/SC",
        "DAILY",
        "/ST",
        "02:00",
        "/RU",
        "SYSTEM",
        "/RL",
        "HIGHEST",
        "/F",
      ],
      { encoding: "utf8" },
    );
    if (t1.status === 0 && t2.status === 0) {
      langkah.push({
        nama: "Menjadwalkan auto-start & backup harian (02.00)",
        status: "berhasil",
        detail:
          'Task "Manajemen Sekolah" (saat boot) dan "Manajemen Sekolah - Cadangan" (tiap 02.00) terdaftar.',
      });
      statusSistem.jadwal =
        "Aktif: auto-start saat boot + Cadangkan.cmd harian pukul 02.00";
    } else {
      const pesan = [t1.stderr, t2.stderr].filter(Boolean).join(" | ").trim();
      langkah.push({
        nama: "Menjadwalkan auto-start & backup harian (02.00)",
        status: "gagal",
        detail: pesan || "Gagal mendaftarkan ke Task Scheduler.",
      });
      statusSistem.jadwal =
        "Gagal didaftarkan (coba jalankan Pasang-otomatis.cmd sebagai Admin)";
    }
  }

  const dataLaporan = {
    infoPerangkat,
    berkasEnv,
    cadanganEnv,
    konfig: {
      alamatAdmin,
      alamatSitus,
      tls,
      databaseUrl,
      portAdmin: portAdminInt,
      portSitus: portSitusInt,
      portSync: portSyncInt,
      wafMode,
      setupToken,
    },
    langkah,
    statusSistem,
  };

  console.log(`\n${formatLaporan(dataLaporan, { sertakanRahasia: true })}`);

  const berkasLaporan = path.join(root, "HASIL-SIAPKAN.txt");
  writeFileSync(
    berkasLaporan,
    formatLaporan(dataLaporan, { sertakanRahasia: false }),
    "utf8",
  );
  console.log(`Ringkasan laporan disimpan ke: ${berkasLaporan}`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await utama();
}
