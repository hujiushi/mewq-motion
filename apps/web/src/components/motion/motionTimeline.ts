import {
  MOTION_FPS,
  MOTION_MAX_ADJUSTMENTS,
  MOTION_MAX_IMPORTED_AUDIO_CLIPS,
  MOTION_MAX_SOURCE_AUDIO_CLIPS,
  MOTION_MAX_VIDEO_CLIPS,
  MotionTimeline,
  type MotionAudioClip,
  type MotionTimelineClip,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { sampleMotionTransform, trimMotionGrade } from "@t3tools/shared/motionEffects";

import type { MotionManifest } from "./motionManifest";

export interface PlacedTimelineClip {
  readonly clip: MotionTimelineClip;
  readonly start: number;
  readonly end: number;
}

export type MotionRangeEdit = "move" | "start" | "end";

const seekStepMilliseconds = 2;
const millisecondsPerFrame = 1_000 / MOTION_FPS;

export function quantizeMotionSeek(frame: number, endFrame: number) {
  const time =
    Math.round((frame * millisecondsPerFrame) / seekStepMilliseconds) * seekStepMilliseconds;
  return Math.min(endFrame, Math.max(0, (time * MOTION_FPS) / 1_000));
}

export function motionClock(frame: number, fractionDigits = 3) {
  const milliseconds = Math.round(frame * millisecondsPerFrame);
  const seconds = Math.floor(milliseconds / 1_000);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const second = String(seconds % 60).padStart(2, "0");
  const fraction = String(milliseconds % 1_000)
    .padStart(3, "0")
    .slice(0, fractionDigits);
  return `${minutes}:${second}.${fraction}`;
}

const rulerSteps = [1, 2, 3, 5, 6, 10, 15, 30, 60, 90, 150, 300, 450, 900, 1_800, 3_600, 9_000];
const rulerMillisecondSteps = [2, 5, 10, 20, 50, 100, 200];

export function motionRulerScale(frameCount: number, pixelWidth: number) {
  const pixelsPerFrame = pixelWidth / frameCount;
  const milliseconds = pixelsPerFrame >= 36;
  const steps = milliseconds ? rulerMillisecondSteps : rulerSteps;
  const frameUnit = milliseconds ? millisecondsPerFrame : 1;
  const units = frameCount * frameUnit;
  const pixelsPerUnit = pixelWidth / units;
  const major = steps.find((step) => step * pixelsPerUnit >= 60 - 0.000001) ?? units;
  const minor =
    steps.find((step) => major % step === 0 && step * pixelsPerUnit >= 6 - 0.000001) ?? major;
  return {
    unit: milliseconds ? "milliseconds" : major < MOTION_FPS ? "frames" : "seconds",
    units,
    frameUnit,
    major,
    minor,
  } as const;
}

export function editMotionRange(
  clip: { readonly startFrame: number; readonly endFrame: number },
  mode: MotionRangeEdit,
  delta: number,
  limit: number,
  snap?: { readonly frame: number; readonly tolerance: number },
) {
  const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(value)));
  const start = clamp(clip.startFrame, 0, limit - 1);
  const end = clamp(clip.endFrame, start + 1, limit);
  if (mode === "move") {
    const length = Math.min(limit, clip.endFrame - clip.startFrame);
    const rawStart = clip.startFrame + delta;
    const nearStart =
      snap &&
      Math.abs(rawStart - snap.frame) <= snap.tolerance &&
      snap.frame >= 0 &&
      snap.frame <= limit - length;
    const nearEnd =
      snap &&
      Math.abs(rawStart + length - snap.frame) <= snap.tolerance &&
      snap.frame >= length &&
      snap.frame <= limit;
    const snapped =
      nearStart || nearEnd
        ? nearStart &&
          (!nearEnd || Math.abs(rawStart - snap.frame) <= Math.abs(rawStart + length - snap.frame))
          ? snap.frame
          : snap.frame - length
        : undefined;
    const startFrame = snapped ?? clamp(rawStart, 0, limit - length);
    return { startFrame, endFrame: startFrame + length, snapped: snapped !== undefined };
  }
  const raw = (mode === "start" ? clip.startFrame : clip.endFrame) + delta;
  const minimum = mode === "start" ? 0 : start + 1;
  const maximum = mode === "start" ? end - 1 : limit;
  const snapped =
    !!snap &&
    snap.frame >= minimum &&
    snap.frame <= maximum &&
    Math.abs(raw - snap.frame) <= snap.tolerance;
  const value = snapped ? snap.frame : clamp(raw, minimum, maximum);
  return {
    startFrame: mode === "start" ? value : start,
    endFrame: mode === "end" ? value : end,
    snapped,
  };
}

export function placeTimelineClips(clips: readonly MotionTimelineClip[]) {
  let end = 0;
  return clips.map((clip): PlacedTimelineClip => {
    const start = end;
    end += clip.outFrame - clip.inFrame;
    return { clip, start, end };
  });
}

export function locateTimelineFrame(clips: readonly PlacedTimelineClip[], frame: number) {
  const end = clips.at(-1)?.end ?? 0;
  const position = Math.max(0, frame >= end ? end - 1 : frame);
  const placed = clips.find(({ end }) => position < end);
  return (
    placed && {
      ...placed,
      sourceFrame:
        (placed.clip.media?.startFrame ?? 0) + placed.clip.inFrame + position - placed.start,
    }
  );
}

export function trimMotionClip(
  clip: MotionTimelineClip,
  inFrame: number,
  outFrame: number,
): MotionTimelineClip {
  const offset = inFrame - clip.inFrame;
  const length = outFrame - inFrame;
  const points = clip.keyframes;
  const grade = trimMotionGrade(clip.grade, offset, length);
  const trimmed = { ...clip, inFrame, outFrame, ...(grade ? { grade } : {}) };
  if (!points?.length) return trimmed;
  const last = length - 1;
  const keyframes = [
    { ...sampleMotionTransform(points, offset), frame: 0 },
    ...points
      .filter(({ frame }) => frame > offset && frame - offset < last)
      .map((point) => ({ ...point, frame: point.frame - offset })),
    ...(last > 0 ? [{ ...sampleMotionTransform(points, offset + last), frame: last }] : []),
  ];
  return { ...trimmed, keyframes };
}

export function splitTimelineClip(
  clips: readonly MotionTimelineClip[],
  id: string,
  frame: number,
  newId: string,
) {
  const placed = placeTimelineClips(clips).find(({ clip }) => clip.id === id);
  if (!placed || frame <= placed.start || frame >= placed.end) return clips;
  const middle = placed.clip.inFrame + frame - placed.start;
  return clips.flatMap((clip) =>
    clip.id === id
      ? [
          trimMotionClip(clip, clip.inFrame, middle),
          { ...trimMotionClip(clip, middle, clip.outFrame), id: newId },
        ]
      : [clip],
  );
}

export function timelineAudio(timeline: MotionTimeline): readonly MotionAudioClip[] {
  if (timeline.sourceAudioDetached) return timeline.audio;
  const occupied = new Set([
    ...timeline.video.map(({ id }) => id),
    ...timeline.audio.map(({ id }) => id),
    ...(timeline.adjustments ?? []).map(({ id }) => id),
  ]);
  const source = placeTimelineClips(timeline.video).flatMap(
    ({ clip, start }): MotionAudioClip[] => {
      if (!clip.media || clip.media.hasAudio === false) return [];
      let id = `source:${clip.id}`;
      for (let suffix = 1; occupied.has(id); suffix++) id = `source:${clip.id}:${suffix}`;
      occupied.add(id);
      return [
        {
          id,
          lane: "source",
          label: clip.media.title,
          path: clip.media.path,
          frames: clip.media.startFrame + clip.media.frames,
          peaks: [],
          startFrame: start,
          inFrame: clip.media.startFrame + clip.inFrame,
          outFrame: clip.media.startFrame + clip.outFrame,
          volume: timeline.sourceVolume,
        },
      ];
    },
  );
  return [...source, ...timeline.audio];
}

function detachSource(timeline: MotionTimeline, ids: ReadonlySet<string>): MotionTimeline {
  if (timeline.sourceAudioDetached) return timeline;
  const audio = timelineAudio(timeline);
  return audio.some(({ id, lane }) => lane === "source" && ids.has(id))
    ? { ...timeline, audio, sourceAudioDetached: true }
    : timeline;
}

export function editTimelineAudio(
  timeline: MotionTimeline,
  id: string,
  change: (clip: MotionAudioClip) => MotionAudioClip,
): MotionTimeline {
  const edit = detachSource(timeline, new Set([id]));
  return { ...edit, audio: edit.audio.map((clip) => (clip.id === id ? change(clip) : clip)) };
}

export function removeTimelineClips(
  timeline: MotionTimeline,
  selected: ReadonlySet<string>,
): MotionTimeline {
  const edit = detachSource(timeline, selected);
  return {
    ...edit,
    video: edit.video.filter(({ id }) => !selected.has(id)),
    audio: edit.audio.filter(({ id }) => !selected.has(id)),
    ...(edit.adjustments && {
      adjustments: edit.adjustments.filter(({ id }) => !selected.has(id)),
    }),
  };
}

function splitTargets(timeline: MotionTimeline, selected: ReadonlySet<string>, frame: number) {
  const inside = (id: string, start: number, end: number) =>
    selected.has(id) && start < frame && frame < end;
  const video = placeTimelineClips(timeline.video).find(({ clip, start, end }) =>
    inside(clip.id, start, end),
  );
  const lanes = timelineAudio(timeline);
  const audio = lanes.filter(({ id, startFrame, inFrame, outFrame }) =>
    inside(id, startFrame, startFrame + outFrame - inFrame),
  );
  const adjustments = (timeline.adjustments ?? []).filter(({ id, startFrame, endFrame }) =>
    inside(id, startFrame, endFrame),
  );
  const expanded = [...lanes, ...audio];
  const canSplit =
    (video !== undefined || audio.length > 0 || adjustments.length > 0) &&
    (video === undefined || timeline.video.length < MOTION_MAX_VIDEO_CLIPS) &&
    (timeline.adjustments?.length ?? 0) + adjustments.length <= MOTION_MAX_ADJUSTMENTS &&
    expanded.filter(({ lane }) => lane === "source").length <= MOTION_MAX_SOURCE_AUDIO_CLIPS &&
    expanded.filter(({ lane }) => lane !== "source").length <= MOTION_MAX_IMPORTED_AUDIO_CLIPS;
  return { video, audio, adjustments, canSplit };
}

export function canSplitTimeline(
  timeline: MotionTimeline,
  selected: ReadonlySet<string>,
  frame: number,
) {
  return splitTargets(timeline, selected, frame).canSplit;
}

export function splitTimeline(
  timeline: MotionTimeline,
  selected: ReadonlySet<string>,
  frame: number,
  newId: () => string,
): MotionTimeline {
  const targets = splitTargets(timeline, selected, frame);
  if (!targets.canSplit) return timeline;
  const audioIds = new Set(targets.audio.map(({ id }) => id));
  const adjustmentIds = new Set(targets.adjustments.map(({ id }) => id));
  const videoSource =
    targets.video &&
    timelineAudio(timeline).find(
      ({ lane, startFrame }) => lane === "source" && startFrame === targets.video!.start,
    );
  const edit = detachSource(
    timeline,
    videoSource ? new Set([...audioIds, videoSource.id]) : audioIds,
  );
  return {
    ...edit,
    video: targets.video
      ? splitTimelineClip(edit.video, targets.video.clip.id, frame, newId())
      : edit.video,
    audio: edit.audio.flatMap((clip) => {
      if (!audioIds.has(clip.id)) return [clip];
      const middle = clip.inFrame + frame - clip.startFrame;
      return [
        { ...clip, outFrame: middle },
        {
          ...clip,
          id: newId(),
          startFrame: frame,
          inFrame: middle,
          ...(clip.lane === "voice" && { captionSourceId: clip.captionSourceId ?? clip.id }),
        },
      ];
    }),
    ...(edit.adjustments && {
      adjustments: edit.adjustments.flatMap((clip) =>
        adjustmentIds.has(clip.id)
          ? [
              {
                ...clip,
                endFrame: frame,
                grade: trimMotionGrade(clip.grade, 0, frame - clip.startFrame),
              },
              {
                ...clip,
                id: newId(),
                startFrame: frame,
                grade: trimMotionGrade(clip.grade, frame - clip.startFrame, clip.endFrame - frame),
              },
            ]
          : [clip],
      ),
    }),
  };
}

const decodeTimeline = Schema.decodeUnknownSync(Schema.fromJsonString(MotionTimeline));

export function resolveTimeline(
  manifest: MotionManifest,
  contents?: string | MotionTimeline,
  whole = false,
): MotionTimeline {
  let saved: MotionTimeline | undefined;
  try {
    if (contents) saved = typeof contents === "string" ? decodeTimeline(contents) : contents;
  } catch {
    // A malformed project edit can be repaired by reopening and saving the manifest's default cut.
  }
  const scenes = new Map(
    manifest.scenes.map((scene) => [scene.id, Math.round(scene.seconds * MOTION_FPS)]),
  );
  const pin = (clip: MotionTimelineClip): MotionTimelineClip => {
    if (clip.media) return clip;
    const scene = manifest.scenes.find(({ id }) => id === clip.sceneId);
    if (!scene) return clip;
    const mediaPath =
      manifest.masterPath && scene.startFrame !== undefined
        ? manifest.masterPath
        : scene.relativePath;
    return mediaPath
      ? {
          ...clip,
          media: {
            path: mediaPath,
            startFrame: mediaPath === manifest.masterPath ? (scene.startFrame ?? 0) : 0,
            frames: Math.round(scene.seconds * MOTION_FPS),
            title: scene.title,
          },
        }
      : clip;
  };
  const original: NonNullable<MotionManifest["cut"]> =
    (manifest.masterPath ? undefined : manifest.cut) ??
    manifest.scenes.map(({ id }) => ({
      sceneId: id,
      inSeconds: 0,
      outSeconds: (scenes.get(id) ?? 0) / MOTION_FPS,
    }));
  if (!saved) {
    if (whole && manifest.masterPath && manifest.masterFrames)
      return {
        version: 1,
        sourceVolume: 1,
        audio: [],
        video: [
          {
            id: "master",
            sceneId: "master",
            inFrame: 0,
            outFrame: manifest.masterFrames,
            media: {
              path: manifest.masterPath,
              startFrame: 0,
              frames: manifest.masterFrames,
              title: manifest.title,
            },
          },
        ],
      };
    return {
      version: 1,
      video: original.map(({ sceneId, inSeconds, outSeconds, brightness, saturation }, index) =>
        pin({
          id: `scene-${index}-${sceneId}`,
          sceneId,
          inFrame: Math.round(inSeconds * MOTION_FPS),
          outFrame: Math.round(outSeconds * MOTION_FPS),
          ...(brightness === undefined ? {} : { brightness }),
          ...(saturation === undefined ? {} : { saturation }),
        }),
      ),
      audio: [],
      sourceVolume: 1,
    };
  }
  return {
    ...saved,
    video: saved.video.flatMap((clip) => {
      if (clip.media) return [clip];
      const max = scenes.get(clip.sceneId);
      if (max === undefined || max === 0) return [];
      const outFrame = Math.min(clip.outFrame, max);
      const inFrame = Math.min(clip.inFrame, outFrame - 1);
      return inFrame < 0 ? [] : [pin({ ...clip, inFrame, outFrame })];
    }),
  };
}
