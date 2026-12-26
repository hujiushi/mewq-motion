import * as Schema from "effect/Schema";

export const MOTION_PERSONAL_TEMPLATE_ENGINE = "hyperframes-0.9.97";
export const MOTION_PERSONAL_TEMPLATE_FIELD_MAX = 240;

const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max), Schema.isPattern(/\S/u));
const id = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,31}$/));
const color = Schema.String.check(Schema.isPattern(/^#[a-f0-9]{6}$/i));
const uuid = Schema.String.check(Schema.isPattern(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/));

export const MotionPersonalTemplateRequestId = uuid;
export const MotionPersonalTemplateRef = Schema.Struct({
  id: uuid,
  version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
});
export type MotionPersonalTemplateRef = typeof MotionPersonalTemplateRef.Type;

export const MotionPersonalTemplateVideoPath = Schema.String.check(
  Schema.isPattern(
    /^\.mewq-motion\/sessions\/[a-f0-9]{32}\/(?:videos\/[a-z0-9-]{1,64}\/[a-z0-9-]{1,64}\/)?renders\/[a-z0-9-]+\.mp4$/,
  ),
);

export const MotionPersonalTemplateField = Schema.Struct({
  id,
  label: text(60),
  example: text(MOTION_PERSONAL_TEMPLATE_FIELD_MAX),
});

export const MotionPersonalTemplateValues = Schema.Record(
  id,
  text(MOTION_PERSONAL_TEMPLATE_FIELD_MAX),
);
export type MotionPersonalTemplateValues = typeof MotionPersonalTemplateValues.Type;

const styleEvidence = Schema.Array(
  Schema.Struct({
    sample: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 })),
    observation: text(280),
    rule: text(280),
  }),
).check(Schema.isMinLength(2), Schema.isMaxLength(8));

const archiveMotif = Schema.Literals(["ridge", "river", "route"]);

export const MotionPersonalTemplateCandidate = Schema.Struct({
  name: text(80),
  description: text(400),
  instructions: text(4_000),
  skill: text(8_000),
  ratio: Schema.Literals(["16:9", "9:16"]),
  typography: Schema.optionalKey(Schema.Literals(["serif", "sans", "monospace"])),
  treatment: Schema.optionalKey(Schema.Literal("archive-engraving")),
  colors: Schema.Struct({ background: color, foreground: color, accent: color }),
  fields: Schema.Array(MotionPersonalTemplateField).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(12),
  ),
  scenes: Schema.Array(
    Schema.Struct({
      id,
      title: text(300),
      caption: text(500),
      seconds: Schema.Number.check(Schema.isBetween({ minimum: 0.5, maximum: 8 })),
      component: Schema.Literals(["title", "split", "timeline", "quote"]),
      motion: Schema.Literals(["fade", "rise", "slide", "scale", "impact"]),
      motif: Schema.optionalKey(archiveMotif),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
  materials: Schema.Array(
    Schema.Struct({ name: text(120), use: text(400), license: text(240) }),
  ).check(Schema.isMaxLength(12)),
  coverPrompt: text(4_000),
  copyRules: text(4_000),
  evidence: Schema.optionalKey(styleEvidence),
  alternate: Schema.optionalKey(
    Schema.Struct({
      subjectField: id,
      values: MotionPersonalTemplateValues,
      motifs: Schema.optionalKey(Schema.Record(id, archiveMotif)),
    }),
  ),
});
export type MotionPersonalTemplateCandidate = typeof MotionPersonalTemplateCandidate.Type;

export const MotionPersonalTemplateSource = Schema.Struct({
  label: text(255),
  durationSeconds: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThan(0)),
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type MotionPersonalTemplateSource = typeof MotionPersonalTemplateSource.Type;

export const MotionPersonalTemplateReference = Schema.Struct({
  source: MotionPersonalTemplateSource,
  sampleTimes: Schema.Array(
    Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
});
export type MotionPersonalTemplateReference = typeof MotionPersonalTemplateReference.Type;

export const MotionPersonalTemplateVersion = Schema.Struct({
  ref: MotionPersonalTemplateRef,
  engine: Schema.Literal(MOTION_PERSONAL_TEMPLATE_ENGINE),
  name: MotionPersonalTemplateCandidate.fields.name,
  description: MotionPersonalTemplateCandidate.fields.description,
  ratio: MotionPersonalTemplateCandidate.fields.ratio,
  fields: MotionPersonalTemplateCandidate.fields.fields,
  source: MotionPersonalTemplateSource,
  durationSeconds: Schema.Number.check(Schema.isBetween({ minimum: 0.5, maximum: 24 })),
  createdAt: Schema.String,
  isDefault: Schema.optionalKey(Schema.Boolean),
  validation: Schema.optionalKey(
    Schema.Struct({
      reference: MotionPersonalTemplateReference,
      evidence: styleEvidence,
      alternateSubject: text(MOTION_PERSONAL_TEMPLATE_FIELD_MAX),
    }),
  ),
});
export type MotionPersonalTemplateVersion = typeof MotionPersonalTemplateVersion.Type;

export const MotionPersonalTemplateLibraryAction = Schema.Struct({
  type: Schema.Literal("personalTemplates"),
});
export const MotionPersonalTemplateLibraryResult = Schema.Struct({
  type: Schema.Literal("personalTemplates"),
  versions: Schema.Array(MotionPersonalTemplateVersion),
});
export const MotionPersonalTemplateDefaultAction = Schema.Struct({
  type: Schema.Literal("setPersonalTemplateDefault"),
  ref: MotionPersonalTemplateRef,
});
