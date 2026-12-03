import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PERMISSION_CATALOG } from "@/lib/rbac/catalog";

interface CommandRust {
  crate: "desktop" | "mobile";
  nama: string;
  izin: string[];
  khususSuperadmin: boolean;
  terdaftar: boolean;
}

interface HandlerRoute {
  url: string;
  metode: string;
  izin: string[];
  khususSuperadmin: boolean;
}

interface PasanganGateway {
  berkas: string;
  fungsi: string;
  command: string[];
  route: string[];
}

interface ModulTitikMasuk {
  kumpulkanCommandRust: (rootRepo: string) => CommandRust[];
  kumpulkanGateway: (rootRepo: string) => PasanganGateway[];
  kumpulkanRoute: (rootRepo: string) => HandlerRoute[];
}

const ROOT_REPO = path.resolve(import.meta.dir, "../../../..");

async function muatTitikMasuk(): Promise<ModulTitikMasuk> {
  // Impor dinamis menjaga build standalone (`web-desktop/` di Vercel/Docker)
  // tidak gagal `TS2307` ketika folder `scripts/` di root monorepo tidak ikut.
  const lokasi = pathToFileURL(
    path.join(ROOT_REPO, "scripts/lib/titik-masuk.ts"),
  ).href;
  return (await import(lokasi)) as ModulTitikMasuk;
}

describe("paritas izin dan penjaga Klaster 0 (T-10, T-11, A2-01..A2-09)", () => {
  test("A2-02: mutasi foto personil Web menegakkan gerbang lisensi dengan izin mutasinya", () => {
    for (const rel of [
      "web-desktop/src/app/api/personnel/photo/upload/route.ts",
      "web-desktop/src/app/api/personnel/photo/delete/route.ts",
    ]) {
      const isi = fs.readFileSync(path.join(ROOT_REPO, rel), "utf8");
      expect(isi).toContain("assertWebLicense(request, izin)");
    }
  });

  test("A2-03: tidak ada izin hantu di luar PERMISSION_CATALOG pada command Desktop maupun route Web", async () => {
    const { kumpulkanCommandRust, kumpulkanRoute } = await muatTitikMasuk();
    const katalog = new Set<string>(PERMISSION_CATALOG.map((p) => p.key));
    const polaIzin = /^[a-z_]+(?:\.[a-z0-9_]+)+$/;

    const hantuRust = kumpulkanCommandRust(ROOT_REPO)
      .filter((c) => c.terdaftar && c.crate === "desktop")
      .flatMap((c) =>
        c.izin
          .filter((i) => polaIzin.test(i) && !katalog.has(i))
          .map((i) => `${c.nama}:${i}`),
      );
    const hantuTs = kumpulkanRoute(ROOT_REPO).flatMap((r) =>
      r.izin
        .filter((i) => polaIzin.test(i) && !katalog.has(i))
        .map((i) => `${r.metode} ${r.url}:${i}`),
    );

    expect(hantuRust).toEqual([]);
    expect(hantuTs).toEqual([]);
  });

  test("A2-01, A2-04, A2-07: pemindai membaca gateway return-type objek sebaris dan 0 beda superadmin TS vs Rust", async () => {
    const { kumpulkanCommandRust, kumpulkanGateway, kumpulkanRoute } =
      await muatTitikMasuk();
    const semuaCmd = kumpulkanCommandRust(ROOT_REPO).filter((c) => c.terdaftar);
    const cmdDesktop = new Map(
      semuaCmd.filter((c) => c.crate === "desktop").map((c) => [c.nama, c]),
    );
    const cmdMobile = new Map(
      semuaCmd.filter((c) => c.crate === "mobile").map((c) => [c.nama, c]),
    );
    const routePerKunci = new Map(
      kumpulkanRoute(ROOT_REPO).map((h) => [`${h.metode} ${h.url}`, h]),
    );
    const gateway = kumpulkanGateway(ROOT_REPO).filter(
      (g) => g.command.length > 0 && g.route.length > 0,
    );

    // Gateway dengan return type `Promise<{ ... }>` wajib terbaca.
    const namaGateway = new Set(gateway.map((g) => g.fungsi));
    expect(namaGateway.has("cancelSlipEmailGateway")).toBe(true);
    expect(namaGateway.has("simpanArtikel")).toBe(true);
    expect(namaGateway.has("catatMutasiInventaris")).toBe(true);
    expect(gateway.length).toBeGreaterThanOrEqual(330);

    const bedaSuperadmin: string[] = [];
    for (const g of gateway) {
      const cmds = g.command
        .filter((n) => n !== "desktop_sync_now")
        .map((n) => cmdDesktop.get(n) ?? cmdMobile.get(n));
      const rtes = g.route.map((k) => routePerKunci.get(k));
      if (cmds.some((c) => !c) || rtes.some((r) => !r)) continue;
      const rustSa = cmds.some((c) => c?.khususSuperadmin);
      const tsSa = rtes.some((r) => r?.khususSuperadmin);
      if (rustSa !== tsSa) {
        bedaSuperadmin.push(
          `${g.fungsi} (${g.berkas}): rust=${rustSa} ts=${tsSa}`,
        );
      }
    }
    expect(bedaSuperadmin).toEqual([]);
  });

  test("A2-06 & A2-09: izin alfa, template ID card, dan cabang DRAFT payroll selaras TS vs Rust", async () => {
    const { kumpulkanRoute } = await muatTitikMasuk();
    const routes = new Map(
      kumpulkanRoute(ROOT_REPO).map((h) => [`${h.metode} ${h.url}`, h]),
    );
    expect(routes.get("POST /api/settings/alfa")?.izin.sort()).toEqual([
      "alfa.trigger",
      "home.view",
      "settings.manage",
    ]);
    expect(
      routes.get("POST /api/id-cards/templates/query")?.izin.sort(),
    ).toEqual(["employees.manage", "employees.view"]);
    expect(routes.get("POST /api/id-cards/templates")?.izin.sort()).toEqual([
      "employees.manage",
      "employees.view",
    ]);

    const payrollRuns = fs.readFileSync(
      path.join(ROOT_REPO, "web-desktop/src/app/api/payroll/runs/route.ts"),
      "utf8",
    );
    expect(payrollRuns).toContain(
      'target === "SUBMITTED" || target === "DRAFT"',
    );
  });
});
