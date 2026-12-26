import {
  MOTION_GRADE_GROUPS,
  MOTION_GRADE_MAX_KEYFRAMES,
  MOTION_HSL_BANDS,
  MOTION_HSL_CHANNELS,
  motionGradeParameterLimits,
  type MotionGrade,
  type MotionGradeGroup,
  type MotionGradeParameter,
  type MotionHslBand,
  type MotionHslChannel,
} from "@t3tools/contracts";
import {
  motionHslTrackSamples,
  motionHueRange,
  sampleMotionGradeParameter,
  setMotionGradeKeyframe,
} from "@t3tools/shared/motionEffects";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DiamondIcon,
  PipetteIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MewqGradeCurves } from "./MewqGradeCurves";

const hslColor = ([hue, saturation, lightness]: readonly [number, number, number]) =>
  `hsl(${hue.toFixed(2)} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`;

const hueGradient = (band: MotionHslBand, range: "local" | "legacy") =>
  `linear-gradient(90deg, ${motionHslTrackSamples(band, "hue", range).map(hslColor).join(", ")})`;

const hslRails = Object.fromEntries(
  MOTION_HSL_BANDS.map((band) => {
    const channels = MOTION_HSL_CHANNELS.map((channel) =>
      motionHslTrackSamples(band, channel).map(hslColor),
    );
    return [
      band,
      {
        swatch: channels[0]![4]!,
        legacyHue: hueGradient(band, "legacy"),
        rails: Object.fromEntries(
          MOTION_HSL_CHANNELS.map((channel, index) => [
            channel,
            `linear-gradient(90deg, ${channels[index]!.join(", ")})`,
          ]),
        ),
      },
    ];
  }),
) as Record<
  MotionHslBand,
  {
    readonly swatch: string;
    readonly rails: Record<MotionHslChannel, string>;
    readonly legacyHue: string;
  }
>;

const hslRangeClasses =
  "h-6 w-full min-w-0 cursor-ew-resize appearance-none rounded-sm bg-transparent focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 " +
  "[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:var(--mewq-grade-track)] " +
  "[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:[background:var(--mewq-grade-track)] " +
  "[&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-[3px] [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:ring-1 [&::-webkit-slider-thumb]:ring-black/25 " +
  "[&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-2 [&::-moz-range-thumb]:rounded-[3px] [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:ring-1 [&::-moz-range-thumb]:ring-black/25";

function rowLabel(parameter: MotionGradeParameter, gt: ReturnType<typeof useGT>) {
  switch (parameter) {
    case "temperature":
      return gt("Color temperature");
    case "tint":
      return gt("Tint");
    case "saturation":
      return gt("Saturation");
    case "vibrance":
      return gt("Vibrance");
    case "brightness":
      return gt("Brightness");
    case "contrast":
      return gt("Contrast");
    case "highlights":
      return gt("Highlights");
    case "shadows":
      return gt("Shadows");
    case "whites":
      return gt("Whites");
    case "blacks":
      return gt("Blacks");
    case "brilliance":
      return gt("Brilliance");
    case "sharpen":
      return gt("Sharpen");
    case "clarity":
      return gt("Clarity");
    case "grain":
      return gt("Grain");
    case "fade":
      return gt("Fade");
    case "vignette":
      return gt("Vignette");
  }
  if (parameter.endsWith(".hue")) return gt("Hue");
  if (parameter.endsWith(".saturation")) return gt("Saturation");
  return gt("Lightness");
}

function bandLabel(band: MotionHslBand, gt: ReturnType<typeof useGT>) {
  switch (band) {
    case "red":
      return gt("Red");
    case "orange":
      return gt("Orange");
    case "yellow":
      return gt("Yellow");
    case "green":
      return gt("Green");
    case "cyan":
      return gt("Cyan");
    case "blue":
      return gt("Blue");
    case "purple":
      return gt("Purple");
    case "magenta":
      return gt("Magenta");
  }
}

function GradeKeyframeButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-tiny"
            variant={pressed ? "motion" : "ghost-muted"}
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

export function MewqGradeInspector({
  grade,
  disabled,
  frame,
  start,
  end,
  band,
  onBand,
  onChange,
  onPreview,
  onSeek,
  original,
  onOriginal,
  picking,
  onPicking,
  playing,
}: {
  grade: MotionGrade;
  disabled: boolean;
  frame: number;
  start: number;
  end: number;
  band: MotionHslBand;
  onBand: (band: MotionHslBand) => void;
  onChange: (grade: MotionGrade) => void;
  onPreview: (grade: MotionGrade | null) => void;
  onSeek: (frame: number) => void;
  original: boolean;
  onOriginal: (original: boolean) => void;
  picking: boolean;
  onPicking: (picking: boolean) => void;
  playing: boolean;
}) {
  const gt = useGT();
  const playheadFrame = frame - start;
  const local = Math.max(0, Math.min(end - start - 1, playheadFrame));
  const hueRange = motionHueRange(grade);
  const [show, setShow] = useState({ basic: true, detail: true, hsl: true });

  function clear(parameters: readonly MotionGradeParameter[]) {
    const next = { ...grade };
    const keys = { ...grade.keyframes };
    for (const parameter of parameters) {
      delete next[parameter];
      delete keys[parameter];
    }
    if (parameters === MOTION_GRADE_GROUPS.hsl) delete next.hueRange;
    onChange({ ...next, keyframes: keys });
  }

  function row(parameter: MotionGradeParameter, group: MotionGradeGroup, rail?: string) {
    const { min, max, neutral } = motionGradeParameterLimits(parameter);
    const points = grade.keyframes?.[parameter] ?? [];
    const value = sampleMotionGradeParameter(grade, parameter, local);
    const slider = Math.round((value - neutral) * 100);
    const canKey = end > start && frame >= start && frame < end;
    const active = canKey && points.some(({ frame }) => frame === local);
    const previous = points.filter(({ frame }) => frame < playheadFrame).at(-1);
    const next = points.find(({ frame }) => frame > playheadFrame);
    const editable = !disabled && grade.enabled?.[group] !== false;
    const canSetPoint =
      editable && canKey && (active || points.length < MOTION_GRADE_MAX_KEYFRAMES);
    const canAdjust = editable && (points.length === 0 || canSetPoint);
    const label = rowLabel(parameter, gt);
    const sliderMin = Math.round((min - neutral) * 100);
    const sliderMax = Math.round((max - neutral) * 100);
    const keyLabel = active ? gt("Remove keyframe") : gt("Add keyframe");
    const previousLabel = gt("Previous keyframe");
    const nextLabel = gt("Next keyframe");
    const editGrade = parameter.endsWith(".hue") ? { ...grade, hueRange } : grade;
    const setPoint = (value: number) => {
      const updated = setMotionGradeKeyframe(editGrade, parameter, local, value);
      if (updated !== editGrade) onChange(updated);
    };
    const setValue = (raw: number) => {
      if (!canAdjust || !Number.isFinite(raw)) return;
      const value = Math.min(max, Math.max(min, neutral + raw / 100));
      if (points.length) setPoint(value);
      else onChange({ ...editGrade, [parameter]: value });
    };
    return (
      <div
        key={parameter}
        role="group"
        aria-label={label}
        className="grid min-w-0 grid-cols-[minmax(4.25rem,1fr)_minmax(2rem,1.6fr)_3.25rem_3rem] items-center gap-1.5 text-xs"
      >
        <span className="leading-tight">{label}</span>
        <input
          type="range"
          aria-label={label}
          min={sliderMin}
          max={sliderMax}
          value={slider}
          className={rail ? hslRangeClasses : "min-w-0 accent-mewq-accent"}
          style={rail ? ({ "--mewq-grade-track": rail } as CSSProperties) : undefined}
          disabled={!canAdjust}
          onChange={(event) => setValue(event.currentTarget.valueAsNumber)}
        />
        <Input
          type="number"
          size="compact"
          font="mono"
          aria-label={gt("{name} value", { name: label })}
          min={sliderMin}
          max={sliderMax}
          value={slider}
          disabled={!canAdjust}
          onChange={(event) => setValue(event.currentTarget.valueAsNumber)}
        />
        <div className="grid grid-cols-3 items-center">
          {editable && previous ? (
            <GradeKeyframeButton
              label={previousLabel}
              onClick={() => onSeek(start + previous.frame)}
            >
              <ChevronLeftIcon />
            </GradeKeyframeButton>
          ) : null}
          {canSetPoint ? (
            <div className="col-start-2">
              <GradeKeyframeButton
                label={keyLabel}
                pressed={active}
                onClick={() => {
                  if (active) {
                    onChange({
                      ...grade,
                      ...(points.length === 1 && { [parameter]: value }),
                      keyframes: {
                        ...grade.keyframes,
                        [parameter]: points.filter(({ frame }) => frame !== local),
                      },
                    });
                  } else setPoint(value);
                }}
              >
                <DiamondIcon />
              </GradeKeyframeButton>
            </div>
          ) : null}
          {editable && next ? (
            <div className="col-start-3">
              <GradeKeyframeButton label={nextLabel} onClick={() => onSeek(start + next.frame)}>
                <ChevronRightIcon />
              </GradeKeyframeButton>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function section(group: MotionGradeGroup, label: string, content: React.ReactNode) {
    return (
      <section className="space-y-2 rounded-lg border border-border/70 bg-background/13 px-2.5 py-2">
        <div className="flex min-h-6 items-center gap-2">
          <input
            type="checkbox"
            aria-label={gt("Enable {name}", { name: label })}
            className="accent-mewq-accent"
            checked={grade.enabled?.[group] !== false}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                ...grade,
                enabled: { ...grade.enabled, [group]: event.currentTarget.checked },
              })
            }
          />
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring"
            aria-expanded={show[group]}
            onClick={() => setShow((value) => ({ ...value, [group]: !value[group] }))}
          >
            {label}
            <ChevronDownIcon
              aria-hidden
              className={
                show[group]
                  ? "size-3 text-muted-foreground"
                  : "-rotate-90 size-3 text-muted-foreground"
              }
            />
          </button>
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt("Reset {name}", { name: label })}
            disabled={disabled}
            onClick={() => clear(MOTION_GRADE_GROUPS[group])}
          >
            <RotateCcwIcon />
          </Button>
        </div>
        {show[group] ? content : null}
      </section>
    );
  }

  return (
    <section className="min-w-0 space-y-2.5 rounded-xl border border-border bg-mewq-inspector p-2.5">
      <header className="flex min-h-8 flex-wrap items-center gap-2 px-0.5">
        <h2 className="flex-1 basis-28 text-sm font-semibold">
          <T>Color grading</T>
        </h2>
        <Button
          size="xs"
          variant={original ? "motion" : "outline"}
          aria-pressed={original}
          onClick={() => onOriginal(!original)}
        >
          <T>View original color</T>
        </Button>
        <Button size="xs" variant="outline" disabled={disabled} onClick={() => onChange({})}>
          <T>Reset grading</T>
        </Button>
      </header>
      <MewqGradeCurves
        grade={grade}
        disabled={disabled}
        onChange={onChange}
        onPreview={onPreview}
      />
      {section(
        "basic",
        gt("Color and light"),
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            <T>Color</T>
          </p>
          {(["temperature", "tint", "saturation", "vibrance"] as const).map((parameter) =>
            row(parameter, "basic"),
          )}
          <p className="text-xs font-medium text-muted-foreground">
            <T>Light</T>
          </p>
          {(
            [
              "brightness",
              "contrast",
              "highlights",
              "shadows",
              "whites",
              "blacks",
              "brilliance",
            ] as const
          ).map((parameter) => row(parameter, "basic"))}
        </div>,
      )}
      {section(
        "detail",
        gt("Grading effects"),
        <div className="space-y-2">
          {MOTION_GRADE_GROUPS.detail.map((parameter) => row(parameter, "detail"))}
        </div>,
      )}
      {section(
        "hsl",
        "HSL",
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            <Button
              size="icon-xs"
              variant={picking ? "motion" : "ghost-muted"}
              aria-pressed={picking}
              aria-label={gt("Pick a color from the paused frame")}
              disabled={playing || disabled}
              onClick={() => onPicking(!picking)}
            >
              <PipetteIcon />
            </Button>
            {MOTION_HSL_BANDS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={bandLabel(color, gt)}
                aria-pressed={color === band}
                className="size-5 shrink-0 cursor-pointer rounded-full border-2 border-(--band-color) transition-colors hover:bg-(--band-color)/20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-(--band-color) aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-foreground/75"
                style={{ "--band-color": hslRails[color].swatch } as CSSProperties}
                onClick={() => onBand(color)}
              />
            ))}
          </div>
          {MOTION_HSL_CHANNELS.map((channel) =>
            row(
              `${band}.${channel}`,
              "hsl",
              hueRange === "legacy" && channel === "hue"
                ? hslRails[band].legacyHue
                : hslRails[band].rails[channel],
            ),
          )}
        </div>,
      )}
    </section>
  );
}
