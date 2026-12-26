import {
  MOTION_CURVE_CHANNELS,
  MOTION_GRADE_GROUPS,
  MOTION_GRADE_MAX_KEYFRAMES,
  MOTION_GRADE_PARAMETERS,
  MOTION_HSL_BANDS,
  motionGradeParameterLimits,
  type MotionCurvePoint,
  type MotionGrade,
  type MotionGradeGroup,
  type MotionGradeParameter,
  type MotionHslBand,
  type MotionHslChannel,
} from "@t3tools/contracts";

export type { MotionHslBand } from "@t3tools/contracts";
export type MotionGradeValues = MotionGrade;
export type SampledMotionGrade = Readonly<Record<MotionGradeParameter, number>> & {
  readonly curveLut?: Float32Array;
  readonly hueRange?: MotionGrade["hueRange"];
};
type GradePoint = { readonly frame: number; readonly value: number };

export const MOTION_CURVE_IDENTITY: readonly MotionCurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];
export const MOTION_CURVE_LUT_SIZE = 256;
const curveLuts = new WeakMap<NonNullable<MotionGrade["curves"]>, Float32Array | null>();

export function sampleMotionCurve(points: readonly MotionCurvePoint[], x: number) {
  const index = points.findIndex((point) => x <= point.x);
  if (index <= 0) return (index === 0 ? points[0] : points.at(-1))!.y;
  const left = points[index - 1]!;
  const right = points[index]!;
  return left.y + ((right.y - left.y) * (x - left.x)) / (right.x - left.x);
}

function motionCurveLut(grade: MotionGrade): Float32Array | null {
  const curves = grade.curves;
  if (!curves || grade.enabled?.curves === false) return null;
  const cached = curveLuts.get(curves);
  if (cached !== undefined) return cached;
  const channels = MOTION_CURVE_CHANNELS.map((channel) => curves[channel] ?? MOTION_CURVE_IDENTITY);
  if (channels.every((points) => points.every(({ x, y }) => x === y))) {
    curveLuts.set(curves, null);
    return null;
  }
  const lut = new Float32Array(MOTION_CURVE_LUT_SIZE * channels.length);
  for (let index = 0; index < MOTION_CURVE_LUT_SIZE; index++) {
    const x = index / (MOTION_CURVE_LUT_SIZE - 1);
    channels.forEach((points, channel) => {
      lut[index * channels.length + channel] = sampleMotionCurve(points, x);
    });
  }
  curveLuts.set(curves, lut);
  return lut;
}

export interface MotionGradeRange {
  readonly id: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly grade: MotionGradeValues;
}

export interface MotionTransformValues {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly rotation: number;
  readonly opacity: number;
}

export interface MotionTransformPoint extends MotionTransformValues {
  readonly frame: number;
}

const neutralPrimaryGrade = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
} as const;

const neutralGrade = Object.fromEntries(
  MOTION_GRADE_PARAMETERS.map((parameter) => [
    parameter,
    motionGradeParameterLimits(parameter).neutral,
  ]),
) as Readonly<Record<MotionGradeParameter, number>>;

const parameterGroups = Object.fromEntries(
  Object.entries(MOTION_GRADE_GROUPS).flatMap(([group, parameters]) =>
    parameters.map((parameter) => [parameter, group]),
  ),
) as Record<MotionGradeParameter, MotionGradeGroup>;

const neutralTransform: MotionTransformValues = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

export const MOTION_GRADE_PRESETS = [
  {
    id: "hd-dehaze",
    category: "popular",
    palette: ["#e0edf2", "#609aa8", "#183746"],
    grade: {
      contrast: 1.16,
      blacks: -0.17,
      whites: 0.06,
      highlights: -0.16,
      clarity: 0.29,
      sharpen: 0.18,
      vibrance: 0.1,
    },
  },
  {
    id: "vivid-hd",
    category: "popular",
    palette: ["#ffe396", "#f16643", "#007d95"],
    grade: {
      contrast: 1.09,
      brilliance: 0.1,
      vibrance: 0.32,
      saturation: 1.08,
      highlights: -0.15,
      sharpen: 0.22,
      clarity: 0.12,
      "orange.saturation": -0.12,
    },
  },
  {
    id: "cinema-film",
    category: "popular",
    palette: ["#efd4a3", "#936959", "#233a43"],
    grade: {
      contrast: 1.09,
      highlights: -0.28,
      saturation: 0.88,
      grain: 0.08,
      vignette: 0.13,
      curves: {
        r: [
          { x: 0, y: 0 },
          { x: 0.23, y: 0.2 },
          { x: 0.74, y: 0.78 },
          { x: 1, y: 1 },
        ],
        b: [
          { x: 0, y: 0.055 },
          { x: 0.5, y: 0.5 },
          { x: 1, y: 0.94 },
        ],
      },
    },
  },
  {
    id: "teal-orange",
    category: "popular",
    palette: ["#ffbe79", "#257b83", "#092d40"],
    grade: {
      contrast: 1.14,
      highlights: -0.2,
      shadows: 0.07,
      hueRange: "local",
      "blue.hue": -0.65,
      "cyan.saturation": 0.22,
      "green.saturation": -0.36,
      "orange.saturation": 0.2,
      "orange.lightness": 0.09,
    },
  },
  {
    id: "airy-day",
    category: "popular",
    palette: ["#fff4dd", "#b6dcd3", "#7398ad"],
    grade: {
      brightness: 0.04,
      contrast: 0.91,
      temperature: -0.1,
      shadows: 0.23,
      highlights: -0.19,
      saturation: 0.88,
      "green.saturation": -0.21,
      "orange.lightness": 0.1,
    },
  },
  {
    id: "noir-gold",
    category: "popular",
    palette: ["#ffc865", "#8e612f", "#17191e"],
    grade: {
      contrast: 1.19,
      blacks: -0.14,
      highlights: -0.18,
      vignette: 0.2,
      "green.saturation": -0.87,
      "cyan.saturation": -0.95,
      "blue.saturation": -0.93,
      "purple.saturation": -0.8,
      "magenta.saturation": -0.75,
      "orange.saturation": 0.24,
      hueRange: "local",
      "yellow.hue": -0.41,
    },
  },
  {
    id: "clear-day",
    category: "landscape",
    palette: ["#d0e1eb", "#729da3", "#375147"],
    grade: { contrast: 1.07, highlights: -0.24, shadows: 0.18, clarity: 0.14, vibrance: 0.15 },
  },
  {
    id: "blue-distance",
    category: "landscape",
    palette: ["#c9d9e5", "#5988aa", "#2f405d"],
    grade: {
      temperature: -0.16,
      highlights: -0.18,
      shadows: 0.13,
      clarity: 0.19,
      "blue.saturation": 0.2,
      "blue.lightness": -0.08,
    },
  },
  {
    id: "golden-hour",
    category: "landscape",
    palette: ["#f6dca7", "#cb9466", "#6a5538"],
    grade: { temperature: 0.27, highlights: -0.24, shadows: 0.15, vibrance: 0.09, vignette: 0.08 },
  },
  {
    id: "cloud-light",
    category: "landscape",
    palette: ["#e0e5dd", "#99adaa", "#535e54"],
    grade: { contrast: 0.92, highlights: -0.14, shadows: 0.24, blacks: 0.08, saturation: 0.91 },
  },
  {
    id: "natural-skin",
    category: "portrait",
    palette: ["#eadac1", "#bf947c", "#6c5149"],
    grade: {
      highlights: -0.19,
      shadows: 0.15,
      vibrance: 0.1,
      clarity: -0.09,
      "orange.saturation": -0.07,
    },
  },
  {
    id: "warm-portrait",
    category: "portrait",
    palette: ["#f5debf", "#d5987b", "#805548"],
    grade: {
      temperature: 0.16,
      tint: 0.04,
      highlights: -0.15,
      shadows: 0.12,
      clarity: -0.08,
      "orange.saturation": -0.08,
    },
  },
  {
    id: "soft-studio",
    category: "portrait",
    palette: ["#f2e5e0", "#bfacb2", "#725f67"],
    grade: { brilliance: 0.07, contrast: 0.92, highlights: -0.23, shadows: 0.21, clarity: -0.13 },
  },
  {
    id: "cool-editorial",
    category: "portrait",
    palette: ["#e1dbd8", "#a796a2", "#4f5568"],
    grade: {
      temperature: -0.12,
      tint: 0.04,
      saturation: 0.88,
      contrast: 1.08,
      highlights: -0.23,
      shadows: 0.15,
      "orange.saturation": 0.11,
    },
  },
  {
    id: "warm-paper",
    category: "style",
    palette: ["#f4d6a1", "#bf946e", "#5e3f3a"],
    grade: { brightness: 0.08, contrast: 0.9, saturation: 0.74, temperature: 0.42, tint: 0.04 },
  },
  {
    id: "ink-blue",
    category: "style",
    palette: ["#acc9e6", "#637da9", "#263550"],
    grade: { brightness: 0.04, contrast: 1.12, saturation: 0.72, temperature: -0.52, tint: 0.06 },
  },
  {
    id: "silver-print",
    category: "style",
    palette: ["#e4e3df", "#969795", "#34373c"],
    grade: { brightness: 0.06, contrast: 1.16, saturation: 0, temperature: 0, tint: 0 },
  },
  {
    id: "late-sun",
    category: "style",
    palette: ["#ffe0a2", "#dc8661", "#713a44"],
    grade: { brightness: 0.02, contrast: 1.1, saturation: 1.2, temperature: 0.54, tint: 0.13 },
  },
  {
    id: "quiet-jade",
    category: "style",
    palette: ["#c9e3ac", "#76a58b", "#27514e"],
    grade: { brightness: 0.1, contrast: 0.92, saturation: 0.86, temperature: -0.16, tint: -0.36 },
  },
] as const;

type BuiltinPreset = (typeof MOTION_GRADE_PRESETS)[number];
export type MotionGradePreset = Omit<BuiltinPreset, "grade"> & { readonly grade: MotionGrade };

export function scaleMotionPreset(grade: MotionGrade, strength: number): MotionGrade {
  if (strength >= 1) return grade;
  if (strength <= 0) return {};
  const values: Partial<Record<MotionGradeParameter, number>> = {};
  for (const key of MOTION_GRADE_PARAMETERS) {
    const value = grade[key];
    if (value === undefined) continue;
    const neutral = neutralGrade[key];
    values[key] = neutral + (value - neutral) * strength;
  }
  if (!grade.curves) return { ...grade, ...values };
  const curves = Object.fromEntries(
    Object.entries(grade.curves).map(([channel, points]) => [
      channel,
      points.map(({ x, y }) => ({ x, y: x + (y - x) * strength })),
    ]),
  );
  return { ...grade, ...values, curves };
}

export function normalizeMotionGrade(grade?: MotionGradeValues) {
  return {
    brightness: grade?.brightness ?? neutralPrimaryGrade.brightness,
    contrast: grade?.contrast ?? neutralPrimaryGrade.contrast,
    saturation: grade?.saturation ?? neutralPrimaryGrade.saturation,
    temperature: grade?.temperature ?? neutralPrimaryGrade.temperature,
    tint: grade?.tint ?? neutralPrimaryGrade.tint,
  };
}

export function combineMotionGrades(...grades: readonly (MotionGradeValues | undefined)[]) {
  return grades.reduce<ReturnType<typeof normalizeMotionGrade>>((base, grade) => {
    const next = normalizeMotionGrade(grade);
    return {
      brightness: base.brightness + next.brightness,
      contrast: base.contrast * next.contrast,
      saturation: base.saturation * next.saturation,
      temperature: base.temperature + next.temperature,
      tint: base.tint + next.tint,
    };
  }, neutralPrimaryGrade);
}

function orderedGradePoints(points: readonly GradePoint[]) {
  return [...new Map(points.map((point) => [point.frame, point])).values()].sort(
    (left, right) => left.frame - right.frame,
  );
}

function sampleGradePoints(points: readonly GradePoint[], frame: number, fallback: number): number {
  const first = points[0];
  if (!first) return fallback;
  if (frame <= first.frame) return first.value;
  const index = points.findIndex((point) => point.frame >= frame);
  if (index < 0) return points.at(-1)!.value;
  const left = points[index - 1]!;
  const right = points[index]!;
  return (
    left.value + ((right.value - left.value) * (frame - left.frame)) / (right.frame - left.frame)
  );
}

export function sampleMotionGradeParameter(
  grade: MotionGradeValues | undefined,
  parameter: MotionGradeParameter,
  frame: number,
) {
  return sampleGradePoints(
    orderedGradePoints(grade?.keyframes?.[parameter] ?? []),
    frame,
    grade?.[parameter] ?? neutralGrade[parameter],
  );
}

export function setMotionGradeKeyframe(
  grade: MotionGradeValues,
  parameter: MotionGradeParameter,
  frame: number,
  value: number,
): MotionGradeValues {
  const remaining = (grade.keyframes?.[parameter] ?? []).filter((point) => point.frame !== frame);
  if (remaining.length >= MOTION_GRADE_MAX_KEYFRAMES) return grade;
  const previous = grade.keyframes?.[parameter]?.find((point) => point.frame === frame);
  if (previous?.value === value) return grade;
  return {
    ...grade,
    keyframes: {
      ...grade.keyframes,
      [parameter]: [...remaining, { frame, value }].sort((left, right) => left.frame - right.frame),
    },
  };
}

export function sampleMotionGrade(
  grade: MotionGradeValues | undefined,
  frame: number,
): SampledMotionGrade {
  if (!grade) return neutralGrade;
  const curveLut = motionCurveLut(grade);
  const values = Object.fromEntries(
    MOTION_GRADE_PARAMETERS.map((parameter) => [
      parameter,
      grade.enabled?.[parameterGroups[parameter]] === false
        ? neutralGrade[parameter]
        : sampleMotionGradeParameter(grade, parameter, frame),
    ]),
  ) as Record<MotionGradeParameter, number>;
  return Object.assign(
    values,
    curveLut ? { curveLut } : undefined,
    grade.hueRange ? { hueRange: grade.hueRange } : undefined,
  );
}

export function trimMotionGrade<G extends MotionGradeValues | undefined>(
  grade: G,
  offset: number,
  length: number,
): G {
  if (!grade?.keyframes || length <= 0) return grade;
  const keyframes: Partial<Record<MotionGradeParameter, readonly GradePoint[]>> = {};
  const end = offset + length - 1;
  for (const parameter of MOTION_GRADE_PARAMETERS) {
    const points = orderedGradePoints(grade.keyframes[parameter] ?? []);
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) continue;
    const kept = points.filter(({ frame }) => frame >= offset && frame <= end);
    const startPoint = { frame: 0, value: sampleGradePoints(points, offset, first.value) };
    if (kept.length === 0 && (last.frame < offset || first.frame > end)) {
      keyframes[parameter] = [startPoint];
      continue;
    }
    keyframes[parameter] = [
      ...(first.frame < offset && kept[0]?.frame !== offset ? [startPoint] : []),
      ...kept.map(({ frame, value }) => ({ frame: frame - offset, value })),
      ...(end > offset && last.frame > end && kept.at(-1)?.frame !== end
        ? [{ frame: end - offset, value: sampleGradePoints(points, end, last.value) }]
        : []),
    ];
  }
  return { ...grade, keyframes };
}

export function motionGradeStackAtFrame(
  grade: MotionGradeValues | undefined,
  adjustments: readonly MotionGradeRange[],
  timelineFrame: number,
  clipStartFrame: number,
) {
  return [
    sampleMotionGrade(grade, timelineFrame - clipStartFrame),
    ...adjustments.flatMap(({ startFrame, endFrame, grade }) =>
      startFrame <= timelineFrame && timelineFrame < endFrame
        ? [sampleMotionGrade(grade, timelineFrame - startFrame)]
        : [],
    ),
  ].filter(
    (grade) =>
      grade.curveLut ||
      MOTION_GRADE_PARAMETERS.some((parameter) => grade[parameter] !== neutralGrade[parameter]),
  );
}

export function motionClipHasGrade(
  grade: MotionGradeValues | undefined,
  adjustments: readonly MotionGradeRange[],
  clipStart: number,
  count: number,
) {
  const clipEnd = clipStart + count;
  return [{ startFrame: clipStart, endFrame: clipEnd, grade }, ...adjustments].some(
    ({ startFrame, endFrame, grade }) => {
      if (!grade || startFrame >= clipEnd || endFrame <= clipStart) return false;
      if (motionCurveLut(grade)) return true;
      const start = Math.max(clipStart - startFrame, 0);
      const end = Math.min(clipEnd, endFrame) - startFrame - 1;
      return MOTION_GRADE_PARAMETERS.some((parameter) => {
        if (grade.enabled?.[parameterGroups[parameter]] === false) return false;
        const points = orderedGradePoints(grade.keyframes?.[parameter] ?? []);
        const neutral = neutralGrade[parameter];
        const base = grade[parameter] ?? neutral;
        return (
          sampleGradePoints(points, start, base) !== neutral ||
          sampleGradePoints(points, end, base) !== neutral ||
          points.some(({ frame, value }) => start < frame && frame < end && value !== neutral)
        );
      });
    },
  );
}

export function packMotionGradeStack(stack: readonly SampledMotionGrade[]) {
  return stack.map((grade) => ({
    values: Float32Array.from(MOTION_GRADE_PARAMETERS, (parameter) =>
      parameter.endsWith(".hue") && grade.hueRange === "local"
        ? grade[parameter] * MOTION_LOCAL_HUE_SCALE
        : grade[parameter],
    ),
    curves: grade.curveLut ?? null,
  }));
}

const bandCenters = [0, 30, 60, 120, 180, 240, 275, 320] as const;
export const MOTION_LOCAL_HUE_SCALE = 0.25;

export function motionHueRange(grade: MotionGradeValues): NonNullable<MotionGrade["hueRange"]> {
  if (grade.hueRange) return grade.hueRange;
  return MOTION_HSL_BANDS.some((band) => {
    const parameter = `${band}.hue` as const;
    return Boolean(grade[parameter] || grade.keyframes?.[parameter]?.some(({ value }) => value));
  })
    ? "legacy"
    : "local";
}

const circularDistance = (left: number, right: number) => {
  const distance = Math.abs(left - right);
  return Math.min(distance, 360 - distance);
};

/** Samples the renderer's HSL transfer at the selected band's representative color. */
export function motionHslTrackSamples(
  band: MotionHslBand,
  channel: MotionHslChannel,
  hueRange: NonNullable<MotionGrade["hueRange"]> = "local",
) {
  const hue = bandCenters[MOTION_HSL_BANDS.indexOf(band)]!;
  const saturation = 0.62;
  const lightness = 0.5;
  const influence = bandCenters.reduce<number>((sum, center) => {
    const x = Math.min(circularDistance(hue, center) / 48, 1);
    return sum + 1 - x * x * (3 - 2 * x);
  }, 0);
  return Array.from({ length: 9 }, (_, index) => {
    const shift = (index / 4 - 1) / Math.max(1, influence);
    if (channel === "hue") {
      const degrees = 180 * (hueRange === "local" ? MOTION_LOCAL_HUE_SCALE : 1);
      return [(hue + degrees * shift + 360) % 360, saturation, lightness] as const;
    }
    if (channel === "saturation")
      return [hue, Math.min(1, saturation * (1 + shift)), lightness] as const;
    return [hue, saturation, lightness + 0.45 * shift] as const;
  });
}

export function motionHslBandForPixel(r: number, g: number, b: number): MotionHslBand | null {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta < 8) return null;
  const sector =
    max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  const angle = (sector * 60 + 360) % 360;
  const index = bandCenters.reduce<number>(
    (nearest, center, index) =>
      circularDistance(angle, center) < circularDistance(angle, bandCenters[nearest]!)
        ? index
        : nearest,
    0,
  );
  return MOTION_HSL_BANDS[index] ?? null;
}

export function motionGradeAtFrame(
  grade: MotionGradeValues | undefined,
  adjustments: readonly MotionGradeRange[],
  timelineFrame: number,
) {
  const active = adjustments.filter(
    ({ startFrame, endFrame }) => startFrame <= timelineFrame && timelineFrame < endFrame,
  );
  return combineMotionGrades(grade, ...active.map(({ grade: adjustment }) => adjustment));
}

export function isNeutralMotionGrade(grade?: MotionGradeValues) {
  const { brightness, contrast, saturation, temperature, tint } = normalizeMotionGrade(grade);
  return brightness === 0 && contrast === 1 && saturation === 1 && temperature === 0 && tint === 0;
}

export function motionGradeMatrix(grade?: MotionGradeValues): readonly number[] {
  const { brightness, contrast, saturation, temperature, tint } = normalizeMotionGrade(grade);
  const luma = [0.2126, 0.7152, 0.0722];
  const saturationMix = (1 - saturation) * contrast;
  const offset = (1 - contrast) * 0.5 + brightness * 0.3;
  const warmth = temperature * 0.15;
  const magenta = tint * 0.12;
  const offsets = [
    offset + warmth + magenta * 0.4,
    offset + warmth * 0.16 - magenta,
    offset - warmth + magenta * 0.4,
  ];

  return [
    ...offsets.flatMap((channelOffset, output) => [
      ...luma.map(
        (weight, input) => weight * saturationMix + (input === output ? saturation * contrast : 0),
      ),
      0,
      channelOffset,
    ]),
    0,
    0,
    0,
    1,
    0,
  ];
}

export function gradeToSvgMatrix(grade?: MotionGradeValues): string {
  return motionGradeMatrix(grade).join(" ");
}

export function orderedMotionKeyframes(keyframes: readonly MotionTransformPoint[]) {
  return [...new Map(keyframes.map((keyframe) => [keyframe.frame, keyframe])).values()].sort(
    (left, right) => left.frame - right.frame,
  );
}

export function sampleMotionTransform(
  keyframes: readonly MotionTransformPoint[],
  localFrame: number,
): MotionTransformValues {
  const ordered = orderedMotionKeyframes(keyframes);
  const first = ordered[0];
  const last = ordered.at(-1);
  if (!first || !last) return neutralTransform;
  const rightIndex = ordered.findIndex((point) => point.frame >= localFrame);
  const left = ordered[Math.max(rightIndex - 1, 0)] ?? first;
  const right = rightIndex < 0 ? last : (ordered[rightIndex] ?? last);
  const value = rightIndex < 0 ? last : left;
  const amount =
    value.frame === right.frame ? 0 : (localFrame - value.frame) / (right.frame - value.frame);
  return {
    x: value.x + (right.x - value.x) * amount,
    y: value.y + (right.y - value.y) * amount,
    scale: value.scale + (right.scale - value.scale) * amount,
    rotation: value.rotation + (right.rotation - value.rotation) * amount,
    opacity: value.opacity + (right.opacity - value.opacity) * amount,
  };
}
