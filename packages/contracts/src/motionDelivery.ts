import * as Schema from "effect/Schema";

export const MOTION_COVER_RATIOS = ["16:9", "9:16", "1:1", "3:4"] as const;
export const MOTION_COVER_PROMPT_LIMIT = 1200;
const coverRatio = Schema.Literals(MOTION_COVER_RATIOS);
export type MotionCoverRatio = typeof coverRatio.Type;

export const MotionDeliveryPreferences = Schema.Struct({
  cover: Schema.Boolean,
  copy: Schema.Boolean,
  coverRatio: Schema.optionalKey(coverRatio),
  coverPrompt: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(MOTION_COVER_PROMPT_LIMIT)),
  ),
});
export type MotionDeliveryPreferences = typeof MotionDeliveryPreferences.Type;

export const defaultMotionDeliveryPreferences: MotionDeliveryPreferences = {
  cover: false,
  copy: false,
};

const title = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(240));
const path = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048));
const id = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/));
export const MotionDeliveryCopy = Schema.Struct({
  title,
  summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(800)),
  platformCopy: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2400)),
});
export type MotionDeliveryCopy = typeof MotionDeliveryCopy.Type;

export const MotionDeliveryCandidate = Schema.Struct({
  copy: Schema.optionalKey(MotionDeliveryCopy),
  cover: Schema.optionalKey(
    Schema.Struct({
      imagePath: Schema.optionalKey(path),
      title: Schema.optionalKey(title),
      subtitle: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(240))),
      accent: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i))),
      layout: Schema.optionalKey(Schema.Literals(["bottom", "center"])),
    }),
  ),
});
export type MotionDeliveryCandidate = typeof MotionDeliveryCandidate.Type;

export const MotionDeliverySourceKind = Schema.Literals(["storyboard", "cut"]);
export type MotionDeliverySourceKind = typeof MotionDeliverySourceKind.Type;
export const MotionDeliveryPart = Schema.Literals(["image", "layout", "copy"]);
export type MotionDeliveryPart = typeof MotionDeliveryPart.Type;

const pending = Schema.Struct({ status: Schema.Literal("pending") });
const failed = Schema.Struct({
  status: Schema.Literal("failed"),
  reason: Schema.Literals(["interrupted", "render", "write"]),
});

export const MotionDeliveryJob = Schema.Struct({
  id,
  status: Schema.Literals(["running", "completed", "partial", "failed"]),
  source: Schema.Struct({ kind: MotionDeliverySourceKind, relativePath: path, title }),
  cover: Schema.optionalKey(
    Schema.Union([
      pending,
      failed,
      Schema.Struct({
        status: Schema.Literal("completed"),
        origin: Schema.Literals(["frame", "image"]),
        relativePath: path,
        ratio: coverRatio,
        width: Schema.Int,
        height: Schema.Int,
      }),
    ]),
  ),
  copy: Schema.optionalKey(
    Schema.Union([
      pending,
      failed,
      Schema.Struct({
        status: Schema.Literal("completed"),
        origin: Schema.Literals(["agent", "draft"]),
        relativePath: path,
        content: MotionDeliveryCopy,
      }),
    ]),
  ),
});
export type MotionDeliveryJob = typeof MotionDeliveryJob.Type;

export function motionDeliveryAgentInstructions(
  preferences: MotionDeliveryPreferences | undefined,
  templateCoverPrompt?: string,
  templateCopyRules?: string,
): string | undefined {
  if (!preferences?.cover && !preferences?.copy) return undefined;
  const prompt = preferences.coverPrompt?.trim() || templateCoverPrompt?.trim();
  return [
    "After validating the complete MP4, provide the selected publish extras in the `delivery` field of `mewq_motion_publish`. Deliver the MP4 even if an extra is unavailable.",
    ...(preferences.copy
      ? [
          "Provide `delivery.copy` with `title`, `summary`, and `platformCopy` in the user's language, based on the final storyboard and narration. Avoid unsupported claims.",
          ...(templateCopyRules ? [`Template title and copy rules: ${templateCopyRules}`] : []),
        ]
      : []),
    ...(preferences.cover
      ? [
          "Provide `delivery.cover` with a short cover `title`, optional `subtitle`, `accent` (#RRGGBB), and `layout` (`bottom` or `center`).",
          "If an authorized image generation tool is available through the current provider, you may save one PNG, JPEG, or WebP in the project and pass its relative path as `delivery.cover.imagePath`. Otherwise omit the path. The app can use a frame from the published video. Use the current provider and model.",
          `Cover ratio: ${preferences.coverRatio ?? "follow the video"}.`,
          ...(prompt
            ? [
                `Cover directions (the user's extra prompt takes precedence over template rules):\n${prompt}`,
              ]
            : []),
        ]
      : []),
  ].join("\n");
}
