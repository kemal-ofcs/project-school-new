"use client";

import { useEffect, useState } from "react";
import {
  formatJamOperasional,
  formatTanggalOperasional,
} from "@/lib/attendance/time-policy";
import { hasPermission } from "@/lib/auth/access";
import {
  BEL_BERUBAH_EVENT,
  bacaConfigBel,
  bunyikanBel,
  type ConfigBel,
} from "@/lib/client/bel-perangkat";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getLessonPeriods,
  type LessonPeriodRow,
} from "@/lib/gateways/class-attendance";
import { getDaftarHariLibur } from "@/lib/gateways/holiday";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { audioSynth } from "@/lib/utils/audio";
import {
  barisBelBerbunyi,
  hariDariTanggal,
} from "@/lib/validations/class-attendance";

const MUAT_ULANG_MS = 5 * 60 * 1000;
const SUDAH_BERBUNYI_KEY = "kos_bel_sudah_berbunyi";

// Kunci `tanggal|id` yang sudah dibunyikan. Tingkat modul + localStorage harian,
// supaya pindah halaman atau reload di hari yang sama tidak membunyikan bel dua kali.
const sudahBerbunyi = new Set<string>();

function bacaSudahBerbunyi(tanggal: string): Set<string> {
  const hasil = new Set(sudahBerbunyi);
  try {
    const raw = JSON.parse(
      localStorage.getItem(SUDAH_BERBUNYI_KEY) ?? "null",
    ) as { tanggal?: unknown; ids?: unknown } | null;
    if (raw?.tanggal === tanggal && Array.isArray(raw.ids)) {
      for (const id of raw.ids) {
        if (typeof id === "string") hasil.add(`${tanggal}|${id}`);
      }
    }
  } catch {
    // Abaikan jika penyimpanan diblokir.
  }
  return hasil;
}

function catatSudahBerbunyi(tanggal: string, id: string) {
  sudahBerbunyi.add(`${tanggal}|${id}`);
  try {
    const ids = Array.from(bacaSudahBerbunyi(tanggal))
      .filter((key) => key.startsWith(`${tanggal}|`))
      .map((key) => key.slice(tanggal.length + 1));
    localStorage.setItem(SUDAH_BERBUNYI_KEY, JSON.stringify({ tanggal, ids }));
  } catch {
    // Abaikan jika penyimpanan diblokir.
  }
}

/**
 * Membunyikan bel sekolah pada pukul jadwal bel, HANYA di perangkat yang
 * ditandai "bel sekolah" (lihat `bel-perangkat.ts`). Bel yang terlewat karena
 * aplikasi tertutup tidak dibunyikan belakangan: bel jam 07:00 yang baru
 * berbunyi 07:20 lebih membingungkan daripada tidak berbunyi.
 *
 * Peramban mengunci suara sampai ada klik pertama. Selama terkunci, sebuah
 * tombol kecil ditampilkan supaya petugas tahu belnya belum siap.
 */
export function BelSekolahRunner() {
  const { user, isAuthenticated } = useAuth();
  const [config, setConfig] = useState<ConfigBel>({ aktif: false, unit: [] });
  const [periods, setPeriods] = useState<LessonPeriodRow[]>([]);
  const [liburAktif, setLiburAktif] = useState<Set<string>>(() => new Set());
  const [terkunci, setTerkunci] = useState(false);

  const bolehBacaBel =
    hasPermission(user, "settings.manage") ||
    hasPermission(user, "class_attendance.view") ||
    hasPermission(user, "class_attendance.manage") ||
    hasPermission(user, "academic.view");
  const bolehBacaLibur =
    hasPermission(user, "holidays.view") ||
    hasPermission(user, "holidays.manage") ||
    hasPermission(user, "settings.manage");

  useEffect(() => {
    const muat = () => setConfig(bacaConfigBel());
    muat();
    window.addEventListener(BEL_BERUBAH_EVENT, muat);
    window.addEventListener("storage", muat);
    return () => {
      window.removeEventListener(BEL_BERUBAH_EVENT, muat);
      window.removeEventListener("storage", muat);
    };
  }, []);

  const aktif = isAuthenticated && config.aktif && bolehBacaBel;

  useEffect(() => {
    if (!aktif) return;
    const muat = () => {
      getLessonPeriods()
        .then(setPeriods)
        .catch((error: unknown) => {
          // Jadwal lama tetap dipakai; kegagalannya hanya dicatat.
          console.warn("[BelSekolahRunner] Jadwal bel gagal dimuat:", error);
        });
      if (bolehBacaLibur) {
        getDaftarHariLibur()
          .then((rows) =>
            setLiburAktif(
              new Set(
                rows
                  .filter((row) => row.status_aktif === 1)
                  .map((row) => row.tanggal),
              ),
            ),
          )
          .catch(() => undefined);
      }
    };
    void muat();
    const timer = setInterval(() => void muat(), MUAT_ULANG_MS);
    const lepas = subscribeSyncCompleted(() => void muat());
    return () => {
      clearInterval(timer);
      lepas();
    };
  }, [aktif, bolehBacaLibur]);

  useEffect(() => {
    if (!aktif) return;
    let terlepas = false;
    const lepasPendengar = () => {
      if (terlepas) return;
      terlepas = true;
      window.removeEventListener("pointerdown", buka);
      window.removeEventListener("keydown", buka);
    };
    const buka = () => {
      void audioSynth.bukaKunci().then((siap) => {
        setTerkunci(!siap);
        if (siap) lepasPendengar();
      });
    };
    buka();
    window.addEventListener("pointerdown", buka);
    window.addEventListener("keydown", buka);
    return lepasPendengar;
  }, [aktif]);

  useEffect(() => {
    if (!aktif || periods.length === 0) return;
    const periksa = () => {
      const sekarang = new Date();
      const tanggal = formatTanggalOperasional(sekarang);
      if (liburAktif.has(tanggal)) return;
      const pukul = formatJamOperasional(sekarang).slice(0, 5);
      const tercatat = bacaSudahBerbunyi(tanggal);
      const baris = barisBelBerbunyi(
        periods,
        config.unit,
        hariDariTanggal(tanggal),
      ).find(
        (row) =>
          row.jam_mulai === pukul &&
          !tercatat.has(`${tanggal}|${row.id_jam_pelajaran}`),
      );
      if (!baris) return;
      catatSudahBerbunyi(tanggal, baris.id_jam_pelajaran);
      void bunyikanBel(baris).then((berbunyi) => setTerkunci(!berbunyi));
    };
    periksa();
    const timer = setInterval(periksa, 1000);
    return () => clearInterval(timer);
  }, [aktif, periods, config.unit, liburAktif]);

  if (!aktif || !terkunci) return null;
  return (
    <button
      type="button"
      onClick={() => {
        void audioSynth.bukaKunci().then((siap) => setTerkunci(!siap));
      }}
      className="fixed bottom-4 right-4 z-50 rounded-xl border border-amber-300/40 bg-amber-500/90 px-4 py-2 text-sm font-bold text-slate-950 shadow-lg"
    >
      Ketuk untuk mengaktifkan suara bel
    </button>
  );
}
