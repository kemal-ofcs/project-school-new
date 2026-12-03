/**
 * Mesin status murni untuk Pendaftaran Wajah 5 tahap + konfirmasi senyum 2 detik.
 *
 * Dipisahkan dari kamera dan React supaya aturan sudut pose, jeda stabil, serta
 * reset hitung mundur 2 detik (tanpa mengulang 5 tahap sebelumnya) bisa diuji
 * deterministik di kedua workspace (`web-desktop` dan `mobile` via sync).
 */

export const ENROLLMENT_STEPS = [
  "lurus",
  "kiri",
  "kanan",
  "atas",
  "bawah",
] as const;

export type EnrollmentStepId = (typeof ENROLLMENT_STEPS)[number];

export interface FacePoseAngles {
  /** Radian dari `@vladmandic/human`: negatif = menengok ke kiri, positif = ke kanan. */
  yaw: number;
  /** Radian dari `@vladmandic/human`: negatif = mendongak ke atas, positif = menunduk ke bawah. */
  pitch: number;
  roll: number;
}

export interface FacePoseSample {
  embedding: number[];
  angles: FacePoseAngles;
}

export interface EnrollmentStepCopy {
  short: string;
  prompt: string;
  hint: string;
}

export const ENROLLMENT_STEP_COPY: Record<
  EnrollmentStepId,
  EnrollmentStepCopy
> = {
  lurus: {
    short: "Lurus",
    prompt: "Hadap lurus ke kamera",
    hint: "Posisikan wajah di tengah bingkai.",
  },
  kiri: {
    short: "Kiri",
    prompt: "Lihat sedikit ke kiri",
    hint: "Tengokkan wajah sedikit ke kiri lalu tahan sebentar.",
  },
  kanan: {
    short: "Kanan",
    prompt: "Lihat sedikit ke kanan",
    hint: "Tengokkan wajah sedikit ke kanan lalu tahan sebentar.",
  },
  atas: {
    short: "Atas",
    prompt: "Lihat sedikit ke atas",
    hint: "Dongakkan wajah sedikit ke atas lalu tahan sebentar.",
  },
  bawah: {
    short: "Bawah",
    prompt: "Lihat sedikit ke bawah",
    hint: "Tundukkan wajah sedikit ke bawah lalu tahan sebentar.",
  },
};

export const SMILE_STEP_COPY: EnrollmentStepCopy = {
  short: "Senyum",
  prompt: "Hadap ke kamera sambil tersenyum",
  hint: "Tahan wajah tetap menghadap kamera selama 2 detik.",
};

/** Batas pose hadap lurus (radian): sekitar ±14 derajat mendatar, ±15 derajat vertikal. */
export const FRONTAL_MAX_YAW = 0.24;
export const FRONTAL_MAX_PITCH = 0.26;
/** Batas hadap depan saat tahap akhir senyum: sedikit lebih longgar agar alami. */
export const SMILE_MAX_YAW = 0.3;
export const SMILE_MAX_PITCH = 0.3;
/** Sudut gerak minimum dari acuan tahap 1: ringan supaya model wajah tetap tajam. */
export const TURN_YAW_MIN = 0.18;
export const TILT_PITCH_MIN = 0.14;
/** Jumlah frame beruntun yang cocok agar satu tahap terkunci. */
export const STABLE_FRAMES_REQUIRED = 2;
/** Lama tahan wajah pada tahap terakhir (ms). */
export const SMILE_HOLD_MS = 2000;

export interface EnrollmentProgress {
  phase: "steps" | "smile" | "complete";
  stepIndex: number;
  stableFrames: number;
  baseline: FacePoseAngles | null;
  samples: number[][];
  smileHoldStartedAt: number | null;
  smileRemainingMs: number;
  faceVisible: boolean;
  justCompletedStep: EnrollmentStepId | null;
  smileReset: boolean;
}

export function createEnrollmentProgress(): EnrollmentProgress {
  return {
    phase: "steps",
    stepIndex: 0,
    stableFrames: 0,
    baseline: null,
    samples: [],
    smileHoldStartedAt: null,
    smileRemainingMs: SMILE_HOLD_MS,
    faceVisible: false,
    justCompletedStep: null,
    smileReset: false,
  };
}

export function matchesEnrollmentPose(
  step: EnrollmentStepId,
  angles: FacePoseAngles,
  baseline: FacePoseAngles | null,
): boolean {
  if (
    !Number.isFinite(angles.yaw) ||
    !Number.isFinite(angles.pitch) ||
    !Number.isFinite(angles.roll)
  ) {
    return false;
  }
  if (step === "lurus") {
    return (
      Math.abs(angles.yaw) <= FRONTAL_MAX_YAW &&
      Math.abs(angles.pitch) <= FRONTAL_MAX_PITCH
    );
  }
  const refYaw = baseline?.yaw ?? 0;
  const refPitch = baseline?.pitch ?? 0;
  const deltaYaw = angles.yaw - refYaw;
  const deltaPitch = angles.pitch - refPitch;

  if (step === "kiri") return deltaYaw <= -TURN_YAW_MIN;
  if (step === "kanan") return deltaYaw >= TURN_YAW_MIN;
  if (step === "atas") return deltaPitch <= -TILT_PITCH_MIN;
  return deltaPitch >= TILT_PITCH_MIN;
}

export function isFacingCameraForSmile(
  angles: FacePoseAngles,
  baseline: FacePoseAngles | null,
): boolean {
  if (!Number.isFinite(angles.yaw) || !Number.isFinite(angles.pitch)) {
    return false;
  }
  const refYaw = baseline?.yaw ?? 0;
  const refPitch = baseline?.pitch ?? 0;
  return (
    Math.abs(angles.yaw - refYaw) <= SMILE_MAX_YAW &&
    Math.abs(angles.pitch - refPitch) <= SMILE_MAX_PITCH
  );
}

/** Angka detik utuh untuk ditampilkan di layar (2 lalu 1). */
export function smileCountdownSeconds(remainingMs: number): number {
  if (remainingMs <= 0) return 0;
  return Math.max(1, Math.ceil(remainingMs / 1000));
}

export function stepEnrollment(
  state: EnrollmentProgress,
  sample: FacePoseSample | null,
  nowMs: number,
): EnrollmentProgress {
  if (state.phase === "complete") {
    return { ...state, justCompletedStep: null, smileReset: false };
  }

  if (state.phase === "steps") {
    const step = ENROLLMENT_STEPS[state.stepIndex];
    if (!step) {
      return {
        ...state,
        phase: "smile",
        justCompletedStep: null,
        smileReset: false,
      };
    }
    if (!sample) {
      return {
        ...state,
        stableFrames: 0,
        faceVisible: false,
        justCompletedStep: null,
        smileReset: false,
      };
    }
    if (!matchesEnrollmentPose(step, sample.angles, state.baseline)) {
      return {
        ...state,
        stableFrames: 0,
        faceVisible: true,
        justCompletedStep: null,
        smileReset: false,
      };
    }

    const nextStable = state.stableFrames + 1;
    if (nextStable < STABLE_FRAMES_REQUIRED) {
      return {
        ...state,
        stableFrames: nextStable,
        faceVisible: true,
        justCompletedStep: null,
        smileReset: false,
      };
    }

    const nextBaseline = step === "lurus" ? sample.angles : state.baseline;
    const nextSamples = [...state.samples, sample.embedding];
    const nextStepIndex = state.stepIndex + 1;
    const finishedAllSteps = nextStepIndex >= ENROLLMENT_STEPS.length;

    return {
      ...state,
      phase: finishedAllSteps ? "smile" : "steps",
      stepIndex: nextStepIndex,
      stableFrames: 0,
      baseline: nextBaseline,
      samples: nextSamples,
      smileHoldStartedAt: null,
      smileRemainingMs: SMILE_HOLD_MS,
      faceVisible: true,
      justCompletedStep: step,
      smileReset: false,
    };
  }

  // Tahap akhir: hitung mundur 2 detik hanya berjalan saat wajah terdeteksi
  // menghadap kamera. Bila lepas, ulang ke 2 detik saja tanpa mengulang tahap 1-5.
  if (!sample || !isFacingCameraForSmile(sample.angles, state.baseline)) {
    return {
      ...state,
      smileHoldStartedAt: null,
      smileRemainingMs: SMILE_HOLD_MS,
      faceVisible: sample !== null,
      justCompletedStep: null,
      smileReset: state.smileReset || state.smileHoldStartedAt !== null,
    };
  }

  const startedAt = state.smileHoldStartedAt ?? nowMs;
  const elapsedMs = Math.max(0, nowMs - startedAt);
  const remainingMs = Math.max(0, SMILE_HOLD_MS - elapsedMs);

  if (remainingMs === 0) {
    return {
      ...state,
      phase: "complete",
      samples: [...state.samples, sample.embedding],
      smileHoldStartedAt: startedAt,
      smileRemainingMs: 0,
      faceVisible: true,
      justCompletedStep: null,
      smileReset: false,
    };
  }

  return {
    ...state,
    smileHoldStartedAt: startedAt,
    smileRemainingMs: remainingMs,
    faceVisible: true,
    justCompletedStep: null,
    smileReset: false,
  };
}
