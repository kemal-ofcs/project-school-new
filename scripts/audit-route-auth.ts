/**
 * Audit penjaga sesi/izin route handler Web (`web-desktop`) dan portal publik
 * (`web-public`), PER HANDLER, bukan per berkas.
 *
 * `audit:route-guard` memastikan asal permintaan; gerbang ini memastikan
 * SIAPA yang memanggil. Pemeriksaan per berkas tidak cukup: satu route bisa
 * mengekspor `POST` yang terjaga dan `PUT` yang tidak, dan berkasnya tetap
 * terlihat "memanggil requireWebPermission".
 *
 * Yang diterima di badan handler:
 *   - `requireWebPermission`, `requireAnyWebPermission`, `requireWebSession`,
 *     `bacaSesiWali` (portal wali);
 *   - fungsi lokal non-ekspor di berkas yang sama yang memanggil salah satunya;
 *   - `aksesPublik("alasan")`: keputusan tertulis bahwa handler ini memang
 *     dibuka tanpa sesi. Alasan kosong ditolak.
 *
 * Handler yang diekspor sebagai `export const POST = …` tidak bisa dibaca
 * pemindai dan membuat gerbang ini gagal, supaya tidak ada jalan pintas yang
 * lolos diam-diam.
 *
 * DILARANG menambahkan daftar pengecualian. Handler yang melanggar diperbaiki.
 */
import path from "node:path";
import { eksporTakTerbaca, kumpulkanRoute } from "./lib/titik-masuk";

const rootDir = path.resolve(import.meta.dir, "..");

function heading(text: string) {
  console.log(`\n${"─".repeat(70)}\n${text}\n${"─".repeat(70)}`);
}

heading("Audit Penjaga Route — setiap handler dijaga sesi/izin atau publik");

const handler = kumpulkanRoute(rootDir);
const pelanggaran: string[] = [];
let publik = 0;

for (const h of handler) {
  const lokasi = `${h.berkas}:${h.baris} ${h.metode}`;
  if (h.publik !== null) {
    if (h.publik.trim().length < 3) {
      pelanggaran.push(`${lokasi} — alasan aksesPublik kosong`);
    } else if (h.penjaga.length > 0) {
      pelanggaran.push(
        `${lokasi} — aksesPublik bersama ${h.penjaga.join(", ")}; pilih salah satu`,
      );
    } else publik++;
    continue;
  }
  if (h.penjaga.length === 0) pelanggaran.push(`${lokasi} — tanpa penjaga`);
}
for (const berkas of eksporTakTerbaca(rootDir)) {
  pelanggaran.push(
    `${berkas} — handler diekspor sebagai konstanta; tulis sebagai \`export async function\``,
  );
}

console.log(`  Handler          : ${handler.length}`);
console.log(
  `  Dijaga           : ${handler.length - publik - pelanggaran.length}`,
);
console.log(`  Publik (bertanda): ${publik}`);
console.log(`  Melanggar        : ${pelanggaran.length}`);

if (handler.length === 0) {
  console.error(
    "\n❌ Nol handler terbaca: pemindai rusak, bukan kodenya bersih.\n",
  );
  process.exit(1);
}

if (pelanggaran.length > 0) {
  heading("Pelanggaran");
  for (const baris of pelanggaran) console.log(`  ❌ ${baris}`);
  console.error(
    `\n❌ ${pelanggaran.length} handler tanpa penjaga yang jelas.\n` +
      "   Panggil `requireWebPermission`/`requireWebSession` di handler, atau\n" +
      '   `aksesPublik("alasan")` bila handler ini memang dibuka tanpa sesi.\n',
  );
  process.exit(1);
}
console.log("\n🎉 Setiap handler dijaga atau dinyatakan publik.\n");
