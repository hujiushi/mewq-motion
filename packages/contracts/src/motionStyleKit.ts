import * as Schema from "effect/Schema";
import { MOTION_COVER_RATIOS } from "./motionDelivery.ts";

export const MOTION_STYLE_KIT_ENGINE = "hyperframes-0.9.97";
export const MOTION_STYLE_KIT_PACKAGE_FORMAT = "mewqkit-v1";

export const DARK_ENGRAVING_KIT_ID = "dark-engraving-beat";
export const HERO_PROFILE_KIT_ID = "hero-profile";
export const HISTORICAL_TIMELINE_KIT_ID = "historical-timeline";
export const SCIENCE_EXPLAINER_KIT_ID = "science-explainer";
export const HARBOR_LETTERS_KIT_ID = "harbor-letters";

export const BUILTIN_STYLE_KIT_IDS = [
  DARK_ENGRAVING_KIT_ID,
  HERO_PROFILE_KIT_ID,
  HISTORICAL_TIMELINE_KIT_ID,
  SCIENCE_EXPLAINER_KIT_ID,
  HARBOR_LETTERS_KIT_ID,
] as const;
export type BuiltinStyleKitId = (typeof BUILTIN_STYLE_KIT_IDS)[number];

export const TEMPLATE_TO_STYLE_KIT_ID: Readonly<Record<string, BuiltinStyleKitId>> = {
  "historical-engraving-beat": DARK_ENGRAVING_KIT_ID,
  "hero-profile": HERO_PROFILE_KIT_ID,
  "historical-timeline": HISTORICAL_TIMELINE_KIT_ID,
  "science-explainer": SCIENCE_EXPLAINER_KIT_ID,
  "harbor-letters": HARBOR_LETTERS_KIT_ID,
};

export const DARK_ENGRAVING_PALETTE_IDS = [
  "obsidian-gold",
  "crimson-iron",
  "steel-cyan",
  "ember-bronze",
  "ashen-silver",
] as const;

const slug = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,47}$/));
const hexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i));
const sha256Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
const nonEmptyText = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max), Schema.isPattern(/\S/u));
const unitRatio = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
const signedUnit = Schema.Number.check(Schema.isBetween({ minimum: -1, maximum: 1 }));
const positiveScale = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 3 }));

export const MotionStyleKitAspectRatio = Schema.Literals(["16:9", "9:16"]);
export type MotionStyleKitAspectRatio = typeof MotionStyleKitAspectRatio.Type;

export const MotionStyleKitFreedom = Schema.Literals(["L1", "L2"]);
export type MotionStyleKitFreedom = typeof MotionStyleKitFreedom.Type;

export const MotionStyleKitVisualTheme = Schema.Literals([
  "dark-engraving",
  "archive-documentary",
  "cartographic-timeline",
  "science-infographic",
  "travel-postcard",
]);
export type MotionStyleKitVisualTheme = typeof MotionStyleKitVisualTheme.Type;

export const MotionStyleKitTier = Schema.Literals(["free", "pro", "premium"]);
export type MotionStyleKitTier = typeof MotionStyleKitTier.Type;

export const MotionStyleKitArchetypeId = Schema.Literals([
  "hero-monolith",
  "plate-montage",
  "odds-versus-card",
  "tactical-route",
  "medal-monument",
  "quote-closing",
  "timeline-chronicle",
  "diagram-steps",
  "postcard-closing",
]);
export type MotionStyleKitArchetypeId = typeof MotionStyleKitArchetypeId.Type;

export const MotionStyleKitFxMode = Schema.Literals([
  "ember",
  "rain",
  "blitz",
  "gold",
  "ash",
  "dust",
  "grid-pulse",
  "sea-breeze",
  "none",
]);
export type MotionStyleKitFxMode = typeof MotionStyleKitFxMode.Type;

export const MotionStyleKitTransition = Schema.Literals([
  "slash",
  "monolith",
  "flash-cut",
  "zoom-slam",
  "fade",
]);
export type MotionStyleKitTransition = typeof MotionStyleKitTransition.Type;

export const MotionStyleKitPaletteId = slug;
export type MotionStyleKitPaletteId = typeof MotionStyleKitPaletteId.Type;

export const MotionStyleKitPalettePreset = Schema.Struct({
  id: MotionStyleKitPaletteId,
  label: nonEmptyText(48),
  background: hexColor,
  surface: hexColor,
  foreground: hexColor,
  accent: hexColor,
  scrim: hexColor,
  muted: hexColor,
});
export type MotionStyleKitPalettePreset = typeof MotionStyleKitPalettePreset.Type;

export const MotionStyleKitSafeZone = Schema.Struct({
  top: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 400 })),
  right: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 400 })),
  bottom: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 500 })),
  left: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 400 })),
});
export type MotionStyleKitSafeZone = typeof MotionStyleKitSafeZone.Type;

export const MotionStyleKitBaselineMetrics = Schema.Struct({
  meanLumaMin: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
  meanLumaMax: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
  highlightMaxPct: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  shadowMinPct: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  saturationMaxPct: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});
export type MotionStyleKitBaselineMetrics = typeof MotionStyleKitBaselineMetrics.Type;

export const MotionStyleKitMasterGrade = Schema.Struct({
  presetId: slug,
  strength: unitRatio,
  grade: Schema.optionalKey(
    Schema.Struct({
      brightness: Schema.optionalKey(signedUnit),
      contrast: Schema.optionalKey(positiveScale),
      saturation: Schema.optionalKey(positiveScale),
      temperature: Schema.optionalKey(signedUnit),
      tint: Schema.optionalKey(signedUnit),
      highlights: Schema.optionalKey(signedUnit),
      shadows: Schema.optionalKey(signedUnit),
      whites: Schema.optionalKey(signedUnit),
      blacks: Schema.optionalKey(signedUnit),
      clarity: Schema.optionalKey(signedUnit),
      vibrance: Schema.optionalKey(signedUnit),
      sharpen: Schema.optionalKey(unitRatio),
      grain: Schema.optionalKey(unitRatio),
      fade: Schema.optionalKey(unitRatio),
      vignette: Schema.optionalKey(unitRatio),
    }),
  ),
});
export type MotionStyleKitMasterGrade = typeof MotionStyleKitMasterGrade.Type;

export const MotionStyleKitManifest = Schema.Struct({
  id: slug,
  version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
  name: nonEmptyText(80),
  description: nonEmptyText(400),
  engine: Schema.Literal(MOTION_STYLE_KIT_ENGINE),
  freedom: MotionStyleKitFreedom,
  visualTheme: Schema.optionalKey(MotionStyleKitVisualTheme),
  tier: Schema.optionalKey(MotionStyleKitTier),
  allowCustomSlot: Schema.optionalKey(Schema.Boolean),
  ratios: Schema.Array(MotionStyleKitAspectRatio).check(Schema.isMinLength(1)),
  safeZones: Schema.Struct({
    "16:9": MotionStyleKitSafeZone,
    "9:16": MotionStyleKitSafeZone,
  }),
  palettes: Schema.Array(MotionStyleKitPalettePreset).check(Schema.isMinLength(1)),
  typography: Schema.Struct({
    displayFamily: nonEmptyText(160),
    bodyFamily: nonEmptyText(160),
    monoFamily: nonEmptyText(160),
    titleMinPx: Schema.Int.check(Schema.isBetween({ minimum: 28, maximum: 160 })),
    titleMaxPx: Schema.Int.check(Schema.isBetween({ minimum: 40, maximum: 220 })),
    subtitlePx: Schema.Int.check(Schema.isBetween({ minimum: 24, maximum: 96 })),
    strokePx: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 })),
  }),
  archetypes: Schema.Array(
    Schema.Struct({
      id: MotionStyleKitArchetypeId,
      summary: nonEmptyText(240),
      maxTitleChars: Schema.Int.check(Schema.isBetween({ minimum: 4, maximum: 80 })),
      maxSubtitleChars: Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 180 })),
      supportsPlates: Schema.Boolean,
      supportsStat: Schema.Boolean,
      supportsRoute: Schema.Boolean,
      supportsTimeline: Schema.optionalKey(Schema.Boolean),
      supportsDiagram: Schema.optionalKey(Schema.Boolean),
      supportsCustomSlot: Schema.optionalKey(Schema.Boolean),
    }),
  ).check(Schema.isMinLength(1)),
  fxModes: Schema.Array(MotionStyleKitFxMode).check(Schema.isMinLength(1)),
  transitions: Schema.Array(MotionStyleKitTransition).check(Schema.isMinLength(1)),
  audioPolicy: Schema.Literals(["lossless-original", "ducked-mix"]),
  masterGrade: Schema.optionalKey(MotionStyleKitMasterGrade),
  baselineMetrics: MotionStyleKitBaselineMetrics,
  imagePromptContract: nonEmptyText(1400),
});
export type MotionStyleKitManifest = typeof MotionStyleKitManifest.Type;

export const MotionEpisodeFocalBox = Schema.Struct({
  x: unitRatio,
  y: unitRatio,
  width: unitRatio,
  height: unitRatio,
});
export type MotionEpisodeFocalBox = typeof MotionEpisodeFocalBox.Type;

export const MotionEpisodePlate = Schema.Struct({
  imagePath: nonEmptyText(260),
  label: Schema.optionalKey(nonEmptyText(60)),
  focalBox: Schema.optionalKey(MotionEpisodeFocalBox),
  beatRef: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2000 }))),
});
export type MotionEpisodePlate = typeof MotionEpisodePlate.Type;

export const MotionEpisodeStat = Schema.Struct({
  leftLabel: nonEmptyText(40),
  leftValue: nonEmptyText(32),
  rightLabel: nonEmptyText(40),
  rightValue: nonEmptyText(32),
  verdict: Schema.optionalKey(nonEmptyText(60)),
});
export type MotionEpisodeStat = typeof MotionEpisodeStat.Type;

export const MotionEpisodeRoutePoint = Schema.Struct({
  label: nonEmptyText(36),
  x: unitRatio,
  y: unitRatio,
  year: Schema.optionalKey(nonEmptyText(24)),
});
export type MotionEpisodeRoutePoint = typeof MotionEpisodeRoutePoint.Type;

export const MotionEpisodeTimelineEvent = Schema.Struct({
  year: nonEmptyText(24),
  title: nonEmptyText(44),
  detail: Schema.optionalKey(nonEmptyText(84)),
});
export type MotionEpisodeTimelineEvent = typeof MotionEpisodeTimelineEvent.Type;

export const MotionEpisodeDiagramStep = Schema.Struct({
  step: nonEmptyText(16),
  title: nonEmptyText(40),
  detail: Schema.optionalKey(nonEmptyText(84)),
  metric: Schema.optionalKey(nonEmptyText(28)),
});
export type MotionEpisodeDiagramStep = typeof MotionEpisodeDiagramStep.Type;

export const MotionEpisodePostcard = Schema.Struct({
  location: nonEmptyText(48),
  date: Schema.optionalKey(nonEmptyText(32)),
  postmark: Schema.optionalKey(nonEmptyText(24)),
  signOff: Schema.optionalKey(nonEmptyText(64)),
});
export type MotionEpisodePostcard = typeof MotionEpisodePostcard.Type;

export const MotionEpisodeCustomSlot = Schema.Struct({
  svg: nonEmptyText(12_000),
  caption: Schema.optionalKey(nonEmptyText(80)),
  placement: Schema.optionalKey(Schema.Literals(["center", "right", "bottom"])),
});
export type MotionEpisodeCustomSlot = typeof MotionEpisodeCustomSlot.Type;

export const MotionEpisodeScene = Schema.Struct({
  id: slug,
  archetype: MotionStyleKitArchetypeId,
  title: nonEmptyText(80),
  subtitle: nonEmptyText(180),
  kicker: Schema.optionalKey(nonEmptyText(48)),
  startSeconds: Schema.Number.check(
    Schema.isFinite(),
    Schema.isBetween({ minimum: 0, maximum: 300 }),
  ),
  endSeconds: Schema.Number.check(
    Schema.isFinite(),
    Schema.isBetween({ minimum: 0.5, maximum: 300 }),
  ),
  palette: Schema.optionalKey(MotionStyleKitPaletteId),
  fxMode: Schema.optionalKey(MotionStyleKitFxMode),
  transitionIn: Schema.optionalKey(MotionStyleKitTransition),
  beatIntensity: Schema.optionalKey(
    Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1.5 })),
  ),
  highlightTerms: Schema.optionalKey(Schema.Array(nonEmptyText(32)).check(Schema.isMaxLength(6))),
  plates: Schema.optionalKey(Schema.Array(MotionEpisodePlate).check(Schema.isMaxLength(6))),
  stat: Schema.optionalKey(MotionEpisodeStat),
  routePoints: Schema.optionalKey(
    Schema.Array(MotionEpisodeRoutePoint).check(Schema.isMinLength(2), Schema.isMaxLength(6)),
  ),
  timelineEvents: Schema.optionalKey(
    Schema.Array(MotionEpisodeTimelineEvent).check(Schema.isMinLength(2), Schema.isMaxLength(6)),
  ),
  diagramSteps: Schema.optionalKey(
    Schema.Array(MotionEpisodeDiagramStep).check(Schema.isMinLength(2), Schema.isMaxLength(5)),
  ),
  postcard: Schema.optionalKey(MotionEpisodePostcard),
  customSlot: Schema.optionalKey(MotionEpisodeCustomSlot),
  allowPause: Schema.optionalKey(Schema.Boolean),
  sourceNote: Schema.optionalKey(nonEmptyText(240)),
});
export type MotionEpisodeScene = typeof MotionEpisodeScene.Type;

export const MotionEpisodeSpec = Schema.Struct({
  kitId: slug,
  kitVersion: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
  title: nonEmptyText(100),
  subject: nonEmptyText(120),
  ratio: MotionStyleKitAspectRatio,
  companionRatio: Schema.optionalKey(MotionStyleKitAspectRatio),
  coverRatio: Schema.optionalKey(Schema.Literals(MOTION_COVER_RATIOS)),
  masterGradeMode: Schema.optionalKey(Schema.Literals(["kit-default", "none"])),
  seriesId: Schema.optionalKey(slug),
  episodeNumber: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9999 }))),
  accent: Schema.optionalKey(hexColor),
  soundtrackMode: Schema.optionalKey(Schema.Literals(["lossless-original", "silent-preview"])),
  scenes: Schema.Array(MotionEpisodeScene).check(Schema.isMinLength(1), Schema.isMaxLength(24)),
  sources: Schema.optionalKey(Schema.Array(nonEmptyText(240)).check(Schema.isMaxLength(16))),
});
export type MotionEpisodeSpec = typeof MotionEpisodeSpec.Type;

export const MotionStyleQaGateStatus = Schema.Literals(["pass", "warn", "block", "skipped"]);
export type MotionStyleQaGateStatus = typeof MotionStyleQaGateStatus.Type;

export const MotionStyleQaIssue = Schema.Struct({
  gate: Schema.Literals([1, 2, 3, 4]),
  severity: Schema.Literals(["block", "warn"]),
  code: nonEmptyText(64),
  message: nonEmptyText(400),
  sceneId: Schema.optionalKey(slug),
  timeSeconds: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
  selector: Schema.optionalKey(nonEmptyText(120)),
  fixHint: nonEmptyText(400),
});
export type MotionStyleQaIssue = typeof MotionStyleQaIssue.Type;

export const MotionStyleQaFrameSample = Schema.Struct({
  frame: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  timeSeconds: Schema.Number.check(Schema.isFinite()),
  meanLuma709_255: Schema.Number.check(Schema.isFinite()),
  meanHsvSaturationPct: Schema.Number.check(Schema.isFinite()),
  lumaBelow26Pct: Schema.Number.check(Schema.isFinite()),
  lumaAtLeast230Pct: Schema.Number.check(Schema.isFinite()),
  edgeBlackPct: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
});
export type MotionStyleQaFrameSample = typeof MotionStyleQaFrameSample.Type;

export const MotionStyleQaReport = Schema.Struct({
  passed: Schema.Boolean,
  kitId: slug,
  kitVersion: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
  gates: Schema.Struct({
    schema: MotionStyleQaGateStatus,
    layout: MotionStyleQaGateStatus,
    fingerprint: MotionStyleQaGateStatus,
    technical: MotionStyleQaGateStatus,
  }),
  issues: Schema.Array(MotionStyleQaIssue),
  contactSheetPath: Schema.optionalKey(nonEmptyText(260)),
  frameSamples: Schema.optionalKey(Schema.Array(MotionStyleQaFrameSample)),
  integratedLufs: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
  truePeakDbtp: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
});
export type MotionStyleQaReport = typeof MotionStyleQaReport.Type;

export const MotionStyleKitPackage = Schema.Struct({
  format: Schema.Literal(MOTION_STYLE_KIT_PACKAGE_FORMAT),
  tier: MotionStyleKitTier,
  author: nonEmptyText(80),
  exportedAt: nonEmptyText(64),
  checksum: sha256Hex,
  signature: Schema.optionalKey(nonEmptyText(256)),
  manifest: MotionStyleKitManifest,
});
export type MotionStyleKitPackage = typeof MotionStyleKitPackage.Type;

export const MotionEntitlementState = Schema.Struct({
  tier: MotionStyleKitTier,
  licensedKitIds: Schema.Array(slug).check(Schema.isMaxLength(200)),
  label: Schema.optionalKey(nonEmptyText(80)),
  expiresAt: Schema.optionalKey(nonEmptyText(64)),
  source: Schema.Literals(["default", "license-file", "env"]),
});
export type MotionEntitlementState = typeof MotionEntitlementState.Type;

export const MotionInstalledStyleKitSummary = Schema.Struct({
  id: slug,
  version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
  name: nonEmptyText(80),
  description: nonEmptyText(400),
  freedom: MotionStyleKitFreedom,
  visualTheme: MotionStyleKitVisualTheme,
  tier: MotionStyleKitTier,
  ratios: Schema.Array(MotionStyleKitAspectRatio),
  source: Schema.Literals(["builtin", "imported"]),
  entitled: Schema.Boolean,
  author: Schema.optionalKey(nonEmptyText(80)),
  masterGradePresetId: Schema.optionalKey(slug),
});
export type MotionInstalledStyleKitSummary = typeof MotionInstalledStyleKitSummary.Type;

export const MotionNleExportFormat = Schema.Literals(["jianying", "premiere", "all"]);
export type MotionNleExportFormat = typeof MotionNleExportFormat.Type;

export const MotionNleExportResult = Schema.Struct({
  format: MotionNleExportFormat,
  directory: nonEmptyText(2048),
  relativeDirectory: nonEmptyText(2048),
  files: Schema.Array(nonEmptyText(260)).check(Schema.isMinLength(1)),
});
export type MotionNleExportResult = typeof MotionNleExportResult.Type;

export const MotionStyleKitLibraryAction = Schema.Struct({
  type: Schema.Literal("styleKits"),
});
export const MotionStyleKitExportAction = Schema.Struct({
  type: Schema.Literal("exportStyleKit"),
  kitId: slug,
  version: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 }))),
});
export const MotionStyleKitImportAction = Schema.Struct({
  type: Schema.Literal("importStyleKit"),
  packageJson: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(512_000)),
});
export const MotionStyleKitDeleteAction = Schema.Struct({
  type: Schema.Literal("deleteStyleKit"),
  kitId: slug,
  version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
});
export const MotionSetEntitlementAction = Schema.Struct({
  type: Schema.Literal("setEntitlement"),
  licenseKey: Schema.NullOr(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256))),
});
export const MotionStyleKitLibraryResult = Schema.Struct({
  type: Schema.Literal("styleKits"),
  kits: Schema.Array(MotionInstalledStyleKitSummary),
  entitlement: MotionEntitlementState,
});
export const MotionStyleKitExportResult = Schema.Struct({
  type: Schema.Literal("styleKitPackage"),
  fileName: nonEmptyText(120),
  packageJson: Schema.String,
});
