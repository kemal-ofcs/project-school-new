/**
 * Pemindai titik masuk bersama: command Tauri (Rust), route handler (Next.js),
 * dan pemetaan gateway. Dipakai `audit-command-guard.ts`, `audit-route-auth.ts`,
 * dan `inventaris-keamanan.ts`; satu salinan supaya ketiganya melihat hal yang
 * sama.
 *
 * Badan fungsi dicari dengan pencocokan kurung pada sumber yang sudah
 * DITOPENG: isi komentar dan literal diganti spasi dengan posisi dan baris
 * tetap. Tanpa itu, `{}` di dalam `format!("… {kolom} …")` atau template SQL
 * menggeser pasangan kurung dan badan fungsi terbaca salah.
 */
import fs from "node:fs";
import path from "node:path";

// Penopeng komentar dan string.

function kosongkan(teks: string): string {
  return teks.replace(/[^\n]/g, " ");
}

/** Topeng sumber Rust: komentar, string, raw string, dan literal char. */
export function topengRust(sumber: string): string {
  let hasil = "";
  const n = sumber.length;
  let i = 0;
  while (i < n) {
    const c = sumber[i];
    if (c === "/" && sumber[i + 1] === "/") {
      let j = i;
      while (j < n && sumber[j] !== "\n") j++;
      hasil += kosongkan(sumber.slice(i, j));
      i = j;
      continue;
    }
    if (c === "/" && sumber[i + 1] === "*") {
      let dalam = 1;
      let j = i + 2;
      while (j < n && dalam > 0) {
        if (sumber[j] === "/" && sumber[j + 1] === "*") {
          dalam++;
          j += 2;
        } else if (sumber[j] === "*" && sumber[j + 1] === "/") {
          dalam--;
          j += 2;
        } else j++;
      }
      hasil += kosongkan(sumber.slice(i, j));
      i = j;
      continue;
    }
    if (c === "r" && !/[A-Za-z0-9_]/.test(sumber[i - 1] ?? "")) {
      let j = i + 1;
      let pagar = 0;
      while (sumber[j] === "#") {
        pagar++;
        j++;
      }
      if (sumber[j] === '"') {
        const tutup = `"${"#".repeat(pagar)}`;
        const akhir = sumber.indexOf(tutup, j + 1);
        if (akhir !== -1) {
          const ujung = akhir + tutup.length;
          hasil += `r${" ".repeat(pagar)}"${kosongkan(sumber.slice(j + 1, akhir))}"${" ".repeat(pagar)}`;
          i = ujung;
          continue;
        }
      }
    }
    if (c === "'") {
      if (sumber[i + 1] === "\\") {
        let j = i + 2;
        while (j < n && sumber[j] !== "'") j++;
        hasil += kosongkan(sumber.slice(i, j + 1));
        i = j + 1;
        continue;
      }
      if (sumber[i + 2] === "'") {
        hasil += "   ";
        i += 3;
        continue;
      }
    }
    if (c === '"') {
      let j = i + 1;
      while (j < n) {
        if (sumber[j] === "\\") {
          j += 2;
          continue;
        }
        if (sumber[j] === '"') break;
        j++;
      }
      hasil += `"${kosongkan(sumber.slice(i + 1, j))}"`;
      i = j + 1;
      continue;
    }
    hasil += c;
    i++;
  }
  return hasil;
}

/** Topeng sumber TypeScript: komentar, string, dan template literal. */
export function topengTs(sumber: string): string {
  let hasil = "";
  const n = sumber.length;
  let i = 0;
  while (i < n) {
    const c = sumber[i];
    if (c === "/" && sumber[i + 1] === "/") {
      let j = i;
      while (j < n && sumber[j] !== "\n") j++;
      hasil += kosongkan(sumber.slice(i, j));
      i = j;
      continue;
    }
    if (c === "/" && sumber[i + 1] === "*") {
      const akhir = sumber.indexOf("*/", i + 2);
      const j = akhir === -1 ? n : akhir + 2;
      hasil += kosongkan(sumber.slice(i, j));
      i = j;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n) {
        if (sumber[j] === "\\") {
          j += 2;
          continue;
        }
        if (sumber[j] === c) break;
        j++;
      }
      hasil += `${c}${kosongkan(sumber.slice(i + 1, j))}${c}`;
      i = j + 1;
      continue;
    }
    hasil += c;
    i++;
  }
  return hasil;
}

/** Indeks kurung tutup pasangan `{` di `buka` (pada sumber bertopeng). */
function pasanganKurung(topeng: string, buka: number): number {
  let dalam = 0;
  for (let i = buka; i < topeng.length; i++) {
    if (topeng[i] === "{") dalam++;
    else if (topeng[i] === "}") {
      dalam--;
      if (dalam === 0) return i;
    }
  }
  return topeng.length - 1;
}

function nomorBaris(sumber: string, indeks: number): number {
  let baris = 1;
  for (let i = 0; i < indeks; i++) if (sumber[i] === "\n") baris++;
  return baris;
}

function telusuri(dir: string, cocok: (nama: string) => boolean): string[] {
  const hasil: string[] = [];
  if (!fs.existsSync(dir)) return hasil;
  for (const entri of fs.readdirSync(dir, { withFileTypes: true })) {
    const penuh = path.join(dir, entri.name);
    if (entri.isDirectory()) {
      if (["target", "gen", "node_modules"].includes(entri.name)) continue;
      hasil.push(...telusuri(penuh, cocok));
    } else if (cocok(entri.name)) hasil.push(penuh);
  }
  return hasil;
}

export function relatif(root: string, berkas: string): string {
  return path.relative(root, berkas).split(path.sep).join("/");
}

/** Semua literal string di potongan sumber asli (cukup untuk nama izin). */
function literalString(teks: string): string[] {
  return [...teks.matchAll(/"([^"\\]*)"/g)].map((m) => m[1] ?? "");
}

// Pemindai command Rust.

/** Gerbang izin dasar di `commands.rs`. Semua command melewati salah satunya. */
export const PENJAGA_RUST_DASAR = [
  "require_session",
  "require_permission",
  "require_any_permission",
];
export const PENANDA_PUBLIK_RUST = "akses_publik";

interface FungsiRust {
  nama: string;
  indeks: number;
  badanAsli: string;
  badanTopeng: string;
}

function fungsiRust(sumber: string, topeng: string): FungsiRust[] {
  const hasil: FungsiRust[] = [];
  const pola = /\bfn\s+([a-z_][a-z0-9_]*)\s*(?:<[^{;]*?>)?\s*\(/g;
  for (const m of topeng.matchAll(pola)) {
    const mulai = m.index ?? 0;
    // Badan = kurung `{` pertama sesudah tanda tangan. Tanda tangan bisa
    // memuat `{` hanya di posisi yang tidak dipakai repo ini, dan `;` lebih
    // dulu berarti deklarasi tanpa badan (trait).
    let j = mulai + m[0].length;
    while (j < topeng.length && topeng[j] !== "{" && topeng[j] !== ";") j++;
    if (topeng[j] !== "{") continue;
    const akhir = pasanganKurung(topeng, j);
    hasil.push({
      nama: m[1] ?? "",
      indeks: mulai,
      badanAsli: sumber.slice(j, akhir + 1),
      badanTopeng: topeng.slice(j, akhir + 1),
    });
  }
  return hasil;
}

function memanggil(badanTopeng: string, nama: string): boolean {
  return new RegExp(`\\b${nama}\\s*\\(`).test(badanTopeng);
}

export interface CommandRust {
  crate: "desktop" | "mobile";
  berkas: string;
  baris: number;
  nama: string;
  /** Nama penjaga yang dipanggil langsung atau lewat helper berkas yang sama. */
  penjaga: string[];
  /** Alasan di `akses_publik("…")`, bila ada. */
  publik: string | null;
  /** Izin yang diminta: literal string, atau ungkapan aslinya bila konstanta. */
  izin: string[];
  /** `true` bila command atau helper penjaganya menolak seluruh non-Superadmin. */
  khususSuperadmin: boolean;
  terdaftar: boolean;
}

/**
 * Apakah badan fungsi Rust menolak SELURUH non-Superadmin (bukan sekadar
 * memeriksa apakah targetnya Superadmin seperti reset 2FA).
 */
function rustKhususSuperadmin(badanTopeng: string): boolean {
  if (
    /\b(wajib_superadmin|tolak_bukan_superadmin|tolak_pemulihan_bukan_superadmin)\s*\(/.test(
      badanTopeng,
    )
  ) {
    return true;
  }
  return /\bif\s+!\s*[a-z_][a-z0-9_]*\.is_superadmin\s*\{\s*return\s+Err\s*\(/.test(
    badanTopeng,
  );
}

function izinRust(badanAsli: string): string[] {
  const hasil: string[] = [];
  const pola =
    /require_(?:any_)?permission\s*\(\s*&?\s*[a-z_]+\s*,\s*([\s\S]*?)\)\s*[?;.]/g;
  for (const m of badanAsli.matchAll(pola)) {
    const arg = (m[1] ?? "").trim();
    const literal = literalString(arg);
    hasil.push(...(literal.length > 0 ? literal : [arg]));
  }
  return [...new Set(hasil)];
}

function handlerTerdaftar(libRs: string): Set<string> {
  const sumber = fs.existsSync(libRs) ? fs.readFileSync(libRs, "utf8") : "";
  const blok = sumber.match(/generate_handler!\s*\[([\s\S]*?)\]/)?.[1] ?? "";
  return new Set(
    [...blok.matchAll(/([a-z_][a-z0-9_]*)\s*,?\s*$/gm)].map((m) => m[1] ?? ""),
  );
}

export function kumpulkanCommandRust(rootRepo: string): CommandRust[] {
  const hasil: CommandRust[] = [];
  const crates = [
    { crate: "desktop" as const, dir: "web-desktop/src-tauri/src" },
    { crate: "mobile" as const, dir: "mobile/src-tauri/src" },
  ];
  for (const { crate, dir } of crates) {
    const akar = path.join(rootRepo, dir);
    const terdaftar = handlerTerdaftar(path.join(akar, "lib.rs"));
    for (const berkas of telusuri(akar, (n) => n.endsWith(".rs"))) {
      const sumber = fs.readFileSync(berkas, "utf8");
      if (!sumber.includes("#[tauri::command")) continue;
      const topeng = topengRust(sumber);
      const fungsi = fungsiRust(sumber, topeng);

      // Helper di berkas yang sama yang memanggil penjaga ikut dihitung
      // penjaga (mis. `izin_lapor`, `require_telegram_admin`). Titik tetap,
      // karena helper bisa memanggil helper.
      const penjaga = new Set(PENJAGA_RUST_DASAR);
      let berubah = true;
      while (berubah) {
        berubah = false;
        for (const f of fungsi) {
          if (penjaga.has(f.nama)) continue;
          if ([...penjaga].some((p) => memanggil(f.badanTopeng, p))) {
            penjaga.add(f.nama);
            berubah = true;
          }
        }
      }

      for (const m of topeng.matchAll(/#\[tauri::command[^\]]*\]/g)) {
        const posisi = m.index ?? 0;
        const f = fungsi.find((x) => x.indeks > posisi);
        if (!f) continue;
        const dipanggil = [...penjaga].filter((p) =>
          memanggil(f.badanTopeng, p),
        );
        const publik = memanggil(f.badanTopeng, PENANDA_PUBLIK_RUST)
          ? (f.badanAsli.match(/akses_publik\s*\(\s*"([^"]*)"/)?.[1] ?? "")
          : null;
        const rantai = [f, ...fungsi.filter((h) => dipanggil.includes(h.nama))];
        hasil.push({
          crate,
          berkas: relatif(rootRepo, berkas),
          baris: nomorBaris(sumber, f.indeks),
          nama: f.nama,
          penjaga: dipanggil,
          publik,
          // Izin yang diminta helper lokal (`izin_lapor`) ikut dicatat.
          izin: [...new Set(rantai.flatMap((x) => izinRust(x.badanAsli)))],
          khususSuperadmin: rantai.some((x) =>
            rustKhususSuperadmin(x.badanTopeng),
          ),
          terdaftar: terdaftar.has(f.nama),
        });
      }
    }
  }
  return hasil;
}

// Pemindai route Next.js.

export const PENJAGA_WEB_DASAR = [
  "requireWebPermission",
  "requireAnyWebPermission",
  "requireWebSession",
  "bacaSesiWali",
  "bacaSesiGuru",
  "bacaSesiSiswa",
];
export const PENANDA_PUBLIK_TS = "aksesPublik";

export interface HandlerRoute {
  situs: "web-desktop" | "web-public";
  berkas: string;
  baris: number;
  /** `/api/...` dari letak berkas. */
  url: string;
  metode: string;
  penjaga: string[];
  publik: string | null;
  izin: string[];
  /** `true` bila handler atau helper lokalnya memanggil `requireWebPermission(..., true)`. */
  khususSuperadmin: boolean;
  asal: boolean;
  batasLaju: boolean;
}

interface FungsiTs {
  nama: string;
  indeks: number;
  ekspor: boolean;
  badanAsli: string;
  badanTopeng: string;
}

/**
 * Lompati anotasi tipe kembalian `: ReturnType` sesudah `)` parameter sampai `{`
 * pembuka badan fungsi. Tanpa ini, tipe objek sebaris seperti
 * `Promise<{ id: string }>` menghentikan pencarian di `{` miliknya sehingga
 * badan fungsi tidak pernah terbaca.
 */
function awalBadanFungsiTs(topeng: string, mulaiParamTutup: number): number {
  let j = mulaiParamTutup;
  while (j < topeng.length && /\s/.test(topeng[j] ?? "")) j++;
  if (topeng[j] !== ":") {
    while (j < topeng.length && topeng[j] !== "{" && topeng[j] !== ";") j++;
    return j;
  }
  j++;
  let sudut = 0;
  let kurung = 0;
  let kurawal = 0;
  let siku = 0;
  while (j < topeng.length) {
    const c = topeng[j];
    if (c === "<") sudut++;
    else if (c === ">" && sudut > 0) sudut--;
    else if (c === "(") kurung++;
    else if (c === ")" && kurung > 0) kurung--;
    else if (c === "[") siku++;
    else if (c === "]" && siku > 0) siku--;
    else if (c === "{") {
      if (sudut === 0 && kurung === 0 && kurawal === 0 && siku === 0) {
        const sebelum = topeng.slice(mulaiParamTutup, j).trimEnd();
        const akhir = sebelum[sebelum.length - 1];
        if (
          akhir !== ":" &&
          akhir !== "|" &&
          akhir !== "&" &&
          !sebelum.endsWith("=>")
        ) {
          return j;
        }
      }
      kurawal++;
    } else if (c === "}" && kurawal > 0) kurawal--;
    else if (
      c === ";" &&
      sudut === 0 &&
      kurung === 0 &&
      kurawal === 0 &&
      siku === 0
    ) {
      return j;
    }
    j++;
  }
  return j;
}

function fungsiTs(sumber: string, topeng: string): FungsiTs[] {
  const hasil: FungsiTs[] = [];
  const pola =
    /(export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^(]*>)?\s*\(/g;
  for (const m of topeng.matchAll(pola)) {
    const mulai = m.index ?? 0;
    // Lewati daftar parameter dengan menghitung kurung biasa, lalu lewati return type.
    let j = mulai + m[0].length;
    let dalam = 1;
    while (j < topeng.length && dalam > 0) {
      if (topeng[j] === "(") dalam++;
      else if (topeng[j] === ")") dalam--;
      j++;
    }
    j = awalBadanFungsiTs(topeng, j);
    if (topeng[j] !== "{") continue;
    const akhir = pasanganKurung(topeng, j);
    hasil.push({
      nama: m[2] ?? "",
      indeks: mulai,
      ekspor: Boolean(m[1]),
      badanAsli: sumber.slice(j, akhir + 1),
      badanTopeng: topeng.slice(j, akhir + 1),
    });
  }
  return hasil;
}

function tsKhususSuperadmin(badanAsli: string): boolean {
  if (
    /requireWebPermission\s*\(\s*\w+\s*,\s*(?:"[^"]*"|[\w.]+)\s*,\s*true\s*,?\s*\)/.test(
      badanAsli,
    )
  ) {
    return true;
  }
  return /\bif\s*\(\s*!\s*[a-zA-Z_$][\w$]*\.isSuperadmin\s*\)\s*\{\s*throw\s+new\s+AuthorizationError\s*\(/.test(
    badanAsli,
  );
}

function izinTs(badanAsli: string): string[] {
  const hasil: string[] = [];
  const pola =
    /require(?:Any)?WebPermission\s*\(\s*\w+\s*,\s*(\[[^\]]*\]|"[^"]*"|[\w.]+)/g;
  for (const m of badanAsli.matchAll(pola)) {
    const arg = m[1] ?? "";
    const literal = literalString(arg);
    hasil.push(...(literal.length > 0 ? literal : [arg]));
  }
  return [...new Set(hasil)];
}

const METODE_HTTP = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export function kumpulkanRoute(rootRepo: string): HandlerRoute[] {
  const hasil: HandlerRoute[] = [];
  const situs = [
    { situs: "web-desktop" as const, dir: "web-desktop/src/app/api" },
    { situs: "web-public" as const, dir: "web-public/src/app/api" },
  ];
  for (const { situs: nama, dir } of situs) {
    const akar = path.join(rootRepo, dir);
    for (const berkas of telusuri(akar, (n) => n === "route.ts")) {
      const sumber = fs.readFileSync(berkas, "utf8");
      const topeng = topengTs(sumber);
      const fungsi = fungsiTs(sumber, topeng);
      const penjaga = new Set(PENJAGA_WEB_DASAR);
      let berubah = true;
      while (berubah) {
        berubah = false;
        for (const f of fungsi) {
          if (f.ekspor || penjaga.has(f.nama)) continue;
          if ([...penjaga].some((p) => memanggil(f.badanTopeng, p))) {
            penjaga.add(f.nama);
            berubah = true;
          }
        }
      }
      const url = `/api/${relatif(akar, path.dirname(berkas))}`;
      for (const f of fungsi) {
        if (!f.ekspor || !METODE_HTTP.includes(f.nama)) continue;
        const publik = memanggil(f.badanTopeng, PENANDA_PUBLIK_TS)
          ? (f.badanAsli.match(/aksesPublik\s*\(\s*["'`]([^"'`]*)/)?.[1] ?? "")
          : null;
        const dipanggil = [...penjaga].filter((p) =>
          memanggil(f.badanTopeng, p),
        );
        const rantai = [
          f,
          ...fungsi.filter((h) => !h.ekspor && dipanggil.includes(h.nama)),
        ];
        hasil.push({
          situs: nama,
          berkas: relatif(rootRepo, berkas),
          baris: nomorBaris(sumber, f.indeks),
          url,
          metode: f.nama,
          penjaga: dipanggil,
          publik,
          // Izin yang diminta helper lokal (`prepare`) ikut dicatat.
          izin: [...new Set(rantai.flatMap((x) => izinTs(x.badanAsli)))],
          khususSuperadmin: rantai.some((x) => tsKhususSuperadmin(x.badanAsli)),
          asal: /\b(assert|is)SameOriginMutation\s*\(/.test(f.badanTopeng),
          batasLaju: /\b\w*(RateLimit|LoginAttempt|Percobaan)\w*\s*\(/.test(
            f.badanTopeng,
          ),
        });
      }
    }
  }
  return hasil;
}

/** Handler yang diekspor lewat `export const POST = …` tidak terbaca pemindai ini. */
export function eksporTakTerbaca(rootRepo: string): string[] {
  const hasil: string[] = [];
  for (const dir of ["web-desktop/src/app/api", "web-public/src/app/api"]) {
    for (const berkas of telusuri(
      path.join(rootRepo, dir),
      (n) => n === "route.ts",
    )) {
      const sumber = fs.readFileSync(berkas, "utf8");
      if (/export\s+(const|let)\s+(GET|POST|PUT|PATCH|DELETE)\b/.test(sumber)) {
        hasil.push(relatif(rootRepo, berkas));
      }
      if (/export\s*\{[^}]*\b(GET|POST|PUT|PATCH|DELETE)\b/.test(sumber)) {
        hasil.push(relatif(rootRepo, berkas));
      }
    }
  }
  return hasil;
}

// Pemindai pasangan gateway.

export interface PasanganGateway {
  berkas: string;
  fungsi: string;
  command: string[];
  /** `"<METODE> /api/..."`; segmen dinamis `${…}` terpotong di awal templatnya. */
  route: string[];
}

/** Fungsi gateway → command Tauri dan route Web yang dipanggilnya. */
export function kumpulkanGateway(rootRepo: string): PasanganGateway[] {
  const hasil: PasanganGateway[] = [];
  const akar = path.join(rootRepo, "web-desktop/src/lib/gateways");
  for (const berkas of telusuri(
    akar,
    (n) => n.endsWith(".ts") && !n.endsWith(".test.ts"),
  )) {
    const sumber = fs.readFileSync(berkas, "utf8");
    const topeng = topengTs(sumber);
    for (const f of fungsiTs(sumber, topeng)) {
      if (!f.ekspor) continue;
      const command = [
        ...f.badanAsli.matchAll(
          /invoke(?:Desktop|Mobile)\s*(?:<[\s\S]*?>)?\s*\(\s*"([a-z_0-9]+)"/g,
        ),
      ].map((m) => m[1] ?? "");
      const route = [
        ...f.badanAsli.matchAll(
          /requestWebApi\s*(?:<[\s\S]*?>)?\s*\(\s*["`](\/api\/[^"`$?]*)/g,
        ),
      ].map((m) => {
        // Metode dari panggilan itu sendiri: argumen kedua
        // `requestWebApi(path, "PUT", body)` atau kunci `method:`; tanpa
        // keduanya = POST.
        const sisa = f.badanAsli.slice((m.index ?? 0) + m[0].length);
        const potong = sisa.split(/requestWebApi/)[0]?.slice(0, 600) ?? "";
        const metode =
          potong.match(
            /^[^,)]*[`"']\s*,\s*["'](GET|POST|PUT|PATCH|DELETE)["']/,
          )?.[1] ??
          potong.match(/method:\s*["'](\w+)["']/)?.[1] ??
          "POST";
        return `${metode.toUpperCase()} ${(m[1] ?? "").replace(/\/$/, "")}`;
      });
      if (command.length === 0 && route.length === 0) continue;
      hasil.push({
        berkas: relatif(rootRepo, berkas),
        fungsi: f.nama,
        command: [...new Set(command)],
        route: [...new Set(route)],
      });
    }
  }
  return hasil;
}
