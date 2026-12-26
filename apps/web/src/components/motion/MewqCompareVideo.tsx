import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { Columns2Icon, FolderOpenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAssetUrls } from "../../assets/assetUrls";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { readReferenceDraft } from "./motionReferenceDraft";

interface CompareProps {
  threadRef: ScopedThreadRef;
  masterPath: string;
  draftKey: string | null;
  projectKey: string | null;
  inactive: boolean;
  onOpen: () => void;
}

export function MewqCompareVideo(props: CompareProps) {
  const [open, setOpen] = useState(false);
  if (props.inactive && open) setOpen(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) props.onOpen();
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button size="xs" variant="outline" />}>
        <Columns2Icon />
        <T>Compare videos</T>
      </DialogTrigger>
      <DialogPopup className="max-w-6xl">
        <DialogHeader>
          <DialogTitle>
            <T>Compare videos</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>{open ? <Comparison key={props.masterPath} {...props} /> : null}</DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function Comparison({ threadRef, masterPath, draftKey, projectKey }: CompareProps) {
  const [url] = useAssetUrls(threadRef.environmentId, [
    {
      _tag: "media-file",
      threadId: threadRef.threadId,
      path: masterPath,
    },
  ]);
  const [file, setFile] = useState<File>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read local media only while the comparison dialog is mounted.
  useEffect(() => {
    let disposed = false;
    async function restore() {
      for (const key of new Set([draftKey, projectKey])) {
        if (!key || disposed) continue;
        const draft = await readReferenceDraft(key).catch(() => undefined);
        if (!disposed && draft && !draft.source.name.toLowerCase().endsWith(".md")) {
          setFile((chosen) => chosen ?? draft.source);
          return;
        }
      }
    }
    void restore();
    return () => {
      disposed = true;
    };
  }, [draftKey, projectKey]);
  return <ComparisonPlayers file={file} url={url} onFile={setFile} />;
}

export function ComparisonPlayers({
  file,
  url,
  onFile,
}: {
  file: File | undefined;
  url: string | null | undefined;
  onFile: (file: File) => void;
}) {
  const gt = useGT();
  const reference = useRef<HTMLVideoElement>(null);
  const output = useRef<HTMLVideoElement>(null);
  const [linked, setLinked] = useState(true);
  const [failed, setFailed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Each file owns a temporary playback URL for this dialog only.
  useEffect(() => {
    const video = reference.current;
    if (!video || !file) return;
    const src = URL.createObjectURL(file);
    video.src = src;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(src);
    };
  }, [file]);
  function sync(force = false) {
    const left = reference.current;
    const right = output.current;
    if (!left || !right || !linked || !Number.isFinite(left.duration)) return;
    const time = Math.min(right.currentTime, left.duration);
    if (force || Math.abs(left.currentTime - time) > 0.25) left.currentTime = time;
    left.playbackRate = right.playbackRate;
    if (right.paused || time >= left.duration) left.pause();
    else if (left.paused) void left.play().catch(() => setLinked(false));
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="min-w-0 space-y-2">
          <h3 className="truncate text-sm font-medium">
            {gt("Reference video")}
            {file ? " · " + file.name : ""}
          </h3>
          <div className="grid aspect-video place-items-center overflow-hidden rounded-lg bg-mewq-monitor">
            {file ? (
              <video
                ref={reference}
                muted
                playsInline
                controls={!linked}
                className="size-full object-contain"
                onLoadedMetadata={() => sync(true)}
                onError={() => setFailed(true)}
              />
            ) : (
              <FolderOpenIcon className="size-7 text-white/70" />
            )}
          </div>
        </section>
        <section className="min-w-0 space-y-2">
          <h3 className="text-sm font-medium">
            <T>Full video</T>
          </h3>
          <div className="grid aspect-video overflow-hidden rounded-lg bg-mewq-monitor">
            <video
              ref={output}
              src={url ?? undefined}
              controls
              playsInline
              preload="metadata"
              className="size-full object-contain"
              onPlay={() => sync(true)}
              onPause={() => {
                if (linked) reference.current?.pause();
              }}
              onSeeked={() => sync(true)}
              onTimeUpdate={() => sync()}
              onRateChange={() => sync()}
              onError={() => setFailed(true)}
            />
          </div>
        </section>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {gt("Could not play this video.")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
          <FolderOpenIcon className="size-4" />
          {gt("Choose a local reference")}
          <input
            className="sr-only"
            type="file"
            accept="video/*"
            onChange={(event) => {
              const next = event.target.files?.[0];
              if (next) {
                output.current?.pause();
                setFailed(false);
                onFile(next);
              }
              event.target.value = "";
            }}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-mewq-accent"
            checked={linked}
            onChange={(event) => {
              output.current?.pause();
              reference.current?.pause();
              setLinked(event.target.checked);
              if (event.target.checked && reference.current && output.current) {
                reference.current.muted = true;
                reference.current.currentTime = output.current.currentTime;
              }
            }}
          />
          {gt("Sync playback to the finished video")}
        </label>
      </div>
    </div>
  );
}
