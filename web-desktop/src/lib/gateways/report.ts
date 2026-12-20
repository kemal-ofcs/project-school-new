"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop, kickDesktopSync } from "@/lib/runtime/desktop-commands";
import type {
  DashboardMetrics,
  RekapBulananItem,
  TopKaryawanFilter,
  TrenMingguan,
} from "@/lib/services/report";
import type { KelompokPersonilFilter } from "@/lib/validations/kelompok-personil";
import type { DataLaporanKehadiran } from "@/lib/validations/laporan-kehadiran";

export type {
  DashboardMetrics,
  RekapBulananItem,
  RekapTanggal,
  TopKaryawanFilter,
  TrenMingguan,
} from "@/lib/services/report";

async function query<T>(kind: string, filter: Record<string, unknown> = {}) {
  if (isDesktopRuntime())
    return invokeDesktop<T>("desktop_get_dashboard_data", { kind, filter });
  const result = await requestWebApi<{ data: T }>(
    "/api/dashboard/query",
    "POST",
    { kind, ...filter },
  );
  return result.data;
}

export const getDashboardMetrics = (filter?: {
  kelompok?: KelompokPersonilFilter;
}) =>
  query<DashboardMetrics>(
    "metrics",
    filter?.kelompok ? { kelompok: filter.kelompok } : {},
  );
/** Senin-Minggu pekan berjalan, tidak mengikuti filter tanggal tabel. */
export const getTrenMingguan = (filter?: {
  kelompok?: KelompokPersonilFilter;
}) =>
  query<TrenMingguan>(
    "weekly-trend",
    filter?.kelompok ? { kelompok: filter.kelompok } : {},
  );
export const getRekapHarian = (
  filter: {
    tanggal?: string;
    tanggal_mulai?: string;
    tanggal_selesai?: string;
    divisi?: string;
    kelompok?: KelompokPersonilFilter;
    limit?: number;
    offset?: number;
  } = {},
) => query<Record<string, unknown>[]>("daily", filter);
export const getRiwayatScan = (
  filter: {
    tanggal?: string;
    tanggal_mulai?: string;
    tanggal_selesai?: string;
    search?: string;
    limit?: number;
    offset?: number;
  } = {},
) => query<Record<string, unknown>[]>("scan-history", filter);
export const getRekapBulanan = (
  filter: {
    bulan?: string;
    tahun?: number;
    divisi?: string;
    kelompok?: KelompokPersonilFilter;
  } = {},
) => query<RekapBulananItem[]>("monthly", filter);
/** Data mentah ekspor laporan; disusun `susunLaporanKehadiran`. Izin `dashboard.export`. */
export const getLaporanKehadiran = (filter: {
  tanggal_mulai: string;
  tanggal_selesai: string;
}) => query<DataLaporanKehadiran>("attendance-report", filter);
export const getTopKaryawanTerajin = (
  limitOrFilter: number | TopKaryawanFilter = 5,
) => {
  const filter =
    typeof limitOrFilter === "number"
      ? { limit: limitOrFilter }
      : { ...limitOrFilter };
  return query<Record<string, unknown>[]>("top", filter);
};

export async function jalankanAuditKualitasAbsensi() {
  if (isDesktopRuntime()) {
    const ringkasan = await invokeDesktop<{
      pesan?: string;
      jumlahAlfaDibuat?: number;
      [key: string]: unknown;
    }>("desktop_trigger_generate_alfa");
    if (Number(ringkasan.jumlahAlfaDibuat ?? 0) > 0) {
      kickDesktopSync();
    }
    return {
      sukses: true,
      ringkasan,
      pesan:
        typeof ringkasan.pesan === "string" && ringkasan.pesan
          ? ringkasan.pesan
          : "Audit Kualitas Absensi berhasil dijalankan.",
    };
  }
  return requestWebApi("/api/attendance-audit", "POST");
}

export async function editAbsensiHarian(
  idSesi: string,
  patch: {
    jam_masuk?: string;
    jam_pulang?: string;
    status_kehadiran?: string;
    status_absen?: string;
    keterangan?: string;
  },
) {
  if (isDesktopRuntime()) {
    const result = await invokeDesktop<{ sukses: boolean; pesan: string }>(
      "desktop_update_attendance",
      { idSesi, patch },
    );
    if (result.sukses) kickDesktopSync();
    return result;
  }
  return requestWebApi<{ sukses: boolean; pesan: string }>(
    "/api/history",
    "PATCH",
    { id_sesi: idSesi, ...patch },
  );
}

export async function hapusAbsensiHarian(idSesi: string) {
  if (isDesktopRuntime()) {
    const result = await invokeDesktop<{ sukses: boolean; pesan: string }>(
      "desktop_delete_attendance",
      { idSesi },
    );
    if (result.sukses) kickDesktopSync();
    return result;
  }
  return requestWebApi<{ sukses: boolean; pesan: string }>(
    "/api/history",
    "DELETE",
    { id_sesi: idSesi },
  );
}

export async function hapusLogScan(idLog: number | string) {
  if (isDesktopRuntime()) {
    const result = await invokeDesktop<{ sukses: boolean; pesan: string }>(
      "desktop_delete_log_scan",
      { idLog: Number(idLog) },
    );
    if (result.sukses) kickDesktopSync();
    return result;
  }
  return requestWebApi<{ sukses: boolean; pesan: string }>(
    "/api/history",
    "DELETE",
    { id_log: Number(idLog) },
  );
}
