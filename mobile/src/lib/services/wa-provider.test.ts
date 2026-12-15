import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const {
  buatHeaderBasicAuthGowa,
  buatPermintaanProvider,
  formatNomorGowa,
  normalisasiUrlGowa,
  penolakanGowa,
} = await import("./wa-provider");

const config = (provider: string, apiUrl: string | null) => ({
  provider: provider as "fonnte" | "wablas" | "gowa" | "custom",
  apiKey: "KUNCI",
  apiUrl,
  senderNumber: "628111",
});

// Vektor yang sama diuji di `wa_sender.rs` (`permintaan_per_provider`).
describe("buatPermintaanProvider", () => {
  test("fonnte memakai URL bawaan dan nomor tanpa tanda baca", () => {
    const fonnte = buatPermintaanProvider(
      config("fonnte", null),
      "+62 812-3456",
      "Halo",
    );
    expect(fonnte.url).toBe("https://api.fonnte.com/send");
    expect(fonnte.authorization).toBe("KUNCI");
    expect(fonnte.body).toEqual({
      target: "628123456",
      message: "Halo",
      countryCode: "62",
    });
  });

  test("wablas memakai URL yang diisi, dipangkas", () => {
    const wablas = buatPermintaanProvider(
      config("wablas", " https://x.test/kirim "),
      "0812",
      "Hai",
    );
    expect(wablas.url).toBe("https://x.test/kirim");
    expect(wablas.body).toEqual({ phone: "0812", message: "Hai" });
  });

  test("custom memakai Bearer dan membawa nomor pengirim", () => {
    const custom = buatPermintaanProvider(
      config("custom", "https://gw.test"),
      "62812",
      "Yo",
    );
    expect(custom.authorization).toBe("Bearer KUNCI");
    expect(custom.body).toEqual({
      target: "62812",
      phone: "62812",
      message: "Yo",
      device: "628111",
    });
  });

  test("custom tanpa URL ditolak", () => {
    expect(() =>
      buatPermintaanProvider(config("custom", "  "), "62812", "Yo"),
    ).toThrow("URL custom endpoint belum diisi.");
  });

  test("gowa memakai Basic Auth, X-Device-Id, dan JID WhatsApp", () => {
    const gowa = buatPermintaanProvider(
      {
        provider: "gowa",
        apiKey: "admin:rahasia",
        apiUrl: "http://192.168.1.10:3000/",
        senderNumber: "dev-01",
      },
      "0812-3456",
      "Halo GOWA",
    );
    expect(gowa.url).toBe("http://192.168.1.10:3000/send/message");
    expect(gowa.authorization).toBe("Basic YWRtaW46cmFoYXNpYQ==");
    expect(gowa.headers).toEqual({ "X-Device-Id": "dev-01" });
    expect(gowa.body).toEqual({
      phone: "628123456@s.whatsapp.net",
      message: "Halo GOWA",
    });

    expect(normalisasiUrlGowa("https://wa.sekolah.id/send/message/")).toBe(
      "https://wa.sekolah.id/send/message",
    );
    expect(formatNomorGowa("120363000000@g.us")).toBe("120363000000@g.us");
    expect(formatNomorGowa("+62 812-34")).toBe("6281234@s.whatsapp.net");
    expect(() => buatHeaderBasicAuthGowa("tanpa_titik_dua")).toThrow();
    expect(() => buatHeaderBasicAuthGowa(":pass")).toThrow();
    expect(() => buatHeaderBasicAuthGowa("user:")).toThrow();
    expect(penolakanGowa('{"code":"SUCCESS","message":"ok"}')).toBeNull();
    expect(
      penolakanGowa('{"code":"ERROR","message":"Device disconnected"}'),
    ).toBe("Device disconnected");
  });
});
