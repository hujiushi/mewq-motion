import { MOTION_MAX_ADJUSTMENTS, type MotionAdjustment } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { analyzeColors } from "./motionColorMatch";
import type { PlacedTimelineClip } from "./motionTimeline";

type Results = Awaited<ReturnType<typeof analyzeColors>>;
export function MewqColorMatch({
  shots,
  layers,
  disabled,
  urlFor,
  onApply,
}: {
  shots: PlacedTimelineClip[];
  layers: readonly MotionAdjustment[];
  disabled: boolean;
  urlFor: (shot: PlacedTimelineClip) => string | null | undefined;
  onApply: (items: Results) => void;
}) {
  const gt = useGT();
  const file = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ key: string; items: Results }>();
  const [index, setIndex] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release pending media requests when the shot selection closes.
  useEffect(() => () => task.current?.abort(), []);
  const available = MOTION_MAX_ADJUSTMENTS - layers.length;
  const blocked = disabled || busy || !shots.length || shots.some((shot) => !urlFor(shot));
  const current =
    preview && preview.key === JSON.stringify([shots, layers]) ? preview.items : undefined;
  const item = current?.[index];
  function reset() {
    task.current?.abort();
    setBusy(false);
    setPreview(undefined);
    setError("");
  }
  async function start(mode: "auto" | "match" | File) {
    if (blocked) return;
    reset();
    if (shots.length - (mode === "match" ? 1 : 0) > available) {
      setError(gt("Select fewer clips or remove a color track."));
      return;
    }
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    try {
      const items = await analyzeColors(
        shots.map((shot) => ({ ...shot, url: urlFor(shot)! })),
        layers,
        mode,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setIndex(0);
      setPreview({ key: JSON.stringify([shots, layers]), items });
    } catch {
      if (!controller.signal.aborted)
        setError(gt("Could not sample the image or video. Try another shot."));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="rounded-md border border-border p-2 text-xs">
      <summary className="cursor-pointer font-medium">{gt("Quick color match")}</summary>
      <div className="mt-2 grid gap-2">
        <p className="text-muted-foreground">
          {gt(
            "Samples the middle of each selected clip locally. Select two or more to match the first in timeline order.",
          )}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button
            size="micro"
            variant="outline"
            disabled={blocked}
            onClick={() => void start("auto")}
          >
            {gt("Auto color balance")}
          </Button>
          <Button
            size="micro"
            variant="outline"
            disabled={blocked}
            onClick={() => file.current?.click()}
          >
            {gt("Match image")}
          </Button>
          <input
            type="file"
            hidden
            ref={file}
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const image = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (image) void start(image);
            }}
          />
          <Button
            size="micro"
            variant="outline"
            disabled={blocked || shots.length < 2}
            onClick={() => void start("match")}
          >
            {gt("Match first clip")}
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {busy && <progress className="w-full" aria-label={gt("Quick color match")} />}
        {item && current && (
          <>
            <div className="grid grid-cols-2 gap-1">
              <figure>
                <img className="w-full rounded" src={item.before} alt="" />
                <figcaption>{gt("Before")}</figcaption>
              </figure>
              <figure>
                <img className="w-full rounded" src={item.after} alt="" />
                <figcaption>{gt("After")}</figcaption>
              </figure>
            </div>
            {current.length > 1 && (
              <Button
                variant="outline"
                size="micro"
                onClick={() => setIndex((index + 1) % current.length)}
              >
                {gt("Next clip")} · {index + 1}/{current.length}
              </Button>
            )}
            <Button
              variant="motion"
              size="xs"
              disabled={disabled || current.length > available}
              onClick={() => {
                onApply(current);
                reset();
              }}
            >
              {gt("Apply color tracks")} · {current.length}
            </Button>
          </>
        )}
        {(busy || preview) && (
          <Button variant="ghost" size="micro" onClick={reset}>
            {gt("Cancel")}
          </Button>
        )}
      </div>
    </details>
  );
}
