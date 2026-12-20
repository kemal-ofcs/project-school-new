import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime, isMobileRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  AgendaKategori,
  AgendaPrioritas,
  AgingBucket,
  PolaPengulangan,
  RadarSettingsData,
  StatusWaktuRadar,
  UrgensiRadar,
} from "@/lib/validations/agenda-radar";

export interface AgendaPersiapanRow {
  id_persiapan: string;
  urutan: number;
  judul: string;
  target_tanggal: string;
  id_penanggung_jawab: string | null;
  selesai_pada: string | null;
  catatan: string | null;
  nama_pj: string;
}

export interface RadarItem {
  id: string;
  refId: string;
  sumber: string;
  grupKategori: "Kegiatan" | "Keuangan" | "Inventaris" | "Akademik" | "HRIS";
  subKategori: string;
  judul: string;
  ringkasan: string;
  tanggal: string;
  tanggalSelesai?: string;
  jamMulai?: string | null;
  jamSelesai?: string | null;
  prioritas: AgendaPrioritas;
  status: StatusWaktuRadar;
  selisihHari: number;
  urgensi: UrgensiRadar;
  agingBucket: AgingBucket;
  nominal?: number;
  jumlah?: number;
  href: string;
  aksiLabel: string;
  meta?: Record<string, unknown>;
}

export interface RadarKpi {
  mendesak: number;
  terlambat: number;
  terlamaLewatHari: number;
  mingguIni: number;
  rencana30Hari: number;
  estimasiBelanja30Hari: number;
}

export interface KalenderTerpaduData {
  hariIni: string;
  cloudHrOffline: boolean;
  kpi: RadarKpi;
  items: RadarItem[];
}

export interface SaveAgendaKegiatanInput {
  id_agenda?: string;
  judul: string;
  kategori: AgendaKategori;
  tanggal_mulai: string;
  tanggal_selesai: string;
  jam_mulai?: string | null;
  jam_selesai?: string | null;
  prioritas: AgendaPrioritas;
  ingatkan_hari?: string;
  id_penanggung_jawab?: string | null;
  id_unit?: string | null;
  id_rombel?: string | null;
  lokasi?: string | null;
  catatan?: string | null;
  pola_pengulangan?: PolaPengulangan;
  jumlah_pengulangan?: number;
  persiapan?: Array<{
    id_persiapan?: string;
    judul: string;
    target_tanggal: string;
    id_penanggung_jawab?: string | null;
    catatan?: string | null;
  }>;
}

export interface SaveInventoryRencanaInput {
  id_rencana?: string;
  judul: string;
  target_tanggal: string;
  prioritas: AgendaPrioritas;
  sumber_dana?: string | null;
  catatan?: string | null;
  baris: Array<{
    id_barang?: string | null;
    nama_barang: string;
    satuan: string;
    jumlah: number;
    estimasi_harga: number;
  }>;
}

export interface InventoryRencanaDetail {
  rencana: {
    id_rencana: string;
    judul: string;
    target_tanggal: string;
    prioritas: AgendaPrioritas;
    sumber_dana: string | null;
    catatan: string | null;
    id_pengajuan: string | null;
    dibatalkan_pada: string | null;
  };
  baris: Array<{
    id_baris: string;
    urutan: number;
    id_barang: string | null;
    nama_barang: string;
    satuan: string;
    jumlah: number;
    estimasi_harga: number;
  }>;
}

function isTauri(): boolean {
  return isDesktopRuntime() || isMobileRuntime();
}

export async function getAgendaRadarSummary(): Promise<KalenderTerpaduData> {
  if (isTauri()) {
    return invokeDesktop<KalenderTerpaduData>(
      "desktop_get_agenda_radar_summary",
    );
  }
  return requestWebApi<KalenderTerpaduData>("/api/agenda/query", "POST", {
    mode: "ringkas",
  });
}

export async function queryKalenderTerpadu(params: {
  tanggalMulai: string;
  tanggalSelesai: string;
  kategori?: string;
}): Promise<KalenderTerpaduData> {
  if (isTauri()) {
    return invokeDesktop<KalenderTerpaduData>(
      "desktop_query_kalender_terpadu",
      {
        tanggalMulai: params.tanggalMulai,
        tanggalSelesai: params.tanggalSelesai,
        kategori: params.kategori ?? null,
      },
    );
  }
  return requestWebApi<KalenderTerpaduData>("/api/agenda/query", "POST", {
    mode: "kalender",
    tanggal_mulai: params.tanggalMulai,
    tanggal_selesai: params.tanggalSelesai,
    kategori: params.kategori ?? "Semua",
  });
}

export async function upsertAgendaKegiatan(input: SaveAgendaKegiatanInput) {
  if (isTauri()) {
    return invokeDesktop<{ ids: string[]; count: number }>(
      "desktop_upsert_agenda_kegiatan",
      { payload: input },
    );
  }
  return requestWebApi<{ ids: string[]; count: number }>(
    "/api/agenda/kegiatan",
    "POST",
    { action: "save", ...input },
  );
}

export async function cancelAgendaKegiatan(
  idAgenda: string,
  alasanBatal?: string,
) {
  if (isTauri()) {
    return invokeDesktop<{ id_agenda: string; cancelled: boolean }>(
      "desktop_cancel_agenda_kegiatan",
      { idAgenda, alasan: alasanBatal ?? null },
    );
  }
  return requestWebApi<{ id_agenda: string; cancelled: boolean }>(
    "/api/agenda/kegiatan",
    "POST",
    {
      action: "cancel",
      id_agenda: idAgenda,
      alasan_batal: alasanBatal,
    },
  );
}

export async function upsertAgendaPersiapan(input: {
  id_persiapan?: string;
  id_agenda: string;
  urutan?: number;
  judul: string;
  target_tanggal: string;
  id_penanggung_jawab?: string | null;
  catatan?: string | null;
}) {
  if (isTauri()) {
    return invokeDesktop<{ id_persiapan: string }>(
      "desktop_upsert_agenda_persiapan",
      { payload: input },
    );
  }
  return requestWebApi<{ id_persiapan: string }>(
    "/api/agenda/persiapan",
    "POST",
    { action: "save", ...input },
  );
}

export async function toggleAgendaPersiapan(
  idPersiapan: string,
  selesai: boolean,
) {
  if (isTauri()) {
    return invokeDesktop<{ id_persiapan: string; selesai: boolean }>(
      "desktop_toggle_agenda_persiapan",
      { idPersiapan, selesai },
    );
  }
  return requestWebApi<{ id_persiapan: string; selesai: boolean }>(
    "/api/agenda/persiapan",
    "POST",
    {
      action: "toggle",
      id_persiapan: idPersiapan,
      selesai,
    },
  );
}

export async function deleteAgendaPersiapan(idPersiapan: string) {
  if (isTauri()) {
    return invokeDesktop<{ id_persiapan: string; deleted: boolean }>(
      "desktop_delete_agenda_persiapan",
      { idPersiapan },
    );
  }
  return requestWebApi<{ id_persiapan: string; deleted: boolean }>(
    "/api/agenda/persiapan",
    "POST",
    { action: "delete", id_persiapan: idPersiapan },
  );
}

export async function upsertInventoryRencanaBelanja(
  input: SaveInventoryRencanaInput,
) {
  if (isTauri()) {
    return invokeDesktop<{ id_rencana: string }>(
      "desktop_upsert_inventory_rencana_belanja",
      { payload: input },
    );
  }
  return requestWebApi<{ id_rencana: string }>(
    "/api/agenda/rencana-belanja",
    "POST",
    { action: "save", ...input },
  );
}

export async function cancelInventoryRencanaBelanja(
  idRencana: string,
  alasanBatal?: string,
) {
  if (isTauri()) {
    return invokeDesktop<{ id_rencana: string; cancelled: boolean }>(
      "desktop_cancel_inventory_rencana_belanja",
      { idRencana, alasan: alasanBatal ?? null },
    );
  }
  return requestWebApi<{ id_rencana: string; cancelled: boolean }>(
    "/api/agenda/rencana-belanja",
    "POST",
    {
      action: "cancel",
      id_rencana: idRencana,
      alasan_batal: alasanBatal,
    },
  );
}

export async function getInventoryRencanaDetail(
  idRencana: string,
): Promise<InventoryRencanaDetail> {
  if (isTauri()) {
    return invokeDesktop<InventoryRencanaDetail>(
      "desktop_get_inventory_rencana_detail",
      { idRencana },
    );
  }
  return requestWebApi<InventoryRencanaDetail>(
    "/api/agenda/rencana-belanja",
    "POST",
    { action: "detail", id_rencana: idRencana },
  );
}

export async function linkInventoryRencanaPengajuan(
  idRencana: string,
  idPengajuan: string,
) {
  if (isTauri()) {
    return invokeDesktop<{ id_rencana: string; id_pengajuan: string }>(
      "desktop_link_inventory_rencana_pengajuan",
      { idRencana, idPengajuan },
    );
  }
  return requestWebApi<{ id_rencana: string; id_pengajuan: string }>(
    "/api/agenda/rencana-belanja",
    "POST",
    {
      action: "link",
      id_rencana: idRencana,
      id_pengajuan: idPengajuan,
    },
  );
}

export async function getRadarSettings(): Promise<RadarSettingsData> {
  if (isTauri()) {
    return invokeDesktop<RadarSettingsData>("desktop_get_radar_settings");
  }
  const res = await requestWebApi<{ settings: RadarSettingsData }>(
    "/api/agenda/settings",
    "POST",
    { action: "get" },
  );
  return res.settings;
}

export async function saveRadarSettings(
  settings: RadarSettingsData,
): Promise<RadarSettingsData> {
  if (isTauri()) {
    return invokeDesktop<RadarSettingsData>("desktop_save_radar_settings", {
      payload: settings,
    });
  }
  const res = await requestWebApi<{ settings: RadarSettingsData }>(
    "/api/agenda/settings",
    "POST",
    { action: "save", settings },
  );
  return res.settings;
}

export async function runRadarMorningDigest(paksa = false): Promise<{
  terkirim: boolean;
  alasan?: string;
  antreTelegram?: boolean;
  antreWa?: boolean;
  pesan?: string;
}> {
  if (isTauri()) {
    return invokeDesktop("desktop_run_radar_morning_digest", { paksa });
  }
  return requestWebApi("/api/agenda/settings", "POST", {
    action: "run_digest",
    paksa,
  });
}
