import "server-only";

import type { Client } from "@libsql/client";
import {
  type PerangkatTerdaftar,
  SQL_CABUT_PERANGKAT,
  SQL_DAFTAR_PERANGKAT,
  SQL_PULIHKAN_PERANGKAT,
  SQL_SETUJUI_PERANGKAT,
  SQL_TOLAK_PERANGKAT,
  type StatusPersetujuanPerangkatDb,
} from "@/lib/validations/perangkat";

const teks = (nilai: unknown) =>
  nilai === null || nilai === undefined ? null : String(nilai);

const statusPersetujuan = (nilai: unknown): StatusPersetujuanPerangkatDb => {
  const s = teks(nilai);
  return s === "menunggu" || s === "ditolak" ? s : "disetujui";
};

/** Daftar perangkat. Web bukan perangkat, jadi `perangkat_ini` selalu false. */
export async function daftarPerangkat(
  client: Client,
): Promise<PerangkatTerdaftar[]> {
  const hasil = await client.execute(SQL_DAFTAR_PERANGKAT);
  return hasil.rows.map((baris) => ({
    kode_perangkat: String(baris.kode_perangkat),
    nama: String(baris.nama ?? ""),
    platform: String(baris.platform ?? ""),
    operator_terakhir: teks(baris.operator_terakhir),
    terakhir_terlihat: String(baris.terakhir_terlihat ?? ""),
    status_persetujuan: statusPersetujuan(baris.status_persetujuan),
    disetujui_pada: teks(baris.disetujui_pada),
    disetujui_oleh: teks(baris.disetujui_oleh),
    dicabut_pada: teks(baris.dicabut_pada),
    dicabut_oleh: teks(baris.dicabut_oleh),
    alasan_cabut: teks(baris.alasan_cabut),
    perangkat_ini: false,
  }));
}

export async function setujuiPerangkat(
  client: Client,
  oleh: string,
  kodePerangkat: string,
) {
  await client.execute({
    sql: SQL_SETUJUI_PERANGKAT,
    args: [oleh, kodePerangkat],
  });
}

export async function tolakPerangkat(
  client: Client,
  oleh: string,
  kodePerangkat: string,
  alasan: string,
) {
  await client.execute({
    sql: SQL_TOLAK_PERANGKAT,
    args: [oleh, alasan, kodePerangkat],
  });
}

export async function cabutPerangkat(
  client: Client,
  oleh: string,
  kodePerangkat: string,
  alasan: string,
) {
  await client.execute({
    sql: SQL_CABUT_PERANGKAT,
    args: [oleh, alasan, kodePerangkat],
  });
}

export async function pulihkanPerangkat(client: Client, kodePerangkat: string) {
  await client.execute({ sql: SQL_PULIHKAN_PERANGKAT, args: [kodePerangkat] });
}
