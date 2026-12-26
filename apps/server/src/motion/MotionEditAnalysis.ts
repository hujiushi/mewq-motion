import {
  MOTION_FPS,
  MOTION_MIN_SCENE_FRAMES,
  type MotionTimeline,
  type MotionEditOperation,
} from "@t3tools/contracts";

type VideoClips = MotionTimeline["video"];

export function analysisFrames(video: VideoClips, requested?: readonly number[]) {
  const total = video.reduce((sum, clip) => sum + clip.outFrame - clip.inFrame, 0);
  if (!total) throw new Error("Add a video clip before inspecting the edit.");
  if (requested) {
    if (
      requested.length < 1 ||
      requested.length > 6 ||
      requested.some((frame) => !Number.isInteger(frame) || frame < 0 || frame >= total)
    )
      throw new Error("Choose 1 to 6 frames inside the current edit.");
    return [...new Set(requested)].sort((a, b) => a - b);
  }
  if (video.length > 1 && video.length <= 6) {
    let start = 0;
    return video.map((clip) => {
      const length = clip.outFrame - clip.inFrame;
      const frame = start + Math.floor(length / 2);
      start += length;
      return frame;
    });
  }
  const count = Math.min(6, total);
  return Array.from({ length: count }, (_, i) => Math.floor((total * (i + 0.5)) / count));
}

export function describeFrame(video: VideoClips, frame: number) {
  let start = 0;
  for (const clip of video) {
    const end = start + clip.outFrame - clip.inFrame;
    if (frame < end) return { clipId: clip.id, sourceFrame: clip.inFrame + frame - start };
    start = end;
  }
  throw new Error("Frame outside the active edit.");
}

export function musicHitFrames(
  clip: MotionTimeline["audio"][number],
  hits: readonly number[],
  total: number,
) {
  return hits.flatMap((seconds) => {
    const frame = Math.round(seconds * MOTION_FPS);
    const placed = clip.startFrame + frame - clip.inFrame;
    return frame < clip.inFrame ||
      frame >= clip.outFrame ||
      placed >= total ||
      (clip.fadeIn && frame <= clip.fadeIn.startFrame) ||
      (clip.fadeOut && frame >= clip.fadeOut.endFrame)
      ? []
      : [placed];
  });
}

export function suggestBeatTrims(video: VideoClips, hits: readonly number[]) {
  const operations: MotionEditOperation[] = [];
  let end = 0;
  for (const clip of video.slice(0, -1)) {
    const length = clip.outFrame - clip.inFrame;
    end += length;
    if (
      clip.keyframes?.length ||
      Object.values(clip.grade?.keyframes ?? {}).some((points) => points.length)
    )
      continue;
    const beat = hits.findLast((frame) => frame <= end);
    if (beat === undefined) continue;
    const trim = end - beat;
    // Each ripple changes the positions of all subsequent cuts. Music stays anchored.
    if (!trim || trim > 4 || length - trim < MOTION_MIN_SCENE_FRAMES) continue;
    operations.push({ type: "trim", clipId: clip.id, outFrame: clip.outFrame - trim });
    end = beat;
    if (operations.length === 64) break;
  }
  return operations;
}
