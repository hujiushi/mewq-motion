import { T, useGT } from "gt-react";
import { useEffect, useRef } from "react";
import { MOTION_LUMA_LEVELS, type MotionGradeSignal } from "./motionGradeScopes";

const lumaTicks = [100, 75, 50, 25, 0] as const;
const channelLabels = ["R", "G", "B"] as const;
const channelColors = ["#ee676f", "#48ba82", "#659cff"] as const;

export function MewqGradeScopes({
  id,
  signal,
}: {
  readonly id: string;
  readonly signal: MotionGradeSignal | "unavailable" | null;
}) {
  const gt = useGT();
  const waveform = useRef<HTMLCanvasElement>(null);
  const measured = signal && signal !== "unavailable" ? signal : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints the measured signal into the canvas.
  useEffect(() => {
    const context = waveform.current?.getContext("2d");
    if (!context || !measured) return;
    const image = context.createImageData(measured.width, MOTION_LUMA_LEVELS);
    const maximum = Math.max(1, ...measured.waveform);
    for (const [index, hits] of measured.waveform.entries()) {
      if (hits === 0) continue;
      const offset = index * 4;
      image.data[offset] = 208;
      image.data[offset + 1] = 251;
      image.data[offset + 2] = 155;
      image.data[offset + 3] = Math.round(36 + 219 * Math.sqrt(hits / maximum));
    }
    context.putImageData(image, 0, 0);
  }, [measured]);
  const ceiling = measured
    ? Math.max(1, ...measured.rgb[0], ...measured.rgb[1], ...measured.rgb[2])
    : 1;
  return (
    <section
      id={id}
      aria-label={gt("Color scopes")}
      className="grid gap-3 border-t border-border bg-mewq-inspector p-2.5 @min-[22rem]:grid-cols-2"
    >
      {measured ? (
        <>
          <figure className="min-w-0 space-y-1.5" data-motion-luma-average={measured.average}>
            <figcaption className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs font-medium">
              <span>
                <T>Luma waveform</T>
              </span>
              <span className="font-mono text-2xs font-normal text-muted-foreground tabular-nums">
                {gt("Average {value}%", { value: measured.average })}
              </span>
            </figcaption>
            <div className="grid grid-cols-[2rem_1fr] gap-1">
              <div
                className="flex flex-col justify-between text-right font-mono text-2xs leading-none text-muted-foreground tabular-nums"
                aria-hidden
              >
                {lumaTicks.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div className="relative h-24 overflow-hidden rounded-sm border border-border bg-mewq-monitor [@media(max-height:640px)]:h-16">
                <div aria-hidden className="absolute inset-0 flex flex-col justify-evenly">
                  {lumaTicks.slice(1, -1).map((tick) => (
                    <div key={tick} className="border-t border-white/15" />
                  ))}
                </div>
                <canvas
                  ref={waveform}
                  aria-hidden
                  width={measured.width}
                  height={MOTION_LUMA_LEVELS}
                  className="relative size-full"
                />
              </div>
            </div>
          </figure>
          <figure className="min-w-0 space-y-1.5">
            <figcaption className="flex items-baseline justify-between gap-2 text-xs font-medium">
              <span>
                <T>RGB histogram</T>
              </span>
              <span className="flex gap-2 font-mono text-2xs" aria-hidden>
                {channelLabels.map((label, index) => (
                  <span key={label} style={{ color: channelColors[index] }}>
                    {label}
                  </span>
                ))}
              </span>
            </figcaption>
            <div className="h-24 overflow-hidden rounded-sm border border-border bg-mewq-monitor [@media(max-height:640px)]:h-16">
              <svg
                aria-hidden
                className="size-full"
                viewBox="0 0 255 100"
                preserveAspectRatio="none"
              >
                <path
                  d="M64 0v100M128 0v100M192 0v100M0 50h255"
                  stroke="currentColor"
                  vectorEffect="non-scaling-stroke"
                  className="text-white/15"
                />
                {measured.rgb.map((counts, index) => (
                  <polyline
                    key={channelLabels[index]}
                    data-motion-histogram={channelLabels[index]}
                    points={Array.from(
                      counts,
                      (count, value) => `${value},${Math.round(98 - (count * 96) / ceiling)}`,
                    ).join(" ")}
                    stroke={channelColors[index]}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            </div>
            <div
              className="flex justify-between px-px font-mono text-2xs leading-none text-muted-foreground"
              aria-hidden
            >
              <span>0</span>
              <span>128</span>
              <span>255</span>
            </div>
          </figure>
        </>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          {signal === "unavailable" ? (
            <T>Color scopes could not read the preview frame.</T>
          ) : (
            <T>Waiting for a preview frame.</T>
          )}
        </p>
      )}
    </section>
  );
}
