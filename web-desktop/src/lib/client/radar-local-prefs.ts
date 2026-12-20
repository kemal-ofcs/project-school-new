/**
 * Preferensi & status snooze/dibaca lokal perangkat untuk Radar Pengingat.
 *
 * Disimpan eksklusif di `localStorage` perangkat (tidak pernah masuk outbox
 * sinkronisasi cloud) agar setiap operator dapat menunda alarm di perangkatnya
 * sendiri tanpa memengaruhi perangkat lain.
 */

const STORAGE_KEY = "absensi_sppg_radar_prefs_v1";

export interface RadarLocalPrefs {
  alarmLokalAktif: boolean;
  suaraAktif: boolean;
  snoozedUntil: Record<string, number>;
  dismissed: { tanggal: string; ids: string[] };
  notified: { tanggal: string; ids: string[] };
}

const DEFAULT_PREFS: RadarLocalPrefs = {
  alarmLokalAktif: true,
  suaraAktif: false,
  snoozedUntil: {},
  dismissed: { tanggal: "", ids: [] },
  notified: { tanggal: "", ids: [] },
};

export const RADAR_PREFS_CHANGED_EVENT = "absensi-sppg-radar-prefs-changed";

function emitChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(RADAR_PREFS_CHANGED_EVENT));
  }
}

export function readRadarLocalPrefs(): RadarLocalPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<RadarLocalPrefs>;
    return {
      alarmLokalAktif:
        typeof parsed.alarmLokalAktif === "boolean"
          ? parsed.alarmLokalAktif
          : true,
      suaraAktif:
        typeof parsed.suaraAktif === "boolean" ? parsed.suaraAktif : false,
      snoozedUntil:
        parsed.snoozedUntil && typeof parsed.snoozedUntil === "object"
          ? parsed.snoozedUntil
          : {},
      dismissed:
        parsed.dismissed &&
        typeof parsed.dismissed.tanggal === "string" &&
        Array.isArray(parsed.dismissed.ids)
          ? parsed.dismissed
          : { tanggal: "", ids: [] },
      notified:
        parsed.notified &&
        typeof parsed.notified.tanggal === "string" &&
        Array.isArray(parsed.notified.ids)
          ? parsed.notified
          : { tanggal: "", ids: [] },
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function writeRadarLocalPrefs(prefs: RadarLocalPrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    emitChanged();
  } catch {
    // Abaikan jika localStorage penuh atau diblokir.
  }
}

export function updateRadarLocalFlags(patch: {
  alarmLokalAktif?: boolean;
  suaraAktif?: boolean;
}) {
  const cur = readRadarLocalPrefs();
  writeRadarLocalPrefs({ ...cur, ...patch });
}

export function snoozeRadarItem(id: string, durasiMenit = 60) {
  const cur = readRadarLocalPrefs();
  const until = Date.now() + Math.max(1, durasiMenit) * 60_000;
  writeRadarLocalPrefs({
    ...cur,
    snoozedUntil: { ...cur.snoozedUntil, [id]: until },
  });
}

export function dismissRadarItemToday(id: string, hariIni: string) {
  const cur = readRadarLocalPrefs();
  const ids = cur.dismissed.tanggal === hariIni ? [...cur.dismissed.ids] : [];
  if (!ids.includes(id)) ids.push(id);
  writeRadarLocalPrefs({
    ...cur,
    dismissed: { tanggal: hariIni, ids },
  });
}

export function clearAllRadarSnoozes() {
  const cur = readRadarLocalPrefs();
  writeRadarLocalPrefs({
    ...cur,
    snoozedUntil: {},
    dismissed: { tanggal: "", ids: [] },
  });
}

export function isRadarItemMuted(
  id: string,
  hariIni: string,
  nowMs = Date.now(),
  prefs = readRadarLocalPrefs(),
): boolean {
  const until = prefs.snoozedUntil[id];
  if (typeof until === "number" && until > nowMs) return true;
  if (prefs.dismissed.tanggal === hariIni && prefs.dismissed.ids.includes(id)) {
    return true;
  }
  return false;
}

export function countMutedRadarItems(
  ids: string[],
  hariIni: string,
  nowMs = Date.now(),
): number {
  const prefs = readRadarLocalPrefs();
  return ids.filter((id) => isRadarItemMuted(id, hariIni, nowMs, prefs)).length;
}

export function wasRadarItemNotified(hariIni: string, id: string): boolean {
  const prefs = readRadarLocalPrefs();
  return prefs.notified.tanggal === hariIni && prefs.notified.ids.includes(id);
}

export function markRadarItemNotified(hariIni: string, id: string) {
  const cur = readRadarLocalPrefs();
  const ids = cur.notified.tanggal === hariIni ? [...cur.notified.ids] : [];
  if (!ids.includes(id)) ids.push(id);
  writeRadarLocalPrefs({
    ...cur,
    notified: { tanggal: hariIni, ids },
  });
}
