import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const target = process.argv[2];

if (target !== "web" && target !== "desktop") {
  throw new Error("Target build harus 'web' atau 'desktop'.");
}

function findSourceMaps(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findSourceMaps(full, out);
    } else if (entry.name.endsWith(".map")) {
      out.push(full);
    }
  }
  return out;
}

const executable = process.platform === "win32" ? "bunx.exe" : "bunx";
const result = spawnSync(executable, ["next", "build"], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    SPPG_BUILD_TARGET: target,
    NEXT_PUBLIC_SPPG_RUNTIME: target,
  },
  stdio: "inherit",
});

if (result.error) throw result.error;
if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);

const dirsToCheck =
  target === "desktop"
    ? [path.join(process.cwd(), "out")]
    : process.env.KOS_BUILD_STANDALONE === "1"
      ? [
          path.join(process.cwd(), ".next", "standalone"),
          path.join(process.cwd(), ".next", "static"),
        ]
      : [];
const maps = dirsToCheck.flatMap((dir) => findSourceMaps(dir));
if (maps.length > 0) {
  console.error(
    `Build ditolak: ditemukan ${maps.length} berkas source map (.map):\n${maps.map((m) => `  ${m}`).join("\n")}`,
  );
  process.exit(1);
}
process.exit(0);
