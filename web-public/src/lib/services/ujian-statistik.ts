import type { Client } from "@libsql/client";
import { muatWorkspaceKoreksiGuru } from "@/lib/services/ujian-jadwal";
import {
  hitungStatistikUjian,
  type StatistikUjianLengkap,
} from "@/lib/ujian/statistik-ujian";

export async function muatStatistikUjianGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<StatistikUjianLengkap> {
  const workspace = await muatWorkspaceKoreksiGuru(client, idGuru, idJadwal);
  return hitungStatistikUjian(workspace);
}
