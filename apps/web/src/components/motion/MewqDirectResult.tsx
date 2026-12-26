import { useGT } from "gt-react";
import { DownloadIcon, FilmIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import type { DirectVideo } from "./motionDirectPlan";
import type { RenderStage } from "./motionDirectRenderer";

type DirectResult =
  | { state: "rendering"; percent: number }
  | { state: "ready"; url: string; filename: string; poster: string }
  | { state: "failed"; error: string };

export function useDirectMovie() {
  const gt = useGT();
  const [result, setResult] = useState<DirectResult>();
  const job = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release the encoder and the downloadable blob on navigation.
  useEffect(() => () => job.current?.abort(), []);

  function reset() {
    job.current?.abort();
    job.current = null;
    setResult(undefined);
  }

  async function generate(spec: DirectVideo) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setResult({ state: "rendering", percent: 0 });
    const current: { stage: RenderStage; name: string } = { stage: "encoder", name: "" };
    try {
      const { renderDirectVideo } = await import("./motionDirectRenderer");
      signal.throwIfAborted();
      const { blob, poster } = await renderDirectVideo(
        spec,
        signal,
        (percent) => {
          if (!signal.aborted) setResult({ state: "rendering", percent });
        },
        (stage, name) => {
          current.stage = stage;
          current.name = name ?? "";
        },
      );
      if (signal.aborted) return;
      const base =
        spec.title
          .replace(/[\\/:*?"<>|]/g, " ")
          .trim()
          .slice(0, 55) || "MewQ";
      const filename = base + "-" + spec.style + (blob.type === "video/mp4" ? ".mp4" : ".webm");
      const url = URL.createObjectURL(blob);
      signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
      setResult({ state: "ready", url, filename, poster });
    } catch {
      if (signal.aborted) return;
      const error =
        current.stage === "encoder"
          ? gt("Video encoding is unavailable. Try the desktop app or an up-to-date browser.")
          : current.stage === "music"
            ? gt("Could not read the music. Try the built-in track or a song under five minutes.")
            : current.stage === "footage"
              ? gt("Could not read {name}. Try another photo or video.", { name: current.name })
              : gt("Could not finish the video. Try a shorter track or fewer clips.");
      setResult({ state: "failed", error });
    }
  }
  return { result, reset, generate };
}

export function MewqDirectResult({
  result,
  onEdit,
  onClose,
}: {
  result: DirectResult;
  onEdit: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {result.state === "ready" ? gt("Preview and export") : gt("Local render")}
          </DialogTitle>
          {result.state === "ready" && (
            <DialogDescription>
              {gt("Download the video before closing this preview.")}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogPanel>
          {result.state === "ready" ? (
            <video
              controls
              playsInline
              className="max-h-[58dvh] w-full rounded-lg bg-black"
              src={result.url}
              poster={result.poster}
              aria-label={gt("Video preview")}
            />
          ) : result.state === "failed" ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {result.error}
            </p>
          ) : (
            <div className="space-y-4 py-5">
              <p role="status" className="flex items-center gap-2 text-sm font-medium tabular-nums">
                <FilmIcon className="size-5 text-mewq-accent" />
                {result.percent
                  ? gt("Rendering video… {percent}%", { percent: result.percent })
                  : gt("Preparing media…")}
              </p>
              <progress
                max={100}
                value={result.percent}
                className="block h-2 w-full accent-mewq-accent"
              />
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onEdit}>
            {result.state === "rendering" ? gt("Cancel") : gt("Back to editing")}
          </Button>
          {result.state === "ready" && (
            <Button variant="motion" render={<a href={result.url} download={result.filename} />}>
              <DownloadIcon />
              {gt("Download video")}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
