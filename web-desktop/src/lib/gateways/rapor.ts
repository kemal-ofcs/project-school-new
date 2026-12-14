import { requestWebApi } from "@/lib/client/api-client";
import {
  normalisasiPayloadRapor,
  type RaporBundleData,
} from "@/lib/rapor/rapor-bundle";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  EraporExportProfileItem,
  EraporProfileConfig,
  JenjangProfileErapor,
} from "@/lib/validations/erapor-profile";
import type {
  DimensiKokurikuler,
  SkalaKokurikuler,
} from "@/lib/validations/kokurikuler";
import type {
  KategoriPrestasi,
  PredikatNonIntra,
  TingkatPrestasi,
} from "@/lib/validations/non-intrakurikuler";
import type { HasilPreflightRapor } from "@/lib/validations/rapor-preflight";
import type { Semester } from "@/types/grades";
import type {
  BkSummarySiswaItem,
  EkskulAnggotaNilaiItem,
  EkskulMasterItem,
  FisikKesehatanSdItem,
  HomeroomWorkspaceData,
  KokurikulerProjectScoresData,
  KokurikulerProjekItem,
  PklNilaiSmkItem,
  PrestasiSiswaItem,
  RaporAuditLogItem,
  RaporSnapshotSummary,
} from "@/types/rapor";

/**
 * Gateway lintas-platform untuk Kokurikuler, Non-Intrakurikuler,
 * Konsolidasi Wali Kelas & Rapor Beku (Fase 2, FR-15..FR-24).
 */

export function daftarDimensiKokurikuler(): Promise<{
  items: DimensiKokurikuler[];
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_dimensions", {});
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/dimensions",
    "POST",
    {},
  );
}

export function daftarProjekKokurikuler(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel?: string;
  id_unit?: string;
}): Promise<{ items: KokurikulerProjekItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_list_projects", {
      filter,
    });
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/projects/query",
    "POST",
    filter,
  );
}

export function simpanProjekKokurikuler(draft: {
  id_projek?: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_unit?: string | null;
  id_rombel: string;
  fase?: string | null;
  tema: string;
  judul: string;
  deskripsi?: string | null;
  id_koordinator?: string | null;
  sub_elemen: string[];
  urutan?: number;
  is_aktif?: boolean;
}): Promise<{ sukses: true; id_projek: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_save_project", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/projects/save",
    "POST",
    draft,
  );
}

export function hapusProjekKokurikuler(
  idProjek: string,
): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_delete_project", {
      idProjek,
    });
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/projects/delete",
    "POST",
    { id_projek: idProjek },
  );
}

export function getSkorProjekKokurikuler(
  idProjek: string,
): Promise<KokurikulerProjectScoresData> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_get_scores", { idProjek });
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/scores/query",
    "POST",
    { id_projek: idProjek },
  );
}

export function simpanSkorProjekKokurikuler(draft: {
  id_projek: string;
  items: Array<{
    id_siswa: string;
    capaian: Record<string, SkalaKokurikuler>;
    catatan_proses?: string | null;
  }>;
}): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_cocurricular_save_scores", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/cocurricular/scores/save",
    "POST",
    draft,
  );
}

// ── Ekstrakurikuler ─────────────────────────────────────────────────────────

export function daftarMasterEkskul(
  filter: { id_unit?: string; hanya_aktif?: boolean } = {},
): Promise<{ items: EkskulMasterItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_list_master", { filter });
  }
  return requestWebApi(
    "/api/academic/grades/ekskul/master/query",
    "POST",
    filter,
  );
}

export function simpanMasterEkskul(draft: {
  id_ekskul?: string | null;
  id_unit?: string | null;
  nama_ekskul: string;
  id_pembina?: string | null;
  is_aktif?: boolean;
}): Promise<{ sukses: true; id_ekskul: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_save_master", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/ekskul/master/save",
    "POST",
    draft,
  );
}

export function hapusMasterEkskul(idEkskul: string): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_delete_master", { idEkskul });
  }
  return requestWebApi("/api/academic/grades/ekskul/master/delete", "POST", {
    id_ekskul: idEkskul,
  });
}

export function daftarNilaiEkskul(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_ekskul?: string;
  id_rombel?: string;
}): Promise<{ items: EkskulAnggotaNilaiItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_list_scores", { filter });
  }
  return requestWebApi(
    "/api/academic/grades/ekskul/scores/query",
    "POST",
    filter,
  );
}

export function simpanNilaiEkskul(draft: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_ekskul: string;
  id_rombel: string;
  items: Array<{
    id_siswa: string;
    predikat?: PredikatNonIntra | null;
    keterangan?: string | null;
  }>;
}): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_save_scores", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/ekskul/scores/save",
    "POST",
    draft,
  );
}

export function hapusNilaiEkskul(idAnggota: string): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_ekskul_delete_score", { idAnggota });
  }
  return requestWebApi("/api/academic/grades/ekskul/scores/delete", "POST", {
    id_anggota: idAnggota,
  });
}

// ── Prestasi, PKL SMK & Fisik SD ────────────────────────────────────────────

export function daftarPrestasiSiswa(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{ items: PrestasiSiswaItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_prestasi_list", { filter });
  }
  return requestWebApi("/api/academic/grades/prestasi/query", "POST", filter);
}

export function simpanPrestasiSiswa(draft: {
  id_prestasi?: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_siswa: string;
  kategori: KategoriPrestasi;
  tingkat: TingkatPrestasi;
  nama_prestasi: string;
  penyelenggara?: string | null;
  tanggal?: string | null;
  keterangan?: string | null;
}): Promise<{ sukses: true; id_prestasi: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_prestasi_save", { draft });
  }
  return requestWebApi("/api/academic/grades/prestasi/save", "POST", draft);
}

export function hapusPrestasiSiswa(
  idPrestasi: string,
): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_prestasi_delete", { idPrestasi });
  }
  return requestWebApi("/api/academic/grades/prestasi/delete", "POST", {
    id_prestasi: idPrestasi,
  });
}

export function daftarPklSmk(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{ items: PklNilaiSmkItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_pkl_list", { filter });
  }
  return requestWebApi("/api/academic/grades/pkl/query", "POST", filter);
}

export function simpanPklSmk(draft: {
  id_pkl?: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_siswa: string;
  id_pembimbing?: string | null;
  mitra_dudi: string;
  lokasi?: string | null;
  tanggal_mulai: string;
  tanggal_selesai: string;
  nilai_angka?: number | null;
  predikat?: PredikatNonIntra | null;
  keterangan?: string | null;
}): Promise<{ sukses: true; id_pkl: string; durasi_bulan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_pkl_save", { draft });
  }
  return requestWebApi("/api/academic/grades/pkl/save", "POST", draft);
}

export function hapusPklSmk(idPkl: string): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_pkl_delete", { idPkl });
  }
  return requestWebApi("/api/academic/grades/pkl/delete", "POST", {
    id_pkl: idPkl,
  });
}

export function daftarFisikSd(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{ items: FisikKesehatanSdItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_fisik_list", { filter });
  }
  return requestWebApi("/api/academic/grades/fisik/query", "POST", filter);
}

export function simpanFisikSd(draft: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  items: Array<{
    id_siswa: string;
    tinggi_cm?: number | null;
    berat_kg?: number | null;
    pendengaran?: string | null;
    penglihatan?: string | null;
    gigi?: string | null;
    catatan?: string | null;
  }>;
}): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_fisik_save", { draft });
  }
  return requestWebApi("/api/academic/grades/fisik/save", "POST", draft);
}

export function tarikFisikDariUks(filter: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{
  sukses: true;
  diperbarui: number;
  dilewati: number;
  total_ditemukan_uks: number;
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_fisik_pull_uks", { filter });
  }
  return requestWebApi("/api/academic/grades/fisik/pull-uks", "POST", filter);
}

// ── Rekap Wali & Rapor Beku ─────────────────────────────────────────────────

export function getHomeroomWorkspaceGateway(query: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<HomeroomWorkspaceData> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_homeroom_workspace", { query });
  }
  return requestWebApi(
    "/api/academic/grades/homeroom/workspace",
    "POST",
    query,
  );
}

export function simpanCatatanWaliGateway(draft: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  tandai_terverifikasi?: boolean;
  items: Array<{
    id_siswa: string;
    catatan_wali?: string | null;
    tanggapan_ortu?: string | null;
    keputusan?: string | null;
    tujuan_kelas?: string | null;
  }>;
}): Promise<{ sukses: true; tersimpan: number }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_homeroom_save_notes", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/homeroom/notes/save",
    "POST",
    draft,
  );
}

export function getBkSummaryGateway(query: {
  id_tahun_ajaran: string;
  id_rombel: string;
}): Promise<{ items: BkSummarySiswaItem[] }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_homeroom_bk_summary", { query });
  }
  return requestWebApi(
    "/api/academic/grades/homeroom/bk-summary",
    "POST",
    query,
  );
}

export function freezeRaporGateway(body: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{
  sukses: true;
  id_snapshot: string;
  versi: number;
  sha256_hash: string;
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_freeze", { body });
  }
  return requestWebApi("/api/academic/grades/rapor/freeze", "POST", body);
}

export function publishRaporGateway(body: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{ sukses: true; status: "Dibekukan" | "Dipublikasikan" }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_publish", { body });
  }
  return requestWebApi("/api/academic/grades/rapor/publish", "POST", body);
}

export function unpublishRaporGateway(body: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{ sukses: true; status: "Dibekukan" | "Dipublikasikan" }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_unpublish", { body });
  }
  return requestWebApi("/api/academic/grades/rapor/unpublish", "POST", body);
}

export function unfreezeRaporGateway(body: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  alasan: string;
}): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_unfreeze", { body });
  }
  return requestWebApi("/api/academic/grades/rapor/unfreeze", "POST", body);
}

export function listRaporSnapshotsGateway(query: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{
  snapshots: RaporSnapshotSummary[];
  audit_log: RaporAuditLogItem[];
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_snapshots", { query });
  }
  return requestWebApi("/api/academic/grades/rapor/snapshots", "POST", query);
}

// ── Fase 3: Pre-flight, Bundle Cetak, Profil e-Rapor & Pengumuman WA ────────

export function getPreflightRaporGateway(query: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<HasilPreflightRapor> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_preflight", { query });
  }
  return requestWebApi("/api/academic/grades/rapor/preflight", "POST", query);
}

export async function getRaporBundleGateway(query: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<RaporBundleData> {
  if (isDesktopRuntime()) {
    const res = await invokeDesktop<{
      from_snapshot: boolean;
      versi: number | null;
      status: string;
      sha256_hash: string | null;
      dibekukan_at: string | null;
      dipublikasikan_at: string | null;
      payload: unknown;
    }>("desktop_grade_rapor_bundle", { query });
    return normalisasiPayloadRapor(res.payload, {
      is_beku: res.from_snapshot,
      versi: res.versi,
      status: res.status,
      sha256_hash: res.sha256_hash,
      dibekukan_at: res.dibekukan_at,
      dipublikasikan_at: res.dipublikasikan_at,
    });
  }
  return requestWebApi("/api/academic/grades/rapor/bundle", "POST", query);
}

export function notifyWaRaporGateway(body: {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
}): Promise<{
  sukses: true;
  diantrekan: number;
  dilewati_duplikat: number;
  dilewati_tanpa_nomor: number;
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_rapor_notify_wa", { body });
  }
  return requestWebApi("/api/academic/grades/rapor/notify-wa", "POST", body);
}

export function listEraporProfilesGateway(): Promise<{
  items: EraporExportProfileItem[];
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_erapor_list_profiles", {});
  }
  return requestWebApi(
    "/api/academic/grades/erapor/profiles/query",
    "POST",
    {},
  );
}

export function saveEraporProfileGateway(draft: {
  id_profile?: string | null;
  kode_profile: string;
  nama_profile: string;
  jenjang: JenjangProfileErapor;
  versi_template?: string;
  is_aktif?: boolean | number;
  config: EraporProfileConfig;
}): Promise<{ sukses: true; id_profile: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_erapor_save_profile", { draft });
  }
  return requestWebApi(
    "/api/academic/grades/erapor/profiles/save",
    "POST",
    draft,
  );
}

export function deleteEraporProfileGateway(
  idProfile: string,
): Promise<{ sukses: true }> {
  if (isDesktopRuntime()) {
    return invokeDesktop("desktop_grade_erapor_delete_profile", {
      body: { id_profile: idProfile },
    });
  }
  return requestWebApi("/api/academic/grades/erapor/profiles/delete", "POST", {
    id_profile: idProfile,
  });
}
