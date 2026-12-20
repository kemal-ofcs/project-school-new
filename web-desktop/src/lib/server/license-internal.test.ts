import { afterEach, describe, expect, mock, test } from "bun:test";
import type { Client } from "@libsql/client";

mock.module("server-only", () => ({}));

const { resolveWebLicense } = await import("./license");

const originalFetch = globalThis.fetch;
const originalEnforced = process.env.KOS_LICENSE_ENFORCED;
const originalUrl = process.env.KOS_SYNC_INTERNAL_URL;
const originalSecret = process.env.KOS_SYNC_INTERNAL_SECRET;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalEnforced === undefined) delete process.env.KOS_LICENSE_ENFORCED;
  else process.env.KOS_LICENSE_ENFORCED = originalEnforced;
  if (originalUrl === undefined) delete process.env.KOS_SYNC_INTERNAL_URL;
  else process.env.KOS_SYNC_INTERNAL_URL = originalUrl;
  if (originalSecret === undefined) delete process.env.KOS_SYNC_INTERNAL_SECRET;
  else process.env.KOS_SYNC_INTERNAL_SECRET = originalSecret;
});

const dummyClient = {} as Client;
const dummyReq = new Request("https://admin.sekolah.sch.id/", {
  headers: { host: "admin.sekolah.sch.id" },
});

describe("resolveWebLicense internal Rust sync server (K-11)", () => {
  test("meneruskan host & secret dan memakai vonis Rust", async () => {
    process.env.KOS_LICENSE_ENFORCED = "1";
    process.env.KOS_SYNC_INTERNAL_URL = "http://sync:8090/";
    process.env.KOS_SYNC_INTERNAL_SECRET = "rahasia-uji";

    let capturedUrl = "";
    let capturedSecret = "";
    let capturedBody = "";

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedSecret = headers.get("x-kos-internal-secret") ?? "";
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          evaluation: {
            state: "active",
            readOnlyReason: null,
            message: null,
            license: null,
            directiveAction: null,
            directiveMessage: null,
            directiveDueDate: null,
          },
          context: {
            text: "LIS1.x.y",
            directiveText: null,
            instanceCode: "S-1234-5678-90AB-CDEF",
            today: "2026-12-21",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await resolveWebLicense(dummyClient, dummyReq, {
      createInstance: false,
    });
    expect(capturedUrl).toBe("http://sync:8090/_internal/license/check");
    expect(capturedSecret).toBe("rahasia-uji");
    expect(JSON.parse(capturedBody)).toEqual({
      host: "admin.sekolah.sch.id",
      createInstance: false,
    });
    expect(result.evaluation.state).toBe("active");
    expect(result.context.instanceCode).toBe("S-1234-5678-90AB-CDEF");
  });

  test("fail-closed saat endpoint internal menolak 401", async () => {
    process.env.KOS_LICENSE_ENFORCED = "1";
    process.env.KOS_SYNC_INTERNAL_URL = "http://sync:8090";
    process.env.KOS_SYNC_INTERNAL_SECRET = "salah";

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false }), {
        status: 401,
      })) as unknown as typeof fetch;

    const result = await resolveWebLicense(dummyClient, dummyReq);
    expect(result.evaluation.state).toBe("invalid");
  });

  test("fail-closed saat endpoint internal tidak terjangkau", async () => {
    process.env.KOS_LICENSE_ENFORCED = "1";
    process.env.KOS_SYNC_INTERNAL_URL = "http://sync:8090";
    process.env.KOS_SYNC_INTERNAL_SECRET = "rahasia-uji";

    globalThis.fetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const result = await resolveWebLicense(dummyClient, dummyReq);
    expect(result.evaluation.state).toBe("invalid");
  });
});
