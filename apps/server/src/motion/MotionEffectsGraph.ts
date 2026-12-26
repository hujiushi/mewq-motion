import {
  isNeutralMotionGrade,
  motionGradeAtFrame,
  motionGradeMatrix,
  orderedMotionKeyframes,
  type MotionGradeRange,
  type MotionGradeValues,
  type MotionTransformPoint,
  type MotionTransformValues,
} from "@t3tools/shared/motionEffects";

interface MotionEffectsGraphInput {
  readonly input: string;
  readonly output: string;
  readonly clipStartFrame: number;
  readonly frameCount: number;
  readonly width: number;
  readonly height: number;
  readonly lutPrefix: string;
  readonly grade?: MotionGradeValues | undefined;
  readonly keyframes?: readonly MotionTransformPoint[] | undefined;
  readonly adjustments?: readonly MotionGradeRange[] | undefined;
}

interface MotionLutFile {
  readonly fileName: string;
  readonly contents: string;
}

const cubeSize = 17;
const fixed = (value: number) => Number(value.toFixed(8)).toString();

function gradeCube(grade: MotionGradeValues) {
  const matrix = motionGradeMatrix(grade);
  const rows = [0, 5, 10].map((index) => matrix.slice(index, index + 5));
  const results = [`LUT_3D_SIZE ${cubeSize}`];
  for (let blue = 0; blue < cubeSize; blue += 1) {
    for (let green = 0; green < cubeSize; green += 1) {
      for (let red = 0; red < cubeSize; red += 1) {
        results.push(
          rows
            .map(([r = 0, g = 0, b = 0, , offset = 0]) =>
              fixed((r * red + g * green + b * blue) / (cubeSize - 1) + offset),
            )
            .join(" "),
        );
      }
    }
  }
  return `${results.join("\n")}\n`;
}

function gradeFilters(request: MotionEffectsGraphInput, luts: MotionLutFile[]) {
  const start = request.clipStartFrame;
  const end = start + request.frameCount;
  const adjustments = (request.adjustments ?? []).filter(
    ({ startFrame, endFrame }) => startFrame < end && endFrame > start,
  );
  const divisions = [
    ...new Set([
      start,
      end,
      ...adjustments.flatMap(({ startFrame, endFrame }) => [
        Math.max(startFrame, start),
        Math.min(endFrame, end),
      ]),
    ]),
  ].sort((left, right) => left - right);
  const grades = new Map<string, { fileName: string; ranges: string[] }>();

  for (let index = 0; index < divisions.length - 1; index += 1) {
    const from = divisions[index] ?? start;
    const to = divisions[index + 1] ?? end;
    const grade = motionGradeAtFrame(request.grade, adjustments, from);
    if (isNeutralMotionGrade(grade)) continue;
    const key = JSON.stringify(grade);
    let group = grades.get(key);
    if (!group) {
      const fileName = `${request.lutPrefix}-${luts.length}.cube`;
      group = { fileName, ranges: [] };
      grades.set(key, group);
      luts.push({ fileName, contents: gradeCube(grade) });
    }
    if (from !== start || to !== end)
      group.ranges.push(`between(n,${from - start},${to - start - 1})`);
  }

  if (grades.size === 0) return [];
  return [
    "format=gbrp",
    ...Array.from(
      grades.values(),
      ({ fileName, ranges }) =>
        `lut3d=file=${fileName}:interp=trilinear${ranges.length ? `:enable='${ranges.join("+")}'` : ""}`,
    ),
    "format=yuv420p",
  ];
}

function expression(
  ordered: readonly MotionTransformPoint[],
  channel: keyof MotionTransformValues,
  clock: string,
  neutral: number,
) {
  const last = ordered.at(-1);
  if (!last || ordered.every((point) => point[channel] === last[channel]))
    return fixed(last?.[channel] ?? neutral);

  let value = fixed(last[channel]);
  for (let index = ordered.length - 2; index >= 0; index -= 1) {
    const from = ordered[index];
    const to = ordered[index + 1];
    if (!from || !to) continue;
    const delta = to[channel] - from[channel];
    const between =
      delta === 0
        ? fixed(from[channel])
        : `(${fixed(from[channel])}+(${clock}-${from.frame})*${fixed(delta / (to.frame - from.frame))})`;
    value = `if(lt(${clock},${to.frame}),${between},${value})`;
  }
  const first = ordered[0];
  return first?.frame ? `if(lt(${clock},${first.frame}),${fixed(first[channel])},${value})` : value;
}

function transformFilters(request: MotionEffectsGraphInput) {
  const ordered = orderedMotionKeyframes(request.keyframes ?? []);
  if (!ordered.length) return [];

  const x = expression(ordered, "x", "on", 0);
  const y = expression(ordered, "y", "on", 0);
  const scale = expression(ordered, "scale", "on", 1);
  const rotation = expression(ordered, "rotation", "on", 0);
  const opacity = expression(ordered, "opacity", "N", 1);
  const filters: string[] = [];

  if (x !== "0" || y !== "0" || scale !== "1" || rotation !== "0") {
    const coordinates = [
      ["0", "0"],
      ["W", "0"],
      ["0", "H"],
      ["W", "H"],
    ].flatMap(([cx, cy], index) => {
      const dx = `(${cx}-W/2)`;
      const dy = `(${cy}-H/2)`;
      const radians = `(${rotation})*PI/180`;
      return [
        `x${index}='W/2+(${x})+(${scale})*(${dx}*cos(${radians})-${dy}*sin(${radians}))'`,
        `y${index}='H/2+(${y})+(${scale})*(${dx}*sin(${radians})+${dy}*cos(${radians}))'`,
      ];
    });
    filters.push(
      "pad=iw*2:ih*2:iw/2:ih/2:color=black",
      `perspective=${coordinates.join(":")}:sense=destination:eval=frame`,
      `crop=${request.width}:${request.height}:${request.width / 2}:${request.height / 2}`,
      "setsar=1",
    );
  }

  if (opacity !== "1") {
    if (Number.isFinite(Number(opacity))) {
      filters.push(
        `lut=y='16+(val-16)*${opacity}':u='128+(val-128)*${opacity}':v='128+(val-128)*${opacity}'`,
      );
    } else {
      filters.push(
        `geq=lum='16+(lum(X,Y)-16)*(${opacity})':cb='128+(cb(X,Y)-128)*(${opacity})':cr='128+(cr(X,Y)-128)*(${opacity})':interpolation=nearest`,
      );
    }
  }
  return filters;
}

export function buildMotionEffectsGraph(request: MotionEffectsGraphInput) {
  const luts: MotionLutFile[] = [];
  const filters = [...gradeFilters(request, luts), ...transformFilters(request)];
  return { filters: [`[${request.input}]${filters.join(",") || "null"}[${request.output}]`], luts };
}
