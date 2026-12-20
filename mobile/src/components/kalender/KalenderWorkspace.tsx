"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { hasPermission } from "@/lib/auth/access";
import { exportKalenderIcs } from "@/lib/client/ics-export";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type AgendaPersiapanRow,
  cancelAgendaKegiatan,
  cancelInventoryRencanaBelanja,
  type KalenderTerpaduData,
  queryKalenderTerpadu,
  type RadarItem,
  toggleAgendaPersiapan,
  upsertAgendaKegiatan,
  upsertInventoryRencanaBelanja,
} from "@/lib/gateways/agenda";
import {
  AGENDA_KATEGORI,
  AGENDA_PRIORITAS,
  type AgendaKategori,
  type AgendaPrioritas,
  labelSelisihHari,
  POLA_PENGULANGAN,
  type PolaPengulangan,
} from "@/lib/validations/agenda-radar";

type FilterKategori =
  | "Semua"
  | "Kegiatan"
  | "Keuangan"
  | "Inventaris"
  | "Akademik"
  | "HRIS";
type FilterRadar = "SEMUA" | "TERLAMBAT" | "MINGGU_INI" | "BULAN_DEPAN";

const KATEGORI_CHIPS: readonly { key: FilterKategori; label: string }[] = [
  { key: "Semua", label: "Semua" },
  { key: "Kegiatan", label: "Kegiatan" },
  { key: "Keuangan", label: "Keuangan" },
  { key: "Inventaris", label: "Inventaris" },
  { key: "Akademik", label: "Akademik & Libur" },
  { key: "HRIS", label: "HRIS" },
];

const NAMA_BULAN = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const NAMA_HARI_PENDEK = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function dotColor(grup: RadarItem["grupKategori"]): string {
  switch (grup) {
    case "Kegiatan":
      return "bg-violet-400";
    case "Keuangan":
      return "bg-emerald-400";
    case "Inventaris":
      return "bg-amber-400";
    case "HRIS":
      return "bg-sky-400";
    default:
      return "bg-slate-400";
  }
}

function statusPillClass(status: RadarItem["status"]): string {
  switch (status) {
    case "TERLAMBAT":
      return "border-rose-400/30 bg-rose-500/15 text-rose-200";
    case "HARI_INI":
      return "border-amber-400/30 bg-amber-500/15 text-amber-200";
    case "SEGERA":
      return "border-sky-400/30 bg-sky-500/15 text-sky-200";
    case "SELESAI":
      return "border-emerald-400/30 bg-emerald-500/15 text-emerald-200";
    case "DIBATALKAN":
      return "border-white/10 bg-white/[0.04] text-slate-400 line-through";
    default:
      return "border-white/10 bg-white/[0.06] text-slate-300";
  }
}

function formatRupiah(nominal?: number): string {
  if (!nominal || nominal <= 0) return "Rp 0";
  return `Rp ${nominal.toLocaleString("id-ID")}`;
}

function isoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function rangeForMonth(year: number, monthIndex: number) {
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return {
    mulai: isoDate(year, monthIndex, 1),
    selesai: isoDate(year, monthIndex, days),
    days,
  };
}

function weekMondayOffset(year: number, monthIndex: number, day: number) {
  const wd = new Date(Date.UTC(year, monthIndex, day)).getUTCDay();
  return (wd + 6) % 7;
}

export function KalenderWorkspace() {
  const { user } = useAuth();
  const canManageAgenda = hasPermission(user, "calendar.manage");
  const canManagePlan =
    hasPermission(user, "inventory.manage") ||
    hasPermission(user, "inventory.record");

  const now = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(now.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(now.getUTCMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [kategori, setKategori] = useState<FilterKategori>("Semua");
  const [filterRadar, setFilterRadar] = useState<FilterRadar>("SEMUA");
  const [mobileMode, setMobileMode] = useState<"agenda" | "bulan">("agenda");

  const [data, setData] = useState<KalenderTerpaduData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<"agenda" | "rencana">("agenda");
  const [saving, setSaving] = useState(false);

  // Form Agenda
  const [agJudul, setAgJudul] = useState("");
  const [agKategori, setAgKategori] = useState<AgendaKategori>("Kegiatan");
  const [agMulai, setAgMulai] = useState("");
  const [agSelesai, setAgSelesai] = useState("");
  const [agJamMulai, setAgJamMulai] = useState("");
  const [agPrioritas, setAgPrioritas] = useState<AgendaPrioritas>("Normal");
  const [agLokasi, setAgLokasi] = useState("");
  const [agCatatan, setAgCatatan] = useState("");
  const [agPola, setAgPola] = useState<PolaPengulangan>("NONE");
  const [agUlang, setAgUlang] = useState(4);
  const [agPrepList, setAgPrepList] = useState<
    Array<{ key: string; judul: string; target_tanggal: string }>
  >([]);

  // Form Rencana Belanja
  const [rbJudul, setRbJudul] = useState("");
  const [rbTarget, setRbTarget] = useState("");
  const [rbPrioritas, setRbPrioritas] = useState<AgendaPrioritas>("Normal");
  const [rbSumber, setRbSumber] = useState("");
  const [rbCatatan, setRbCatatan] = useState("");
  const [rbBaris, setRbBaris] = useState<
    Array<{
      key: string;
      nama_barang: string;
      satuan: string;
      jumlah: number;
      estimasi_harga: number;
    }>
  >([
    {
      key: "rb-init",
      nama_barang: "",
      satuan: "pcs",
      jumlah: 1,
      estimasi_harga: 0,
    },
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { mulai, selesai } = rangeForMonth(viewYear, viewMonth);
      const res = await queryKalenderTerpadu({
        tanggalMulai: mulai,
        tanggalSelesai: selesai,
        kategori,
      });
      setData(res);
      if (!agMulai) {
        setAgMulai(res.hariIni);
        setAgSelesai(res.hariIni);
        setRbTarget(res.hariIni);
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal memuat kalender.",
      });
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth, kategori, agMulai]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const monthInfo = useMemo(
    () => rangeForMonth(viewYear, viewMonth),
    [viewYear, viewMonth],
  );
  const firstOffset = useMemo(
    () => weekMondayOffset(viewYear, viewMonth, 1),
    [viewYear, viewMonth],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, RadarItem[]>();
    for (const it of data?.items ?? []) {
      const list = map.get(it.tanggal) ?? [];
      list.push(it);
      map.set(it.tanggal, list);
    }
    return map;
  }, [data]);

  const filteredItems = useMemo(() => {
    const all = data?.items ?? [];
    return all.filter((it) => {
      if (selectedDate && it.tanggal !== selectedDate) return false;
      if (filterRadar === "TERLAMBAT") return it.status === "TERLAMBAT";
      if (filterRadar === "MINGGU_INI") {
        return (
          (it.status === "HARI_INI" || it.status === "SEGERA") &&
          it.selisihHari >= 0 &&
          it.selisihHari <= 7
        );
      }
      if (filterRadar === "BULAN_DEPAN") {
        return (
          it.status !== "SELESAI" &&
          it.status !== "DIBATALKAN" &&
          it.selisihHari >= 0 &&
          it.selisihHari <= 30
        );
      }
      return true;
    });
  }, [data, selectedDate, filterRadar]);

  const estimasiTotalRencana = useMemo(
    () =>
      rbBaris.reduce(
        (sum, b) => sum + Math.max(0, b.jumlah) * Math.max(0, b.estimasi_harga),
        0,
      ),
    [rbBaris],
  );

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
    setSelectedDate(null);
  };

  const handleSaveAgenda = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await upsertAgendaKegiatan({
        judul: agJudul.trim(),
        kategori: agKategori,
        tanggal_mulai: agMulai,
        tanggal_selesai: agSelesai || agMulai,
        jam_mulai: agJamMulai.trim() || null,
        prioritas: agPrioritas,
        lokasi: agLokasi.trim() || null,
        catatan: agCatatan.trim() || null,
        pola_pengulangan: agPola,
        jumlah_pengulangan: agPola === "NONE" ? 1 : agUlang,
        persiapan: agPrepList
          .filter((p) => p.judul.trim())
          .map((p) => ({
            judul: p.judul.trim(),
            target_tanggal: p.target_tanggal || agMulai,
          })),
      });
      setAddOpen(false);
      setAgJudul("");
      setAgLokasi("");
      setAgCatatan("");
      setAgPrepList([]);
      setAgPola("NONE");
      setFeedback({ type: "ok", text: "Agenda kegiatan berhasil disimpan." });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal menyimpan agenda.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRencana = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const barisValid = rbBaris.filter((b) => b.nama_barang.trim());
      if (barisValid.length === 0) {
        throw new Error("Isi minimal satu nama barang.");
      }
      await upsertInventoryRencanaBelanja({
        judul: rbJudul.trim(),
        target_tanggal: rbTarget,
        prioritas: rbPrioritas,
        sumber_dana: rbSumber.trim() || null,
        catatan: rbCatatan.trim() || null,
        baris: barisValid.map((b) => ({
          nama_barang: b.nama_barang.trim(),
          satuan: b.satuan.trim() || "pcs",
          jumlah: Math.max(1, Math.floor(b.jumlah)),
          estimasi_harga: Math.max(0, Math.floor(b.estimasi_harga)),
        })),
      });
      setAddOpen(false);
      setRbJudul("");
      setRbSumber("");
      setRbCatatan("");
      setRbBaris([
        {
          key: `rb-${Date.now()}`,
          nama_barang: "",
          satuan: "pcs",
          jumlah: 1,
          estimasi_harga: 0,
        },
      ]);
      setFeedback({
        type: "ok",
        text: "Rencana belanja inventaris berhasil disimpan.",
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan rencana belanja.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePrep = async (prep: AgendaPersiapanRow) => {
    try {
      await toggleAgendaPersiapan(prep.id_persiapan, !prep.selesai_pada);
      await loadData();
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof Error ? err.message : "Gagal memperbarui checklist.",
      });
    }
  };

  const handleCancelItem = async (it: RadarItem) => {
    try {
      if (it.sumber === "agenda_kegiatan") {
        await cancelAgendaKegiatan(it.refId, "Dibatalkan dari Kalender");
      } else if (it.sumber === "inventory_rencana_belanja") {
        await cancelInventoryRencanaBelanja(
          it.refId,
          "Dibatalkan dari Kalender",
        );
      }
      setFeedback({ type: "ok", text: "Item berhasil dibatalkan." });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal membatalkan item.",
      });
    }
  };

  const kpi = data?.kpi;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl">
            Kalender & Radar Sekolah
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Jadwal kegiatan, tenggat keuangan, rencana belanja inventaris, dan
            hari penting sekolah dalam satu tempat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!filteredItems.length}
            onClick={() =>
              void exportKalenderIcs(
                filteredItems,
                `kalender-sekolah-${viewYear}-${String(viewMonth + 1).padStart(2, "0")}.ics`,
              ).then((res) => {
                if (res.sukses) {
                  setFeedback({
                    type: "ok",
                    text: "Kalender berhasil diekspor ke format .ics.",
                  });
                }
              })
            }
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-50"
          >
            <Icon name="download" className="size-4" />
            <span>Ekspor .ics</span>
          </button>
          {canManageAgenda || canManagePlan ? (
            <button
              type="button"
              onClick={() => {
                setAddTab(canManageAgenda ? "agenda" : "rencana");
                setAddOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400"
            >
              <Icon name="plus" className="size-4" />
              <span>Tambah Rencana</span>
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {data?.cloudHrOffline ? (
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          Mode offline: pengingat HRIS & reimbursement cloud akan otomatis
          muncul kembali saat perangkat terhubung ke internet.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() =>
            setFilterRadar((v) => (v === "TERLAMBAT" ? "SEMUA" : "TERLAMBAT"))
          }
          className={`rounded-2xl border p-4 text-left transition ${
            filterRadar === "TERLAMBAT"
              ? "border-rose-400/60 bg-rose-500/15"
              : "border-white/10 bg-slate-900/80 hover:border-rose-400/40"
          }`}
        >
          <p className="text-xs font-semibold text-rose-300">
            Perlu Tindakan / Lewat Tempo
          </p>
          <p className="mt-1 text-2xl font-black text-white">
            {kpi?.terlambat ?? 0} item
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {(kpi?.terlamaLewatHari ?? 0) > 0
              ? `Terlama lewat ${kpi?.terlamaLewatHari} hari`
              : "Tidak ada keterlambatan"}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFilterRadar((v) => (v === "MINGGU_INI" ? "SEMUA" : "MINGGU_INI"))
          }
          className={`rounded-2xl border p-4 text-left transition ${
            filterRadar === "MINGGU_INI"
              ? "border-amber-400/60 bg-amber-500/15"
              : "border-white/10 bg-slate-900/80 hover:border-amber-400/40"
          }`}
        >
          <p className="text-xs font-semibold text-amber-300">
            Hari Ini & 7 Hari Ke Depan
          </p>
          <p className="mt-1 text-2xl font-black text-white">
            {kpi?.mingguIni ?? 0} jadwal
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Prioritas persiapan minggu berjalan
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFilterRadar((v) =>
              v === "BULAN_DEPAN" ? "SEMUA" : "BULAN_DEPAN",
            )
          }
          className={`rounded-2xl border p-4 text-left transition ${
            filterRadar === "BULAN_DEPAN"
              ? "border-sky-400/60 bg-sky-500/15"
              : "border-white/10 bg-slate-900/80 hover:border-sky-400/40"
          }`}
        >
          <p className="text-xs font-semibold text-sky-300">
            Rencana 30 Hari Ke Depan
          </p>
          <p className="mt-1 text-2xl font-black text-white">
            {kpi?.rencana30Hari ?? 0} rencana
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Estimasi belanja: {formatRupiah(kpi?.estimasiBelanja30Hari)}
          </p>
        </button>
      </div>

      <form
        data-tanpa-konfirmasi
        onSubmit={(e) => e.preventDefault()}
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          {KATEGORI_CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setKategori(chip.key)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                kategori === chip.key
                  ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                  : "border-white/10 bg-slate-900/70 text-slate-300 hover:bg-white/[0.06]"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMode("agenda")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              mobileMode === "agenda"
                ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                : "border-white/10 bg-slate-900 text-slate-300"
            }`}
          >
            Agenda
          </button>
          <button
            type="button"
            onClick={() => setMobileMode("bulan")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              mobileMode === "bulan"
                ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                : "border-white/10 bg-slate-900 text-slate-300"
            }`}
          >
            Bulan
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          className={`rounded-2xl border border-white/10 bg-slate-900/80 p-4 lg:col-span-5 ${
            mobileMode === "agenda" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="mb-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Bulan sebelumnya"
              className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]"
            >
              <Icon name="arrow-left" className="size-4" />
            </button>
            <h2 className="text-sm font-bold text-white">
              {NAMA_BULAN[viewMonth]} {viewYear}
            </h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Bulan berikutnya"
              className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]"
            >
              <Icon name="arrow-right" className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400">
            {NAMA_HARI_PENDEK.map((h) => (
              <div key={h} className="py-1">
                {h}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: firstOffset }, (_, i) => i + 1).map(
              (padNum) => (
                <div
                  key={`pad-${viewYear}-${viewMonth}-${padNum}`}
                  className="h-14 rounded-xl"
                />
              ),
            )}
            {Array.from({ length: monthInfo.days }).map((_, idx) => {
              const day = idx + 1;
              const iso = isoDate(viewYear, viewMonth, day);
              const dayItems = itemsByDate.get(iso) ?? [];
              const isToday = iso === data?.hariIni;
              const isSelected = iso === selectedDate;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() =>
                    setSelectedDate((cur) => (cur === iso ? null : iso))
                  }
                  className={`flex h-14 flex-col items-center justify-between rounded-xl border p-1.5 transition ${
                    isSelected
                      ? "border-sky-400 bg-sky-500/20"
                      : isToday
                        ? "border-amber-400/60 bg-amber-500/10"
                        : "border-white/5 bg-slate-950/60 hover:border-white/20"
                  }`}
                >
                  <span
                    className={`text-xs font-bold ${
                      isToday ? "text-amber-200" : "text-slate-200"
                    }`}
                  >
                    {day}
                  </span>
                  {dayItems.length > 0 ? (
                    <div className="flex items-center gap-0.5">
                      {dayItems.slice(0, 3).map((it) => (
                        <span
                          key={it.id}
                          className={`size-1.5 rounded-full ${dotColor(it.grupKategori)}`}
                        />
                      ))}
                      {dayItems.length > 3 ? (
                        <span className="text-[9px] text-slate-400">
                          +{dayItems.length - 3}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="h-1.5" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-3 border-t border-white/10 pt-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-violet-400" /> Kegiatan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-400" /> Keuangan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-amber-400" /> Inventaris
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-sky-400" /> HRIS
            </span>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/80 p-4 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">
                {selectedDate
                  ? `Jadwal Tanggal ${selectedDate}`
                  : "Timeline Aksi & Agenda"}
              </h2>
              <p className="text-[11px] text-slate-400">
                {filteredItems.length} item ditampilkan
              </p>
            </div>
            {selectedDate || filterRadar !== "SEMUA" ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(null);
                  setFilterRadar("SEMUA");
                }}
                className="text-xs font-semibold text-sky-300 hover:text-sky-200"
              >
                Reset filter
              </button>
            ) : null}
          </div>

          {loading ? (
            <p className="py-10 text-center text-xs text-slate-400">
              Memuat jadwal dan radar...
            </p>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-8 text-center">
              <p className="text-sm font-semibold text-slate-200">
                Belum ada item pada filter ini.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Coba ganti bulan, kategori, atau tambahkan agenda baru.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((it) => {
                const preps = (it.meta?.persiapan ??
                  []) as AgendaPersiapanRow[];
                const prepDone = Number(it.meta?.persiapan_selesai ?? 0);
                const prepTotal = Number(it.meta?.persiapan_total ?? 0);
                const canCancel =
                  (it.sumber === "agenda_kegiatan" && canManageAgenda) ||
                  (it.sumber === "inventory_rencana_belanja" && canManagePlan);

                return (
                  <article
                    key={it.id}
                    className="rounded-xl border border-white/10 bg-slate-950/70 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`size-2 rounded-full ${dotColor(it.grupKategori)}`}
                          />
                          <span className="text-[11px] font-semibold text-slate-400">
                            {it.subKategori}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            • {it.tanggal}
                            {it.jamMulai ? ` ${it.jamMulai}` : ""}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-white">
                          {it.judul}
                        </h3>
                        {it.ringkasan ? (
                          <p className="text-xs text-slate-400">
                            {it.ringkasan}
                          </p>
                        ) : null}
                        {it.nominal ? (
                          <p className="text-xs font-semibold text-emerald-300">
                            {formatRupiah(it.nominal)}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(it.status)}`}
                      >
                        {it.status === "DIBATALKAN"
                          ? "Dibatalkan"
                          : it.status === "SELESAI"
                            ? "Selesai"
                            : labelSelisihHari(it.selisihHari)}
                      </span>
                    </div>

                    {prepTotal > 0 ? (
                      <div className="mt-3 space-y-2 rounded-xl border border-white/10 bg-slate-900/70 p-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-300">
                            Persiapan {prepDone}/{prepTotal}
                          </span>
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-emerald-400 transition-all"
                              style={{
                                width: `${Math.round((prepDone / prepTotal) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {preps.map((p) => (
                            <label
                              key={p.id_persiapan}
                              className="flex cursor-pointer items-center gap-2 text-xs text-slate-200"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(p.selesai_pada)}
                                onChange={() => void handleTogglePrep(p)}
                                className="size-4 rounded border-white/20 bg-slate-950 text-emerald-500"
                              />
                              <span
                                className={
                                  p.selesai_pada
                                    ? "text-slate-400 line-through"
                                    : ""
                                }
                              >
                                {p.judul}
                              </span>
                              <span className="ml-auto text-[11px] text-slate-400">
                                {p.target_tanggal}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                      {canCancel && it.status !== "DIBATALKAN" ? (
                        <button
                          type="button"
                          onClick={() => void handleCancelItem(it)}
                          className="rounded-lg border border-rose-400/20 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
                        >
                          Batalkan
                        </button>
                      ) : null}
                      {it.href && it.href !== "/kalender" ? (
                        <Link
                          href={it.href}
                          className="rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
                        >
                          {it.aksiLabel}
                        </Link>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {addOpen ? (
        <Modal
          title="Tambah Rencana Sekolah"
          titleId="modal-tambah-rencana"
          onClose={() => setAddOpen(false)}
        >
          <div className="space-y-4">
            <div className="flex gap-2">
              {canManageAgenda ? (
                <button
                  type="button"
                  onClick={() => setAddTab("agenda")}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                    addTab === "agenda"
                      ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-slate-900 text-slate-300"
                  }`}
                >
                  Agenda Kegiatan
                </button>
              ) : null}
              {canManagePlan ? (
                <button
                  type="button"
                  onClick={() => setAddTab("rencana")}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                    addTab === "rencana"
                      ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                      : "border-white/10 bg-slate-900 text-slate-300"
                  }`}
                >
                  Rencana Belanja Inventaris
                </button>
              ) : null}
            </div>

            {addTab === "agenda" ? (
              <div className="space-y-3">
                <input
                  type="text"
                  aria-label="Judul agenda kegiatan"
                  value={agJudul}
                  onChange={(e) => setAgJudul(e.target.value)}
                  placeholder="Judul kegiatan / rapat / deadline"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Kategori agenda"
                    value={agKategori}
                    onChange={(e) =>
                      setAgKategori(e.target.value as AgendaKategori)
                    }
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {AGENDA_KATEGORI.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Prioritas agenda"
                    value={agPrioritas}
                    onChange={(e) =>
                      setAgPrioritas(e.target.value as AgendaPrioritas)
                    }
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {AGENDA_PRIORITAS.map((p) => (
                      <option key={p} value={p}>
                        Prioritas: {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Tanggal mulai agenda"
                    value={agMulai}
                    onChange={(e) => {
                      setAgMulai(e.target.value);
                      if (!agSelesai || agSelesai < e.target.value) {
                        setAgSelesai(e.target.value);
                      }
                    }}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="date"
                    aria-label="Tanggal selesai agenda"
                    value={agSelesai}
                    onChange={(e) => setAgSelesai(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="time"
                    aria-label="Jam mulai agenda"
                    value={agJamMulai}
                    onChange={(e) => setAgJamMulai(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    aria-label="Lokasi agenda"
                    value={agLokasi}
                    onChange={(e) => setAgLokasi(e.target.value)}
                    placeholder="Lokasi (opsional)"
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Pola pengulangan agenda"
                    value={agPola}
                    onChange={(e) =>
                      setAgPola(e.target.value as PolaPengulangan)
                    }
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {POLA_PENGULANGAN.map((p) => (
                      <option key={p} value={p}>
                        {p === "NONE"
                          ? "Sekali saja"
                          : p === "MINGGUAN"
                            ? "Ulangi Mingguan"
                            : "Ulangi Bulanan"}
                      </option>
                    ))}
                  </select>
                  {agPola !== "NONE" ? (
                    <input
                      type="number"
                      aria-label="Jumlah pengulangan seri"
                      min={1}
                      max={24}
                      value={agUlang}
                      onChange={(e) => setAgUlang(Number(e.target.value) || 1)}
                      className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  ) : null}
                </div>
                <textarea
                  rows={2}
                  aria-label="Catatan agenda"
                  value={agCatatan}
                  onChange={(e) => setAgCatatan(e.target.value)}
                  placeholder="Catatan tambahan (opsional)"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      Checklist Persiapan
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAgPrepList((prev) => [
                          ...prev,
                          {
                            key: `prep-${Date.now()}-${prev.length}`,
                            judul: "",
                            target_tanggal: agMulai,
                          },
                        ])
                      }
                      className="text-xs font-semibold text-sky-300 hover:text-sky-200"
                    >
                      + Tambah tugas
                    </button>
                  </div>
                  {agPrepList.map((p) => (
                    <div key={p.key} className="flex gap-2">
                      <input
                        type="text"
                        aria-label="Judul tugas persiapan"
                        value={p.judul}
                        onChange={(e) =>
                          setAgPrepList((prev) =>
                            prev.map((row) =>
                              row.key === p.key
                                ? { ...row, judul: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder="Contoh: Siapkan surat izin"
                        className="flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        type="date"
                        aria-label="Target tanggal tugas persiapan"
                        value={p.target_tanggal}
                        onChange={(e) =>
                          setAgPrepList((prev) =>
                            prev.map((row) =>
                              row.key === p.key
                                ? { ...row, target_tanggal: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={saving || !agJudul.trim() || !agMulai}
                  onClick={() => void handleSaveAgenda()}
                  className="w-full rounded-xl bg-sky-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Agenda Kegiatan"}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  aria-label="Judul rencana belanja"
                  value={rbJudul}
                  onChange={(e) => setRbJudul(e.target.value)}
                  placeholder="Judul rencana belanja (mis. ATK Ujian Semester)"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Target tanggal rencana belanja"
                    value={rbTarget}
                    onChange={(e) => setRbTarget(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                  <select
                    aria-label="Prioritas rencana belanja"
                    value={rbPrioritas}
                    onChange={(e) =>
                      setRbPrioritas(e.target.value as AgendaPrioritas)
                    }
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {AGENDA_PRIORITAS.map((p) => (
                      <option key={p} value={p}>
                        Prioritas: {p}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  aria-label="Sumber dana rencana belanja"
                  value={rbSumber}
                  onChange={(e) => setRbSumber(e.target.value)}
                  placeholder="Sumber dana (mis. BOS, Yayasan, opsional)"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      Daftar Barang (Estimasi:{" "}
                      {formatRupiah(estimasiTotalRencana)})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRbBaris((prev) => [
                          ...prev,
                          {
                            key: `rb-${Date.now()}-${prev.length}`,
                            nama_barang: "",
                            satuan: "pcs",
                            jumlah: 1,
                            estimasi_harga: 0,
                          },
                        ])
                      }
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200"
                    >
                      + Tambah barang
                    </button>
                  </div>
                  {rbBaris.map((b) => (
                    <div key={b.key} className="grid grid-cols-12 gap-1.5">
                      <input
                        type="text"
                        aria-label="Nama barang rencana belanja"
                        value={b.nama_barang}
                        onChange={(e) =>
                          setRbBaris((prev) =>
                            prev.map((row) =>
                              row.key === b.key
                                ? { ...row, nama_barang: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder="Nama barang"
                        className="col-span-5 rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                      />
                      <input
                        type="number"
                        aria-label="Jumlah barang"
                        min={1}
                        value={b.jumlah}
                        onChange={(e) =>
                          setRbBaris((prev) =>
                            prev.map((row) =>
                              row.key === b.key
                                ? {
                                    ...row,
                                    jumlah: Number(e.target.value) || 1,
                                  }
                                : row,
                            ),
                          )
                        }
                        className="col-span-2 rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        aria-label="Satuan barang"
                        value={b.satuan}
                        onChange={(e) =>
                          setRbBaris((prev) =>
                            prev.map((row) =>
                              row.key === b.key
                                ? { ...row, satuan: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder="pcs"
                        className="col-span-2 rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                      />
                      <input
                        type="number"
                        aria-label="Estimasi harga satuan"
                        min={0}
                        value={b.estimasi_harga}
                        onChange={(e) =>
                          setRbBaris((prev) =>
                            prev.map((row) =>
                              row.key === b.key
                                ? {
                                    ...row,
                                    estimasi_harga: Number(e.target.value) || 0,
                                  }
                                : row,
                            ),
                          )
                        }
                        placeholder="Harga"
                        className="col-span-3 rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                  ))}
                </div>
                <textarea
                  rows={2}
                  aria-label="Catatan rencana belanja"
                  value={rbCatatan}
                  onChange={(e) => setRbCatatan(e.target.value)}
                  placeholder="Catatan rencana (opsional)"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={saving || !rbJudul.trim() || !rbTarget}
                  onClick={() => void handleSaveRencana()}
                  className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Rencana Belanja"}
                </button>
              </div>
            )}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
