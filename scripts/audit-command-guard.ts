/**
 * Audit penjaga command Tauri: setiap `#[tauri::command]` di Desktop dan
 * Mobile memanggil gerbang sesi/izin, atau menyatakan dirinya publik.
 *
 * Arsitekturnya 2-tier: command Rust adalah satu-satunya pagar antara UI dan
 * database, jadi command yang lupa memanggil `require_*` terbuka bagi siapa
 * pun yang bisa menjalankan JavaScript di WebView, termasuk sebelum login.
 * `audit:route-guard` hanya memeriksa asal permintaan route Web dan tidak
 * pernah melihat command Tauri.
 *
 * Yang diterima di badan command:
 *   - `require_session`, `require_permission`, `require_any_permission`;
 *   - helper DI BERKAS YANG SAMA yang memanggil salah satunya (mis.
 *     `izin_lapor`, `require_telegram_admin`), dicari sampai titik tetap;
 *   - `akses_publik("alasan")`: keputusan tertulis bahwa command ini memang
 *     dipanggil tanpa sesi (layar login, provisioning, lupa password,
 *     lisensi). Alasan kosong ditolak.
 *
 * Batas yang disadari: panggilan di dalam cabang `if` tetap dihitung, dan
 * helper di modul lain yang menjaga dirinya sendiri tidak dihitung. Bila
 * command baru gagal karena yang kedua, panggil gerbangnya di command itu.
 *
 * DILARANG menambahkan daftar pengecualian. Command yang melanggar diperbaiki
 * atau diberi `akses_publik` dengan alasan yang bisa dipertanggungjawabkan.
 */
import path from "node:path";
import { kumpulkanCommandRust } from "./lib/titik-masuk";

const rootDir = path.resolve(import.meta.dir, "..");

function heading(text: string) {
  console.log(`\n${"─".repeat(70)}\n${text}\n${"─".repeat(70)}`);
}

heading("Audit Penjaga Command — setiap command Tauri dijaga atau publik");

const semua = kumpulkanCommandRust(rootDir);
const terdaftar = semua.filter((c) => c.terdaftar);
const pelanggaran: string[] = [];
let publik = 0;

for (const c of terdaftar) {
  const lokasi = `${c.berkas}:${c.baris} ${c.nama}`;
  if (c.publik !== null) {
    if (c.publik.trim().length < 3) {
      pelanggaran.push(`${lokasi} — alasan akses_publik kosong`);
    } else if (c.penjaga.length > 0) {
      pelanggaran.push(
        `${lokasi} — akses_publik bersama ${c.penjaga.join(", ")}; pilih salah satu`,
      );
    } else publik++;
    continue;
  }
  if (c.penjaga.length === 0) pelanggaran.push(`${lokasi} — tanpa penjaga`);
}

console.log(`  Command terdaftar : ${terdaftar.length}`);
console.log(
  `  Dijaga            : ${terdaftar.length - publik - pelanggaran.length}`,
);
console.log(`  Publik (bertanda) : ${publik}`);
console.log(`  Melanggar         : ${pelanggaran.length}`);

if (terdaftar.length === 0) {
  console.error(
    "\n❌ Nol command terbaca: pemindai rusak, bukan kodenya bersih.\n",
  );
  process.exit(1);
}

if (pelanggaran.length > 0) {
  heading("Pelanggaran");
  for (const baris of pelanggaran) console.log(`  ❌ ${baris}`);
  console.error(
    `\n❌ ${pelanggaran.length} command tanpa penjaga yang jelas.\n` +
      "   Panggil `require_session`/`require_permission` di badan command, atau\n" +
      '   `akses_publik("alasan")` bila command ini memang dipakai sebelum login.\n',
  );
  process.exit(1);
}
console.log("\n🎉 Setiap command Tauri dijaga atau dinyatakan publik.\n");
