"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop, kickDesktopSync } from "@/lib/runtime/desktop-commands";

export interface GuruInput {
  id_guru?: string;
  nama: string;
  kode_karyawan?: string;
  nip?: string | null;
  nuptk?: string | null;
  gelar?: string | null;
  spesialisasi_mapel?: string | null;
  status_kepegawaian?: string | null;
  no_hp?: string | null;
  lp?: string | null;
  id_shift?: number;
  status_aktif?: string;
  /** Nama unit satuan pendidikan, bukan `id_unit`. Lihat `akademik_unit`. */
  unit?: string;
  /** `undefined` = jangan ubah, "" = kosongkan. Lihat `emailPersonil`. */
  email?: string;
  /** Organisasi (v68, Q-19); absen = impor/form lama, teks tidak diubah. */
  id_bagian?: string;
  id_jabatan?: string;
  id_atasan?: string;
  /** TMT (Q-20); absen = jangan ubah. */
  tanggal_mulai_aktif?: string;
  is_edit?: boolean;
}

/**
 * `ringkas: true` hanya mengembalikan `{ id_guru, nama, status_aktif }` tanpa
 * `token_absensi`, `qr_code`, atau kontak pribadi, sehingga aman dipakai role
 * yang hanya memegang izin Presensi KBM atau Jurnal Mengajar.
 */
export async function getDaftarGuru(options?: { ringkas?: boolean }) {
  const ringkas = options?.ringkas === true;
  if (isDesktopRuntime()) {
    return invokeDesktop<Record<string, unknown>[]>(
      "desktop_get_teachers",
      ringkas ? { ringkas: true } : undefined,
    );
  }
  const response = await requestWebApi<{
    teachers: Record<string, unknown>[];
  }>("/api/teachers/query", "POST", ringkas ? { ringkas: true } : undefined);
  return response.teachers;
}

/** `tundaSinkronisasi`: lihat `simpanSiswa`. */
export async function simpanGuru(
  draft: GuruInput,
  options: { tundaSinkronisasi?: boolean } = {},
) {
  if (isDesktopRuntime()) {
    const result = await invokeDesktop<{ sukses: boolean; id_guru: string }>(
      "desktop_save_teacher",
      { draft },
    );
    if (!options.tundaSinkronisasi) kickDesktopSync();
    return result;
  }
  return requestWebApi<{ sukses: boolean; id_guru: string }>(
    "/api/teachers",
    "POST",
    { draft },
  );
}

export async function hapusGuru(id: string) {
  if (isDesktopRuntime()) {
    const result = await invokeDesktop<{ sukses: boolean }>(
      "desktop_delete_teacher",
      { id },
    );
    kickDesktopSync();
    return result;
  }
  return requestWebApi<{ sukses: boolean }>("/api/teachers", "POST", {
    action: "delete",
    id,
  });
}
