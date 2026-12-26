import {
  type ScopedThreadRef,
  type MotionDeliveryJob,
  type MotionDeliveryPart,
  type MotionDeliverySourceKind,
  type MotionNleExportFormat,
  type MotionNleExportResult,
  type MotionTimeline,
  type MotionVideoTarget,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { ClapperboardIcon, PackageIcon } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { DialogTrigger } from "../ui/dialog";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Sheet, SheetDescription, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { MewqDeliveryPanel } from "./MewqDeliveryPanel";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

type DeliverySource = Pick<MotionDeliveryJob["source"], "relativePath" | "title">;
type DeliveryPackages = {
  job: MotionDeliveryJob | null;
  history: readonly MotionDeliveryJob[];
};
const emptyPackages: DeliveryPackages = { job: null, history: [] };
const kinds = ["storyboard", "cut"] as const;

export function MewqWorkspaceDelivery({
  thread,
  cwd,
  target,
  revision,
  storyboard,
  timeline,
  disabled = false,
  beforePackageCut,
  exportVideo,
  onDeliveryReady,
  onAddInstruction,
}: {
  thread: ScopedThreadRef;
  cwd: string;
  target?: MotionVideoTarget | undefined;
  revision: string | null;
  storyboard?: DeliverySource | undefined;
  timeline?: MotionTimeline | undefined;
  disabled?: boolean;
  beforePackageCut?: (() => Promise<boolean>) | undefined;
  exportVideo?: ReactNode;
  onDeliveryReady?: (() => void) | undefined;
  onAddInstruction?: ((instruction: string) => void) | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const packageLabel = useId();
  const [open, setOpen] = useState(false);
  const [sourceKind, setSourceKind] = useState<MotionDeliverySourceKind>();
  const [historicalId, setHistoricalId] = useState<string | null>(null);
  const [packages, setPackages] = useState<Record<MotionDeliverySourceKind, DeliveryPackages>>({
    storyboard: emptyPackages,
    cut: emptyPackages,
  });
  const [pending, setPending] = useState<MotionDeliverySourceKind | null>(null);
  const [error, setError] = useState<{ kind: MotionDeliverySourceKind; message: string }>();
  const [nleFormat, setNleFormat] = useState<MotionNleExportFormat>("all");
  const [nleBusy, setNleBusy] = useState(false);
  const [nleBundle, setNleBundle] = useState<MotionNleExportResult | null>(null);
  const [nleError, setNleError] = useState<string | null>(null);
  const kind = sourceKind ?? (timeline ? "cut" : "storyboard");
  const hasCut = Boolean(timeline || packages.cut.job || packages.cut.history.length);
  const { job, history } = packages[kind];
  const isCurrentSource =
    kind === "cut" || !storyboard || job?.source.relativePath === storyboard.relativePath;
  const latest = isCurrentSource ? job : null;
  const available = job && !history.some(({ id }) => id === job.id) ? [job, ...history] : history;
  const previous = available.filter(({ id }) => id !== latest?.id);
  const historical = previous.find(({ id }) => id === historicalId);
  const displayed = historical ?? latest;
  const videoSource = displayed?.source ?? (kind === "storyboard" ? storyboard : undefined);
  const running =
    packages.storyboard.job?.status === "running" || packages.cut.job?.status === "running";
  const refresh = useStableCallback(async (signal: AbortSignal) => {
    const outcomes = await Promise.all(
      kinds.map((kind) =>
        run(
          {
            environmentId: thread.environmentId,
            input: {
              cwd,
              threadId: thread.threadId,
              ...target,
              action: { type: "readDelivery", kind },
            },
          },
          { signal },
        ),
      ),
    );
    if (signal.aborted) return;
    const [story, cut] = outcomes.map((result) => {
      if (result._tag !== "Success" || result.value.type !== "delivery") return undefined;
      return { job: result.value.job, history: result.value.history ?? [] };
    });
    setPackages((current) => ({
      storyboard: story ?? current.storyboard,
      cut: cut ?? current.cut,
    }));
    if (story?.job && story.job.status !== "running") {
      const before = packages.storyboard.job;
      if (before?.id !== story.job.id || before.status !== story.job.status) onDeliveryReady?.();
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read the host after a publication and while any delivery is running.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      await refresh(controller.signal);
      if (!controller.signal.aborted && running) timer = setTimeout(check, 1000);
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Publications and Agent edits can create a new delivery on the same video.
  }, [refresh, revision, running]);

  async function produce() {
    if (disabled || pending || running) return;
    setPending(kind);
    setError(undefined);
    if (kind === "cut" && (!timeline || (beforePackageCut && !(await beforePackageCut())))) {
      setError({ kind, message: gt("Save the timeline before packaging the current cut.") });
      setPending(null);
      return;
    }
    const result = await run({
      environmentId: thread.environmentId,
      input: {
        cwd,
        threadId: thread.threadId,
        ...target,
        action: { type: "generateDelivery", kind, ...(kind === "cut" && timeline && { timeline }) },
      },
    });
    if (result._tag === "Failure") {
      setError({
        kind,
        message:
          thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
          gt("Could not prepare delivery files."),
      });
    } else if (result.value.type === "delivery" && result.value.job) {
      const next = result.value.job;
      setPackages((current) => {
        const { job, history } = current[kind];
        return {
          ...current,
          [kind]: {
            job: next,
            history: job && !history.some(({ id }) => id === job.id) ? [job, ...history] : history,
          },
        };
      });
    } else {
      setError({ kind, message: gt("Choose publishing extras in the video setup first.") });
    }
    setPending(null);
  }

  function revise(part: MotionDeliveryPart) {
    if (!latest || !onAddInstruction || historical || disabled || pending || running) return;
    onAddInstruction(
      gt(
        "Revise the publishing material for the selected video. Use the mewq_motion_update_delivery tool with kind {source}, part {part}, and the revised candidate. Keep the video and other publishing assets. My instructions:",
        { source: latest.source.kind, part },
      ),
    );
    setOpen(false);
  }

  function changeSource(next: MotionDeliverySourceKind) {
    setSourceKind(next);
    setHistoricalId(null);
  }

  async function exportNle() {
    if (disabled || nleBusy) return;
    setNleBusy(true);
    setNleError(null);
    const result = await run({
      environmentId: thread.environmentId,
      input: {
        cwd,
        threadId: thread.threadId,
        ...target,
        action: {
          type: "exportNleBundle",
          format: nleFormat,
          ...(timeline ? { timeline } : {}),
          ...(videoSource?.title ? { title: videoSource.title } : {}),
          includeCover: true,
        },
      },
    });
    setNleBusy(false);
    if (result._tag === "Success" && result.value.type === "nleBundle") {
      setNleBundle(result.value.bundle);
    } else {
      setNleError(
        result._tag === "Failure"
          ? (thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
            gt("Could not export the Jianying / Premiere bundle."))
          : gt("Could not export the Jianying / Premiere bundle."),
      );
    }
  }

  const generating = pending === kind;
  const hasExtras = kinds.some((key) => packages[key].job?.cover || packages[key].job?.copy);
  const canPackageCut = kind === "cut" && Boolean(timeline) && hasExtras;
  const packageTitle = (item: MotionDeliveryJob, index: number) =>
    gt("Package {number} · {title}", { number: previous.length - index, title: item.source.title });
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) changeSource(timeline ? "cut" : "storyboard");
      }}
    >
      <DialogTrigger render={<Button size="xs" variant="outline" />}>
        <PackageIcon />
        <T>Video delivery</T>
      </DialogTrigger>
      <SheetPopup className="max-w-lg">
        <SheetHeader>
          <SheetTitle>
            <T>Video delivery</T>
          </SheetTitle>
          <SheetDescription>
            {hasCut ? (
              <T>Get the video, cover, and publishing copy for the selected source.</T>
            ) : (
              <T>Published storyboard</T>
            )}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea scrollFade>
          <div className="grid gap-4 px-6 pb-6">
            {hasCut ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label={gt("Video source")}>
                <Button
                  size="sm"
                  variant={kind === "storyboard" ? "motion" : "outline"}
                  aria-pressed={kind === "storyboard"}
                  onClick={() => changeSource("storyboard")}
                >
                  <T>Published storyboard</T>
                </Button>
                <Button
                  size="sm"
                  variant={kind === "cut" ? "motion" : "outline"}
                  aria-pressed={kind === "cut"}
                  onClick={() => changeSource("cut")}
                >
                  <T>Saved cut</T>
                </Button>
              </div>
            ) : null}
            {previous.length ? (
              <div className="grid gap-1.5 text-xs">
                <span id={packageLabel} className="font-medium">
                  <T>Publishing package</T>
                </span>
                <Select
                  value={historical?.id ?? "latest"}
                  onValueChange={(value) => setHistoricalId(value === "latest" ? null : value)}
                >
                  <SelectTrigger aria-labelledby={packageLabel} size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="latest">
                      <T>Latest</T>
                    </SelectItem>
                    {previous.map((item, index) => (
                      <SelectItem key={item.id} value={item.id}>
                        {packageTitle(item, index)}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}
            {kind === "cut" && !historical && (canPackageCut || exportVideo) ? (
              <div className="grid gap-2 rounded-lg border border-border bg-muted/25 p-3">
                {canPackageCut ? (
                  <p className="text-xs text-muted-foreground">
                    <T>The latest package reflects the cut saved when it was created.</T>
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {exportVideo}
                  {canPackageCut ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={disabled || Boolean(pending) || running}
                      onClick={() => void produce()}
                    >
                      <T>Package current saved cut</T>
                    </Button>
                  ) : null}
                </div>
                {generating ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    <T>Preparing cover and copy…</T>
                  </p>
                ) : null}
              </div>
            ) : null}
            <MewqDeliveryPanel
              key={displayed?.id ?? videoSource?.relativePath ?? kind}
              job={displayed}
              source={videoSource}
              threadRef={thread}
              disabled={disabled || Boolean(pending) || running}
              onRetry={
                !historical && latest && kind === "storyboard" ? () => void produce() : undefined
              }
              onRevise={!historical && onAddInstruction ? revise : undefined}
            />
            {videoSource ? (
              <section className="grid gap-2.5 rounded-lg border border-border bg-muted/25 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium">
                  <ClapperboardIcon className="size-4 text-mewq-accent" aria-hidden />
                  <T>Jianying / Premiere Pro project bundle</T>
                </div>
                <p className="text-muted-foreground">
                  <T>
                    Export an editable bundle with MP4, SRT subtitles, cover PNG, Jianying draft,
                    and Premiere XML.
                  </T>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={nleFormat}
                    onValueChange={(value) => {
                      if (value === "jianying" || value === "premiere" || value === "all") {
                        setNleFormat(value);
                      }
                    }}
                  >
                    <SelectTrigger size="compact" aria-label={gt("Project bundle format")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="all">
                        <T>All (Jianying + Premiere)</T>
                      </SelectItem>
                      <SelectItem value="jianying">
                        <T>Jianying / CapCut draft</T>
                      </SelectItem>
                      <SelectItem value="premiere">
                        <T>Premiere Pro / DaVinci XML</T>
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                  <Button
                    size="compact"
                    variant="outline"
                    disabled={disabled || nleBusy}
                    onClick={() => void exportNle()}
                  >
                    {nleBusy ? <T>Exporting bundle…</T> : <T>Export project bundle</T>}
                  </Button>
                </div>
                {nleBundle ? (
                  <div className="space-y-1 rounded-md bg-background/70 p-2" role="status">
                    <p className="font-medium text-mewq-accent wrap-anywhere">
                      {gt("Bundle saved to {folder}", { folder: nleBundle.relativeDirectory })}
                    </p>
                    <p className="font-mono text-2xs text-muted-foreground wrap-anywhere">
                      {nleBundle.files.join(" · ")}
                    </p>
                  </div>
                ) : null}
                {nleError ? (
                  <p role="alert" className="text-destructive">
                    {nleError}
                  </p>
                ) : null}
              </section>
            ) : null}
            {error?.kind === kind ? (
              <p role="alert" className="text-sm text-destructive">
                {error.message}
              </p>
            ) : null}
          </div>
        </ScrollArea>
      </SheetPopup>
    </Sheet>
  );
}
