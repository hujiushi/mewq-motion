// @effect-diagnostics nodeBuiltinImport:off -- Generate and decode real FFmpeg fixtures in a disposable directory.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { expect, it } from "@effect/vitest";
import { analyzeMotionFrames } from "./MotionFrameAnalysis.ts";
import { motionToolExecutable } from "./MotionToolchain.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const ffmpeg = motionToolExecutable("ffmpeg");

it.each(["96x54", "54x96"])(
  "selects exact transition frames and preserves %s aspect",
  async (size) => {
    await using dir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-frames-"),
    );
    const file = NodePath.join(dir.path, "preview.mp4");
    const colors = ["black", "red", "blue", "white"];
    const source = colors.map((color, i) => `color=${color}:s=${size}:r=30:d=1[c${i}]`).join(";");
    await execFile(ffmpeg, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      source + ";[c0][c1][c2][c3]concat=n=4:v=1:a=0",
      "-r",
      "30",
      file,
    ]);
    const frames = [0, 29, 30, 59, 60, 119];
    const { imageBase64, samples } = await analyzeMotionFrames(file, frames);
    expect(samples.map((s) => s.frame)).toEqual(frames);
    [0, 0, 54, 54, 18, 255].forEach((expected, i) => {
      expect(Math.abs((samples[i]?.meanLuma709_255 ?? -100) - expected)).toBeLessThan(4);
    });
    expect(samples[0]?.lumaBelow26Pct).toBe(100);
    expect(samples[0]?.edgeBlackPct).toBe(100);
    expect(samples[2]?.meanHsvSaturationPct).toBeGreaterThan(97);
    expect(samples[4]?.meanBlue255).toBeGreaterThan(250);
    expect(samples[5]?.lumaAtLeast230Pct).toBe(100);
    expect(samples[5]?.edgeBlackPct).toBe(0);
    const sheet = NodePath.join(dir.path, "sheet.jpg");
    await NodeFSP.writeFile(sheet, Buffer.from(imageBase64, "base64"));
    const { stdout } = await execFile(
      ffmpeg,
      ["-v", "error", "-i", sheet, "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"],
      { encoding: "buffer", maxBuffer: 2_000_000 },
    );
    const width = size === "96x54" ? 384 : 216;
    const height = size === "96x54" ? 216 : 384;
    expect(stdout.length).toBe(width * height * 6 * 3);
    expect(
      frames.map((_, i) => {
        const x = ((i % 3) + 0.5) * width;
        const y = (Math.floor(i / 3) + 0.5) * height;
        const offset = (y * width * 3 + x) * 3;
        return Array.from(stdout.subarray(offset, offset + 3), (channel) => Number(channel > 128));
      }),
    ).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [1, 1, 1],
    ]);
    await expect(analyzeMotionFrames(file, [0, 120])).rejects.toThrow(/every requested frame/);
    expect((await analyzeMotionFrames(file, [60])).samples).toEqual([samples[4]]);
    const twelve = Array.from({ length: 12 }, (_, i) => i * 10);
    const full = await analyzeMotionFrames(file, twelve);
    expect(full.samples).toHaveLength(12);
    expect(full.samples[0]?.edgeBlackPct).toBe(100);
    expect(full.samples[11]?.edgeBlackPct).toBe(0);
  },
);

it("rejects invalid selections, cancellation and unreadable media", async () => {
  for (const frames of [[], [-1], [1, 1], [2, 1], [0.5], Array.from({ length: 13 }, (_, i) => i)]) {
    await expect(analyzeMotionFrames("", frames)).rejects.toThrow(RangeError);
  }
  await expect(analyzeMotionFrames("", [0], AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  await expect(analyzeMotionFrames("", [0])).rejects.toThrow(/FFmpeg/);
});
