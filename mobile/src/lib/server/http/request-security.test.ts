import { expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { getClientAddress } = await import("./request-security");

function permintaan(headers: Record<string, string>) {
  return new Request("https://sppg.example/api/x", { headers });
}

test("entri kiri X-Forwarded-For isian klien tidak dipercaya", () => {
  // Klien menulis "1.1.1.1"; nginx menambahkan alamat aslinya di kanan.
  expect(
    getClientAddress(permintaan({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" })),
  ).toBe("203.0.113.9");
});

test("satu alamat (Vercel) dan tanpa header tetap berfungsi", () => {
  expect(
    getClientAddress(permintaan({ "x-forwarded-for": "203.0.113.9" })),
  ).toBe("203.0.113.9");
  expect(getClientAddress(permintaan({ "x-real-ip": "198.51.100.4" }))).toBe(
    "unknown",
  );
  expect(getClientAddress(permintaan({}))).toBe("unknown");
});

test("rantai XFF lebih pendek dari KOS_TRUSTED_PROXY_HOPS tidak jatuh ke X-Real-IP (A2-126)", () => {
  const sebelumnya = process.env.KOS_TRUSTED_PROXY_HOPS;
  process.env.KOS_TRUSTED_PROXY_HOPS = "2";
  try {
    expect(
      getClientAddress(
        permintaan({
          "x-forwarded-for": "203.0.113.9",
          "x-real-ip": "198.51.100.4",
        }),
      ),
    ).toBe("unknown");
  } finally {
    if (sebelumnya === undefined) {
      delete process.env.KOS_TRUSTED_PROXY_HOPS;
    } else {
      process.env.KOS_TRUSTED_PROXY_HOPS = sebelumnya;
    }
  }
});

test("KOS_TRUSTED_PROXY_HOPS=0 menolak seluruh header proxy palsu (A2-34)", () => {
  const sebelumnya = process.env.KOS_TRUSTED_PROXY_HOPS;
  process.env.KOS_TRUSTED_PROXY_HOPS = "0";
  try {
    expect(
      getClientAddress(
        permintaan({
          "x-forwarded-for": "1.1.1.1, 203.0.113.9",
          "x-real-ip": "198.51.100.4",
        }),
      ),
    ).toBe("unknown");
  } finally {
    if (sebelumnya === undefined) {
      delete process.env.KOS_TRUSTED_PROXY_HOPS;
    } else {
      process.env.KOS_TRUSTED_PROXY_HOPS = sebelumnya;
    }
  }
});
