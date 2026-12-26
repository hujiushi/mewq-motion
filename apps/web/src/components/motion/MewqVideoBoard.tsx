import {
  type MotionTimelineCommand,
  type MotionTimelineResult,
  type MotionVideoTarget,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, FilmIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";

import { useAssetUrls } from "../../assets/assetUrls";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

type Board = Extract<MotionTimelineResult, { type: "videoBoard" }>;
type BoardAction = Extract<
  MotionTimelineCommand["action"],
  { type: "videoBoard" | "createVideo" | "createVideoVersion" | "setVideoMetadata" | "moveStorage" }
>;
type EditorMode = "create" | "edit" | "grade";

export function MewqVideoBoard({
  thread,
  cwd,
  current,
  mode,
  fallbackTitle,
  revision,
  beforeChange,
  onTarget,
}: {
  thread: ScopedThreadRef;
  cwd: string;
  current?: MotionVideoTarget | undefined;
  mode: EditorMode;
  fallbackTitle: string;
  revision: string | null;
  beforeChange: () => Promise<boolean>;
  onTarget: (target: MotionVideoTarget, mode: EditorMode) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const [board, setBoard] = useState<Board>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<"new" | "metadata" | "locate" | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [cover, setCover] = useState<string>();
  const video = board?.videos.find(({ id }) => id === (current?.videoId ?? "legacy"));
  const selected = video?.versions.find(
    ({ videoRevisionId }) => videoRevisionId === (current?.videoRevisionId ?? "initial"),
  );
  const versionNumber =
    selected && video ? video.versions.length - video.versions.indexOf(selected) : null;
  const targetTitle = selected?.title ?? fallbackTitle;
  const thumbnailRequests = (open ? (board?.videos ?? []) : []).flatMap(({ id, versions }) => {
    const path = (id === video?.id && selected ? selected : versions[0])?.thumbnailPath;
    return path ? [{ _tag: "media-file" as const, threadId: thread.threadId, path }] : [];
  });
  const thumbnails = useAssetUrls(thread.environmentId, thumbnailRequests);
  const urls = new Map(thumbnailRequests.map(({ path }, index) => [path, thumbnails[index]]));

  const load = useStableCallback(async (signal: AbortSignal) => {
    const result = await run(
      {
        environmentId: thread.environmentId,
        input: { cwd, threadId: thread.threadId, action: { type: "videoBoard" } },
      },
      { signal },
    );
    if (!signal.aborted && result._tag === "Success" && result.value.type === "videoBoard")
      setBoard(result.value);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Agent publications and edits update the server-side video list.
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Revision changes explicitly invalidate the board RPC.
  }, [load, revision]);

  async function act(action: BoardAction) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (!(await beforeChange())) {
        setNotice(gt("Save the current edit before switching videos."));
        return;
      }
      const result = await run({
        environmentId: thread.environmentId,
        input: { cwd, threadId: thread.threadId, ...current, action },
      });
      if (result._tag === "Failure") {
        setNotice(
          thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
            gt("Could not update the video board."),
        );
      } else if (result.value.type === "videoBoard") {
        setBoard(result.value);
        setEditing(null);
        if (result.value.selected && action.type !== "setVideoMetadata") {
          setOpen(false);
          onTarget(result.value.selected, "create");
        }
      } else if (action.type === "moveStorage") {
        setEditing(null);
        await load(new AbortController().signal);
        if (current) onTarget(current, "create");
      }
    } finally {
      setBusy(false);
    }
  }

  async function choose(item: MotionVideoTarget & { status: string }) {
    if (busy) return;
    if (item.videoId === selected?.videoId && item.videoRevisionId === selected.videoRevisionId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    const saved = await beforeChange();
    setBusy(false);
    if (!saved) {
      setNotice(gt("Save the current edit before switching videos."));
      return;
    }
    setNotice("");
    setOpen(false);
    onTarget(
      { videoId: item.videoId, videoRevisionId: item.videoRevisionId },
      item.status === "editing" ? mode : "create",
    );
  }

  return (
    <div className="min-w-0 flex-1 [-webkit-app-region:no-drag] [&>button]:max-w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button size="xs" variant="ghost-muted" />}
          aria-label={gt("Target video: {title}", { title: targetTitle })}
          title={targetTitle}
        >
          <FilmIcon />
          <span className="min-w-0 truncate font-semibold text-foreground">{targetTitle}</span>
          {versionNumber !== null ? (
            <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
              {gt("Version {number}", { number: versionNumber })}
            </span>
          ) : null}
          <ChevronDownIcon />
        </PopoverTrigger>
        <PopoverPopup
          align="start"
          width="lg"
          padding="compact"
          aria-label={gt("Conversation videos")}
        >
          <section className="space-y-3 py-1">
            <PopoverTitle>
              <T>Conversation videos</T>
            </PopoverTitle>
            <div className="flex flex-wrap items-center gap-2">
              {selected?.status === "unavailable" ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    setTitle("");
                    setEditing("locate");
                  }}
                >
                  <T>Locate work folder</T>
                </Button>
              ) : selected ? (
                <Button
                  disabled={busy}
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    setTitle(selected.title);
                    setSummary(selected.summary ?? "");
                    setCover(undefined);
                    setEditing("metadata");
                  }}
                >
                  <PencilIcon />
                  <T>Rename video</T>
                </Button>
              ) : null}
              {video ? (
                <Button
                  disabled={busy}
                  size="xs"
                  variant="outline"
                  onClick={() => void act({ type: "createVideoVersion", videoId: video.id })}
                >
                  <T>New video version</T>
                </Button>
              ) : null}
              <Button
                disabled={busy}
                size="xs"
                variant="motion"
                onClick={() => {
                  setOpen(false);
                  setTitle("");
                  setEditing("new");
                }}
              >
                <PlusIcon />
                <T>New video</T>
              </Button>
            </div>
            {board?.videos.length ? (
              <ul className="grid gap-1.5" aria-label={gt("Videos")}>
                {board.videos.map(({ id, title, versions }) => {
                  const latest = versions[0];
                  if (!latest) return null;
                  const active = id === video?.id;
                  const item = active && selected ? selected : latest;
                  const image = item.thumbnailPath ? urls.get(item.thumbnailPath) : undefined;
                  const cardTitle = active && selected ? selected.title : title;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
                          active
                            ? "border-mewq-accent bg-mewq-accent/10"
                            : "border-border bg-background hover:bg-muted",
                        )}
                        disabled={busy}
                        aria-pressed={active}
                        onClick={() => void choose(item)}
                      >
                        {image ? (
                          <img
                            src={image}
                            alt=""
                            className="h-8 w-12 shrink-0 rounded object-cover"
                          />
                        ) : (
                          <span className="grid h-8 w-12 shrink-0 place-items-center rounded bg-muted">
                            <FilmIcon aria-hidden className="size-4 text-muted-foreground" />
                          </span>
                        )}
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span className="truncate text-xs leading-4 font-medium">
                            {cardTitle}
                          </span>
                          <span className="truncate text-2xs leading-4 text-muted-foreground">
                            {item.status === "editing"
                              ? gt("Editing")
                              : item.status === "ready"
                                ? gt("Ready")
                                : item.status === "unavailable"
                                  ? gt("Unavailable")
                                  : gt("Draft")}
                            {item.frames !== undefined
                              ? ` · ${gt("{seconds} seconds", { seconds: Math.round((item.frames / 30) * 100) / 100 })}`
                              : ""}
                            {item.orientation
                              ? ` · ${item.orientation === "portrait" ? "9:16" : "16:9"}`
                              : ""}
                          </span>
                        </span>
                        <span
                          className="text-2xs tabular-nums"
                          aria-label={gt("{count} versions", { count: versions.length })}
                        >
                          {versions.length}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {video && video.versions.length > 1 ? (
              <div
                className="flex gap-1 overflow-x-auto"
                role="group"
                aria-label={gt("Video versions")}
              >
                {[...video.versions].reverse().map((version, index) => (
                  <Button
                    key={version.videoRevisionId}
                    size="xs"
                    variant={
                      version.videoRevisionId === selected?.videoRevisionId ? "motion" : "outline"
                    }
                    aria-pressed={version.videoRevisionId === selected?.videoRevisionId}
                    disabled={busy}
                    onClick={() => void choose(version)}
                  >
                    {gt("Version {number}", { number: index + 1 })}
                  </Button>
                ))}
              </div>
            ) : null}
            {notice && !editing ? (
              <p role="alert" className="text-xs text-destructive">
                {notice}
              </p>
            ) : null}
          </section>
        </PopoverPopup>
      </Popover>
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setEditing(null);
        }}
      >
        <DialogPopup className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editing === "metadata"
                ? gt("Rename video")
                : editing === "locate"
                  ? gt("Locate work folder")
                  : gt("New video")}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = title.trim();
              if (trimmed)
                void act(
                  editing === "metadata"
                    ? { type: "setVideoMetadata", title: trimmed, summary, ...(cover && { cover }) }
                    : editing === "locate"
                      ? { type: "moveStorage", directory: trimmed }
                      : { type: "createVideo", title: trimmed },
                );
            }}
          >
            <DialogPanel>
              <label className="grid gap-1 text-xs">
                {editing === "locate" ? <T>Work folder path</T> : <T>Video title</T>}
                <Input
                  value={title}
                  maxLength={editing === "locate" ? 2048 : 180}
                  onChange={(event) => setTitle(event.currentTarget.value)}
                />
              </label>
              {editing === "metadata" ? (
                <label className="grid gap-1 text-xs">
                  <T>Description</T>
                  <Input
                    value={summary}
                    maxLength={3000}
                    onChange={(event) => setSummary(event.currentTarget.value)}
                  />
                </label>
              ) : null}
              {editing === "metadata" ? (
                <label className="grid gap-1 text-xs">
                  <T>Upload cover</T>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (!file) return;
                      if (file.size > 1_100_000) {
                        setNotice(gt("Choose a cover image smaller than 1 MB."));
                        return;
                      }
                      setNotice("");
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === "string") setCover(reader.result);
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              ) : null}
              {notice ? (
                <p role="alert" className="text-xs text-destructive">
                  {notice}
                </p>
              ) : null}
            </DialogPanel>
            <DialogFooter>
              <Button type="submit" variant="motion" disabled={busy || !title.trim()}>
                {editing === "new" ? <T>Create video</T> : <T>Save</T>}
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
