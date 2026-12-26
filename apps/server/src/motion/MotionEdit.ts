import { rippleMotionTracks } from "./MotionRipple.ts";
import {
  MOTION_GRADE_GROUPS,
  type MotionGradeGroup,
  MOTION_MAX_VIDEO_CLIPS,
  MotionEditOperations,
  type MotionEditOperation,
  type MotionTimeline,
} from "@t3tools/contracts";
import { motionHueRange } from "@t3tools/shared/motionEffects";
import * as Schema from "effect/Schema";

const decodeEdits = Schema.decodeSync(MotionEditOperations, { onExcessProperty: "error" });

function indexOfId(items: readonly { readonly id: string }[], id: string) {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0 || items.findLastIndex((item) => item.id === id) !== index) {
    throw new Error(`Expected exactly one match for ID ${id}.`);
  }
  return index;
}

export function applyMotionEdits(
  timeline: MotionTimeline,
  operations: readonly MotionEditOperation[],
): MotionTimeline {
  const edits = decodeEdits(operations);
  const video = [...timeline.video];
  let audio = [...timeline.audio];
  let captions = [...(timeline.captions ?? [])];
  let adjustments = [...(timeline.adjustments ?? [])];
  const reserved = new Set([
    ...[...video, ...audio, ...captions, ...adjustments].map((item) => item.id),
    ...audio.flatMap((item) => (item.captionSourceId ? [item.captionSourceId] : [])),
  ]);
  for (const edit of edits) {
    if (edit.type !== "split") continue;
    if (reserved.has(edit.newClipId)) throw new Error("Split requires an unused timeline ID.");
    reserved.add(edit.newClipId);
  }
  for (const edit of edits) {
    if (edit.type === "caption") {
      const i = indexOfId(captions, edit.captionId);
      if (!edit.text.trim()) throw new Error("Caption text cannot be blank.");
      captions[i] = { ...captions[i]!, text: edit.text };
      continue;
    }
    if (edit.type === "audio") {
      const i = indexOfId(audio, edit.clipId);
      const clip = { ...audio[i]! };
      const { volume, fadeInFrames, fadeOutFrames } = edit;
      if (volume === undefined && fadeInFrames === undefined && fadeOutFrames === undefined) {
        throw new Error("Specify volume or a fade length.");
      }
      const duration = clip.outFrame - clip.inFrame;
      if ((fadeInFrames ?? 0) > duration || (fadeOutFrames ?? 0) > duration) {
        throw new Error("Audio fade cannot exceed the cut.");
      }
      if (volume !== undefined) {
        delete clip.gainDb;
        clip.volume = volume;
      }
      if (fadeInFrames === 0) delete clip.fadeIn;
      else if (fadeInFrames !== undefined)
        clip.fadeIn = { startFrame: clip.inFrame, endFrame: clip.inFrame + fadeInFrames };
      if (fadeOutFrames === 0) delete clip.fadeOut;
      else if (fadeOutFrames !== undefined)
        clip.fadeOut = { startFrame: clip.outFrame - fadeOutFrames, endFrame: clip.outFrame };
      audio[i] = clip;
      continue;
    }
    const i = indexOfId(video, edit.clipId);
    const clip = video[i]!;
    if (edit.type === "grade") {
      const keys = Object.keys(edit.grade) as (keyof typeof edit.grade)[];
      if (!keys.length) throw new Error("Specify at least one grade parameter.");
      if (keys.some((key) => clip.grade?.keyframes?.[key]?.length)) {
        throw new Error("Cannot override a keyframed grade parameter.");
      }
      const grade = clip.grade ?? {
        ...(clip.brightness === undefined ? {} : { brightness: clip.brightness }),
        ...(clip.saturation === undefined ? {} : { saturation: clip.saturation }),
      };
      for (const group of Object.keys(MOTION_GRADE_GROUPS) as MotionGradeGroup[]) {
        if (
          clip.grade?.enabled?.[group] === false &&
          MOTION_GRADE_GROUPS[group].some((key) => keys.includes(key))
        ) {
          throw new Error(`Cannot edit disabled grade group ${group}.`);
        }
      }
      const hueRange = keys.some((key) => key.endsWith(".hue"))
        ? { hueRange: motionHueRange(grade) }
        : {};
      video[i] = { ...clip, grade: { ...grade, ...edit.grade, ...hueRange } };
      continue;
    }
    const previous =
      edit.type !== "split" && (audio.length || captions.length || adjustments.length)
        ? [...video]
        : undefined;
    if (
      (edit.type === "split" || edit.type === "trim") &&
      (clip.keyframes?.length ||
        Object.values(clip.grade?.keyframes ?? {}).some((points) => points.length))
    ) {
      throw new Error("Cannot cut a keyframed clip.");
    }
    switch (edit.type) {
      case "split":
        if (video.length >= MOTION_MAX_VIDEO_CLIPS) {
          throw new Error("Split exceeds the video clip limit.");
        }
        if (edit.atFrame <= clip.inFrame || edit.atFrame >= clip.outFrame)
          throw new Error("Split must be inside the cut.");
        video.splice(
          i,
          1,
          { ...clip, outFrame: edit.atFrame },
          { ...clip, id: edit.newClipId, inFrame: edit.atFrame },
        );
        break;
      case "trim": {
        const { inFrame = clip.inFrame, outFrame = clip.outFrame } = edit;
        if (
          (edit.inFrame === undefined && edit.outFrame === undefined) ||
          inFrame < clip.inFrame ||
          outFrame > clip.outFrame ||
          inFrame >= outFrame
        ) {
          throw new Error("Trim requires a nonempty range within the cut.");
        }
        video[i] = { ...clip, inFrame, outFrame };
        break;
      }
      case "remove":
        if (video.length === 1) throw new Error("Cannot remove the last video clip.");
        video.splice(i, 1);
        break;
      case "move":
        if (edit.toIndex >= video.length) throw new Error("Video index out of range.");
        video.splice(i, 1);
        video.splice(edit.toIndex, 0, clip);
        break;
    }
    if (previous) {
      ({ audio, captions, adjustments } = rippleMotionTracks(
        { ...timeline, video: previous, audio, captions, adjustments },
        video,
        reserved,
      ));
    }
  }
  return {
    ...timeline,
    video,
    audio,
    ...(timeline.captions ? { captions } : {}),
    ...(timeline.adjustments ? { adjustments } : {}),
  };
}
