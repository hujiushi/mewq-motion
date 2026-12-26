import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  DownloadIcon,
  MessageCircleIcon,
  MusicIcon,
  PlusIcon,
  PlayIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { effectiveGrade, MewqQuickGrade, originalGrade, QuickComparison } from "./MewqQuickGrade";
import {
  quickCutPlan,
  quickFormat,
  quickOutputSize,
  readQuickClip,
  renderQuickCut,
  type QuickClip,
} from "./motionQuickCut";

interface QuickProps {
  mode: "edit" | "grade";
  onBack: () => void;
  onChat?: (() => void) | undefined;
  inactive?: boolean | undefined;
}

function time(seconds: number) {
  const whole = Math.round(seconds);
  return [Math.floor(whole / 60), whole % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function Selection({
  title,
  items,
  value,
  onSelect,
}: {
  title: string;
  items: readonly (readonly [number, string])[];
  value: number;
  onSelect: (n: number) => void;
}) {
  return (
    <div role="group" aria-label={title} className="grid gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {items.map(([id, label]) => (
          <Button
            key={id}
            className="grow"
            aria-pressed={id === value}
            variant={id === value ? "motion" : "outline"}
            onClick={() => onSelect(id)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function MewqQuickEdit({ mode, onBack, onChat, inactive }: QuickProps) {
  const gt = useGT();
  const [clips, setClips] = useState<QuickClip[]>([]);
  const [selection, setSelection] = useState<QuickClip>();
  const [panel, setPanel] = useState(mode);
  const [pace, setPace] = useState(4);
  const [target, setTarget] = useState(0);
  const purposes = [
    { label: gt("Travel diary"), pace: 4, target: 30 },
    { label: gt("Daily life"), pace: 7, target: 60 },
    { label: gt("Product showcase"), pace: 4, target: 15 },
    { label: gt("Fast montage"), pace: 2, target: 15 },
  ];
  const [grade, setGrade] = useState(originalGrade);
  const [music, setMusic] = useState<File | null>(null);
  const [resolution, setResolution] = useState(1920);
  const [paused, setPaused] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"reading" | number | null>(null);
  const [output, setOutput] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const musicInput = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const current = selection && clips.includes(selection) ? selection : clips[0];
  const format = quickFormat();
  const cut =
    mode === "grade"
      ? clips.map((clip) => ({ clip, start: 0, duration: clip.duration }))
      : quickCutPlan(clips, target, pace);
  const seconds = cut.reduce((sum, part) => sum + part.duration, 0);
  const size = clips[0] ? quickOutputSize(clips[0], resolution) : null;
  const extension = format?.includes("mp4") ? "mp4" : "webm";
  const title = mode === "grade" ? gt("One-click color") : gt("Smart cut");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stop local decoders if the workspace closes.
  useEffect(() => () => task.current?.abort(), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release encoded media when edits invalidate the preview.
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output);
    },
    [output],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Never play audio behind the conversation.
  useEffect(() => {
    if (inactive) player.current?.pause();
  }, [inactive]);

  function reset() {
    setOutput(undefined);
    setRetry(false);
    setError("");
  }
  async function add(files: File[]) {
    if (!files.length || busy !== null) return;
    reset();
    const controller = new AbortController();
    task.current = controller;
    setBusy("reading");
    const additions: QuickClip[] = [];
    for (const file of files) {
      try {
        additions.push(await readQuickClip(file, controller.signal));
      } catch {
        if (controller.signal.aborted) return;
        setError(gt("Could not read {name}. Try another video.", { name: file.name }));
      }
    }
    if (controller.signal.aborted) return;
    setClips([...clips, ...additions]);
    setSelection(additions[0] ?? current);
    setBusy(null);
  }
  function move(from: number, to: number) {
    if (from === to || !clips[from] || !clips[to] || busy !== null) return;
    const next = [...clips];
    next.splice(from, 1);
    next.splice(to, 0, clips[from]);
    reset();
    setClips(next);
    setSelection(clips[from]);
  }
  async function render() {
    if (!current || busy !== null) return;
    reset();
    const controller = new AbortController();
    task.current = controller;
    player.current?.pause();
    setPaused(false);
    setBusy(0);
    try {
      const blob = await renderQuickCut(
        cut,
        effectiveGrade(grade),
        music,
        resolution,
        controller.signal,
        setBusy,
        setPaused,
      );
      if (!controller.signal.aborted) setOutput(URL.createObjectURL(blob));
    } catch {
      if (!controller.signal.aborted) {
        setRetry(true);
        setError(gt("Rendering failed. Your settings are unchanged. Retry or try 720p."));
      }
    } finally {
      task.current = null;
      setBusy(null);
    }
  }
  const addButton = (
    <Button variant="outline" disabled={busy !== null} onClick={() => input.current?.click()}>
      <PlusIcon />
      {gt("Add videos")}
    </Button>
  );
  const preview = output ? (
    <video
      ref={player}
      controls
      playsInline
      className="size-full bg-black object-contain"
      src={output}
    />
  ) : null;
  const editing = panel === "edit";
  return (
    <section
      className="@container flex size-full min-h-0 min-w-0 flex-col overflow-hidden bg-mewq-studio text-foreground"
      aria-label={title}
    >
      <input
        type="file"
        accept="video/*"
        multiple
        ref={input}
        className="hidden"
        aria-label={gt("Local videos")}
        onChange={(e) => {
          void add(Array.from(e.currentTarget.files ?? []));
          e.currentTarget.value = "";
        }}
      />
      <header className="flex flex-wrap items-center gap-3 border-b border-border p-3">
        <Button
          size="icon"
          variant="outline"
          aria-label={gt("Back")}
          disabled={busy !== null}
          onClick={() => (clips.length ? setLeaving(true) : onBack())}
        >
          <ArrowLeftIcon />
        </Button>
        <h2 className="mr-auto text-lg font-semibold">{title}</h2>
        {mode === "edit" && current ? (
          <div className="flex gap-1">
            <Button variant={editing ? "motion" : "ghost"} onClick={() => setPanel("edit")}>
              {gt("Edit video")}
            </Button>
            <Button variant={editing ? "ghost" : "motion"} onClick={() => setPanel("grade")}>
              {gt("Color grading")}
            </Button>
          </div>
        ) : null}
        {onChat ? (
          <Button variant="motion" onClick={onChat}>
            <MessageCircleIcon />
            <T>Pro chat</T>
          </Button>
        ) : null}
      </header>
      {leaving ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-border bg-card p-3 text-sm"
        >
          <span className="mr-auto">
            {gt("Leaving clears this local session. Download your video first.")}
          </span>
          <Button variant="outline" onClick={() => setLeaving(false)}>
            {gt("Stay")}
          </Button>
          <Button onClick={onBack}>{gt("Leave")}</Button>
        </div>
      ) : null}
      <div
        className="min-h-0 flex-1 overflow-auto scrollbar-gutter-both p-4 @4xl:p-6"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void add(Array.from(e.dataTransfer.files));
        }}
      >
        {error ? (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {!current ? (
          <div className="grid h-full min-h-56 place-content-center justify-items-center gap-4 rounded-2xl border border-dashed border-mewq-accent/60 bg-mewq-accent/5 p-6 text-center">
            <UploadIcon className="size-10 text-mewq-accent" />
            <h3 className="text-lg font-semibold">
              {busy === "reading" ? gt("Reading videos…") : gt("Drop your videos here")}
            </h3>
            <p className="text-sm text-muted-foreground">
              {gt("Your videos stay on this device. Download the result before leaving.")}
            </p>
            {addButton}
          </div>
        ) : (
          <div className="mx-auto grid max-w-[100rem] items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(18rem,31%)]">
            <div className="grid min-w-0 gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">
                  {gt("{count} videos", { count: clips.length })}
                </h3>
                {addButton}
              </div>
              {preview || !editing ? (
                <div className="h-[clamp(15rem,48dvh,42rem)] overflow-hidden rounded-xl border border-border">
                  {preview ?? <QuickComparison thumbnail={current.thumbnail} value={grade} />}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 @5xl:grid-cols-3">
                  {clips.map((clip, index) => (
                    <article
                      key={clip.id}
                      className="relative aspect-video overflow-hidden rounded-xl bg-black"
                    >
                      <img
                        src={clip.thumbnail}
                        alt={clip.file.name}
                        className="size-full object-cover"
                      />
                      <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
                        {time(clip.duration)}
                      </span>
                      <Button
                        size="icon-xs"
                        variant="media-close"
                        className="absolute top-2 right-2"
                        disabled={busy !== null}
                        aria-label={gt("Remove video {number}", { number: index + 1 })}
                        onClick={() => {
                          reset();
                          setClips(clips.filter((c) => c !== clip));
                          if (current === clip) setSelection(undefined);
                        }}
                      >
                        <XIcon />
                      </Button>
                    </article>
                  ))}
                </div>
              )}
              <h3 className="font-semibold">{gt("Drag to reorder")}</h3>
              <div className="flex gap-2 overflow-x-auto rounded-xl border border-border bg-card p-2">
                {clips.map((clip, index) => (
                  <button
                    type="button"
                    key={clip.id}
                    draggable
                    disabled={busy !== null}
                    aria-pressed={clip === current}
                    aria-label={clip.file.name}
                    className="relative aspect-video w-32 shrink-0 cursor-grab overflow-hidden rounded-lg border-2 border-transparent aria-pressed:border-mewq-accent"
                    onDragStart={(e) =>
                      e.dataTransfer.setData("application/x-mewq-index", String(index))
                    }
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const value = e.dataTransfer.getData("application/x-mewq-index");
                      if (value) {
                        e.preventDefault();
                        e.stopPropagation();
                        move(Number(value), index);
                      }
                    }}
                    onClick={() => {
                      setSelection(clip);
                      if (!editing) reset();
                    }}
                  >
                    <img
                      alt={clip.file.name}
                      draggable={false}
                      className="size-full object-cover"
                      src={clip.thumbnail}
                    />
                    <span className="absolute top-1 left-1 rounded bg-black/70 px-1.5 text-xs text-white">
                      {index + 1}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <span className="mr-auto truncate text-sm text-muted-foreground">
                  {current.file.name}
                </span>
                <Button
                  size="icon-xs"
                  variant="outline"
                  aria-label={gt("Move left")}
                  disabled={busy !== null || current === clips[0]}
                  onClick={() => move(clips.indexOf(current), clips.indexOf(current) - 1)}
                >
                  <ArrowLeftIcon />
                </Button>
                <Button
                  size="icon-xs"
                  variant="outline"
                  aria-label={gt("Move right")}
                  disabled={busy !== null || current === clips.at(-1)}
                  onClick={() => move(clips.indexOf(current), clips.indexOf(current) + 1)}
                >
                  <ArrowRightIcon />
                </Button>
                {!editing || preview ? (
                  <Button
                    size="icon-xs"
                    variant="outline"
                    aria-label={gt("Remove video {number}", { number: clips.indexOf(current) + 1 })}
                    disabled={busy !== null}
                    onClick={() => {
                      reset();
                      setClips(clips.filter((c) => c !== current));
                      setSelection(undefined);
                    }}
                  >
                    <XIcon />
                  </Button>
                ) : null}
              </div>
            </div>
            <aside className="grid gap-4 rounded-2xl border border-border bg-card p-4 @5xl:p-5">
              <fieldset className="grid min-w-0 gap-5" disabled={busy !== null}>
                <h2 className="text-lg font-semibold">
                  {editing ? gt("Cut settings") : gt("One-click color")}
                </h2>
                {editing ? (
                  <>
                    <Selection
                      title={gt("Video purpose")}
                      items={purposes.map(({ label }, index) => [index, label] as const)}
                      value={purposes.findIndex(
                        (item) => item.target === target && item.pace === pace,
                      )}
                      onSelect={(index) => {
                        const next = purposes[index];
                        if (next) {
                          reset();
                          setPace(next.pace);
                          setTarget(next.target);
                        }
                      }}
                    />
                    <Selection
                      title={gt("Target duration")}
                      items={[
                        [0, gt("Auto")],
                        ...[15, 30, 60].map(
                          (n) => [n, gt("{duration} seconds", { duration: n })] as const,
                        ),
                      ]}
                      value={target}
                      onSelect={(n) => {
                        reset();
                        setTarget(n);
                      }}
                    />
                    <Selection
                      title={gt("Cut pace")}
                      items={[
                        [7, gt("Relaxed")],
                        [4, gt("Natural")],
                        [2, gt("Fast")],
                      ]}
                      value={pace}
                      onSelect={(n) => {
                        reset();
                        setPace(n);
                      }}
                    />
                    <div className="flex items-center gap-2">
                      <input
                        type="file"
                        accept="audio/*"
                        ref={musicInput}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.currentTarget.files?.[0];
                          if (file) {
                            reset();
                            setMusic(file);
                          }
                          e.currentTarget.value = "";
                        }}
                      />
                      <Button
                        variant="outline"
                        className="min-w-0 flex-1"
                        onClick={() => musicInput.current?.click()}
                      >
                        <MusicIcon />
                        <span className="truncate">{music?.name ?? gt("Import music")}</span>
                      </Button>
                      {music ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={gt("Remove music")}
                          onClick={() => {
                            reset();
                            setMusic(null);
                          }}
                        >
                          <XIcon />
                        </Button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <MewqQuickGrade
                    thumbnail={current.thumbnail}
                    value={grade}
                    onChange={(next) => {
                      reset();
                      setGrade(next);
                    }}
                  />
                )}
                <Selection
                  title={gt("Resolution")}
                  value={resolution}
                  items={[
                    [1280, "720p"],
                    [1920, "1080p"],
                  ]}
                  onSelect={(n) => {
                    reset();
                    setResolution(n);
                  }}
                />
              </fieldset>
              {size ? (
                <p className="border-t border-border pt-3 text-xs tabular-nums text-muted-foreground">
                  {time(seconds)} · {size.width} × {size.height} · {extension.toUpperCase()}
                </p>
              ) : null}
              {!format ? (
                <p role="alert">{gt("Video export is unavailable.")}</p>
              ) : busy !== null ? (
                <div role="status" className="grid gap-2 text-sm">
                  {busy === "reading" ? (
                    gt("Reading videos…")
                  ) : (
                    <>
                      <span>
                        {paused
                          ? gt("Paused until this window is visible.")
                          : gt("Rendering locally…")}{" "}
                        {busy}%
                      </span>
                      <progress max={100} value={busy} className="w-full accent-mewq-accent" />
                    </>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      task.current?.abort();
                      if (busy === "reading") setBusy(null);
                    }}
                  >
                    {gt("Cancel")}
                  </Button>
                </div>
              ) : output ? (
                <>
                  <Button
                    size="lg"
                    variant="motion"
                    onClick={() => {
                      const link = document.createElement("a");
                      link.href = output;
                      link.download =
                        current.file.name.replace(/\.[^.]+$/, "") + "-MewQ." + extension;
                      link.click();
                    }}
                  >
                    <DownloadIcon />
                    {gt("Download video")}
                  </Button>
                  <Button variant="outline" onClick={reset}>
                    {gt("Back to editing")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    {gt(
                      "Keep this window visible. Rendering pauses while hidden and resumes when you return.",
                    )}
                  </p>
                  <Button size="lg" variant="motion" onClick={() => void render()}>
                    <PlayIcon />
                    {retry
                      ? gt("Retry rendering")
                      : editing
                        ? gt("Generate cut preview")
                        : gt("Apply to all clips")}
                  </Button>
                </>
              )}
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}
