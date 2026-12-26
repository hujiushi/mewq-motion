import { MOTION_HSL_BANDS, MOTION_HSL_CHANNELS } from "@t3tools/contracts";
import {
  motionHslTrackSamples,
  packMotionGradeStack,
  sampleMotionGrade,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import { expect, it } from "vite-plus/test";
import { measureMotionGrade } from "./motionGradeScopes";

it("measures brightness by image column and counts the graded RGB channels", () => {
  const renderer = createMotionGradeRenderer(document.createElement("canvas"));
  using _dispose = { [Symbol.dispose]: () => renderer.dispose() };
  const source = new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]);
  const output = new Uint8Array(8);
  renderer.draw(source, 2, 1, [], 0, true);
  renderer.read(output);
  const signal = measureMotionGrade(output, 2, 1);
  expect(signal.waveform[100 * 2]).toBe(1);
  expect(signal.waveform[1]).toBe(1);
  expect(signal.average).toBe(50);
  expect(signal.rgb.map((channel) => [channel[0], channel[255]])).toEqual([
    [1, 1],
    [1, 1],
    [1, 1],
  ]);

  const redHalf = {
    curves: {
      r: [
        { x: 0, y: 0 },
        { x: 1, y: 0.5 },
      ],
    },
  };
  renderer.draw(source, 2, 1, packMotionGradeStack([sampleMotionGrade(redHalf, 0)]), 0, true);
  renderer.read(output);
  const graded = measureMotionGrade(output, 2, 1);
  expect(graded.rgb[0][128]).toBe(1);
  expect(graded.rgb[1][255]).toBe(1);
  expect(graded.waveform[11 * 2 + 1]).toBe(1);
  expect(graded.average).toBeLessThan(signal.average);
});

it("grades luminance and individual RGB channels while preserving identity curves", () => {
  const renderer = createMotionGradeRenderer(document.createElement("canvas"));
  using _dispose = { [Symbol.dispose]: () => renderer.dispose() };
  const input = new Uint8Array([64, 96, 128, 255]);
  const actual = new Uint8Array(4);
  const identity = [
    { x: 0, y: 0 },
    { x: 0.3, y: 0.3 },
    { x: 1, y: 1 },
  ];
  const half = [
    { x: 0, y: 0 },
    { x: 1, y: 0.5 },
  ];
  const grades = [
    [{ curves: { l: identity, r: identity, g: identity, b: identity } }, [64, 96, 128, 255]],
    [{ curves: { r: half } }, [32, 96, 128, 255]],
    [{ curves: { g: half } }, [64, 48, 128, 255]],
    [{ curves: { b: half } }, [64, 96, 64, 255]],
    [{ curves: { l: half } }, [18, 50, 82, 255]],
  ] as const;
  for (const [grade, expected] of grades) {
    renderer.draw(input, 1, 1, packMotionGradeStack([sampleMotionGrade(grade, 0)]), 0, false);
    renderer.read(actual);
    expect([...actual]).toEqual(expected);
  }
});

it("uses reference rail colors that match the preview and export shader for every HSL band", () => {
  const source = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  function pixel([hue, saturation, lightness]: readonly [number, number, number]) {
    source.fillStyle = `hsl(${hue} ${saturation * 100}% ${lightness * 100}%)`;
    source.fillRect(0, 0, 1, 1);
    return new Uint8Array(source.getImageData(0, 0, 1, 1).data);
  }
  const renderer = createMotionGradeRenderer(document.createElement("canvas"));
  using _dispose = { [Symbol.dispose]: () => renderer.dispose() };
  const actual = new Uint8Array(4);
  for (const band of MOTION_HSL_BANDS) {
    for (const range of ["local", "legacy"] as const) {
      const channels = range === "local" ? MOTION_HSL_CHANNELS : (["hue"] as const);
      for (const channel of channels) {
        const samples = motionHslTrackSamples(band, channel, range);
        const input = pixel(samples[4]!);
        for (const index of [0, 2, 4, 6, 8]) {
          const grade = sampleMotionGrade(
            {
              [`${band}.${channel}`]: index / 4 - 1,
              ...(range === "local" && { hueRange: range }),
            },
            0,
          );
          renderer.draw(input, 1, 1, packMotionGradeStack([grade]), 0, false);
          renderer.read(actual);
          const expected = pixel(samples[index]!);
          const difference = Math.max(
            ...actual.map((value, channel) => Math.abs(value - expected[channel]!)),
          );
          expect(difference, `${range} ${band}.${channel} at ${index}`).toBeLessThanOrEqual(6);
        }
      }
    }
  }
});
