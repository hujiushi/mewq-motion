import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";
import { MotionDeliveryJob, MotionDeliverySourceKind } from "./motionDelivery.ts";
import {
  MotionPersonalTemplateDefaultAction,
  MotionPersonalTemplateLibraryAction,
  MotionPersonalTemplateLibraryResult,
} from "./motionPersonalTemplates.ts";
import {
  MotionNleExportFormat,
  MotionNleExportResult,
  MotionSetEntitlementAction,
  MotionStyleKitDeleteAction,
  MotionStyleKitExportAction,
  MotionStyleKitExportResult,
  MotionStyleKitImportAction,
  MotionStyleKitLibraryAction,
  MotionStyleKitLibraryResult,
} from "./motionStyleKit.ts";

export const MOTION_TIMELINE_PATH = ".mewq-motion/timeline.json";
export const MOTION_FPS = 30;
export const MOTION_MAX_FRAMES = 300 * MOTION_FPS;
export const MOTION_MAX_VIDEO_CLIPS = 96;
export const MOTION_MAX_IMPORTED_AUDIO_CLIPS = 24;
export const MOTION_MAX_SOURCE_AUDIO_CLIPS = 192;
export const MOTION_MAX_ADJUSTMENTS = 32;
export const MOTION_MAX_REVIEW_MARKS = 96;
export const MOTION_MAX_CAPTIONS = 500;
export const MOTION_MAX_CAPTION_CHARS = 400;
export const MOTION_AUDIO_GAIN_DB = { min: -60, max: 12 } as const;
export const MOTION_AUDIO_PITCH = { min: -12, max: 12 } as const;
export const MOTION_PROTOCOL_VERSION = 14;
export const MOTION_MAX_SCENES = 24;
export const MOTION_MIN_SCENE_FRAMES = 15;
export const MOTION_AUDIO_ASSET_PATH =
  /^\.mewq-motion\/(?:sessions\/[0-9a-f]{32}\/(?:videos\/[a-z0-9-]{1,64}\/[a-z0-9-]{1,64}\/)?)?renders\/audio-[0-9a-f]{24}\.m4a$/;
export const MOTION_VIDEO_ASSET_PATH =
  /^\.mewq-motion\/(?:sessions\/[0-9a-f]{32}\/(?:videos\/[a-z0-9-]{1,64}\/[a-z0-9-]{1,64}\/)?)?renders\/[a-z0-9-]+\.mp4$/;

const frame = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MOTION_MAX_FRAMES }));
const key = Schema.String.check(Schema.isMaxLength(64), Schema.isMinLength(1));
const editId = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/));
const path = Schema.String.check(Schema.isMaxLength(2048), Schema.isMinLength(1));
const level = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
export const MotionReviewRegion = Schema.Struct({
  left: level,
  top: level,
  right: level,
  bottom: level,
});
export type MotionReviewRegion = typeof MotionReviewRegion.Type;
export const MotionReviewMark = Schema.Struct({
  id: editId,
  sceneId: key,
  sceneFrame: frame,
  mediaPath: Schema.String.check(Schema.isPattern(MOTION_VIDEO_ASSET_PATH)),
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  region: Schema.optionalKey(MotionReviewRegion),
});
export type MotionReviewMark = typeof MotionReviewMark.Type;
export const MotionReviewMarks = Schema.Array(MotionReviewMark).check(
  Schema.isMaxLength(MOTION_MAX_REVIEW_MARKS),
);
const between = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isBetween({ minimum, maximum }));
export const MOTION_HSL_BANDS = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
  "magenta",
] as const;
export type MotionHslBand = (typeof MOTION_HSL_BANDS)[number];
export const MOTION_HSL_CHANNELS = ["hue", "saturation", "lightness"] as const;
export type MotionHslChannel = (typeof MOTION_HSL_CHANNELS)[number];
export type MotionHslParameter = `${MotionHslBand}.${MotionHslChannel}`;

export const MOTION_GRADE_BASIC = [
  "brightness",
  "contrast",
  "highlights",
  "shadows",
  "whites",
  "blacks",
  "brilliance",
  "temperature",
  "tint",
  "saturation",
  "vibrance",
] as const;
export const MOTION_GRADE_DETAIL = ["sharpen", "clarity", "grain", "fade", "vignette"] as const;
export const MOTION_GRADE_HSL = MOTION_HSL_BANDS.flatMap((band) =>
  MOTION_HSL_CHANNELS.map((channel): MotionHslParameter => `${band}.${channel}`),
);
export const MOTION_GRADE_GROUPS = {
  basic: MOTION_GRADE_BASIC,
  detail: MOTION_GRADE_DETAIL,
  hsl: MOTION_GRADE_HSL,
} as const;
export type MotionGradeGroup = keyof typeof MOTION_GRADE_GROUPS;
export type MotionGradeParameter =
  | (typeof MOTION_GRADE_BASIC)[number]
  | (typeof MOTION_GRADE_DETAIL)[number]
  | MotionHslParameter;
export const MOTION_GRADE_PARAMETERS: readonly MotionGradeParameter[] = [
  ...MOTION_GRADE_BASIC,
  ...MOTION_GRADE_DETAIL,
  ...MOTION_GRADE_HSL,
];
export const MOTION_GRADE_MAX_KEYFRAMES = 120;
export const MOTION_CURVE_CHANNELS = ["l", "r", "g", "b"] as const;
export type MotionCurveChannel = (typeof MOTION_CURVE_CHANNELS)[number];
export const MOTION_CURVE_MAX_POINTS = 16;

const MotionCurvePoint = Schema.Struct({ x: level, y: level });
export type MotionCurvePoint = typeof MotionCurvePoint.Type;
const motionCurve = Schema.Array(MotionCurvePoint).check(
  Schema.isMinLength(2),
  Schema.isMaxLength(MOTION_CURVE_MAX_POINTS),
  Schema.makeFilter(
    (points: readonly MotionCurvePoint[]) =>
      points[0]?.x === 0 &&
      points.at(-1)?.x === 1 &&
      points.every(({ x }, index) => index === 0 || x > points[index - 1]!.x),
  ),
);
const motionCurves = Schema.Struct({
  l: Schema.optionalKey(motionCurve),
  r: Schema.optionalKey(motionCurve),
  g: Schema.optionalKey(motionCurve),
  b: Schema.optionalKey(motionCurve),
});

export function motionGradeParameterLimits(parameter: MotionGradeParameter) {
  if (parameter === "contrast" || parameter === "saturation") return { min: 0, max: 3, neutral: 1 };
  if (
    parameter === "sharpen" ||
    parameter === "grain" ||
    parameter === "fade" ||
    parameter === "vignette"
  )
    return { min: 0, max: 1, neutral: 0 };
  return { min: -1, max: 1, neutral: 0 };
}

function gradeParameterFields<F extends Schema.Top>(
  make: (value: ReturnType<typeof between>) => F,
) {
  return Object.fromEntries(
    MOTION_GRADE_PARAMETERS.map((parameter) => {
      const { min, max } = motionGradeParameterLimits(parameter);
      return [parameter, make(between(min, max))];
    }),
  ) as Record<MotionGradeParameter, F>;
}

export const MotionGrade = Schema.Struct({
  ...gradeParameterFields(Schema.optionalKey),
  hueRange: Schema.optionalKey(Schema.Literals(["local", "legacy"])),
  curves: Schema.optionalKey(motionCurves),
  enabled: Schema.optionalKey(
    Schema.Struct({
      basic: Schema.optionalKey(Schema.Boolean),
      detail: Schema.optionalKey(Schema.Boolean),
      hsl: Schema.optionalKey(Schema.Boolean),
      curves: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  keyframes: Schema.optionalKey(
    Schema.Struct(
      gradeParameterFields((value) =>
        Schema.optionalKey(
          Schema.Array(Schema.Struct({ frame, value })).check(
            Schema.isMaxLength(MOTION_GRADE_MAX_KEYFRAMES),
          ),
        ),
      ),
    ),
  ),
});
export type MotionGrade = typeof MotionGrade.Type;
export const MotionKeyframe = Schema.Struct({
  frame,
  x: between(-3840, 3840),
  y: between(-3840, 3840),
  scale: between(0.1, 4),
  rotation: between(-360, 360),
  opacity: level,
});
export type MotionKeyframe = typeof MotionKeyframe.Type;
export const MotionAdjustment = Schema.Struct({
  id: key,
  presetId: Schema.optionalKey(key),
  startFrame: frame,
  endFrame: frame,
  grade: MotionGrade,
});
export type MotionAdjustment = typeof MotionAdjustment.Type;
const mediaPath = Schema.String.check(Schema.isPattern(MOTION_VIDEO_ASSET_PATH));

export const MotionTimelineClip = Schema.Struct({
  id: key,
  sceneId: key,
  inFrame: frame,
  outFrame: frame,
  framing: Schema.optionalKey(Schema.Literals(["fit", "fill", "original"])),
  media: Schema.optionalKey(
    Schema.Struct({
      path: mediaPath,
      startFrame: frame,
      frames: frame,
      hasAudio: Schema.optionalKey(Schema.Boolean),
      title: Schema.String.check(Schema.isMaxLength(240)),
    }),
  ),
  grade: Schema.optionalKey(MotionGrade),
  keyframes: Schema.optionalKey(Schema.Array(MotionKeyframe).check(Schema.isMaxLength(120))),
  brightness: Schema.optionalKey(
    Schema.Number.check(Schema.isBetween({ minimum: -1, maximum: 1 })),
  ),
  saturation: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 3 }))),
});
export type MotionTimelineClip = typeof MotionTimelineClip.Type;

export const MotionAudioAsset = Schema.Struct({
  path: Schema.String.check(Schema.isPattern(MOTION_AUDIO_ASSET_PATH)),
  label: Schema.String.check(Schema.isMaxLength(240)),
  frames: frame,
  peaks: Schema.Array(level).check(Schema.isMaxLength(240)),
});
const motionAudioAnalysisPath = Schema.Union([
  MotionAudioAsset.fields.path,
  Schema.String.check(Schema.isPattern(MOTION_VIDEO_ASSET_PATH)),
]);
const motionBeatTimes = Schema.Array(
  Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: MOTION_MAX_FRAMES / MOTION_FPS })),
).check(Schema.isMaxLength(1900));
export const MotionAudioAnalysis = Schema.Struct({
  path: motionAudioAnalysisPath,
  peaks: Schema.String.check(
    Schema.isMaxLength(Math.ceil(MOTION_MAX_FRAMES / 3) * 4),
    Schema.isPattern(/^[A-Za-z0-9+/]*={0,2}$/),
  ),
  hits: motionBeatTimes,
  soft: motionBeatTimes,
});
export type MotionAudioAnalysis = typeof MotionAudioAnalysis.Type;
const importedAudioLane = Schema.Literals(["voice", "music"]);
export type MotionImportedAudioLane = typeof importedAudioLane.Type;
const audioFade = Schema.Struct({ startFrame: frame, endFrame: frame });
const audioClipFields = {
  label: MotionAudioAsset.fields.label,
  frames: frame,
  peaks: MotionAudioAsset.fields.peaks,
  id: Schema.String.check(Schema.isMaxLength(80), Schema.isMinLength(1)),
  startFrame: frame,
  inFrame: frame,
  outFrame: frame,
  volume: level,
  gainDb: Schema.optionalKey(between(MOTION_AUDIO_GAIN_DB.min, MOTION_AUDIO_GAIN_DB.max)),
  muted: Schema.optionalKey(Schema.Boolean),
  fadeIn: Schema.optionalKey(audioFade),
  fadeOut: Schema.optionalKey(audioFade),
  pitch: Schema.optionalKey(
    Schema.Int.check(
      Schema.isBetween({ minimum: MOTION_AUDIO_PITCH.min, maximum: MOTION_AUDIO_PITCH.max }),
    ),
  ),
  captionSourceId: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(80), Schema.isMinLength(1)),
  ),
};
export const MotionAudioClip = Schema.Union([
  Schema.Struct({
    ...audioClipFields,
    lane: importedAudioLane,
    path: MotionAudioAsset.fields.path,
  }),
  Schema.Struct({ ...audioClipFields, lane: Schema.Literal("source"), path: mediaPath }),
]);
export type MotionAudioClip = typeof MotionAudioClip.Type;

const captionTime = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: (1000 * MOTION_MAX_FRAMES) / MOTION_FPS }),
);
export const MotionCaption = Schema.Struct({
  id: editId,
  startMs: captionTime,
  endMs: captionTime,
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MOTION_MAX_CAPTION_CHARS)),
  sourceId: Schema.optionalKey(audioClipFields.id),
}).check(Schema.makeFilter(({ startMs, endMs }) => startMs < endMs));
export type MotionCaption = typeof MotionCaption.Type;
export const MotionCaptions = Schema.Array(MotionCaption).check(
  Schema.isMaxLength(MOTION_MAX_CAPTIONS),
  Schema.makeFilter((cues) => new Set(cues.map(({ id }) => id)).size === cues.length),
);
export const MotionCaptionStyle = Schema.Literals(["white", "gold"]);
export type MotionCaptionStyle = typeof MotionCaptionStyle.Type;
export const MotionCaptionModel = Schema.Literals(["base", "small"]);
export const MotionCaptionLanguage = Schema.Literals(["zh", "en", "auto"]);
export const MotionTranscribeCaptions = Schema.Struct({
  type: Schema.Literal("transcribeCaptions"),
  path: MotionAudioAsset.fields.path,
  sourceId: audioClipFields.id,
  model: MotionCaptionModel,
  language: MotionCaptionLanguage,
  glossary: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(180))),
});
export type MotionTranscribeCaptions = typeof MotionTranscribeCaptions.Type;

export const MotionTimeline = Schema.Struct({
  version: Schema.Literal(1),
  video: Schema.Array(MotionTimelineClip).check(Schema.isMaxLength(MOTION_MAX_VIDEO_CLIPS)),
  audio: Schema.Array(MotionAudioClip).check(
    Schema.isMaxLength(MOTION_MAX_IMPORTED_AUDIO_CLIPS + MOTION_MAX_SOURCE_AUDIO_CLIPS),
  ),
  sourceAudioDetached: Schema.optionalKey(Schema.Boolean),
  sourceVolume: level,
  captions: Schema.optionalKey(MotionCaptions),
  captionStyle: Schema.optionalKey(MotionCaptionStyle),
  id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/))),
  adjustments: Schema.optionalKey(
    Schema.Array(MotionAdjustment).check(Schema.isMaxLength(MOTION_MAX_ADJUSTMENTS)),
  ),
  lastExportPath: Schema.optionalKey(mediaPath),
});
export type MotionTimeline = typeof MotionTimeline.Type;

export const MotionEditProposal = Schema.Struct({
  id: editId,
  baseTimelineId: editId,
  summary: Schema.String.check(Schema.isMaxLength(600)),
  timeline: MotionTimeline,
});
export type MotionEditProposal = typeof MotionEditProposal.Type;

export const MotionWorkflow = Schema.Struct({
  stage: Schema.Literals(["create", "post"]),
  revisionId: editId,
  timelineId: Schema.optionalKey(editId),
});
export type MotionWorkflow = typeof MotionWorkflow.Type;

export function validMotionExportTitle(title: string) {
  const name = title
    .trim()
    .replace(/\.mp4$/i, "")
    .trim();
  return name.length > 0 &&
    name.length <= 120 &&
    !Array.from(name).some(
      (character) => character.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(character),
    ) &&
    !name.endsWith(".") &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
    ? name
    : null;
}

export const MotionExportSettings = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(124)),
  directory: Schema.optionalKey(path),
  resolution: Schema.Literals([720, 1080, 2160]),
  frameRate: Schema.Literals([24, 30, 60]),
  quality: Schema.Literals(["compact", "balanced", "high"]),
  audioSampleRate: Schema.Literals([44100, 48000]),
  fastStart: Schema.Boolean,
  burnCaptions: Schema.optionalKey(Schema.Boolean),
});
export type MotionExportSettings = typeof MotionExportSettings.Type;

export const MotionExportProgress = Schema.Struct({
  phase: Schema.Literals(["queued", "preparing", "grading", "encoding", "verifying", "saving"]),
  completed: Schema.optionalKey(Schema.Number),
  total: Schema.optionalKey(Schema.Number),
});
export type MotionExportProgress = typeof MotionExportProgress.Type;

const qualityTime = Schema.Number.check(
  Schema.isBetween({ minimum: 0, maximum: MOTION_MAX_FRAMES / MOTION_FPS }),
);
export const MotionExportQualityIssue = Schema.Struct({
  kind: Schema.Literals(["black", "freeze", "silence"]),
  start: qualityTime,
  end: qualityTime,
});
export type MotionExportQualityIssue = typeof MotionExportQualityIssue.Type;
export const MotionExportQuality = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("checked"),
    audio: Schema.Boolean,
    integratedLufs: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
    issues: Schema.Array(MotionExportQualityIssue).check(Schema.isMaxLength(48)),
    more: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  }),
  Schema.Struct({ status: Schema.Literal("unavailable") }),
]);
export type MotionExportQuality = typeof MotionExportQuality.Type;

export const MotionExportJob = Schema.Union([
  Schema.Struct({ id: editId, status: Schema.Literal("running"), progress: MotionExportProgress }),
  Schema.Struct({ id: editId, status: Schema.Literal("cancelled") }),
  Schema.Struct({ id: editId, status: Schema.Literal("failed"), error: Schema.String }),
  Schema.Struct({
    id: editId,
    status: Schema.Literal("completed"),
    relativePath: mediaPath,
    fileName: Schema.String,
    filePath: path,
    bytes: Schema.Int,
    quality: Schema.optionalKey(MotionExportQuality),
  }),
]);
export type MotionExportJob = typeof MotionExportJob.Type;

export const MotionVideoTarget = Schema.Struct({ videoId: editId, videoRevisionId: editId });
export type MotionVideoTarget = typeof MotionVideoTarget.Type;
const videoTitle = Schema.String.check(Schema.isMaxLength(180), Schema.isMinLength(1));
export const MotionVideoVersionSummary = Schema.Struct({
  ...MotionVideoTarget.fields,
  title: videoTitle,
  updatedAt: Schema.String,
  status: Schema.Literals(["draft", "ready", "editing", "unavailable"]),
  frames: Schema.optionalKey(frame),
  orientation: Schema.optionalKey(Schema.Literals(["landscape", "portrait"])),
  thumbnailPath: Schema.optionalKey(path),
  masterPath: Schema.optionalKey(path),
  summary: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(3000))),
  template: Schema.optionalKey(videoTitle),
});
export type MotionVideoVersionSummary = typeof MotionVideoVersionSummary.Type;
export const MotionVideoCard = Schema.Struct({
  id: editId,
  title: videoTitle,
  versions: Schema.Array(MotionVideoVersionSummary),
});
export type MotionVideoCard = typeof MotionVideoCard.Type;

export const MotionTimelineCommand = Schema.Struct({
  cwd: path,
  threadId: Schema.optionalKey(ThreadId),
  videoId: Schema.optionalKey(editId),
  videoRevisionId: Schema.optionalKey(editId),
  action: Schema.Union([
    MotionPersonalTemplateLibraryAction,
    MotionPersonalTemplateDefaultAction,
    MotionStyleKitLibraryAction,
    MotionStyleKitExportAction,
    MotionStyleKitImportAction,
    MotionStyleKitDeleteAction,
    MotionSetEntitlementAction,
    Schema.Struct({
      type: Schema.Literal("exportNleBundle"),
      format: MotionNleExportFormat,
      timeline: Schema.optionalKey(MotionTimeline),
      title: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(124))),
      includeCover: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({ type: Schema.Literal("videoBoard") }),
    Schema.Struct({ type: Schema.Literal("audioAnalysis"), path: motionAudioAnalysisPath }),
    MotionTranscribeCaptions,
    Schema.Struct({
      type: Schema.Literal("readDelivery"),
      kind: MotionDeliverySourceKind,
      id: Schema.optionalKey(editId),
    }),
    Schema.Struct({
      type: Schema.Literal("generateDelivery"),
      kind: MotionDeliverySourceKind,
      timeline: Schema.optionalKey(MotionTimeline),
    }),
    Schema.Struct({ type: Schema.Literal("videoLibrary"), after: Schema.optionalKey(ThreadId) }),
    Schema.Struct({ type: Schema.Literal("createVideo"), title: videoTitle }),
    Schema.Struct({ type: Schema.Literal("createVideoVersion"), videoId: editId }),
    Schema.Struct({ type: Schema.Literal("forkVideoRevision"), revisionId: editId }),
    Schema.Struct({
      type: Schema.Literal("saveReviewMark"),
      revisionId: editId,
      mark: MotionReviewMark,
    }),
    Schema.Struct({ type: Schema.Literal("removeReviewMark"), id: editId }),
    Schema.Struct({
      type: Schema.Literal("setVideoMetadata"),
      title: videoTitle,
      summary: Schema.String.check(Schema.isMaxLength(3000)),
      cover: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1_500_000))),
    }),
    Schema.Struct({
      type: Schema.Literal("save"),
      timeline: MotionTimeline,
      revisionId: Schema.optionalKey(editId),
    }),
    Schema.Struct({ type: Schema.Literal("export"), timeline: MotionTimeline }),
    Schema.Struct({
      type: Schema.Literal("startExport"),
      timeline: MotionTimeline,
      settings: MotionExportSettings,
    }),
    Schema.Struct({ type: Schema.Literal("exportStatus"), id: Schema.optionalKey(editId) }),
    Schema.Struct({ type: Schema.Literal("cancelExport"), id: editId }),
    Schema.Struct({
      type: Schema.Literal("preview"),
      timeline: MotionTimeline,
      bakeGrade: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({
      type: Schema.Literal("finalizeCreation"),
      expectedMasterPath: Schema.NullOr(mediaPath),
      allowFreshCut: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({ type: Schema.Literal("prepareCreationMaster") }),
    Schema.Struct({
      type: Schema.Literal("splitCreationScene"),
      sceneId: key,
      frame,
      expectedRelativePath: mediaPath,
      revisionId: editId,
    }),
    Schema.Struct({ type: Schema.Literal("resumeCreation"), revisionId: editId }),
    Schema.Struct({ type: Schema.Literal("newTimeline"), master: Schema.Boolean }),
    Schema.Struct({ type: Schema.Literal("read") }),
    Schema.Struct({ type: Schema.Literal("storageSettings") }),
    Schema.Struct({ type: Schema.Literal("setStorageDirectory"), directory: Schema.NullOr(path) }),
    Schema.Struct({ type: Schema.Literal("moveStorage"), directory: Schema.NullOr(path) }),
    Schema.Struct({ type: Schema.Literal("importAudio"), path }),
    Schema.Struct({ type: Schema.Literal("importLegacy") }),
    Schema.Struct({ type: Schema.Literal("versions") }),
    Schema.Struct({ type: Schema.Literal("readEditProposal") }),
    Schema.Struct({ type: Schema.Literal("applyEditProposal"), proposalId: editId }),
    Schema.Struct({ type: Schema.Literal("discardEditProposal"), proposalId: editId }),
    Schema.Struct({
      type: Schema.Literal("openVersion"),
      id: Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/)),
    }),
    Schema.Struct({
      type: Schema.Literal("approveBatch"),
      batchId: Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/)),
      sceneIds: Schema.Array(key).check(Schema.isMaxLength(24)),
    }),
    Schema.Struct({
      type: Schema.Literal("discardBatch"),
      batchId: Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/)),
    }),
  ]),
});
export type MotionTimelineCommand = typeof MotionTimelineCommand.Type;

export const MotionTimelineResult = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("editProposal"),
    proposal: Schema.optionalKey(MotionEditProposal),
    applied: Schema.optionalKey(MotionTimeline),
  }),
  Schema.Struct({
    type: Schema.Literal("delivery"),
    job: Schema.NullOr(MotionDeliveryJob),
    history: Schema.optionalKey(Schema.Array(MotionDeliveryJob)),
  }),
  Schema.Struct({
    type: Schema.Literal("videoLibrary"),
    items: Schema.Array(
      Schema.Struct({
        threadId: ThreadId,
        conversation: path,
        versionCount: Schema.optionalKey(Schema.Number),
        video: MotionVideoCard,
      }),
    ),
    next: Schema.optionalKey(ThreadId),
    incomplete: Schema.optionalKey(Schema.Boolean),
    partial: Schema.optionalKey(Schema.Boolean),
  }),
  MotionPersonalTemplateLibraryResult,
  MotionStyleKitLibraryResult,
  MotionStyleKitExportResult,
  Schema.Struct({ type: Schema.Literal("nleBundle"), bundle: MotionNleExportResult }),
  Schema.Struct({
    type: Schema.Literal("videoBoard"),
    videos: Schema.Array(MotionVideoCard),
    selected: Schema.optionalKey(MotionVideoTarget),
  }),
  Schema.Struct({ type: Schema.Literal("saved") }),
  Schema.Struct({ type: Schema.Literal("reviewMarks"), marks: MotionReviewMarks }),
  Schema.Struct({ type: Schema.Literal("audioAnalysis"), ...MotionAudioAnalysis.fields }),
  Schema.Struct({ type: Schema.Literal("captions"), captions: MotionCaptions }),
  Schema.Struct({ type: Schema.Literal("creationSplit"), sceneId: key }),
  Schema.Struct({ type: Schema.Literal("storageSettings"), directory: Schema.NullOr(path) }),
  Schema.Struct({
    type: Schema.Literal("workspace"),
    editProposalId: Schema.optionalKey(editId),
    manifest: Schema.optionalKey(Schema.String),
    timeline: Schema.optionalKey(MotionTimeline),
    rebaseConflicts: Schema.optionalKey(Schema.Array(key)),
    reviewMarks: Schema.optionalKey(MotionReviewMarks),
    hasLegacyProject: Schema.Boolean,
    storage: Schema.Struct({ path, custom: Schema.Boolean, available: Schema.Boolean }),
  }),
  Schema.Struct({
    type: Schema.Literal("workflow"),
    workflow: MotionWorkflow,
    timeline: Schema.optionalKey(MotionTimeline),
  }),
  Schema.Struct({ type: Schema.Literal("exported"), relativePath: path }),
  Schema.Struct({ type: Schema.Literal("exportJob"), job: Schema.NullOr(MotionExportJob) }),
  Schema.Struct({ type: Schema.Literal("preview"), relativePath: path }),
  Schema.Struct({ type: Schema.Literal("audio"), asset: MotionAudioAsset }),
  Schema.Struct({ type: Schema.Literal("versions"), ids: Schema.Array(key) }),
  Schema.Struct({ type: Schema.Literal("version"), timeline: MotionTimeline }),
]);
export type MotionTimelineResult = typeof MotionTimelineResult.Type;

export class MotionTimelineError extends Schema.TaggedError<
  MotionTimelineError,
  { readonly brand: unique symbol }
>()("MotionTimelineError", { message: Schema.String }) {}
