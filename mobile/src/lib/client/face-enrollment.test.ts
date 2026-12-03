import { describe, expect, test } from "bun:test";
import {
  createEnrollmentProgress,
  ENROLLMENT_STEPS,
  type FacePoseAngles,
  type FacePoseSample,
  isFacingCameraForSmile,
  matchesEnrollmentPose,
  SMILE_HOLD_MS,
  smileCountdownSeconds,
  stepEnrollment,
} from "./face-enrollment";

function makeSample(yaw: number, pitch: number, seed: number): FacePoseSample {
  return {
    embedding: [seed, seed + 1],
    angles: { yaw, pitch, roll: 0 },
  };
}

function completeFiveSteps(
  baseline: FacePoseAngles = { yaw: 0.02, pitch: 0.08, roll: 0 },
) {
  let state = createEnrollmentProgress();
  const poses: FacePoseSample[] = [
    { embedding: [1], angles: baseline },
    {
      embedding: [2],
      angles: { yaw: baseline.yaw - 0.22, pitch: baseline.pitch, roll: 0 },
    },
    {
      embedding: [3],
      angles: { yaw: baseline.yaw + 0.22, pitch: baseline.pitch, roll: 0 },
    },
    {
      embedding: [4],
      angles: { yaw: baseline.yaw, pitch: baseline.pitch - 0.18, roll: 0 },
    },
    {
      embedding: [5],
      angles: { yaw: baseline.yaw, pitch: baseline.pitch + 0.18, roll: 0 },
    },
  ];
  let now = 0;
  for (const pose of poses) {
    now += 200;
    state = stepEnrollment(state, pose, now);
    now += 200;
    state = stepEnrollment(state, pose, now);
  }
  return { state, now };
}

describe("face-enrollment", () => {
  test("mencocokkan 5 pose relatif terhadap acuan tahap 1", () => {
    const baseline: FacePoseAngles = { yaw: 0.05, pitch: 0.1, roll: 0 };
    expect(matchesEnrollmentPose("lurus", baseline, null)).toBe(true);
    expect(
      matchesEnrollmentPose("lurus", { yaw: 0.35, pitch: 0, roll: 0 }, null),
    ).toBe(false);
    expect(
      matchesEnrollmentPose(
        "kiri",
        { yaw: -0.15, pitch: 0.1, roll: 0 },
        baseline,
      ),
    ).toBe(true);
    expect(
      matchesEnrollmentPose(
        "kiri",
        { yaw: 0.25, pitch: 0.1, roll: 0 },
        baseline,
      ),
    ).toBe(false);
    expect(
      matchesEnrollmentPose(
        "kanan",
        { yaw: 0.25, pitch: 0.1, roll: 0 },
        baseline,
      ),
    ).toBe(true);
    expect(
      matchesEnrollmentPose(
        "atas",
        { yaw: 0.05, pitch: -0.05, roll: 0 },
        baseline,
      ),
    ).toBe(true);
    expect(
      matchesEnrollmentPose(
        "bawah",
        { yaw: 0.05, pitch: 0.26, roll: 0 },
        baseline,
      ),
    ).toBe(true);
    expect(
      matchesEnrollmentPose(
        "lurus",
        { yaw: Number.NaN, pitch: 0, roll: 0 },
        null,
      ),
    ).toBe(false);
  });

  test("tahap hanya lulus setelah 2 frame stabil berturut-turut", () => {
    let state = createEnrollmentProgress();
    state = stepEnrollment(state, makeSample(0, 0, 1), 100);
    expect(state.stepIndex).toBe(0);
    expect(state.stableFrames).toBe(1);
    expect(state.justCompletedStep).toBeNull();

    // Wajah lepas di tengah: hitungan frame stabil ulang ke 0, tetap di tahap 1.
    state = stepEnrollment(state, null, 300);
    expect(state.stepIndex).toBe(0);
    expect(state.stableFrames).toBe(0);
    expect(state.faceVisible).toBe(false);

    state = stepEnrollment(state, makeSample(0, 0, 1), 500);
    state = stepEnrollment(state, makeSample(0, 0, 2), 700);
    expect(state.stepIndex).toBe(1);
    expect(state.justCompletedStep).toBe("lurus");
    expect(state.samples).toHaveLength(1);
  });

  test("5 tahap lulus lalu masuk tahap senyum dengan 5 sampel tersimpan", () => {
    const { state } = completeFiveSteps();
    expect(state.phase).toBe("smile");
    expect(state.stepIndex).toBe(ENROLLMENT_STEPS.length);
    expect(state.samples).toHaveLength(5);
    expect(state.justCompletedStep).toBe("bawah");
    expect(state.smileRemainingMs).toBe(SMILE_HOLD_MS);
  });

  test("tahap senyum: wajah hilang mereset 2 detik SAJA, bukan dari tahap 1", () => {
    const baseline: FacePoseAngles = { yaw: 0.02, pitch: 0.08, roll: 0 };
    const { state: afterSteps, now } = completeFiveSteps(baseline);
    const frontal: FacePoseSample = { embedding: [6], angles: baseline };

    let state = stepEnrollment(afterSteps, frontal, now + 500);
    expect(state.phase).toBe("smile");
    expect(state.smileRemainingMs).toBe(2000);
    expect(smileCountdownSeconds(state.smileRemainingMs)).toBe(2);

    state = stepEnrollment(state, frontal, now + 1700);
    expect(state.smileRemainingMs).toBe(800);
    expect(smileCountdownSeconds(state.smileRemainingMs)).toBe(1);

    // Wajah keluar bingkai sebelum 2 detik selesai (tetap tertandai walau beberapa frame kosong).
    state = stepEnrollment(state, null, now + 1900);
    expect(state.phase).toBe("smile");
    expect(state.stepIndex).toBe(5);
    expect(state.samples).toHaveLength(5);
    expect(state.smileHoldStartedAt).toBeNull();
    expect(state.smileRemainingMs).toBe(2000);
    expect(state.smileReset).toBe(true);

    state = stepEnrollment(state, null, now + 2050);
    expect(state.smileReset).toBe(true);
    expect(state.smileRemainingMs).toBe(2000);

    // Wajah kembali menghadap kamera: hitung 2 detik lagi dari awal sampai selesai.
    state = stepEnrollment(state, frontal, now + 2200);
    expect(state.smileRemainingMs).toBe(2000);
    expect(state.smileReset).toBe(false);

    state = stepEnrollment(state, frontal, now + 3300);
    expect(state.phase).toBe("smile");
    expect(smileCountdownSeconds(state.smileRemainingMs)).toBe(1);

    state = stepEnrollment(state, frontal, now + 4200);
    expect(state.phase).toBe("complete");
    expect(state.smileRemainingMs).toBe(0);
    expect(state.samples).toHaveLength(6);
  });

  test("tahap senyum: menengok jauh juga mereset 2 detik tanpa ulang 5 tahap", () => {
    const baseline: FacePoseAngles = { yaw: 0, pitch: 0, roll: 0 };
    expect(
      isFacingCameraForSmile({ yaw: 0.1, pitch: 0.1, roll: 0 }, baseline),
    ).toBe(true);
    expect(
      isFacingCameraForSmile({ yaw: 0.45, pitch: 0, roll: 0 }, baseline),
    ).toBe(false);

    const { state: afterSteps, now } = completeFiveSteps(baseline);
    const frontal: FacePoseSample = { embedding: [6], angles: baseline };
    const turnedAway: FacePoseSample = {
      embedding: [7],
      angles: { yaw: 0.5, pitch: 0, roll: 0 },
    };

    let state = stepEnrollment(afterSteps, frontal, now + 100);
    state = stepEnrollment(state, frontal, now + 1200);
    expect(state.smileRemainingMs).toBe(900);

    state = stepEnrollment(state, turnedAway, now + 1500);
    expect(state.phase).toBe("smile");
    expect(state.samples).toHaveLength(5);
    expect(state.smileRemainingMs).toBe(2000);
    expect(state.smileReset).toBe(true);
  });
});
