import {
  AuthFilesystemWriteScope,
  AuthSettingsWriteScope,
  MOTION_FPS,
  validMotionExportTitle,
  type MotionExportJob,
  type MotionExportProgress,
  MotionExportSettings,
  type MotionTimeline,
  type MotionTimelineCommand,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { CheckIcon, DownloadIcon, FilmIcon, FolderOpenIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import * as Schema from "effect/Schema";
import { useAssetUrlRefresh } from "../../assets/assetUrls";
import { APP_BASE_NAME } from "../../branding";
import { useEnvironmentScope } from "../../state/session";
import { shellEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { downloadMedia } from "../media/mediaContent";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";
import { MewqExportQuality } from "./MewqExportQuality";

interface ExportProps {
  threadRef: ScopedThreadRef;
  target?: import("@t3tools/contracts").MotionVideoTarget | undefined;
  cwd: string;
  title: string;
  timeline: MotionTimeline;
  frames: number;
  thumbnail: string | null;
  portrait: boolean;
  localDesktop: boolean;
  disabled: boolean;
  handle?: MotionExportHandle | undefined;
  initiallyOpen?: boolean | undefined;
  onClose?: (() => void) | undefined;
  beforeExport: () => Promise<boolean>;
  onExported: (relativePath: string) => void;
}

type ExportAction = Extract<
  MotionTimelineCommand["action"],
  { type: "startExport" | "exportStatus" | "cancelExport" }
>;
const resolutions = [720, 1080, 2160] as const;
const frameRates = [24, 30, 60] as const;
const sampleRates = [44100, 48000] as const;
const qualities = ["compact", "balanced", "high"] as const;
const MotionExportPreset = Schema.Struct({
  resolution: MotionExportSettings.fields.resolution,
  frameRate: MotionExportSettings.fields.frameRate,
  quality: MotionExportSettings.fields.quality,
  audioSampleRate: MotionExportSettings.fields.audioSampleRate,
  fastStart: MotionExportSettings.fields.fastStart,
});
const decodeExportPreset = Schema.decodeUnknownSync(Schema.fromJsonString(MotionExportPreset));
const defaultExportPreset = {
  resolution: 1080,
  frameRate: 30,
  quality: "balanced",
  audioSampleRate: 48000,
  fastStart: true,
} satisfies typeof MotionExportPreset.Type;

function readExportPreset(key: string) {
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) return decodeExportPreset(saved);
  } catch {
    return defaultExportPreset;
  }
  return defaultExportPreset;
}

export const createMotionExportHandle = DialogPrimitive.createHandle<unknown>;
type MotionExportHandle = ReturnType<typeof createMotionExportHandle>;

export function MewqExportTrigger({
  threadRef,
  handle,
  disabled,
}: Pick<ExportProps, "threadRef" | "handle" | "disabled">) {
  const canExport = useEnvironmentScope(threadRef.environmentId, AuthFilesystemWriteScope);
  return (
    <DialogTrigger
      handle={handle}
      render={<Button size="xs" variant="motion" disabled={disabled || !canExport} />}
    >
      <DownloadIcon />
      <T>Export video</T>
    </DialogTrigger>
  );
}

function phaseLabel(phase: MotionExportProgress["phase"], gt: ReturnType<typeof useGT>) {
  switch (phase) {
    case "queued":
      return gt("Waiting to start");
    case "preparing":
      return gt("Preparing timeline media");
    case "grading":
      return gt("Rendering color adjustments");
    case "encoding":
      return gt("Encoding audio and video");
    case "verifying":
      return gt("Verifying the MP4 file");
    case "saving":
      return gt("Writing to the export folder");
  }
}

function ExportSelect<T extends string | number>({
  label,
  values,
  value,
  display,
  onChange,
}: {
  label: string;
  values: readonly T[];
  value: T;
  display: (value: T) => string;
  onChange: (value: T) => void;
}) {
  return (
    <div className="grid gap-1.5 text-xs font-medium">
      <span>{label}</span>
      <Select
        value={String(value)}
        onValueChange={(next) => {
          const chosen = values.find((candidate) => String(candidate) === next);
          if (chosen !== undefined) onChange(chosen);
        }}
      >
        <SelectTrigger size="sm" aria-label={label}>
          <SelectValue>{display(value)}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {values.map((item) => (
            <SelectItem key={item} value={String(item)}>
              {display(item)}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

export function MewqExportDialog(props: ExportProps) {
  const {
    threadRef,
    target,
    cwd,
    title,
    timeline,
    frames,
    thumbnail,
    portrait,
    localDesktop,
    disabled,
    handle,
  } = props;
  const gt = useGT();
  const locale = useLocale();
  const messages = useMessages();
  const request = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const openFolder = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const canExport = useEnvironmentScope(threadRef.environmentId, AuthFilesystemWriteScope);
  const canChooseFolder =
    useEnvironmentScope(threadRef.environmentId, AuthSettingsWriteScope) && localDesktop;
  const [open, setOpen] = useState(props.initiallyOpen ?? false);
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<MotionExportJob | null>(null);
  const presetKey = `mewq:export-preset:${JSON.stringify([threadRef.environmentId, cwd])}`;
  const [settings, setSettings] = useState<MotionExportSettings>(() => ({
    title: validMotionExportTitle(title) ?? APP_BASE_NAME,
    ...readExportPreset(presetKey),
    burnCaptions: true,
  }));
  const running = job?.status === "running" ? job : null;
  const completed = job?.status === "completed" ? job : null;
  const refreshDownload = useAssetUrlRefresh(
    threadRef.environmentId,
    open && completed && !localDesktop
      ? {
          _tag: "media-file",
          threadId: threadRef.threadId,
          path: completed.relativePath,
          disposition: "attachment",
          downloadName: completed.fileName,
        }
      : null,
  );
  const duration = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
    frames / MOTION_FPS,
  );
  const long = (settings.resolution * 16) / 9;
  const size = portrait ? `${settings.resolution} × ${long}` : `${long} × ${settings.resolution}`;

  async function rpc(action: ExportAction, signal?: AbortSignal) {
    const result = await request(
      {
        environmentId: threadRef.environmentId,
        input: { cwd, threadId: threadRef.threadId, ...target, action },
      },
      signal ? { signal } : undefined,
    );
    if (result._tag === "Failure") {
      throw new Error(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt("Video export is unavailable."),
      );
    }
    return result.value.type === "exportJob" ? result.value.job : null;
  }

  const readJob = useEffectEvent((id: string, signal: AbortSignal) =>
    rpc({ type: "exportStatus", id }, signal),
  );
  const acceptJob = useEffectEvent((next: MotionExportJob | null) => {
    setJob(next);
    setError(next === null ? gt("The export session ended. Start the export again.") : null);
    if (next?.status === "completed") props.onExported(next.relativePath);
    if (next?.status !== "running") setCancelling(false);
  });

  const runningId = running?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the visible export dialog in sync with its host job until it settles.
  useEffect(() => {
    if (!open || !runningId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const next = await readJob(runningId, controller.signal);
        if (controller.signal.aborted) return;
        acceptJob(next);
        if (next?.status !== "running") return;
      } catch {
        if (controller.signal.aborted) return;
        setError(gt("Reconnecting to the export. It can continue on the host."));
      }
      timer = setTimeout(check, 450);
    };
    timer = setTimeout(check, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, runningId, gt]);

  async function changeOpen(next: boolean) {
    if (!next && (pending || running)) return;
    setOpen(next);
    if (!next) {
      props.onClose?.();
      return;
    }
    setPending(true);
    setError(null);
    try {
      const latest = await rpc({ type: "exportStatus" });
      setJob(latest?.status === "cancelled" ? null : latest);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt("Video export is unavailable."));
    } finally {
      setPending(false);
    }
  }

  async function start() {
    if (pending || running || !validMotionExportTitle(settings.title) || !canExport) return;
    setPending(true);
    setError(null);
    try {
      if (!(await props.beforeExport())) throw new Error(gt("Save the timeline before exporting."));
      const { directory, ...options } = settings;
      const next = await rpc({
        type: "startExport",
        timeline,
        settings: {
          ...options,
          ...(canChooseFolder && directory ? { directory } : {}),
        },
      });
      if (!next) throw new Error(gt("Video export is unavailable."));
      if (next.status === "running" || next.status === "completed") {
        const { title: _title, ...preset } = options;
        try {
          localStorage.setItem(presetKey, JSON.stringify(preset));
        } catch {
          // Exporting remains available when browser storage is disabled.
        }
      }
      setJob(next);
      if (next.status === "completed") props.onExported(next.relativePath);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt("Video export is unavailable."));
    } finally {
      setPending(false);
    }
  }

  async function cancel() {
    if (!running || cancelling) return;
    setCancelling(true);
    try {
      const next = await rpc({ type: "cancelExport", id: running.id });
      setJob(next);
      if (next?.status === "completed") props.onExported(next.relativePath);
      if (next?.status !== "running") setCancelling(false);
    } catch (cause) {
      setCancelling(false);
      setError(cause instanceof Error ? cause.message : gt("Video export is unavailable."));
    }
  }

  async function chooseFolder() {
    try {
      const directory = await window.desktopBridge?.pickFolder({
        initialPath: settings.directory ?? cwd,
      });
      if (directory) setSettings((current) => ({ ...current, directory }));
    } catch {
      setError(gt("The export folder picker could not open."));
    }
  }

  async function showFile() {
    if (!completed) return;
    if (localDesktop) {
      const separator = Math.max(
        completed.filePath.lastIndexOf("/"),
        completed.filePath.lastIndexOf("\\"),
      );
      const folder = completed.filePath.slice(0, separator + 1);
      const result = await openFolder({
        environmentId: threadRef.environmentId,
        input: { cwd: folder, editor: "file-manager", position: {} },
      });
      if (result._tag === "Failure") setError(gt("The export folder could not open."));
    } else {
      setDownloading(true);
      try {
        const url = await refreshDownload();
        if (!url) throw new Error(gt("The file could not be downloaded. Try again."));
        if (window.desktopBridge) await downloadMedia(url, completed.fileName);
        else {
          const link = document.createElement("a");
          link.href = url;
          link.download = completed.fileName;
          link.click();
        }
      } catch {
        setError(gt("The file could not be downloaded. Try again."));
      } finally {
        setDownloading(false);
      }
    }
  }

  const progress = running?.progress;
  const tracked =
    progress?.completed !== undefined && progress.total !== undefined && progress.total > 0;
  const percent = tracked ? Math.floor((progress.completed! / progress.total!) * 100) : undefined;
  const outputName = validMotionExportTitle(settings.title);

  return (
    <Dialog
      handle={handle}
      open={open}
      onOpenChange={(next) => {
        void changeOpen(next);
      }}
    >
      <MewqExportTrigger threadRef={threadRef} handle={handle} disabled={disabled} />
      <DialogPopup
        className="sm:max-w-[54rem]"
        data-motion-export-dialog
        showCloseButton={!pending && !running}
      >
        <DialogHeader>
          <DialogTitle>
            <T>Export video</T>
          </DialogTitle>
          <DialogDescription>{gt("Saved cut · {title}", { title })}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {completed ? (
            <>
              <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <CheckIcon className="size-4 text-mewq-accent" aria-hidden />
                  <T>Export complete</T>
                </div>
                <p className="wrap-anywhere text-sm">{completed.fileName}</p>
                {localDesktop ? (
                  <p className="wrap-anywhere text-xs text-muted-foreground">
                    {completed.filePath}
                  </p>
                ) : null}
              </div>
              <MewqExportQuality
                key={completed.relativePath}
                completed={completed}
                threadRef={threadRef}
              />
            </>
          ) : running ? (
            <div
              className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4"
              role="status"
              aria-live="polite"
            >
              <div className="flex justify-between gap-3 text-sm font-medium">
                <span>
                  {cancelling ? gt("Cancelling export…") : phaseLabel(running.progress.phase, gt)}
                </span>
                {percent !== undefined ? <span className="tabular-nums">{percent}%</span> : null}
              </div>
              <progress
                aria-label={phaseLabel(running.progress.phase, gt)}
                className="h-2 w-full overflow-hidden rounded-full accent-mewq-accent"
                max={tracked ? progress.total : undefined}
                value={tracked ? progress.completed : undefined}
              />
              {running.progress.phase === "grading" && tracked ? (
                <p className="text-xs text-muted-foreground">
                  {gt("{completed} of {total} frames", {
                    completed: progress.completed!,
                    total: progress.total!,
                  })}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
              <div className="space-y-3">
                <div className="grid aspect-video place-items-center overflow-hidden rounded-xl border border-border bg-mewq-studio">
                  {thumbnail ? (
                    <img src={thumbnail} alt="" className="size-full object-contain" />
                  ) : (
                    <FilmIcon aria-hidden className="size-8 text-muted-foreground" />
                  )}
                </div>
                <dl className="grid gap-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      <T>Duration</T>
                    </dt>
                    <dd className="tabular-nums">{gt("{duration} seconds", { duration })}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      <T>Output size</T>
                    </dt>
                    <dd className="tabular-nums">{size}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      <T>Format</T>
                    </dt>
                    <dd>
                      <T>MP4 · H.264 / AAC</T>
                    </dd>
                  </div>
                </dl>
              </div>
              <fieldset disabled={pending} className="grid min-w-0 gap-3">
                <label className="grid gap-1.5 text-xs font-medium">
                  <T>File name</T>
                  <Input
                    value={settings.title}
                    maxLength={124}
                    aria-invalid={!outputName}
                    onChange={(event) =>
                      setSettings({ ...settings, title: event.currentTarget.value })
                    }
                  />
                </label>
                {!outputName ? (
                  <p className="text-xs text-destructive">
                    <T>Choose a valid name for the MP4 file.</T>
                  </p>
                ) : null}
                <div className="grid gap-1.5 text-xs font-medium">
                  <T>Save to</T>
                  <div className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-muted/35 p-2">
                    <span className="min-w-0 wrap-anywhere text-muted-foreground">
                      {settings.directory ??
                        (localDesktop ? gt("Project exports folder") : gt("Host exports folder"))}
                    </span>
                    {canChooseFolder ? (
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt("Choose export folder")}
                        onClick={() => void chooseFolder()}
                      >
                        <FolderOpenIcon />
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-2">
                  <span className="text-xs font-medium">{gt("Resolution")}</span>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="group"
                    aria-label={gt("Resolution")}
                  >
                    {resolutions.map((resolution) => (
                      <Button
                        key={resolution}
                        size="sm"
                        aria-pressed={settings.resolution === resolution}
                        variant={settings.resolution === resolution ? "motion" : "outline"}
                        onClick={() => setSettings({ ...settings, resolution })}
                      >
                        {resolution === 2160 ? "4K" : String(resolution) + "p"}
                      </Button>
                    ))}
                  </div>
                </div>
                <details className="rounded-xl border border-border bg-muted/30 p-3">
                  <summary className="cursor-pointer text-xs font-medium">
                    {gt("More export settings")}
                  </summary>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <ExportSelect
                      label={gt("Frame rate")}
                      values={frameRates}
                      value={settings.frameRate}
                      display={(value) => `${value} fps`}
                      onChange={(frameRate) => setSettings({ ...settings, frameRate })}
                    />
                    <ExportSelect
                      label={gt("Video quality")}
                      values={qualities}
                      value={settings.quality}
                      display={(value) =>
                        ({
                          compact: gt("Smaller file"),
                          balanced: gt("Balanced"),
                          high: gt("High quality"),
                        })[value]
                      }
                      onChange={(quality) => setSettings({ ...settings, quality })}
                    />
                    <ExportSelect
                      label={gt("Audio sample rate")}
                      values={sampleRates}
                      value={settings.audioSampleRate}
                      display={(value) => `${value / 1000} kHz`}
                      onChange={(audioSampleRate) => setSettings({ ...settings, audioSampleRate })}
                    />
                  </div>
                  <label className="mt-3 flex items-center justify-between gap-2 text-xs font-medium">
                    <T>Optimize for web playback</T>
                    <Switch
                      checked={settings.fastStart}
                      onCheckedChange={(fastStart) => setSettings({ ...settings, fastStart })}
                    />
                  </label>
                </details>
                {timeline.captions?.length ? (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium">
                    <T>Burn subtitles into video</T>
                    <Switch
                      checked={settings.burnCaptions !== false}
                      onCheckedChange={(burnCaptions) => setSettings({ ...settings, burnCaptions })}
                    />
                  </label>
                ) : null}
              </fieldset>
            </div>
          )}
          {job?.status === "failed" || error ? (
            <p className="wrap-anywhere text-sm text-destructive" role="alert">
              {error ??
                (job?.status === "failed"
                  ? job.error === "The export session ended. Start the export again."
                    ? gt(
                        "The last export was interrupted or the file could not be verified. Retry with the current settings.",
                      )
                    : job.error
                  : "")}
            </p>
          ) : null}
          {job?.status === "cancelled" ? (
            <p className="text-sm text-muted-foreground" role="status">
              <T>Export cancelled</T>
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {running ? (
            <Button variant="outline" disabled={cancelling} onClick={() => void cancel()}>
              <T>Cancel export</T>
            </Button>
          ) : completed ? (
            <>
              <Button variant="outline" disabled={downloading} onClick={() => setJob(null)}>
                <T>Export another copy</T>
              </Button>
              <Button variant="motion" disabled={downloading} onClick={() => void showFile()}>
                {localDesktop ? <T>Open export folder</T> : <T>Download MP4</T>}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={() => void changeOpen(false)}>
                <T>Cancel</T>
              </Button>
              <Button
                variant="motion"
                disabled={pending || !outputName || !canExport}
                onClick={() => void start()}
              >
                {job?.status === "failed" ? <T>Retry export</T> : <T>Export MP4</T>}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
