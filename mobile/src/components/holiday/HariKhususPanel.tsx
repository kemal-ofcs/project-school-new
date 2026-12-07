"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import {
  getDaftarHariKhusus,
  simpanDaftarHariKhusus,
} from "@/lib/gateways/special-days";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import {
  type HariKhususItem,
  MAKS_JAM_KE_HARI_KHUSUS,
  type ModeKbmHariKhusus,
  type TargetPulangKhusus,
  validasiDaftarHariKhusus,
} from "@/lib/validations/hari-khusus";

interface HariKhususPanelProps {
  canManage: boolean;
}

interface FormState {
  id: string | null;
  nama: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  mode_kbm: ModeKbmHariKhusus;
  maks_jam_ke: string;
  jam_pulang_khusus: string;
  target_pulang: TargetPulangKhusus;
}

const EMPTY_FORM: FormState = {
  id: null,
  nama: "",
  tanggal_mulai: "",
  tanggal_selesai: "",
  mode_kbm: "ujian",
  maks_jam_ke: "",
  jam_pulang_khusus: "",
  target_pulang: "semua",
};

function labelTarget(target: TargetPulangKhusus): string {
  switch (target) {
    case "siswa":
      return "Siswa saja";
    case "pegawai":
      return "Pegawai/Guru saja";
    default:
      return "Semua (Siswa & Pegawai)";
  }
}

export function HariKhususPanel({ canManage }: HariKhususPanelProps) {
  const baseId = useId();
  const [items, setItems] = useState<HariKhususItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const isSubmittingRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const data = await getDaftarHariKhusus();
      setItems(data);
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat hari khusus.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeSyncCompleted(() => {
      void loadData();
    });
  }, [loadData]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setFeedback(null);
  };

  const openEdit = (item: HariKhususItem) => {
    setForm({
      id: item.id,
      nama: item.nama,
      tanggal_mulai: item.tanggal_mulai,
      tanggal_selesai: item.tanggal_selesai,
      mode_kbm: item.mode_kbm,
      maks_jam_ke: item.maks_jam_ke !== null ? String(item.maks_jam_ke) : "",
      jam_pulang_khusus: item.jam_pulang_khusus ?? "",
      target_pulang: item.target_pulang,
    });
    setFormOpen(true);
    setFeedback(null);
  };

  const persistList = async (
    nextItems: HariKhususItem[],
    successMsg: string,
  ) => {
    if (isSubmittingRef.current) return;
    const valid = validasiDaftarHariKhusus(nextItems);
    if (!valid.ok) {
      setFeedback({ tone: "error", message: valid.error });
      return;
    }
    isSubmittingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await simpanDaftarHariKhusus(valid.data);
      setItems(res.items);
      setFormOpen(false);
      setConfirmDeleteId(null);
      setFeedback({ tone: "success", message: successMsg });
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menyimpan hari khusus.",
      });
    } finally {
      setSaving(false);
      isSubmittingRef.current = false;
    }
  };

  const handleSaveForm = async () => {
    const id =
      form.id ||
      `hk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const parsedMaks =
      form.mode_kbm === "ujian" && form.maks_jam_ke.trim() !== ""
        ? Number(form.maks_jam_ke.trim())
        : null;
    if (
      parsedMaks !== null &&
      (!Number.isInteger(parsedMaks) ||
        parsedMaks < 1 ||
        parsedMaks > MAKS_JAM_KE_HARI_KHUSUS)
    ) {
      setFeedback({
        tone: "error",
        message: `Batas jam maksimal harus bilangan bulat 1–${MAKS_JAM_KE_HARI_KHUSUS}.`,
      });
      return;
    }

    const candidate: HariKhususItem = {
      id,
      nama: form.nama.trim(),
      tanggal_mulai: form.tanggal_mulai.trim(),
      tanggal_selesai: (form.tanggal_selesai || form.tanggal_mulai).trim(),
      mode_kbm: form.mode_kbm,
      maks_jam_ke: parsedMaks,
      jam_pulang_khusus: form.jam_pulang_khusus.trim() || null,
      target_pulang: form.target_pulang,
    };

    const nextItems = form.id
      ? items.map((item) => (item.id === form.id ? candidate : item))
      : [...items, candidate];

    await persistList(
      nextItems,
      form.id
        ? `Hari khusus "${candidate.nama}" diperbarui.`
        : `Hari khusus "${candidate.nama}" ditambahkan.`,
    );
  };

  const handleDelete = async (item: HariKhususItem) => {
    const nextItems = items.filter((entry) => entry.id !== item.id);
    await persistList(nextItems, `Hari khusus "${item.nama}" dihapus.`);
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon name="calendar" className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Hari Khusus (Mode Ujian &amp; Pulang Cepat)
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Atur masa ujian (melonggarkan kunci jadwal KBM untuk pengawas lintas
            mapel dan otomatis dibaca HR Kinerja sebagai hari tanpa KBM reguler)
            serta jam pulang khusus yang tidak memicu status{" "}
            <em>Pulang Lebih Awal</em> maupun lembur palsu.
          </p>
        </div>
        {canManage && !formOpen ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-sky-500 transition-colors"
          >
            <Icon name="plus" className="h-3.5 w-3.5" />
            Tambah Hari Khusus
          </button>
        ) : null}
      </div>

      {feedback ? (
        <div
          role="alert"
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            feedback.tone === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/40 bg-rose-500/10 text-rose-300"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pemberitahuan"
            className="text-slate-400 hover:text-slate-200"
          >
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {formOpen && canManage ? (
        <div className="rounded-lg border border-slate-700/80 bg-slate-950/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              {form.id ? "Sunting Hari Khusus" : "Tambah Hari Khusus"}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Batal
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-1">
              <label
                htmlFor={`${baseId}-nama`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Nama Kegiatan
              </label>
              <input
                id={`${baseId}-nama`}
                type="text"
                maxLength={80}
                placeholder="Contoh: PAS Ganjil / Pulang Cepat Ramadan"
                value={form.nama}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, nama: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${baseId}-mulai`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Tanggal Mulai
              </label>
              <input
                id={`${baseId}-mulai`}
                type="date"
                value={form.tanggal_mulai}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    tanggal_mulai: e.target.value,
                    tanggal_selesai:
                      prev.tanggal_selesai &&
                      prev.tanggal_selesai >= e.target.value
                        ? prev.tanggal_selesai
                        : e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${baseId}-selesai`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Tanggal Selesai
              </label>
              <input
                id={`${baseId}-selesai`}
                type="date"
                value={form.tanggal_selesai}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    tanggal_selesai: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${baseId}-mode`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Mode Presensi KBM
              </label>
              <select
                id={`${baseId}-mode`}
                value={form.mode_kbm}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    mode_kbm: e.target.value as ModeKbmHariKhusus,
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="ujian">Ujian / Pengawasan Lintas Mapel</option>
                <option value="reguler">Reguler (Hanya Pulang Cepat)</option>
              </select>
            </div>

            {form.mode_kbm === "ujian" ? (
              <div>
                <label
                  htmlFor={`${baseId}-maks-jp`}
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  Batas Maksimal Jam Ke (Opsional)
                </label>
                <input
                  id={`${baseId}-maks-jp`}
                  type="number"
                  min={1}
                  max={MAKS_JAM_KE_HARI_KHUSUS}
                  placeholder="Kosongkan jika tanpa batas"
                  value={form.maks_jam_ke}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      maks_jam_ke: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            ) : null}

            <div>
              <label
                htmlFor={`${baseId}-jam-pulang`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Jam Pulang Khusus (Opsional)
              </label>
              <input
                id={`${baseId}-jam-pulang`}
                type="time"
                value={form.jam_pulang_khusus}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    jam_pulang_khusus: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${baseId}-target`}
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Berlaku Jam Pulang Khusus Untuk
              </label>
              <select
                id={`${baseId}-target`}
                value={form.target_pulang}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    target_pulang: e.target.value as TargetPulangKhusus,
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="semua">Semua (Siswa &amp; Pegawai)</option>
                <option value="siswa">Siswa saja</option>
                <option value="pegawai">Pegawai/Guru saja</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSaveForm}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-sky-500 disabled:opacity-60"
            >
              <Icon name="check" className="h-3.5 w-3.5" />
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="text-xs text-slate-400">Memuat daftar hari khusus...</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-800 px-3 py-4 text-center text-xs text-slate-400">
          Belum ada hari khusus terdaftar.
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950/40 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-100">
                    {item.nama}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      item.mode_kbm === "ujian"
                        ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                        : "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                    }`}
                  >
                    {item.mode_kbm === "ujian"
                      ? item.maks_jam_ke
                        ? `Mode Ujian (Maks Jam ke-${item.maks_jam_ke})`
                        : "Mode Ujian"
                      : "Mode Reguler"}
                  </span>
                  {item.jam_pulang_khusus ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      <Icon name="clock" className="h-3 w-3" />
                      Pulang {item.jam_pulang_khusus} (
                      {labelTarget(item.target_pulang)})
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-slate-400">
                  {item.tanggal_mulai === item.tanggal_selesai
                    ? item.tanggal_mulai
                    : `${item.tanggal_mulai} s.d. ${item.tanggal_selesai}`}
                </p>
              </div>

              {canManage ? (
                <div className="flex items-center gap-1.5 self-end sm:self-center">
                  {confirmDeleteId === item.id ? (
                    <>
                      <span className="text-[11px] text-rose-300 mr-1">
                        Hapus?
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        disabled={saving}
                        className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-on-accent hover:bg-rose-500 disabled:opacity-60"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={saving}
                        className="rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                      >
                        Batal
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                      >
                        <Icon name="tools" className="h-3 w-3" />
                        Sunting
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                      >
                        <Icon name="trash" className="h-3 w-3" />
                        Hapus
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
