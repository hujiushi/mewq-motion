import * as Schema from "effect/Schema";
import {
  MOTION_MAX_VIDEO_CLIPS,
  MotionCaption,
  MotionGrade,
  MotionTimelineClip,
} from "./motionTimeline.ts";

const clipId = MotionTimelineClip.fields.id.annotate({
  description: "Exact video clip ID, not scene ID.",
});
const frame = MotionTimelineClip.fields.inFrame;
const {
  keyframes: _keyframes,
  curves: _curves,
  enabled: _enabled,
  hueRange: _range,
  ...parameters
} = MotionGrade.fields;

export const MotionEditOperation = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("split"),
    clipId,
    atFrame: frame.annotate({
      description: "Source frame inside (inFrame, outFrame). Starts the right clip.",
    }),
    newClipId: MotionTimelineClip.fields.id.annotate({
      description: "Unused ID for the right clip. Left keeps clipId.",
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("trim"),
    clipId,
    inFrame: Schema.optionalKey(
      frame.annotate({ description: "Inclusive source start within current cut." }),
    ),
    outFrame: Schema.optionalKey(
      frame.annotate({ description: "Exclusive source end within current cut." }),
    ),
  }),
  Schema.Struct({ type: Schema.Literal("remove"), clipId }),
  Schema.Struct({
    type: Schema.Literal("move"),
    clipId,
    toIndex: Schema.Int.check(
      Schema.isBetween({ minimum: 0, maximum: MOTION_MAX_VIDEO_CLIPS - 1 }),
    ).annotate({ description: "Zero-based final video index." }),
  }),
  Schema.Struct({
    type: Schema.Literal("grade"),
    clipId,
    grade: Schema.Struct(parameters).annotate({
      description:
        "Merge static numeric parameters only. Contrast and saturation are neutral at 1.",
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("audio"),
    clipId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)).annotate({
      description: "Exact audio clip ID.",
    }),
    volume: Schema.optionalKey(
      Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })).annotate({
        description: "Linear level 0–1, replaces gainDb and preserves mute.",
      }),
    ),
    fadeInFrames: Schema.optionalKey(
      frame.annotate({ description: "Fade length from trimmed start. Zero clears." }),
    ),
    fadeOutFrames: Schema.optionalKey(
      frame.annotate({ description: "Fade length to trimmed end. Zero clears." }),
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("caption"),
    captionId: MotionCaption.fields.id.annotate({ description: "Exact existing subtitle cue ID." }),
    text: MotionCaption.fields.text.annotate({
      description: "Replacement text. Timing and source stay unchanged.",
    }),
  }),
]);
export type MotionEditOperation = typeof MotionEditOperation.Type;

export const MotionEditOperations = Schema.Array(MotionEditOperation)
  .check(Schema.isMinLength(1), Schema.isMaxLength(64))
  .annotate({
    description:
      "Apply 1–64 edits in order. Keep music anchored when trimming, removing or moving video. Other linked tracks follow the retained picture. Avoid cutting through keyframes.",
  });
