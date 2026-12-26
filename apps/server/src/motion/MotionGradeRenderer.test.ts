// @effect-diagnostics nodeBuiltinImport:off -- The regression test decodes a real FFmpeg export.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { expect, it } from "@effect/vitest";
import { createMotionGradeSession } from "./MotionGradeRenderer.ts";
import { motionToolExecutable } from "./MotionToolchain.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

it("grades every frame when the source clip starts late in the video", async () => {
  await using directory = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-grade-offset-"),
  );
  const inputPath = NodePath.join(directory.path, "source.mp4");
  const outputPath = NodePath.join(directory.path, "graded.mkv");
  const ffmpeg = motionToolExecutable("ffmpeg");
  await execFile(ffmpeg, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=red:s=64x36:r=30:d=1[a];color=green:s=64x36:r=30:d=1[b];color=blue:s=64x36:r=30:d=1[c];[a][b][c]concat=n=3:v=1:a=0",
    "-f",
    "lavfi",
    "-i",
    "sine=f=220:d=3",
    "-c:a",
    "aac",
    "-r",
    "30",
    "-pix_fmt",
    "yuv420p",
    inputPath,
  ]);
  await using session = createMotionGradeSession();
  await session.grade({
    inputPath,
    outputPath,
    inFrame: 42,
    frameCount: 36,
    width: 64,
    height: 36,
    clipStartFrame: 120,
    videoFilters: "",
    grade: { temperature: 0.08 },
  });
  const { stdout } = await execFile(
    ffmpeg,
    [
      "-v",
      "error",
      "-i",
      outputPath,
      "-vf",
      "scale=1:1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { encoding: "buffer" },
  );
  expect(stdout).toHaveLength(36 * 3);
  const dominantChannels = Array.from({ length: 36 }, (_, frame) => {
    const rgb = Array.from(stdout.subarray(frame * 3, frame * 3 + 3));
    return rgb.indexOf(Math.max(...rgb));
  });
  expect(dominantChannels).toEqual([...Array<number>(18).fill(1), ...Array<number>(18).fill(2)]);
});
