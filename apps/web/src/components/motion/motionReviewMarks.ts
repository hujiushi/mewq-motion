import { MOTION_FPS, type MotionReviewMark } from "@t3tools/contracts";
import type { MotionManifest } from "./motionManifest";
import { locateTimelineFrame, type PlacedTimelineClip } from "./motionTimeline";

type Anchor = Pick<MotionReviewMark, "sceneId" | "sceneFrame" | "mediaPath">;

export function reviewMarkAnchor(
  manifest: MotionManifest,
  clips: readonly PlacedTimelineClip[],
  frame: number,
): Anchor | undefined {
  const total = clips.at(-1)?.end ?? 0;
  if (total <= 0) return;
  const position = Math.max(0, Math.min(total - 1, Math.floor(frame + 1e-7)));
  const item = locateTimelineFrame(clips, position);
  if (!item) return;
  const local = item.clip.inFrame + position - item.start;
  const mediaFrame = (item.clip.media?.startFrame ?? 0) + local;
  const master = Boolean(manifest.masterPath && item.clip.media?.path === manifest.masterPath);
  const scene = master
    ? manifest.scenes.find(
        ({ startFrame, seconds }) =>
          startFrame !== undefined &&
          mediaFrame >= startFrame &&
          mediaFrame < startFrame + Math.round(seconds * MOTION_FPS),
      )
    : manifest.scenes.find(({ id }) => id === item.clip.sceneId);
  if (!scene?.relativePath) return;
  const sceneFrame = master ? mediaFrame - (scene.startFrame ?? 0) : local;
  if (sceneFrame < 0 || sceneFrame >= Math.round(scene.seconds * MOTION_FPS)) return;
  return { sceneId: scene.id, sceneFrame, mediaPath: scene.relativePath };
}

export function reviewMarkTimelineFrame(
  manifest: MotionManifest,
  clips: readonly PlacedTimelineClip[],
  mark: Anchor,
) {
  const scene = manifest.scenes.find(
    ({ id, relativePath }) => id === mark.sceneId && relativePath === mark.mediaPath,
  );
  if (!scene || mark.sceneFrame >= Math.round(scene.seconds * MOTION_FPS)) return;
  for (const { clip, start } of clips) {
    const master = Boolean(manifest.masterPath && clip.media?.path === manifest.masterPath);
    if (!master && clip.sceneId !== scene.id) continue;
    if (master && scene.startFrame === undefined) continue;
    const sourceFrame = master
      ? (scene.startFrame ?? 0) + mark.sceneFrame - (clip.media?.startFrame ?? 0)
      : mark.sceneFrame;
    if (sourceFrame >= clip.inFrame && sourceFrame < clip.outFrame)
      return start + sourceFrame - clip.inFrame;
  }
  return undefined;
}
