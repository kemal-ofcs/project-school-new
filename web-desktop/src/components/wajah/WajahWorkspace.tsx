"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  INPUT,
  LABEL,
  pesanGalat,
  TOMBOL_BAHAYA,
  TOMBOL_KEDUA,
  TOMBOL_UTAMA,
} from "@/components/inventory/gaya";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { hasPermission } from "@/lib/auth/access";
import {
  averageEmbeddings,
  loadFaceEngine,
  readFaceEmbedding,
  readFacePoseSample,
  toFaceVector,
} from "@/lib/client/face-engine";
import {
  createEnrollmentProgress,
  ENROLLMENT_STEP_COPY,
  ENROLLMENT_STEPS,
  type EnrollmentProgress,
  type EnrollmentStepId,
  SMILE_STEP_COPY,
  smileCountdownSeconds,
  stepEnrollment,
} from "@/lib/client/face-enrollment";
import { openFaceCamera, stopVideoStream } from "@/lib/client/scan-photo";
import { useAuth } from "@/lib/context/AuthContext";
import {
  deleteFaceTemplate,
  type FaceTemplateStatus,
  listFaceTemplates,
  saveFaceTemplate,
} from "@/lib/gateways/face-template";
import { ambilFotoPersonil } from "@/lib/gateways/personnel-photo";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { nadaStat, type StatTone } from "@/lib/utils/stat-card";
import { FACE_MODEL_ID } from "@/lib/validations/face-match";

/**
 * Pendaftaran wajah untuk verifikasi 1:1 saat scan. Satu komponen untuk ketiga
 * build (`filesToCopy`); halaman Web dan Mobile hanya membungkusnya.
 *
 * Jalur kamera memandu 5 tahap arah wajah (lurus, kiri, kanan, atas, bawah)
 * lalu konfirmasi akhir menghadap kamera sambil tersenyum selama 2 detik agar
 * sampel vektor lebih tahan sudut scan. Jalur massal tetap membaca foto profil.
 */

type Filter = "semua" | "belum" | "terdaftar" | "ulang";

const LOOP_GAP_MS = 120;
const STEP_CONFIRM_MS = 650;
const HINT_AFTER_MS = 18_000;

type CameraModalMode =
  | "loading_camera"
  | "camera_error"
  | "camera_paused"
  | "ready"
  | "running"
  | "saving";

function statusOf(row: FaceTemplateStatus): Exclude<Filter, "semua"> {
  if (!row.sumber) return "belum";
  return row.model === FACE_MODEL_ID ? "terdaftar" : "ulang";
}

const STATUS_TEXT: Record<Exclude<Filter, "semua">, string> = {
  belum: "Belum terdaftar",
  terdaftar: "Terdaftar",
  ulang: "Perlu daftar ulang",
};

const STATUS_STYLE: Record<Exclude<Filter, "semua">, string> = {
  belum: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  terdaftar: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
  ulang: "border-rose-400/25 bg-rose-400/10 text-rose-200",
};

function jenisLabel(raw: string) {
  const value = raw.trim().toLowerCase();
  if (value === "siswa") return "Siswa";
  if (value === "guru") return "Guru";
  return "Pegawai";
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Foto tidak dapat dibaca."));
    image.src = src;
  });
}

export function WajahWorkspace() {
  const { user } = useAuth();
  const canManage = hasPermission(user, "face_template.manage");
  const isSubmittingRef = useRef(false);

  const [rows, setRows] = useState<FaceTemplateStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("semua");
  const [enrollTarget, setEnrollTarget] = useState<FaceTemplateStatus | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<FaceTemplateStatus | null>(
    null,
  );
  const [bulkOpen, setBulkOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await listFaceTemplates());
      setLoadError(null);
    } catch (error) {
      setLoadError(pesanGalat(error, "Daftar personil tidak dapat dimuat."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return subscribeSyncCompleted(() => void load());
  }, [load]);

  const counts = useMemo(() => {
    const result = { belum: 0, terdaftar: 0, ulang: 0 };
    for (const row of rows) result[statusOf(row)] += 1;
    return result;
  }, [rows]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows
      .filter((row) => filter === "semua" || statusOf(row) === filter)
      .filter(
        (row) =>
          !term ||
          row.nama.toLowerCase().includes(term) ||
          row.idUnik.toLowerCase().includes(term) ||
          row.divisi.toLowerCase().includes(term),
      )
      .slice(0, 300);
  }, [rows, filter, search]);

  const confirmDelete = async () => {
    if (!deleteTarget || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await deleteFaceTemplate(deleteTarget.idUnik);
      setMessage({
        tone: "ok",
        text: `Wajah ${deleteTarget.nama} dihapus. Scan berikutnya ditandai "Belum Terdaftar".`,
      });
      setDeleteTarget(null);
      await load();
    } catch (error) {
      setMessage({
        tone: "error",
        text: pesanGalat(error, "Wajah gagal dihapus."),
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["terdaftar", "emerald", "check"],
            ["belum", "amber", "clock"],
            ["ulang", "rose", "alert"],
          ] as [keyof typeof counts, Exclude<StatTone, "clean">, IconName][]
        ).map(([key, tone, icon]) => (
          <div
            key={key}
            data-tone={nadaStat(counts[key], tone)}
            className="stat-card rounded-2xl p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="stat-card-label text-[11px] font-bold uppercase">
                {STATUS_TEXT[key]}
              </p>
              <Icon name={icon} className="stat-card-icon size-4 shrink-0" />
            </div>
            <p className="stat-card-value mt-1 text-xl font-black">
              {counts[key]}
            </p>
          </div>
        ))}
      </div>

      {message ? (
        <output
          className={`block rounded-xl border px-3 py-2 text-sm ${
            message.tone === "ok"
              ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
              : "border-rose-400/25 bg-rose-400/10 text-rose-200"
          }`}
        >
          {message.text}
        </output>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="wajah-cari" className={LABEL}>
            Cari personil
          </label>
          <input
            id="wajah-cari"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nama, ID, atau divisi"
            className={INPUT}
          />
        </div>
        <div className="sm:w-56">
          <label htmlFor="wajah-filter" className={LABEL}>
            Status pendaftaran
          </label>
          <select
            id="wajah-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
            className={INPUT}
          >
            <option value="semua">Semua</option>
            <option value="belum">Belum terdaftar</option>
            <option value="terdaftar">Terdaftar</option>
            <option value="ulang">Perlu daftar ulang</option>
          </select>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            disabled={counts.belum + counts.ulang === 0}
            className={TOMBOL_KEDUA}
          >
            Daftar massal dari foto profil
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-slate-400">
          Memuat daftar personil…
        </p>
      ) : loadError ? (
        <div className="space-y-3 rounded-2xl border border-rose-400/25 bg-rose-400/10 p-4 text-center">
          <p className="text-sm text-rose-200">
            {loadError} Periksa koneksi, lalu muat ulang.
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void load();
            }}
            className={TOMBOL_KEDUA}
          >
            Muat ulang
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">
          Belum ada personil aktif. Tambahkan guru, siswa, atau pegawai lebih
          dulu, lalu daftarkan wajahnya di sini.
        </p>
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">
          Tidak ada personil yang cocok dengan pencarian atau status ini.
        </p>
      ) : (
        <ul className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-slate-900/50">
          {visible.map((row) => {
            const status = statusOf(row);
            return (
              <li
                key={row.idUnik}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {row.nama || row.idUnik}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {jenisLabel(row.jenisPersonil)} · {row.idUnik}
                    {row.divisi ? ` · ${row.divisi}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[status]}`}
                  >
                    {STATUS_TEXT[status]}
                    {row.sumber === "foto_profil" ? " · dari foto" : ""}
                  </span>
                  {canManage ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setEnrollTarget(row)}
                        className={TOMBOL_KEDUA}
                      >
                        {status === "belum" ? "Daftarkan" : "Daftar ulang"}
                      </button>
                      {row.sumber ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(row)}
                          aria-label={`Hapus wajah ${row.nama}`}
                          className={TOMBOL_KEDUA}
                        >
                          Hapus
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {visible.length === 300 ? (
        <p className="text-center text-xs text-slate-400">
          Menampilkan 300 personil pertama. Persempit dengan pencarian.
        </p>
      ) : null}

      {enrollTarget ? (
        <CameraEnrollModal
          target={enrollTarget}
          onClose={() => setEnrollTarget(null)}
          onSaved={(nama) => {
            setEnrollTarget(null);
            setMessage({ tone: "ok", text: `Wajah ${nama} terdaftar.` });
            void load();
          }}
        />
      ) : null}

      {bulkOpen ? (
        <BulkEnrollModal
          targets={rows.filter((row) => statusOf(row) !== "terdaftar")}
          onClose={() => {
            setBulkOpen(false);
            void load();
          }}
        />
      ) : null}

      {deleteTarget ? (
        <Modal
          isOpen
          title="Hapus wajah terdaftar?"
          onClose={() => setDeleteTarget(null)}
        >
          <p className="text-sm text-slate-300">
            Wajah <strong className="text-white">{deleteTarget.nama}</strong>{" "}
            dihapus dari semua terminal pada sinkronisasi berikutnya. Absensinya
            tetap berjalan dan ditandai &ldquo;Belum Terdaftar&rdquo;.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className={TOMBOL_KEDUA}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              className={TOMBOL_BAHAYA}
            >
              Hapus wajah
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function waitMs(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function CameraEnrollModal({
  target,
  onClose,
  onSaved,
}: {
  target: FaceTemplateStatus;
  onClose: () => void;
  onSaved: (nama: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isSubmittingRef = useRef(false);
  const activeRunIdRef = useRef(0);
  const openRequestIdRef = useRef(0);

  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [mode, setMode] = useState<CameraModalMode>("loading_camera");
  const [engineReady, setEngineReady] = useState(false);
  const [progress, setProgress] = useState<EnrollmentProgress>(
    createEnrollmentProgress,
  );
  const [confirmedStep, setConfirmedStep] = useState<EnrollmentStepId | null>(
    null,
  );
  const [showTip, setShowTip] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const releaseCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      streamRef.current = null;
    }
    stopVideoStream(videoRef.current);
  }, []);

  // Kamera dilepas lewat streamRef saat modal tertutup: di React 19
  // videoRef.current sudah dilepas sebelum cleanup effect berjalan.
  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      openRequestIdRef.current += 1;
      releaseCamera();
    };
  }, [releaseCamera]);

  // Lepas kamera saat tab atau aplikasi pindah ke latar belakang.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        activeRunIdRef.current += 1;
        openRequestIdRef.current += 1;
        isSubmittingRef.current = false;
        releaseCamera();
        setConfirmedStep(null);
        setShowTip(false);
        setMode("camera_paused");
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [releaseCamera]);

  const openCamera = useCallback(
    async (targetFacing: "user" | "environment") => {
      const requestId = openRequestIdRef.current + 1;
      openRequestIdRef.current = requestId;
      activeRunIdRef.current += 1;
      isSubmittingRef.current = false;
      // Hentikan stream lama lebih dulu sebelum membuka kamera baru (WebView Android).
      releaseCamera();
      setMode("loading_camera");
      setError(null);
      setConfirmedStep(null);
      setShowTip(false);
      setProgress(createEnrollmentProgress());

      try {
        void loadFaceEngine()
          .then(() => {
            if (openRequestIdRef.current === requestId) setEngineReady(true);
          })
          .catch(() => undefined);
        const stream = await openFaceCamera(targetFacing);
        const video = videoRef.current;
        if (openRequestIdRef.current !== requestId || !video) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        if (openRequestIdRef.current === requestId) setMode("ready");
      } catch {
        if (openRequestIdRef.current === requestId) {
          setMode("camera_error");
          setError(
            "Kamera tidak dapat dibuka. Izinkan akses kamera atau tutup aplikasi lain yang sedang memakainya, lalu tekan Ganti kamera.",
          );
        }
      }
    },
    [releaseCamera],
  );

  useEffect(() => {
    void openCamera(facing);
  }, [facing, openCamera]);

  const resetToReady = useCallback(() => {
    activeRunIdRef.current += 1;
    isSubmittingRef.current = false;
    setConfirmedStep(null);
    setShowTip(false);
    setError(null);
    setProgress(createEnrollmentProgress());
    setMode(streamRef.current ? "ready" : "camera_paused");
  }, []);

  const startEnrollment = async () => {
    const video = videoRef.current;
    if (!video || isSubmittingRef.current || mode !== "ready") return;

    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;
    isSubmittingRef.current = true;
    setMode("running");
    setError(null);
    setConfirmedStep(null);
    setShowTip(false);

    let current = createEnrollmentProgress();
    setProgress(current);

    try {
      await loadFaceEngine();
      if (activeRunIdRef.current !== runId) return;
      setEngineReady(true);

      let stepStartedAt = performance.now();

      while (activeRunIdRef.current === runId && current.phase !== "complete") {
        const sample = await readFacePoseSample(video);
        if (activeRunIdRef.current !== runId) return;

        const now = performance.now();
        current = stepEnrollment(current, sample, now);
        setProgress(current);

        if (current.justCompletedStep) {
          setConfirmedStep(current.justCompletedStep);
          setShowTip(false);
          await waitMs(STEP_CONFIRM_MS);
          if (activeRunIdRef.current !== runId) return;
          setConfirmedStep(null);
          stepStartedAt = performance.now();
          continue;
        }

        if (current.phase === "complete") break;

        if (now - stepStartedAt >= HINT_AFTER_MS) {
          setShowTip(true);
        }

        await waitMs(LOOP_GAP_MS);
      }

      if (activeRunIdRef.current !== runId) return;

      setMode("saving");
      const vector = toFaceVector(averageEmbeddings(current.samples));
      if (!vector) {
        setError("Data wajah tidak valid. Ulangi pendaftaran.");
        setMode("ready");
        return;
      }

      await saveFaceTemplate({
        idUnik: target.idUnik,
        model: vector.model,
        vektor: vector.vektor,
        jumlahSampel: current.samples.length,
        sumber: "kamera",
      });
      if (activeRunIdRef.current !== runId) return;
      releaseCamera();
      onSaved(target.nama);
    } catch (caught) {
      if (activeRunIdRef.current === runId) {
        setError(pesanGalat(caught, "Wajah gagal didaftarkan."));
        setMode("ready");
      }
    } finally {
      if (activeRunIdRef.current === runId) {
        isSubmittingRef.current = false;
      }
    }
  };

  const isRunning = mode === "running";
  const isSaving = mode === "saving";
  const busy = isRunning || isSaving;
  const activeStepId = ENROLLMENT_STEPS[progress.stepIndex];
  const countdown = smileCountdownSeconds(progress.smileRemainingMs);
  const progressItems = [
    ...ENROLLMENT_STEPS.map((id) => ({
      id,
      label: ENROLLMENT_STEP_COPY[id].short,
    })),
    { id: "senyum", label: SMILE_STEP_COPY.short },
  ];

  return (
    <Modal isOpen title={`Daftarkan wajah ${target.nama}`} onClose={onClose}>
      <div className="space-y-3">
        <ol
          className="grid grid-cols-6 gap-1.5"
          aria-label="Tahap pendaftaran wajah"
        >
          {progressItems.map((item, index) => {
            const completed =
              progress.phase === "complete" || index < progress.stepIndex;
            const active =
              (isRunning || isSaving) &&
              confirmedStep === null &&
              !completed &&
              ((progress.phase === "steps" && index === progress.stepIndex) ||
                (progress.phase === "smile" &&
                  index === ENROLLMENT_STEPS.length));
            return (
              <li key={item.id}>
                <div
                  className={`h-1.5 rounded-full ${
                    completed
                      ? "bg-emerald-400"
                      : active
                        ? "bg-sky-400"
                        : "bg-white/10"
                  }`}
                />
                <p
                  className={`mt-1 truncate text-center text-[10px] font-bold ${
                    completed
                      ? "text-emerald-300"
                      : active
                        ? "text-sky-300"
                        : "text-slate-400"
                  }`}
                >
                  {completed ? "✓" : item.label}
                </p>
              </li>
            );
          })}
        </ol>

        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-slate-950">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Pratinjau kamera pendaftaran wajah"
            className={`aspect-[4/3] w-full bg-black object-cover ${
              facing === "user" ? "scale-x-[-1]" : ""
            }`}
          >
            <track kind="captions" />
          </video>

          {confirmedStep ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-emerald-950/75">
              <div className="grid size-16 place-items-center rounded-full bg-emerald-400 text-3xl font-black text-slate-950">
                ✓
              </div>
              <p className="text-sm font-black text-emerald-200">
                Tahap {ENROLLMENT_STEP_COPY[confirmedStep].short} berhasil
              </p>
            </div>
          ) : null}

          {isRunning && !confirmedStep && progress.phase === "smile" ? (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
                <div
                  className={`grid size-16 place-items-center rounded-full border-2 text-2xl font-black ${
                    progress.smileHoldStartedAt !== null
                      ? "border-emerald-300 bg-emerald-950/85 text-emerald-200"
                      : "border-amber-300/70 bg-slate-950/85 text-amber-200"
                  }`}
                >
                  {countdown}
                </div>
              </div>
              <div className="absolute inset-x-0 bottom-0 space-y-1.5 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent p-4">
                <p className="text-center text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Tahap terakhir
                </p>
                <p className="text-center text-lg font-black text-white">
                  {SMILE_STEP_COPY.prompt}
                </p>
                <output className="block text-center text-xs text-slate-200">
                  {progress.smileHoldStartedAt !== null
                    ? `Tahan wajah di kamera (${countdown} detik lagi)...`
                    : progress.smileReset
                      ? "Wajah lepas dari kamera. Hitung mundur diulang ke 2 detik."
                      : "Hadapkan wajah ke kamera agar hitungan 2 detik dimulai."}
                </output>
              </div>
            </>
          ) : null}

          {isRunning &&
          !confirmedStep &&
          progress.phase === "steps" &&
          activeStepId ? (
            <div className="absolute inset-x-0 bottom-0 space-y-1.5 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent p-4">
              <p className="text-center text-xs font-bold uppercase tracking-wider text-emerald-300">
                Tahap {progress.stepIndex + 1} dari {ENROLLMENT_STEPS.length}
              </p>
              <p className="text-center text-lg font-black text-white">
                {ENROLLMENT_STEP_COPY[activeStepId].prompt}
              </p>
              <output className="block text-center text-xs text-slate-200">
                {!engineReady
                  ? "Menyiapkan pengenal wajah..."
                  : !progress.faceVisible
                    ? "Wajah belum terbaca. Posisikan wajah di tengah bingkai."
                    : showTip
                      ? "Tambah cahaya di depan wajah dan gerakkan kepala sedikit lebih jelas."
                      : ENROLLMENT_STEP_COPY[activeStepId].hint}
              </output>
            </div>
          ) : null}

          {isSaving ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 p-6 text-center">
              <output className="text-sm font-bold text-emerald-200">
                Menyimpan data wajah...
              </output>
            </div>
          ) : null}

          {mode === "camera_paused" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/85 p-6 text-center">
              <p className="text-sm text-slate-200">
                Kamera dijeda karena jendela berpindah ke latar belakang.
              </p>
              <button
                type="button"
                onClick={() => void openCamera(facing)}
                className={TOMBOL_UTAMA}
              >
                Nyalakan ulang kamera
              </button>
            </div>
          ) : null}
        </div>

        <p className="text-xs text-slate-400">
          Minta {target.nama} mengikuti 5 arah wajah (lurus, kiri, kanan, atas,
          bawah), lalu hadap ke kamera sambil tersenyum selama 2 detik.
        </p>

        {error ? (
          <p className="text-sm text-rose-200" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              setFacing((currentFacing) =>
                currentFacing === "user" ? "environment" : "user",
              )
            }
            disabled={busy}
            className={TOMBOL_KEDUA}
          >
            Ganti kamera
          </button>
          {isRunning ? (
            <button
              type="button"
              onClick={resetToReady}
              className={TOMBOL_KEDUA}
            >
              Ulangi dari awal
            </button>
          ) : mode === "camera_error" ? (
            <button
              type="button"
              onClick={() => void openCamera(facing)}
              className={TOMBOL_UTAMA}
            >
              Coba buka kamera lagi
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startEnrollment()}
              disabled={mode !== "ready"}
              className={TOMBOL_UTAMA}
            >
              {isSaving
                ? "Menyimpan..."
                : mode === "loading_camera"
                  ? "Membuka kamera..."
                  : "Mulai pendaftaran"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function BulkEnrollModal({
  targets,
  onClose,
}: {
  targets: FaceTemplateStatus[];
  onClose: () => void;
}) {
  const isSubmittingRef = useRef(false);
  const cancelRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [tally, setTally] = useState({
    diproses: 0,
    berhasil: 0,
    tanpaFoto: 0,
    tidakTerbaca: 0,
    gagal: 0,
  });

  useEffect(
    () => () => {
      cancelRef.current = true;
    },
    [],
  );

  const run = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    cancelRef.current = false;
    setRunning(true);
    const result = {
      diproses: 0,
      berhasil: 0,
      tanpaFoto: 0,
      tidakTerbaca: 0,
      gagal: 0,
    };
    try {
      await loadFaceEngine();
      // ponytail: satu per satu, bukan paralel — perangkat murah kehabisan
      // memori GPU bila beberapa foto dianalisis bersamaan.
      for (const target of targets) {
        if (cancelRef.current) break;
        result.diproses += 1;
        try {
          const photo = await ambilFotoPersonil(target.idUnik);
          if (!photo?.foto_base64) {
            result.tanpaFoto += 1;
          } else {
            const image = await loadImage(
              `data:${photo.foto_mime};base64,${photo.foto_base64}`,
            );
            const embedding = await readFaceEmbedding(image);
            const vector = embedding ? toFaceVector(embedding) : null;
            if (!vector) {
              result.tidakTerbaca += 1;
            } else {
              await saveFaceTemplate({
                idUnik: target.idUnik,
                model: vector.model,
                vektor: vector.vektor,
                jumlahSampel: 1,
                sumber: "foto_profil",
              });
              result.berhasil += 1;
            }
          }
        } catch {
          result.gagal += 1;
        }
        setTally({ ...result });
      }
    } catch {
      result.gagal = targets.length - result.berhasil;
      setTally({ ...result });
    } finally {
      isSubmittingRef.current = false;
      setRunning(false);
      setDone(true);
    }
  };

  return (
    <Modal
      isOpen
      title="Daftar massal dari foto profil"
      onClose={() => {
        cancelRef.current = true;
        onClose();
      }}
    >
      <div className="space-y-3 text-sm text-slate-300">
        <p>
          {targets.length} personil belum terdaftar atau perlu daftar ulang.
          Wajahnya diambil dari foto profil yang sudah ada. Foto kartu biasanya
          kurang tajam dibanding kamera langsung, jadi personil yang sering
          &ldquo;Tidak Cocok&rdquo; sebaiknya didaftarkan ulang lewat kamera.
        </p>
        {running || done ? (
          <dl className="grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-xs">
            <dt>Diproses</dt>
            <dd className="text-right font-semibold text-white">
              {tally.diproses}/{targets.length}
            </dd>
            <dt>Berhasil</dt>
            <dd className="text-right font-semibold text-emerald-200">
              {tally.berhasil}
            </dd>
            <dt>Tanpa foto profil</dt>
            <dd className="text-right">{tally.tanpaFoto}</dd>
            <dt>Wajah tidak terbaca</dt>
            <dd className="text-right">{tally.tidakTerbaca}</dd>
            <dt>Gagal disimpan</dt>
            <dd className="text-right">{tally.gagal}</dd>
          </dl>
        ) : null}
        <div className="flex justify-end gap-2">
          {running ? (
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
              }}
              className={TOMBOL_KEDUA}
            >
              Hentikan
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void run()}
              disabled={done || targets.length === 0}
              className={TOMBOL_UTAMA}
            >
              Daftarkan {targets.length} personil
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
