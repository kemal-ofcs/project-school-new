// Membuat PDF Company Profile Kemal Office Studio dari company-profile.html.
// Jalankan: node company-profile/buat-pdf.mjs   (butuh Microsoft Edge atau Google Chrome)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const keluar = join(dir, "pdf");
const sementara = join(dir, ".build");
mkdirSync(keluar, { recursive: true });
mkdirSync(sementara, { recursive: true });

const browser = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find(existsSync);
if (!browser) throw new Error("Edge atau Chrome tidak ditemukan.");

const base = `<base href="${pathToFileURL(dir).href}/">`;
const teks = readFileSync(join(dir, "company-profile.html"), "utf8").replace(
  "<head>",
  `<head>\n${base}`,
);
const sumber = join(sementara, "company-profile.html");
writeFileSync(sumber, teks);

const tujuan = join(keluar, "Company-Profile-Kemal-Office-Studio.pdf");
const profil = join(tmpdir(), `pdf-company-profile-${process.pid}`);
execFileSync(
  browser,
  [
    "--headless=new",
    "--disable-gpu",
    `--user-data-dir=${profil}`,
    "--no-pdf-header-footer",
    "--allow-file-access-from-files",
    `--print-to-pdf=${tujuan}`,
    pathToFileURL(sumber).href,
  ],
  { stdio: "ignore" },
);
rmSync(profil, { recursive: true, force: true });
rmSync(sementara, { recursive: true, force: true });

const mb = statSync(tujuan).size / 1024 / 1024;
console.log(`${tujuan}  ${mb.toFixed(2)} MB`);
