import { describe, expect, it } from "@effect/vitest";
import { MOTION_GRADE_MAX_KEYFRAMES, MOTION_HSL_BANDS } from "@t3tools/contracts";

import {
  combineMotionGrades,
  MOTION_GRADE_PRESETS,
  motionGradeAtFrame,
  motionClipHasGrade,
  motionGradeMatrix,
  motionGradeStackAtFrame,
  motionHslTrackSamples,
  motionHslBandForPixel,
  packMotionGradeStack,
  sampleMotionGrade,
  scaleMotionPreset,
  sampleMotionTransform,
  setMotionGradeKeyframe,
  trimMotionGrade,
} from "./motionEffects.ts";

describe("motion effects", () => {
  it("edits existing keyframes without crossing the parameter limit", () => {
    const points = Array.from({ length: MOTION_GRADE_MAX_KEYFRAMES }, (_, frame) => ({
      frame,
      value: 0.1,
    }));
    const grade = { keyframes: { brightness: points } };
    expect(setMotionGradeKeyframe(grade, "brightness", points.length, 0.5)).toBe(grade);
    const edited = setMotionGradeKeyframe(grade, "brightness", 0, 0.5);
    expect(edited.keyframes?.brightness).toHaveLength(MOTION_GRADE_MAX_KEYFRAMES);
    expect(sampleMotionGrade(edited, 0).brightness).toBe(0.5);
  });

  it("keeps a curve-only adjustment renderable across splits until it is disabled", () => {
    const curves = {
      r: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.75 },
        { x: 1, y: 1 },
      ],
    };
    const grade = { curves, keyframes: { brightness: [{ frame: 20, value: 0 }] } };
    const trimmed = trimMotionGrade(grade, 15, 30);
    expect(trimmed.curves).toEqual(curves);
    expect(motionClipHasGrade(trimmed, [], 0, 30)).toBe(true);
    const packed = packMotionGradeStack(motionGradeStackAtFrame(trimmed, [], 5, 0));
    expect(packed).toHaveLength(1);
    expect(packed[0]?.curves?.[128 * 4 + 1]).toBeCloseTo(0.751);
    const disabled = { ...trimmed, enabled: { curves: false } };
    expect(motionGradeStackAtFrame(disabled, [], 5, 0)).toEqual([]);
    expect(motionClipHasGrade(disabled, [], 0, 30)).toBe(false);
  });

  it("models the color band effects at the negative, neutral, and positive rail positions", () => {
    const hue = motionHslTrackSamples("red", "hue");
    const saturation = motionHslTrackSamples("red", "saturation");
    const lightness = motionHslTrackSamples("red", "lightness");
    expect(hue[0]?.[0]).toBeGreaterThan(315);
    expect(hue.at(-1)?.[0]).toBeLessThan(45);
    expect(hue[4]).toEqual(saturation[4]);
    expect(hue[4]).toEqual(lightness[4]);
    expect(saturation[0]![1]).toBeLessThan(saturation.at(-1)![1]);
    expect(lightness[0]![2]).toBeLessThan(lightness.at(-1)![2]);
    expect(motionHslTrackSamples("cyan", "hue")[4]?.[0]).toBe(180);
  });

  it("keeps all eight new hue rails local and preserves wide rails on older grades", () => {
    for (const band of MOTION_HSL_BANDS) {
      const hue = motionHslTrackSamples(band, "hue");
      const center = hue[4]![0];
      const offset = (angle: number) => ((angle - center + 540) % 360) - 180;
      expect(offset(hue[0]![0])).toBeGreaterThanOrEqual(-45);
      expect(offset(hue[0]![0])).toBeLessThan(-15);
      expect(offset(hue[8]![0])).toBeGreaterThan(15);
      expect(offset(hue[8]![0])).toBeLessThanOrEqual(45);
      const legacy = motionHslTrackSamples(band, "hue", "legacy");
      expect(Math.abs(offset(legacy[8]![0]))).toBeCloseTo(4 * offset(hue[8]![0]));
    }
  });
  it("samples independent grade curves and preserves visible frames across a split", () => {
    const grade = {
      brightness: 0.1,
      keyframes: {
        brightness: [
          { frame: 5, value: 0.1 },
          { frame: 15, value: 0.9 },
        ],
        "blue.saturation": [{ frame: 8, value: -0.6 }],
      },
    };
    expect(sampleMotionGrade(grade, 10).brightness).toBeCloseTo(0.5);
    expect(sampleMotionGrade(grade, 20)["blue.saturation"]).toBeCloseTo(-0.6);
    const right = trimMotionGrade(grade, 10, 9);
    expect(sampleMotionGrade(right, 0)).toEqual(sampleMotionGrade(grade, 10));
    expect(sampleMotionGrade(right, 5)).toEqual(sampleMotionGrade(grade, 15));
    expect(sampleMotionGrade(right, 8)).toEqual(sampleMotionGrade(grade, 18));
  });

  it("applies ranges relative to their start and excludes disabled groups", () => {
    const stack = motionGradeStackAtFrame(
      { brightness: 0.3 },
      [
        {
          id: "a",
          startFrame: 20,
          endFrame: 30,
          grade: { brightness: 0.5, enabled: { basic: false }, fade: 0.2 },
        },
        {
          id: "b",
          startFrame: 25,
          endFrame: 28,
          grade: {
            keyframes: {
              brightness: [
                { frame: 0, value: -0.2 },
                { frame: 2, value: -0.4 },
              ],
            },
          },
        },
      ],
      26,
      5,
    );
    expect(stack.map(({ brightness, fade }) => [brightness, fade])).toEqual([
      [0.3, 0],
      [0, 0.2],
      [-0.30000000000000004, 0],
    ]);
    expect(motionHslBandForPixel(210, 0, 0)).toBe("red");
    expect(motionHslBandForPixel(128, 128, 128)).toBeNull();
  });

  it("preserves neutral colors and combines adjustments inside their half-open ranges", () => {
    expect(motionGradeMatrix(undefined)).toEqual([
      1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0,
    ]);
    const clip = { brightness: 0.15, saturation: 0.8 };
    const adjustments = [
      { id: "a", startFrame: 20, endFrame: 30, grade: { saturation: 0.5 } },
      { id: "b", startFrame: 25, endFrame: 35, grade: { brightness: -0.05 } },
    ];

    expect(motionGradeAtFrame(clip, adjustments, 25).saturation).toBeCloseTo(0.4);
    expect(motionGradeAtFrame(clip, adjustments, 25).brightness).toBeCloseTo(0.1);
    expect(motionGradeAtFrame(clip, adjustments, 30).saturation).toBeCloseTo(0.8);
    expect(motionGradeAtFrame(clip, adjustments, 35)).toEqual(combineMotionGrades(clip));
    expect(new Set(MOTION_GRADE_PRESETS.map(({ id }) => id)).size).toBe(
      MOTION_GRADE_PRESETS.length,
    );
    expect(MOTION_GRADE_PRESETS.filter(({ category }) => category === "landscape")).toHaveLength(4);
    expect(MOTION_GRADE_PRESETS.filter(({ category }) => category === "portrait")).toHaveLength(4);
  });

  it("scales filter parameters from neutral and curves from the identity line", () => {
    const film = MOTION_GRADE_PRESETS.find((preset) => preset.id === "cinema-film")!;
    expect(scaleMotionPreset(film.grade, 0)).toEqual({});
    const half = scaleMotionPreset(film.grade, 0.5);
    expect(half.contrast).toBeCloseTo(1.045);
    expect(half.saturation).toBeCloseTo(0.94);
    expect(half.curves?.r?.[1]?.y).toBeCloseTo(0.215);
    expect(sampleMotionGrade(half, 0).curveLut).toBeDefined();
    expect(scaleMotionPreset(film.grade, 1)).toBe(film.grade);
  });

  it("interpolates simultaneous transform channels and holds the nearest endpoint", () => {
    const keyframes = [
      { frame: 30, x: 240, y: -100, rotation: 60, scale: 1.4, opacity: 0.4 },
      { frame: 10, x: 0, y: 20, rotation: 0, scale: 1, opacity: 1 },
    ];

    expect(sampleMotionTransform([], 30)).toEqual({
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
    });
    expect(sampleMotionTransform(keyframes, 0).y).toBe(20);
    expect(sampleMotionTransform(keyframes, 20)).toEqual({
      x: 120,
      y: -40,
      rotation: 30,
      scale: 1.2,
      opacity: 0.7,
    });
    expect(sampleMotionTransform(keyframes, 100).x).toBe(240);
  });
});
