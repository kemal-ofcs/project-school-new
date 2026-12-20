/**
 * Build rilis publik (Anti-RE) dengan `--remap-path-prefix` dan profil
 * distribusi keras (`release-dist`: opt-level=s, lto=fat, codegen-units=1,
 * strip=true, debug=0, panic=abort).
 *
 * Penggunaan:
 *   bun ../scripts/build-tauri-dist.ts desktop
 *   bun ../scripts/build-tauri-dist.ts android-arm64
 */
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const mode = process.argv[2];
if (mode !== "desktop" && mode !== "android-arm64") {
  console.error("Target harus 'desktop' atau 'android-arm64'.");
  process.exit(1);
}

const repoRoot = path.resolve(import.meta.dir, "..");
const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), ".cargo");

const remapFlags = [
  `--remap-path-prefix=${repoRoot}=/src`,
  `--remap-path-prefix=${cargoHome}=/cargo`,
];
const existingFlags = (process.env.RUSTFLAGS ?? "").trim();
const rustFlags = existingFlags
  ? `${existingFlags} ${remapFlags.join(" ")}`
  : remapFlags.join(" ");

const env: NodeJS.ProcessEnv = {
  ...process.env,
  RUSTFLAGS: rustFlags,
};

const isWindows = process.platform === "win32";
const bunx = isWindows ? "bunx.exe" : "bunx";
const cwd =
  mode === "desktop"
    ? path.join(repoRoot, "web-desktop")
    : path.join(repoRoot, "mobile");

if (mode === "desktop") {
  const result = spawnSync(
    bunx,
    ["tauri", "build", "--", "--profile", "release-dist"],
    { cwd, env, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

// Jalur Android: terapkan patch Android lebih dulu, lalu gunakan override
// CARGO_PROFILE_RELEASE_* yang identik dengan `[profile.release-dist]` agar
// Gradle tetap membaca keluaran `target/aarch64-linux-android/release/`.
const patchResult = spawnSync(process.execPath, ["run", "android:patch"], {
  cwd,
  env,
  stdio: "inherit",
});
if (patchResult.status !== 0) {
  process.exit(patchResult.status ?? 1);
}

const androidEnv: NodeJS.ProcessEnv = {
  ...env,
  CARGO_PROFILE_RELEASE_OPT_LEVEL: "s",
  CARGO_PROFILE_RELEASE_LTO: "fat",
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
  CARGO_PROFILE_RELEASE_INCREMENTAL: "false",
  CARGO_PROFILE_RELEASE_STRIP: "true",
  CARGO_PROFILE_RELEASE_DEBUG: "0",
  CARGO_PROFILE_RELEASE_PANIC: "abort",
};

const result = spawnSync(
  bunx,
  ["tauri", "android", "build", "--target", "aarch64", "--apk"],
  { cwd, env: androidEnv, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
