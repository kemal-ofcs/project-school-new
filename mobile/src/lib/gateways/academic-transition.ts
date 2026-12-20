import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  CloneStructureInput,
  ExecuteTransitionInput,
  PreviewTransitionInput,
  RingkasanBatch,
  RollbackTransitionInput,
  RombelRingkas,
  TransitionMode,
  TransitionStudentAction,
} from "@/lib/validations/academic-transition";

export interface PreviewTransitionStudent {
  id_siswa: string;
  nis: string;
  nisn: string;
  nama_lengkap: string;
  id_rombel_asal: string;
  nama_rombel_asal: string;
  tingkat_asal: number;
  status_saat_ini: string;
  aksi_default: TransitionStudentAction;
  id_rombel_tujuan_default: string | null;
  nama_rombel_tujuan_default: string | null;
  jumlah_tunggakan: number;
  total_tunggakan: number;
  rapor_beku: boolean;
}

export interface PreviewTransitionResponse {
  sukses: boolean;
  mode: TransitionMode;
  tahun_asal: Record<string, unknown>;
  tahun_tujuan: Record<string, unknown>;
  rombel_asal: RombelRingkas[];
  rombel_tujuan: RombelRingkas[];
  items: PreviewTransitionStudent[];
  preflight: {
    tunggakan_count: number;
    rapor_belum_beku_count: number;
    kapasitas_lebih_rombel: {
      id_rombel: string;
      nama_rombel: string;
      proyeksi: number;
      kapasitas: number;
    }[];
    total_warnings: number;
  };
  ringkasan: RingkasanBatch;
  frasa_konfirmasi: string;
}

export interface TransitionBatchRow {
  id_batch: string;
  mode: TransitionMode;
  id_tahun_asal: string;
  id_tahun_tujuan: string;
  ringkasan_json: string;
  ringkasan: RingkasanBatch;
  status: "Selesai" | "Dibatalkan";
  dieksekusi_oleh: string;
  created_at: string;
  dibatalkan_oleh?: string | null;
  dibatalkan_at?: string | null;
  alasan_batal?: string | null;
  nama_tahun_asal?: string | null;
  semester_asal?: string | null;
  nama_tahun_tujuan?: string | null;
  semester_tujuan?: string | null;
}

export interface StudentClassHistoryRow {
  id_riwayat: string;
  id_siswa: string;
  id_tahun_ajaran: string;
  id_rombel: string;
  nama_rombel_snapshot: string;
  tingkat: number;
  status_akhir: string;
  tanggal_mulai?: string | null;
  tanggal_selesai?: string | null;
  alasan?: string | null;
  id_batch_transisi?: string | null;
  created_at: string;
  updated_at: string;
  nama_tahun?: string | null;
  semester?: string | null;
  tahun_aktif?: number | null;
}

export async function previewTransisiTahun(
  input: PreviewTransitionInput,
): Promise<PreviewTransitionResponse> {
  if (isDesktopRuntime()) {
    return invokeDesktop<PreviewTransitionResponse>(
      "desktop_preview_academic_transition",
      {
        idTahunAsal: input.id_tahun_asal,
        idTahunTujuan: input.id_tahun_tujuan,
        mode: input.mode ?? null,
      },
    );
  }
  return requestWebApi<PreviewTransitionResponse>(
    "/api/academic/transition/preview",
    "POST",
    input,
  );
}

export async function salinStrukturTransisi(input: CloneStructureInput) {
  if (isDesktopRuntime()) {
    return invokeDesktop<{
      sukses: boolean;
      rombel_dibuat: number;
      rombel_dilewati: number;
      penugasan_disalin: number;
      jadwal_disalin: number;
    }>("desktop_clone_academic_structure", { input });
  }
  return requestWebApi<{
    sukses: boolean;
    rombel_dibuat: number;
    rombel_dilewati: number;
    penugasan_disalin: number;
    jadwal_disalin: number;
  }>("/api/academic/transition/clone", "POST", input);
}

export async function eksekusiTransisiTahun(input: ExecuteTransitionInput) {
  if (isDesktopRuntime()) {
    return invokeDesktop<{
      sukses: boolean;
      idempotent: boolean;
      id_batch: string;
      status: string;
      ringkasan: RingkasanBatch;
    }>("desktop_execute_academic_transition", { input });
  }
  return requestWebApi<{
    sukses: boolean;
    idempotent: boolean;
    id_batch: string;
    status: string;
    ringkasan: RingkasanBatch;
  }>("/api/academic/transition/execute", "POST", input);
}

export async function batalkanTransisiTahun(input: RollbackTransitionInput) {
  if (isDesktopRuntime()) {
    return invokeDesktop<{
      sukses: boolean;
      id_batch: string;
      status: string;
    }>("desktop_rollback_academic_transition", { input });
  }
  return requestWebApi<{
    sukses: boolean;
    id_batch: string;
    status: string;
  }>("/api/academic/transition/rollback", "POST", input);
}

export async function getRiwayatBatchTransisi(
  limit = 50,
): Promise<TransitionBatchRow[]> {
  if (isDesktopRuntime()) {
    return invokeDesktop<TransitionBatchRow[]>(
      "desktop_get_academic_transition_batches",
      { limit },
    );
  }
  const res = await requestWebApi<{ batches: TransitionBatchRow[] }>(
    "/api/academic/transition/batches",
    "POST",
    { limit },
  );
  return res.batches;
}

export async function getRiwayatKelasSiswa(
  idSiswa: string,
): Promise<StudentClassHistoryRow[]> {
  if (isDesktopRuntime()) {
    return invokeDesktop<StudentClassHistoryRow[]>(
      "desktop_get_student_class_history",
      { idSiswa },
    );
  }
  const res = await requestWebApi<{ history: StudentClassHistoryRow[] }>(
    "/api/students/history/query",
    "POST",
    { id_siswa: idSiswa },
  );
  return res.history;
}
