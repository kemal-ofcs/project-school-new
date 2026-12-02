/**
 * Inventaris titik masuk untuk program audit keamanan
 * (`prd-audit-keamanan.md`, Fase 0). Menulis
 * `prd-audit-keamanan/inventaris.md`; jangan disunting tangan, jalankan ulang
 * skrip ini.
 *
 *   bun scripts/inventaris-keamanan.ts
 *
 * Isinya: jumlah, command dan route publik beserta alasannya, paritas izin
 * per fungsi gateway (command Tauri ↔ route Web), lalu tabel lengkap.
 */
import fs from "node:fs";
import path from "node:path";
import {
  type CommandRust,
  type HandlerRoute,
  kumpulkanCommandRust,
  kumpulkanGateway,
  kumpulkanRoute,
} from "./lib/titik-masuk";

const rootDir = path.resolve(import.meta.dir, "..");
const keluaran = path.join(rootDir, "prd-audit-keamanan", "inventaris.md");

const command = kumpulkanCommandRust(rootDir).filter((c) => c.terdaftar);
const handler = kumpulkanRoute(rootDir);
const gateway = kumpulkanGateway(rootDir);

const desktop = command.filter((c) => c.crate === "desktop");
const mobile = command.filter((c) => c.crate === "mobile");
const namaDesktop = new Set(desktop.map((c) => c.nama));
const khususMobile = mobile.filter((c) => !namaDesktop.has(c.nama));

const sel = (teks: string) => teks.replace(/\|/g, "\\|") || "—";
const izinTeks = (izin: string[]) => sel(izin.join(", "));
const tautan = (berkas: string, baris: number) =>
  `[${berkas.split("/").pop()}:${baris}](../${berkas}#L${baris})`;
const penjagaTeks = (x: CommandRust | HandlerRoute) =>
  x.publik !== null ? `publik: ${sel(x.publik)}` : sel(x.penjaga.join(", "));

// Paritas izin per fungsi gateway.
const commandPerNama = new Map(desktop.map((c) => [c.nama, c]));
const mobilePerNama = new Map(mobile.map((c) => [c.nama, c]));
const handlerPerKunci = new Map(
  handler.map((h) => [`${h.metode} ${h.url}`, h]),
);
// Izin kanonik dapat bersegmen dua atau tiga (`hr.request.view`, `hr.warning.sp3`).
const konstanta = (izin: string) => !/^[a-z_]+(?:\.[a-z0-9_]+)+$/.test(izin);

interface BarisParitas {
  fungsi: string;
  berkas: string;
  command: string;
  route: string;
  izinRust: string[];
  izinTs: string[];
  status: string;
}
const paritas: BarisParitas[] = [];
for (const g of gateway) {
  if (g.command.length === 0 || g.route.length === 0) continue;
  // `desktop_sync_now` dipanggil SESUDAH mutasi untuk mendorong outbox; ia
  // bukan padanan route-nya dan izinnya hanya mengaburkan perbandingan.
  // Gateway yang bercabang `mobile_*` + `desktop_*` (mis. `wa-notification.ts`)
  // tetap dipetakan keduanya lewat `mobilePerNama` agar paritasnya ikut dicek.
  const cmd = g.command
    .filter((n) => n !== "desktop_sync_now")
    .map((n) => commandPerNama.get(n) ?? mobilePerNama.get(n));
  const rte = g.route.map((k) => handlerPerKunci.get(k));
  const izinRust = [...new Set(cmd.flatMap((c) => c?.izin ?? []))].sort();
  const izinTs = [...new Set(rte.flatMap((h) => h?.izin ?? []))].sort();
  const rustSuperadmin = cmd.some((c) => c?.khususSuperadmin);
  const tsSuperadmin = rte.some((h) => h?.khususSuperadmin);
  let status: string;
  if (cmd.some((c) => !c) || rte.some((h) => !h)) status = "tak terpetakan";
  else if (
    cmd.some((c) => c?.publik !== null) !== rte.some((h) => h?.publik !== null)
  )
    status = "BEDA publik";
  else if ([...izinRust, ...izinTs].some(konstanta))
    status = "konstanta, cek manual";
  else if (izinRust.join() !== izinTs.join()) status = "BEDA";
  else if (rustSuperadmin !== tsSuperadmin)
    status = rustSuperadmin
      ? "BEDA superadmin (Rust)"
      : "BEDA superadmin (Web)";
  else status = "sama";
  paritas.push({
    fungsi: g.fungsi,
    berkas: g.berkas,
    command: g.command.join(", "),
    route: g.route.join(", "),
    izinRust,
    izinTs,
    status,
  });
}
const hitung = (s: string) => paritas.filter((p) => p.status === s).length;
const hitungBedaSuperadmin = () =>
  paritas.filter((p) => p.status.startsWith("BEDA superadmin")).length;

// Tulis berkas inventaris.
const baris: string[] = [];
const tulis = (...teks: string[]) => baris.push(...teks);

tulis(
  "# Inventaris titik masuk",
  "",
  "Dihasilkan `bun scripts/inventaris-keamanan.ts`. Jangan disunting tangan.",
  "Induk: `../prd-audit-keamanan.md` Fase 0.",
  "",
  "## Ringkasan",
  "",
  "| Titik masuk | Jumlah | Publik |",
  "|---|---|---|",
  `| Command Desktop terdaftar | ${desktop.length} | ${desktop.filter((c) => c.publik !== null).length} |`,
  `| Command Mobile terdaftar | ${mobile.length} | ${mobile.filter((c) => c.publik !== null).length} |`,
  `| … di antaranya khusus Mobile | ${khususMobile.length} | ${khususMobile.filter((c) => c.publik !== null).length} |`,
  `| Handler route \`web-desktop\` | ${handler.filter((h) => h.situs === "web-desktop").length} | ${handler.filter((h) => h.situs === "web-desktop" && h.publik !== null).length} |`,
  `| Handler route \`web-public\` | ${handler.filter((h) => h.situs === "web-public").length} | ${handler.filter((h) => h.situs === "web-public" && h.publik !== null).length} |`,
  `| Fungsi gateway command ↔ route | ${paritas.length} | — |`,
  "",
  `Paritas izin: ${hitung("sama")} sama, ${hitung("BEDA")} BEDA, ${hitungBedaSuperadmin()} BEDA superadmin, ${hitung("BEDA publik")} BEDA publik, ` +
    `${hitung("konstanta, cek manual")} konstanta, ${hitung("tak terpetakan")} tak terpetakan.`,
  "",
  "## Command publik (Desktop; Mobile menyalinnya)",
  "",
  "| Command | Lokasi | Alasan |",
  "|---|---|---|",
  ...desktop
    .filter((c) => c.publik !== null)
    .map(
      (c) =>
        `| \`${c.nama}\` | ${tautan(c.berkas, c.baris)} | ${sel(c.publik ?? "")} |`,
    ),
  "",
  "## Handler publik",
  "",
  "| Situs | Metode | URL | Asal dicek | Batas laju | Alasan |",
  "|---|---|---|---|---|---|",
  ...handler
    .filter((h) => h.publik !== null)
    .map(
      (h) =>
        `| ${h.situs} | ${h.metode} | [${h.url}](../${h.berkas}#L${h.baris}) | ${h.asal ? "ya" : "**tidak**"} | ${h.batasLaju ? "ya" : "tidak"} | ${sel(h.publik ?? "")} |`,
    ),
  "",
  "## Paritas izin yang perlu dilihat (Fase 3)",
  "",
  "Hanya baris yang bukan `sama`. `BEDA` adalah KANDIDAT, bukan temuan: satu handler",
  "yang melayani beberapa aksi (dibedakan isi body) menggabungkan semua izinnya, sehingga",
  "satu aksi terlihat menuntut izin aksi lain. `tak terpetakan` biasanya URL dengan segmen",
  "dinamis. `—` di Izin Rust berarti hanya `require_session` (atau publik).",
  "",
  "| Gateway | Command | Route | Izin Rust | Izin TS | Status |",
  "|---|---|---|---|---|---|",
  ...paritas
    .filter((p) => p.status !== "sama")
    .map(
      (p) =>
        `| \`${p.fungsi}\` (${p.berkas.split("/").pop()}) | ${sel(p.command)} | ${sel(p.route)} | ${izinTeks(p.izinRust)} | ${izinTeks(p.izinTs)} | ${p.status} |`,
    ),
  "",
  "## Command khusus Mobile",
  "",
  "| Command | Lokasi | Penjaga | Izin |",
  "|---|---|---|---|",
  ...khususMobile.map(
    (c) =>
      `| \`${c.nama}\` | ${tautan(c.berkas, c.baris)} | ${penjagaTeks(c)} | ${izinTeks(c.izin)} |`,
  ),
  "",
  "## Semua command Desktop",
  "",
  "| Command | Lokasi | Penjaga | Izin |",
  "|---|---|---|---|",
  ...desktop
    .sort((a, b) => a.nama.localeCompare(b.nama))
    .map(
      (c) =>
        `| \`${c.nama}\` | ${tautan(c.berkas, c.baris)} | ${penjagaTeks(c)} | ${izinTeks(c.izin)} |`,
    ),
  "",
  "## Semua handler route",
  "",
  "| Situs | Metode | URL | Penjaga | Izin | Asal | Batas laju |",
  "|---|---|---|---|---|---|---|",
  ...handler
    .sort((a, b) =>
      `${a.url} ${a.metode}`.localeCompare(`${b.url} ${b.metode}`),
    )
    .map(
      (h) =>
        `| ${h.situs} | ${h.metode} | [${h.url}](../${h.berkas}#L${h.baris}) | ${penjagaTeks(h)} | ${izinTeks(h.izin)} | ${h.asal ? "ya" : "**tidak**"} | ${h.batasLaju ? "ya" : "—"} |`,
    ),
  "",
);

fs.mkdirSync(path.dirname(keluaran), { recursive: true });
fs.writeFileSync(keluaran, baris.join("\n"));
console.log(
  `Inventaris ditulis: ${path.relative(rootDir, keluaran)} — ` +
    `${desktop.length} command Desktop, ${mobile.length} Mobile, ${handler.length} handler, ` +
    `paritas ${hitung("sama")} sama / ${hitung("BEDA")} BEDA / ${hitungBedaSuperadmin()} BEDA superadmin / ${hitung("BEDA publik")} BEDA publik / ` +
    `${hitung("konstanta, cek manual")} konstanta / ${hitung("tak terpetakan")} tak terpetakan`,
);
