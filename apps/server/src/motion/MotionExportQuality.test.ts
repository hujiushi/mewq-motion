// @effect-diagnostics nodeBuiltinImport:off -- Exercises the local FFmpeg binary with temporary media.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { expect, it } from "vite-plus/test";
import { inspectMotionExportQuality } from "./MotionExportQuality.ts";

const run = NodeUtil.promisify(NodeChildProcess.execFile);

it("reports time ranges and integrated loudness from the encoded MP4", async () => {
  await using directory = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-quality-"),
  );
  const video = NodePath.join(directory.path, "test.mp4");
  await run("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=160x90:r=30:d=0.6",
    "-f",
    "lavfi",
    "-i",
    "color=c=white:s=160x90:r=30:d=2.4",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.2*sin(2*PI*220*t)*gte(t\\,1):d=3",
    "-filter_complex",
    "[0:v][1:v]concat=n=2:v=1:a=0[video]",
    "-map",
    "[video]",
    "-map",
    "2:a",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    video,
  ]);
  const result = await inspectMotionExportQuality(video, 3, new AbortController().signal);
  expect(result.status).toBe("checked");
  if (result.status !== "checked") return;
  expect(result.issues).toEqual([
    { kind: "black", start: 0, end: expect.closeTo(0.6, 1) },
    { kind: "silence", start: 0, end: expect.closeTo(1, 1) },
    { kind: "freeze", start: expect.closeTo(0.6, 1), end: 3 },
  ]);
  expect(result.integratedLufs).toBeLessThan(-14);
  expect(result.integratedLufs).toBeGreaterThan(-30);
  expect(result.truePeakDbtp).toBeDefined();
  expect(result.truePeakDbtp!).toBeLessThan(0);

  const exempted = await inspectMotionExportQuality(video, 3, new AbortController().signal, {
    exemptRanges: [
      { start: 0, end: 1 },
      { start: 0.6, end: 3 },
    ],
  });
  expect(exempted.status).toBe("checked");
  if (exempted.status !== "checked") return;
  expect(exempted.issues).toEqual([{ kind: "black", start: 0, end: expect.closeTo(0.6, 1) }]);
});

it("reports picture checks even when the export has no audio stream", async () => {
  await using directory = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-quality-"),
  );
  const video = NodePath.join(directory.path, "mute.mp4");
  await run("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=160x90:r=30:d=1",
    "-c:v",
    "libx264",
    video,
  ]);
  const result = await inspectMotionExportQuality(video, 1, new AbortController().signal);
  expect(result).toEqual({
    status: "checked",
    audio: false,
    issues: [{ kind: "black", start: 0, end: 1 }],
  });
});
