import { MewqCompareVideo } from "./MewqCompareVideo";
import { MewqReference } from "./MewqReference";
import {
  AuthFilesystemWriteScope,
  MOTION_FPS,
  MOTION_MAX_ADJUSTMENTS,
  MOTION_AUDIO_GAIN_DB,
  MOTION_AUDIO_PITCH,
  MOTION_MAX_IMPORTED_AUDIO_CLIPS,
  MOTION_MAX_FRAMES,
  MOTION_MAX_SCENES,
  MOTION_MAX_REVIEW_MARKS,
  MOTION_MIN_SCENE_FRAMES,
  MOTION_PROTOCOL_VERSION,
  type MotionAdjustment,
  type MotionAudioClip,
  type MotionCaption,
  type MotionTranscribeCaptions,
  type MotionGrade,
  type MotionHslBand,
  type MotionImportedAudioLane,
  type MotionTimeline,
  type MotionTimelineCommand,
  type MotionEditProposal,
  type MotionReviewMark,
  type MotionReviewRegion,
  type MotionVideoTarget,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { motionSessionDirectory, scopeMotionWorkspace } from "@t3tools/shared/motionPaths";
import { placeMotionCaptions } from "@t3tools/shared/motionCaptions";
import {
  sampleMotionTransform,
  trimMotionGrade,
  type MotionGradePreset,
} from "@t3tools/shared/motionEffects";
import { T, useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  CircleAlertIcon,
  ChevronDownIcon,
  ClapperboardIcon,
  CaptionsIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderOpenIcon,
  LibraryIcon,
  MessageSquarePlusIcon,
  RotateCcwIcon,
  SaveIcon,
  Undo2Icon,
  Redo2Icon,
  Trash2Icon,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { isEditableFocused } from "../../lib/editableFocus";
import { registerCommands } from "../../shortcuts/dispatcher";
import { randomUUID } from "../../lib/utils";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { shellEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { MewqReviewComparison } from "./MewqReviewComparison";
import { useMotionAudioAnalysis } from "./useMotionAudioAnalysis";
import { Button } from "../ui/button";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetDescription, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { Textarea } from "../ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MewqTimeline, type MotionSelectionGesture } from "./MewqTimeline";
import { MewqGradeInspector } from "./MewqGradeInspector";
import { MewqGradePresetLibrary, motionColorTrackName } from "./MewqGradePresetLibrary";
import { MewqColorMatch } from "./MewqColorMatch";
import { createMotionExportHandle, MewqExportDialog, MewqExportTrigger } from "./MewqExportDialog";
import { MewqVideoBoard } from "./MewqVideoBoard";
import { MewqWorkspaceDelivery } from "./MewqWorkspaceDelivery";
import { MewqExtractTemplateDialog } from "./MewqExtractTemplateDialog";
import { MewqCreationSteps } from "./MewqCreationSteps";
import { MewqTimelinePlayer } from "./MewqTimelinePlayer";
import { MewqCaptionsInspector } from "./MewqCaptionsInspector";
import { useStableCallback } from "../../hooks/useStableCallback";
import { MewqReviewMarkDialog, MewqReviewMarkList } from "./MewqReviewMarks";
import { reviewMarkAnchor, reviewMarkTimelineFrame } from "./motionReviewMarks";
import {
  parseMotionManifest,
  sceneRevisionPrompt,
  type MotionManifest,
  type MotionScene,
} from "./motionManifest";
import {
  locateTimelineFrame,
  motionClock,
  placeTimelineClips,
  resolveTimeline,
  canSplitTimeline,
  splitTimeline,
  timelineAudio,
  editTimelineAudio,
  removeTimelineClips,
  trimMotionClip,
  type PlacedTimelineClip,
} from "./motionTimeline";

import { motionWorkspaceCommand as timelineCommand } from "./motionWorkspaceRpc";
import { useMotionWorkspace, type MotionWorkspaceSnapshot } from "./useMotionWorkspace";
import { createMotionAutosave, recoverMotionEdit } from "./motionAutosave";
import type { MotionCreationProgress, MotionCreationStage } from "./motionCreationProgress";
import { Spinner } from "../ui/spinner";

export type MotionEditorMode = "create" | "edit" | "grade" | "reference";
export type MotionCreationPhase = "preparing" | "producing" | "preview";
const noAdjustments: readonly MotionAdjustment[] = [];
type EditStep = { timeline: MotionTimeline; selection: readonly string[] | null; frame: number };
const emptyHistory: { undo: readonly EditStep[]; redo: readonly EditStep[] } = {
  undo: [],
  redo: [],
};
const neutralGrade: MotionGrade = {};
interface WorkspaceProps {
  threadRef: ScopedThreadRef;
  cwd: string;
  draft: boolean;
  workspaceRevision: string | null;
  mode?: MotionEditorMode;
  protocol?: number | null;
  creationBusy?: boolean;
  templateSelected?: boolean;
  creationProgress?: MotionCreationProgress | null;
  creationSetup?: ReactNode;
  focusSetup?: boolean;
  referenceModelSlot?: ReactNode;
  lookSlot?: ReactNode;
  onAnalyzeStyle?: (instruction: string, frames: readonly File[]) => void;
  referenceDraftKey?: string | null;
  referenceProjectKey?: string | null;
  referenceMaxBytes?: number | null;
  chatToggle?: ReactNode;
  inactive?: boolean;
  onGenerateReference?: ((instruction: string, files?: readonly File[]) => void) | undefined;
  expandedPreview?: boolean;
  onCreationPhase?: (phase: MotionCreationPhase) => void;
  target?: MotionVideoTarget | undefined;
  onTarget?: (target: MotionVideoTarget, mode: MotionEditorMode) => void;
  onMode?: (mode: MotionEditorMode) => void;
  onAddInstruction: (instruction: string, kind?: "revision") => void;
}

function CreationStatus({
  progress,
  onRetry,
}: {
  progress: MotionCreationProgress;
  onRetry: () => void;
}) {
  const gt = useGT();
  const working = progress.state === "running";
  const stage = working && progress.stage;
  const labels: Record<MotionCreationStage, string> = {
    project: gt("Preparing workspace"),
    template: gt("Template analysis"),
    soundtrack: gt("Soundtrack analysis"),
    storyboard: gt("Storyboard"),
    render: gt("Video rendering"),
    publish: gt("Publish scenes"),
    export: gt("Export video"),
  };
  const stageLabel = stage && labels[stage];
  const retry = progress.state === "failed" || progress.state === "unfinished";
  return (
    <div className="flex flex-wrap items-start gap-2.5 border-b border-border px-4 py-3">
      {working ? <Spinner size="sm" aria-hidden="true" /> : null}
      <div className="min-w-0 flex-1 space-y-1">
        <div role="status" className="text-sm font-medium">
          {working ? (
            stageLabel ? (
              progress.completed ? (
                gt("Last completed step: {step}", { step: stageLabel })
              ) : (
                gt("In progress: {step}", { step: stageLabel })
              )
            ) : (
              gt("Agent is working on your video…")
            )
          ) : progress.state === "waiting" ? (
            <T>Agent is waiting for your response in chat.</T>
          ) : progress.state === "failed" ? (
            <T>Video generation stopped with an error.</T>
          ) : (
            <T>The run ended before the video was ready.</T>
          )}
        </div>
        {progress.steps?.length ? (
          <ol className="flex flex-wrap gap-1.5 pt-1 text-xs">
            {progress.steps.map(({ stage: key, status }) => (
              <li
                key={key}
                className={cn(
                  "flex items-center gap-1 rounded-md border px-2 py-1",
                  status === "failed"
                    ? "border-destructive/30 text-destructive"
                    : status === "completed"
                      ? "border-border text-muted-foreground"
                      : "border-mewq-accent/40 bg-mewq-accent/10 text-mewq-accent",
                )}
              >
                {status === "completed" ? (
                  <CheckIcon className="size-3" aria-label={gt("Completed")} />
                ) : status === "failed" ? (
                  <CircleAlertIcon className="size-3" aria-label={gt("Failed")} />
                ) : (
                  <span className="size-1.5 rounded-full bg-current" />
                )}
                {labels[key]}
              </li>
            ))}
          </ol>
        ) : null}
        {retry ? (
          <p className="text-xs text-muted-foreground">
            <T>Review the chat, then continue from the last step.</T>
          </p>
        ) : null}
      </div>
      {retry ? (
        <Button size="xs" variant="outline" onClick={onRetry}>
          <T>Continue with Agent</T>
        </Button>
      ) : null}
    </div>
  );
}

export function MewqStoryboardPanel(props: WorkspaceProps) {
  const {
    threadRef,
    cwd,
    draft,
    workspaceRevision,
    mode = "create",
    protocol,
    onMode,
    onAddInstruction,
    templateSelected,
    creationProgress,
    creationSetup,
    focusSetup,
    chatToggle,
    expandedPreview,
    onCreationPhase,
    target,
    onTarget,
  } = props;
  const gt = useGT();
  const resolve = useMessages();
  const directory = motionSessionDirectory(scopeMotionWorkspace(threadRef.threadId, target));
  const [previousCut, setPreviousCut] = useState<{ applied: string; base: string }>();
  const flushCurrentEditRef = useRef<(() => Promise<boolean>) | null>(null);
  const query = useMotionWorkspace(
    threadRef,
    cwd,
    !draft && protocol === MOTION_PROTOCOL_VERSION,
    workspaceRevision,
    target,
  );
  const manifest = query.data?.manifest ? parseMotionManifest(query.data.manifest) : null;
  const canEdit = manifest?.workflow?.stage === "post";
  const hasCompleteVideo =
    Boolean(manifest?.masterPath) ||
    (Boolean(manifest?.scenes.length) && manifest?.scenes.every((scene) => scene.relativePath));
  const activeVideoStep = creationProgress?.steps?.some((step) => step.status === "running");
  const currentProgress =
    mode === "create" &&
    (!hasCompleteVideo || activeVideoStep) &&
    query.data?.storage.available !== false
      ? creationProgress
      : null;
  const hasScenes = Boolean(manifest?.scenes.length);
  const creationPhase: MotionCreationPhase = currentProgress
    ? "producing"
    : hasScenes
      ? "preview"
      : "preparing";
  const inlinePreview = mode === "create" && !expandedPreview && !focusSetup;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The host places its creation controls using the completed workspace read.
  useEffect(() => {
    if (mode === "create") onCreationPhase?.(creationPhase);
  }, [mode, onCreationPhase, creationPhase]);
  const run = useAtomCommand(timelineCommand, { reportFailure: false });
  const [notice, setNotice] = useState("");
  const [boardRevision, setBoardRevision] = useState(0);
  const [importing, setImporting] = useState(false);
  const [quickExport, setQuickExport] = useState<{ workspace: string; timeline: string } | null>(
    null,
  );
  async function importLegacy() {
    setImporting(true);
    setNotice("");
    const result = await run({
      environmentId: threadRef.environmentId,
      input: { cwd, threadId: threadRef.threadId, action: { type: "importLegacy" } },
    });
    setImporting(false);
    if (result._tag === "Failure")
      setNotice(
        thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
          gt("Timeline operation failed."),
      );
    else query.refresh();
  }
  return (
    <PreviewPanelShell
      mode={inlinePreview ? "inline" : "embedded"}
      widthStorageKey="mewq:motion-panel-width"
      defaultWidth={700}
      className={inlinePreview ? "hidden bg-mewq-studio lg:flex" : "flex-1 bg-mewq-studio"}
    >
      <aside
        aria-label={gt("Motion workspace")}
        className="@container flex min-h-0 flex-1 flex-col"
      >
        <header className="flex min-h-[var(--workspace-topbar-height)] shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-1 wco:pr-(--workspace-native-controls-inset)">
          {onTarget && !draft && protocol === MOTION_PROTOCOL_VERSION ? (
            <MewqVideoBoard
              thread={threadRef}
              cwd={cwd}
              current={target}
              mode={mode === "reference" ? "create" : mode}
              fallbackTitle={manifest?.title ?? gt("Motion workspace")}
              revision={JSON.stringify([workspaceRevision, target, boardRevision])}
              beforeChange={() => flushCurrentEditRef.current?.() ?? Promise.resolve(true)}
              onTarget={onTarget}
            />
          ) : (
            <h1 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
              <ClapperboardIcon className="size-4 shrink-0 text-mewq-accent" />
              <span className="truncate">{manifest?.title ?? gt("Motion workspace")}</span>
            </h1>
          )}
          {onMode ? (
            <div
              className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-lg border border-(--mewq-divider) bg-mewq-inspector p-1 @max-xl:order-last @max-xl:w-full @max-md:grid @max-md:grid-cols-2 [-webkit-app-region:no-drag]"
              role="group"
              aria-label={gt("Motion workspace")}
            >
              <Button
                size="xs"
                variant={mode === "create" ? "motion" : "ghost"}
                aria-pressed={mode === "create"}
                onClick={() => onMode("create")}
              >
                <T>Create</T>
              </Button>
              <Button
                size="xs"
                variant={mode === "edit" ? "motion" : "ghost"}
                aria-pressed={mode === "edit"}
                disabled={!canEdit}
                onClick={() => onMode("edit")}
              >
                <T>Edit video</T>
              </Button>
              <Button
                size="xs"
                variant={mode === "grade" ? "motion" : "ghost"}
                aria-pressed={mode === "grade"}
                disabled={!canEdit}
                onClick={() => onMode("grade")}
              >
                <T>Color grading</T>
              </Button>
              <Button
                size="xs"
                variant={mode === "reference" ? "motion" : "ghost"}
                aria-pressed={mode === "reference"}
                onClick={() => onMode("reference")}
              >
                <T>Reference remake</T>
              </Button>
            </div>
          ) : null}
          {chatToggle ? (
            <div className="shrink-0 [-webkit-app-region:no-drag]">{chatToggle}</div>
          ) : null}
          {!draft ? (
            <div className="shrink-0 [-webkit-app-region:no-drag]">
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt("Refresh storyboard")}
                onClick={() => void query.refresh()}
              >
                <RotateCcwIcon />
              </Button>
            </div>
          ) : null}
        </header>
        {mode === "reference" ? (
          <MewqReference
            key={props.referenceDraftKey}
            modelSlot={props.referenceModelSlot}
            onAnalyzeStyle={props.onAnalyzeStyle}
            maxBytes={props.referenceMaxBytes ?? null}
            draftKey={props.referenceDraftKey ?? null}
            inactive={Boolean(props.inactive)}
            send={onAddInstruction}
            onGenerate={props.onGenerateReference}
          />
        ) : (
          <>
            {mode === "create" && props.lookSlot ? (
              <div className="shrink-0 px-3">{props.lookSlot}</div>
            ) : null}
            {manifest?.masterPath && mode === "create" ? (
              <div className="shrink-0 border-b border-border px-4 py-2">
                <MewqExtractTemplateDialog
                  videoPath={manifest.masterPath}
                  onAddInstruction={onAddInstruction}
                  disabled={Boolean(props.creationBusy)}
                />
              </div>
            ) : null}
            {!draft && protocol !== MOTION_PROTOCOL_VERSION ? (
              <p role="status" className="border-b border-border p-3 text-xs text-muted-foreground">
                <T>Restart MewQ Motion to connect to the updated video service.</T>
              </p>
            ) : null}
            {currentProgress ? (
              <CreationStatus
                progress={currentProgress}
                onRetry={() =>
                  onAddInstruction(
                    gt(
                      "Continue the previous video task. Inspect the work already saved, retry the failed or missing step, and publish the finished video and its scene ranges.",
                    ),
                  )
                }
              />
            ) : null}
            {manifest && manifest.scenes.length > 0 ? (
              <TimelineEditor
                key={JSON.stringify([
                  threadRef.environmentId,
                  threadRef.threadId,
                  cwd,
                  target,
                  manifest.workflow?.revisionId,
                  manifest.workflow?.timelineId,
                ])}
                {...props}
                manifest={manifest}
                snapshot={query.data}
                directory={directory}
                previousCut={
                  previousCut?.applied === manifest.workflow?.timelineId
                    ? previousCut?.base
                    : undefined
                }
                onApplied={setPreviousCut}
                flushCurrentEditRef={flushCurrentEditRef}
                onDeliveryReady={() => setBoardRevision((value) => value + 1)}
                openExport={
                  quickExport?.workspace === directory &&
                  quickExport.timeline === manifest.workflow?.timelineId
                }
                onOpenExport={(timeline) => setQuickExport({ workspace: directory, timeline })}
                onCloseExport={() => setQuickExport(null)}
                refreshManifest={query.refresh}
              />
            ) : creationSetup &&
              mode === "create" &&
              !currentProgress &&
              !query.isPending &&
              query.data?.storage.available !== false ? (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto">{creationSetup}</div>
                {query.data?.hasLegacyProject && !draft ? (
                  <div className="shrink-0 px-3 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={importing}
                      onClick={() => void importLegacy()}
                    >
                      <T>Import legacy project</T>
                    </Button>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="grid min-h-0 flex-1 place-items-center p-5">
                <div className="grid justify-items-center gap-3 text-center">
                  <ClapperboardIcon className="size-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    {query.data?.storage.available === false ? (
                      <T>The Motion work folder is unavailable.</T>
                    ) : query.isPending ? (
                      <T>Loading storyboard…</T>
                    ) : templateSelected && !currentProgress ? (
                      <T>
                        Fill in the template and select Generate video. The preview and scenes will
                        appear here.
                      </T>
                    ) : currentProgress ? (
                      <T>The preview will appear here after Agent publishes the video.</T>
                    ) : (
                      <T>Your scenes will appear here.</T>
                    )}
                  </p>
                  {query.data?.hasLegacyProject && !draft ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={importing}
                      onClick={() => void importLegacy()}
                    >
                      <T>Import legacy project</T>
                    </Button>
                  ) : null}
                  {!templateSelected &&
                  !currentProgress &&
                  !query.isPending &&
                  query.data?.storage.available !== false ? (
                    <Button
                      size="sm"
                      variant="motion"
                      onClick={() => onAddInstruction(gt("Create an animation from a brief"))}
                    >
                      <T>Create an animation from a brief</T>
                    </Button>
                  ) : null}
                  {notice ? (
                    <span role="status" className="text-xs text-muted-foreground">
                      {notice}
                    </span>
                  ) : null}
                </div>
              </div>
            )}
          </>
        )}
      </aside>
    </PreviewPanelShell>
  );
}

interface RevisionRequest {
  readonly id: string;
  readonly scenes: readonly MotionScene[];
  readonly sent: boolean;
  readonly reviewMarks?: readonly MotionReviewMark[];
}

function readTimelineView(key: string): { frame: number; selection: readonly string[] | null } {
  try {
    const value = JSON.parse(localStorage.getItem(`${key}:view`) ?? "null");
    if (value && Number.isFinite(value.frame) && value.frame >= 0)
      return {
        frame: value.frame,
        selection: Array.isArray(value.selection)
          ? value.selection.filter((id: unknown) => typeof id === "string")
          : null,
      };
  } catch {
    // Missing browser preferences never block opening the actual edit.
  }
  return { frame: 0, selection: null };
}

function TimelineEditor({
  threadRef,
  cwd,
  draft,
  inactive,
  referenceDraftKey,
  referenceProjectKey,
  onAddInstruction,
  manifest,
  snapshot,
  directory,
  protocol,
  mode = "create",
  onMode,
  creationBusy,
  target,
  previousCut,
  onApplied,
  flushCurrentEditRef,
  workspaceRevision,
  onDeliveryReady,
  onTarget,
  refreshManifest,
  openExport,
  onOpenExport,
  onCloseExport,
}: WorkspaceProps & {
  manifest: MotionManifest;
  snapshot: MotionWorkspaceSnapshot | null;
  directory: string;
  previousCut: string | undefined;
  onApplied: (cut: { applied: string; base: string }) => void;
  flushCurrentEditRef: RefObject<(() => Promise<boolean>) | null>;
  onDeliveryReady: () => void;
  refreshManifest: () => Promise<void>;
  openExport: boolean;
  onOpenExport: (timeline: string) => void;
  onCloseExport: () => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const canExport = useEnvironmentScope(threadRef.environmentId, AuthFilesystemWriteScope);
  const run = useAtomCommand(timelineCommand, { reportFailure: false });
  const openFolder = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const workflow = manifest.workflow;
  const commandPending = useRef(false);
  const recoveryKey = `mewq-edit:${JSON.stringify([threadRef.environmentId, threadRef.threadId, cwd, ...(target && (target.videoId !== "legacy" || target.videoRevisionId !== "initial") ? [target] : []), workflow?.revisionId, workflow?.timelineId])}`;
  const [edits, setEdits] = useState<MotionTimeline | null>(() =>
    workflow?.stage === "post" ? recoverMotionEdit(recoveryKey) : null,
  );
  const [autosave] = useState(() =>
    createMotionAutosave(recoveryKey, async (timeline) => {
      const result = await run({
        environmentId: threadRef.environmentId,
        input: {
          cwd,
          threadId: threadRef.threadId,
          ...target,
          action: { type: "save", timeline, ...(workflow && { revisionId: workflow.revisionId }) },
        },
      });
      return result._tag === "Success" && result.value.type === "saved";
    }),
  );
  const saveStatus = useSyncExternalStore(autosave.subscribe, autosave.getStatus);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Register the mounted timeline's autosave flush for video switching.
  useEffect(() => {
    const flush = () => (commandPending.current ? Promise.resolve(false) : autosave.flush());
    flushCurrentEditRef.current = flush;
    return () => {
      if (flushCurrentEditRef.current === flush) flushCurrentEditRef.current = null;
    };
  }, [flushCurrentEditRef, autosave]);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [confirmFreshCut, setConfirmFreshCut] = useState<"edit" | "export" | null>(null);
  const [exportHandle] = useState(createMotionExportHandle);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drains the session's write queue on navigation and close.
  useEffect(() => {
    const save = () => void autosave.flush();
    const recovered = workflow?.stage === "post" ? recoverMotionEdit(recoveryKey) : null;
    if (recovered) autosave.schedule(recovered);
    window.addEventListener("pagehide", save);
    const saveWhenHidden = () => {
      if (document.hidden) save();
    };
    document.addEventListener("visibilitychange", saveWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", saveWhenHidden);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [autosave, recoveryKey, workflow?.stage]);
  const [whole, setWhole] = useState(false);
  const [restoredView] = useState(() => readTimelineView(recoveryKey));
  const [selection, setSelection] = useState<readonly string[] | null>(restoredView.selection);
  const [frame, setFrame] = useState(restoredView.frame);
  const [history, setHistory] = useState(emptyHistory);
  const editorRef = useRef<HTMLDivElement>(null);
  const saveView = useEffectEvent(() => {
    try {
      localStorage.setItem(`${recoveryKey}:view`, JSON.stringify({ frame, selection }));
    } catch {
      /* The current edit still saves to the project folder. */
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Save playback and selection preferences on navigation or close.
  useEffect(() => {
    window.addEventListener("pagehide", saveView);
    return () => {
      window.removeEventListener("pagehide", saveView);
      saveView();
    };
  }, []);
  const [seekId, setSeekId] = useState(0);
  const [playing, setPlaying] = useState(false);
  if (inactive && playing) setPlaying(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [proxy, setProxy] = useState<{ key: string; path: string } | null>(null);
  const [gradePreview, setGradePreview] = useState<{ id: string; grade: MotionGrade } | null>(null);
  const [presetPreview, setPresetPreview] = useState<MotionGrade | null>(null);
  const [originalColor, setOriginalColor] = useState(false);
  const [colorScopesOpen, setColorScopesOpen] = useState(false);
  const [pickingColor, setPickingColor] = useState(false);
  const [hslBand, setHslBand] = useState<MotionHslBand>("red");
  const [gradeFallback, setGradeFallback] = useState(false);
  const [activity, setActivity] = useState<MotionTimelineCommand["action"]["type"] | null>(null);
  const [notice, setNotice] = useState("");
  const [audioLane, setAudioLane] = useState<MotionImportedAudioLane | null>(null);
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const [selectedCaption, setSelectedCaption] = useState<string | null>(null);
  const [versions, setVersions] = useState<readonly string[] | null>(null);
  const [sceneDrafts, setSceneDrafts] = useState<ReadonlyMap<string, SceneDraft>>(() => new Map());
  const [revision, setRevision] = useState<RevisionRequest | null>(null);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [reviewMarkDraft, setReviewMarkDraft] = useState<{
    anchor: Pick<MotionReviewMark, "sceneId" | "sceneFrame" | "mediaPath">;
    at: number;
  }>();
  const [savedReviewMarks, setSavedReviewMarks] = useState<{
    snapshot: MotionWorkspaceSnapshot | null;
    marks: readonly MotionReviewMark[];
  }>();
  const [savingReviewMark, setSavingReviewMark] = useState(false);
  const reviewRequest = useRef(false);
  const [compare, setCompare] = useState<{
    id: string;
    original: boolean;
    time: number;
    wipe?: boolean;
  } | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const chooserLane = useRef<MotionImportedAudioLane>("voice");
  const batchReview = useRef<HTMLElement>(null);
  const reviewHeading = useId();
  const revisionAccordion = useId();

  const creating = mode === "create" || workflow?.stage !== "post";
  const canRun = !draft && protocol === MOTION_PROTOCOL_VERSION;
  const production = resolveTimeline(manifest, edits ?? snapshot?.timeline, true);
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<MotionEditProposal>();
  const [showProposal, setShowProposal] = useState(false);
  const incomingId = creating ? undefined : snapshot?.editProposalId;
  const requestPendingEdit = useStableCallback((signal: AbortSignal) =>
    run(
      {
        environmentId: threadRef.environmentId,
        input: {
          cwd,
          threadId: threadRef.threadId,
          ...target,
          action: { type: "readEditProposal" },
        },
      },
      { signal },
    ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch a newly staged edit when the host reports its ID, without polling.
  useEffect(() => {
    if (!incomingId || !canRun) return;
    const controller = new AbortController();
    void requestPendingEdit(controller.signal).then((result) => {
      if (
        controller.signal.aborted ||
        result._tag !== "Success" ||
        result.value.type !== "editProposal" ||
        result.value.proposal?.id !== incomingId ||
        result.value.proposal.baseTimelineId !== workflow?.timelineId ||
        commandPending.current ||
        autosave.getStatus() === "pending" ||
        autosave.getStatus() === "saving" ||
        autosave.getStatus() === "failed"
      )
        return;
      setShowProposal(false);
      setProposal(result.value.proposal);
    });
    return () => controller.abort();
  }, [incomingId, canRun, requestPendingEdit, autosave, workflow?.timelineId]);
  const [staleProposal, setStaleProposal] = useState<string>();
  const conflict =
    proposal && (proposal.baseTimelineId !== workflow?.timelineId || proposal.id === staleProposal);
  const previewing = !creating && showProposal && !conflict && !!proposal;
  const timeline = creating
    ? resolveTimeline(manifest, undefined, whole)
    : previewing
      ? resolveTimeline(manifest, proposal.timeline, true)
      : production;
  function compareProposal(show: boolean) {
    setPlaying(false);
    setGradePreview(null);
    setPresetPreview(null);
    setOriginalColor(false);
    setPickingColor(false);
    setShowProposal(show);
    setSeekId((id) => id + 1);
  }
  const audioClips = timelineAudio(timeline);
  const audioAnalysis = useMotionAudioAnalysis(threadRef, cwd, target, canRun, audioClips);
  const adjustments = timeline.adjustments ?? noAdjustments;
  const placed = placeTimelineClips(timeline.video);
  const total = placed.at(-1)?.end ?? 0;
  const captions = creating
    ? []
    : placeMotionCaptions(timeline.captions ?? [], timeline.audio, total);
  const precisePosition = Math.min(frame, total);
  const position = Math.round(precisePosition);
  const located = locateTimelineFrame(placed, precisePosition);
  const active = selection?.filter(
    (id) =>
      placed.some(({ clip }) => clip.id === id) ||
      audioClips.some((item) => item.id === id) ||
      adjustments.some((item) => item.id === id),
  );
  const selectionIds =
    active?.length === 0 && selection?.length
      ? placed[0]
        ? [placed[0].clip.id]
        : []
      : (active ?? (placed[0] ? [placed[0].clip.id] : []));
  const selected = new Set(selectionIds);
  const scenes = new Map(manifest.scenes.map((scene) => [scene.id, scene]));
  const reviewMarks =
    savedReviewMarks?.snapshot === snapshot
      ? savedReviewMarks.marks
      : (snapshot?.reviewMarks ?? []);
  const visibleReviewMarks = reviewMarks.map((mark) => {
    const scene = scenes.get(mark.sceneId);
    return {
      mark,
      title: scene?.title ?? mark.sceneId,
      frame: reviewMarkTimelineFrame(manifest, placed, mark),
      current:
        scene?.relativePath === mark.mediaPath &&
        mark.sceneFrame < Math.round(scene.seconds * MOTION_FPS),
    };
  });
  const clip = placed.find(({ clip }) => clip.id === selectionIds.at(-1));
  const selectedScene = clip && scenes.get(clip.clip.sceneId);
  const clipTitle = clip?.clip.media?.title ?? selectedScene?.title ?? manifest.title;
  const audio = audioClips.find(({ id }) => id === selectionIds.at(-1));
  const adjustment = adjustments.find(({ id }) => id === selectionIds.at(-1));
  const clipGrade =
    clip?.clip.grade ??
    (clip && (clip.clip.brightness !== undefined || clip.clip.saturation !== undefined)
      ? {
          brightness: clip.clip.brightness ?? 0,
          saturation: clip.clip.saturation ?? 1,
        }
      : undefined);
  const gradeTarget = adjustment?.grade ?? (clip ? (clipGrade ?? neutralGrade) : undefined);
  const gradeTargetId = adjustment?.id ?? clip?.clip.id;
  const comparingOriginal = mode === "grade" && originalColor;
  const scopesVisible = mode === "grade" && colorScopesOpen;
  const presetClip = clip ?? located;
  const presetRange =
    adjustment && adjustment.startFrame < total
      ? { startFrame: adjustment.startFrame, endFrame: Math.min(adjustment.endFrame, total) }
      : presetClip && { startFrame: presetClip.start, endFrame: presetClip.end };
  const discontinuous = placed.some(({ clip }, index) => {
    const before = placed[index - 1]?.clip;
    return (
      before &&
      (clip.media?.path !== before.media?.path ||
        (clip.media?.startFrame ?? 0) + clip.inFrame !==
          (before.media?.startFrame ?? 0) + before.outFrame)
    );
  });
  const bakeGrade = gradeFallback && !comparingOriginal;
  const previewKey =
    !creating &&
    canRun &&
    total > 0 &&
    timeline.video.every((item) => item.media) &&
    (discontinuous ||
      timeline.audio.length > 0 ||
      timeline.sourceAudioDetached ||
      bakeGrade ||
      timeline.video.some(({ framing }) => framing !== undefined))
      ? JSON.stringify([
          timeline.video.map(({ media, inFrame, outFrame, framing }) => [
            media,
            inFrame,
            outFrame,
            framing,
          ]),
          timeline.audio,
          timeline.sourceVolume,
          timeline.sourceAudioDetached,
          bakeGrade && [timeline.video.map(({ grade }) => grade), timeline.adjustments],
        ])
      : null;
  const proxyPath = previewKey && proxy?.key === previewKey ? proxy.path : null;
  const buildProxy = useEffectEvent(async (key: string, signal: AbortSignal) => {
    const result = await run(
      {
        environmentId: threadRef.environmentId,
        input: {
          cwd,
          threadId: threadRef.threadId,
          ...target,
          action: { type: "preview", timeline, bakeGrade },
        },
      },
      { signal },
    );
    if (!signal.aborted && result._tag === "Success" && result.value.type === "preview")
      setProxy({ key, path: result.value.relativePath });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- builds an external media proxy for the committed edit
  useEffect(() => {
    if (!previewKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void buildProxy(previewKey, controller.signal), 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [previewKey]);

  const paths = [
    ...new Set(
      [
        ...manifest.scenes.flatMap(({ relativePath, thumbnailPath }) => [
          relativePath,
          thumbnailPath,
        ]),
        ...timeline.video.map(({ media }) => media?.path),
        ...timeline.audio.map(({ path }) => path),
        ...(manifest.batch?.candidates.map(({ relativePath }) => relativePath) ?? []),
        proxyPath,
      ].filter((path): path is string => Boolean(path?.startsWith(directory + "/renders/"))),
    ),
  ];
  const signed = useAssetUrls(
    threadRef.environmentId,
    paths.map((path) => ({ _tag: "media-file" as const, threadId: threadRef.threadId, path })),
  );
  const urls = new Map(paths.map((path, index) => [path, signed[index] ?? null]));

  function seek(next: number) {
    setFrame(Math.min(Math.max(0, next), total));
    setSeekId((id) => id + 1);
  }

  function saveEdit(edit: MotionTimeline) {
    if (proposal) setStaleProposal(proposal.id);
    setEdits(edit);
    autosave.schedule(edit);
    setPlaying(false);
    setSeekId((id) => id + 1);
    setNotice("");
  }

  function currentStep(): EditStep {
    return { timeline: production, selection, frame: precisePosition };
  }

  function commit(edit: MotionTimeline) {
    if (previewing || workflow?.stage !== "post" || commandPending.current) return;
    if (edit === timeline) return;
    setHistory({ undo: [...history.undo.slice(-99), currentStep()], redo: [] });
    saveEdit(edit);
  }

  function update(change: Partial<MotionTimeline>) {
    commit({ ...production, ...change });
  }

  const updateCaptions = useStableCallback(
    (apply: (items: readonly MotionCaption[]) => readonly MotionCaption[]) => {
      if (previewing || workflow?.stage !== "post" || commandPending.current) return false;
      const current = production.captions ?? [];
      const next = apply(current);
      if (next === current) return false;
      update({ captions: next });
      return true;
    },
  );

  async function generateCaptions(action: MotionTranscribeCaptions, signal: AbortSignal) {
    const result = await run(
      {
        environmentId: threadRef.environmentId,
        input: { cwd, threadId: threadRef.threadId, ...target, action },
      },
      { signal },
    );
    if (result._tag === "Failure") {
      throw new Error(
        thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
          gt("Timeline operation failed."),
      );
    }
    if (result.value.type !== "captions") throw new Error(gt("Timeline operation failed."));
    return result.value.captions;
  }

  function choose(id: string, gesture: MotionSelectionGesture, lane: readonly string[]) {
    if (gesture === "toggle") {
      setSelection((snapshotIds) => {
        const current = snapshotIds ?? selectionIds;
        return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      });
      return;
    }
    const anchor = selectionIds[0];
    if (gesture === "single" || !anchor) {
      setSelection([id]);
      return;
    }
    const start = lane.indexOf(anchor);
    const end = lane.indexOf(id);
    setSelection(
      start !== -1 && end !== -1
        ? [
            anchor,
            ...lane
              .slice(Math.min(start, end), Math.max(start, end) + 1)
              .filter((item) => item !== anchor && item !== id),
            ...(anchor === id ? [] : [id]),
          ]
        : [...new Set([...selected, id])],
    );
  }

  function selectVideo(item: PlacedTimelineClip, gesture: MotionSelectionGesture = "single") {
    choose(
      item.clip.id,
      gesture,
      placed.map(({ clip }) => clip.id),
    );
  }

  function selectSceneClip(scene: MotionScene) {
    for (const item of placed) {
      const { clip } = item;
      const media = clip.media;
      const onMaster =
        media && media.path === manifest.masterPath && scene.startFrame !== undefined;
      if (!onMaster && !(media ? media.path === scene.relativePath : clip.sceneId === scene.id)) {
        continue;
      }
      const clipStart = (media?.startFrame ?? 0) + clip.inFrame;
      const clipEnd = (media?.startFrame ?? 0) + clip.outFrame;
      const sceneStart = onMaster ? scene.startFrame! : 0;
      const sceneEnd = sceneStart + Math.round(scene.seconds * MOTION_FPS);
      if (clipStart < sceneEnd && sceneStart < clipEnd) {
        choose(clip.id, "single", []);
        return;
      }
    }
  }

  function moveVideo(source: string, target: string) {
    if (creating) return;
    const from = timeline.video.findIndex(({ id }) => id === source);
    const to = timeline.video.findIndex(({ id }) => id === target);
    if (from < 0 || to < 0 || from === to) return;
    const video = [...timeline.video];
    const moved = video[from]!;
    video.splice(from, 1);
    video.splice(to, 0, moved);
    update({ video });
    setSelection([source]);
  }
  const shortcuts = [
    { mode: "frames", label: gt("Auto color") },
    { mode: "beats", label: gt("Sync to music") },
    { mode: "quality", label: gt("Check final cut") },
  ] as const;

  async function requestProposal(shortcut?: (typeof shortcuts)[number]) {
    const request = shortcut?.label ?? instruction.trim();
    if (commandPending.current || previewing || !canRun || !request) return;
    setPlaying(false);
    commandPending.current = true;
    setActivity("save");
    try {
      if (!(await autosave.flush())) return;
      onAddInstruction(
        [
          [
            "First call mewq_motion_inspect_edit with expectedTimelineId set to timelineId. Use the selection and playhead as context and preserve manual edits.",
            shortcut
              ? `Then call mewq_motion_analyze_edit with the inspected baseToken and mode "${shortcut.mode}".`
              : "When needed, call mewq_motion_analyze_edit with the inspected baseToken and mode frames, beats or quality.",
            "For frames, use JPEGs and measurements to guide grading. Omit frames for 1-6 time-spaced samples or pass frames as an array of output timeline frame numbers at 30 fps.",
            "For beats, review global music beats and suggested snapped trim operations before aligning cuts. For quality, report issues in the post-production preview.",
            "For supported changes or justified fixes call mewq_motion_propose_edit with the same baseToken. Never blindly remove content. Do not apply changes or edit files.",
          ].join(" "),
          JSON.stringify({
            mode,
            timelineId: workflow?.timelineId,
            selectionIds,
            frame: position,
            instruction: request,
          }),
        ].join("\n"),
        "revision",
      );
    } finally {
      commandPending.current = false;
      setActivity(null);
    }
  }
  async function command(
    action: MotionTimelineCommand["action"],
    options?: { lane?: MotionImportedAudioLane | undefined; exportAfterApproval?: boolean },
  ) {
    if (
      commandPending.current ||
      !canRun ||
      (previewing &&
        !["readEditProposal", "applyEditProposal", "discardEditProposal"].includes(action.type))
    )
      return;
    commandPending.current = true;
    setActivity(action.type);
    setNotice("");
    await (async () => {
      if (
        [
          "export",
          "readEditProposal",
          "applyEditProposal",
          "openVersion",
          "resumeCreation",
          "forkVideoRevision",
          "newTimeline",
          "moveStorage",
        ].includes(action.type) &&
        !(await autosave.flush())
      )
        return;
      const result = await run({
        environmentId: threadRef.environmentId,
        input: { cwd, threadId: threadRef.threadId, ...target, action },
      });
      if (result._tag === "Failure") {
        const reason = thrownErrorMessage(squashAtomCommandFailure(result), resolve);
        if (
          action.type === "applyEditProposal" &&
          /stale|changed|conflict|outdated|no longer|mismatch/i.test(reason ?? "")
        ) {
          compareProposal(false);
          setStaleProposal(action.proposalId);
        }
        setNotice(reason ?? gt("Timeline operation failed."));
        return;
      }
      const value = result.value;
      switch (value.type) {
        case "editProposal":
          compareProposal(false);
          setProposal(value.proposal);
          if (value.applied) {
            if (proposal && value.applied.id)
              onApplied({ base: proposal.baseTimelineId, applied: value.applied.id });
            setHistory(emptyHistory);
            setEdits(value.applied);
            setSelection(null);
            setVersions(null);
            await refreshManifest();
          } else if (!value.proposal && action.type === "readEditProposal")
            setNotice(gt("No proposal yet. Refresh after the assistant replies."));
          break;
        case "audio": {
          const asset = value.asset;
          const startFrame = Math.min(position, MOTION_MAX_FRAMES - 1);
          const item: MotionAudioClip = {
            ...asset,
            id: randomUUID(),
            lane: options?.lane ?? "voice",
            startFrame,
            inFrame: 0,
            outFrame: Math.min(asset.frames, MOTION_MAX_FRAMES - startFrame),
            volume: 1,
          };
          update({ audio: [...production.audio, item] });
          setSelection([item.id]);
          setAudioLane(null);
          break;
        }
        case "exported":
          setEdits((current) => ({
            ...(current ?? production),
            lastExportPath: value.relativePath,
          }));
          void refreshManifest();
          setNotice(gt("MP4 export complete."));
          break;
        case "saved":
          if (action.type === "prepareCreationMaster") {
            await refreshManifest();
            setWhole(true);
            setSelection(null);
          } else {
            void refreshManifest();
            setNotice(gt("Timeline saved."));
          }
          break;
        case "creationSplit": {
          await refreshManifest();
          setWhole(false);
          setSelection([
            `scene-${manifest.scenes.findIndex(({ id }) => id === (action.type === "splitCreationScene" ? action.sceneId : "")) + 1}-${value.sceneId}`,
          ]);
          setPlaying(false);
          seek(position);
          break;
        }
        case "versions":
          setVersions(value.ids);
          break;
        case "version":
          setHistory(emptyHistory);
          setEdits(value.timeline);
          setSelection(null);
          setPlaying(false);
          setSeekId((id) => id + 1);
          void refreshManifest();
          break;
        case "workflow":
          setConfirmReturn(false);
          setConfirmFreshCut(null);
          setVersions(null);
          await refreshManifest();
          if (action.type === "finalizeCreation") {
            if (options?.exportAfterApproval && value.workflow.timelineId)
              onOpenExport(value.workflow.timelineId);
            onMode?.("edit");
          }
          if (action.type === "resumeCreation") onMode?.("create");
          break;
        case "workspace":
          await refreshManifest();
          break;
        case "videoBoard":
          if (value.selected) onTarget?.(value.selected, "create");
          break;
        case "videoLibrary":
        case "captions":
        case "delivery":
        case "personalTemplates":
          break;
        case "preview":
          break;
      }
    })().finally(() => {
      commandPending.current = false;
      setActivity(null);
    });
  }

  async function startEdit(wholeSource: boolean) {
    await command({ type: "newTimeline", master: wholeSource });
  }

  function importAudio(lane: MotionImportedAudioLane) {
    chooserLane.current = lane;
    if (window.desktopBridge && primaryEnvironmentId === threadRef.environmentId)
      chooser.current?.click();
    else setAudioLane(lane);
  }

  function removeSelected() {
    commit(removeTimelineClips(timeline, selected));
    setSelection([]);
  }

  function removeColorTracks(ids: readonly string[]) {
    if (creating || editBusy || !ids.length) return;
    const removed = new Set(ids);
    update({ adjustments: adjustments.filter(({ id }) => !removed.has(id)) });
    setSelection(selectionIds.filter((id) => !removed.has(id)));
  }

  function applyGrade(grade: MotionGrade) {
    if (adjustment)
      update({
        adjustments: adjustments.map((item) =>
          item.id === adjustment.id ? { ...item, grade } : item,
        ),
      });
    else if (clip)
      update({
        video: timeline.video.map((item) => (item.id === clip.clip.id ? { ...item, grade } : item)),
      });
  }

  function addColorTrack(preset?: MotionGradePreset) {
    if (!canAddColorTrack) return;
    const start = Math.min(position, total - 1);
    const range =
      preset && presetRange
        ? presetRange
        : {
            startFrame: start,
            endFrame: Math.min(total, start + Math.min(2 * MOTION_FPS, Math.ceil(total / 2))),
          };
    const item: MotionAdjustment = {
      id: randomUUID(),
      ...range,
      ...(preset && { presetId: preset.id }),
      grade: preset?.grade ?? {},
    };
    update({ adjustments: [...adjustments, item] });
    setSelection([item.id]);
    setOriginalColor(false);
    setGradePreview(null);
    setPresetPreview(null);
    if (position < item.startFrame || position >= item.endFrame) seek(item.startFrame);
    if (mode !== "grade") onMode?.("grade");
  }

  function editAdjustment(id: string, start: number, end: number, trim: boolean) {
    const item = adjustments.find((candidate) => candidate.id === id);
    if (!item || !total || editBusy) return;
    const startFrame = Math.max(0, Math.min(start, total - 1));
    const endFrame = Math.max(startFrame + 1, Math.min(end, total));
    const offset = trim ? startFrame - item.startFrame : 0;
    const length = endFrame - startFrame;
    if (startFrame !== item.startFrame || endFrame !== item.endFrame)
      update({
        adjustments: adjustments.map((candidate) =>
          candidate.id === id
            ? {
                ...item,
                startFrame,
                endFrame,
                grade:
                  trim || length !== item.endFrame - item.startFrame
                    ? trimMotionGrade(item.grade, offset, length)
                    : item.grade,
              }
            : candidate,
        ),
      });
    setSelection([id]);
  }

  function storeSceneDraft(id: string, value: SceneDraft) {
    setSceneDrafts((drafts) => new Map(drafts).set(id, value));
  }

  const revisionScenes = (() => {
    const affected = new Set<string>();
    if (!manifest.published) return [];
    for (const { clip: item } of placed) {
      if (!selected.has(item.id)) continue;
      if (!manifest.masterPath || item.media?.path !== manifest.masterPath) {
        if (scenes.has(item.sceneId)) affected.add(item.sceneId);
        continue;
      }
      const start = (item.media?.startFrame ?? 0) + item.inFrame;
      const end = (item.media?.startFrame ?? 0) + item.outFrame;
      for (const cut of manifest.scenes) {
        if (
          cut.startFrame !== undefined &&
          start < cut.startFrame + Math.round(cut.seconds * MOTION_FPS) &&
          end > cut.startFrame
        )
          affected.add(cut.id);
      }
    }
    return manifest.scenes.filter(({ id }) => affected.has(id));
  })();
  function startRevision() {
    if (revisionScenes.length) {
      setRevision({
        id: manifest.batch?.id ?? randomUUID(),
        scenes: revisionScenes,
        sent: false,
      });
      setRevisionOpen(true);
    } else setNotice(gt("Select video from the current master to revise scenes."));
  }

  function sendRevision(request: RevisionRequest, only?: MotionScene) {
    const items = only ? [only] : request.scenes;
    const payload = items.map((item) => {
      const draft = sceneDrafts.get(item.id);
      const marks = request.reviewMarks?.filter(({ sceneId }) => sceneId === item.id);
      return {
        sceneId: item.id,
        title: draft?.title ?? item.title,
        originalCaption: item.caption ?? "",
        caption: draft?.caption ?? item.caption ?? "",
        expectedRelativePath: item.relativePath,
        ...(item.origin && {
          sourceSceneId: item.origin.sceneId,
          sourceInFrame: item.origin.inFrame,
          sourceOutFrame: item.origin.inFrame + Math.round(item.seconds * MOTION_FPS),
          fps: MOTION_FPS,
        }),
        seconds: draft?.duration === undefined ? item.seconds : draft.duration / MOTION_FPS,
        instructions: draft?.prompt?.trim() ?? "",
        ...(marks?.length && {
          reviewMarks: marks.map(({ sceneFrame, text, region }) => ({
            sceneFrame,
            seconds: sceneFrame / MOTION_FPS,
            text,
            ...(region && { region }),
          })),
        }),
      };
    });
    const target = {
      batchId: request.id,
      expectedMasterPath: manifest.masterPath,
      expectedRevisionId: workflow?.revisionId,
      scenes: payload,
    };
    onAddInstruction(
      `Revise only these MewQ scenes. For a split scene, sourceSceneId and sourceInFrame/sourceOutFrame specify the original animation range. Render only that range as a standalone clip. Render each scene as a project-relative MP4 and call mewq_motion_replace with the shared batchId, expectedMasterPath and expectedRevisionId. For each scene pass sceneId, videoPath, expectedRelativePath, title, the exact caption, and seconds from the request. Stage successes for review and report failures separately. Do not republish the master.${request.reviewMarks?.length ? " Apply each review mark at its scene-relative time. Region edges are normalized from 0 to 1 within the picture." : ""}\n\n${JSON.stringify(target, null, 2)}`,
      "revision",
    );
    setRevision({ ...request, sent: true });
    setRevisionOpen(false);
  }

  const candidates = manifest.batch?.candidates;
  const candidate = candidates?.find(({ id }) => id === compare?.id) ?? candidates?.[0];
  const showOriginal = Boolean(candidate && compare?.id === candidate.id && compare.original);
  const showWipe = Boolean(candidate && compare?.id === candidate.id && compare.wipe);
  const originalScene = candidate && scenes.get(candidate.id);
  const originalPath = originalScene?.relativePath;
  const replacementPath = candidate?.relativePath;
  const originalUrl = originalPath ? urls.get(originalPath) : null;
  const replacementUrl = replacementPath ? urls.get(replacementPath) : null;
  const comparePath = showOriginal ? originalPath : replacementPath;
  const comparable = showOriginal ? originalUrl : replacementUrl;
  function reviewTime(id: string) {
    if (candidate?.id !== id) return 0;
    if (!showWipe) {
      const currentTime = batchReview.current?.querySelector("video")?.currentTime;
      if (currentTime !== undefined && Number.isFinite(currentTime)) return currentTime;
    }
    return compare?.time ?? 0;
  }
  function selectReviewSource(id: string, original: boolean) {
    setPlaying(false);
    setCompare({ id, original, time: reviewTime(id) });
  }
  const editBusy = previewing || Boolean(activity) || !canRun;
  function stepHistory(direction: "undo" | "redo") {
    const step = history[direction].at(-1);
    if (!step || creating || editBusy || commandPending.current) return;
    const other = direction === "undo" ? "redo" : "undo";
    setHistory({
      ...history,
      [direction]: history[direction].slice(0, -1),
      [other]: [...history[other], currentStep()],
    });
    setSelection(step.selection);
    setFrame(step.frame);
    setGradePreview(null);
    setPresetPreview(null);
    setOriginalColor(false);
    setPickingColor(false);
    saveEdit(step.timeline);
  }
  const historyKey = useStableCallback((event: KeyboardEvent) => {
    if (creating || event.altKey || event.isComposing || !(event.ctrlKey || event.metaKey))
      return false;
    const key = event.key.toLowerCase();
    if (key !== "z" && !(key === "y" && !event.shiftKey)) return false;
    const target = event.target;
    const workspace = editorRef.current?.closest("aside");
    if (
      !workspace?.getClientRects().length ||
      !(target instanceof Element) ||
      (target !== document.body && !workspace.contains(target)) ||
      target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]')
    )
      return false;
    if (isEditableFocused(target) && !target.matches('input[type="range"],input[type="checkbox"]'))
      return false;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) stepHistory(key === "y" || event.shiftKey ? "redo" : "undo");
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Claim timeline shortcuts before the sidebar handles thread undo.
  useEffect(() => registerCommands({}, { capture: true, onKeyDown: historyKey }), [historyKey]);
  const exportDisabled = editBusy || !placed.length || placed.some(({ clip }) => !clip.media);
  const canAddColorTrack =
    !creating && !editBusy && total > 0 && adjustments.length < MOTION_MAX_ADJUSTMENTS;
  const creationLocked = workflow?.stage === "post";
  const canReview = canRun && creating && workflow?.stage === "create" && manifest.published;
  function addReviewMark() {
    if (!canReview || reviewRequest.current) return;
    if (reviewMarks.length >= MOTION_MAX_REVIEW_MARKS) {
      setNotice(gt("Remove a review mark before adding another."));
      return;
    }
    const anchor = reviewMarkAnchor(manifest, placed, precisePosition);
    if (!anchor) {
      setNotice(gt("Move the playhead onto a rendered scene first."));
      return;
    }
    setPlaying(false);
    setNotice("");
    setReviewMarkDraft({
      anchor,
      at: reviewMarkTimelineFrame(manifest, placed, anchor) ?? position,
    });
  }
  async function changeReviewMark(
    action: Extract<
      MotionTimelineCommand["action"],
      { type: "saveReviewMark" | "removeReviewMark" }
    >,
  ) {
    if (!canReview || reviewRequest.current) return;
    reviewRequest.current = true;
    setSavingReviewMark(true);
    setNotice("");
    try {
      const result = await run({
        environmentId: threadRef.environmentId,
        input: { cwd, threadId: threadRef.threadId, ...target, action },
      });
      if (result._tag === "Success" && result.value.type === "reviewMarks") {
        setSavedReviewMarks({ snapshot, marks: result.value.marks });
        setReviewMarkDraft(undefined);
      } else {
        setNotice(
          result._tag === "Failure"
            ? (thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
                gt("Could not save the review mark."))
            : gt("Could not save the review mark."),
        );
      }
    } finally {
      reviewRequest.current = false;
      setSavingReviewMark(false);
    }
  }
  function reviseMarkedScenes() {
    if (!canReview || editBusy || creationBusy) return;
    const chosen = visibleReviewMarks.filter(({ current }) => current).map(({ mark }) => mark);
    const ids = new Set(chosen.map(({ sceneId }) => sceneId));
    if (!ids.size) return;
    setPlaying(false);
    setRevision({
      id: manifest.batch?.id ?? randomUUID(),
      scenes: manifest.scenes.filter(({ id }) => ids.has(id)),
      sent: false,
      reviewMarks: chosen,
    });
    setRevisionOpen(true);
  }
  function saveReviewMark(text: string, region: MotionReviewRegion | undefined) {
    if (!reviewMarkDraft || !workflow) return;
    void changeReviewMark({
      type: "saveReviewMark",
      revisionId: workflow.revisionId,
      mark: { id: randomUUID(), ...reviewMarkDraft.anchor, text, ...(region && { region }) },
    });
  }
  const showCreationInspector = !creationLocked || audioLane !== null;
  const readyScenes = manifest.scenes.filter(({ relativePath }) => relativePath !== null).length;
  const creationReady = readyScenes === manifest.scenes.length;
  const creationBlocked =
    !creationReady || Boolean(manifest.batch?.candidates.length) || creationBusy;
  const offerQuickExport = canRun && canExport && onMode !== undefined && !creationLocked;
  function approveCreation(exportAfterApproval: boolean) {
    if (snapshot?.rebaseConflicts?.length) {
      setConfirmFreshCut(exportAfterApproval ? "export" : "edit");
      return;
    }
    void command(
      { type: "finalizeCreation", expectedMasterPath: manifest.masterPath ?? null },
      { exportAfterApproval },
    );
  }
  const splitLocation = creating ? locateTimelineFrame(placed, position) : undefined;
  const splitScene = splitLocation
    ? whole && manifest.masterPath
      ? manifest.scenes.find(
          (scene) =>
            scene.startFrame !== undefined &&
            position >= scene.startFrame &&
            position < scene.startFrame + Math.round(scene.seconds * MOTION_FPS),
        )
      : scenes.get(splitLocation.clip.sceneId)
    : undefined;
  const splitAt =
    splitScene && splitLocation ? splitLocation.sourceFrame - (splitScene.startFrame ?? 0) : 0;
  const canSplitCreation =
    !creationLocked &&
    !creationBlocked &&
    !editBusy &&
    manifest.scenes.length < MOTION_MAX_SCENES &&
    splitScene?.relativePath &&
    splitAt >= MOTION_MIN_SCENE_FRAMES &&
    Math.round(splitScene.seconds * MOTION_FPS) - splitAt >= MOTION_MIN_SCENE_FRAMES;
  const storage = snapshot?.storage;
  const desktopFolder = Boolean(
    window.desktopBridge && primaryEnvironmentId === threadRef.environmentId,
  );
  const previewGrade =
    !previewing && mode === "grade" && gradePreview?.id === gradeTargetId
      ? gradePreview?.grade
      : null;
  const masterFrame = located?.sourceFrame;
  const presetThumbnail =
    selectedScene?.thumbnailPath ??
    (masterFrame !== undefined && located?.clip.media?.path === manifest.masterPath
      ? manifest.scenes.findLast(
          (scene) => scene.startFrame !== undefined && scene.startFrame <= masterFrame,
        )?.thumbnailPath
      : undefined);
  const previewClip =
    located && previewGrade && !adjustment && clip?.clip.id === located.clip.id
      ? { ...located, clip: { ...located.clip, grade: previewGrade } }
      : located;
  const adjustedPreview =
    previewGrade && adjustment
      ? adjustments.map((item) =>
          item.id === adjustment.id ? { ...item, grade: previewGrade } : item,
        )
      : adjustments;
  const previewAdjustments =
    mode === "grade" && presetPreview && presetRange && canAddColorTrack
      ? [...adjustedPreview, { id: "preset-preview", ...presetRange, grade: presetPreview }]
      : adjustedPreview;
  const mediaLibrary = creating ? null : mode === "grade" ? (
    <>
      <MewqColorMatch
        key={JSON.stringify(selectionIds)}
        shots={placed.filter(({ clip }) => selected.has(clip.id))}
        layers={adjustments}
        disabled={!canAddColorTrack}
        urlFor={({ clip }) => {
          const path = clip.media?.path ?? scenes.get(clip.sceneId)?.relativePath;
          return path && urls.get(path);
        }}
        onApply={(items) => {
          if (commandPending.current || !canAddColorTrack) return;
          const added = items.map(({ startFrame, endFrame, grade }) => ({
            id: randomUUID(),
            startFrame,
            endFrame,
            grade,
          }));
          update({ adjustments: [...adjustments, ...added] });
          setSelection([added[0]!.id]);
          setOriginalColor(false);
          setGradePreview(null);
          setPresetPreview(null);
          seek(added[0]!.startFrame);
        }}
      />
      <MewqGradePresetLibrary
        thumbnail={(presetThumbnail && urls.get(presetThumbnail)) || null}
        disabled={!canAddColorTrack}
        onPreview={setPresetPreview}
        onAdd={addColorTrack}
      />
    </>
  ) : (
    <>
      <div className="space-y-1">
        {manifest.scenes.map((item) => (
          <Button
            key={item.id}
            size="xs"
            variant="ghost-muted"
            onClick={() => selectSceneClip(item)}
          >
            {item.title}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="outline"
          disabled={editBusy}
          onClick={() => importAudio("voice")}
        >
          <T>Import narration</T>
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={editBusy}
          onClick={() => importAudio("music")}
        >
          <T>Import music</T>
        </Button>
      </div>
    </>
  );

  return (
    <div
      ref={editorRef}
      className={
        creating
          ? "scrollbar-gutter-both min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-3.5"
          : "mewq-workbench-post scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-3.5"
      }
      onKeyDown={(event) => {
        if (
          creating ||
          editBusy ||
          event.key !== "Delete" ||
          event.repeat ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.shiftKey ||
          isEditableFocused(event.target) ||
          (event.target instanceof Element && event.target.closest("[role=dialog]"))
        )
          return;
        const ids = adjustments.filter(({ id }) => selected.has(id)).map(({ id }) => id);
        if (!ids.length) return;
        event.preventDefault();
        event.stopPropagation();
        removeColorTracks(ids);
      }}
    >
      {creating && !creationReady && !manifest.masterPath ? (
        <section className="mb-3 space-y-2">
          <label className="flex items-center gap-3 text-xs font-medium">
            {gt("{ready} of {total} scenes ready", {
              ready: readyScenes,
              total: manifest.scenes.length,
            })}
            <progress
              className="h-1.5 min-w-0 flex-1 accent-mewq-accent"
              value={readyScenes}
              max={manifest.scenes.length}
            />
          </label>
          {readyScenes > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {placed.map(({ clip: sceneClip, start }) => {
                const scene = scenes.get(sceneClip.sceneId);
                if (!scene?.relativePath) return null;
                const thumbnail = scene.thumbnailPath && urls.get(scene.thumbnailPath);
                return (
                  <Button
                    key={sceneClip.id}
                    size="lg"
                    variant="outline"
                    aria-label={gt("Preview {title}", { title: scene.title })}
                    aria-pressed={selected.has(sceneClip.id)}
                    onClick={() => {
                      setPlaying(false);
                      setSelection([sceneClip.id]);
                      seek(start);
                    }}
                  >
                    {thumbnail ? (
                      <img
                        src={thumbnail}
                        alt=""
                        loading="lazy"
                        className="h-6 w-10 rounded-sm object-cover"
                      />
                    ) : (
                      <ClapperboardIcon />
                    )}
                    <span className="max-w-36 truncate">{scene.title}</span>
                  </Button>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
      {creating && creationReady && !creationLocked ? (
        <div className="mb-3">
          <MewqCreationSteps current={3} />
        </div>
      ) : null}
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        {creating ? (
          <>
            <Button
              size="xs"
              variant={whole ? "outline" : "motion"}
              aria-pressed={!whole}
              onClick={() => {
                setWhole(false);
                setSelection(null);
              }}
            >
              <T>Storyboard</T>
            </Button>
            <Button
              size="xs"
              variant={whole ? "motion" : "outline"}
              aria-pressed={whole}
              disabled={!manifest.masterPath && (creationLocked || creationBlocked || editBusy)}
              onClick={() => {
                if (!manifest.masterPath) {
                  void command({ type: "prepareCreationMaster" });
                  return;
                }
                setWhole(true);
                setSelection(null);
              }}
            >
              <T>Full video</T>
            </Button>
            {manifest.masterPath ? (
              <MewqCompareVideo
                threadRef={threadRef}
                masterPath={manifest.masterPath}
                draftKey={referenceDraftKey ?? null}
                projectKey={referenceProjectKey ?? null}
                inactive={Boolean(inactive)}
                onOpen={() => setPlaying(false)}
              />
            ) : null}
            {creationLocked ? (
              <Button
                size="xs"
                variant="outline"
                disabled={editBusy || creationBusy}
                onClick={() => setConfirmReturn(true)}
              >
                <T>Start a new creation revision</T>
              </Button>
            ) : (
              <Button
                size="xs"
                variant={offerQuickExport ? "outline" : "motion"}
                disabled={editBusy || creationBlocked}
                onClick={() => approveCreation(false)}
              >
                {activity === "finalizeCreation" ? (
                  <T>Preparing the final video…</T>
                ) : (
                  <T>Approve creation and open editing</T>
                )}
              </Button>
            )}
            {offerQuickExport && creationReady ? (
              <Button
                size="xs"
                variant="motion"
                disabled={editBusy || creationBlocked}
                onClick={() => approveCreation(true)}
              >
                <DownloadIcon />
                <T>Approve and export MP4</T>
              </Button>
            ) : null}
            {!creationLocked && creationBlocked ? (
              <span className="text-xs text-muted-foreground">
                {creationBusy ? (
                  <T>Wait for Agent to finish.</T>
                ) : manifest.batch?.candidates.length ? (
                  <T>Review pending scene replacements before finalizing.</T>
                ) : (
                  <T>Render every scene before finalizing.</T>
                )}
              </span>
            ) : null}
          </>
        ) : (
          <>
            {storage?.available || saveStatus !== "idle" ? (
              <span
                role="status"
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                {saveStatus === "pending" ? (
                  gt("Unsaved changes")
                ) : saveStatus === "saving" ? (
                  <>
                    <Spinner size="sm" aria-hidden="true" />
                    <T>Saving work…</T>
                  </>
                ) : saveStatus === "failed" ? (
                  <T>Save failed. Recovery is kept on this device.</T>
                ) : (
                  <>
                    <CheckIcon aria-hidden className="size-3.5 text-mewq-accent" />
                    {previewing ? <T>Read-only preview</T> : <T>Work saved</T>}
                  </>
                )}
              </span>
            ) : null}
            {saveStatus === "failed" ? (
              <Button size="xs" variant="outline" onClick={() => void autosave.flush()}>
                <T>Retry save</T>
              </Button>
            ) : null}
            {(["undo", "redo"] as const).map((direction) => {
              const undo = direction === "undo";
              const label = undo ? gt("Undo") : gt("Redo");
              const Icon = undo ? Undo2Icon : Redo2Icon;
              return (
                <Tooltip key={direction}>
                  <TooltipTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        disabled={editBusy || !history[direction].length}
                      />
                    }
                    aria-label={label}
                    aria-keyshortcuts={
                      undo ? "Control+Z Meta+Z" : "Control+Shift+Z Meta+Shift+Z Control+Y"
                    }
                    onClick={() => stepHistory(direction)}
                  >
                    <Icon />
                  </TooltipTrigger>
                  <TooltipPopup>
                    {label} · {undo ? "Ctrl+Z" : "Ctrl+Shift+Z"}
                  </TooltipPopup>
                </Tooltip>
              );
            })}
            <Tooltip>
              <TooltipTrigger
                render={<Button size="icon-xs" variant="ghost-muted" disabled={editBusy} />}
                aria-label={gt("Save timeline")}
                onClick={() => {
                  autosave.schedule(production);
                  void autosave.flush();
                }}
              >
                <SaveIcon />
              </TooltipTrigger>
              <TooltipPopup>{gt("Save timeline")}</TooltipPopup>
            </Tooltip>
            <div className="flex-1" />
            <div className="hidden @min-[42rem]:@max-[57rem]:block">
              <Popover>
                <PopoverTrigger render={<Button size="xs" variant="outline" />}>
                  <LibraryIcon />
                  {mode === "grade" ? <T>Filter presets</T> : <T>Local media</T>}
                </PopoverTrigger>
                <PopoverPopup align="end">
                  <div className="mewq-library-scroll w-64 space-y-2 py-1">{mediaLibrary}</div>
                </PopoverPopup>
              </Popover>
            </div>
            <Button
              size="xs"
              variant="outline"
              disabled={editBusy || !total}
              onClick={() => setCaptionsOpen(true)}
            >
              <CaptionsIcon />
              <T>Subtitles</T>
            </Button>
            <MewqExportDialog
              threadRef={threadRef}
              handle={exportHandle}
              target={target}
              cwd={cwd}
              title={manifest.title}
              timeline={timeline}
              frames={total}
              thumbnail={
                manifest.scenes
                  .map(({ thumbnailPath }) => thumbnailPath && urls.get(thumbnailPath))
                  .find(Boolean) ?? null
              }
              portrait={manifest.orientation === "portrait"}
              localDesktop={desktopFolder}
              disabled={exportDisabled}
              initiallyOpen={openExport}
              onClose={onCloseExport}
              beforeExport={() => autosave.flush()}
              onExported={(relativePath) => {
                setEdits((current) => ({
                  ...(current ?? production),
                  lastExportPath: relativePath,
                }));
                void refreshManifest();
                setNotice(gt("MP4 export complete."));
              }}
            />
          </>
        )}
        {manifest.masterPath ? (
          <MewqWorkspaceDelivery
            thread={threadRef}
            cwd={cwd}
            target={target}
            revision={workspaceRevision}
            storyboard={{ relativePath: manifest.masterPath, title: manifest.title }}
            timeline={!creating ? timeline : undefined}
            beforePackageCut={() => autosave.flush()}
            disabled={editBusy}
            exportVideo={
              !creating ? (
                <MewqExportTrigger
                  threadRef={threadRef}
                  handle={exportHandle}
                  disabled={exportDisabled}
                />
              ) : undefined
            }
            onDeliveryReady={onDeliveryReady}
            onAddInstruction={onAddInstruction}
          />
        ) : null}
        {!creating || storage ? (
          <Popover>
            <PopoverTrigger
              render={<Button size="icon-xs" variant="ghost-muted" />}
              aria-label={gt("Workbench actions")}
              title={gt("Workbench actions")}
            >
              <EllipsisIcon />
            </PopoverTrigger>
            <PopoverPopup
              width="md"
              align="start"
              padding="compact"
              aria-label={gt("Workbench actions")}
            >
              <div className="grid gap-2 py-1">
                {!creating ? (
                  <>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={editBusy || !manifest.masterPath}
                      onClick={() => void startEdit(true)}
                    >
                      <T>New edit from full video</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={editBusy}
                      onClick={() => void startEdit(false)}
                    >
                      <T>New edit from scenes</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      disabled={editBusy}
                      aria-expanded={versions !== null}
                      onClick={() =>
                        versions ? setVersions(null) : void command({ type: "versions" })
                      }
                    >
                      <T>Edit versions</T>
                      <ChevronDownIcon />
                    </Button>
                    {versions ? (
                      <div className="flex flex-wrap gap-1.5">
                        {versions.map((id) => (
                          <Button
                            key={id}
                            size="xs"
                            variant="outline"
                            disabled={editBusy}
                            onClick={() => void command({ type: "openVersion", id })}
                          >
                            {id === "main" ? gt("Original edit") : id.slice(0, 8)}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : null}
                {storage ? (
                  <div className="space-y-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5 text-foreground">
                      <FolderOpenIcon aria-hidden className="size-3.5" />
                      <T>Work folder</T>
                    </div>
                    <p className="font-mono text-2xs wrap-anywhere">{storage.path}</p>
                    {desktopFolder ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={!storage.available}
                          onClick={() =>
                            void openFolder({
                              environmentId: threadRef.environmentId,
                              input: { cwd: storage.path, editor: "file-manager" },
                            })
                          }
                        >
                          <T>Open work folder</T>
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={editBusy || !storage.available}
                          onClick={async () => {
                            const directory = await window.desktopBridge?.pickFolder();
                            if (directory) await command({ type: "moveStorage", directory });
                          }}
                        >
                          <T>Move this work</T>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </PopoverPopup>
          </Popover>
        ) : null}
        {!creationLocked && revisionScenes.length > 0 ? (
          <Button
            size="xs"
            variant="outline"
            disabled={editBusy || creationBusy}
            onClick={startRevision}
          >
            <MessageSquarePlusIcon />
            {revisionScenes.length === 1 ? (
              <T>Revise scene with Agent</T>
            ) : (
              gt("Revise {count} scenes with Agent", { count: revisionScenes.length })
            )}
          </Button>
        ) : null}
        {revision?.sent ? (
          <Button size="xs" variant="ghost-muted" onClick={() => setRevisionOpen(true)}>
            <T>View revision request</T>
          </Button>
        ) : null}
        {manifest.batch?.candidates.length ? (
          <Button
            size="xs"
            variant="motion"
            onClick={() => {
              setPlaying(false);
              batchReview.current?.scrollIntoView({ block: "nearest" });
            }}
          >
            <T>Review replacements</T>
            <span className="tabular-nums">{manifest.batch.candidates.length}</span>
          </Button>
        ) : null}
        <span role="status" className="text-xs text-muted-foreground">
          {notice}
        </span>
      </div>
      <AlertDialog
        open={confirmFreshCut !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmFreshCut(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Create a fresh cut for this version?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>These scenes changed timing. The previous version retains its edit and grading.</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="my-3 grid gap-1 text-xs">
            {snapshot?.rebaseConflicts?.map((id) => (
              <li key={id}>{scenes.get(id)?.title ?? id}</li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="motion"
              disabled={editBusy}
              onClick={() =>
                void command(
                  {
                    type: "finalizeCreation",
                    expectedMasterPath: manifest.masterPath ?? null,
                    allowFreshCut: true,
                  },
                  { exportAfterApproval: confirmFreshCut === "export" },
                )
              }
            >
              <T>Create new cut</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <AlertDialog open={confirmReturn} onOpenChange={setConfirmReturn}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Return to creation?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                Your current cut and grading stay in edit history. After approving the next creation
                revision, you will start a new cut.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="motion"
              disabled={editBusy}
              onClick={() =>
                workflow &&
                void command({
                  type: onTarget ? "forkVideoRevision" : "resumeCreation",
                  revisionId: workflow.revisionId,
                })
              }
            >
              <T>Save cut and start revision</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <input
        ref={chooser}
        type="file"
        accept=".aac,.flac,.m4a,.mp3,.ogg,.wav,audio/*"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          const path = file && window.desktopBridge?.getPathForFile(file);
          event.currentTarget.value = "";
          if (path) void command({ type: "importAudio", path }, { lane: chooserLane.current });
        }}
      />
      <div
        className={
          creating
            ? cn(
                "grid min-w-0 gap-3",
                showCreationInspector && "@min-[42rem]:grid-cols-[minmax(0,1fr)_15rem]",
              )
            : "mewq-post-deck grid min-w-0 gap-3 @min-[42rem]:grid-cols-[minmax(0,1fr)_minmax(16rem,36%)] @min-[57rem]:grid-cols-[10rem_minmax(0,1fr)_minmax(19.75rem,25%)]"
        }
        data-motion-scopes-open={scopesVisible ? "" : undefined}
      >
        {!creating ? (
          <section className="mewq-library-scroll space-y-3 rounded-xl border border-border bg-mewq-inspector p-3 @min-[42rem]:@max-[57rem]:hidden">
            <h2 className="text-sm font-semibold">
              {mode === "grade" ? <T>Filter presets</T> : <T>Local media</T>}
            </h2>
            {mediaLibrary}
          </section>
        ) : null}
        <MewqTimelinePlayer
          located={previewClip}
          scene={located && scenes.get(located.clip.sceneId)}
          urls={urls}
          proxyPath={proxyPath}
          adjustments={creating ? noAdjustments : previewAdjustments}
          portrait={manifest.orientation === "portrait"}
          audio={timeline.audio}
          captions={captions}
          captionStyle={timeline.captionStyle}
          sourceAudioDetached={timeline.sourceAudioDetached ?? false}
          comparingOriginal={comparingOriginal}
          pickingColor={pickingColor && mode === "grade"}
          onSampleGradeBand={(band) => {
            setHslBand(band);
            setPickingColor(false);
          }}
          proxyHasGrade={bakeGrade}
          colorScopes={
            mode === "grade"
              ? { open: colorScopesOpen, onOpenChange: setColorScopesOpen }
              : undefined
          }
          onGradeRendererFailure={() => setGradeFallback(true)}
          frame={precisePosition}
          total={total}
          seekId={seekId}
          playing={playing}
          volume={volume}
          muted={muted}
          sourceVolume={timeline.sourceVolume}
          onSeek={seek}
          onFrame={(next) => {
            setFrame(next);
            if (next >= total) setPlaying(false);
          }}
          onPlaying={setPlaying}
          onMuted={() => setMuted((value) => !value)}
          onVolume={(next) => {
            setVolume(next);
            setMuted(false);
          }}
        />
        <div
          className={
            creating
              ? cn("min-w-0 space-y-2 @max-[42rem]:order-last", !showCreationInspector && "hidden")
              : "mewq-inspector-scroll space-y-2"
          }
          data-motion-inspector={creating ? undefined : mode}
        >
          {!creating ? (
            <section className="min-w-0 space-y-2 rounded-lg border border-border bg-mewq-inspector p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-medium">
                  <T>MewQ assistant</T>
                </h3>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={!canRun || !!activity}
                  onClick={() => void command({ type: "readEditProposal" })}
                >
                  <T>Refresh proposal</T>
                </Button>
              </div>
              {proposal ? (
                <>
                  <p className="max-h-24 overflow-auto wrap-anywhere">{proposal.summary}</p>
                  {conflict && (
                    <p role="alert">
                      <T>
                        The edit has changed. Switch back to the original version or discard this
                        proposal and request another.
                      </T>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!!activity || conflict}
                      aria-pressed={previewing}
                      onClick={() => compareProposal(!previewing)}
                    >
                      {previewing ? gt("Compare with current edit") : gt("Preview proposal")}
                    </Button>
                    <Button
                      size="xs"
                      disabled={!canRun || !!activity || conflict}
                      onClick={() =>
                        void command({ type: "applyEditProposal", proposalId: proposal.id })
                      }
                    >
                      <T>Apply as new edit</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!canRun || !!activity}
                      onClick={() =>
                        void command({ type: "discardEditProposal", proposalId: proposal.id })
                      }
                    >
                      <T>Discard proposal</T>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1">
                    {shortcuts.map((shortcut) => (
                      <Button
                        key={shortcut.mode}
                        size="xs"
                        variant="outline"
                        disabled={editBusy || !!creationBusy}
                        onClick={() => void requestProposal(shortcut)}
                      >
                        {shortcut.label}
                      </Button>
                    ))}
                  </div>
                  <p className="wrap-anywhere text-muted-foreground">
                    <T>Frame analysis sends sampled video frames to the selected model.</T>
                  </p>
                  <Textarea
                    rows={2}
                    aria-label={gt("Editing instructions")}
                    placeholder={
                      mode === "grade"
                        ? gt("Warm up the selected clips")
                        : gt("Trim the selected clips")
                    }
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="xs"
                      disabled={editBusy || !!creationBusy || !instruction.trim()}
                      onClick={() => void requestProposal()}
                    >
                      <T>Request proposal</T>
                    </Button>
                    {previousCut && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={editBusy}
                        onClick={() => void command({ type: "openVersion", id: previousCut })}
                      >
                        <T>Return to previous edit</T>
                      </Button>
                    )}
                  </div>
                </>
              )}
            </section>
          ) : null}
          {!creating ? (
            <MewqCaptionsInspector
              open={captionsOpen}
              onOpenChange={setCaptionsOpen}
              captions={timeline.captions ?? []}
              captionStyle={timeline.captionStyle}
              onStyle={(captionStyle) => update({ captionStyle })}
              placed={captions}
              audio={audioClips}
              selectedAudio={audio?.id}
              selectedCue={selectedCaption}
              onSelectCue={setSelectedCaption}
              frame={precisePosition}
              total={total}
              title={manifest.title}
              disabled={editBusy}
              onSeek={(next) => {
                setPlaying(false);
                seek(next);
              }}
              onChange={updateCaptions}
              onGenerate={generateCaptions}
            />
          ) : null}
          {previewing || (!creating && captionsOpen) ? null : mode === "grade" && !audio ? (
            <div className="space-y-2">
              <AdjustmentControls
                adjustment={adjustment}
                clip={clip}
                name={
                  adjustment
                    ? motionColorTrackName(resolve, adjustment.presetId)
                    : clip
                      ? clipTitle
                      : null
                }
                total={total}
                frame={precisePosition}
                onSeek={seek}
                onRange={(start, end) => {
                  if (adjustment) editAdjustment(adjustment.id, start, end, true);
                }}
                onAdd={canAddColorTrack ? () => addColorTrack() : undefined}
                onRemove={
                  adjustment && !editBusy ? () => removeColorTracks([adjustment.id]) : undefined
                }
              />
              {gradeTarget ? (
                <MewqGradeInspector
                  grade={gradeTarget}
                  disabled={editBusy}
                  frame={position}
                  start={adjustment?.startFrame ?? clip?.start ?? 0}
                  end={adjustment?.endFrame ?? clip?.end ?? 0}
                  band={hslBand}
                  onBand={setHslBand}
                  onChange={applyGrade}
                  onPreview={(grade) =>
                    setGradePreview(grade && gradeTargetId ? { id: gradeTargetId, grade } : null)
                  }
                  onSeek={seek}
                  original={originalColor}
                  onOriginal={setOriginalColor}
                  picking={pickingColor}
                  onPicking={setPickingColor}
                  playing={playing}
                />
              ) : null}
            </div>
          ) : creating ? (
            revisionScenes.length > 1 && !creationLocked ? (
              <div className="self-start rounded-lg border border-mewq-accent/35 bg-mewq-accent/8 p-2.5">
                <p className="text-xs font-medium">
                  {gt("{count} scenes selected for revision", { count: revisionScenes.length })}
                </p>
                <p className="mt-1 text-2xs text-muted-foreground">
                  <T>Open batch revisions to set changes for each scene.</T>
                </p>
              </div>
            ) : clip && selectedScene && !creationLocked ? (
              <SceneInspector
                scene={selectedScene}
                start={clip.start}
                end={clip.end}
                published={manifest.published}
                revision={sceneDrafts.get(selectedScene.id)}
                onDraft={(value) => storeSceneDraft(selectedScene.id, value)}
                onAgent={(instruction) => onAddInstruction(instruction, "revision")}
                disabled={editBusy || Boolean(creationBusy)}
                onStage={() =>
                  sendRevision({
                    id: manifest.batch?.id ?? randomUUID(),
                    scenes: [selectedScene],
                    sent: false,
                  })
                }
              />
            ) : null
          ) : (
            <>
              <label className="flex items-center gap-2 rounded-lg border border-border bg-mewq-inspector px-2.5 py-1.5 text-xs text-muted-foreground">
                <T>Original audio level</T>
                <input
                  className="min-w-0 flex-1 accent-mewq-accent"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={timeline.sourceVolume}
                  onChange={(event) => update({ sourceVolume: event.currentTarget.valueAsNumber })}
                />
              </label>
              {audio ? (
                <div className="space-y-2 rounded-lg border border-border bg-mewq-inspector p-3">
                  <h2 className="truncate text-sm font-medium">{audio.label}</h2>
                  {audio.lane === "voice" ? (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={editBusy}
                      onClick={() => setCaptionsOpen(true)}
                    >
                      <CaptionsIcon />
                      <T>Subtitles</T>
                    </Button>
                  ) : null}
                  <SecondsField
                    label={gt("Timeline start")}
                    value={audio.startFrame}
                    min={0}
                    max={MOTION_MAX_FRAMES - audio.outFrame + audio.inFrame}
                    onChange={(startFrame) =>
                      update({
                        ...editTimelineAudio(timeline, audio.id, (item) => ({
                          ...item,
                          startFrame,
                        })),
                      })
                    }
                  />
                  <SecondsField
                    label={gt("Trim out")}
                    value={audio.outFrame}
                    min={audio.inFrame + 1}
                    max={Math.min(
                      audio.frames,
                      MOTION_MAX_FRAMES - audio.startFrame + audio.inFrame,
                    )}
                    onChange={(outFrame) =>
                      update({
                        ...editTimelineAudio(timeline, audio.id, (item) => ({ ...item, outFrame })),
                      })
                    }
                  />
                  <AudioEffects
                    clip={audio}
                    onChange={(change) => commit(editTimelineAudio(timeline, audio.id, change))}
                  />
                  <Button size="xs" variant="ghost-muted" onClick={removeSelected}>
                    <Trash2Icon />
                    <T>Remove clip</T>
                  </Button>
                </div>
              ) : clip ? (
                <ClipInspector
                  clip={clip}
                  frame={position}
                  maxFrame={
                    clip.clip.media?.frames ??
                    Math.round((selectedScene?.seconds ?? 0) * MOTION_FPS)
                  }
                  title={clipTitle}
                  onUpdate={(next) =>
                    update({
                      video: timeline.video.map((item) => (item.id === clip.clip.id ? next : item)),
                    })
                  }
                  onRemove={removeSelected}
                />
              ) : null}
            </>
          )}
          {audioLane && !previewing ? (
            <form
              className="space-y-2 rounded-lg border border-border bg-mewq-inspector p-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                const path = new FormData(event.currentTarget).get("path");
                if (typeof path === "string" && path.trim())
                  void command({ type: "importAudio", path: path.trim() }, { lane: audioLane });
              }}
            >
              <Input
                name="path"
                size="compact"
                required
                aria-label={gt("Project audio path")}
                placeholder={gt("Project audio path")}
              />
              <Button size="xs" type="submit" disabled={editBusy}>
                <T>Import audio</T>
              </Button>
            </form>
          ) : null}
        </div>
        <div className="col-span-full min-w-0">
          <MewqTimeline
            placed={placed}
            scenes={scenes}
            urls={urls}
            audio={audioClips}
            captions={captions}
            selectedCaption={selectedCaption}
            onOpenCaptions={!creating && !editBusy ? () => setCaptionsOpen(true) : undefined}
            onSelectCaption={
              !creating && !editBusy
                ? (caption) => {
                    setSelectedCaption(caption.id);
                    setPlaying(false);
                    seek((caption.startMs * MOTION_FPS) / 1000);
                    setCaptionsOpen(true);
                  }
                : undefined
            }
            audioAnalysis={audioAnalysis}
            compactForScopes={scopesVisible}
            adjustments={adjustments}
            readOnly={creating || previewing}
            sourceVolume={timeline.sourceVolume}
            total={total}
            frame={precisePosition}
            selected={selected}
            onAddReviewMark={canReview ? addReviewMark : undefined}
            reviewMarks={
              canReview
                ? visibleReviewMarks.flatMap(({ mark, frame }) =>
                    frame === undefined ? [] : [{ id: mark.id, frame, text: mark.text }],
                  )
                : undefined
            }
            reviewControls={
              canReview ? (
                <MewqReviewMarkList
                  marks={visibleReviewMarks}
                  busy={savingReviewMark || editBusy || Boolean(creationBusy)}
                  onJump={(frame) => {
                    setPlaying(false);
                    seek(frame);
                  }}
                  onRemove={(id) => void changeReviewMark({ type: "removeReviewMark", id })}
                  onSend={reviseMarkedScenes}
                />
              ) : null
            }
            onSeek={seek}
            onScrubStart={() => setPlaying(false)}
            onSelectVideo={selectVideo}
            onSelectAudio={(item, gesture) => {
              choose(
                item.id,
                gesture,
                audioClips.filter(({ lane }) => lane === item.lane).map(({ id }) => id),
              );
            }}
            onMarquee={setSelection}
            onSelectAdjustment={(id, gesture) => {
              choose(id, gesture, [id]);
            }}
            onEditAdjustment={editAdjustment}
            onRemoveAdjustment={
              !creating && !editBusy ? (id) => removeColorTracks([id]) : undefined
            }
            onRemoveSelection={!creating && !editBusy ? removeSelected : undefined}
            onMoveAudio={
              !creating && !editBusy
                ? (id, startFrame) => {
                    if (audioClips.find((item) => item.id === id)?.startFrame !== startFrame)
                      commit(editTimelineAudio(timeline, id, (item) => ({ ...item, startFrame })));
                    setSelection([id]);
                  }
                : undefined
            }
            onAddAdjustment={canAddColorTrack ? () => addColorTrack() : undefined}
            onReorder={moveVideo}
            onImport={importAudio}
            canSplit={
              creating
                ? Boolean(canSplitCreation)
                : !editBusy && canSplitTimeline(timeline, selected, position)
            }
            canImportAudio={
              !creating &&
              !editBusy &&
              timeline.audio.filter(({ lane }) => lane !== "source").length <
                MOTION_MAX_IMPORTED_AUDIO_CLIPS
            }
            onSplit={() => {
              if (!creating) commit(splitTimeline(timeline, selected, position, randomUUID));
              else if (canSplitCreation && splitScene?.relativePath && workflow) {
                void command({
                  type: "splitCreationScene",
                  sceneId: splitScene.id,
                  frame: splitAt,
                  expectedRelativePath: splitScene.relativePath,
                  revisionId: workflow.revisionId,
                });
              }
            }}
          />
        </div>
      </div>
      {reviewMarkDraft ? (
        <MewqReviewMarkDialog
          title={scenes.get(reviewMarkDraft.anchor.sceneId)?.title ?? manifest.title}
          frame={reviewMarkDraft.at}
          sceneFrame={reviewMarkDraft.anchor.sceneFrame}
          mediaUrl={urls.get(reviewMarkDraft.anchor.mediaPath) ?? null}
          busy={savingReviewMark}
          error={notice}
          onClose={() => setReviewMarkDraft(undefined)}
          onSave={saveReviewMark}
        />
      ) : null}
      {revision ? (
        <Sheet open={revisionOpen} onOpenChange={setRevisionOpen}>
          <SheetPopup>
            <SheetHeader>
              <SheetTitle>
                {revision.scenes.length === 1 ? (
                  <T>Scene revision</T>
                ) : (
                  <T>Batch scene revisions</T>
                )}
              </SheetTitle>
              <SheetDescription>
                {revision.sent ? (
                  <T>Review the requested changes and retry individual scenes when needed.</T>
                ) : revision.scenes.length === 1 ? (
                  <T>Review the changes for the selected scene before continuing in chat.</T>
                ) : (
                  <T>Set the changes for each scene and continue in chat with one request.</T>
                )}
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain border-y border-border px-4 py-3">
              {revision.scenes.map((item, index) => {
                const fields = sceneDrafts.get(item.id);
                const sourceDuration = Math.round(item.seconds * MOTION_FPS);
                const duration = fields?.duration ?? sourceDuration;
                const start = item.startFrame ?? item.origin?.inFrame;
                const marks = revision.reviewMarks?.filter(({ sceneId }) => sceneId === item.id);
                return (
                  <details
                    key={item.id}
                    name={revisionAccordion}
                    open={index === 0}
                    className="group rounded-lg border border-border bg-card open:border-mewq-accent/45"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {fields?.title?.trim() || item.title}
                        </span>
                        {start !== undefined ? (
                          <span className="block text-2xs tabular-nums text-muted-foreground">
                            {motionClock(start)} – {motionClock(start + sourceDuration)}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                        {motionClock(duration)}
                      </span>
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
                    </summary>
                    <div className="space-y-3 border-t border-border px-3 py-3">
                      {marks?.length ? (
                        <ul
                          className="space-y-1 rounded-md bg-muted/45 p-2 text-xs"
                          aria-label={gt("Review marks")}
                        >
                          {marks.map((mark) => (
                            <li key={mark.id} className="flex items-baseline gap-2">
                              <span className="shrink-0 font-mono text-mewq-accent">
                                {motionClock(mark.sceneFrame)}
                              </span>
                              <span className="wrap-anywhere">{mark.text}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <SceneRevisionFields
                        scene={item}
                        revision={fields}
                        onDraft={(value) => storeSceneDraft(item.id, value)}
                      />
                      {revision.sent &&
                      scenes.get(item.id)?.relativePath === item.relativePath &&
                      !candidates?.some(({ id }) => id === item.id) ? (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={
                            editBusy || creationBusy || !(fields?.title ?? item.title).trim()
                          }
                          onClick={() => sendRevision(revision, item)}
                        >
                          <T>Retry scene revision</T>
                        </Button>
                      ) : null}
                    </div>
                  </details>
                );
              })}
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2 px-4 py-3">
              <Button size="sm" variant="ghost-muted" onClick={() => setRevisionOpen(false)}>
                <T>Close</T>
              </Button>
              {!revision.sent ? (
                <Button
                  size="sm"
                  variant="motion"
                  disabled={
                    editBusy ||
                    creationBusy ||
                    revision.scenes.some(
                      (item) => !(sceneDrafts.get(item.id)?.title ?? item.title).trim(),
                    )
                  }
                  onClick={() => sendRevision(revision)}
                >
                  <MessageSquarePlusIcon />
                  {revision.scenes.length === 1 ? (
                    <T>Continue in chat</T>
                  ) : (
                    gt("Continue in chat with {count} scenes", { count: revision.scenes.length })
                  )}
                </Button>
              ) : null}
            </div>
          </SheetPopup>
        </Sheet>
      ) : null}
      {candidates?.length && candidate ? (
        <section
          ref={batchReview}
          aria-labelledby={reviewHeading}
          className="mt-3 space-y-2 rounded-xl border border-border bg-mewq-inspector p-3"
        >
          <h2 id={reviewHeading} className="text-sm font-semibold">
            <T>Review replacements</T>
          </h2>
          {candidates.map((item) => (
            <div
              key={item.id}
              className={cn(
                "flex flex-wrap items-center gap-2 rounded-md border border-transparent px-2 py-1 text-xs",
                candidate.id === item.id && "border-mewq-accent/35 bg-mewq-accent/8",
              )}
            >
              <span className="min-w-24 flex-1 wrap-anywhere">{item.title}</span>
              <Button
                size="xs"
                variant={
                  candidate.id === item.id && showOriginal && !showWipe ? "motion" : "outline"
                }
                aria-pressed={candidate.id === item.id && showOriginal && !showWipe}
                disabled={!scenes.get(item.id)?.relativePath}
                onClick={() => selectReviewSource(item.id, true)}
              >
                <T>Original</T>
              </Button>
              <Button
                size="xs"
                variant={
                  candidate.id === item.id && !showOriginal && !showWipe ? "motion" : "outline"
                }
                aria-pressed={candidate.id === item.id && !showOriginal && !showWipe}
                onClick={() => selectReviewSource(item.id, false)}
              >
                <T>Replacement</T>
              </Button>
              <Button
                size="xs"
                variant="motion"
                disabled={editBusy}
                onClick={() =>
                  manifest.batch &&
                  void command({
                    type: "approveBatch",
                    batchId: manifest.batch.id,
                    sceneIds: [item.id],
                  })
                }
              >
                <T>Accept replacement</T>
              </Button>
            </div>
          ))}
          {originalUrl && replacementUrl ? (
            <Button
              size="xs"
              variant={showWipe ? "motion" : "outline"}
              aria-pressed={showWipe}
              onClick={() => {
                setPlaying(false);
                setCompare({
                  id: candidate.id,
                  original: showOriginal,
                  time: reviewTime(candidate.id),
                  wipe: !showWipe,
                });
              }}
            >
              <T>Compare same frame</T>
            </Button>
          ) : null}
          {showWipe && originalScene && originalUrl && replacementUrl ? (
            <MewqReviewComparison
              key={`${originalUrl}:${replacementUrl}`}
              title={candidate.title}
              originalUrl={originalUrl}
              replacementUrl={replacementUrl}
              expectedFrames={Math.max(
                1,
                Math.round(Math.min(originalScene.seconds, candidate.seconds) * MOTION_FPS),
              )}
              time={compare?.time ?? 0}
              onTime={(time) =>
                setCompare((current) =>
                  current?.id === candidate.id && current.wipe ? { ...current, time } : current,
                )
              }
            />
          ) : (
            <MediaVideoPlayer
              key={`${candidate.id}:${showOriginal}:${comparePath}`}
              src={comparable ?? null}
              label={`${candidate.title} · ${showOriginal ? gt("Original") : gt("Replacement")}`}
              revision={comparePath}
              preload="metadata"
              initialTime={compare?.id === candidate.id ? compare.time : 0}
              showPlayButton
              className="block w-full overflow-hidden rounded-lg bg-black"
              videoClassName="block max-h-[min(50dvh,18rem)]"
            />
          )}
          <Button
            size="xs"
            variant="motion"
            disabled={editBusy}
            onClick={() =>
              manifest.batch &&
              void command({
                type: "approveBatch",
                batchId: manifest.batch.id,
                sceneIds: manifest.batch.candidates.map(({ id }) => id),
              })
            }
          >
            <T>Accept all replacements</T>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={editBusy}
            onClick={() =>
              manifest.batch && void command({ type: "discardBatch", batchId: manifest.batch.id })
            }
          >
            <T>Discard replacements</T>
          </Button>
        </section>
      ) : null}
    </div>
  );
}

function AudioEffects({
  clip,
  onChange,
}: {
  clip: MotionAudioClip;
  onChange: (update: (clip: MotionAudioClip) => MotionAudioClip) => void;
}) {
  const gt = useGT();
  const gain = clip.gainDb ?? Math.max(MOTION_AUDIO_GAIN_DB.min, 20 * Math.log10(clip.volume));
  const duration = clip.outFrame - clip.inFrame;
  const fadeLength = (fade: MotionAudioClip["fadeIn"]) =>
    fade
      ? Math.max(
          0,
          Math.min(clip.outFrame, fade.endFrame) - Math.max(clip.inFrame, fade.startFrame),
        )
      : 0;
  return (
    <div className="space-y-2">
      <label className="grid gap-1 text-xs">
        <span>
          <T>Volume</T> · {gain.toFixed(1)} dB
        </span>
        <input
          type="range"
          aria-label={gt("Volume")}
          min={MOTION_AUDIO_GAIN_DB.min}
          max={MOTION_AUDIO_GAIN_DB.max}
          step={0.5}
          value={gain}
          className="accent-mewq-accent"
          onChange={(event) => {
            const gainDb = event.currentTarget.valueAsNumber;
            onChange((item) => ({ ...item, gainDb }));
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={clip.muted ?? false}
          className="accent-mewq-accent"
          onChange={(event) => {
            const muted = event.currentTarget.checked;
            onChange((item) => ({ ...item, muted }));
          }}
        />
        <T>Mute clip</T>
      </label>
      <SecondsField
        label={gt("Audio fade in")}
        value={fadeLength(clip.fadeIn)}
        min={0}
        max={duration}
        onChange={(frames) =>
          onChange(({ fadeIn: _previous, ...item }) =>
            frames
              ? { ...item, fadeIn: { startFrame: item.inFrame, endFrame: item.inFrame + frames } }
              : item,
          )
        }
      />
      <SecondsField
        label={gt("Audio fade out")}
        value={fadeLength(clip.fadeOut)}
        min={0}
        max={duration}
        onChange={(frames) =>
          onChange(({ fadeOut: _previous, ...item }) =>
            frames
              ? {
                  ...item,
                  fadeOut: { startFrame: item.outFrame - frames, endFrame: item.outFrame },
                }
              : item,
          )
        }
      />
      <label className="grid gap-1 text-xs">
        <span>
          <T>Pitch (semitones)</T> · {clip.pitch ?? 0}
        </span>
        <input
          type="range"
          aria-label={gt("Pitch (semitones)")}
          min={MOTION_AUDIO_PITCH.min}
          max={MOTION_AUDIO_PITCH.max}
          step={1}
          value={clip.pitch ?? 0}
          className="accent-mewq-accent"
          onChange={(event) => {
            const pitch = event.currentTarget.valueAsNumber;
            onChange((item) => ({ ...item, pitch }));
          }}
        />
      </label>
    </div>
  );
}

function AdjustmentControls({
  adjustment,
  clip,
  name,
  total,
  frame,
  onSeek,
  onRange,
  onAdd,
  onRemove,
}: {
  adjustment: MotionAdjustment | undefined;
  clip: PlacedTimelineClip | undefined;
  name: string | null;
  total: number;
  frame: number;
  onSeek: (frame: number) => void;
  onRange: (start: number, end: number) => void;
  onAdd: (() => void) | undefined;
  onRemove: (() => void) | undefined;
}) {
  const gt = useGT();
  const start = adjustment?.startFrame ?? clip?.start;
  const end = adjustment?.endFrame ?? clip?.end;
  const hasRange = start !== undefined && end !== undefined;
  return (
    <section
      aria-label={gt("Grading scope")}
      className="space-y-2.5 rounded-xl border border-border bg-mewq-inspector p-3"
    >
      {name && hasRange ? (
        <header className="min-w-0">
          <p className="text-2xs font-medium text-mewq-accent">
            {adjustment ? <T>Adjustment layer</T> : <T>Video clip</T>}
          </p>
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
            <span className="font-mono text-2xs tabular-nums text-muted-foreground">
              {motionClock(start)} – {motionClock(end)}
            </span>
            {start < total && (frame < start || frame >= end) ? (
              <Button size="xs" variant="outline" onClick={() => onSeek(start)}>
                <T>Preview this range</T>
              </Button>
            ) : null}
          </div>
        </header>
      ) : null}
      {adjustment ? (
        <div className="grid grid-cols-2 gap-2">
          <SecondsField
            label={gt("Timeline start")}
            value={adjustment.startFrame}
            min={0}
            max={Math.max(0, Math.min(adjustment.endFrame, total) - 1)}
            onChange={(startFrame) => onRange(startFrame, adjustment.endFrame)}
          />
          <SecondsField
            label={gt("Timeline end")}
            value={adjustment.endFrame}
            min={Math.min(adjustment.startFrame + 1, total)}
            max={total}
            onChange={(endFrame) => onRange(adjustment.startFrame, endFrame)}
          />
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {adjustment ? (
          <T>Grades every clip in this range.</T>
        ) : clip ? (
          <T>Grades this clip only.</T>
        ) : (
          <T>Select a video clip or an adjustment layer on the timeline.</T>
        )}
      </p>
      <div className="flex items-center gap-1">
        <Button size="xs" variant="outline" disabled={!onAdd} onClick={onAdd}>
          <T>Add custom color track</T>
        </Button>
        {onRemove ? (
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Remove color track")}
            onClick={onRemove}
          >
            <Trash2Icon />
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function ClipInspector({
  clip,
  frame,
  maxFrame,
  title,
  onUpdate,
  onRemove,
}: {
  clip: PlacedTimelineClip;
  frame: number;
  maxFrame: number;
  title: string;
  onUpdate: (value: PlacedTimelineClip["clip"]) => void;
  onRemove: () => void;
}) {
  const gt = useGT();
  const points = clip.clip.keyframes ?? [];
  const inside = frame >= clip.start && frame < clip.end;
  const local = Math.max(0, Math.min(frame, clip.end - 1) - clip.start);
  const values = sampleMotionTransform(points, local);
  const existing = points.some(({ frame }) => frame === local);
  const put = (value: typeof values) =>
    onUpdate({
      ...clip.clip,
      keyframes: [
        ...points.filter(({ frame }) => frame !== local),
        { ...value, frame: local },
      ].sort((a, b) => a.frame - b.frame),
    });
  const controls = [
    ["x", gt("Position X"), -3840, 3840],
    ["y", gt("Position Y"), -3840, 3840],
    ["scale", gt("Scale"), 0.1, 4],
    ["rotation", gt("Rotation"), -360, 360],
    ["opacity", gt("Opacity"), 0, 1],
  ] as const;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-mewq-inspector p-3">
      <header>
        <h2 className="truncate text-sm font-semibold">{title}</h2>
        <p className="font-mono text-2xs tabular-nums text-muted-foreground">
          {motionClock(clip.start)} – {motionClock(clip.end)}
        </p>
      </header>
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="outline"
          aria-pressed={clip.clip.framing === "fit"}
          onClick={() => onUpdate({ ...clip.clip, framing: "fit" })}
        >
          <T>Fit canvas</T>
        </Button>
        <Button
          size="xs"
          variant="outline"
          aria-pressed={clip.clip.framing === "fill"}
          onClick={() => onUpdate({ ...clip.clip, framing: "fill" })}
        >
          <T>Fill canvas</T>
        </Button>
        <Button
          size="xs"
          variant="ghost-muted"
          onClick={() => {
            const { keyframes: _points, framing: _framing, ...original } = clip.clip;
            onUpdate(original);
          }}
        >
          <T>Reset framing</T>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SecondsField
          label={gt("Trim in")}
          value={clip.clip.inFrame}
          min={0}
          max={clip.clip.outFrame - 1}
          onChange={(value) => onUpdate(trimMotionClip(clip.clip, value, clip.clip.outFrame))}
        />
        <SecondsField
          label={gt("Trim out")}
          value={clip.clip.outFrame}
          min={clip.clip.inFrame + 1}
          max={maxFrame}
          onChange={(value) => onUpdate(trimMotionClip(clip.clip, clip.clip.inFrame, value))}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {controls.map(([id, label, min, max]) => (
          <label key={id} className="space-y-1 text-xs">
            <span className="block">{label}</span>
            <Input
              type="number"
              step="any"
              size="compact"
              key={`${local}:${values[id]}`}
              defaultValue={Number(values[id].toFixed(2))}
              min={min}
              max={max}
              disabled={!inside || (!existing && points.length >= 120)}
              onBlur={(event) => {
                const value = event.currentTarget.valueAsNumber;
                if (Number.isFinite(value) && value !== values[id])
                  put({ ...values, [id]: Math.min(max, Math.max(min, value)) });
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          </label>
        ))}
      </div>
      <Button
        size="xs"
        variant="outline"
        disabled={!inside || existing || points.length >= 120}
        onClick={() => put(values)}
      >
        <T>Add keyframe</T>
      </Button>
      <Button
        size="xs"
        variant="outline"
        disabled={!inside || !existing}
        onClick={() =>
          onUpdate({ ...clip.clip, keyframes: points.filter(({ frame }) => frame !== local) })
        }
      >
        <T>Remove keyframe</T>
      </Button>
      <Button size="xs" variant="ghost-muted" onClick={onRemove}>
        <Trash2Icon />
        <T>Remove clip</T>
      </Button>
    </section>
  );
}
function SecondsField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-1 text-2xs text-muted-foreground">
      {label}
      <Input
        size="compact"
        type="number"
        step="any"
        key={value}
        defaultValue={Number((value / MOTION_FPS).toFixed(2))}
        min={min / MOTION_FPS}
        max={max / MOTION_FPS}
        onBlur={(event) => {
          const input = event.currentTarget;
          if (!Number.isFinite(input.valueAsNumber)) {
            input.value = String(Number((value / MOTION_FPS).toFixed(2)));
            return;
          }
          const frame = Math.max(min, Math.min(max, Math.round(input.valueAsNumber * MOTION_FPS)));
          if (frame === value) input.value = String(Number((value / MOTION_FPS).toFixed(2)));
          else onChange(frame);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

interface SceneDraft {
  readonly caption?: string;
  readonly title?: string;
  readonly prompt?: string;
  readonly duration?: number;
}

function SceneRevisionFields({
  scene,
  revision,
  onDraft,
}: {
  scene: MotionScene;
  revision: SceneDraft | undefined;
  onDraft: (draft: SceneDraft) => void;
}) {
  const gt = useGT();
  return (
    <>
      <label className="grid gap-1 text-2xs text-muted-foreground">
        <T>Scene title</T>
        <Input
          size="compact"
          maxLength={60}
          value={revision?.title ?? scene.title}
          onChange={(event) => onDraft({ ...revision, title: event.currentTarget.value })}
        />
      </label>
      <label className="grid gap-1 text-2xs text-muted-foreground">
        <T>Scene copy</T>
        <Textarea
          size="sm"
          rows={2}
          maxLength={220}
          value={revision?.caption ?? scene.caption ?? ""}
          onChange={(event) => onDraft({ ...revision, caption: event.currentTarget.value })}
        />
      </label>
      <SecondsField
        label={gt("Target duration (s)")}
        value={revision?.duration ?? Math.round(scene.seconds * MOTION_FPS)}
        min={15}
        max={30 * MOTION_FPS}
        onChange={(value) => onDraft({ ...revision, duration: value })}
      />
      <label className="grid gap-1 text-2xs text-muted-foreground">
        <T>Instructions for this scene</T>
        <Textarea
          size="sm"
          rows={2}
          value={revision?.prompt ?? ""}
          placeholder={gt("Describe what to change in this scene…")}
          onChange={(event) => onDraft({ ...revision, prompt: event.currentTarget.value })}
        />
      </label>
    </>
  );
}

function SceneInspector({
  scene,
  start,
  end,
  published,
  revision,
  onDraft,
  onAgent,
  onStage,
  disabled,
}: {
  scene: MotionScene;
  start: number;
  end: number;
  published: boolean;
  revision: SceneDraft | undefined;
  onDraft: (draft: SceneDraft) => void;
  onAgent: (instruction: string) => void;
  onStage: () => void;
  disabled: boolean;
}) {
  const duration = Math.round(scene.seconds * MOTION_FPS);
  const caption = revision?.caption ?? scene.caption ?? "";
  const title = revision?.title ?? scene.title;
  const prompt = revision?.prompt ?? "";
  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-mewq-inspector p-2.5 [--ring:var(--mewq-accent)]">
      <header>
        <h2 className="truncate text-sm font-medium">{scene.title}</h2>
        <p className="font-mono text-2xs tabular-nums text-muted-foreground">
          {motionClock(start)} – {motionClock(end)}
        </p>
      </header>
      <SceneRevisionFields scene={scene} revision={revision} onDraft={onDraft} />
      <Button
        size="sm"
        variant="motion"
        disabled={disabled || !title.trim()}
        onClick={() => {
          if (published) {
            onStage();
            return;
          }
          const updates = [
            title !== scene.title
              ? `Set the scene title to ${JSON.stringify(title)} and submit it in the tool's title field.`
              : "",
            caption !== (scene.caption ?? "")
              ? `Use this exact scene copy: ${JSON.stringify(caption)}. Submit it in the tool's caption field.`
              : "",
            prompt.trim(),
          ].filter(Boolean);
          const target = (revision?.duration ?? duration) / MOTION_FPS;
          onAgent(
            sceneRevisionPrompt(
              scene,
              published,
              target,
              updates.join("\n") ||
                (revision?.duration === undefined || revision.duration === duration
                  ? "Regenerate this scene with its current title, copy and duration."
                  : ""),
            ),
          );
        }}
      >
        <MessageSquarePlusIcon />
        <T>Regenerate scene with Agent</T>
      </Button>
    </div>
  );
}
