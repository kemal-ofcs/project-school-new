import path from "node:path";
import type { NextConfig } from "next";

const isDesktopBuild = process.env.SPPG_BUILD_TARGET === "desktop";
/**
 * Build untuk image Docker pemasangan self-hosted: hasilnya `.next/standalone`,
 * server yang berjalan tanpa `src/` dan tanpa `node_modules` lengkap, sehingga
 * image yang diserahkan ke pembeli tidak memuat source code.
 *
 * Sengaja hanya aktif bila diminta (`Dockerfile` yang menyetelnya). `next start`
 * tidak melayani build standalone, dan Vercel tidak memerlukannya.
 */
const isStandaloneBuild =
  !isDesktopBuild && process.env.KOS_BUILD_STANDALONE === "1";
// `@vladmandic/human` memetakan kondisi `node` ke `human.node.js`, yang menuntut
// `@tensorflow/tfjs-node`; graf SSR komponen klien memilih kondisi itu dan build
// gagal. Pengenal wajah hanya berjalan di browser, jadi kedua bundler diarahkan
// ke bundel ESM browser. Path relatif/absolut, bukan subpath paket: peta
// `exports`-nya tidak punya subpath `./dist/...` yang bisa diimpor.
const humanBrowserModule = "./node_modules/@vladmandic/human/dist/human.esm.js";
const humanBrowserEntry = path.resolve(
  process.cwd(),
  "node_modules/@vladmandic/human/dist/human.esm.js",
);
const zxingBrowserModule = "@zxing/browser/es2015/index.js";
const zxingLibraryModule = "@zxing/library/es2015/index.js";
const zxingBrowserEntry = path.resolve(
  process.cwd(),
  "node_modules/@zxing/browser/es2015/index.js",
);
const zxingLibraryEntry = path.resolve(
  process.cwd(),
  "node_modules/@zxing/library/es2015/index.js",
);

/**
 * Header keamanan build Web. Tanpa CSP apa pun, nama personil berisi
 * `<img onerror>` yang lolos ke `innerHTML` langsung berjalan di sesi admin;
 * aturan ini sengaja minimal (tanpa `script-src`) supaya script tema inline dan
 * chunk Next.js tidak ikut terblokir.
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), geolocation=(self), microphone=()",
  },
  {
    key: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  },
];

/**
 * Sakelar lisensi dan tanggal build DITANAM ke dalam hasil build lewat `env`,
 * bukan dibaca dari `.env` saat server berjalan. Sakelar yang dibaca saat jalan
 * bisa dimatikan pembeli dengan satu baris di `.env`; yang ditanam hanya bisa
 * diubah dengan membangun ulang dari source, yang tidak mereka pegang.
 * Bawaannya MATI, jadi deployment milik pemilik aplikasi tidak terpengaruh.
 */
const licenseEnforced = process.env.KOS_LICENSE_ENFORCED === "1" ? "1" : "0";
const licenseServerUrl = (process.env.KOS_LICENSE_SERVER_URL ?? "")
  .trim()
  .replace(/\/+$/, "");
const buildDateWib = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
}).format(new Date());

// Iterasi lokal cepat (`:fast`): lewati tsc dan React Compiler saat export UI.
const isFastExport = !isStandaloneBuild && process.env.SPPG_FAST_EXPORT === "1";

const nextConfig: NextConfig = {
  productionBrowserSourceMaps: false,
  enablePrerenderSourceMaps: false,
  experimental: {
    serverSourceMaps: false,
    turbopackSourceMaps: false,
  },
  env: {
    KOS_LICENSE_ENFORCED: licenseEnforced,
    KOS_BUILD_DATE: buildDateWib,
    KOS_LICENSE_SERVER_URL: licenseServerUrl,
  },
  // Static export Desktop tidak melayani header; di sana CSP Tauri yang berlaku.
  ...(isDesktopBuild
    ? { output: "export" as const }
    : {
        serverExternalPackages: ["undici"],
        ...(isStandaloneBuild ? { output: "standalone" as const } : {}),
        async headers() {
          return [{ source: "/:path*", headers: SECURITY_HEADERS }];
        },
      }),
  ...(isFastExport ? { typescript: { ignoreBuildErrors: true } } : {}),
  devIndicators: false,
  turbopack: {
    root: process.cwd(),
    resolveAlias: {
      "@zxing/browser": zxingBrowserModule,
      "@zxing/library": zxingLibraryModule,
      "@vladmandic/human": humanBrowserModule,
    },
  },
  webpack(config) {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@zxing/browser$": zxingBrowserEntry,
      "@zxing/library$": zxingLibraryEntry,
      "@vladmandic/human$": humanBrowserEntry,
    };
    return config;
  },
  images: {
    unoptimized: true,
  },
  reactCompiler: !isFastExport,
};

export default nextConfig;
