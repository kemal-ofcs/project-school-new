import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const target = process.argv[2] ?? "mobile";

if (target !== "mobile" && target !== "web") {
  throw new Error("Target build harus 'mobile' atau 'web'.");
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

const result = spawnSync(process.execPath, ["x", "next", "build"], {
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

if (target === "mobile") {
  const maps = findSourceMaps(path.join(process.cwd(), "out"));
  if (maps.length > 0) {
    console.error(
      `Build ditolak: ditemukan ${maps.length} berkas source map (.map):\n${maps.map((m) => `  ${m}`).join("\n")}`,
    );
    process.exit(1);
  }
}
process.exit(0);
