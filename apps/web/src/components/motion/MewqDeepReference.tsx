import type { MotionDeepResult } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { FolderOpenIcon, PlayIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { MewqReferenceLook } from "./MewqLookControls";
import { shot } from "./motionReference";

type Analysis = Exclude<typeof MotionDeepResult.Type, string>;
type DeepState = { analysis: Analysis; share: boolean };

export function useDeepReference(initial?: { enabled: boolean; analysis?: Analysis | undefined }) {
  const [enabled, setEnabled] = useState(initial?.enabled ?? false);
  const [value, setValue] = useState<DeepState | null>(() =>
    initial?.analysis ? { analysis: initial.analysis, share: false } : null,
  );
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<Extract<typeof MotionDeepResult.Type, string> | "open" | null>(
    null,
  );
  const task = useRef<AbortController | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stop this editor's desktop analysis on unmount.
  useEffect(() => () => task.current?.abort(), []);

  function reset() {
    task.current?.abort();
    task.current = null;
    setProgress(null);
    setError(null);
    setValue(null);
  }
  async function start(source: File, options: { audio: boolean; ocr: boolean; render: boolean }) {
    const bridge = window.desktopBridge;
    if (!bridge?.motionDeep || task.current) return;
    reset();
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    signal.addEventListener("abort", () => void bridge.motionDeepCancel?.().catch(() => {}), {
      once: true,
    });
    setProgress(0);
    const result = await bridge
      .motionDeep(source, options, (percent) => {
        if (!signal.aborted) setProgress(percent);
      })
      .catch(() => "failed" as const);
    if (signal.aborted) return;
    task.current = null;
    setProgress(null);
    if (typeof result === "string") {
      if (result !== "cancelled") setError(result);
      return;
    }
    setValue({ analysis: result, share: false });
  }
  return {
    enabled,
    progress,
    error,
    value,
    start,
    reset,
    select(next: boolean) {
      if (next === enabled) return;
      reset();
      setEnabled(next);
    },
    share(share: boolean) {
      if (value) setValue({ ...value, share });
    },
    open(preview: boolean) {
      if (!value) return;
      setError(null);
      void window.desktopBridge
        ?.motionDeepOpen?.(value.analysis.project, preview)
        .catch(() => setError("open"));
    },
  };
}

function DeepStyle({ analysis, portrait }: { analysis: Analysis; portrait: () => boolean }) {
  const [thumbnail, setThumbnail] = useState<string>();
  const rows = analysis.shots.map(({ start, end }, index) => {
    const row = shot(start, end);
    return index === 0 && thumbnail ? { ...row, thumbnail } : row;
  });
  return (
    <>
      {analysis.images[0] && (
        <img
          hidden
          alt=""
          src={"data:image/jpeg;base64," + analysis.images[0]}
          onLoad={(event) => {
            const sheet = event.currentTarget;
            const canvas = document.createElement("canvas");
            const scale = Math.min(1, 300 / Math.max(sheet.naturalWidth, sheet.naturalHeight));
            canvas.width = Math.max(1, Math.round(sheet.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(sheet.naturalHeight * scale));
            canvas.getContext("2d")?.drawImage(sheet, 0, 0, canvas.width, canvas.height);
            setThumbnail(canvas.toDataURL("image/jpeg", 0.75));
          }}
        />
      )}
      <MewqReferenceLook rows={rows} portrait={portrait} />
    </>
  );
}

export function MewqDeepReference({
  deep,
  source,
  portrait,
}: {
  deep: ReturnType<typeof useDeepReference>;
  source: File;
  portrait: () => boolean;
}) {
  const gt = useGT();
  const [options, setOptions] = useState({ audio: false, ocr: false, render: false });
  const analysis = deep.value?.analysis;
  const busy = deep.progress !== null;
  const fields = [
    ["audio", gt("Audio separation and transcription")],
    ["ocr", gt("Read on-screen text")],
    ["render", gt("Rebuild a code preview")],
  ] as const;
  const warnings = new Map([
    ["no-code-scenes", gt("No scenes suitable for code reconstruction were found.")],
    ["ocr-unavailable", gt("Text recognition unavailable.")],
    ["asr-unavailable", gt("Transcription unavailable.")],
    ["stems-unavailable", gt("Audio separation unavailable.")],
    ["effects-unavailable", gt("No separate sound effects track. Check the original mix.")],
    ["render-failed", gt("Preview rendering failed.")],
    ["low-match", gt("Check the preview against the original. The layout match is low.")],
  ]);
  return (
    <div className="grid gap-3 rounded-lg bg-mewq-accent/5 p-3 text-xs">
      {analysis ? (
        <>
          <p role="status" className="font-medium tabular-nums">
            {gt("{seconds}s · {shots} shots · {beats} beats", {
              seconds: analysis.duration.toFixed(2),
              shots: analysis.shots.length,
              beats: analysis.beats?.length ?? 0,
            })}
            {analysis.score !== undefined &&
              " · " + gt("Layout match {score}/1", { score: analysis.score.toFixed(2) })}
          </p>
          {analysis.warnings.length > 0 && (
            <p className="break-words text-muted-foreground">
              {analysis.warnings.map((warning) => warnings.get(warning) ?? warning).join(" · ")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {analysis.preview && (
              <Button variant="motion" size="sm" onClick={() => deep.open(true)}>
                <PlayIcon />
                {gt("Play preview")}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => deep.open(false)}>
              <FolderOpenIcon />
              {gt("Open project folder")}
            </Button>
            <DeepStyle analysis={analysis} portrait={portrait} />
            <Button variant="ghost" size="sm" onClick={deep.reset}>
              {gt("Analyze again")}
            </Button>
          </div>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="accent-mewq-accent"
              checked={deep.value?.share ?? false}
              onChange={(event) => deep.share(event.target.checked)}
            />
            {gt(
              "Share the local project path with the selected model and let the local Agent access the project and original video.",
            )}
          </label>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            {gt(
              "Analyze timing and save a project on this device. Optional tools may take longer.",
            )}
          </p>
          <fieldset disabled={busy} className="flex flex-wrap gap-x-4 gap-y-2">
            {fields.map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  className="accent-mewq-accent"
                  checked={options[key]}
                  onChange={(event) => setOptions({ ...options, [key]: event.target.checked })}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {busy ? (
            <div className="flex items-center gap-3 tabular-nums" role="status">
              <progress
                className="h-2 min-w-0 flex-1 accent-mewq-accent"
                aria-label={gt("Detailed analysis")}
                max={100}
                value={deep.progress ?? 0}
              />
              {deep.progress}%
              <Button size="sm" variant="outline" onClick={deep.reset}>
                {gt("Cancel")}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void deep.start(source, options)}>
              {gt("Start detailed analysis")}
            </Button>
          )}
        </>
      )}
      {deep.error && (
        <p role="alert" className="text-destructive">
          {deep.error === "missing"
            ? gt("Install rea-video or use local shot selection.")
            : deep.error === "busy"
              ? gt("Another analysis is running.")
              : deep.error === "open"
                ? gt("Could not open the project.")
                : gt("Detailed analysis failed. Retry or switch to quick mode.")}
        </p>
      )}
    </div>
  );
}
