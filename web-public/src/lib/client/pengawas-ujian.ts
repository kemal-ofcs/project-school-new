"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type JenisPelanggaranClient,
  type KonfigurasiKeamananUjian,
  LABEL_JENIS_PELANGGARAN,
  prioritasPelanggaranBerat,
  type StatusKoreksiPeserta,
} from "@/lib/validations/ujian-pelaksanaan";

export const KONSTANTA_PENGAWAS = {
  COOLDOWN_DEDUP_MS: 2500,
  GRACE_TRANSISI_MS: 3000,
  GRACE_KAMERA_MS: 45_000,
  MAKS_IZIN_KAMERA_PER_BUTIR: 3,
  COOLDOWN_RINGAN_MS: 10_000,
} as const;

export interface MetrikLayarSplitScreen {
  availWidth: number;
  availHeight: number;
  outerWidth: number;
  outerHeight: number;
  innerWidth: number;
  innerHeight: number;
  visualViewportHeight?: number | null;
  inputSedangFokus: boolean;
}

/**
 * Deteksi split-screen HP, floating window, atau sidebar/DevTools docked
 * dengan pengecualian keyboard virtual HP (K-2.C.2).
 */
export function deteksiSplitScreen(metrik: MetrikLayarSplitScreen): boolean {
  const {
    availWidth,
    availHeight,
    outerWidth,
    outerHeight,
    innerWidth,
    innerHeight,
    visualViewportHeight,
    inputSedangFokus,
  } = metrik;

  if (availWidth <= 0 || availHeight <= 0) return false;

  const isPortrait = availHeight >= availWidth;
  if (isPortrait) {
    if (outerHeight > 0 && outerHeight < availHeight * 0.78) {
      return true;
    }
    const vvHeight = visualViewportHeight ?? innerHeight;
    if (
      !inputSedangFokus &&
      Math.abs(innerHeight - vvHeight) < 40 &&
      innerHeight < availHeight * 0.68
    ) {
      return true;
    }
    return false;
  }

  if (outerWidth > 0 && outerWidth < availWidth * 0.78) {
    return true;
  }
  if (outerWidth > 0 && outerWidth - innerWidth > 180) {
    return true;
  }
  return false;
}

export function buatDeduplikatorPelanggaranBerat(
  cooldownMs: number = KONSTANTA_PENGAWAS.COOLDOWN_DEDUP_MS,
) {
  let terakhirMs = -Infinity;
  let jenisAktif: JenisPelanggaranClient | null = null;

  return {
    evaluasi(
      jenis: JenisPelanggaranClient,
      nowMs: number = Date.now(),
    ): {
      kirimKeServer: boolean;
      jenisTampil: JenisPelanggaranClient;
    } {
      if (nowMs - terakhirMs < cooldownMs && jenisAktif !== null) {
        if (
          prioritasPelanggaranBerat(jenis) >
          prioritasPelanggaranBerat(jenisAktif)
        ) {
          jenisAktif = jenis;
        }
        return { kirimKeServer: false, jenisTampil: jenisAktif };
      }
      terakhirMs = nowMs;
      jenisAktif = jenis;
      return { kirimKeServer: true, jenisTampil: jenis };
    },
    reset() {
      terakhirMs = -Infinity;
      jenisAktif = null;
    },
  };
}

export function buatPengelolaIzinKamera(
  durasiMs: number = KONSTANTA_PENGAWAS.GRACE_KAMERA_MS,
  maksPerButir: number = KONSTANTA_PENGAWAS.MAKS_IZIN_KAMERA_PER_BUTIR,
) {
  const hitunganPerButir = new Map<string, number>();
  let aktifSampaiMs = 0;

  return {
    mulai(idButir: string, nowMs: number = Date.now()): boolean {
      const terpakai = hitunganPerButir.get(idButir) ?? 0;
      if (terpakai >= maksPerButir) return false;
      hitunganPerButir.set(idButir, terpakai + 1);
      aktifSampaiMs = nowMs + durasiMs;
      return true;
    },
    akhiri() {
      aktifSampaiMs = 0;
    },
    sedangAktif(nowMs: number = Date.now()): boolean {
      return nowMs < aktifSampaiMs;
    },
    sisaKuota(idButir: string): number {
      return Math.max(0, maksPerButir - (hitunganPerButir.get(idButir) ?? 0));
    },
  };
}

export interface PesanKanalTab {
  tipe: "CLAIM" | "EXIST";
  id: string;
  target?: string;
  ts?: number;
}

export function evaluasiPesanTab(
  pesan: PesanKanalTab | null | undefined,
  tabIdSendiri: string,
  sedangTabGanda: boolean,
): "balas_exist" | "tandai_ganda" | "abaikan" {
  if (!pesan || !pesan.id || pesan.id === tabIdSendiri) return "abaikan";
  if (pesan.tipe === "CLAIM") {
    return sedangTabGanda ? "abaikan" : "balas_exist";
  }
  if (pesan.tipe === "EXIST") {
    if (pesan.target && pesan.target !== tabIdSendiri) return "abaikan";
    return "tandai_ganda";
  }
  return "abaikan";
}

export function adalahPintasanTerlarang(ev: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): boolean {
  const key = ev.key;
  const upper = key.toUpperCase();
  if (key === "F12" || key === "PrintScreen") return true;
  const mod = ev.ctrlKey || ev.metaKey;
  if (!mod) return false;
  if (ev.shiftKey && (upper === "I" || upper === "J" || upper === "C")) {
    return true;
  }
  return upper === "U" || upper === "P" || upper === "S";
}

function adalahElemenInputFokus(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA";
}

function cekDukunganFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.documentElement?.requestFullscreen);
}

interface ItemAntreanPelanggaran {
  jenis: JenisPelanggaranClient;
  detail: string | null;
}

export interface StateTiraiPelanggaran {
  jenis: JenisPelanggaranClient;
  pesan: string;
  pelanggaranEfektif: number;
  batasPelanggaran: number;
}

export function usePengawasUjian(params: {
  idJadwal: string;
  idPeserta: string;
  keamanan: KonfigurasiKeamananUjian;
  aktif: boolean;
  sudahMasukRuang: boolean;
  isTerkunci: boolean;
  pelanggaranAwal: number;
  onUpdatePelanggaran: (data: {
    pelanggaranEfektif: number;
    isTerkunci: boolean;
    alasanTerkunci: string | null;
    statusKoreksi: StatusKoreksiPeserta;
    skorAkhir: number | null;
  }) => void;
  onPerangkatBerbeda: () => void;
}) {
  const {
    idJadwal,
    idPeserta,
    keamanan,
    aktif,
    sudahMasukRuang,
    isTerkunci,
    pelanggaranAwal,
    onUpdatePelanggaran,
    onPerangkatBerbeda,
  } = params;

  const kunciStorage = `ujian_pelanggaran_antrean_${idPeserta}`;
  const [dukungFullscreen, setDukungFullscreen] = useState(true);
  const [tiraiPelanggaran, setTiraiPelanggaran] =
    useState<StateTiraiPelanggaran | null>(null);
  const [splitScreenAktif, setSplitScreenAktif] = useState(false);
  const [toastKeamanan, setToastKeamanan] = useState<string | null>(null);
  const [tabGanda, setTabGanda] = useState(false);
  const tabGandaRef = useRef(false);
  tabGandaRef.current = tabGanda;

  const pelanggaranEfektifRef = useRef(pelanggaranAwal);
  pelanggaranEfektifRef.current = pelanggaranAwal;

  const dedupRef = useRef(buatDeduplikatorPelanggaranBerat());
  const kameraRef = useRef(buatPengelolaIzinKamera());
  const graceTransisiSampaiRef = useRef(0);
  const cooldownRinganRef = useRef<Record<string, number>>({});
  const multiMonitorTercatatRef = useRef(false);
  const antreanOfflineRef = useRef<ItemAntreanPelanggaran[]>([]);
  const tabIdRef = useRef(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : String(Math.random()),
  );

  const muatAntreanOffline = useCallback(() => {
    try {
      const raw = window.sessionStorage.getItem(kunciStorage);
      if (!raw) return;
      const parsed = JSON.parse(raw) as ItemAntreanPelanggaran[];
      if (Array.isArray(parsed)) antreanOfflineRef.current = parsed;
    } catch {
      // Abaikan kegagalan membaca sessionStorage.
    }
  }, [kunciStorage]);

  const simpanAntreanOffline = useCallback(() => {
    try {
      if (antreanOfflineRef.current.length === 0) {
        window.sessionStorage.removeItem(kunciStorage);
      } else {
        window.sessionStorage.setItem(
          kunciStorage,
          JSON.stringify(antreanOfflineRef.current.slice(-20)),
        );
      }
    } catch {
      // Abaikan kegagalan menulis sessionStorage.
    }
  }, [kunciStorage]);

  const kirimSatuPelanggaran = useCallback(
    async (jenis: JenisPelanggaranClient, detail: string | null) => {
      try {
        const res = await fetch(`/api/siswa/ujian/${idJadwal}/pelanggaran`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jenis, detail }),
        });
        if (res.status === 409) {
          onPerangkatBerbeda();
          return true;
        }
        if (!res.ok) return false;
        const isi = await res.json();
        onUpdatePelanggaran({
          pelanggaranEfektif: Number(isi.pelanggaranEfektif ?? 0),
          isTerkunci: Boolean(isi.isTerkunci),
          alasanTerkunci: isi.alasanTerkunci
            ? String(isi.alasanTerkunci)
            : null,
          statusKoreksi: isi.statusKoreksi as StatusKoreksiPeserta,
          skorAkhir: isi.skorAkhir ?? null,
        });
        setTiraiPelanggaran((prev) =>
          prev
            ? {
                ...prev,
                pelanggaranEfektif: Number(
                  isi.pelanggaranEfektif ?? prev.pelanggaranEfektif,
                ),
                batasPelanggaran: Number(
                  isi.batasPelanggaran ?? prev.batasPelanggaran,
                ),
              }
            : null,
        );
        return true;
      } catch {
        // Koneksi terputus sementara; diantrekan ke sessionStorage.
        return false;
      }
    },
    [idJadwal, onPerangkatBerbeda, onUpdatePelanggaran],
  );

  const flushAntreanOffline = useCallback(async () => {
    if (antreanOfflineRef.current.length === 0) return;
    const salinan = [...antreanOfflineRef.current];
    antreanOfflineRef.current = [];
    simpanAntreanOffline();
    for (let i = 0; i < salinan.length; i++) {
      const item = salinan[i];
      if (!item) continue;
      const ok = await kirimSatuPelanggaran(item.jenis, item.detail);
      if (!ok) {
        antreanOfflineRef.current = [
          ...salinan.slice(i),
          ...antreanOfflineRef.current,
        ];
        simpanAntreanOffline();
        break;
      }
    }
  }, [kirimSatuPelanggaran, simpanAntreanOffline]);

  const catatPelanggaranBerat = useCallback(
    (jenis: JenisPelanggaranClient, detail?: string | null) => {
      if (!aktif || isTerkunci || !sudahMasukRuang) return;
      if (Date.now() < graceTransisiSampaiRef.current) return;
      if (kameraRef.current.sedangAktif()) return;

      const evaluasi = dedupRef.current.evaluasi(jenis);
      const jenisTampil = evaluasi.jenisTampil;

      if (
        keamanan.modeKeamanan === "ketat" ||
        (jenisTampil === "keluar_fullscreen" && keamanan.wajibFullscreen)
      ) {
        setTiraiPelanggaran((prev) => ({
          jenis: jenisTampil,
          pesan: LABEL_JENIS_PELANGGARAN[jenisTampil],
          pelanggaranEfektif:
            prev?.pelanggaranEfektif ??
            pelanggaranEfektifRef.current + (evaluasi.kirimKeServer ? 1 : 0),
          batasPelanggaran: keamanan.batasPelanggaran,
        }));
      }

      if (!evaluasi.kirimKeServer) return;

      void kirimSatuPelanggaran(jenisTampil, detail ?? null).then((ok) => {
        if (!ok) {
          antreanOfflineRef.current.push({
            jenis: jenisTampil,
            detail: detail ?? null,
          });
          simpanAntreanOffline();
        }
      });
    },
    [
      aktif,
      isTerkunci,
      sudahMasukRuang,
      keamanan.modeKeamanan,
      keamanan.wajibFullscreen,
      keamanan.batasPelanggaran,
      kirimSatuPelanggaran,
      simpanAntreanOffline,
    ],
  );

  const tampilkanToast = useCallback((pesan: string) => {
    setToastKeamanan(pesan);
    window.setTimeout(() => {
      setToastKeamanan((prev) => (prev === pesan ? null : prev));
    }, 3500);
  }, []);

  const catatPelanggaranRingan = useCallback(
    (
      jenis: JenisPelanggaranClient,
      pesanToast: string | null,
      detail?: string | null,
    ) => {
      if (!aktif || isTerkunci || !sudahMasukRuang) return;
      if (pesanToast) tampilkanToast(pesanToast);

      const now = Date.now();
      const terakhir = cooldownRinganRef.current[jenis] ?? 0;
      if (now - terakhir < KONSTANTA_PENGAWAS.COOLDOWN_RINGAN_MS) return;
      cooldownRinganRef.current[jenis] = now;

      void kirimSatuPelanggaran(jenis, detail ?? null);
    },
    [aktif, isTerkunci, sudahMasukRuang, kirimSatuPelanggaran, tampilkanToast],
  );

  const masukLayarPenuh = useCallback(async () => {
    graceTransisiSampaiRef.current =
      Date.now() + KONSTANTA_PENGAWAS.GRACE_TRANSISI_MS;
    if (typeof document === "undefined") return true;
    const el = document.documentElement;
    if (!el?.requestFullscreen) return false;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      }
      return true;
    } catch {
      // Beberapa browser/iOS menolak fullscreen; tetap lanjut dengan mode fokus maksimal.
      return false;
    }
  }, []);

  const tutupTirai = useCallback(async () => {
    if (keamanan.wajibFullscreen && dukungFullscreen) {
      await masukLayarPenuh();
    } else {
      graceTransisiSampaiRef.current =
        Date.now() + KONSTANTA_PENGAWAS.GRACE_TRANSISI_MS;
    }
    setTiraiPelanggaran(null);
  }, [dukungFullscreen, keamanan.wajibFullscreen, masukLayarPenuh]);

  const mulaiIzinKamera = useCallback((idButir: string) => {
    return kameraRef.current.mulai(idButir);
  }, []);

  const akhiriIzinKamera = useCallback(() => {
    kameraRef.current.akhiri();
  }, []);

  const catatManipulasiTampilan = useCallback(() => {
    catatPelanggaranRingan(
      "manipulasi_tampilan",
      "Manipulasi tampilan soal terdeteksi dan dicatat.",
      "Elemen watermark dimodifikasi atau dihapus.",
    );
  }, [catatPelanggaranRingan]);

  useEffect(() => {
    setDukungFullscreen(cekDukunganFullscreen());
    muatAntreanOffline();
    void flushAntreanOffline();
  }, [flushAntreanOffline, muatAntreanOffline]);

  useEffect(() => {
    if (isTerkunci) {
      setTiraiPelanggaran(null);
      setSplitScreenAktif(false);
    }
  }, [isTerkunci]);

  // Single-tab lock via BroadcastChannel + fallback localStorage.
  useEffect(() => {
    if (!aktif) return;
    const namaKanal = `sppg_ujian_${idPeserta}`;
    const kunciTab = `sppg_tab_aktif_${idPeserta}`;

    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(namaKanal);
      channel.onmessage = (ev) => {
        const data = ev.data as PesanKanalTab | null;
        const aksi = evaluasiPesanTab(
          data,
          tabIdRef.current,
          tabGandaRef.current,
        );
        if (aksi === "balas_exist") {
          channel.postMessage({
            tipe: "EXIST",
            id: tabIdRef.current,
            target: data?.id,
          });
        } else if (aksi === "tandai_ganda") {
          tabGandaRef.current = true;
          setTabGanda(true);
          catatPelanggaranRingan(
            "multi_tab_browser",
            "Ruang ujian sudah aktif di tab lain.",
          );
        }
      };
      channel.postMessage({ tipe: "CLAIM", id: tabIdRef.current });
      return () => {
        channel.close();
      };
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== kunciTab || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue) as PesanKanalTab;
        const aksi = evaluasiPesanTab(
          parsed,
          tabIdRef.current,
          tabGandaRef.current,
        );
        if (aksi === "balas_exist") {
          window.localStorage.setItem(
            kunciTab,
            JSON.stringify({
              tipe: "EXIST",
              id: tabIdRef.current,
              target: parsed.id,
              ts: Date.now(),
            }),
          );
        } else if (aksi === "tandai_ganda") {
          tabGandaRef.current = true;
          setTabGanda(true);
          catatPelanggaranRingan(
            "multi_tab_browser",
            "Ruang ujian sudah aktif di tab lain.",
          );
        }
      } catch {
        // Abaikan JSON rusak dari tab lain.
      }
    };

    window.addEventListener("storage", onStorage);
    try {
      window.localStorage.setItem(
        kunciTab,
        JSON.stringify({
          tipe: "CLAIM",
          id: tabIdRef.current,
          ts: Date.now(),
        }),
      );
    } catch {
      // Abaikan jika localStorage diblokir.
    }
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, [aktif, idPeserta, catatPelanggaranRingan]);

  // Deteksi multi-sinyal saat ujian aktif dan siswa sudah masuk ruang.
  useEffect(() => {
    if (!aktif || isTerkunci || !sudahMasukRuang) return;

    const handleOnline = () => {
      void flushAntreanOffline();
    };

    const handleVisibility = () => {
      if (document.hidden) {
        catatPelanggaranBerat("pindah_tab");
      } else {
        kameraRef.current.akhiri();
      }
    };

    const handleBlur = () => {
      if (document.hidden) return;
      catatPelanggaranBerat("hilang_fokus");
    };

    const handleFullscreen = () => {
      if (
        keamanan.wajibFullscreen &&
        dukungFullscreen &&
        !document.fullscreenElement
      ) {
        catatPelanggaranBerat("keluar_fullscreen");
      }
    };

    const evaluasiSplit = () => {
      if (keamanan.modeKeamanan !== "ketat") return;
      if (Date.now() < graceTransisiSampaiRef.current) return;
      const split = deteksiSplitScreen({
        availWidth: window.screen.availWidth,
        availHeight: window.screen.availHeight,
        outerWidth: window.outerWidth,
        outerHeight: window.outerHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        visualViewportHeight: window.visualViewport?.height ?? null,
        inputSedangFokus: adalahElemenInputFokus(),
      });
      setSplitScreenAktif(split);
      if (split) {
        catatPelanggaranBerat("split_screen");
      }
    };

    const handleBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = "";
    };

    const handleCopyCutPaste = (ev: Event) => {
      if (!keamanan.blokirSalinTempel) return;
      ev.preventDefault();
      catatPelanggaranRingan(
        "salin_tempel",
        "Salin, tempel, dan klik kanan dinonaktifkan selama ujian.",
      );
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (keamanan.modeKeamanan !== "ketat" && !keamanan.blokirSalinTempel) {
        return;
      }
      if (adalahPintasanTerlarang(ev)) {
        ev.preventDefault();
        catatPelanggaranRingan(
          "shortcut_terlarang",
          "Pintasan DevTools, cetak, dan simpan halaman dinonaktifkan.",
        );
      }
    };

    // Cek multi-monitor 1x per sesi (Chromium Screen.isExtended).
    const layar = window.screen as Screen & { isExtended?: boolean };
    if (
      keamanan.modeKeamanan === "ketat" &&
      layar.isExtended === true &&
      !multiMonitorTercatatRef.current
    ) {
      multiMonitorTercatatRef.current = true;
      catatPelanggaranRingan(
        "multi_monitor",
        "Terdeteksi layar tambahan. Gunakan hanya 1 layar saat ujian.",
      );
    }

    const splitAwalTimer = window.setTimeout(
      evaluasiSplit,
      KONSTANTA_PENGAWAS.GRACE_TRANSISI_MS + 100,
    );

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("fullscreenchange", handleFullscreen);
    window.addEventListener("resize", evaluasiSplit);
    window.visualViewport?.addEventListener("resize", evaluasiSplit);
    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("copy", handleCopyCutPaste);
    document.addEventListener("cut", handleCopyCutPaste);
    document.addEventListener("paste", handleCopyCutPaste);
    document.addEventListener("contextmenu", handleCopyCutPaste);
    document.addEventListener("dragstart", handleCopyCutPaste);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.clearTimeout(splitAwalTimer);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("fullscreenchange", handleFullscreen);
      window.removeEventListener("resize", evaluasiSplit);
      window.visualViewport?.removeEventListener("resize", evaluasiSplit);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("copy", handleCopyCutPaste);
      document.removeEventListener("cut", handleCopyCutPaste);
      document.removeEventListener("paste", handleCopyCutPaste);
      document.removeEventListener("contextmenu", handleCopyCutPaste);
      document.removeEventListener("dragstart", handleCopyCutPaste);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    aktif,
    isTerkunci,
    sudahMasukRuang,
    keamanan.modeKeamanan,
    keamanan.wajibFullscreen,
    keamanan.blokirSalinTempel,
    dukungFullscreen,
    catatPelanggaranBerat,
    catatPelanggaranRingan,
    flushAntreanOffline,
  ]);

  return {
    dukungFullscreen,
    tiraiPelanggaran,
    splitScreenAktif,
    toastKeamanan,
    tabGanda,
    masukLayarPenuh,
    tutupTirai,
    mulaiIzinKamera,
    akhiriIzinKamera,
    catatManipulasiTampilan,
  };
}
