import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ClapperboardIcon, ScissorsIcon, SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAssetUrlState } from "../../assets/assetUrls";
import { isElectron } from "../../env";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { saveMotionVideoSelection } from "./motionVideoSelection";

import { useVideoLibrary, type VideoLibraryItem as Item } from "./useVideoLibrary";

export function RecentCreations() {
  const { videos, failed, pending, incomplete } = useVideoLibrary();
  return (
    <>
      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          <T>Loading videos…</T>
        </p>
      ) : null}
      {incomplete ? (
        <p role="status">
          <T>Some videos are still unindexed. Load more in the video library.</T>
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-muted-foreground">
          <T>Some video libraries could not be loaded.</T>
        </p>
      ) : null}
      {videos.length ? (
        <div
          className={
            videos.length === 3
              ? "grid grid-cols-2 gap-4 @2xl:grid-cols-3"
              : "grid grid-cols-2 gap-4 @3xl:grid-cols-4"
          }
        >
          {videos.slice(0, 4).map((item, index) => (
            <LibraryCard
              key={JSON.stringify([item.environmentId, item.threadId, item.video.id])}
              item={item}
              compact
              coverIndex={index}
            />
          ))}
        </div>
      ) : !failed && !pending && !incomplete ? (
        <p className="text-sm text-muted-foreground">
          <T>Your recent videos will appear here.</T>
        </p>
      ) : null}
    </>
  );
}

export function MewqVideoLibrary() {
  const gt = useGT();
  const { videos, load, pending, failed, incomplete, hasMore } = useVideoLibrary();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");

  const needle = query.trim().toLocaleLowerCase();
  const filtered = videos.filter(({ conversation, video }) => {
    const current = video.versions[0];
    return (
      current &&
      (!status || current.status === status) &&
      [video.title, conversation, current.template].some((value) =>
        value?.toLocaleLowerCase().includes(needle),
      )
    );
  });

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <span className="text-sm font-medium">
          <T>My videos</T>
        </span>
      </WorkspacePageHeader>
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto border-t border-border">
        <div className="mx-auto max-w-6xl space-y-5 p-6">
          <h1 className="text-2xl font-semibold tracking-tight">
            <T>My videos</T>
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
            <div className="w-full max-w-sm">
              <Input
                placeholder={gt("Search videos, conversations, or templates")}
                aria-label={gt("Search videos")}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </div>
            <select
              className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
              aria-label={gt("Video status")}
              value={status}
              onChange={(event) => setStatus(event.currentTarget.value)}
            >
              <option value="">{gt("All statuses")}</option>
              <option value="draft">{gt("Draft")}</option>
              <option value="ready">{gt("Ready")}</option>
              <option value="editing">{gt("Editing")}</option>
              <option value="unavailable">{gt("Unavailable")}</option>
            </select>
          </div>
          {failed ? (
            <p role="alert" className="text-sm text-muted-foreground">
              <T>Some video libraries could not be loaded.</T>
            </p>
          ) : null}
          {filtered.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((item) => (
                <LibraryCard
                  key={JSON.stringify([item.environmentId, item.threadId, item.video.id])}
                  item={item}
                />
              ))}
            </div>
          ) : !pending && !failed && !incomplete ? (
            <p className="text-sm text-muted-foreground">
              <T>No videos match this view.</T>
            </p>
          ) : null}
          {pending ? (
            <p role="status" className="text-sm text-muted-foreground">
              <T>Loading videos…</T>
            </p>
          ) : null}
          {incomplete ? (
            <p role="status">
              <T>Some videos are still unindexed. Load more in the video library.</T>
            </p>
          ) : null}
          {hasMore ? (
            <Button variant="outline" onClick={load}>
              <T>Load more</T>
            </Button>
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}

function LibraryCard({
  item,
  compact,
  coverIndex,
}: {
  item: Item;
  compact?: boolean;
  coverIndex?: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { threadId, environmentId } = item;
  const latest = item.video.versions[0]!;
  const seconds = Math.round((latest.frames ?? 0) / 30);
  const statusLabel = {
    editing: gt("Editing"),
    ready: gt("Ready"),
    unavailable: gt("Unavailable"),
    draft: gt("Draft"),
  }[latest.status];
  const open = (mode: "create" | "edit" | "grade") => {
    saveMotionVideoSelection({ environmentId, threadId }, latest, mode);
    void navigate({ to: "/$environmentId/$threadId", params: { environmentId, threadId } });
  };
  const thumbnail = (
    <div className="relative aspect-video overflow-hidden bg-mewq-monitor">
      <TitleCover
        title={latest.title}
        paletteIndex={coverIndex ?? latest.title.charCodeAt(0) + latest.title.length}
      />
      {latest.status !== "unavailable" && (latest.thumbnailPath || latest.masterPath) ? (
        <MediaCover
          key={JSON.stringify([
            latest.videoRevisionId,
            latest.updatedAt,
            latest.thumbnailPath,
            latest.masterPath,
          ])}
          item={item}
        />
      ) : null}
      <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-1 text-xs font-medium text-white">
        <span className="truncate rounded bg-black/75 px-1.5 py-0.5">{statusLabel}</span>
        {seconds > 0 ? (
          <span className="shrink-0 rounded bg-black/75 px-1.5 py-0.5 tabular-nums">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </span>
        ) : null}
      </div>
    </div>
  );
  const editing = latest.status === "editing";
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => open(editing ? "edit" : "create")}
        className="group min-w-0 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="relative overflow-hidden rounded-lg border border-border group-hover:border-mewq-accent">
          {thumbnail}
        </div>
        <span className="mt-2 flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{latest.title}</span>
          {editing ? (
            <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-mewq-accent">
              <ScissorsIcon className="size-3.5" />
              <T>Edit video</T>
            </span>
          ) : null}
        </span>
      </button>
    );
  }
  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      {thumbnail}
      <div className="space-y-2 p-3">
        <h2 className="truncate font-medium">{latest.title}</h2>
        <p className="truncate text-xs text-muted-foreground">
          {item.conversation} ·{" "}
          {gt("{count} versions", { count: item.versionCount ?? item.video.versions.length })}
        </p>
        {latest.summary ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{latest.summary}</p>
        ) : null}
        {latest.status === "unavailable" ? (
          <p className="text-xs text-muted-foreground">
            <T>The Motion work folder is unavailable.</T>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <Button size="xs" variant="motion" onClick={() => open("edit")}>
              <ScissorsIcon />
              <T>Edit video</T>
            </Button>
          ) : null}
          <Button size="xs" variant={editing ? "outline" : "motion"} onClick={() => open("create")}>
            <T>Open video</T>
          </Button>
          {editing ? (
            <Button size="xs" variant="outline" onClick={() => open("grade")}>
              <T>Color grading</T>
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function MediaCover({ item }: { item: Item }) {
  const latest = item.video.versions[0]!;
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Only request signed media URLs for cards that enter the viewport.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const resource = (path: string) => ({
    _tag: "media-file" as const,
    threadId: item.threadId,
    path,
  });
  const cover = useAssetUrlState(
    item.environmentId,
    visible && latest.thumbnailPath ? resource(latest.thumbnailPath) : null,
    latest.updatedAt,
  );
  const needsFrame = !latest.thumbnailPath || imageFailed || cover._tag === "Failure";
  const master = useAssetUrlState(
    item.environmentId,
    visible && needsFrame && latest.masterPath ? resource(latest.masterPath) : null,
    latest.updatedAt,
  );
  return (
    <div ref={container} className="absolute inset-0">
      {!needsFrame && cover._tag === "Success" ? (
        <img
          className="size-full object-cover"
          src={cover.url}
          alt=""
          decoding="async"
          onError={() => setImageFailed(true)}
        />
      ) : master._tag === "Success" ? (
        <VideoFrameCover src={master.url} />
      ) : null}
    </div>
  );
}

export function VideoFrameCover({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Decode one frame from the authorized master, then release the media decoder.
  useEffect(() => {
    const surface = canvas.current;
    const context = surface?.getContext("2d");
    if (!surface || !context) return;
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    function release() {
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
    }
    video.onerror = release;
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return release();
      video.currentTime = Math.min(1, video.duration / 4);
    };
    video.onseeked = () => {
      try {
        if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return;
        const scale = Math.max(
          surface.width / video.videoWidth,
          surface.height / video.videoHeight,
        );
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        context.drawImage(
          video,
          (surface.width - width) / 2,
          (surface.height - height) / 2,
          width,
          height,
        );
      } finally {
        release();
      }
    };
    video.src = src;
    return release;
  }, [src]);
  return (
    <canvas key={src} ref={canvas} width={480} height={270} aria-hidden className="size-full" />
  );
}

const coverPalettes = [
  "from-[#192d32] via-[#315f60] to-[#93a984]",
  "from-[#392627] via-[#804936] to-[#d59e63]",
  "from-[#1c2540] via-[#415480] to-[#a49dc2]",
  "from-[#262c21] via-[#565e37] to-[#b5ae76]",
];

function TitleCover({ title, paletteIndex }: { title: string; paletteIndex: number }) {
  const palette = coverPalettes[paletteIndex % coverPalettes.length];
  return (
    <div
      aria-hidden
      className={`@container/cover relative flex size-full flex-col justify-center gap-2 overflow-hidden bg-linear-to-tr px-4 pb-5 text-white ${palette}`}
    >
      <div className="absolute -top-1/2 -right-[18%] aspect-square w-3/4 rounded-full border border-white/20 bg-white/5 ring-24 ring-white/5" />
      <ClapperboardIcon className="hidden size-5 opacity-70 @xs/cover:block" />
      <span className="relative line-clamp-2 max-w-[88%] text-sm leading-tight font-semibold text-balance @xs/cover:text-lg @sm/cover:text-xl">
        {title}
      </span>
    </div>
  );
}
