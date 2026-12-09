// Membuat PDF Cover, Program, Manual, dan satu PDF gabungan untuk unggahan DJKI.
// Jalankan: node hak-cipta/buat-pdf.mjs   (butuh Microsoft Edge atau Google Chrome)
// Tangkapan layar: taruh .png/.jpg di hak-cipta/gambar/, nama berkas jadi keterangan
// (mis. "01 Halaman Login.png"), otomatis masuk ke bagian Tampilan Program.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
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

const escape = (s) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const base = `<base href="${pathToFileURL(dir).href}/">`;

function bagianGambar() {
  const folder = join(dir, "gambar");
  if (!existsSync(folder)) return "";
  const berkas = readdirSync(folder)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort();
  if (berkas.length === 0) return "";
  const isi = berkas
    .map((f) => {
      const ket = f
        .replace(/\.[^.]+$/, "")
        .replace(/^\d+[\s_-]*/, "")
        .replace(/_/g, " ");
      return `<figure class="gambar"><img src="gambar/${encodeURIComponent(f)}" alt="${escape(ket)}"><figcaption>${escape(ket)}</figcaption></figure>`;
    })
    .join("\n");
  return `<section class="bab"><h1>Tampilan Program</h1>\n${isi}</section>`;
}

const dokumen = [
  ["1-cover.html", "1-Cover-Manajemen-Sekolah.pdf"],
  ["2-program.html", "2-Program-Manajemen-Sekolah.pdf"],
  ["3-manual.html", "3-Manual-Penggunaan-Manajemen-Sekolah.pdf"],
];

const siap = dokumen.map(([html, pdf]) => {
  let teks = readFileSync(join(dir, html), "utf8").replace(
    "<!--GAMBAR-->",
    bagianGambar(),
  );
  teks = teks.replace("<head>", `<head>\n${base}`);
  return { html, pdf, teks };
});

const isiBody = (t) =>
  t.slice(t.indexOf(">", t.indexOf("<body")) + 1, t.lastIndexOf("</body>"));
const gabungan = siap[0].teks.replace(
  isiBody(siap[0].teks),
  siap
    .map((d, i) =>
      i === 0 ? isiBody(d.teks) : `<div class="bab"></div>${isiBody(d.teks)}`,
    )
    .join("\n"),
);
siap.push({
  html: "gabungan.html",
  pdf: "Contoh-Ciptaan-Manajemen-Sekolah.pdf",
  teks: gabungan,
});

const dokumenTerpisah = [
  ["4-aturan-internal-pdp.html", "4-Aturan-Internal-PDP-Manajemen-Sekolah.pdf"],
  ["5-dokumen-ropa-pdp.html", "5-Dokumen-RoPA-PDP-Manajemen-Sekolah.pdf"],
  [
    "6-sop-permintaan-aph.html",
    "6-SOP-Permintaan-Akses-APH-Manajemen-Sekolah.pdf",
  ],
  [
    "7-pakta-integritas-pse.html",
    "7-Pakta-Integritas-PSE-Manajemen-Sekolah.pdf",
  ],
];
for (const [html, pdf] of dokumenTerpisah) {
  let teks = readFileSync(join(dir, html), "utf8");
  teks = teks.replace("<head>", `<head>\n${base}`);
  siap.push({ html, pdf, teks });
}

const profil = join(tmpdir(), `pdf-hak-cipta-${process.pid}`);
for (const d of siap) {
  const sumber = join(sementara, d.html);
  writeFileSync(sumber, d.teks);
  const tujuan = join(keluar, d.pdf);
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
  const mb = statSync(tujuan).size / 1024 / 1024;
  console.log(
    `${d.pdf}  ${mb.toFixed(2)} MB${mb > 20 ? "  MELEBIHI 20 MB" : ""}`,
  );
}
rmSync(profil, { recursive: true, force: true });
rmSync(sementara, { recursive: true, force: true });
