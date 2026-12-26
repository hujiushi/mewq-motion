// @effect-diagnostics nodeBuiltinImport:off -- FFmpeg emits two bounded binary streams.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import { motionToolExecutable } from "./MotionToolchain.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const edge = 128;
const borderBand = 4;
const pixels = edge * edge;
const bytes = pixels * 3;
const borderPixels = pixels - (edge - borderBand * 2) * (edge - borderBand * 2);

function measure(frame: number, rgb: Buffer) {
  let red = 0;
  let green = 0;
  let blue = 0;
  let saturation = 0;
  let shadows = 0;
  let highlights = 0;
  let edgeBlack = 0;
  for (let pixel = 0; pixel < pixels; pixel++) {
    const offset = pixel * 3;
    const r = rgb.readUInt8(offset);
    const g = rgb.readUInt8(offset + 1);
    const b = rgb.readUInt8(offset + 2);
    red += r;
    green += g;
    blue += b;
    const max = Math.max(r, g, b);
    if (max > 0) saturation += (max - Math.min(r, g, b)) / max;
    const y = luma(r, g, b);
    if (y < 26) shadows++;
    if (y >= 230) highlights++;
    const x = pixel % edge;
    const row = (pixel - x) / edge;
    if (
      y < 12 &&
      (x < borderBand || x >= edge - borderBand || row < borderBand || row >= edge - borderBand)
    ) {
      edgeBlack++;
    }
  }
  const mean = (sum: number) => Math.round((sum * 10) / pixels) / 10;
  return {
    frame,
    meanRed255: mean(red),
    meanGreen255: mean(green),
    meanBlue255: mean(blue),
    meanLuma709_255: mean(luma(red, green, blue)),
    meanHsvSaturationPct: mean(saturation * 100),
    lumaBelow26Pct: mean(shadows * 100),
    lumaAtLeast230Pct: mean(highlights * 100),
    edgeBlackPct: Math.round((edgeBlack * 1000) / borderPixels) / 10,
  };
}

function luma(r: number, g: number, b: number) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export async function analyzeMotionFrames(
  file: string,
  frames: readonly number[],
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (
    frames.length < 1 ||
    frames.length > 12 ||
    frames.some((frame, i) => !Number.isSafeInteger(frame) || frame <= (frames[i - 1] ?? -1))
  ) {
    throw new RangeError("Expected 1–12 strictly increasing nonnegative frame numbers.");
  }

  const columns = frames.length <= 4 ? Math.min(frames.length, 2) : frames.length <= 9 ? 3 : 4;
  const rows = Math.ceil(frames.length / columns);
  const select = frames.map((frame) => `eq(n,${frame})`).join("+");
  const graph = [
    `[0:v:0]trim=end_frame=${Number(frames.at(-1)) + 1},select='${select}',split[view][stats]`,
    `[view]scale=384:384:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,tile=${columns}x${rows}:nb_frames=${frames.length}[sheet]`,
    `[stats]scale=${edge}:${edge}:flags=area,format=rgb24[raw]`,
  ].join(";");
  // With logging disabled, stderr carries only RGB24 samples. Passthrough avoids filling gaps between picks.
  const { stdout, stderr } = await execFile(
    motionToolExecutable("ffmpeg"),
    [
      "-nostdin",
      "-v",
      "quiet",
      "-xerror",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-threads",
      "2",
      "-i",
      file,
      "-filter_complex_threads",
      "2",
      "-filter_complex",
      graph,
      "-map",
      "[sheet]",
      "-frames:v",
      "1",
      "-c:v",
      "mjpeg",
      "-threads",
      "1",
      "-q:v",
      "5",
      "-f",
      "image2pipe",
      "pipe:1",
      "-map",
      "[raw]",
      "-fps_mode",
      "passthrough",
      "-threads",
      "1",
      "-f",
      "rawvideo",
      "pipe:2",
    ],
    {
      encoding: "buffer",
      signal,
      windowsHide: true,
      timeout: 15000,
      killSignal: "SIGKILL",
      maxBuffer: 2 * 1024 * 1024,
    },
  ).catch((cause: unknown) => {
    signal?.throwIfAborted();
    throw new Error("FFmpeg could not analyze the preview.", { cause });
  });
  if (stderr.length !== frames.length * bytes || !stdout.length) {
    throw new RangeError("Preview does not contain every requested frame.");
  }
  return {
    imageBase64: stdout.toString("base64"),
    samples: frames.map((frame, i) => measure(frame, stderr.subarray(i * bytes, (i + 1) * bytes))),
  };
}
