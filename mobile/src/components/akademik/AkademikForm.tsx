"use client";

import { PilihMapelDropdown } from "@/components/akademik/PilihMapelDropdown";
import {
  createInitialRombelMassalState,
  createInitialRombelSatuanState,
  evaluateRombelMassal,
  RombelMassalFields,
  type RombelMassalState,
  RombelSatuanFields,
  resolveUniqueTingkatOptions,
} from "@/components/akademik/RombelMassalFields";
import { PilihKelasRombelDropdown } from "@/components/nilai/PilihKelasRombelDropdown";
import { PilihCari } from "@/components/ui/PilihCari";
import {
  PRESET_TINGKAT_TEMPLATES,
  parseUnitKeterangan,
  resolveTingkatOptions,
  serializeUnitKeterangan,
} from "@/lib/constants/academic-levels";
import type {
  GuruMapelInput,
  JurusanInput,
  MapelInput,
  RombelInput,
  TahunAjaranInput,
  UnitInput,
} from "@/lib/gateways/academic";
import {
  FASE_ROMBEL,
  type FaseRombel,
  JENJANG_UNIT,
  type JenjangUnit,
  labelKelompokMapel,
  validateKodeMapelDapodik,
  validateUrutanCetakRapor,
} from "@/lib/validations/jenjang";
import { susunKombinasiPenugasan } from "@/lib/validations/penugasan-guru";
import {
  filterJurusanByUnit,
  MAX_ROMBEL_BATCH,
  parseRombelToSatuanState,
  type RombelSatuanState,
} from "@/lib/validations/rombel";

/*
 * Formulir master akademik untuk Mobile — padanan modal formulir di
 * `web-desktop/src/app/akademik/page.tsx`. Sengaja di `components/`, bukan
 * `lib/`: `mobile/src/lib` adalah salinan hasil generate dari `web-desktop`.
 *
 * Isian angka disimpan sebagai string selama diketik (supaya kolom boleh
 * kosong sementara), lalu diubah dan divalidasi sekali di `toAcademicInput`.
 */

export type AcademicKind =
  | "tahun_ajaran"
  | "unit"
  | "rombel"
  | "mapel"
  | "jurusan"
  | "penugasan";

export const KELOMPOK_MAPEL = [
  "Wajib",
  "Peminatan",
  "Muatan Lokal",
  "Kejuruan",
] as const;
type KelompokMapel = (typeof KELOMPOK_MAPEL)[number];

export type AcademicDraft =
  | {
      kind: "tahun_ajaran";
      id?: string;
      nama_tahun: string;
      semester: "Ganjil" | "Genap";
      tanggal_mulai: string;
      tanggal_selesai: string;
      is_aktif: number;
    }
  | {
      kind: "unit";
      id?: string;
      nama_unit: string;
      keterangan: string;
      urutan: string;
      status_aktif: number;
      jenjang: string;
    }
  | {
      kind: "jurusan";
      id?: string;
      kode_jurusan: string;
      nama_jurusan: string;
      deskripsi: string;
      is_aktif: number;
      /** "" = berlaku di semua unit (v58). */
      id_unit: string;
    }
  | {
      kind: "rombel";
      id?: string;
      mode?: "massal" | "satuan";
      massal?: RombelMassalState;
      satuan?: RombelSatuanState;
      id_tahun_ajaran: string;
      tingkat: string;
      id_jurusan: string;
      nama_rombel: string;
      id_wali_kelas: string;
      kapasitas: string;
      ruang_kelas: string;
      is_aktif: number;
      /** "" = belum diatur, ikut pengaturan sekolah (v60). */
      id_unit: string;
      fase: string;
    }
  | {
      kind: "mapel";
      id?: string;
      kode_mapel: string;
      nama_mapel: string;
      /** Tidak ditampilkan di formulir (sama dengan Web); dipertahankan saat mengubah. */
      tingkat: number | null;
      kelompok: KelompokMapel;
      beban_jam: string;
      kkm: string;
      is_aktif: number;
      /** "" = berlaku di semua unit (v60). */
      id_unit: string;
      kode_mapel_dapodik: string;
      urutan_cetak_rapor: string;
    }
  | {
      kind: "penugasan";
      id?: string;
      id_tahun_ajaran: string;
      id_rombel?: string;
      id_mapel?: string;
      id_guru: string;
      mapelIds: string[];
      rombelIds: string[];
    };

export const KIND_LABEL: Record<AcademicKind, string> = {
  tahun_ajaran: "Tahun Ajaran",
  unit: "Unit Satuan Pendidikan",
  rombel: "Rombel",
  mapel: "Mata Pelajaran",
  jurusan: "Jurusan",
  penugasan: "Penugasan Guru",
};

type AcademicInput =
  | { kind: "tahun_ajaran"; input: TahunAjaranInput }
  | { kind: "unit"; input: UnitInput }
  | { kind: "jurusan"; input: JurusanInput }
  | { kind: "rombel"; input: RombelInput }
  | { kind: "rombel_batch"; inputs: RombelInput[] }
  | { kind: "mapel"; input: MapelInput }
  | { kind: "penugasan"; input: GuruMapelInput }
  | {
      kind: "penugasan_batch";
      inputs: GuruMapelInput[];
      sudahSama: number;
      bentrok: number;
    };

export interface AcademicInputContext {
  unit?: Record<string, unknown>[];
  jurusan?: Record<string, unknown>[];
  rombel?: Record<string, unknown>[];
  penugasan?: Record<string, unknown>[];
}

function wholeNumberIn(value: string, min: number, max: number) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** Validasi + konversi ke bentuk gateway. Mengembalikan pesan galat bila tidak sah. */
export function toAcademicInput(
  draft: AcademicDraft,
  context?: AcademicInputContext,
): AcademicInput | { error: string } {
  switch (draft.kind) {
    case "tahun_ajaran": {
      if (!draft.nama_tahun.trim())
        return { error: "Nama tahun ajaran wajib diisi." };
      if (!draft.tanggal_mulai || !draft.tanggal_selesai)
        return { error: "Tanggal mulai dan selesai wajib diisi." };
      if (draft.tanggal_mulai > draft.tanggal_selesai)
        return { error: "Tanggal mulai harus sebelum tanggal selesai." };
      return {
        kind: draft.kind,
        input: {
          id_tahun_ajaran: draft.id,
          nama_tahun: draft.nama_tahun.trim(),
          semester: draft.semester,
          tanggal_mulai: draft.tanggal_mulai,
          tanggal_selesai: draft.tanggal_selesai,
          is_aktif: draft.is_aktif,
        },
      };
    }
    case "unit": {
      if (!draft.nama_unit.trim()) return { error: "Nama unit wajib diisi." };
      const urutan = wholeNumberIn(draft.urutan || "0", 0, 999);
      if (urutan === null)
        return { error: "Urutan tampil harus bilangan bulat 0–999." };
      return {
        kind: draft.kind,
        input: {
          id_unit: draft.id,
          nama_unit: draft.nama_unit.trim(),
          keterangan: draft.keterangan.trim() || null,
          urutan,
          status_aktif: draft.status_aktif,
          jenjang: (draft.jenjang.trim() || null) as JenjangUnit | null,
        },
      };
    }
    case "jurusan": {
      if (!draft.kode_jurusan.trim() || !draft.nama_jurusan.trim())
        return { error: "Kode dan nama jurusan wajib diisi." };
      return {
        kind: draft.kind,
        input: {
          id_jurusan: draft.id,
          kode_jurusan: draft.kode_jurusan.trim().toUpperCase(),
          nama_jurusan: draft.nama_jurusan.trim(),
          deskripsi: draft.deskripsi.trim() || null,
          is_aktif: draft.is_aktif,
          id_unit: draft.id_unit || null,
        },
      };
    }
    case "rombel": {
      if (!draft.id_tahun_ajaran)
        return { error: "Pilih tahun ajaran rombel ini." };
      const kapasitas = wholeNumberIn(draft.kapasitas, 1, 60);
      if (kapasitas === null)
        return { error: "Kapasitas harus bilangan bulat 1–60." };
      if (!draft.id && draft.mode === "massal") {
        const unitList = context?.unit ?? [];
        const jurusanList = context?.jurusan ?? [];
        const existingNames = (context?.rombel ?? [])
          .filter(
            (r) => String(r.id_tahun_ajaran ?? "") === draft.id_tahun_ajaran,
          )
          .map((r) => String(r.nama_rombel ?? ""));
        const massalState =
          draft.massal ??
          createInitialRombelMassalState(unitList, draft.id_unit || null);
        const evalRes = evaluateRombelMassal(
          massalState,
          unitList,
          jurusanList,
          draft.id_unit || null,
          existingNames,
        );
        if (evalRes.result.error) {
          return { error: evalRes.result.error };
        }
        if (evalRes.melebihiBatasAktif) {
          return {
            error: `Maksimal ${MAX_ROMBEL_BATCH} rombel dalam sekali simpan.`,
          };
        }
        if (evalRes.aktifBaru.length === 0) {
          return { error: "Tidak ada rombel baru yang siap dibuat." };
        }
        return {
          kind: "rombel_batch",
          inputs: evalRes.aktifBaru.map((item) => ({
            id_tahun_ajaran: draft.id_tahun_ajaran,
            tingkat: item.tingkat,
            id_jurusan: item.id_jurusan,
            nama_rombel: item.nama_rombel,
            id_wali_kelas: null,
            kapasitas,
            ruang_kelas: null,
            is_aktif: 1,
            id_unit: draft.id_unit || null,
            fase: null,
          })),
        };
      }
      if (!draft.nama_rombel.trim())
        return { error: "Nama rombel wajib diisi." };
      return {
        kind: draft.kind,
        input: {
          id_rombel: draft.id,
          id_tahun_ajaran: draft.id_tahun_ajaran,
          tingkat: Number(draft.tingkat),
          id_jurusan: draft.id_jurusan || null,
          nama_rombel: draft.nama_rombel.trim(),
          id_wali_kelas: draft.id_wali_kelas || null,
          kapasitas,
          ruang_kelas: draft.ruang_kelas.trim() || null,
          is_aktif: draft.is_aktif,
          id_unit: draft.id_unit || null,
          fase: (draft.fase.trim() || null) as FaseRombel | null,
        },
      };
    }
    case "mapel": {
      if (!draft.kode_mapel.trim() || !draft.nama_mapel.trim())
        return { error: "Kode dan nama mata pelajaran wajib diisi." };
      const bebanJam = wholeNumberIn(draft.beban_jam, 1, 10);
      if (bebanJam === null)
        return { error: "Beban jam harus bilangan bulat 1–10 JP." };
      const kkm = wholeNumberIn(draft.kkm, 50, 100);
      if (kkm === null) return { error: "KKM harus bilangan bulat 50–100." };
      const dapodikRes = validateKodeMapelDapodik(draft.kode_mapel_dapodik);
      if (!dapodikRes.ok) return { error: dapodikRes.error };
      const urutanRapor = wholeNumberIn(
        draft.urutan_cetak_rapor || "0",
        0,
        999,
      );
      if (urutanRapor === null) {
        return {
          error: "Urutan cetak rapor harus bilangan bulat 0 sampai 999.",
        };
      }
      const urutanCetakRes = validateUrutanCetakRapor(urutanRapor);
      if (!urutanCetakRes.ok) return { error: urutanCetakRes.error };
      return {
        kind: draft.kind,
        input: {
          id_mapel: draft.id,
          kode_mapel: draft.kode_mapel.trim().toUpperCase(),
          nama_mapel: draft.nama_mapel.trim(),
          tingkat: draft.tingkat,
          kelompok: draft.kelompok,
          beban_jam: bebanJam,
          kkm,
          is_aktif: draft.is_aktif,
          id_unit: draft.id_unit || null,
          kode_mapel_dapodik: dapodikRes.value,
          urutan_cetak_rapor: urutanCetakRes.value,
        },
      };
    }
    case "penugasan": {
      if (draft.id) {
        if (
          !draft.id_tahun_ajaran ||
          !draft.id_rombel ||
          !draft.id_mapel ||
          !draft.id_guru
        ) {
          return {
            error:
              "Tahun ajaran, rombel, mata pelajaran, dan guru pengampu wajib dipilih.",
          };
        }
        return {
          kind: "penugasan",
          input: {
            id_penugasan: draft.id,
            id_tahun_ajaran: draft.id_tahun_ajaran,
            id_rombel: draft.id_rombel,
            id_mapel: draft.id_mapel,
            id_guru: draft.id_guru,
          },
        };
      }
      if (!draft.id_tahun_ajaran || !draft.id_guru) {
        return { error: "Tahun ajaran dan guru pengampu wajib dipilih." };
      }
      if (draft.mapelIds.length === 0 || draft.rombelIds.length === 0) {
        return { error: "Pilih minimal 1 mata pelajaran dan 1 rombel." };
      }
      const kombinasi = susunKombinasiPenugasan({
        idTahunAjaran: draft.id_tahun_ajaran,
        idGuru: draft.id_guru,
        mapelIds: draft.mapelIds,
        rombelIds: draft.rombelIds,
        penugasanSaatIni: context?.penugasan ?? [],
      });
      if (kombinasi.akanDibuat.length === 0) {
        const alasan =
          kombinasi.bentrokGuruLain.length > 0
            ? `${kombinasi.bentrokGuruLain.length} pasangan sudah diampu guru lain.`
            : `${kombinasi.sudahSama} pasangan sudah ditugaskan ke guru ini.`;
        return { error: alasan };
      }
      return {
        kind: "penugasan_batch",
        inputs: kombinasi.akanDibuat,
        sudahSama: kombinasi.sudahSama,
        bentrok: kombinasi.bentrokGuruLain.length,
      };
    }
  }
}

const INPUT =
  "min-h-11 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white outline-none focus:border-sky-400 disabled:opacity-60";
const LABEL = "mb-1 block text-[11px] font-semibold text-slate-400";

type Rows = Record<string, unknown>[];

export interface AcademicFormOptions {
  tahunAjaran: Rows;
  jurusan: Rows;
  rombel: Rows;
  mapel: Rows;
  guru: Rows;
  unit?: Rows;
  penugasan?: Rows;
}

function ActiveToggle({
  id,
  checked,
  label,
  hint,
  onChange,
}: {
  id: string;
  checked: boolean;
  label: string;
  hint: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex items-start gap-3 rounded-xl border border-white/10 bg-slate-950/60 p-3"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 accent-sky-500"
      />
      <span>
        <span className="block text-xs font-bold text-slate-200">{label}</span>
        <span className="block text-[10px] leading-4 text-slate-500">
          {hint}
        </span>
      </span>
    </label>
  );
}

export function AkademikFormFields({
  draft,
  options,
  onChange,
}: {
  draft: AcademicDraft;
  options: AcademicFormOptions;
  onChange: (draft: AcademicDraft) => void;
}) {
  switch (draft.kind) {
    case "tahun_ajaran":
      return (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="ak-ta-nama" className={LABEL}>
                Tahun ajaran
              </label>
              <input
                id="ak-ta-nama"
                value={draft.nama_tahun}
                onChange={(e) =>
                  onChange({ ...draft, nama_tahun: e.target.value })
                }
                placeholder="2026/2027"
                required
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="ak-ta-semester" className={LABEL}>
                Semester
              </label>
              <select
                id="ak-ta-semester"
                value={draft.semester}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    semester: e.target.value === "Genap" ? "Genap" : "Ganjil",
                  })
                }
                className={INPUT}
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
            <div>
              <label htmlFor="ak-ta-mulai" className={LABEL}>
                Mulai
              </label>
              <input
                id="ak-ta-mulai"
                type="date"
                value={draft.tanggal_mulai}
                onChange={(e) =>
                  onChange({ ...draft, tanggal_mulai: e.target.value })
                }
                required
                className={`${INPUT} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ak-ta-selesai" className={LABEL}>
                Selesai
              </label>
              <input
                id="ak-ta-selesai"
                type="date"
                value={draft.tanggal_selesai}
                onChange={(e) =>
                  onChange({ ...draft, tanggal_selesai: e.target.value })
                }
                required
                className={`${INPUT} font-mono`}
              />
            </div>
          </div>
          {draft.id ? null : (
            <ActiveToggle
              id="ak-ta-aktif"
              checked={draft.is_aktif === 1}
              label="Langsung jadikan tahun ajaran aktif"
              hint="Tahun ajaran aktif yang lama otomatis dinonaktifkan di semua perangkat. Biarkan mati bila Anda hanya menyiapkan tahun depan."
              onChange={(checked) =>
                onChange({ ...draft, is_aktif: checked ? 1 : 0 })
              }
            />
          )}
        </>
      );
    case "unit": {
      const parsedUnit = parseUnitKeterangan(draft.keterangan);
      return (
        <>
          <div>
            <label htmlFor="ak-unit-nama" className={LABEL}>
              Nama unit
            </label>
            <input
              id="ak-unit-nama"
              value={draft.nama_unit}
              onChange={(e) =>
                onChange({ ...draft, nama_unit: e.target.value })
              }
              placeholder="TK / SD / SMP / SMK / Kuliah"
              required
              className={INPUT}
            />
            <p className="mt-1 text-xs text-slate-500">
              Nama inilah yang tersimpan pada data personil. Mengubahnya ikut
              memindahkan semua personil yang memakai unit ini.
            </p>
          </div>

          <div>
            <label htmlFor="ak-unit-jenjang" className={LABEL}>
              Jenjang Pendidikan (Kurikulum &amp; e-Rapor)
            </label>
            <select
              id="ak-unit-jenjang"
              value={draft.jenjang}
              onChange={(e) => onChange({ ...draft, jenjang: e.target.value })}
              className={INPUT}
            >
              <option value="">Belum diatur (mode kompatibilitas)</option>
              {JENJANG_UNIT.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ak-unit-ket" className={LABEL}>
              Deskripsi / Catatan Unit (opsional)
            </label>
            <input
              id="ak-unit-ket"
              value={parsedUnit.deskripsi}
              onChange={(e) =>
                onChange({
                  ...draft,
                  keterangan: serializeUnitKeterangan(
                    e.target.value,
                    parsedUnit.daftar_tingkat,
                  ),
                })
              }
              placeholder="cth: Satuan Pendidikan Kejuruan"
              className={INPUT}
            />
          </div>

          {/* Sub-panel Tingkat Kelas */}
          <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-900/60 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-sky-400">
                Tingkat / Kelas di Unit Ini
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {parsedUnit.daftar_tingkat.length} Tingkat
              </span>
            </div>

            {parsedUnit.daftar_tingkat.length === 0 ? (
              <p className="text-[11px] italic text-slate-500">
                Belum ada tingkat. Pilih template cepat di bawah untuk mengisi.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {parsedUnit.daftar_tingkat.map((t) => (
                  <span
                    key={t.tingkat}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/20 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-300"
                  >
                    <span>{t.nama}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = parsedUnit.daftar_tingkat.filter(
                          (item) => item.tingkat !== t.tingkat,
                        );
                        onChange({
                          ...draft,
                          keterangan: serializeUnitKeterangan(
                            parsedUnit.deskripsi,
                            next,
                          ),
                        });
                      }}
                      className="text-rose-400 active:scale-90"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Template Cepat */}
            <div className="flex flex-col gap-1 border-t border-white/5 pt-2">
              <span className="text-[10px] text-slate-400">
                Bantu isi cepat:
              </span>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["tk", "TK"],
                    ["sd", "SD"],
                    ["smp", "SMP"],
                    ["sma", "SMA"],
                    ["smk", "SMK"],
                    ["smk_4th", "SMK 4Th"],
                    ["kuliah", "Kuliah"],
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      const tpl = PRESET_TINGKAT_TEMPLATES[key];
                      if (!tpl) return;
                      const map = new Map<number, string>();
                      for (const item of parsedUnit.daftar_tingkat)
                        map.set(item.tingkat, item.nama);
                      for (const item of tpl.tingkat) {
                        if (!map.has(item.tingkat))
                          map.set(item.tingkat, item.nama);
                      }
                      const next = Array.from(map.entries())
                        .map(([tingkat, nama]) => ({ tingkat, nama }))
                        .sort((a, b) => a.tingkat - b.tingkat);
                      onChange({
                        ...draft,
                        jenjang: tpl.jenjang,
                        keterangan: serializeUnitKeterangan(
                          parsedUnit.deskripsi,
                          next,
                        ),
                      });
                    }}
                    className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300 active:bg-white/10"
                  >
                    +{lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="ak-unit-urut" className={LABEL}>
              Urutan
            </label>
            <input
              id="ak-unit-urut"
              type="number"
              min={0}
              value={draft.urutan}
              onChange={(e) => onChange({ ...draft, urutan: e.target.value })}
              className={INPUT}
            />
          </div>

          {draft.id ? (
            <ActiveToggle
              id="ak-unit-aktif"
              checked={draft.status_aktif === 1}
              label="Unit aktif"
              hint="Unit nonaktif tidak muncul di dropdown formulir personil, tetapi data lama tetap utuh."
              onChange={(checked) =>
                onChange({ ...draft, status_aktif: checked ? 1 : 0 })
              }
            />
          ) : null}
        </>
      );
    }
    case "jurusan":
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="ak-jur-kode" className={LABEL}>
                Kode
              </label>
              <input
                id="ak-jur-kode"
                value={draft.kode_jurusan}
                onChange={(e) =>
                  onChange({ ...draft, kode_jurusan: e.target.value })
                }
                placeholder="TKJ"
                autoCapitalize="characters"
                required
                className={`${INPUT} font-mono uppercase`}
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="ak-jur-nama" className={LABEL}>
                Nama jurusan
              </label>
              <input
                id="ak-jur-nama"
                value={draft.nama_jurusan}
                onChange={(e) =>
                  onChange({ ...draft, nama_jurusan: e.target.value })
                }
                required
                className={INPUT}
              />
            </div>
          </div>
          <div>
            <label htmlFor="ak-jur-deskripsi" className={LABEL}>
              Deskripsi (opsional)
            </label>
            <input
              id="ak-jur-deskripsi"
              value={draft.deskripsi}
              onChange={(e) =>
                onChange({ ...draft, deskripsi: e.target.value })
              }
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="ak-jur-unit" className={LABEL}>
              Unit
            </label>
            <PilihCari
              id="ak-jur-unit"
              value={draft.id_unit}
              onChange={(e) => onChange({ ...draft, id_unit: e.target.value })}
              className={INPUT}
            >
              <option value="">Semua unit</option>
              {(options.unit ?? []).map((u) => (
                <option key={String(u.id_unit)} value={String(u.id_unit)}>
                  {String(u.nama_unit)}
                </option>
              ))}
            </PilihCari>
            <p className="mt-1 text-[11px] text-slate-400">
              Formulir PMB hanya menawarkan jurusan ini kepada pendaftar unit
              tersebut.
            </p>
          </div>
          {draft.id ? (
            <ActiveToggle
              id="ak-jur-aktif"
              checked={draft.is_aktif === 1}
              label="Jurusan aktif"
              hint="Nonaktifkan alih-alih menghapus bila jurusan masih dipakai rombel."
              onChange={(checked) =>
                onChange({ ...draft, is_aktif: checked ? 1 : 0 })
              }
            />
          ) : null}
        </>
      );
    case "rombel": {
      const unitList = options.unit ?? [];
      const isMassal = !draft.id && draft.mode === "massal";
      const existingNames = options.rombel
        .filter(
          (r) =>
            String(r.id_tahun_ajaran ?? "") === draft.id_tahun_ajaran &&
            (!draft.id || String(r.id_rombel ?? "") !== draft.id),
        )
        .map((r) => String(r.nama_rombel ?? ""));
      const massalState =
        draft.massal ??
        createInitialRombelMassalState(unitList, draft.id_unit || null);
      const satuanState =
        draft.satuan ??
        parseRombelToSatuanState(
          {
            tingkat: draft.tingkat,
            id_jurusan: draft.id_jurusan,
            nama_rombel: draft.nama_rombel,
            id_unit: draft.id_unit || null,
          },
          resolveUniqueTingkatOptions(unitList, draft.id_unit || null),
          options.jurusan,
        );

      const handleUnitChange = (nextUnit: string) => {
        const nextTingkatOpts = resolveTingkatOptions(
          unitList,
          nextUnit || "all",
        );
        const nextJurusanIds = new Set(
          filterJurusanByUnit(options.jurusan, nextUnit || null).map((j) =>
            String(j.id_jurusan ?? ""),
          ),
        );
        const tingkatCocok = nextTingkatOpts.some(
          (opt) => String(opt.tingkat) === draft.tingkat,
        );
        const nextTingkat =
          !draft.id && !tingkatCocok && nextTingkatOpts[0]
            ? String(nextTingkatOpts[0].tingkat)
            : draft.tingkat;
        const nextJurusan =
          !draft.id && draft.id_jurusan && !nextJurusanIds.has(draft.id_jurusan)
            ? ""
            : draft.id_jurusan;
        const freshMassal = createInitialRombelMassalState(
          unitList,
          nextUnit || null,
        );
        onChange({
          ...draft,
          id_unit: nextUnit,
          tingkat: nextTingkat,
          id_jurusan: nextJurusan,
          satuan: {
            ...satuanState,
            tingkat: Number(nextTingkat) || 10,
            tingkatManual: nextTingkatOpts.length === 0,
            idJurusan: nextJurusan,
          },
          massal: {
            ...massalState,
            tingkatDipilih: freshMassal.tingkatDipilih,
            formatTingkat: freshMassal.formatTingkat,
            jurusanDipilih: massalState.jurusanDipilih.filter((id) =>
              nextJurusanIds.has(id),
            ),
            dikecualikan: [],
          },
        });
      };

      return (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="ak-rom-ta" className={LABEL}>
                Tahun ajaran
              </label>
              <PilihCari
                id="ak-rom-ta"
                value={draft.id_tahun_ajaran}
                onChange={(e) =>
                  onChange({ ...draft, id_tahun_ajaran: e.target.value })
                }
                required
                className={INPUT}
              >
                <option value="">-- Pilih --</option>
                {options.tahunAjaran.map((ta) => (
                  <option
                    key={String(ta.id_tahun_ajaran)}
                    value={String(ta.id_tahun_ajaran)}
                  >
                    {String(ta.nama_tahun)} ({String(ta.semester)})
                  </option>
                ))}
              </PilihCari>
            </div>
            <div>
              <label htmlFor="ak-rom-unit" className={LABEL}>
                Unit
              </label>
              <PilihCari
                id="ak-rom-unit"
                value={draft.id_unit}
                onChange={(e) => handleUnitChange(e.target.value)}
                className={INPUT}
              >
                <option value="">Semua / Ikut pengaturan sekolah</option>
                {unitList.map((u) => (
                  <option key={String(u.id_unit)} value={String(u.id_unit)}>
                    {String(u.nama_unit)}
                  </option>
                ))}
              </PilihCari>
              <p className="mt-1 text-[11px] text-slate-400">
                Menyaring tingkat, jurusan, jam pelajaran, dan jadwal bel.
              </p>
            </div>
          </div>

          {!draft.id ? (
            <div
              role="tablist"
              aria-label="Mode pembuatan rombel"
              className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-slate-950/50 p-1"
            >
              {(
                [
                  ["massal", "Buat Massal"],
                  ["satuan", "Buat Satuan"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={(draft.mode ?? "satuan") === mode}
                  onClick={() =>
                    onChange({
                      ...draft,
                      mode,
                      massal:
                        draft.massal ??
                        createInitialRombelMassalState(
                          unitList,
                          draft.id_unit || null,
                        ),
                    })
                  }
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    (draft.mode ?? "satuan") === mode
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-400"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {isMassal ? (
            <>
              <RombelMassalFields
                state={massalState}
                onChange={(next) => onChange({ ...draft, massal: next })}
                unitList={unitList}
                jurusanList={options.jurusan}
                selectedUnitId={draft.id_unit || null}
                existingNames={existingNames}
                idPrefix="ak-rom-massal"
              />
              <div>
                <label htmlFor="ak-rom-kapasitas" className={LABEL}>
                  Kapasitas siswa (untuk semua rombel baru)
                </label>
                <input
                  id="ak-rom-kapasitas"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  step={1}
                  value={draft.kapasitas}
                  onChange={(e) =>
                    onChange({ ...draft, kapasitas: e.target.value })
                  }
                  required
                  className={`${INPUT} font-mono`}
                />
              </div>
            </>
          ) : (
            <>
              <RombelSatuanFields
                state={satuanState}
                onChange={(next, namaTersusun) =>
                  onChange({
                    ...draft,
                    satuan: next,
                    tingkat: String(next.tingkat),
                    id_jurusan: next.idJurusan,
                    nama_rombel: namaTersusun,
                  })
                }
                unitList={unitList}
                jurusanList={options.jurusan}
                selectedUnitId={draft.id_unit || null}
                existingNames={existingNames}
                idPrefix="ak-rom-satuan"
              />
              <div>
                <label htmlFor="ak-rom-wali" className={LABEL}>
                  Wali kelas
                </label>
                <PilihCari
                  id="ak-rom-wali"
                  value={draft.id_wali_kelas}
                  onChange={(e) =>
                    onChange({ ...draft, id_wali_kelas: e.target.value })
                  }
                  className={INPUT}
                >
                  <option value="">Belum ditentukan</option>
                  {options.guru.map((g) => (
                    <option key={String(g.id_guru)} value={String(g.id_guru)}>
                      {String(g.nama || g.id_guru)}
                    </option>
                  ))}
                </PilihCari>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="ak-rom-ruang" className={LABEL}>
                    Ruang kelas
                  </label>
                  <input
                    id="ak-rom-ruang"
                    value={draft.ruang_kelas}
                    onChange={(e) =>
                      onChange({ ...draft, ruang_kelas: e.target.value })
                    }
                    className={INPUT}
                  />
                </div>
                <div>
                  <label htmlFor="ak-rom-kapasitas" className={LABEL}>
                    Kapasitas siswa
                  </label>
                  <input
                    id="ak-rom-kapasitas"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={60}
                    step={1}
                    value={draft.kapasitas}
                    onChange={(e) =>
                      onChange({ ...draft, kapasitas: e.target.value })
                    }
                    required
                    className={`${INPUT} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="ak-rom-fase" className={LABEL}>
                  Fase Kurikulum
                </label>
                <select
                  id="ak-rom-fase"
                  value={draft.fase}
                  onChange={(e) => onChange({ ...draft, fase: e.target.value })}
                  className={INPUT}
                >
                  <option value="">
                    Otomatis dari Jenjang Unit &amp; Tingkat
                  </option>
                  {FASE_ROMBEL.map((f) => (
                    <option key={f} value={f}>
                      Fase {f}
                    </option>
                  ))}
                </select>
              </div>
              {draft.id ? (
                <ActiveToggle
                  id="ak-rom-aktif"
                  checked={draft.is_aktif === 1}
                  label="Rombel aktif"
                  hint="Nonaktifkan alih-alih menghapus bila rombel masih berisi siswa atau riwayat presensi."
                  onChange={(checked) =>
                    onChange({ ...draft, is_aktif: checked ? 1 : 0 })
                  }
                />
              ) : null}
            </>
          )}
        </>
      );
    }
    case "mapel":
      return (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="ak-map-kode" className={LABEL}>
                Kode
              </label>
              <input
                id="ak-map-kode"
                value={draft.kode_mapel}
                onChange={(e) =>
                  onChange({ ...draft, kode_mapel: e.target.value })
                }
                placeholder="MTK"
                autoCapitalize="characters"
                required
                className={`${INPUT} font-mono uppercase`}
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="ak-map-kelompok" className={LABEL}>
                Kelompok
              </label>
              <select
                id="ak-map-kelompok"
                value={draft.kelompok}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    kelompok:
                      KELOMPOK_MAPEL.find((k) => k === e.target.value) ??
                      "Wajib",
                  })
                }
                className={INPUT}
              >
                {KELOMPOK_MAPEL.map((k) => {
                  const unitTerpilih = (options.unit ?? []).find(
                    (u) => String(u.id_unit) === draft.id_unit,
                  );
                  return (
                    <option key={k} value={k}>
                      {labelKelompokMapel(
                        k,
                        unitTerpilih?.jenjang
                          ? String(unitTerpilih.jenjang)
                          : null,
                      )}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="ak-map-nama" className={LABEL}>
              Nama mata pelajaran
            </label>
            <input
              id="ak-map-nama"
              value={draft.nama_mapel}
              onChange={(e) =>
                onChange({ ...draft, nama_mapel: e.target.value })
              }
              required
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="ak-map-unit" className={LABEL}>
              Unit
            </label>
            <PilihCari
              id="ak-map-unit"
              value={draft.id_unit}
              onChange={(e) => onChange({ ...draft, id_unit: e.target.value })}
              className={INPUT}
            >
              <option value="">Semua unit</option>
              {(options.unit ?? []).map((u) => (
                <option key={String(u.id_unit)} value={String(u.id_unit)}>
                  {String(u.nama_unit)}
                </option>
              ))}
            </PilihCari>
            <p className="mt-1 text-[11px] text-slate-400">
              Kode mapel boleh sama di unit berbeda, misalnya IND untuk SMP dan
              SMK.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="ak-map-beban" className={LABEL}>
                Beban (JP/minggu)
              </label>
              <input
                id="ak-map-beban"
                type="number"
                inputMode="numeric"
                min={1}
                max={10}
                step={1}
                value={draft.beban_jam}
                onChange={(e) =>
                  onChange({ ...draft, beban_jam: e.target.value })
                }
                required
                className={`${INPUT} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ak-map-kkm" className={LABEL}>
                KKM
              </label>
              <input
                id="ak-map-kkm"
                type="number"
                inputMode="numeric"
                min={50}
                max={100}
                step={1}
                value={draft.kkm}
                onChange={(e) => onChange({ ...draft, kkm: e.target.value })}
                required
                className={`${INPUT} font-mono`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="ak-map-dapodik" className={LABEL}>
                Kode Dapodik (opsional)
              </label>
              <input
                id="ak-map-dapodik"
                value={draft.kode_mapel_dapodik}
                onChange={(e) =>
                  onChange({ ...draft, kode_mapel_dapodik: e.target.value })
                }
                placeholder="cth: 4001"
                maxLength={40}
                className={`${INPUT} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ak-map-urutan-rapor" className={LABEL}>
                Urutan cetak rapor
              </label>
              <input
                id="ak-map-urutan-rapor"
                type="number"
                inputMode="numeric"
                min={0}
                max={999}
                step={1}
                value={draft.urutan_cetak_rapor}
                onChange={(e) =>
                  onChange({ ...draft, urutan_cetak_rapor: e.target.value })
                }
                className={`${INPUT} font-mono`}
              />
            </div>
          </div>
          {draft.id ? (
            <ActiveToggle
              id="ak-map-aktif"
              checked={draft.is_aktif === 1}
              label="Mata pelajaran aktif"
              hint="Nonaktifkan alih-alih menghapus bila mapel masih punya penugasan atau riwayat presensi."
              onChange={(checked) =>
                onChange({ ...draft, is_aktif: checked ? 1 : 0 })
              }
            />
          ) : null}
        </>
      );
    case "penugasan": {
      const ta = options.tahunAjaran.find(
        (t) => String(t.id_tahun_ajaran) === draft.id_tahun_ajaran,
      );
      if (draft.id) {
        const bentrok = (options.penugasan ?? []).find(
          (row) =>
            String(row.id_penugasan ?? "") !== draft.id &&
            String(row.id_tahun_ajaran ?? "").trim() ===
              draft.id_tahun_ajaran.trim() &&
            String(row.id_rombel ?? "").trim() ===
              (draft.id_rombel ?? "").trim() &&
            String(row.id_mapel ?? "").trim() === (draft.id_mapel ?? "").trim(),
        );
        return (
          <>
            <p className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5 text-[11px] text-slate-400">
              Tahun ajaran:{" "}
              <strong className="text-slate-200">
                {ta ? `${String(ta.nama_tahun)} (${String(ta.semester)})` : "-"}
              </strong>
            </p>
            <div>
              <label htmlFor="ak-pen-edit-rombel" className={LABEL}>
                Rombel / Kelas
              </label>
              <PilihCari
                id="ak-pen-edit-rombel"
                value={draft.id_rombel ?? ""}
                onChange={(e) =>
                  onChange({ ...draft, id_rombel: e.target.value })
                }
                required
                className={INPUT}
              >
                <option value="">-- Pilih rombel --</option>
                {options.rombel.map((r) => (
                  <option key={String(r.id_rombel)} value={String(r.id_rombel)}>
                    {String(r.nama_rombel)}
                  </option>
                ))}
              </PilihCari>
            </div>
            <div>
              <label htmlFor="ak-pen-edit-mapel" className={LABEL}>
                Mata pelajaran
              </label>
              <PilihCari
                id="ak-pen-edit-mapel"
                value={draft.id_mapel ?? ""}
                onChange={(e) =>
                  onChange({ ...draft, id_mapel: e.target.value })
                }
                required
                className={INPUT}
              >
                <option value="">-- Pilih mapel --</option>
                {options.mapel.map((m) => (
                  <option key={String(m.id_mapel)} value={String(m.id_mapel)}>
                    {String(m.nama_mapel)} ({String(m.beban_jam)} JP)
                  </option>
                ))}
              </PilihCari>
            </div>
            <div>
              <label htmlFor="ak-pen-edit-guru" className={LABEL}>
                Guru pengampu
              </label>
              <PilihCari
                id="ak-pen-edit-guru"
                value={draft.id_guru}
                onChange={(e) =>
                  onChange({ ...draft, id_guru: e.target.value })
                }
                required
                className={INPUT}
              >
                <option value="">-- Pilih guru --</option>
                {options.guru.map((g) => (
                  <option key={String(g.id_guru)} value={String(g.id_guru)}>
                    {String(g.nama || g.id_guru)}
                  </option>
                ))}
              </PilihCari>
            </div>
            {bentrok ? (
              <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-2.5 text-[11px] text-amber-200">
                Pasangan rombel &amp; mapel ini sudah diampu oleh{" "}
                <strong>
                  {String(bentrok.nama_guru ?? bentrok.id_guru ?? "guru lain")}
                </strong>
                .
              </p>
            ) : null}
            <p className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5 text-[11px] leading-4 text-slate-400">
              Mengubah guru pengampu memperbarui hak akses nilai/TP dan
              spesialisasi guru, tanpa mengubah slot jadwal yang sudah ada.
            </p>
          </>
        );
      }
      const mapelSet = new Set(draft.mapelIds);
      const rombelSet = new Set(draft.rombelIds);
      const kombinasi = susunKombinasiPenugasan({
        idTahunAjaran: draft.id_tahun_ajaran,
        idGuru: draft.id_guru,
        mapelIds: draft.mapelIds,
        rombelIds: draft.rombelIds,
        penugasanSaatIni: options.penugasan ?? [],
      });
      return (
        <>
          <p className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5 text-[11px] text-slate-400">
            Tahun ajaran:{" "}
            <strong className="text-slate-200">
              {ta ? `${String(ta.nama_tahun)} (${String(ta.semester)})` : "-"}
            </strong>{" "}
            — mengikuti filter di tab Rombel.
          </p>
          <div>
            <label htmlFor="ak-pen-guru" className={LABEL}>
              Guru pengampu
            </label>
            <PilihCari
              id="ak-pen-guru"
              value={draft.id_guru}
              onChange={(e) => onChange({ ...draft, id_guru: e.target.value })}
              required
              className={INPUT}
            >
              <option value="">-- Pilih guru --</option>
              {options.guru.map((g) => (
                <option key={String(g.id_guru)} value={String(g.id_guru)}>
                  {String(g.nama || g.id_guru)}
                </option>
              ))}
            </PilihCari>
          </div>
          <PilihMapelDropdown
            id="ak-pen-mapel-banyak"
            label="Mata pelajaran (boleh lebih dari satu)"
            mapelList={options.mapel}
            onChange={(next) => onChange({ ...draft, mapelIds: [...next] })}
            terpilih={mapelSet}
          />
          <PilihKelasRombelDropdown
            id="ak-pen-rombel-banyak"
            label="Kelas & Rombel (boleh lintas jenjang)"
            onChange={(next) => onChange({ ...draft, rombelIds: [...next] })}
            pesanKosong="Belum ada rombel pada tahun ajaran yang dipilih."
            rombelList={options.rombel}
            terpilih={rombelSet}
          />
          {kombinasi.totalDipilih > 0 ? (
            <div className="space-y-1 rounded-xl border border-white/10 bg-slate-950/60 p-2.5 text-[11px] text-slate-300">
              <p>
                Pratinjau:{" "}
                <strong className="text-sky-300">
                  {kombinasi.akanDibuat.length} penugasan baru
                </strong>{" "}
                dari {kombinasi.totalDipilih} pasangan.
              </p>
              {kombinasi.sudahSama > 0 ? (
                <p className="text-slate-400">
                  {kombinasi.sudahSama} sudah sama (dilewati).
                </p>
              ) : null}
              {kombinasi.bentrokGuruLain.length > 0 ? (
                <p className="text-amber-300">
                  {kombinasi.bentrokGuruLain.length} diampu guru lain (tidak
                  ditimpa).
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      );
    }
  }
}
