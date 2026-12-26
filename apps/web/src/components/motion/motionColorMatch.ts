import { MOTION_FPS, type MotionAdjustment, type MotionGrade } from "@t3tools/contracts";
import {
  motionGradeStackAtFrame,
  packMotionGradeStack,
  sampleMotionGrade,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import type { PlacedTimelineClip } from "./motionTimeline";

export function measureColor(pixels: Uint8ClampedArray) {
  const histogram = new Uint32Array(256);
  let count = 0,
    warmth = 0,
    tint = 0,
    chroma = 0,
    neutrals = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue;
    const r = pixels[i]!,
      g = pixels[i + 1]!,
      b = pixels[i + 2]!;
    const y = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722);
    if (y < 6 || y > 249) continue;
    histogram[y] = histogram[y]! + 1;
    count++;
    const span = Math.max(r, g, b) - Math.min(r, g, b);
    chroma += span;
    if (span < 52) {
      warmth += r - b;
      tint += (r + b) / 2 - g;
      neutrals++;
    }
  }
  if (!count) throw new Error("No usable midtones");
  function percentile(p: number) {
    let remaining = count * p;
    for (const [y, n] of histogram.entries()) {
      remaining -= n;
      if (remaining <= 0) return y / 255;
    }
    return 1;
  }
  return {
    mid: percentile(0.5),
    range: percentile(0.95) - percentile(0.05),
    chroma: chroma / count / 255,
    white:
      neutrals >= count * 0.08
        ? { warmth: warmth / neutrals / 255, tint: tint / neutrals / 255 }
        : null,
  };
}

type Color = ReturnType<typeof measureColor>;
const limit = (value: number, max: number) => Math.min(max, Math.max(-max, value));
export function matchColor(source: Color, reference?: Color): MotionGrade {
  const weight = reference ? 0.8 : 0.58;
  const contrast = 1 + limit(((reference?.range ?? 0.69) - source.range) * weight, 0.2);
  const neutral = reference ? reference.white : { warmth: 0, tint: 0 };
  const white = source.white;
  return {
    brightness: limit(
      (((reference?.mid ?? 0.48) - source.mid - (contrast - 1) * (source.mid - 0.5)) * weight) /
        0.3,
      0.32,
    ),
    contrast,
    saturation:
      1 +
      limit(
        (((reference?.chroma ?? source.chroma) - source.chroma) / Math.max(0.16, source.chroma)) *
          weight,
        0.26,
      ),
    temperature:
      white && neutral ? limit(((neutral.warmth - white.warmth) * weight) / 0.3, 0.29) : 0,
    tint: white && neutral ? limit(((neutral.tint - white.tint) * weight) / 0.168, 0.24) : 0,
  };
}

export type ColorShot = PlacedTimelineClip & { url: string };
async function seekFrame(video: HTMLVideoElement, url: string, time: number, signal: AbortSignal) {
  try {
    await new Promise<void>((resolve, reject) => {
      signal.onabort = () => reject(signal.reason);
      video.onerror = () => reject(new Error("Video unavailable"));
      video.onloadedmetadata = () => {
        video.currentTime = time;
      };
      video.onseeked = () => resolve();
      video.crossOrigin = "anonymous";
      video.muted = true;
      video.preload = "auto";
      video.src = url;
    });
  } finally {
    video.onloadedmetadata = video.onerror = video.onseeked = signal.onabort = null;
  }
}

export async function analyzeColors(
  shots: ColorShot[],
  layers: readonly MotionAdjustment[],
  mode: "auto" | "match" | File,
  signal: AbortSignal,
) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas unavailable");
  const output = document.createElement("canvas");
  const renderer = createMotionGradeRenderer(output);
  const video = document.createElement("video");
  function draw(source: CanvasImageSource, w: number, h: number) {
    const scale = 240 / Math.max(w, h);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    context!.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  const measure = () => measureColor(context.getImageData(0, 0, canvas.width, canvas.height).data);
  const results = [];
  try {
    let reference: Color | undefined;
    if (typeof mode !== "string") {
      const image = await createImageBitmap(mode);
      try {
        draw(image, image.width, image.height);
        reference = measure();
      } finally {
        image.close();
      }
    }
    for (const { clip, url, start, end } of shots) {
      signal.throwIfAborted();
      const offset = Math.floor((end - start) / 2);
      const frame = start + offset;
      await seekFrame(
        video,
        url,
        ((clip.media?.startFrame ?? 0) + clip.inFrame + offset + 0.5) / MOTION_FPS,
        AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      );
      draw(video, video.videoWidth, video.videoHeight);
      const stack = motionGradeStackAtFrame(
        clip.grade ?? { brightness: clip.brightness ?? 0, saturation: clip.saturation ?? 1 },
        layers,
        frame,
        start,
      );
      if (stack.length) {
        renderer.draw(
          canvas,
          canvas.width,
          canvas.height,
          packMotionGradeStack(stack),
          frame,
          true,
        );
        context.drawImage(output, 0, 0);
      }
      const source = measure();
      if (mode === "match" && !reference) {
        reference = source;
        continue;
      }
      const grade = matchColor(source, reference);
      renderer.draw(
        canvas,
        canvas.width,
        canvas.height,
        packMotionGradeStack([sampleMotionGrade(grade, 0)]),
        frame,
        true,
      );
      results.push({
        startFrame: start,
        endFrame: end,
        grade,
        before: canvas.toDataURL("image/jpeg"),
        after: output.toDataURL("image/jpeg"),
      });
    }
    return results;
  } finally {
    video.removeAttribute("src");
    video.load();
    renderer.dispose();
  }
}
