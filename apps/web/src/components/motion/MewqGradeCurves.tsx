import {
  MOTION_CURVE_CHANNELS,
  MOTION_CURVE_MAX_POINTS,
  type MotionCurveChannel,
  type MotionCurvePoint,
  type MotionGrade,
} from "@t3tools/contracts";
import { MOTION_CURVE_IDENTITY, sampleMotionCurve } from "@t3tools/shared/motionEffects";
import { msg, T, useGT, useMessages } from "gt-react";
import { MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";
import { Button } from "../ui/button";

const channels = {
  l: { label: msg("Luminance curve"), color: "#a5a8bb" },
  r: { label: msg("Red curve"), color: "#ee676f" },
  g: { label: msg("Green curve"), color: "#48ba82" },
  b: { label: msg("Blue curve"), color: "#659cff" },
} as const;
const left = 10;
const top = 10;
const width = 220;
const height = 150;
const viewWidth = width + 2 * left;
const viewHeight = height + 2 * top;
const ticks = [0, 0.25, 0.5, 0.75, 1];

const svgX = (x: number) => left + x * width;
const svgY = (y: number) => top + (1 - y) * height;
const quantize = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

function movePoint(points: readonly MotionCurvePoint[], index: number, target: MotionCurvePoint) {
  const before = points[index - 1];
  const after = points[index + 1];
  const minimumGap = before && after ? Math.min(0.001, (after.x - before.x) / 4) : 0;
  const point = {
    x:
      before && after
        ? Math.min(after.x - minimumGap, Math.max(before.x + minimumGap, target.x))
        : points[index]!.x,
    y: quantize(target.y),
  };
  return points.map((item, position) => (position === index ? point : item));
}

export function MewqGradeCurves({
  grade,
  disabled,
  onChange,
  onPreview,
}: {
  grade: MotionGrade;
  disabled: boolean;
  onChange: (grade: MotionGrade) => void;
  onPreview: (grade: MotionGrade | null) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [channel, setChannel] = useState<MotionCurveChannel>("l");
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState<readonly MotionCurvePoint[] | null>(null);
  const drag = useRef<{
    index: number;
    pointerId: number;
    points: readonly MotionCurvePoint[];
  } | null>(null);
  const enabled = grade.enabled?.curves !== false;
  const editable = !disabled && enabled;
  const points = pending ?? grade.curves?.[channel] ?? MOTION_CURVE_IDENTITY;
  const canAdd = editable && points.length < MOTION_CURVE_MAX_POINTS;
  const canRemove = editable && selected !== null && selected > 0 && selected < points.length - 1;
  const color = channels[channel].color;
  const label = m(channels[channel].label);

  function withPoints(next: readonly MotionCurvePoint[]) {
    return { ...grade, curves: { ...grade.curves, [channel]: next } };
  }

  function position(event: PointerEvent<SVGSVGElement>) {
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      event.currentTarget.getScreenCTM()?.inverse(),
    );
    return { x: quantize((at.x - left) / width), y: quantize(1 - (at.y - top) / height) };
  }

  function add(x: number, y: number) {
    const index = points.findIndex((point) => point.x > x);
    if (index < 1 || points[index - 1]!.x === x) return null;
    const next = [...points.slice(0, index), { x, y }, ...points.slice(index)];
    setSelected(index);
    return { index, next };
  }

  function addAtMidpoint() {
    const split = points
      .slice(0, -1)
      .reduce(
        (best, point, index) =>
          points[index + 1]!.x - point.x > points[best + 1]!.x - points[best]!.x ? index : best,
        0,
      );
    const x = quantize((points[split]!.x + points[split + 1]!.x) / 2);
    const added = add(x, quantize(sampleMotionCurve(points, x)));
    if (added) onChange(withPoints(added.next));
  }

  function remove(index: number) {
    setSelected(null);
    onChange(withPoints(points.filter((_, position) => position !== index)));
  }

  function finish(event: PointerEvent<SVGSVGElement>, commit: boolean) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setPending(null);
    onPreview(null);
    if (
      commit &&
      current.points !== grade.curves?.[channel] &&
      current.points !== MOTION_CURVE_IDENTITY
    )
      onChange(withPoints(current.points));
  }

  return (
    <section className="space-y-2 rounded-lg border border-border/70 bg-background/13 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          className="accent-mewq-accent"
          aria-label={gt("Enable curves")}
          checked={enabled}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              ...grade,
              enabled: { ...grade.enabled, curves: event.currentTarget.checked },
            })
          }
        />
        <h3 className="flex-1 text-xs font-semibold">
          <T>Curves</T>
        </h3>
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={gt("Reset selected curve")}
          disabled={disabled || !grade.curves?.[channel]}
          onClick={() => {
            setSelected(null);
            const curves = { ...grade.curves };
            delete curves[channel];
            onChange({ ...grade, curves });
          }}
        >
          <RotateCcwIcon />
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        {MOTION_CURVE_CHANNELS.map((item) => (
          <Button
            key={item}
            size="icon-xs"
            variant={item === channel ? "motion" : "outline"}
            aria-label={m(channels[item].label)}
            aria-pressed={item === channel}
            onClick={() => {
              setChannel(item);
              setSelected(null);
            }}
          >
            <span style={{ color: channels[item].color }}>{item.toUpperCase()}</span>
          </Button>
        ))}
        <div className="ml-auto flex gap-1">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Add curve point")}
            disabled={!canAdd}
            onClick={addAtMidpoint}
          >
            <PlusIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Remove curve point")}
            disabled={!canRemove}
            onClick={() => {
              if (selected !== null) remove(selected);
            }}
          >
            <MinusIcon />
          </Button>
        </div>
      </div>
      <svg
        role="group"
        aria-label={gt("Edit {channel}", { channel: label })}
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        className="block w-full touch-none rounded-md border border-border/50 bg-background text-muted-foreground aria-disabled:opacity-55"
        aria-disabled={!editable}
        onPointerDown={(event) => {
          if (!editable || event.button !== 0 || drag.current) return;
          const target = event.target as SVGElement;
          const index = target.hasAttribute("data-curve-point")
            ? Number(target.getAttribute("data-curve-point"))
            : -1;
          const at = position(event);
          const addition = index < 0 && canAdd ? add(at.x, at.y) : null;
          if (index < 0 && !addition) return;
          const next = addition?.next ?? points;
          const activeIndex = addition?.index ?? index;
          drag.current = { index: activeIndex, pointerId: event.pointerId, points: next };
          setSelected(activeIndex);
          event.currentTarget.setPointerCapture(event.pointerId);
          if (addition) {
            setPending(next);
            onPreview(withPoints(next));
          }
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (current?.pointerId !== event.pointerId) return;
          const next = movePoint(current.points, current.index, position(event));
          current.points = next;
          setPending(next);
          onPreview(withPoints(next));
        }}
        onPointerUp={(event) => finish(event, true)}
        onPointerCancel={(event) => finish(event, false)}
        onLostPointerCapture={(event) => finish(event, false)}
      >
        {ticks.map((tick) => (
          <path
            key={tick}
            d={`M${svgX(tick)} ${top}v${height} M${left} ${svgY(tick)}h${width}`}
            className="stroke-current opacity-20"
            fill="none"
            pointerEvents="none"
          />
        ))}
        <path
          d={`M${svgX(0)} ${svgY(0)}L${svgX(1)} ${svgY(1)}`}
          className="stroke-current opacity-40"
          strokeDasharray="3 3"
          pointerEvents="none"
        />
        <polyline
          points={points.map(({ x, y }) => `${svgX(x)},${svgY(y)}`).join(" ")}
          fill="none"
          stroke={color}
          strokeWidth="2"
          pointerEvents="none"
        />
        {points.map(({ x, y }, index) => (
          <circle
            // oxlint-disable-next-line react/no-array-index-key -- Keep a focused handle mounted while its coordinates change.
            key={index}
            role="button"
            tabIndex={editable ? 0 : -1}
            aria-label={gt("Curve point {point}, input {input}, output {output}", {
              point: index + 1,
              input: Math.round(100 * x),
              output: Math.round(100 * y),
            })}
            data-curve-point={index}
            cx={svgX(x)}
            cy={svgY(y)}
            r={selected === index ? 5 : 4}
            fill={color}
            strokeWidth="2"
            className="cursor-grab stroke-background focus:stroke-foreground"
            onFocus={() => setSelected(index)}
            onClick={() => setSelected(index)}
            onKeyDown={(event) => {
              if (!editable) return;
              const key = event.key;
              if (key === "Enter" || key === " ") {
                event.preventDefault();
                setSelected(index);
              }
              if (
                (key === "Delete" || key === "Backspace") &&
                index > 0 &&
                index < points.length - 1
              ) {
                event.preventDefault();
                remove(index);
              }
              if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
              event.preventDefault();
              const step = event.shiftKey ? 0.05 : 0.01;
              onChange(
                withPoints(
                  movePoint(points, index, {
                    x: quantize(
                      x + (key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0),
                    ),
                    y: y + (key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0),
                  }),
                ),
              );
            }}
          />
        ))}
      </svg>
      <div className="flex justify-between text-2xs text-muted-foreground">
        <span>
          <T>Shadows</T>
        </span>
        <span>
          <T>Highlights</T>
        </span>
      </div>
    </section>
  );
}
