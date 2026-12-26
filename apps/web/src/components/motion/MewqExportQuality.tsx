import {
  MOTION_FPS,
  type MotionExportJob,
  type MotionExportQualityIssue,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { useAssetUrlState } from "../../assets/assetUrls";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { Button } from "../ui/button";
import { motionClock } from "./motionTimeline";

type CompletedExport = Extract<MotionExportJob, { status: "completed" }>;
const issueId = (issue: MotionExportQualityIssue) =>
  JSON.stringify([issue.kind, issue.start, issue.end]);

export function MewqExportQuality({
  completed,
  threadRef,
}: {
  readonly completed: CompletedExport;
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState<MotionExportQualityIssue | null>(null);
  const key = `mewq:export-reviewed:${JSON.stringify([threadRef.environmentId, threadRef.threadId, completed.relativePath])}`;
  const [intentional, setIntentional] = useState<ReadonlySet<string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      return new Set(
        Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [],
      );
    } catch {
      return new Set();
    }
  });
  const url = useAssetUrlState(
    threadRef.environmentId,
    selected
      ? {
          _tag: "media-file",
          threadId: threadRef.threadId,
          path: completed.relativePath,
        }
      : null,
  );
  const quality = completed.quality;
  if (!quality) return null;
  const labels = {
    black: gt("Black screen"),
    freeze: gt("Still frame"),
    silence: gt("Silence"),
  };
  const time = (seconds: number) => motionClock(seconds * MOTION_FPS);
  return (
    <section
      aria-label={gt("Export quality check")}
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h3 className="text-sm font-semibold">
        <T>Export quality check</T>
      </h3>
      {quality.status === "unavailable" ? (
        <p className="text-xs text-muted-foreground">
          <T>Quality checks could not run. The exported MP4 is ready.</T>
        </p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {quality.integratedLufs !== undefined ? (
              gt("Integrated loudness {value} LUFS", { value: quality.integratedLufs })
            ) : quality.audio ? null : (
              <T>No audio track in this export.</T>
            )}
          </p>
          {quality.issues.length === 0 ? (
            <p className="flex items-center gap-2 text-sm">
              <CheckIcon aria-hidden className="size-4 text-mewq-accent" />
              <T>No flagged ranges</T>
            </p>
          ) : (
            <ul className="space-y-2">
              {quality.issues.map((issue) => {
                const id = issueId(issue);
                const reviewed = intentional.has(id);
                return (
                  <li
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-border p-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium">{labels[issue.kind]}</span>
                      <Button
                        size="xs"
                        variant={selected && issueId(selected) === id ? "motion" : "outline"}
                        onClick={() => setSelected(issue)}
                        aria-label={gt("Preview {issue} at {time}", {
                          issue: labels[issue.kind],
                          time: time(issue.start),
                        })}
                      >
                        <PlayIcon />
                        <span className="font-mono tabular-nums">
                          {time(issue.start)}–{time(issue.end)}
                        </span>
                      </Button>
                    </div>
                    <Button
                      size="xs"
                      variant={reviewed ? "outline" : "ghost-muted"}
                      aria-pressed={reviewed}
                      onClick={() => {
                        const next = new Set(intentional);
                        if (reviewed) next.delete(id);
                        else next.add(id);
                        setIntentional(next);
                        try {
                          localStorage.setItem(key, JSON.stringify([...next]));
                        } catch {
                          /* Keep the mark for this open report. */
                        }
                      }}
                    >
                      {reviewed ? (
                        <>
                          <CheckIcon />
                          <T>Intentional</T>
                        </>
                      ) : (
                        <T>Mark as intentional</T>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {quality.more ? (
            <p className="text-xs text-muted-foreground">
              {gt("{count} more flagged ranges in this export.", { count: quality.more })}
            </p>
          ) : null}
          {selected ? (
            <MediaVideoPlayer
              key={issueId(selected)}
              src={url._tag === "Success" ? url.url : null}
              sourceFailed={url._tag === "Failure"}
              label={gt("Export preview at {time}", { time: time(selected.start) })}
              initialTime={selected.start}
              preload="metadata"
              showPlayButton
              className="w-full overflow-hidden rounded-md bg-black"
              videoClassName="max-h-56"
            />
          ) : null}
        </>
      )}
    </section>
  );
}
