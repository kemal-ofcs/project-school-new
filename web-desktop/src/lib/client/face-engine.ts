"use client";

import type { FaceResult, Human } from "@vladmandic/human";
import type { FacePoseSample } from "@/lib/client/face-enrollment";
import {
  FACE_MODEL_ID,
  FACE_VECTOR_DIM,
  type FaceVector,
  quantizeFaceVector,
} from "@/lib/validations/face-match";

/**
 * Pengenal wajah di perangkat: `@vladmandic/human` (MIT) dengan backend WebGL.
 *
 * Tiga model dibundel di `public/models/wajah/` (blazeface, facemesh, faceres;
 * ±9 MB) supaya tetap offline — tidak ada CDN. Backend WebGL dipilih karena
 * tidak butuh WASM, jadi CSP Desktop cukup `connect-src 'self'` untuk membaca
 * berkas model dari bundelnya sendiri, tanpa `wasm-unsafe-eval`.
 *
 * Model dimuat sekali per halaman, dan kegagalannya TIDAK menahan absensi:
 * pemanggil menerima `null`, scan tetap dikirim, vonisnya `Tidak Diperiksa`.
 * Model yang ganti versi wajib ganti `FACE_MODEL_ID`, karena vektornya tidak
 * sebanding dengan vektor yang sudah terdaftar.
 */

const MODEL_PATH = "/models/wajah/";
/** Wajah di bawah keyakinan ini dianggap tidak terbaca, bukan wajah orang lain. */
const MIN_FACE_SCORE = 0.6;

let engine: Promise<Human> | null = null;

export function loadFaceEngine(): Promise<Human> {
  engine ??= (async () => {
    const { Human } = await import("@vladmandic/human");
    const human = new Human({
      backend: "webgl",
      modelBasePath: MODEL_PATH,
      debug: false,
      warmup: "none",
      // Setiap scan adalah orang yang berbeda; hasil frame sebelumnya tidak
      // boleh dipakai ulang.
      cacheSensitivity: 0,
      face: {
        enabled: true,
        detector: {
          modelPath: "blazeface.json",
          rotation: true,
          maxDetected: 1,
          minConfidence: 0.5,
        },
        mesh: { enabled: true, modelPath: "facemesh.json" },
        attention: { enabled: false },
        iris: { enabled: false },
        description: { enabled: true, modelPath: "faceres.json" },
        emotion: { enabled: false },
        antispoof: { enabled: false },
        liveness: { enabled: false },
        gear: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: false },
      segmentation: { enabled: false },
    });
    await human.load();
    return human;
  })().catch((error) => {
    // Gagal sekali tidak boleh membuat semua percobaan berikutnya ikut gagal.
    engine = null;
    throw error;
  });
  return engine;
}

type FaceSource = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;

const DEFAULT_DETECT_TIMEOUT_MS = 4000;

function isFaceSourceReady(source: FaceSource): boolean {
  if (
    typeof HTMLVideoElement !== "undefined" &&
    source instanceof HTMLVideoElement
  ) {
    return (
      source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0
    );
  }
  if (
    typeof HTMLImageElement !== "undefined" &&
    source instanceof HTMLImageElement
  ) {
    return (
      source.complete && source.naturalWidth > 0 && source.naturalHeight > 0
    );
  }
  return source.width > 0 && source.height > 0;
}

async function detectPrimaryFace(
  source: FaceSource,
  timeoutMs = DEFAULT_DETECT_TIMEOUT_MS,
): Promise<FaceResult | null> {
  if (!isFaceSourceReady(source)) return null;
  const human = await loadFaceEngine();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const detection = human.detect(source).catch(() => {
    engine = null;
    return null;
  });
  try {
    const result = await Promise.race([
      detection,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (!result) return null;
    const face = [...result.face].sort(
      (a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3],
    )[0];
    return face && face.faceScore >= MIN_FACE_SCORE ? face : null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** Vektor mentah wajah terbesar di gambar, atau `null` bila tidak terbaca. */
export async function readFaceEmbedding(
  source: FaceSource,
  timeoutMs = DEFAULT_DETECT_TIMEOUT_MS,
): Promise<number[] | null> {
  const face = await detectPrimaryFace(source, timeoutMs);
  const embedding = face?.embedding;
  return embedding && embedding.length === FACE_VECTOR_DIM
    ? Array.from(embedding)
    : null;
}

/** Vektor wajah beserta sudut 3D kepala (yaw, pitch, roll) untuk pendaftaran terpandu. */
export async function readFacePoseSample(
  source: FaceSource,
  timeoutMs = DEFAULT_DETECT_TIMEOUT_MS,
): Promise<FacePoseSample | null> {
  const face = await detectPrimaryFace(source, timeoutMs);
  const embedding = face?.embedding;
  const angle = face?.rotation?.angle;
  if (
    !embedding ||
    embedding.length !== FACE_VECTOR_DIM ||
    !angle ||
    !Number.isFinite(angle.yaw) ||
    !Number.isFinite(angle.pitch) ||
    !Number.isFinite(angle.roll)
  ) {
    return null;
  }
  return {
    embedding: Array.from(embedding),
    angles: {
      yaw: angle.yaw,
      pitch: angle.pitch,
      roll: angle.roll,
    },
  };
}

/** Rata-rata beberapa sampel setelah masing-masing dinormalkan panjangnya. */
export function averageEmbeddings(samples: readonly number[][]): number[] {
  const sum = new Array<number>(FACE_VECTOR_DIM).fill(0);
  for (const sample of samples) {
    const norm = Math.hypot(...sample) || 1;
    for (let i = 0; i < FACE_VECTOR_DIM; i++) sum[i] += sample[i] / norm;
  }
  return sum.map((value) => value / Math.max(samples.length, 1));
}

export function toFaceVector(embedding: readonly number[]): FaceVector | null {
  const vektor = quantizeFaceVector(embedding);
  return vektor ? { model: FACE_MODEL_ID, vektor } : null;
}

/**
 * Vektor untuk dikirim bersama scan. Tidak pernah melempar dan dibatasi
 * waktu: wajah yang tidak terbaca atau perangkat yang lambat hanya membuat
 * scan dikirim tanpa vektor (`Tidak Diperiksa`), bukan menahan antrean.
 */
export async function scanFaceVector(
  source: FaceSource,
  timeoutMs = DEFAULT_DETECT_TIMEOUT_MS,
): Promise<FaceVector | null> {
  try {
    const embedding = await readFaceEmbedding(source, timeoutMs);
    return embedding ? toFaceVector(embedding) : null;
  } catch {
    return null;
  }
}
