import { describe, expect, mock, test } from "bun:test";
import { createClient } from "@libsql/client";

mock.module("server-only", () => ({}));

const { getCounselingPortalSetting, saveCounselingPortalSetting } =
  await import("./counseling");

async function siapkanDatabase() {
  const client = createClient({ url: ":memory:" });
  await client.execute(
    "CREATE TABLE setting_gex_system (key TEXT PRIMARY KEY, value TEXT);",
  );
  return client;
}

describe("counseling: portal wali bk", () => {
  test("bawaan mati dan dapat dibuka atau ditutup", async () => {
    const client = await siapkanDatabase();

    expect(await getCounselingPortalSetting(client)).toEqual({
      portal_wali_bk: false,
    });

    const simpanBuka = await saveCounselingPortalSetting(client, true);
    expect(simpanBuka).toEqual({ sukses: true, portal_wali_bk: true });
    expect(await getCounselingPortalSetting(client)).toEqual({
      portal_wali_bk: true,
    });

    const simpanTutup = await saveCounselingPortalSetting(client, false);
    expect(simpanTutup).toEqual({ sukses: true, portal_wali_bk: false });
    expect(await getCounselingPortalSetting(client)).toEqual({
      portal_wali_bk: false,
    });
  });
});
