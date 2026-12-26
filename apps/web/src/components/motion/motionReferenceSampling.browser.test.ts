import { BufferTarget, CanvasSource, Output, WebMOutputFormat } from "mediabunny";
import { expect, it, vi } from "vite-plus/test";
import { analyze } from "./motionReference";

async function referenceClip(secondsPerFrame = 0.25) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 180;
  const context = canvas.getContext("2d")!;
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const video = new CanvasSource(canvas, { codec: "vp8", bitrate: 200_000 });
  output.addVideoTrack(video, { frameRate: 1 / secondsPerFrame });
  await output.start();
  let time = 0;
  for (const color of ["white", "white", "black", "white", "white", "red", "red", "red"]) {
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    await video.add(time, secondsPerFrame);
    time += secondsPerFrame;
  }
  await output.finalize();
  return URL.createObjectURL(new Blob([target.buffer!], { type: "video/webm" }));
}

it("bounds sampling on a long slideshow and preserves its black segment", async () => {
  const url = await referenceClip(60);
  try {
    using seeks = vi.spyOn(HTMLMediaElement.prototype, "currentTime", "set");
    const progress: number[] = [];
    const rows = await analyze(url, new AbortController().signal, (value) => progress.push(value));
    expect(rows.map((row) => row.start)).toEqual([0, 120, 180, 300]);
    expect(rows.at(-1)?.end).toBe(480);
    expect(progress.at(-1)).toBe(100);
    expect(seeks).not.toHaveBeenCalled();
  } finally {
    URL.revokeObjectURL(url);
  }
});

it("stops decoding when progress cancels the analysis without retrying native seeks", async () => {
  const url = await referenceClip();
  try {
    using seeks = vi.spyOn(HTMLMediaElement.prototype, "currentTime", "set");
    const controller = new AbortController();
    const progress = vi.fn(() => controller.abort());
    await expect(analyze(url, controller.signal, progress)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(progress).toHaveBeenCalledTimes(1);
    expect(seeks).not.toHaveBeenCalled();
  } finally {
    URL.revokeObjectURL(url);
  }
});

it("ignores a one-frame flash and locates the sustained cut without element seeks", async () => {
  const url = await referenceClip();
  try {
    using seeks = vi.spyOn(HTMLMediaElement.prototype, "currentTime", "set");
    const rows = await analyze(url, new AbortController().signal, () => {});
    expect(rows.map((row) => [row.start, row.end])).toEqual([
      [0, 1.25],
      [1.25, 2],
    ]);
    expect(rows[1]?.thumbnail).toMatch(/^data:image\/jpeg/);
    expect(seeks).not.toHaveBeenCalled();
  } finally {
    URL.revokeObjectURL(url);
  }
});
