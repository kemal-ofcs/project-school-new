"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  HariSekolah,
  JenisNilaiDraft,
} from "@/lib/validations/nilai-akhir";
import type {
  BahanErapor,
  CapaianSiswaWorkspace,
  DeskripsiMapelItem,
  FormatifMatrixData,
  ImporMasterTpDraft,
  KktpInterval,
  KonfigurasiNilai,
  MasterTpDraft,
  MasterTpFilter,
  MasterTpItem,
  NilaiFormatifItem,
  NilaiSiswaItem,
  PenilaianConfigDraft,
  PenilaianConfigItem,
  PenilaianDetail,
  PenilaianDraft,
  PenilaianFilter,
  PenilaianItem,
  PeranKurikulum,
  RekapNilaiAkhir,
  SalinMasterTpDraft,
  Semester,
  SimpanDeskripsiBatchDraft,
  SimpanFormatifBatchDraft,
  SimpanNilaiDraft,
  StatusFormatif,
  StatusVerifikasiDeskripsi,
  WorkspacePenilaianKelas,
} from "@/types/grades";

export type {
  BahanErapor,
  CapaianSiswaWorkspace,
  DeskripsiMapelItem,
  FormatifMatrixData,
  ImporMasterTpDraft,
  JenisNilaiItem,
  JenisPenilaian,
  KktpInterval,
  KonfigurasiNilai,
  MasterTpDraft,
  MasterTpFilter,
  MasterTpItem,
  NilaiFormatifItem,
  NilaiSiswaItem,
  PenilaianConfigDraft,
  PenilaianConfigItem,
  PenilaianDetail,
  PenilaianDraft,
  PenilaianFilter,
  PenilaianItem,
  PeranKurikulum,
  RekapNilaiAkhir,
  SalinMasterTpDraft,
  Semester,
  SimpanDeskripsiBatchDraft,
  SimpanFormatifBatchDraft,
  SimpanNilaiDraft,
  StatusFormatif,
  StatusVerifikasiDeskripsi,
  WorkspacePenilaianKelas,
} from "@/types/grades";

/**
 * Gateway modul nilai.
 *
 * Berbeda dari gateway PMB: TIDAK ada penutupan khusus Mobile di sini. Kedua
 * tabelnya ikut sinkronisasi dan command Rust-nya menulis ke SQLite lokal,
 * sehingga fitur ini bekerja penuh tanpa jaringan — di Desktop maupun Mobile.
 * Guru menilai di kelas, dan kelas tidak selalu punya sinyal.
 *
 * Command-nya sampai ke Mobile lewat `commands.rs` dan `grades.rs` yang ikut
 * `sync-rust-modules.ts`; yang tersisa untuk Mobile hanyalah tiga berkas
 * pendaftaran dan halamannya (Fase 6.2).
 */

export async function daftarPenilaian(
  filter: PenilaianFilter,
): Promise<{ items: PenilaianItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ items: PenilaianItem[] }>(
      "desktop_list_assessments",
      {
        idTahunAjaran: filter.id_tahun_ajaran,
        semester: filter.semester,
        idRombel: filter.id_rombel || null,
        idMapel: filter.id_mapel || null,
        jenis: filter.jenis || null,
      },
    );
  }
  return requestWebApi<{ items: PenilaianItem[] }>(
    "/api/academic/grades/query",
    "POST",
    filter,
  );
}

export async function getPenilaian(
  idPenilaian: string,
): Promise<PenilaianDetail> {
  if (isDesktopRuntime()) {
    return invokeDesktop<PenilaianDetail>("desktop_get_assessment", {
      idPenilaian,
    });
  }
  return requestWebApi<PenilaianDetail>("/api/academic/grades/get", "POST", {
    idPenilaian,
  });
}

export async function simpanPenilaian(
  draft: PenilaianDraft,
): Promise<{ id_penilaian?: string; idPenilaian?: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ id_penilaian: string }>("desktop_save_assessment", {
      draft,
    });
  }
  return requestWebApi<{ idPenilaian: string }>(
    "/api/academic/grades/save",
    "POST",
    draft,
  );
}

/**
 * Simpan skor satu kelas sekaligus.
 *
 * `skor: null` berarti BELUM DINILAI dan disimpan apa adanya — bukan dilewati,
 * bukan diubah menjadi nol. Guru yang mengosongkan kembali sebuah nilai berhak
 * mengembalikan anak itu ke keadaan belum dinilai.
 */
export async function simpanNilai(
  draft: SimpanNilaiDraft,
): Promise<{ tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ tersimpan: number }>("desktop_save_scores", {
      draft,
    });
  }
  return requestWebApi<{ tersimpan: number }>(
    "/api/academic/grades/scores",
    "POST",
    draft,
  );
}

export async function hapusPenilaian(idPenilaian: string): Promise<void> {
  if (isDesktopRuntime()) {
    await invokeDesktop("desktop_delete_assessment", { idPenilaian });
    return;
  }
  await requestWebApi("/api/academic/grades/delete", "POST", { idPenilaian });
}

// ── Nilai akhir (N2a) ───────────────────────────────────────────────────────
// Command `desktop_grade_*` terdaftar di Desktop DAN Mobile (`nilai_akhir.rs`
// disalin `sync-rust-modules.ts`), jadi satu cabang `isDesktopRuntime()`.

async function panggil<T>(
  command: string,
  args: Record<string, unknown>,
  url: string,
): Promise<T> {
  if (isDesktopRuntime()) return invokeDesktop<T>(command, args);
  return requestWebApi<T>(url, "POST", args);
}

export function getKonfigurasiNilai(): Promise<KonfigurasiNilai> {
  return panggil("desktop_grade_config", {}, "/api/academic/grades/config");
}

export function simpanJenisNilai(
  draft: JenisNilaiDraft,
): Promise<{ sukses: boolean; id_jenis: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_save_type", { draft });
  }
  return requestWebApi("/api/academic/grades/save-type", "POST", draft);
}

export function hapusJenisNilai(idJenis: string): Promise<{ sukses: boolean }> {
  return panggil(
    "desktop_grade_delete_type",
    { idJenis },
    "/api/academic/grades/delete-type",
  );
}

export function simpanBobotNilai(
  bobotKehadiran: number,
  items: Array<{ id_jenis: string; bobot: number }>,
): Promise<{ sukses: boolean }> {
  return panggil(
    "desktop_grade_save_weights",
    { bobotKehadiran, items },
    "/api/academic/grades/save-weights",
  );
}

export function aturKunciNilai(input: {
  idTahunAjaran: string;
  semester: Semester;
  terkunci: boolean;
}): Promise<{ sukses: boolean; kunci_nilai: string[] }> {
  return panggil(
    "desktop_grade_set_lock",
    input,
    "/api/academic/grades/set-lock",
  );
}

export function simpanHariSekolah(
  hariSekolah: HariSekolah,
): Promise<{ sukses: boolean; hari_sekolah: HariSekolah }> {
  return panggil(
    "desktop_grade_save_school_days",
    { hariSekolah },
    "/api/academic/grades/save-school-days",
  );
}

export function simpanKonfigurasiUnit(
  draft: PenilaianConfigDraft,
): Promise<{ sukses: true; id_config: string; config: PenilaianConfigItem }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_save_unit_config", { draft });
  }
  return requestWebApi("/api/academic/grades/save-unit-config", "POST", draft);
}

export function getRekapNilaiAkhir(
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
): Promise<RekapNilaiAkhir> {
  return panggil(
    "desktop_grade_recap",
    { idTahunAjaran, semester, idRombel, idMapel },
    "/api/academic/grades/recap",
  );
}

/** Bahan ekspor e-Rapor satu rombel × semester (N3). */
export function getBahanErapor(
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
): Promise<BahanErapor> {
  return panggil(
    "desktop_grade_erapor",
    { idTahunAjaran, semester, idRombel },
    "/api/academic/grades/erapor",
  );
}

// ── Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-10) ──────────────────────

export function daftarMasterTp(
  filter: MasterTpFilter = {},
): Promise<{ items: MasterTpItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_list_tp", { filter });
  }
  return requestWebApi("/api/academic/grades/tp/query", "POST", filter);
}

export function simpanMasterTp(
  draft: MasterTpDraft,
): Promise<{ sukses: true; id_tp: string; item: MasterTpItem }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_save_tp", { draft });
  }
  return requestWebApi("/api/academic/grades/tp/save", "POST", draft);
}

export function hapusMasterTp(idTp: string): Promise<{ sukses: true }> {
  return panggil(
    "desktop_grade_delete_tp",
    { idTp },
    "/api/academic/grades/tp/delete",
  );
}

export function salinMasterTp(
  draft: SalinMasterTpDraft,
): Promise<{ sukses: true; disalin: number; dilewati: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_copy_tp", { draft });
  }
  return requestWebApi("/api/academic/grades/tp/copy", "POST", draft);
}

export function imporMasterTp(
  draft: ImporMasterTpDraft,
): Promise<{ sukses: true; tersimpan: number; dilewati: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_import_tp", { draft });
  }
  return requestWebApi("/api/academic/grades/tp/import", "POST", draft);
}

// ── Penilaian Intrakurikuler & Deskripsi (Fase 1D, FR-12..FR-14) ───────────

export function getFormatifKelas(input: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
}): Promise<FormatifMatrixData> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_list_formative", {
      idTahunAjaran: input.id_tahun_ajaran,
      semester: input.semester,
      idRombel: input.id_rombel,
      idMapel: input.id_mapel,
    });
  }
  return requestWebApi("/api/academic/grades/formative/query", "POST", input);
}

export function simpanFormatifKelas(
  draft: SimpanFormatifBatchDraft,
): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_save_formative", { draft });
  }
  return requestWebApi("/api/academic/grades/formative/save", "POST", draft);
}

export function getWorkspacePenilaianKelas(input: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
}): Promise<WorkspacePenilaianKelas> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_class_workspace", {
      idTahunAjaran: input.id_tahun_ajaran,
      semester: input.semester,
      idRombel: input.id_rombel,
      idMapel: input.id_mapel,
    });
  }
  return requestWebApi("/api/academic/grades/workspace/query", "POST", input);
}

export function simpanDeskripsiMapel(
  draft: SimpanDeskripsiBatchDraft,
): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_save_description", { draft });
  }
  return requestWebApi("/api/academic/grades/description/save", "POST", draft);
}
