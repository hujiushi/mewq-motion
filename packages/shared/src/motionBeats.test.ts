import { describe, expect, it } from "vite-plus/test";
import { analyzeMotionBeats, MOTION_BEAT_SAMPLE_RATE } from "./motionBeats.ts";

describe("motion beat analysis", () => {
  it("extracts ordered stronger and softer transients from the uploaded audio", () => {
    const rate = MOTION_BEAT_SAMPLE_RATE;
    const samples = new Float32Array(rate * 3);
    for (const [seconds, amplitude] of [
      [0.5, 0.8],
      [1.15, 0.32],
      [1.75, 0.95],
      [2.44, 0.43],
    ] as const) {
      for (let index = 0; index < 450; index++) {
        samples[Math.round(seconds * rate) + index] =
          amplitude * Math.sin(index * 0.12) * Math.exp(-index / 150);
      }
    }
    const result = analyzeMotionBeats([samples], rate);
    expect(result.durationSeconds).toBe(3);
    expect(result.hits).toHaveLength(2);
    expect(result.soft).toHaveLength(2);
    expect(result.hits[0]).toBeCloseTo(0.5, 1);
    expect(result.hits[1]).toBeCloseTo(1.75, 1);
    expect(result.soft[0]).toBeCloseTo(1.15, 1);
    expect(result.soft[1]).toBeCloseTo(2.44, 1);
  });

  it("returns no candidate beats for silence", () => {
    expect(
      analyzeMotionBeats([new Float32Array(MOTION_BEAT_SAMPLE_RATE)], MOTION_BEAT_SAMPLE_RATE),
    ).toEqual({ durationSeconds: 1, hits: [], soft: [] });
  });
});
