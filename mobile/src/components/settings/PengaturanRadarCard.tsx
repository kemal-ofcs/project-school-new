"use client";

import { useEffect, useState } from "react";
import { Sakelar } from "@/components/ui/Sakelar";
import {
  readRadarLocalPrefs,
  updateRadarLocalFlags,
} from "@/lib/client/radar-local-prefs";
import {
  getRadarSettings,
  runRadarMorningDigest,
  saveRadarSettings,
} from "@/lib/gateways/agenda";
import {
  DEFAULT_RADAR_SETTINGS,
  type DigestKanal,
  type RadarSettingsData,
} from "@/lib/validations/agenda-radar";

export function PengaturanRadarCard() {
  const [settings, setSettings] = useState<RadarSettingsData>({
    reimburseSlaHari: DEFAULT_RADAR_SETTINGS.reimburseSlaHari,
    reimburseTungguHari: DEFAULT_RADAR_SETTINGS.reimburseTungguHari,
    keuanganHMinus: DEFAULT_RADAR_SETTINGS.keuanganHMinus,
    inventarisHMinus: DEFAULT_RADAR_SETTINGS.inventarisHMinus,
    digestAktif: DEFAULT_RADAR_SETTINGS.digestAktif,
    digestJamWib: DEFAULT_RADAR_SETTINGS.digestJamWib,
    digestKanal: DEFAULT_RADAR_SETTINGS.digestKanal,
    digestWaTujuan: DEFAULT_RADAR_SETTINGS.digestWaTujuan,
  });
  const [alarmLokal, setAlarmLokal] = useState(true);
  const [suaraAktif, setSuaraAktif] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [pesan, setPesan] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    const local = readRadarLocalPrefs();
    setAlarmLokal(local.alarmLokalAktif);
    setSuaraAktif(local.suaraAktif);
    void getRadarSettings()
      .then((res) => setSettings(res))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setPesan(null);
    try {
      const saved = await saveRadarSettings(settings);
      setSettings(saved);
      setPesan({
        type: "ok",
        text: "Pengaturan Radar & Morning Digest berhasil disimpan.",
      });
    } catch (err) {
      setPesan({
        type: "err",
        text:
          err instanceof Error ? err.message : "Gagal menyimpan pengaturan.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendNow = async () => {
    setSending(true);
    setPesan(null);
    try {
      const res = await runRadarMorningDigest(true);
      setPesan({
        type: res.terkirim ? "ok" : "err",
        text: res.terkirim
          ? "Ringkasan pagi bebas PII berhasil masuk antrean pengiriman."
          : res.alasan || "Tidak ada ringkasan yang dikirim.",
      });
    } catch (err) {
      setPesan({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal mengirim ringkasan.",
      });
    } finally {
      setSending(false);
    }
  };

  const mintaIzinNotifikasi = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPesan({
        type: "err",
        text: "Peramban/perangkat ini belum mendukung notifikasi sistem.",
      });
      return;
    }
    const status = await Notification.requestPermission();
    setPesan({
      type: status === "granted" ? "ok" : "err",
      text:
        status === "granted"
          ? "Izin notifikasi perangkat diaktifkan."
          : "Izin notifikasi belum diberikan.",
    });
  };

  return (
    <section className="space-y-4 rounded-2xl border border-white/10 bg-slate-900/80 p-5">
      <div>
        <h2 className="text-base font-bold text-white">
          Radar, SLA Pengingat & Morning Digest
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Atur ambang pengingat otomatis, ringkasan pagi bebas PII
          (Telegram/WA), dan alarm lokal di perangkat ini.
        </p>
      </div>

      {pesan ? (
        <div
          className={`rounded-xl border px-3 py-2 text-xs ${
            pesan.type === "ok"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {pesan.text}
        </div>
      ) : null}

      {loading ? (
        <p className="text-xs text-slate-400">Memuat pengaturan radar...</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs text-slate-300">
              <span>SLA Bayar Reimburse (hari)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={settings.reimburseSlaHari}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    reimburseSlaHari: Number(e.target.value) || 7,
                  }))
                }
                className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span>Tunggu Putusan Reimburse (hari)</span>
              <input
                type="number"
                min={1}
                max={60}
                value={settings.reimburseTungguHari}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    reimburseTungguHari: Number(e.target.value) || 3,
                  }))
                }
                className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span>Pengingat Keuangan H- (hari)</span>
              <input
                type="number"
                min={1}
                max={60}
                value={settings.keuanganHMinus}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    keuanganHMinus: Number(e.target.value) || 7,
                  }))
                }
                className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span>Pengingat Inventaris H- (hari)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={settings.inventarisHMinus}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    inventarisHMinus: Number(e.target.value) || 14,
                  }))
                }
                className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">
                  Morning Digest Harian (Bebas PII)
                </p>
                <p className="text-xs text-slate-400">
                  Hanya mengirim angka agregat & judul agenda umum ke grup
                  Pimpinan Telegram atau nomor WA admin.
                </p>
              </div>
              <Sakelar
                checked={settings.digestAktif}
                onChange={(v) => setSettings((s) => ({ ...s, digestAktif: v }))}
                label="Aktifkan Morning Digest"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-slate-300">
                <span>Jam Kirim (WIB)</span>
                <input
                  type="time"
                  value={settings.digestJamWib}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, digestJamWib: e.target.value }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Kanal Pengiriman</span>
                <select
                  value={settings.digestKanal}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      digestKanal: e.target.value as DigestKanal,
                    }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
                >
                  <option value="telegram">Telegram (Grup Pimpinan)</option>
                  <option value="wa">WhatsApp</option>
                  <option value="keduanya">Telegram & WhatsApp</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Nomor WA Tujuan (opsional)</span>
                <input
                  type="text"
                  placeholder="62812xxxx"
                  value={settings.digestWaTujuan}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      digestWaTujuan: e.target.value,
                    }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <p className="text-sm font-semibold text-white">
              Alarm Lokal Perangkat Ini
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Sakelar
                checked={alarmLokal}
                onChange={(v) => {
                  setAlarmLokal(v);
                  updateRadarLocalFlags({ alarmLokalAktif: v });
                }}
                label="Tampilkan toast & notifikasi lokal"
              />
              <Sakelar
                checked={suaraAktif}
                onChange={(v) => {
                  setSuaraAktif(v);
                  updateRadarLocalFlags({ suaraAktif: v });
                }}
                label="Bunyi lembut saat pengingat muncul"
              />
              <button
                type="button"
                onClick={() => void mintaIzinNotifikasi()}
                className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.1]"
              >
                Aktifkan Izin Notifikasi OS
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendNow()}
              className="rounded-xl border border-amber-400/30 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              {sending ? "Mengirim..." : "Kirim Ringkasan Sekarang"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan Pengaturan Radar"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
