import { afterEach, describe, expect, test } from "bun:test";
import { getFormatifKelas, getWorkspacePenilaianKelas } from "./grades";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Kontrak Web API gateway formatif & workspace penilaian", () => {
  test("getFormatifKelas mengirim body snake_case ke /api/academic/grades/formative/query", async () => {
    let calledUrl = "";
    let calledBody: unknown = null;

    globalThis.fetch = (async (input, init) => {
      calledUrl = String(input);
      calledBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(JSON.stringify({ tp: [], siswa: [], items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const payload = {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil" as const,
      id_rombel: "rmb-7a",
      id_mapel: "mpl-mtk",
    };

    await getFormatifKelas(payload);

    expect(calledUrl).toBe("/api/academic/grades/formative/query");
    expect(calledBody).toEqual(payload);
    expect(calledBody).not.toHaveProperty("idTahunAjaran");
    expect(calledBody).not.toHaveProperty("idRombel");
    expect(calledBody).not.toHaveProperty("idMapel");
  });

  test("getWorkspacePenilaianKelas mengirim body snake_case ke /api/academic/grades/workspace/query", async () => {
    let calledUrl = "";
    let calledBody: unknown = null;

    globalThis.fetch = (async (input, init) => {
      calledUrl = String(input);
      calledBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          config: {
            mode_hitung: "kurikulum_nasional",
            kktp_ambang: 75,
            maks_karakter_deskripsi: 300,
          },
          penilaian: [],
          siswa: [],
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    const payload = {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap" as const,
      id_rombel: "rmb-7a",
      id_mapel: "mpl-mtk",
    };

    await getWorkspacePenilaianKelas(payload);

    expect(calledUrl).toBe("/api/academic/grades/workspace/query");
    expect(calledBody).toEqual(payload);
    expect(calledBody).not.toHaveProperty("idTahunAjaran");
    expect(calledBody).not.toHaveProperty("idRombel");
    expect(calledBody).not.toHaveProperty("idMapel");
  });
});
