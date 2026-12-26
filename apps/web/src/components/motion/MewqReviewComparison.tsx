import { MOTION_FPS } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon, MoveHorizontalIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../ui/button";
import { motionClock } from "./motionTimeline";

function lastFrame(video: HTMLVideoElement, expectedFrames: number) {
  return Number.isFinite(video.duration) && video.duration > 0
    ? Math.max(0, Math.min(expectedFrames, Math.ceil(video.duration * MOTION_FPS - 0.001)) - 1)
    : expectedFrames - 1;
}

export function MewqReviewComparison({
  title,
  originalUrl,
  replacementUrl,
  expectedFrames,
  time,
  onTime,
}: {
  readonly title: string;
  readonly originalUrl: string;
  readonly replacementUrl: string;
  readonly expectedFrames: number;
  readonly time: number;
  readonly onTime: (seconds: number) => void;
}) {
  const gt = useGT();
  const original = useRef<HTMLVideoElement>(null);
  const replacement = useRef<HTMLVideoElement>(null);
  const [divider, setDivider] = useState(50);
  const [media, setMedia] = useState<{ end: number; ratio: number }>();
  const [failed, setFailed] = useState(false);
  const end = media?.end ?? expectedFrames - 1;
  const frame = Math.max(0, Math.min(end, Math.round(time * MOTION_FPS)));

  function seek(nextFrame: number) {
    const seconds = nextFrame / MOTION_FPS;
    for (const video of [original.current, replacement.current]) {
      if (video && video.readyState > 0) video.currentTime = seconds;
    }
    onTime(seconds);
  }

  function readMetadata() {
    const left = original.current;
    const right = replacement.current;
    if (!left?.videoWidth || !right?.videoWidth) return;
    const limit = Math.min(lastFrame(left, expectedFrames), lastFrame(right, expectedFrames));
    setMedia({ end: limit, ratio: left.videoWidth / left.videoHeight });
    seek(Math.min(frame, limit));
  }

  return (
    <div
      role="group"
      aria-label={gt("{title} · Same-frame comparison", { title })}
      className="space-y-2"
    >
      <div className="flex justify-between gap-2 text-xs font-medium">
        <span>{gt("Original")}</span>
        <span className="text-mewq-accent">{gt("Replacement")}</span>
      </div>
      <div className="grid place-items-center overflow-hidden rounded-lg bg-mewq-monitor">
        <div
          className="relative overflow-hidden focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring"
          style={{
            aspectRatio: media?.ratio ?? 16 / 9,
            width: `min(100%, calc(min(48dvh, 18rem) * ${media?.ratio ?? 16 / 9}))`,
          }}
        >
          <video
            ref={original}
            src={originalUrl}
            aria-label={gt("Original")}
            muted
            playsInline
            preload="auto"
            className="absolute inset-0 size-full object-contain"
            onLoadedMetadata={readMetadata}
            onError={() => setFailed(true)}
          />
          <video
            ref={replacement}
            src={replacementUrl}
            aria-label={gt("Replacement")}
            muted
            playsInline
            preload="auto"
            className="absolute inset-0 size-full bg-mewq-monitor object-contain"
            style={{ clipPath: `inset(0 0 0 ${divider}%)` }}
            onLoadedMetadata={readMetadata}
            onError={() => setFailed(true)}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-px bg-white"
            style={{ left: `${divider}%` }}
          >
            <div className="absolute top-1/2 left-1/2 grid size-6 -translate-1/2 place-items-center rounded-full border border-white bg-mewq-monitor text-white">
              <MoveHorizontalIcon className="size-3.5" />
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={divider}
            aria-label={gt("Comparison divider")}
            disabled={failed || !media}
            className="absolute inset-0 size-full cursor-ew-resize opacity-0"
            onChange={(event) => setDivider(event.currentTarget.valueAsNumber)}
          />
          {failed ? (
            <p
              role="status"
              className="absolute inset-0 grid place-items-center bg-mewq-monitor p-3 text-center text-xs text-white"
            >
              {gt("A comparison video could not be loaded.")}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={gt("Previous frame")}
          disabled={failed || !media || frame <= 0}
          onClick={() => seek(frame - 1)}
        >
          <ChevronLeftIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={gt("Next frame")}
          disabled={failed || !media || frame >= end}
          onClick={() => seek(frame + 1)}
        >
          <ChevronRightIcon />
        </Button>
        <input
          type="range"
          min={0}
          max={end}
          value={frame}
          aria-label={gt("Comparison frame")}
          aria-valuetext={motionClock(frame)}
          disabled={failed || !media || end === 0}
          className="min-w-0 flex-1 accent-mewq-accent"
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
        />
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {motionClock(frame)}
        </span>
      </div>
    </div>
  );
}
