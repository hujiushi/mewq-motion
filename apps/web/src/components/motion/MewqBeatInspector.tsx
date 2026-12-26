import {
  analyzeMotionBeats,
  MOTION_BEAT_SAMPLE_RATE,
  type MotionBeats,
} from "@t3tools/shared/motionBeats";
import { T, useGT } from "gt-react";
import { AudioLinesIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";

export function MewqBeatInspector({
  file,
  duration,
}: {
  readonly file: File;
  readonly duration: number;
}) {
  const gt = useGT();
  const [state, setState] = useState<"idle" | "working" | "error" | MotionBeats>("idle");

  async function inspect() {
    setState("working");
    try {
      const decoder = new OfflineAudioContext(1, 1, MOTION_BEAT_SAMPLE_RATE);
      const decoded = await decoder.decodeAudioData(await file.arrayBuffer());
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
        decoded.getChannelData(channel),
      );
      setState(analyzeMotionBeats(channels, decoded.sampleRate));
    } catch {
      setState("error");
    }
  }

  return (
    <div className="space-y-2 border-t border-border/80 pt-2 text-xs" aria-live="polite">
      {typeof state === "string" ? (
        <>
          <Button
            size="compact"
            variant="outline"
            disabled={state === "working" || duration > 300}
            onClick={() => void inspect()}
          >
            <AudioLinesIcon />
            {state === "working" ? <T>Analyzing soundtrack…</T> : <T>Preview beat markers</T>}
          </Button>
          {state === "error" ? (
            <p role="alert" className="text-destructive">
              <T>Could not analyze this soundtrack in the preview.</T>
            </p>
          ) : null}
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="font-medium text-mewq-accent">
              {gt("{count} strong beats", { count: state.hits.length })}
            </span>
            <span className="text-muted-foreground">
              {gt("{count} soft beats", { count: state.soft.length })}
            </span>
          </div>
          {state.hits.length + state.soft.length > 0 && state.durationSeconds > 0 ? (
            <>
              <div
                aria-hidden
                className="relative h-5 overflow-hidden rounded-sm border border-border bg-background"
              >
                {state.soft.map((time) => (
                  <span
                    key={time}
                    className="absolute bottom-0 h-2/3 w-px bg-muted-foreground"
                    style={{ left: `${(100 * time) / state.durationSeconds}%` }}
                  />
                ))}
                {state.hits.map((time) => (
                  <span
                    key={time}
                    className="absolute inset-y-0 w-px bg-mewq-accent"
                    style={{ left: `${(100 * time) / state.durationSeconds}%` }}
                  />
                ))}
              </div>
              <details className="rounded border border-border px-2 py-1">
                <summary className="cursor-pointer">
                  <T>Beat times (seconds)</T>
                </summary>
                <div className="max-h-28 overflow-y-auto font-mono leading-relaxed tabular-nums">
                  <p className="wrap-anywhere text-mewq-accent">
                    {state.hits.map((time) => time.toFixed(3)).join(" · ")}
                  </p>
                  <p className="wrap-anywhere text-muted-foreground">
                    {state.soft.map((time) => time.toFixed(3)).join(" · ")}
                  </p>
                </div>
              </details>
            </>
          ) : (
            <p className="text-muted-foreground">
              <T>No clear transients found. Review the soundtrack manually.</T>
            </p>
          )}
        </>
      )}
    </div>
  );
}
