// @effect-diagnostics nodeBuiltinImport:off -- The local renderer uses Node's junction checks and disposable native process workspaces.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  DARK_ENGRAVING_KIT_ID,
  MOTION_AUDIO_ASSET_PATH,
  MOTION_FPS,
  MOTION_MAX_SCENES,
  MOTION_MIN_SCENE_FRAMES,
  MOTION_MAX_FRAMES,
  MOTION_VIDEO_ASSET_PATH,
  MotionEpisodeSpec,
  MotionTimeline as MotionTimelineSchema,
  MotionEditOperations,
  MotionEditProposal,
  TEMPLATE_TO_STYLE_KIT_ID,
  type MotionCoverRatio,
  type MotionEditOperation,
  type MotionEpisodeFocalBox,
  MotionReviewMarks,
  MotionWorkflow as MotionWorkflowSchema,
  validMotionExportTitle,
  type MotionAudioAnalysis,
  type MotionExportSettings,
  type MotionExportJob,
  type MotionNleExportFormat,
  type MotionNleExportResult,
  type MotionStyleKitManifest,
  type MotionStyleKitPaletteId,
  type MotionStyleQaReport,
  type MotionTimeline,
  type MotionTimelineCommand,
  type MotionTimelineResult,
  type MotionWorkflow,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";
import {
  HISTORICAL_BEAT_TEMPLATE,
  historicalBeatSkill,
  MotionTemplateRenderSelection,
} from "@t3tools/shared/motionTemplates";
import {
  alignMotionBeatToFrame,
  analyzeMotionBeats,
  MOTION_BEAT_SAMPLE_RATE,
} from "@t3tools/shared/motionBeats";
import { motionCaptionColors, placeMotionCaptions } from "@t3tools/shared/motionCaptions";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { analyzeMotionFrames } from "./MotionFrameAnalysis.ts";
import {
  analysisFrames,
  describeFrame,
  musicHitFrames,
  suggestBeatTrims,
} from "./MotionEditAnalysis.ts";
import { applyMotionEdits } from "./MotionEdit.ts";
import { motionCaptionAss } from "./MotionCaptionRender.ts";
import {
  unwrapMotionWorkspace,
  motionEngravingDirectory,
  scopeMotionWorkspace,
} from "@t3tools/shared/motionPaths";
import {
  ThreadId,
  MotionDeliveryCandidate,
  MotionDeliveryPreferences,
  type MotionDeliveryPart,
  type MotionDeliverySourceKind,
  type MotionVideoTarget,
  type MotionVideoVersionSummary,
} from "@t3tools/contracts";
import { indexMotionVersion, updateMotionVideoIndex } from "./MotionVideoIndex.ts";
import {
  startMotionDelivery,
  readMotionDelivery,
  listMotionDeliveries,
  renderStyleKitCoverPng,
} from "./MotionDelivery.ts";
import { exportMotionNleBundle } from "./MotionNleExport.ts";
import {
  checkStyleKitEntitlement,
  listInstalledStyleKits,
  readMotionEntitlement,
  resolveMotionStyleKit,
} from "./MotionStyleKitPackages.ts";

import {
  compositionHtml,
  motionRuntimeVersion,
  renderFramesPerSecond,
  type MotionSceneInput,
} from "./MotionComposition.ts";
import {
  engravingStarterCss,
  engravingStarterHtml,
  engravingStarterScript,
} from "./MotionEngravingStarter.ts";
import { buildMotionEffectsGraph } from "./MotionEffectsGraph.ts";
import {
  motionMediaPath,
  moveMotionStorage,
  readMotionStorageDefault,
  resolveMotionStorage,
  setMotionStorageDefault,
} from "./MotionStorage.ts";
import { motionClipHasGrade } from "@t3tools/shared/motionEffects";
import { createMotionGradeSession } from "./MotionGradeRenderer.ts";
import {
  bundledMotionTools,
  motionBrowserExecutable,
  motionFontFiles,
  motionHyperframesEnvironment,
  motionToolExecutable,
} from "./MotionToolchain.ts";
import { resolveKitMasterGrade } from "./MotionStyleKits.ts";
import { compileMotionStyleKitEpisode } from "./MotionStyleKitCompiler.ts";
import { runMotionStyleQaGate } from "./MotionStyleQaGate.ts";
import {
  cancelMotionExport,
  encodeMotionExport,
  readMotionExport,
  saveMotionExport,
  startMotionExport,
  type MotionExportRun,
} from "./MotionExport.ts";
import { inspectMotionExportQuality } from "./MotionExportQuality.ts";

export interface MotionProjectInput {
  readonly title: string;
  readonly scenes: readonly MotionSceneInput[];
}

export interface MotionCutItem {
  readonly sceneId: string;
  readonly inSeconds?: number;
  readonly outSeconds?: number;
  readonly brightness?: number;
  readonly saturation?: number;
}

export interface MotionProject {
  readonly title: string;
  readonly scenes: readonly (MotionSceneInput & {
    readonly rendered: boolean;
    readonly relativePath?: string;
    readonly thumbnailPath?: string;
    readonly startFrame?: number;
    readonly origin?: { readonly sceneId: string; readonly inFrame: number };
  })[];
  readonly source?: "published";
  readonly orientation?: "landscape" | "portrait";
  readonly workflow?: MotionWorkflow;
  readonly outputPath?: string;
  readonly masterPath?: string;
  readonly masterFrames?: number;
  readonly batch?: {
    readonly id: string;
    readonly candidates: MotionProject["scenes"];
  };
  readonly cut?: readonly MotionCutItem[];
}

export interface MotionPublication {
  readonly title: string;
  readonly videoPath: string;
  readonly scenes: readonly {
    readonly id: string;
    readonly title: string;
    readonly caption?: string;
    readonly startSeconds: number;
    readonly endSeconds: number;
  }[];
}

export interface MotionPublicationDelivery {
  readonly template?: string;
  readonly preferences?: MotionDeliveryPreferences;
  readonly candidate?: MotionDeliveryCandidate;
}

export interface MotionReplacement {
  readonly sceneId: string;
  readonly videoPath: string;
  readonly seconds?: number;
  readonly expectedRelativePath?: string;
  readonly title?: string;
  readonly caption?: string;
  readonly batchId?: string;
  readonly expectedMasterPath?: string;
}

export interface MotionRender {
  readonly sceneId: string;
  readonly relativePath: string;
  readonly cached: boolean;
}

export interface MotionExport {
  readonly relativePath: string;
  readonly sceneCount: number;
  readonly localFilePath?: string;
}

const demo = {
  title: "海港来信",
  scenes: [
    { id: "harbor", title: "潮水进入旧港", caption: "晨雾里，渔船把一封信带回岸边。", seconds: 3 },
    {
      id: "letter",
      title: "一封远方来信",
      caption: "薄纸画着航线，最后一个圆点落在家乡。",
      seconds: 3,
      focusX: 68,
    },
    {
      id: "return",
      title: "灯塔指向归途",
      caption: "每一道光，都在等下一艘回港的船。",
      seconds: 3,
    },
  ],
} satisfies MotionProjectInput;

const directoryName = ".mewq-motion";
const renderDirectory = "renders";
const manifestName = "motion.json";
const timelineName = "timeline.json";
const sceneIdPattern = /^[a-z0-9][a-z0-9-]{0,31}$/;
const accentPattern = /^#[0-9a-f]{6}$/i;
const outputPattern = /\/(?:final|source-master)-[0-9a-f]{24}\.mp4$/;
const publishedClipPattern = /\/([a-z0-9-]+)-[0-9a-f]{24}\.mp4$/;
const editIdPattern = /^[a-z0-9-]{1,64}$/;
const decodeTimeline = Schema.decodeUnknownSync(Schema.fromJsonString(MotionTimelineSchema));
const decodeWorkflow = Schema.decodeUnknownSync(MotionWorkflowSchema);
const runFile = NodeUtil.promisify(NodeChildProcess.execFile);
const operations = new Map<string, Promise<void>>();

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invalid motion project data.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new Error(`Invalid ${label}.`);
  }
  return value.trim();
}

function sceneCaption(value: unknown) {
  if (typeof value !== "string" || value.length > 220) throw new Error("Invalid scene caption.");
  return value;
}

function number(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid ${label}.`);
  }
  return value;
}

function assertSceneId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !sceneIdPattern.test(value)) {
    throw new Error("Invalid scene ID. Use lowercase letters, digits, and hyphens.");
  }
}

const isMotionTemplateRenderSelection = Schema.is(MotionTemplateRenderSelection);

function parseProject(input: unknown): MotionProjectInput {
  const project = asObject(input);
  if (
    !Array.isArray(project.scenes) ||
    project.scenes.length < 1 ||
    project.scenes.length > MOTION_MAX_SCENES
  ) {
    throw new Error("A motion project needs 1–24 scenes.");
  }
  const scenes = project.scenes.map((item: unknown): MotionSceneInput => {
    const { id, title, caption, seconds, accent, focusX, template } = asObject(item);
    assertSceneId(id);
    if (accent !== undefined && (typeof accent !== "string" || !accentPattern.test(accent))) {
      throw new Error("Invalid scene accent. Use a six-digit hex color.");
    }
    if (template !== undefined && !isMotionTemplateRenderSelection(template)) {
      throw new Error("Choose an available Motion template version and aspect ratio.");
    }
    return {
      id,
      title: text(title, "scene title", 60),
      caption: sceneCaption(caption),
      seconds: number(seconds, "scene duration", 0.5, 30),
      ...(accent === undefined ? {} : { accent }),
      ...(focusX === undefined ? {} : { focusX: number(focusX, "focus position", 0, 100) }),
      ...(template === undefined ? {} : { template }),
    };
  });
  if (new Set(scenes.map((scene) => scene.id)).size !== scenes.length) {
    throw new Error("Scene IDs must be unique.");
  }
  if (scenes.reduce((total, scene) => total + scene.seconds, 0) > 300) {
    throw new Error("A motion project may have up to 300 seconds of scenes.");
  }
  return { title: text(project.title, "project title", 60), scenes };
}

function parseCut(input: unknown, project: MotionProjectInput, limit = 24) {
  if (!Array.isArray(input) || input.length === 0 || input.length > limit) {
    throw new Error(`A motion cut needs 1–${limit} clips.`);
  }
  const cut = input.map((item: unknown) => {
    const { sceneId, inSeconds, outSeconds, brightness, saturation } = asObject(item);
    assertSceneId(sceneId);
    const scene = project.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) throw new Error("The motion cut references an unknown scene.");
    const duration = Math.round(scene.seconds * renderFramesPerSecond) / renderFramesPerSecond;
    const start = number(inSeconds ?? 0, "clip start", 0, duration);
    const end = number(outSeconds ?? duration, "clip end", start, duration);
    if (end - start + 0.000001 < 1 / renderFramesPerSecond) {
      throw new Error("A motion clip must fill at least one frame.");
    }
    return {
      sceneId,
      inSeconds: start,
      outSeconds: end,
      brightness: number(brightness ?? 0, "brightness", -1, 1),
      saturation: number(saturation ?? 1, "saturation", 0, 3),
    };
  });
  if (cut.reduce((total, clip) => total + clip.outSeconds - clip.inSeconds, 0) > 300.000001) {
    throw new Error("A motion cut may have up to 300 seconds of video.");
  }
  return cut;
}

function isMissing(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

async function existingStat(path: string) {
  try {
    return await NodeFSP.lstat(path);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

async function workspaceDirectory(path: string, create: boolean) {
  if (create) {
    try {
      await NodeFSP.mkdir(path);
    } catch (error) {
      if (!(typeof error === "object" && error && "code" in error && error.code === "EEXIST")) {
        throw error;
      }
    }
  }
  const stat = await existingStat(path);
  if (!stat) return undefined;
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error("Expected a regular motion workspace directory.");
  }
  return path;
}

function renderPrefix(root: string, workspace: string) {
  return `${NodePath.relative(root, workspace).split(NodePath.sep).join("/")}/${renderDirectory}/`;
}

function scopedVideo(root: string, workspace: string, value: string) {
  return MOTION_VIDEO_ASSET_PATH.test(value) && value.startsWith(renderPrefix(root, workspace));
}

async function readManifest(workspace: string) {
  const path = NodePath.join(workspace, manifestName);
  const stat = await existingStat(path);
  if (!stat) return undefined;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) {
    throw new Error("Expected a regular motion manifest smaller than 128 KB.");
  }
  return asObject(JSON.parse(await NodeFSP.readFile(path, "utf8")) as unknown);
}

async function writeMotionData(workspace: string, name: string, data: unknown) {
  const temporary = NodePath.join(workspace, `${NodeCrypto.randomUUID()}.json`);
  await NodeFSP.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
  try {
    await NodeFSP.rename(temporary, NodePath.join(workspace, name));
  } catch (error) {
    await NodeFSP.unlink(temporary).catch(() => undefined);
    throw error;
  }
}

const reviewMarksFile = "review-marks.json";
const decodeReviewMarks = Schema.decodeUnknownSync(Schema.fromJsonString(MotionReviewMarks));
const validateReviewMarks = Schema.decodeUnknownSync(MotionReviewMarks);

async function readReviewMarks(workspace: string) {
  const file = NodePath.join(workspace, reviewMarksFile);
  const info = await existingStat(file);
  if (!info) return [];
  if (!info.isFile() || info.isSymbolicLink() || info.size > 512 * 1024)
    throw new Error("Invalid video review marks file.");
  return decodeReviewMarks(await NodeFSP.readFile(file, "utf8"));
}

async function writeManifest(workspace: string, project: MotionProject) {
  const workflow = project.workflow ?? (await readManifest(workspace))?.workflow;
  await writeMotionData(workspace, manifestName, workflow ? { ...project, workflow } : project);
}

async function readWorkflow(
  workspace: string,
  manifest?: Record<string, unknown>,
): Promise<MotionWorkflow> {
  if (manifest?.workflow !== undefined) return decodeWorkflow(manifest.workflow);
  if (await existingStat(NodePath.join(workspace, timelineName))) {
    const timeline = await readTimeline(workspace, timelineName);
    return { stage: "post", revisionId: "initial", timelineId: timeline.id ?? "main" };
  }
  return { stage: "create", revisionId: "initial" };
}

function assertCreation(workflow: MotionWorkflow, expectedRevisionId?: string) {
  if (workflow.stage !== "create")
    throw new Error("The creation is locked. Start a new creation revision first.");
  if (
    (workflow.revisionId !== "initial" || expectedRevisionId !== undefined) &&
    expectedRevisionId !== workflow.revisionId
  ) {
    throw new Error(
      "The creation revision changed. Use the revision ID from the current storyboard.",
    );
  }
}

const digest = (value: unknown) =>
  NodeCrypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);

function scenePath(root: string, workspace: string, title: string, scene: MotionSceneInput) {
  const html = compositionHtml(title, scene);
  return `${renderPrefix(root, workspace)}${scene.id}-${digest([motionRuntimeVersion, html])}.mp4`;
}

async function hasMedia(path: string) {
  const stat = await existingStat(path);
  return stat?.isFile() === true && !stat.isSymbolicLink() && stat.size > 0;
}

async function describeScene(
  root: string,
  scene: MotionSceneInput,
  relativePath: string | undefined,
) {
  if (!relativePath || !(await hasMedia(NodePath.join(root, relativePath)))) {
    return { ...scene, rendered: false };
  }
  const thumbnail = relativePath.replace(/\.mp4$/, ".jpg");
  return {
    ...scene,
    rendered: true,
    relativePath,
    ...((await hasMedia(NodePath.join(root, thumbnail))) ? { thumbnailPath: thumbnail } : {}),
  };
}

async function projectView(
  root: string,
  workspace: string,
  project: MotionProjectInput,
  previous?: Record<string, unknown>,
): Promise<MotionProject> {
  const renders = await workspaceDirectory(NodePath.join(workspace, renderDirectory), false);
  const published = previous?.source === "published";
  const storedClips = new Map<string, string>();
  const storedOrigins = new Map<string, NonNullable<MotionProject["scenes"][number]["origin"]>>();
  if (published && Array.isArray(previous.scenes)) {
    for (const entry of previous.scenes as unknown[]) {
      const scene = asObject(entry);
      if (
        typeof scene.relativePath === "string" &&
        scopedVideo(root, workspace, scene.relativePath) &&
        publishedClipPattern.exec(scene.relativePath)?.[1] === scene.id &&
        typeof scene.id === "string"
      ) {
        storedClips.set(scene.id, scene.relativePath);
        if (scene.origin && typeof scene.origin === "object") {
          const { sceneId, inFrame } = asObject(scene.origin);
          if (
            typeof sceneId === "string" &&
            sceneIdPattern.test(sceneId) &&
            typeof inFrame === "number" &&
            Number.isInteger(inFrame) &&
            inFrame >= 0 &&
            inFrame < MOTION_MAX_FRAMES
          ) {
            storedOrigins.set(scene.id, { sceneId, inFrame });
          }
        }
      }
    }
  }
  const scenes = await Promise.all(
    project.scenes.map(async (scene) => {
      const media = await describeScene(
        root,
        scene,
        renders &&
          (published
            ? storedClips.get(scene.id)
            : scenePath(root, workspace, project.title, scene)),
      );
      const origin = storedOrigins.get(scene.id);
      return origin ? { ...media, origin } : media;
    }),
  );
  const output = previous?.outputPath;
  const outputPath =
    typeof output === "string" &&
    scopedVideo(root, workspace, output) &&
    outputPattern.test(output) &&
    renders &&
    (await hasMedia(NodePath.join(root, output)))
      ? output
      : undefined;
  const master = previous?.masterPath;
  const frames = previous?.masterFrames;
  const masterPath =
    typeof master === "string" &&
    scopedVideo(root, workspace, master) &&
    renders &&
    typeof frames === "number" &&
    Number.isInteger(frames) &&
    frames > 0 &&
    frames <= MOTION_MAX_FRAMES &&
    (await hasMedia(NodePath.join(root, master)))
      ? master
      : undefined;
  let nextFrame = 0;
  let batch: MotionProject["batch"];
  if (
    previous?.batch &&
    typeof previous.batch === "object" &&
    !Array.isArray(previous.batch) &&
    renders
  ) {
    const value = asObject(previous.batch);
    if (
      typeof value.id === "string" &&
      editIdPattern.test(value.id) &&
      Array.isArray(value.candidates)
    ) {
      const candidates = await Promise.all(
        (value.candidates as unknown[]).slice(0, 24).map(async (raw) => {
          try {
            const candidate = asObject(raw);
            const media = candidate.relativePath;
            if (
              typeof media !== "string" ||
              !scopedVideo(root, workspace, media) ||
              publishedClipPattern.exec(media)?.[1] !== candidate.id ||
              !scenes.some(({ id }) => id === candidate.id)
            )
              return undefined;
            const parsed = parseProject({ title: project.title, scenes: [candidate] }).scenes[0];
            if (!parsed) return undefined;
            const result = await describeScene(root, parsed, media);
            const origin = storedOrigins.get(parsed.id);
            return origin ? { ...result, origin } : result;
          } catch {
            return undefined;
          }
        }),
      );
      batch = {
        id: value.id,
        candidates: candidates.flatMap((item) => (item?.rendered ? [item] : [])),
      };
    }
  }
  let cut: readonly MotionCutItem[] | undefined;
  if (previous?.cut !== undefined) {
    try {
      cut = parseCut(previous.cut, project);
    } catch {
      // A shorter or removed scene can invalidate the previous cut without invalidating its MP4.
    }
  }
  return {
    title: project.title,
    scenes: masterPath
      ? scenes.map((scene) => {
          const startFrame = nextFrame;
          nextFrame += Math.round(scene.seconds * MOTION_FPS);
          return { ...scene, startFrame };
        })
      : scenes,
    ...(published
      ? ({
          source: "published",
          orientation: previous.orientation === "portrait" ? "portrait" : "landscape",
        } as const)
      : scenes[0]?.template
        ? { orientation: scenes[0].template.aspectRatio === "9:16" ? "portrait" : "landscape" }
        : {}),
    ...(outputPath ? { outputPath } : {}),
    ...(masterPath && typeof frames === "number" ? { masterPath, masterFrames: frames } : {}),
    ...(batch ? { batch } : {}),
    ...(cut ? { cut } : {}),
  };
}

async function mutateRoot<A>(
  projectRoot: string,
  mutate: (root: string) => Promise<A>,
): Promise<A> {
  const root = await NodeFSP.realpath(projectRoot);
  const operation = (operations.get(root) ?? Promise.resolve()).then(() => mutate(root));
  const finished = operation.then(
    () => undefined,
    () => undefined,
  );
  operations.set(root, finished);
  try {
    return await operation;
  } finally {
    if (operations.get(root) === finished) operations.delete(root);
  }
}

function mutateVideo<A>(
  projectRoot: string,
  key: string | undefined,
  stateDir: string | undefined,
  mutate: (root: string) => Promise<A>,
) {
  return mutateRoot(projectRoot, async (root) => {
    const result = await mutate(root);
    if (stateDir && key) {
      const { threadId, target } = unwrapMotionWorkspace(key);
      const { workspace, storageRoot } = await resolveMotionStorage(root, key, false, stateDir);
      if (workspace) {
        const summary = await describeMotionVideo(target ?? legacyVideo, workspace, storageRoot);
        if (summary) indexMotionVersion(stateDir, threadId, summary);
      }
    }
    return result;
  });
}

export async function createMotionProject(
  projectRoot: string,
  input?: MotionProjectInput,
  threadId?: string,
  expectedRevisionId?: string,
  stateDir?: string,
): Promise<MotionProject> {
  const project = parseProject(input ?? demo);
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const { workspace, storageRoot: root } = await resolveMotionStorage(
      projectFolder,
      threadId,
      true,
      stateDir,
    );
    if (!workspace) throw new Error("Could not create the motion workspace.");
    const previous = await readManifest(workspace);
    if (threadId) assertCreation(await readWorkflow(workspace, previous), expectedRevisionId);
    let unchanged = false;
    if (previous && previous.source !== "published") {
      try {
        unchanged = digest(parseProject(previous)) === digest(project);
      } catch {
        // An unreadable previous storyboard cannot supply the new project's media offsets.
      }
    }
    const view = await projectView(root, workspace, project, unchanged ? previous : undefined);
    await writeManifest(workspace, view);
    return view;
  });
}

async function getProject(root: string, threadId?: string, stateDir?: string) {
  const { workspace, storageRoot } = await resolveMotionStorage(root, threadId, false, stateDir);
  const manifest = workspace ? await readManifest(workspace) : undefined;
  if (!workspace || !manifest) throw new Error("Create a motion storyboard before rendering.");
  return { workspace, storageRoot, manifest, project: parseProject(manifest) };
}

export async function readMotionProject(
  projectRoot: string,
  threadId?: string,
  stateDir?: string,
): Promise<MotionProject> {
  const projectFolder = await NodeFSP.realpath(projectRoot);
  const {
    workspace,
    storageRoot: root,
    project,
    manifest,
  } = await getProject(projectFolder, threadId, stateDir);
  const view = await projectView(root, workspace, project, manifest);
  return threadId ? { ...view, workflow: await readWorkflow(workspace, manifest) } : view;
}

async function requestedTool(
  command: string,
  args: string[],
  cwd: string,
  environment?: NodeJS.ProcessEnv,
) {
  return runFile(motionToolExecutable(command), args, {
    cwd,
    env: {
      ...motionHyperframesEnvironment(),
      ...process.env,
      ...environment,
      DO_NOT_TRACK: "1",
      HYPERFRAMES_NO_TELEMETRY: "1",
    },
    timeout: 300_000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
}

type AudioSignal = Omit<MotionAudioAnalysis, "path">;
const audioAnalysisCache = new Map<string, Promise<AudioSignal>>();

async function readAudioSignal(file: string): Promise<AudioSignal> {
  const cwd = NodePath.dirname(file);
  const { stdout } = await requestedTool(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=index",
      "-of",
      "csv=p=0",
      file,
    ],
    cwd,
  );
  if (!stdout.trim()) return { peaks: "", hits: [], soft: [] };
  await using temporary = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-signal-"),
  );
  const pcmPath = NodePath.join(temporary.path, "audio.pcm");
  const rate = MOTION_BEAT_SAMPLE_RATE;
  const maxSeconds = MOTION_MAX_FRAMES / MOTION_FPS;
  await requestedTool(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-t",
      String(maxSeconds),
      "-ac",
      "1",
      "-af",
      `aresample=${rate}:async=1:first_pts=0`,
      "-f",
      "f32le",
      pcmPath,
    ],
    temporary.path,
  );
  const pcm = await NodeFSP.readFile(pcmPath);
  const samples = new Float32Array(Math.min(Math.floor(pcm.length / 4), rate * maxSeconds));
  for (let index = 0; index < samples.length; index++) samples[index] = pcm.readFloatLE(index * 4);
  const count = Math.min(MOTION_MAX_FRAMES, Math.ceil((samples.length * MOTION_FPS) / rate));
  const peaks = Buffer.alloc(count);
  for (let frame = 0; frame < count; frame++) {
    const from = Math.floor((frame * rate) / MOTION_FPS);
    const to = Math.min(samples.length, Math.floor(((frame + 1) * rate) / MOTION_FPS));
    let peak = 0;
    for (let index = from; index < to; index++) peak = Math.max(peak, Math.abs(samples[index]!));
    peaks[frame] = Math.min(255, Math.round(peak * 255));
  }
  const { hits, soft } = analyzeMotionBeats([samples], rate);
  return { peaks: peaks.toString("base64"), hits, soft };
}

async function cachedAudioSignal(file: string) {
  const stat = await NodeFSP.stat(file);
  const key = JSON.stringify([file, stat.size, stat.mtimeMs]);
  const pending = audioAnalysisCache.get(key) ?? readAudioSignal(file);
  audioAnalysisCache.delete(key);
  audioAnalysisCache.set(key, pending);
  if (audioAnalysisCache.size > 64)
    audioAnalysisCache.delete(audioAnalysisCache.keys().next().value!);
  try {
    return await pending;
  } catch (error) {
    if (audioAnalysisCache.get(key) === pending) audioAnalysisCache.delete(key);
    throw error;
  }
}

async function probeVideo(path: string) {
  const { stdout } = await requestedTool(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-show_entries",
      "stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,duration:format=duration",
      "-of",
      "json",
      path,
    ],
    NodePath.dirname(path),
  );
  const info = JSON.parse(stdout) as {
    streams?: Array<{
      codec_name?: string;
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      sample_rate?: string;
      duration?: string;
    }>;
    format?: { duration?: string };
  };
  const video = info.streams?.find((stream) => stream.codec_type === "video");
  const audio = info.streams?.find((stream) => stream.codec_type === "audio");
  const duration = Number(video?.duration ?? info.format?.duration);
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0) {
    throw new Error("The selected file has no playable video stream.");
  }
  return {
    ...video,
    width: video.width,
    height: video.height,
    duration,
    hasAudio: audio !== undefined,
    audioCodec: audio?.codec_name,
    audioSampleRate: audio?.sample_rate,
  };
}

function videoSize(
  orientation: MotionProject["orientation"],
  resolution: MotionExportSettings["resolution"] = 1080,
) {
  const long = (resolution * 16) / 9;
  return orientation === "portrait"
    ? { width: resolution, height: long }
    : { width: long, height: resolution };
}

function frameFit(
  width: number,
  height: number,
  framing: MotionTimeline["video"][number]["framing"],
) {
  if (framing === "fill") {
    return `scale=${width}:${height}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${width}:${height},setsar=1`;
  }
  if (framing === "original") {
    return `crop='min(iw,${width})':'min(ih,${height})',pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  }
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

function audioFilter(input: number, overlay: MotionTimeline["audio"][number], index: number) {
  const length = (overlay.outFrame - overlay.inFrame) / MOTION_FPS;
  const pitch = 2 ** ((overlay.pitch ?? 0) / 12);
  const pitchFilters =
    pitch === 1 ? "" : `,asetrate=${Math.round(48000 * pitch)},aresample=48000,atempo=${1 / pitch}`;
  const gain = overlay.gainDb === undefined ? overlay.volume : 10 ** (overlay.gainDb / 20);
  const time = `(t*${MOTION_FPS}+${overlay.inFrame})`;
  const fadeIn = overlay.fadeIn
    ? `*clip((${time}-${overlay.fadeIn.startFrame})/${overlay.fadeIn.endFrame - overlay.fadeIn.startFrame},0,1)`
    : "";
  const fadeOut = overlay.fadeOut
    ? `*clip((${overlay.fadeOut.endFrame}-${time})/${overlay.fadeOut.endFrame - overlay.fadeOut.startFrame},0,1)`
    : "";
  const delay = Math.round((overlay.startFrame * 1000) / MOTION_FPS);
  return `[${input}:a:0]atrim=start=${overlay.inFrame / MOTION_FPS}:end=${overlay.outFrame / MOTION_FPS},asetpts=PTS-STARTPTS,aresample=48000${pitchFilters},apad=whole_dur=${length},asetpts=N/SR/TB,atrim=duration=${length},volume='${gain}${fadeIn}${fadeOut}':eval=frame,adelay=${delay}:all=1[overlay${index}]`;
}

async function verifyVideo(
  path: string,
  duration: number,
  orientation?: MotionProject["orientation"],
  preview = false,
  settings?: MotionExportSettings,
  expectAudio?: boolean,
) {
  const video = await probeVideo(path);
  const size = videoSize(orientation, settings?.resolution);
  if (
    video?.codec_name !== "h264" ||
    video.width !== size.width / (preview ? 3 : 1) ||
    video.height !== size.height / (preview ? 3 : 1) ||
    video.r_frame_rate !== `${settings?.frameRate ?? MOTION_FPS}/1` ||
    (expectAudio === true &&
      (video.audioCodec !== "aac" ||
        video.audioSampleRate !== String(settings?.audioSampleRate))) ||
    Math.abs(video.duration - duration) > 0.1
  ) {
    throw new Error("Output video failed resolution, frame rate, or duration verification.");
  }
}

async function hyperframesCli() {
  const executable = process.env.MEWQ_HYPERFRAMES_CLI ?? bundledMotionTools().hyperframes;
  if (!executable || !NodePath.isAbsolute(executable)) {
    throw new Error(
      "Set MEWQ_HYPERFRAMES_CLI to the absolute path of the installed HyperFrames 0.9.97 JavaScript CLI.",
    );
  }
  const manifest = JSON.parse(
    await NodeFSP.readFile(
      NodePath.resolve(NodePath.dirname(executable), "..", "package.json"),
      "utf8",
    ),
  ) as { name?: string; version?: string };
  if (
    manifest.name !== "hyperframes" ||
    `hyperframes-${manifest.version}` !== motionRuntimeVersion
  ) {
    throw new Error("The local animation workspace requires HyperFrames 0.9.97.");
  }
  return executable;
}

const engravingAudioName = /^original\.(aac|flac|m4a|mp3|ogg|opus|wav)$/i;
const engravingTakeId = /^[\da-f-]{36}$/;
const engravingMain = "engraving-take.json";

function isEngravingOutput(projectFolder: string, threadId: string, path: string) {
  const folder = NodePath.join(projectFolder, motionEngravingDirectory(threadId));
  const [take, name, ...rest] = NodePath.relative(folder, path).split(NodePath.sep);
  return (
    take !== undefined &&
    engravingTakeId.test(take) &&
    name !== undefined &&
    /^engraving-[\da-f-]{36}\.mp4$/.test(name) &&
    rest.length === 0
  );
}

async function engravingDirectory(root: string, threadId: string, takeId: string, create: boolean) {
  if (!engravingTakeId.test(takeId)) throw new Error("Choose a valid engraving take.");
  let folder = root;
  for (const part of [...motionEngravingDirectory(threadId).split("/"), takeId]) {
    const directory = await workspaceDirectory(NodePath.join(folder, part), create);
    if (!directory) throw new Error("The engraving take is unavailable in this session.");
    folder = directory;
  }
  return folder;
}

export async function prepareMotionEngraving(
  projectRoot: string,
  threadId: string,
  audioPath: string,
  fileName: string,
  title: string,
  ratio: "16:9" | "9:16",
  skill = historicalBeatSkill,
  accent?: string,
) {
  const root = await NodeFSP.realpath(projectRoot);
  const audio = `original${NodePath.extname(fileName).toLowerCase()}`;
  const stat = await existingStat(audioPath);
  if (
    !engravingAudioName.test(audio) ||
    !stat?.isFile() ||
    stat.isSymbolicLink() ||
    stat.size > 100 * 1024 * 1024
  ) {
    throw new Error("Choose an uploaded audio file up to 100 MB for the engraving template.");
  }
  const cli = await hyperframesCli();
  const takeId = NodeCrypto.randomUUID();
  const directory = await engravingDirectory(root, threadId, takeId, true);
  await using scratch = await NodeFSP.mkdtempDisposable(NodePath.join(directory, ".prepare-"));
  const pcm = NodePath.join(scratch.path, "mono.pcm");
  await requestedTool(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-i",
      audioPath,
      "-vn",
      "-map",
      "0:a:0",
      "-t",
      "300.1",
      "-ac",
      "1",
      "-ar",
      String(MOTION_BEAT_SAMPLE_RATE),
      "-f",
      "s16le",
      pcm,
    ],
    scratch.path,
  );
  const bytes = await NodeFSP.readFile(pcm);
  const samples = Float32Array.from(
    { length: Math.floor(bytes.length / 2) },
    (_, index) => bytes.readInt16LE(index * 2) / 32768,
  );
  const beats = analyzeMotionBeats([samples], MOTION_BEAT_SAMPLE_RATE);
  const duration = secondsAtFrame(beats.durationSeconds);
  if (
    duration < MOTION_MIN_SCENE_FRAMES / MOTION_FPS ||
    beats.durationSeconds > MOTION_MAX_FRAMES / MOTION_FPS + 0.001
  ) {
    throw new Error("The original soundtrack must be between 0.5 and 300 seconds.");
  }
  const document = {
    template: HISTORICAL_BEAT_TEMPLATE,
    version: 1,
    audio,
    audioHash: await digestFile(audioPath),
    duration,
    ratio,
  };
  await Promise.all([
    NodeFSP.copyFile(audioPath, NodePath.join(directory, audio), NodeFS.constants.COPYFILE_EXCL),
    NodeFSP.copyFile(
      NodePath.resolve(NodePath.dirname(cli), "../dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js"),
      NodePath.join(directory, "mewq-gsap.min.js"),
      NodeFS.constants.COPYFILE_EXCL,
    ),
    NodeFSP.writeFile(
      NodePath.join(directory, "index.html"),
      engravingStarterHtml(title, duration, ratio, accent),
      { flag: "wx" },
    ),
    NodeFSP.writeFile(NodePath.join(directory, "engraving.css"), engravingStarterCss, {
      flag: "wx",
    }),
    NodeFSP.writeFile(NodePath.join(directory, "engraving.js"), engravingStarterScript, {
      flag: "wx",
    }),
    NodeFSP.writeFile(NodePath.join(directory, "SKILL.md"), `${skill}\n`, { flag: "wx" }),
    writeMotionData(directory, "beats.json", { ...beats, fps: MOTION_FPS }),
    writeMotionData(directory, "storyboard.json", {
      title,
      scenes: [],
    }),
  ]);
  await writeMotionData(directory, engravingMain, document);
  return {
    takeId,
    directory: NodePath.relative(root, directory).split(NodePath.sep).join("/"),
    durationSeconds: beats.durationSeconds,
    strongBeats: beats.hits.length,
    softBeats: beats.soft.length,
  };
}

export async function renderMotionEngraving(projectRoot: string, threadId: string, takeId: string) {
  const root = await NodeFSP.realpath(projectRoot);
  const directory = await engravingDirectory(root, threadId, takeId, false);
  const metadataPath = NodePath.join(directory, engravingMain);
  const info = await existingStat(metadataPath);
  if (!info?.isFile() || info.isSymbolicLink() || info.size > 4096)
    throw new Error("The engraving take is incomplete.");
  const { audio, audioHash, duration, ratio } = asObject(
    JSON.parse(await NodeFSP.readFile(metadataPath, "utf8")),
  );
  if (
    typeof audio !== "string" ||
    !engravingAudioName.test(audio) ||
    typeof audioHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(audioHash) ||
    typeof duration !== "number" ||
    !Number.isFinite(duration) ||
    duration < 0.5 ||
    duration > 300 ||
    (ratio !== "16:9" && ratio !== "9:16")
  ) {
    throw new Error("The engraving take metadata is invalid.");
  }
  const track = NodePath.join(directory, audio);
  const trackInfo = await existingStat(track);
  if (!trackInfo?.isFile() || trackInfo.isSymbolicLink())
    throw new Error("The original soundtrack is unavailable.");
  if ((await digestFile(track)) !== audioHash)
    throw new Error(
      "The original soundtrack has changed. Prepare a new take with the intended file.",
    );
  const cli = await hyperframesCli();
  const browser = motionBrowserExecutable();
  await using scratch = await NodeFSP.mkdtempDisposable(NodePath.join(directory, ".render-"));
  const silent = NodePath.join(scratch.path, "picture.mp4");
  await requestedTool(
    process.execPath,
    [cli, "render", "--fps", String(MOTION_FPS), "--output", silent, directory],
    directory,
    browser ? { HYPERFRAMES_BROWSER_PATH: browser } : undefined,
  );
  const combined = NodePath.join(scratch.path, "combined.mp4");
  const { stdout } = await requestedTool(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=codec_name",
      "-of",
      "csv=p=0",
      track,
    ],
    directory,
  );
  const audioCodec = ["aac", "mp3"].includes(stdout.trim()) ? "copy" : "aac";
  await requestedTool(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-i",
      silent,
      "-protocol_whitelist",
      "file",
      "-i",
      track,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "copy",
      "-c:a",
      audioCodec,
      "-movflags",
      "+faststart",
      combined,
    ],
    directory,
  );
  await verifyVideo(combined, duration, ratio === "9:16" ? "portrait" : "landscape");
  const output = NodePath.join(directory, `engraving-${NodeCrypto.randomUUID()}.mp4`);
  await createThumbnail(combined, duration);
  await NodeFSP.rename(combined, output);
  const frame = output.replace(/\.mp4$/, ".jpg");
  await NodeFSP.rename(combined.replace(/\.mp4$/, ".jpg"), frame);
  return {
    relativePath: NodePath.relative(root, output).split(NodePath.sep).join("/"),
    previewFramePath: NodePath.relative(root, frame).split(NodePath.sep).join("/"),
    audioCopied: audioCodec === "copy",
  };
}

const decodeStyleKitEpisode = Schema.decodeUnknownSync(MotionEpisodeSpec, {
  onExcessProperty: "error",
});

function toPosixRelative(root: string, target: string): string {
  return NodePath.relative(root, target).split(NodePath.sep).join("/");
}

function isOutsideDirectory(root: string, target: string): boolean {
  const relative = NodePath.relative(root, target);
  return (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${NodePath.sep}`) ||
    NodePath.isAbsolute(relative)
  );
}

async function resolveProjectFile(root: string, relativePath: string, label: string) {
  const candidate = NodePath.resolve(root, relativePath);
  if (
    NodePath.isAbsolute(relativePath) ||
    /^[a-z]:/i.test(relativePath) ||
    relativePath.includes("\0") ||
    isOutsideDirectory(root, candidate)
  ) {
    throw new Error(`Choose a ${label} inside the project using a project-relative path.`);
  }
  const realPath = await NodeFSP.realpath(candidate);
  const stat = await existingStat(realPath);
  if (isOutsideDirectory(root, realPath) || !stat?.isFile()) {
    throw new Error(`Choose an existing regular ${label} inside the project.`);
  }
  return realPath;
}

async function extractAudioBeatsFromFile(audioPath: string, fileName: string, scratchDir: string) {
  const audio = `original${NodePath.extname(fileName).toLowerCase()}`;
  const stat = await existingStat(audioPath);
  if (
    !engravingAudioName.test(audio) ||
    !stat?.isFile() ||
    stat.isSymbolicLink() ||
    stat.size > 100 * 1024 * 1024
  ) {
    throw new Error("Choose a supported audio file up to 100 MB.");
  }
  const pcm = NodePath.join(scratchDir, "mono.pcm");
  await requestedTool(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-i",
      audioPath,
      "-vn",
      "-map",
      "0:a:0",
      "-t",
      "300.1",
      "-ac",
      "1",
      "-ar",
      String(MOTION_BEAT_SAMPLE_RATE),
      "-f",
      "s16le",
      pcm,
    ],
    scratchDir,
  );
  const bytes = await NodeFSP.readFile(pcm);
  const samples = Float32Array.from(
    { length: Math.floor(bytes.length / 2) },
    (_, index) => bytes.readInt16LE(index * 2) / 32768,
  );
  const rawBeats = analyzeMotionBeats([samples], MOTION_BEAT_SAMPLE_RATE);
  const durationSeconds = secondsAtFrame(rawBeats.durationSeconds);
  if (
    durationSeconds < MOTION_MIN_SCENE_FRAMES / MOTION_FPS ||
    rawBeats.durationSeconds > MOTION_MAX_FRAMES / MOTION_FPS + 0.001
  ) {
    throw new Error("The original soundtrack must be between 0.5 and 300 seconds.");
  }
  const hits = [
    ...new Set(rawBeats.hits.map((cue) => alignMotionBeatToFrame(cue, MOTION_FPS))),
  ].filter((cue) => cue < durationSeconds);
  const soft = [
    ...new Set(rawBeats.soft.map((cue) => alignMotionBeatToFrame(cue, MOTION_FPS))),
  ].filter((cue) => cue < durationSeconds && !hits.includes(cue));
  const intervals: number[] = [];
  for (let i = 1; i < hits.length; i++) {
    const gap = hits[i]! - hits[i - 1]!;
    if (gap >= 0.25 && gap <= 1.5) intervals.push(gap);
  }
  intervals.sort((a, b) => a - b);
  const medianGap = intervals.length >= 2 ? intervals[Math.floor(intervals.length / 2)] : undefined;
  const suggestedBpm = medianGap ? Math.round(60 / medianGap) : undefined;
  return {
    audio,
    audioHash: await digestFile(audioPath),
    durationSeconds,
    hits,
    soft,
    ...(suggestedBpm !== undefined ? { suggestedBpm } : {}),
  };
}

export async function inspectMotionStyleKit(
  kitId?: string,
  version?: number,
  stateDir?: string,
) {
  const targetId = kitId ?? DARK_ENGRAVING_KIT_ID;
  const resolved = await resolveMotionStyleKit(stateDir, targetId, version);
  if (!resolved) {
    throw new Error(`Unknown motion style kit "${targetId}"${version ? ` v${version}` : ""}.`);
  }
  const { kits, entitlement } = await listInstalledStyleKits(stateDir);
  const fonts = motionFontFiles();
  return {
    kit: resolved.kit,
    tier: resolved.tier,
    source: resolved.source,
    entitled: checkStyleKitEntitlement(entitlement, resolved.kit.id, resolved.tier),
    entitlement,
    availableKits: kits.map((item) => ({
      id: item.id,
      version: item.version,
      name: item.name,
      freedom: item.freedom,
      visualTheme: item.visualTheme,
      tier: item.tier,
      source: item.source,
      entitled: item.entitled,
      ratios: [...item.ratios],
    })),
    lockedFonts: {
      display: Boolean(fonts.display),
      body: Boolean(fonts.body),
      mono: Boolean(fonts.mono),
    },
  };
}

export async function analyzeMotionAudioBeats(
  projectRoot: string,
  _threadId: string,
  audioInput: { readonly path: string; readonly fileName: string; readonly projectRelative?: boolean },
) {
  const root = await NodeFSP.realpath(projectRoot);
  const resolvedAudio = audioInput.projectRelative
    ? await resolveProjectFile(root, audioInput.path, "audio file")
    : audioInput.path;
  await using scratch = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-beats-"),
  );
  const analyzed = await extractAudioBeatsFromFile(resolvedAudio, audioInput.fileName, scratch.path);
  return {
    audioHash: analyzed.audioHash,
    fileName: audioInput.fileName,
    durationSeconds: analyzed.durationSeconds,
    fps: MOTION_FPS,
    hits: analyzed.hits,
    soft: analyzed.soft,
    strongBeats: analyzed.hits.length,
    softBeats: analyzed.soft.length,
    ...(analyzed.suggestedBpm !== undefined ? { suggestedBpm: analyzed.suggestedBpm } : {}),
  };
}

interface RenderMotionStyleKitEpisodeInput {
  readonly episode: unknown;
  readonly audio?: {
    readonly path: string;
    readonly fileName: string;
    readonly projectRelative?: boolean;
  };
  readonly expectedAudioHash?: string;
}

async function applyStyleKitMasterGrade(
  kit: MotionStyleKitManifest,
  inputVideoPath: string,
  outputVideoPath: string,
  width: number,
  height: number,
  durationSeconds: number,
  scratchDir: string,
): Promise<boolean> {
  const masterGrade = resolveKitMasterGrade(kit);
  if (!masterGrade) return false;
  const frameCount = Math.max(1, Math.round(durationSeconds * MOTION_FPS));
  const gradedMkv = NodePath.join(scratchDir, "master-graded.mkv");
  try {
    await using grading = createMotionGradeSession();
    await grading.grade({
      inputPath: inputVideoPath,
      outputPath: gradedMkv,
      inFrame: 0,
      frameCount,
      width,
      height,
      clipStartFrame: 0,
      videoFilters: "",
      grade: masterGrade,
    });
    await requestedTool(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        gradedMkv,
        "-an",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "17",
        "-preset",
        "fast",
        "-movflags",
        "+faststart",
        outputVideoPath,
      ],
      scratchDir,
    );
    return true;
  } catch {
    return false;
  }
}

interface SingleStyleKitRatioResult {
  readonly passed: boolean;
  readonly ratio: "16:9" | "9:16";
  readonly takeId?: string;
  readonly directory?: string;
  readonly videoPath?: string;
  readonly previewFramePath?: string;
  readonly coverPath?: string;
  readonly coverHtmlPath?: string;
  readonly masterGradeApplied?: boolean;
  readonly storyboard: {
    readonly title: string;
    readonly scenes: ReadonlyArray<{
      readonly id: string;
      readonly title: string;
      readonly caption: string;
      readonly startSeconds: number;
      readonly endSeconds: number;
    }>;
  };
  readonly qaReport: MotionStyleQaReport;
}

async function renderSingleStyleKitRatio(
  root: string,
  threadId: string,
  kit: MotionStyleKitManifest,
  episode: MotionEpisodeSpec,
  audioFilePath: string | undefined,
  analyzedAudio: Awaited<ReturnType<typeof extractAudioBeatsFromFile>> | undefined,
): Promise<SingleStyleKitRatioResult> {
  const fallbackStoryboard = {
    title: episode.title,
    scenes: episode.scenes.map((scene) => ({
      id: scene.id,
      title: scene.title,
      caption: scene.subtitle,
      startSeconds: alignMotionBeatToFrame(scene.startSeconds, MOTION_FPS),
      endSeconds: alignMotionBeatToFrame(scene.endSeconds, MOTION_FPS),
    })),
  };

  // Gate 1: schema, static rules, and workspace plate validation before creating any render folder
  const gate1 = await runMotionStyleQaGate({ kit, episode, projectRoot: root });
  if (!gate1.passed) {
    return {
      passed: false,
      ratio: episode.ratio,
      storyboard: fallbackStoryboard,
      qaReport: gate1,
    };
  }

  const takeId = NodeCrypto.randomUUID();
  const directory = await engravingDirectory(root, threadId, takeId, true);

  // Copy plate images into take/assets so the take folder is self-contained for HyperFrames and Gate 2
  const plateAssetMap: Record<string, string> = {};
  const plateAbsMap: Record<string, string> = {};
  const assetsDir = NodePath.join(directory, "assets");
  let plateCounter = 0;
  for (const scene of episode.scenes) {
    for (const plate of scene.plates ?? []) {
      if (plateAssetMap[plate.imagePath]) continue;
      const sourceFile = await resolveProjectFile(root, plate.imagePath, "plate image");
      await NodeFSP.mkdir(assetsDir, { recursive: true });
      const ext = NodePath.extname(sourceFile).toLowerCase() || ".png";
      const fileName = `plate-${plateCounter++}${ext}`;
      const copied = NodePath.join(assetsDir, fileName);
      await NodeFSP.copyFile(sourceFile, copied);
      plateAssetMap[plate.imagePath] = `./assets/${fileName}`;
      plateAbsMap[plate.imagePath] = copied;
    }
  }

  const compiled = compileMotionStyleKitEpisode({
    kit,
    episode,
    ...(analyzedAudio
      ? {
          beats: {
            durationSeconds: analyzedAudio.durationSeconds,
            hits: analyzedAudio.hits,
            soft: analyzedAudio.soft,
          },
        }
      : {}),
    fonts: motionFontFiles(),
    plateAssetMap,
  });

  if (compiled.copiedFonts.length > 0) {
    const fontsDir = NodePath.join(directory, "fonts");
    await NodeFSP.mkdir(fontsDir, { recursive: true });
    for (const font of compiled.copiedFonts) {
      await NodeFSP.copyFile(font.sourcePath, NodePath.join(fontsDir, font.fileName));
    }
  }

  // Copy GSAP when HyperFrames runtime is available on the host
  let resolvedCli: string | undefined;
  try {
    resolvedCli = await hyperframesCli();
    await NodeFSP.copyFile(
      NodePath.resolve(NodePath.dirname(resolvedCli), "../dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js"),
      NodePath.join(directory, "mewq-gsap.min.js"),
      NodeFS.constants.COPYFILE_EXCL,
    );
  } catch {
    // Gate 2 runs with the compiler's deterministic timeline shim if HyperFrames CLI is not yet configured.
  }

  const writeTasks: Array<Promise<unknown>> = [
    NodeFSP.writeFile(NodePath.join(directory, "index.html"), compiled.html, { flag: "wx" }),
    NodeFSP.writeFile(NodePath.join(directory, "style-kit.css"), compiled.css, { flag: "wx" }),
    NodeFSP.writeFile(NodePath.join(directory, "style-kit.js"), compiled.script, { flag: "wx" }),
    NodeFSP.writeFile(NodePath.join(directory, "episode.json"), compiled.episodeJson, {
      flag: "wx",
    }),
    writeMotionData(directory, "storyboard.json", compiled.storyboard),
    writeMotionData(directory, "beats.json", {
      durationSeconds: analyzedAudio?.durationSeconds ?? compiled.durationSeconds,
      hits: analyzedAudio?.hits ?? [],
      soft: analyzedAudio?.soft ?? [],
      fps: MOTION_FPS,
    }),
    writeMotionData(directory, engravingMain, {
      kitId: kit.id,
      kitVersion: kit.version,
      ...(analyzedAudio ? { audio: analyzedAudio.audio, audioHash: analyzedAudio.audioHash } : {}),
      duration: compiled.durationSeconds,
      ratio: episode.ratio,
    }),
  ];
  if (audioFilePath && analyzedAudio) {
    writeTasks.push(
      NodeFSP.copyFile(
        audioFilePath,
        NodePath.join(directory, analyzedAudio.audio),
        NodeFS.constants.COPYFILE_EXCL,
      ),
    );
  }
  await Promise.all(writeTasks);

  // Gate 2: headless Chromium DOM layout check before committing to video render
  const gate2 = await runMotionStyleQaGate({
    kit,
    episode,
    projectRoot: root,
    htmlPath: NodePath.join(directory, "index.html"),
  });
  if (!gate2.passed) {
    await writeMotionData(directory, "qa-report.json", gate2);
    return {
      passed: false,
      ratio: episode.ratio,
      takeId,
      directory: toPosixRelative(root, directory),
      storyboard: compiled.storyboard,
      qaReport: gate2,
    };
  }

  const cli = resolvedCli ?? (await hyperframesCli());
  const gsapTarget = NodePath.join(directory, "mewq-gsap.min.js");
  if (!(await existingStat(gsapTarget))) {
    await NodeFSP.copyFile(
      NodePath.resolve(NodePath.dirname(cli), "../dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js"),
      gsapTarget,
      NodeFS.constants.COPYFILE_EXCL,
    );
  }
  const browser = motionBrowserExecutable();
  await using renderScratch = await NodeFSP.mkdtempDisposable(
    NodePath.join(directory, ".render-"),
  );
  const silent = NodePath.join(renderScratch.path, "picture.mp4");
  await requestedTool(
    process.execPath,
    [cli, "render", "--fps", String(MOTION_FPS), "--output", silent, directory],
    directory,
    browser ? { HYPERFRAMES_BROWSER_PATH: browser } : undefined,
  );

  // L4 Master Grade pass (auto-unified channel look via WebGL2 MotionGradeRenderer)
  let pictureSource = silent;
  let masterGradeApplied = false;
  if (episode.masterGradeMode !== "none" && kit.masterGrade) {
    const gradedSilent = NodePath.join(renderScratch.path, "picture-graded.mp4");
    masterGradeApplied = await applyStyleKitMasterGrade(
      kit,
      silent,
      gradedSilent,
      compiled.width,
      compiled.height,
      compiled.durationSeconds,
      renderScratch.path,
    );
    if (masterGradeApplied) {
      pictureSource = gradedSilent;
    }
  }

  const combined = NodePath.join(renderScratch.path, "combined.mp4");
  if (analyzedAudio && episode.soundtrackMode !== "silent-preview") {
    const track = NodePath.join(directory, analyzedAudio.audio);
    if ((await digestFile(track)) !== analyzedAudio.audioHash) {
      throw new Error("The original soundtrack changed during rendering.");
    }
    const { stdout } = await requestedTool(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "csv=p=0",
        track,
      ],
      directory,
    );
    const audioCodec = ["aac", "mp3"].includes(stdout.trim()) ? "copy" : "aac";
    await requestedTool(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        pictureSource,
        "-protocol_whitelist",
        "file",
        "-i",
        track,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        audioCodec,
        "-movflags",
        "+faststart",
        combined,
      ],
      directory,
    );
  } else {
    await requestedTool(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        pictureSource,
        "-c:v",
        "copy",
        "-movflags",
        "+faststart",
        combined,
      ],
      directory,
    );
  }

  await verifyVideo(
    combined,
    compiled.durationSeconds,
    episode.ratio === "9:16" ? "portrait" : "landscape",
  );

  const output = NodePath.join(directory, `engraving-${NodeCrypto.randomUUID()}.mp4`);
  await createThumbnail(combined, compiled.durationSeconds);
  await NodeFSP.rename(combined, output);
  const frame = output.replace(/\.mp4$/, ".jpg");
  await NodeFSP.rename(combined.replace(/\.mp4$/, ".jpg"), frame);

  // Same-token cover.html + cover.png rendering alongside the episode
  let coverPath: string | undefined;
  let coverHtmlPath: string | undefined;
  const heroScene = episode.scenes[0];
  const heroPlate = heroScene?.plates?.[0];
  const heroImageAbs = heroPlate ? plateAbsMap[heroPlate.imagePath] : frame;
  const coverPngAbs = NodePath.join(directory, "cover.png");
  const coverHtmlAbs = NodePath.join(directory, "cover.html");
  const coverOk = await renderStyleKitCoverPng({
    kit,
    title: episode.title,
    ...(heroScene?.subtitle ? { subtitle: heroScene.subtitle } : {}),
    ...(heroScene?.kicker ? { kicker: heroScene.kicker } : {}),
    ratio: episode.coverRatio ?? episode.ratio,
    ...(heroScene?.palette ? { paletteId: heroScene.palette } : {}),
    ...(episode.accent ? { accent: episode.accent } : {}),
    ...(heroImageAbs ? { imagePath: heroImageAbs } : {}),
    ...(heroPlate?.focalBox ? { focalBox: heroPlate.focalBox } : {}),
    outputPngPath: coverPngAbs,
    outputHtmlPath: coverHtmlAbs,
  }).then(
    () => true,
    () => false,
  );
  if (coverOk) {
    coverPath = toPosixRelative(root, coverPngAbs);
    coverHtmlPath = toPosixRelative(root, coverHtmlAbs);
  }

  // Gate 3 + Gate 4 on rendered video, merged with Gate 2 layout results
  const contactSheetAbs = NodePath.join(directory, "qa-contact-sheet.jpg");
  const gate34 = await runMotionStyleQaGate({
    kit,
    episode,
    projectRoot: root,
    videoPath: output,
    durationSeconds: compiled.durationSeconds,
    contactSheetOutputPath: contactSheetAbs,
    ...(analyzedAudio ? { beats: { hits: analyzedAudio.hits, soft: analyzedAudio.soft } } : {}),
  });
  const combinedIssues = [
    ...gate2.issues.filter((item) => item.gate === 1 || item.gate === 2),
    ...gate34.issues.filter((item) => item.gate === 3 || item.gate === 4),
  ];
  const qaReport: MotionStyleQaReport = {
    passed: !combinedIssues.some((item) => item.severity === "block"),
    kitId: kit.id,
    kitVersion: kit.version,
    gates: {
      schema: gate2.gates.schema,
      layout: gate2.gates.layout,
      fingerprint: gate34.gates.fingerprint,
      technical: gate34.gates.technical,
    },
    issues: combinedIssues,
    ...(gate34.contactSheetPath ? { contactSheetPath: toPosixRelative(root, contactSheetAbs) } : {}),
    ...(gate34.frameSamples ? { frameSamples: gate34.frameSamples } : {}),
    ...(gate34.integratedLufs !== undefined ? { integratedLufs: gate34.integratedLufs } : {}),
    ...(gate34.truePeakDbtp !== undefined ? { truePeakDbtp: gate34.truePeakDbtp } : {}),
  };
  await writeMotionData(directory, "qa-report.json", qaReport);

  return {
    passed: qaReport.passed,
    ratio: episode.ratio,
    takeId,
    directory: toPosixRelative(root, directory),
    videoPath: toPosixRelative(root, output),
    previewFramePath: toPosixRelative(root, frame),
    ...(coverPath ? { coverPath } : {}),
    ...(coverHtmlPath ? { coverHtmlPath } : {}),
    masterGradeApplied,
    storyboard: compiled.storyboard,
    qaReport,
  };
}

export async function renderMotionStyleKitEpisode(
  projectRoot: string,
  threadId: string,
  input: RenderMotionStyleKitEpisodeInput,
  stateDir?: string,
) {
  const root = await NodeFSP.realpath(projectRoot);
  const episode = decodeStyleKitEpisode(input.episode);
  const resolved = await resolveMotionStyleKit(stateDir, episode.kitId, episode.kitVersion);
  if (!resolved) {
    throw new Error(`Unknown motion style kit "${episode.kitId}" v${episode.kitVersion}.`);
  }
  const entitlement = await readMotionEntitlement(stateDir);
  if (!checkStyleKitEntitlement(entitlement, resolved.kit.id, resolved.tier)) {
    throw new Error(
      `Style Kit "${resolved.kit.name}" requires the "${resolved.tier}" tier license. Activate a license key in Template Center first.`,
    );
  }
  const kit = resolved.kit;

  // Optional audio beat extraction + audioHash verification
  let audioFilePath: string | undefined;
  let analyzedAudio:
    | Awaited<ReturnType<typeof extractAudioBeatsFromFile>>
    | undefined;
  if (input.audio) {
    audioFilePath = input.audio.projectRelative
      ? await resolveProjectFile(root, input.audio.path, "audio file")
      : input.audio.path;
    await using scratch = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-kit-audio-"),
    );
    analyzedAudio = await extractAudioBeatsFromFile(
      audioFilePath,
      input.audio.fileName,
      scratch.path,
    );
    if (input.expectedAudioHash && input.expectedAudioHash !== analyzedAudio.audioHash) {
      throw new Error(
        "The soundtrack hash does not match expectedAudioHash. Re-run mewq_motion_analyze_beats.",
      );
    }
  }

  const primary = await renderSingleStyleKitRatio(
    root,
    threadId,
    kit,
    episode,
    audioFilePath,
    analyzedAudio,
  );

  let companionRender:
    | {
        readonly ratio: "16:9" | "9:16";
        readonly passed: boolean;
        readonly takeId?: string;
        readonly directory?: string;
        readonly videoPath?: string;
        readonly previewFramePath?: string;
        readonly coverPath?: string;
        readonly qaReport: MotionStyleQaReport;
      }
    | undefined;

  if (
    primary.passed &&
    episode.companionRatio &&
    episode.companionRatio !== episode.ratio &&
    kit.ratios.includes(episode.companionRatio)
  ) {
    const { companionRatio: _ignored, ...restEpisode } = episode;
    const companionEpisode: MotionEpisodeSpec = {
      ...restEpisode,
      ratio: episode.companionRatio,
    };
    const companion = await renderSingleStyleKitRatio(
      root,
      threadId,
      kit,
      companionEpisode,
      audioFilePath,
      analyzedAudio,
    );
    companionRender = {
      ratio: companion.ratio,
      passed: companion.passed,
      ...(companion.takeId ? { takeId: companion.takeId } : {}),
      ...(companion.directory ? { directory: companion.directory } : {}),
      ...(companion.videoPath ? { videoPath: companion.videoPath } : {}),
      ...(companion.previewFramePath ? { previewFramePath: companion.previewFramePath } : {}),
      ...(companion.coverPath ? { coverPath: companion.coverPath } : {}),
      qaReport: companion.qaReport,
    };
  }

  return {
    passed: primary.passed && (companionRender ? companionRender.passed : true),
    ...(primary.takeId ? { takeId: primary.takeId } : {}),
    ...(primary.directory ? { directory: primary.directory } : {}),
    ...(primary.videoPath ? { videoPath: primary.videoPath } : {}),
    ...(primary.previewFramePath ? { previewFramePath: primary.previewFramePath } : {}),
    ...(primary.coverPath ? { coverPath: primary.coverPath } : {}),
    ...(primary.coverHtmlPath ? { coverHtmlPath: primary.coverHtmlPath } : {}),
    ...(primary.masterGradeApplied !== undefined
      ? { masterGradeApplied: primary.masterGradeApplied }
      : {}),
    storyboard: primary.storyboard,
    qaReport: primary.qaReport,
    ...(companionRender ? { companionRender } : {}),
  };
}

export async function renderMotionStyleKitCover(
  projectRoot: string,
  threadId: string,
  input: {
    readonly kitId: string;
    readonly kitVersion?: number;
    readonly title: string;
    readonly subtitle?: string;
    readonly kicker?: string;
    readonly ratio: MotionCoverRatio;
    readonly paletteId?: MotionStyleKitPaletteId;
    readonly accent?: string;
    readonly imagePath?: string;
    readonly focalBox?: MotionEpisodeFocalBox;
    readonly layout?: "bottom" | "center";
  },
  stateDir?: string,
) {
  const root = await NodeFSP.realpath(projectRoot);
  const resolved = await resolveMotionStyleKit(stateDir, input.kitId, input.kitVersion);
  if (!resolved) {
    throw new Error(
      `Unknown motion style kit "${input.kitId}"${input.kitVersion ? ` v${input.kitVersion}` : ""}.`,
    );
  }
  const entitlement = await readMotionEntitlement(stateDir);
  if (!checkStyleKitEntitlement(entitlement, resolved.kit.id, resolved.tier)) {
    throw new Error(
      `Style Kit "${resolved.kit.name}" requires the "${resolved.tier}" tier license.`,
    );
  }
  const imageAbs = input.imagePath
    ? await resolveProjectFile(root, input.imagePath, "cover background image")
    : undefined;
  const takeId = NodeCrypto.randomUUID();
  const directory = await engravingDirectory(root, threadId, takeId, true);
  const pngAbs = NodePath.join(directory, `cover-${input.ratio.replace(":", "x")}.png`);
  const htmlAbs = NodePath.join(directory, `cover-${input.ratio.replace(":", "x")}.html`);
  const rendered = await renderStyleKitCoverPng({
    kit: resolved.kit,
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    ...(input.kicker ? { kicker: input.kicker } : {}),
    ratio: input.ratio,
    ...(input.paletteId ? { paletteId: input.paletteId } : {}),
    ...(input.accent ? { accent: input.accent } : {}),
    ...(imageAbs ? { imagePath: imageAbs } : {}),
    ...(input.focalBox ? { focalBox: input.focalBox } : {}),
    ...(input.layout ? { layout: input.layout } : {}),
    outputPngPath: pngAbs,
    outputHtmlPath: htmlAbs,
  });
  return {
    kitId: resolved.kit.id,
    kitVersion: resolved.kit.version,
    ratio: input.ratio,
    width: rendered.width,
    height: rendered.height,
    pngPath: toPosixRelative(root, rendered.pngPath),
    htmlPath: toPosixRelative(root, htmlAbs),
  };
}

export async function exportMotionNleProject(
  projectRoot: string,
  threadId: string,
  input: {
    readonly format: MotionNleExportFormat;
    readonly title?: string;
    readonly includeCover?: boolean;
    readonly timeline?: MotionTimeline;
  },
  stateDir?: string,
): Promise<MotionNleExportResult> {
  const projectFolder = await NodeFSP.realpath(projectRoot);
  const { workspace, storageRoot: root, manifest, project } = await getProject(
    projectFolder,
    threadId,
    stateDir,
  );
  const view = await projectView(root, workspace, project, manifest);
  const timeline =
    input.timeline ??
    (await readTimeline(workspace, timelineName).catch(() => undefined));
  const candidateVideoRel = timeline?.lastExportPath ?? view.outputPath ?? view.masterPath;
  if (!candidateVideoRel) {
    throw new Error("Publish or export a video before generating a Jianying/Premiere bundle.");
  }
  const videoAbs = NodePath.join(root, candidateVideoRel);
  const info = await probeVideo(videoAbs);
  const scenes: Array<{ id: string; title: string; startSeconds: number; endSeconds: number }> = [];
  let cursor = 0;
  for (const scene of view.scenes) {
    const start = scene.startFrame !== undefined ? scene.startFrame / MOTION_FPS : cursor;
    const end = start + scene.seconds;
    scenes.push({ id: scene.id, title: scene.title, startSeconds: start, endSeconds: end });
    cursor = end;
  }
  const captions =
    timeline?.captions && timeline.captions.length > 0
      ? timeline.captions.map((cue) => ({
          id: cue.id,
          startMs: cue.startMs,
          endMs: cue.endMs,
          text: cue.text,
        }))
      : view.scenes
          .map((scene, index) => ({
            id: scene.id,
            startMs: Math.round((scenes[index]?.startSeconds ?? 0) * 1000),
            endMs: Math.round((scenes[index]?.endSeconds ?? scene.seconds) * 1000),
            text: scene.caption.trim() || scene.title,
          }))
          .filter((cue) => cue.endMs > cue.startMs && cue.text.length > 0);

  let coverSourcePath: string | undefined;
  if (input.includeCover !== false) {
    const cutDelivery = await readMotionDelivery(workspace, "cut").catch(() => null);
    const storyDelivery = await readMotionDelivery(workspace, "storyboard").catch(() => null);
    const coverRel =
      (cutDelivery?.cover?.status === "completed" ? cutDelivery.cover.relativePath : undefined) ??
      (storyDelivery?.cover?.status === "completed" ? storyDelivery.cover.relativePath : undefined);
    if (coverRel) {
      const candidateCover = NodePath.join(root, coverRel);
      if (await hasMedia(candidateCover)) coverSourcePath = candidateCover;
    }
  }

  const exportsParentDir = (await workspaceDirectory(NodePath.join(workspace, "exports"), true))!;
  return exportMotionNleBundle({
    projectRoot: projectFolder,
    exportsParentDir,
    format: input.format,
    title: input.title ?? view.title,
    videoSourcePath: videoAbs,
    ...(coverSourcePath ? { coverSourcePath } : {}),
    width: info.width,
    height: info.height,
    durationSeconds: info.duration,
    scenes,
    captions,
  });
}

interface VerifyMotionStyleQaInput {
  readonly takeId?: string;
  readonly episode?: unknown;
  readonly videoPath?: string;
  readonly htmlPath?: string;
}

export async function verifyMotionStyleQa(
  projectRoot: string,
  threadId: string,
  input: VerifyMotionStyleQaInput,
  stateDir?: string,
): Promise<MotionStyleQaReport> {
  const root = await NodeFSP.realpath(projectRoot);
  let directory: string | undefined;
  if (input.takeId) {
    directory = await engravingDirectory(root, threadId, input.takeId, false);
  }

  let rawEpisode = input.episode;
  if (rawEpisode === undefined && directory) {
    const episodeFile = NodePath.join(directory, "episode.json");
    if (!(await existingStat(episodeFile))?.isFile()) {
      throw new Error("The take does not contain an episode.json manifest.");
    }
    rawEpisode = JSON.parse(await NodeFSP.readFile(episodeFile, "utf8")) as unknown;
  }
  if (rawEpisode === undefined) {
    throw new Error("Provide either takeId or episode to run Style QA verification.");
  }
  const episode = decodeStyleKitEpisode(rawEpisode);
  const resolved = await resolveMotionStyleKit(stateDir, episode.kitId, episode.kitVersion);
  if (!resolved) {
    throw new Error(`Unknown motion style kit "${episode.kitId}" v${episode.kitVersion}.`);
  }
  const kit = resolved.kit;

  let htmlPath: string | undefined;
  if (input.htmlPath) {
    htmlPath = await resolveProjectFile(root, input.htmlPath, "HTML composition");
  } else if (directory) {
    const candidate = NodePath.join(directory, "index.html");
    if ((await existingStat(candidate))?.isFile()) htmlPath = candidate;
  }

  let videoPath: string | undefined;
  if (input.videoPath) {
    videoPath = await resolveSourceVideo(root, input.videoPath);
  } else if (directory) {
    const entries = await NodeFSP.readdir(directory, { withFileTypes: true });
    const videos = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && /^engraving-[\da-f-]{36}\.mp4$/.test(entry.name))
        .map(async (entry) => {
          const full = NodePath.join(directory!, entry.name);
          const stat = await NodeFSP.stat(full);
          return { full, mtimeMs: stat.mtimeMs };
        }),
    );
    videos.sort((a, b) => b.mtimeMs - a.mtimeMs);
    videoPath = videos[0]?.full;
  }

  let beats: { hits: number[]; soft: number[] } | undefined;
  if (directory) {
    const beatsFile = NodePath.join(directory, "beats.json");
    if ((await existingStat(beatsFile))?.isFile()) {
      try {
        const parsed = asObject(JSON.parse(await NodeFSP.readFile(beatsFile, "utf8")));
        if (Array.isArray(parsed.hits)) {
          beats = {
            hits: parsed.hits.filter((n): n is number => typeof n === "number" && Number.isFinite(n)),
            soft: Array.isArray(parsed.soft)
              ? parsed.soft.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
              : [],
          };
        }
      } catch {
        // Ignore malformed beats.json during QA verification.
      }
    }
  }

  let durationSeconds: number | undefined;
  if (videoPath) {
    try {
      durationSeconds = (await probeVideo(videoPath)).duration;
    } catch {
      durationSeconds = episode.scenes.at(-1)?.endSeconds;
    }
  }
  const contactSheetAbs = directory ? NodePath.join(directory, "qa-contact-sheet.jpg") : undefined;
  const report = await runMotionStyleQaGate({
    kit,
    episode,
    projectRoot: root,
    ...(htmlPath ? { htmlPath } : {}),
    ...(videoPath ? { videoPath } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(contactSheetAbs ? { contactSheetOutputPath: contactSheetAbs } : {}),
    ...(beats ? { beats } : {}),
  });

  if (report.contactSheetPath && !isOutsideDirectory(root, report.contactSheetPath)) {
    return { ...report, contactSheetPath: toPosixRelative(root, report.contactSheetPath) };
  }
  return report;
}

async function createThumbnail(output: string, duration: number) {
  const thumbnail = output.replace(/\.mp4$/, ".jpg");
  if (await hasMedia(thumbnail)) return;
  await using temporary = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodePath.dirname(output), ".thumb-"),
  );
  const frame = NodePath.join(temporary.path, "frame.jpg");
  await requestedTool(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-ss",
      String(Math.min(0.5, duration / 2)),
      "-i",
      output,
      "-vf",
      "scale=320:320:force_original_aspect_ratio=decrease",
      "-frames:v",
      "1",
      frame,
    ],
    temporary.path,
  );
  await NodeFSP.rename(frame, thumbnail);
}

async function resolveSourceVideo(root: string, relativePath: string) {
  const outside = (path: string) => {
    const relative = NodePath.relative(root, path);
    return (
      relative === "" ||
      relative === ".." ||
      relative.startsWith(`..${NodePath.sep}`) ||
      NodePath.isAbsolute(relative)
    );
  };
  const candidate = NodePath.resolve(root, relativePath);
  if (
    NodePath.isAbsolute(relativePath) ||
    /^[a-z]:/i.test(relativePath) ||
    relativePath.includes(":") ||
    outside(candidate) ||
    !/\.mp4$/i.test(candidate)
  ) {
    throw new Error("Choose an MP4 inside the project using a project-relative path.");
  }
  const path = await NodeFSP.realpath(candidate);
  if (outside(path) || !(await hasMedia(path)))
    throw new Error("Choose a regular MP4 inside the project.");
  return path;
}

async function digestFile(path: string) {
  const hash = NodeCrypto.createHash("sha256");
  for await (const part of NodeFS.createReadStream(path)) hash.update(part);
  return hash.digest("hex");
}

const secondsAtFrame = (seconds: number) =>
  Math.round(seconds * renderFramesPerSecond) / renderFramesPerSecond;

async function publishClip(
  root: string,
  workspace: string,
  source: { path: string; hash: string },
  scene: MotionSceneInput,
  start: number,
  orientation: NonNullable<MotionProject["orientation"]>,
  preserveSource = false,
) {
  const key = digest([
    preserveSource ? "published-original-1" : "published-clip-1",
    source.hash,
    scene.id,
    start,
    scene.seconds,
    orientation,
  ]);
  const relativePath = `${renderPrefix(root, workspace)}${scene.id}-${key}.mp4`;
  const output = NodePath.join(root, relativePath);
  if (!(await hasMedia(output))) {
    const { width, height } = videoSize(orientation);
    await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(workspace, ".clip-"));
    const clip = NodePath.join(temporary.path, "clip.mp4");
    if (preserveSource) {
      await NodeFSP.copyFile(source.path, clip, NodeFS.constants.COPYFILE_EXCL);
    } else
      await requestedTool(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-ss",
          String(start),
          "-protocol_whitelist",
          "file",
          "-f",
          "mov",
          "-i",
          source.path,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-t",
          String(scene.seconds),
          "-vf",
          `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${renderFramesPerSecond}`,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          clip,
        ],
        temporary.path,
      );
    await verifyVideo(clip, scene.seconds, orientation);
    await NodeFSP.rename(clip, output);
  }
  await createThumbnail(output, scene.seconds);
  return {
    ...scene,
    rendered: true,
    relativePath,
    thumbnailPath: relativePath.replace(/\.mp4$/, ".jpg"),
  };
}

export async function publishMotionVideo(
  projectRoot: string,
  input: MotionPublication,
  threadId?: string,
  expectedRevisionId?: string,
  stateDir?: string,
  delivery?: MotionPublicationDelivery,
): Promise<MotionProject> {
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const { workspace, storageRoot: root } = await resolveMotionStorage(
      projectFolder,
      threadId,
      true,
      stateDir,
    );
    if (!workspace) throw new Error("Could not create the motion workspace.");
    const workflow = threadId
      ? await readWorkflow(workspace, await readManifest(workspace))
      : undefined;
    if (workflow) assertCreation(workflow, expectedRevisionId);
    const path = await resolveSourceVideo(projectFolder, input.videoPath);
    const info = await probeVideo(path);
    const orientation = info.height > info.width ? "portrait" : "landscape";
    let end = 0;
    const starts: number[] = [];
    const project = parseProject({
      title: input.title,
      scenes: input.scenes.map((scene) => {
        const start = secondsAtFrame(number(scene.startSeconds, "scene start", 0, 300));
        const next = secondsAtFrame(number(scene.endSeconds, "scene end", 0, 300));
        if (start !== end || next <= start)
          throw new Error(
            "Scene time ranges must cover the finished video in order, without gaps or overlaps.",
          );
        starts.push(start);
        end = next;
        return {
          id: scene.id,
          title: scene.title,
          caption: scene.caption ?? scene.title,
          seconds: secondsAtFrame(next - start),
        };
      }),
    });
    if (Math.abs(end - info.duration) > 1 / renderFramesPerSecond)
      throw new Error("Scene time ranges must cover the finished video through its final frame.");
    await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
    const hash = await digestFile(path);
    const masterSeconds = secondsAtFrame(end);
    const master = await publishClip(
      root,
      workspace,
      { path, hash },
      { id: "source-master", title: project.title, caption: "", seconds: masterSeconds },
      0,
      orientation,
      threadId !== undefined && isEngravingOutput(projectFolder, threadId, path),
    );
    const masterPath = master.relativePath;
    const scenes: MotionProject["scenes"][number][] = [];
    for (const [index, scene] of project.scenes.entries()) {
      scenes.push({
        ...(await publishClip(root, workspace, { path, hash }, scene, starts[index]!, orientation)),
        startFrame: Math.round(starts[index]! * MOTION_FPS),
      });
    }
    const view: MotionProject = {
      ...project,
      source: "published",
      orientation,
      scenes,
      masterPath,
      masterFrames: Math.round(masterSeconds * MOTION_FPS),
      ...(workflow ? { workflow } : {}),
    };
    const cut = parseCut(
      project.scenes.map(({ id }) => ({ sceneId: id })),
      project,
    );
    const publication = { ...view, outputPath: masterPath, cut };
    await writeManifest(workspace, publication);
    if (threadId && delivery?.template) {
      await writeMotionData(workspace, videoMarker, {
        ...(await readMotionVideoMarker(workspace)),
        template: delivery.template.slice(0, 180),
        ...(delivery.preferences && { delivery: delivery.preferences }),
        ...(delivery.candidate && { deliveryCandidate: delivery.candidate }),
      }).catch(() => {});
      if (delivery.preferences)
        await startVideoDelivery({
          workspace,
          storageRoot: root,
          projectRoot: projectFolder,
          kind: "storyboard",
          relativePath: masterPath,
          project: publication,
          preferences: delivery.preferences,
          candidate: delivery.candidate,
          template: delivery.template,
          ...(stateDir ? { stateDir } : {}),
        }).catch(() => {});
    }
    return publication;
  });
}

export async function replaceMotionVideoScene(
  projectRoot: string,
  input: MotionReplacement,
  threadId?: string,
  expectedRevisionId?: string,
  stateDir?: string,
): Promise<MotionProject> {
  assertSceneId(input.sceneId);
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const {
      workspace,
      storageRoot: root,
      manifest,
      project,
    } = await getProject(projectFolder, threadId, stateDir);
    if (threadId) assertCreation(await readWorkflow(workspace, manifest), expectedRevisionId);
    const view = await projectView(root, workspace, project, manifest);
    const target = view.scenes.find(({ id }) => id === input.sceneId);
    if (view.source !== "published" || !view.orientation || !target)
      throw new Error("Select a scene of a published video to replace.");
    if (
      (input.expectedMasterPath !== undefined || (input.batchId && view.masterPath)) &&
      input.expectedMasterPath !== view.masterPath
    ) {
      throw new Error("The source master has changed. Read the current storyboard and retry.");
    }
    if (
      input.batchId &&
      (!editIdPattern.test(input.batchId) || (view.batch && view.batch.id !== input.batchId))
    ) {
      throw new Error("Finish the pending scene revisions before starting another batch.");
    }
    if (!input.batchId && view.batch?.candidates.length)
      throw new Error("Review the pending scene revisions first.");
    if (
      input.expectedRelativePath !== undefined &&
      input.expectedRelativePath !== target.relativePath
    ) {
      throw new Error(
        "The selected scene has changed. Read the current storyboard before replacing it.",
      );
    }
    const path =
      (threadId && (await motionMediaPath(projectFolder, threadId, input.videoPath, stateDir))) ||
      (await resolveSourceVideo(projectFolder, input.videoPath));
    const info = await probeVideo(path);
    const seconds = secondsAtFrame(
      number(input.seconds ?? info.duration, "scene duration", 0.5, 30),
    );
    if (seconds - info.duration > 1 / renderFramesPerSecond)
      throw new Error("Render a replacement that is at least as long as the requested duration.");
    if (
      project.scenes.reduce(
        (total, scene) => total + (scene.id === target.id ? seconds : scene.seconds),
        0,
      ) > 300
    ) {
      throw new Error("A motion project may have up to 300 seconds of scenes.");
    }
    await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
    const replacement = {
      ...(await publishClip(
        root,
        workspace,
        { path, hash: await digestFile(path) },
        {
          id: target.id,
          title: input.title === undefined ? target.title : text(input.title, "scene title", 60),
          caption: input.caption === undefined ? target.caption : sceneCaption(input.caption),
          seconds,
        },
        0,
        view.orientation,
      )),
      ...(target.origin && { origin: target.origin }),
    };
    if (input.batchId) {
      const candidates = [
        ...(view.batch?.candidates ?? []).filter(({ id }) => id !== target.id),
        replacement,
      ];
      const staged = { ...view, batch: { id: input.batchId, candidates } };
      await writeManifest(workspace, staged);
      return staged;
    }
    const cut = view.cut?.map((clip) => {
      if (
        clip.sceneId !== target.id ||
        clip.outSeconds === undefined ||
        clip.inSeconds === undefined
      )
        return clip;
      const end = clip.outSeconds >= target.seconds ? seconds : Math.min(clip.outSeconds, seconds);
      const start = Math.min(clip.inSeconds, Math.max(0, end - 1 / renderFramesPerSecond));
      return { ...clip, inSeconds: start, outSeconds: end };
    });
    const updated: MotionProject = {
      title: view.title,
      source: view.source,
      orientation: view.orientation,
      scenes: view.scenes.map((scene) => (scene.id === input.sceneId ? replacement : scene)),
      ...(cut ? { cut } : {}),
    };
    const published = await assembleMaster(root, workspace, updated, view);
    await writeManifest(workspace, published);
    return published;
  });
}

async function assembleMaster(
  root: string,
  workspace: string,
  view: MotionProject,
  prior?: MotionProject,
): Promise<MotionProject> {
  parseProject(view);
  const original = new Map(prior?.scenes.map((scene) => [scene.id, scene]));
  const segments: { path: string | undefined; start: number; end: number }[] = [];
  for (const scene of view.scenes) {
    const previous = original.get(scene.id);
    const start =
      prior?.masterPath &&
      previous?.relativePath === scene.relativePath &&
      previous?.seconds === scene.seconds
        ? previous.startFrame
        : undefined;
    const path = start !== undefined ? prior?.masterPath : scene.relativePath;
    const offset = start ?? 0;
    const end = offset + Math.round(scene.seconds * MOTION_FPS);
    const last = segments.at(-1);
    if (last && last.path === path && last.end === offset) last.end = end;
    else segments.push({ path, start: offset, end });
  }
  const sources = segments.map(({ path, end }, index) => ({
    id: `source-${index}`,
    title: view.title,
    caption: "",
    seconds: end / MOTION_FPS,
    rendered: Boolean(path),
    ...(path ? { relativePath: path } : {}),
  }));
  const sourceView = { ...view, scenes: sources };
  const output = await assembleMotionVideo(
    root,
    workspace,
    sourceView,
    sourceView,
    segments.map(({ start, end }, index) => ({
      sceneId: `source-${index}`,
      inSeconds: start / MOTION_FPS,
      outSeconds: end / MOTION_FPS,
    })),
  );
  let frame = 0;
  const scenes = view.scenes.map((scene) => {
    const startFrame = frame;
    frame += Math.round(scene.seconds * MOTION_FPS);
    return { ...scene, startFrame };
  });
  return { ...view, scenes, masterPath: output.relativePath, masterFrames: frame };
}

export async function renderMotionScene(
  projectRoot: string,
  sceneId: string,
  threadId?: string,
  expectedRevisionId?: string,
  stateDir?: string,
): Promise<MotionRender> {
  assertSceneId(sceneId);
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const {
      workspace,
      storageRoot: root,
      manifest,
      project,
    } = await getProject(projectFolder, threadId, stateDir);
    if (threadId) assertCreation(await readWorkflow(workspace, manifest), expectedRevisionId);
    if (manifest.source === "published") {
      throw new Error(
        "Render the revised scene in its source project and replace the published scene with the resulting MP4.",
      );
    }
    const scene = project.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) throw new Error("The requested motion scene does not exist.");
    const relativePath = scenePath(root, workspace, project.title, scene);
    const output = NodePath.join(root, relativePath);
    await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
    const cached = await hasMedia(output);
    if (!cached) {
      const cli = await hyperframesCli();
      await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(workspace, ".render-"));
      const video = NodePath.join(temporary.path, "scene.mp4");
      if (scene.template) {
        await NodeFSP.copyFile(
          NodePath.resolve(
            NodePath.dirname(cli),
            "../dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js",
          ),
          NodePath.join(temporary.path, "mewq-gsap.min.js"),
        );
      }
      await NodeFSP.writeFile(
        NodePath.join(temporary.path, "index.html"),
        compositionHtml(project.title, scene),
        {
          flag: "wx",
        },
      );
      const browser = motionBrowserExecutable();
      await requestedTool(
        process.execPath,
        [cli, "render", "--fps", String(renderFramesPerSecond), "--output", video, temporary.path],
        workspace,
        browser ? { HYPERFRAMES_BROWSER_PATH: browser } : undefined,
      );
      await verifyVideo(
        video,
        scene.seconds,
        scene.template?.aspectRatio === "9:16" ? "portrait" : "landscape",
      );
      await NodeFSP.rename(video, output);
    }
    await createThumbnail(output, scene.seconds).catch(() => undefined);
    await writeManifest(workspace, await projectView(root, workspace, project, manifest));
    return { sceneId, relativePath, cached };
  });
}

async function prepareTimelineCut(
  root: string,
  workspace: string,
  project: MotionProjectInput,
  timeline: MotionTimeline,
) {
  if (
    new Set(timeline.video.map(({ id }) => id)).size !== timeline.video.length ||
    new Set(timeline.audio.map(({ id }) => id)).size !== timeline.audio.length
  ) {
    throw new Error("Timeline clip IDs must be unique.");
  }
  const renderRoot = await workspaceDirectory(NodePath.join(workspace, renderDirectory), false);
  const pinned: MotionProject["scenes"][number][] = [];
  const cut = [];
  for (const [
    index,
    { sceneId, inFrame, outFrame, brightness, saturation, media, keyframes },
  ] of timeline.video.entries()) {
    if (
      keyframes?.some(
        ({ frame }, point) =>
          frame >= outFrame - inFrame || (point > 0 && frame <= keyframes[point - 1]!.frame),
      )
    ) {
      throw new Error("The clip has invalid keyframes.");
    }
    let alias = `pinned-${index}`;
    while (project.scenes.some(({ id }) => id === alias)) alias += "-";
    if (media) {
      if (
        !renderRoot ||
        !scopedVideo(root, workspace, media.path) ||
        outFrame > media.frames ||
        media.startFrame + media.frames > MOTION_MAX_FRAMES ||
        !(await hasMedia(NodePath.join(root, media.path)))
      )
        throw new Error("A pinned video source is unavailable.");
      pinned.push({
        id: alias,
        title: media.title,
        caption: "",
        seconds: (media.startFrame + media.frames) / MOTION_FPS,
        relativePath: media.path,
        rendered: true,
      });
    }
    cut.push({
      sceneId: media ? alias : sceneId,
      inSeconds: (inFrame + (media?.startFrame ?? 0)) / MOTION_FPS,
      outSeconds: (outFrame + (media?.startFrame ?? 0)) / MOTION_FPS,
      ...(brightness === undefined ? {} : { brightness }),
      ...(saturation === undefined ? {} : { saturation }),
    });
  }
  const cutProject = { ...project, scenes: [...project.scenes, ...pinned] };
  if (cut.length) parseCut(cut, cutProject, 96);
  if (timeline.adjustments?.some(({ startFrame, endFrame }) => startFrame >= endFrame))
    throw new Error("An adjustment range is empty.");
  if (timeline.audio.length > 0) {
    for (const clip of timeline.audio) {
      if (
        !renderRoot ||
        (clip.lane === "source"
          ? !timeline.sourceAudioDetached || !scopedVideo(root, workspace, clip.path)
          : !MOTION_AUDIO_ASSET_PATH.test(clip.path)) ||
        !clip.path.startsWith(renderPrefix(root, workspace)) ||
        clip.inFrame >= clip.outFrame ||
        clip.outFrame > clip.frames ||
        [clip.fadeIn, clip.fadeOut].some(
          (fade) => fade && (fade.startFrame >= fade.endFrame || fade.endFrame > clip.frames),
        ) ||
        clip.startFrame + clip.outFrame - clip.inFrame > MOTION_MAX_FRAMES ||
        !(await hasMedia(NodePath.join(root, clip.path)))
      ) {
        throw new Error("A timeline audio clip is missing or has invalid timing.");
      }
    }
  }
  return { cutProject, cut, pinned };
}

async function assembleMotionVideo(
  root: string,
  workspace: string,
  project: MotionProjectInput,
  view: MotionProject,
  requestedCut?: readonly MotionCutItem[],
  editor?: MotionTimeline,
  preview: boolean | "analysis" = false,
  bakeGrade = false,
  job?: MotionExportRun & { settings: MotionExportSettings },
) {
  job?.signal.throwIfAborted();
  const cut = parseCut(
    requestedCut ?? view.cut ?? project.scenes.map(({ id }) => ({ sceneId: id })),
    project,
    editor ? 96 : 24,
  );
  const clips = cut.map((clip) => {
    const scene = view.scenes.find((candidate) => candidate.id === clip.sceneId);
    if (!scene?.relativePath)
      throw new Error("Render every scene in the motion cut before export.");
    return { ...clip, relativePath: scene.relativePath };
  });
  const duration = clips.reduce((total, clip) => total + clip.outSeconds - clip.inSeconds, 0);
  const captions =
    editor && preview !== true && job?.settings.burnCaptions !== false
      ? placeMotionCaptions(editor.captions ?? [], editor.audio, Math.round(duration * MOTION_FPS))
      : [];
  const mix = editor
    ? {
        ...(preview === "analysis" && { analysis: true }),
        sourceVolume: editor.sourceVolume,
        sourceAudioDetached: editor.sourceAudioDetached,
        audio: editor.audio,
        framing: editor.video.map(({ framing }) => framing),
        ...(captions.length && { captions, captionStyle: editor.captionStyle ?? "white" }),
        ...(!preview || bakeGrade
          ? {
              effects: editor.video.map(({ grade, keyframes }) => ({ grade, keyframes })),
              adjustments: editor.adjustments,
            }
          : {}),
      }
    : undefined;
  const settings = job?.settings;
  const encoding = settings && {
    resolution: settings.resolution,
    frameRate: settings.frameRate,
    quality: settings.quality,
    audioSampleRate: settings.audioSampleRate,
    fastStart: settings.fastStart,
  };
  const relativePath = `${renderPrefix(root, workspace)}${preview ? "proxy" : "final"}-${digest(mix ? [motionRuntimeVersion, "post-v4", clips, mix, ...(encoding ? ["encode-v2", encoding] : [])] : [motionRuntimeVersion, clips])}.mp4`;
  const output = NodePath.join(root, relativePath);
  job?.progress({ phase: "preparing" });
  let cached = await hasMedia(output);
  if (cached && job) {
    const first = await probeVideo(NodePath.join(root, clips[0]!.relativePath));
    const orientation = first.height > first.width ? "portrait" : "landscape";
    job.progress({ phase: "verifying" });
    cached = await verifyVideo(output, duration, orientation, false, settings).then(
      () => true,
      () => false,
    );
  }
  if (!cached) {
    job?.progress({ phase: "preparing" });
    await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(workspace, ".export-"));
    const video = NodePath.join(temporary.path, "final.mp4");
    const media = new Map(
      await Promise.all(
        [...new Set(clips.map(({ relativePath }) => relativePath))].map(
          async (path) => [path, await probeVideo(NodePath.join(root, path))] as const,
        ),
      ),
    );
    const clipInfo = clips.map(({ relativePath }) => media.get(relativePath)!);
    const first = clipInfo[0]!;
    const orientation = first.height > first.width ? "portrait" : "landscape";
    const audio =
      !editor?.sourceAudioDetached &&
      (editor?.sourceVolume ?? 1) > 0 &&
      clipInfo.some((clip) => clip.hasAudio);
    const overlays = [];
    for (const item of mix?.audio ?? []) {
      if (
        item.startFrame >= Math.round(duration * MOTION_FPS) ||
        item.muted ||
        (item.gainDb === undefined && item.volume === 0)
      )
        continue;
      if (
        item.lane === "source" &&
        !(media.get(item.path) ?? (await probeVideo(NodePath.join(root, item.path)))).hasAudio
      )
        continue;
      overlays.push(item);
    }
    const filters: string[] = [];
    const gradedInputs: string[] = [];
    const size = videoSize(orientation, settings?.resolution);
    const width = bakeGrade ? size.width / 3 : size.width;
    const height = bakeGrade ? size.height / 3 : size.height;
    let nextClipFrame = 0;
    const treatments = clips.map((clip, index) => {
      const effects = editor?.video[index];
      const grade = effects?.grade ?? { brightness: clip.brightness, saturation: clip.saturation };
      const frameCount = Math.round((clip.outSeconds - clip.inSeconds) * MOTION_FPS);
      const clipStartFrame = nextClipFrame;
      nextClipFrame += frameCount;
      const graded =
        !!editor &&
        (!preview || bakeGrade) &&
        motionClipHasGrade(grade, editor.adjustments ?? [], clipStartFrame, frameCount);
      return { effects, grade, frameCount, clipStartFrame, graded };
    });
    const framesToGrade = treatments.reduce(
      (total, item) => total + (item.graded ? item.frameCount : 0),
      0,
    );
    let framesGraded = 0;
    await using grading = createMotionGradeSession();
    if (framesToGrade > 0) job?.progress({ phase: "grading", completed: 0, total: framesToGrade });
    for (const [index, clip] of clips.entries()) {
      job?.signal.throwIfAborted();
      const { effects, grade, frameCount, clipStartFrame, graded } = treatments[index]!;
      const info = clipInfo[index]!;
      const fit =
        info.width !== width || info.height !== height
          ? frameFit(width, height, effects?.framing)
          : "";
      let trim = `[${index}:v]trim=start=${clip.inSeconds}:end=${clip.outSeconds},setpts=PTS-STARTPTS${fit ? "," + fit : ""}`;
      if (graded) {
        const outputPath = NodePath.join(temporary.path, `graded-${index}.mkv`);
        const ratio = bakeGrade ? Math.min(1, width / info.width, height / info.height) : 1;
        const gradeWidth = Math.max(2, Math.round((info.width * ratio) / 2) * 2);
        const gradeHeight = Math.max(2, Math.round((info.height * ratio) / 2) * 2);
        await grading.grade({
          inputPath: NodePath.join(root, clip.relativePath),
          outputPath,
          inFrame: Math.round(clip.inSeconds * MOTION_FPS),
          frameCount,
          width: gradeWidth,
          height: gradeHeight,
          clipStartFrame,
          videoFilters:
            gradeWidth !== info.width || gradeHeight !== info.height
              ? `scale=${gradeWidth}:${gradeHeight}`
              : "",
          grade,
          adjustments: editor?.adjustments,
          signal: job?.signal,
          onFrame: job
            ? (frame) =>
                job.progress({
                  phase: "grading",
                  completed: framesGraded + frame,
                  total: framesToGrade,
                })
            : undefined,
        });
        framesGraded += frameCount;
        const resize =
          gradeWidth !== width || gradeHeight !== height
            ? frameFit(width, height, effects?.framing)
            : "";
        trim = `[${clips.length + overlays.length + gradedInputs.length}:v]format=yuv420p,setpts=PTS-STARTPTS${resize ? "," + resize : ""}`;
        gradedInputs.push(outputPath);
      }
      if (preview === true) filters.push(`${trim}[v${index}]`);
      else if (graded || effects?.keyframes?.length) {
        filters.push(`${trim}[trimmed${index}]`);
        const graph = buildMotionEffectsGraph({
          input: `trimmed${index}`,
          output: `v${index}`,
          clipStartFrame,
          frameCount,
          keyframes: effects?.keyframes?.map((point) =>
            settings || preview === "analysis"
              ? {
                  ...point,
                  x: (point.x * Math.min(width, height)) / 1080,
                  y: (point.y * Math.min(width, height)) / 1080,
                }
              : point,
          ),
          width,
          height,
          lutPrefix: `grade-${index}`,
        });
        filters.push(...graph.filters);
        for (const file of graph.luts)
          await NodeFSP.writeFile(NodePath.join(temporary.path, file.fileName), file.contents, {
            flag: "wx",
          });
      } else if (!editor)
        filters.push(
          `${trim},eq=brightness=${clip.brightness}:saturation=${clip.saturation}[v${index}]`,
        );
      else filters.push(`${trim}[v${index}]`);
    }
    if (audio) {
      for (const [index, clip] of clips.entries()) {
        const length = clip.outSeconds - clip.inSeconds;
        const silence = "anullsrc=r=48000:cl=stereo";
        const stream = clipInfo[index]?.hasAudio
          ? `[${index}:a:0]atrim=start=${clip.inSeconds}:end=${clip.outSeconds},asetpts=PTS-STARTPTS,aresample=48000,apad`
          : silence;
        filters.push(`${stream},atrim=duration=${length},asetpts=PTS-STARTPTS[a${index}]`);
      }
    }
    const concat =
      clips.map((_, index) => `[v${index}]${audio ? `[a${index}]` : ""}`).join("") +
      `concat=n=${clips.length}:v=1:a=${audio ? "1[out][audio]" : "0[out]"}`;
    filters.push(concat);
    if (captions.length) {
      await NodeFSP.writeFile(
        NodePath.join(temporary.path, "captions.ass"),
        motionCaptionAss(
          captions,
          width,
          height,
          HostProcess.Platform.defaultValue() === "win32" ? "Microsoft YaHei" : "sans-serif",
          motionCaptionColors[editor?.captionStyle ?? "white"],
        ),
        { flag: "wx" },
      );
      filters.push("[out]ass=captions.ass[captioned]");
    }
    const mixInputs: string[] = [];
    if (audio) {
      filters.push(`[audio]volume=${editor?.sourceVolume ?? 1}[source]`);
      mixInputs.push("[source]");
    }
    for (const [index, overlay] of overlays.entries()) {
      filters.push(audioFilter(clips.length + index, overlay, index));
      mixInputs.push(`[overlay${index}]`);
    }
    if (mixInputs.length > 0) {
      filters.push(
        `${mixInputs.join("")}amix=inputs=${mixInputs.length}:normalize=0:dropout_transition=0,apad=whole_dur=${duration},asetpts=N/SR/TB,atrim=duration=${duration}[mixed]`,
      );
    }
    await NodeFSP.writeFile(NodePath.join(temporary.path, "filters.txt"), filters.join(";"), {
      flag: "wx",
    });
    const args = [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      ...clips.flatMap((clip) => ["-i", NodePath.join(root, clip.relativePath)]),
      ...overlays.flatMap((clip) => [
        "-protocol_whitelist",
        "file",
        "-i",
        NodePath.join(root, clip.path),
      ]),
      ...gradedInputs.flatMap((path) => ["-i", path]),
      "-/filter_complex",
      "filters.txt",
      "-map",
      captions.length ? "[captioned]" : "[out]",
      ...(mixInputs.length
        ? [
            "-map",
            "[mixed]",
            "-c:a",
            "aac",
            ...(settings ? ["-ar", String(settings.audioSampleRate), "-b:a", "192k"] : []),
          ]
        : []),
      "-c:v",
      "libx264",
      "-preset",
      preview ? "ultrafast" : "veryfast",
      ...(preview ? ["-s", `${size.width / 3}x${size.height / 3}`, "-crf", "28"] : []),
      ...(settings
        ? ["-crf", String({ compact: 28, balanced: 22, high: 18 }[settings.quality])]
        : []),
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(settings?.frameRate ?? renderFramesPerSecond),
      "-t",
      String(duration),
      ...(!settings || settings.fastStart ? ["-movflags", "+faststart"] : []),
      video,
    ];
    if (job) await encodeMotionExport(args, temporary.path, duration, job);
    else await requestedTool("ffmpeg", args, temporary.path);
    job?.signal.throwIfAborted();
    job?.progress({ phase: "verifying" });
    await verifyVideo(
      video,
      duration,
      orientation,
      Boolean(preview),
      settings,
      Boolean(settings && mixInputs.length),
    );
    job?.signal.throwIfAborted();
    await NodeFSP.rename(video, output);
  }
  return { relativePath, cut, duration };
}

export async function exportMotionVideo(
  projectRoot: string,
  requestedCut?: readonly MotionCutItem[],
  threadId?: string,
  expectedRevisionId?: string,
  stateDir?: string,
): Promise<MotionExport> {
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const {
      workspace,
      storageRoot: root,
      manifest,
      project,
    } = await getProject(projectFolder, threadId, stateDir);
    if (threadId) assertCreation(await readWorkflow(workspace, manifest), expectedRevisionId);
    const view = await projectView(root, workspace, project, manifest);
    const { relativePath, cut } = await assembleMotionVideo(
      root,
      workspace,
      project,
      view,
      requestedCut,
    );
    const master =
      !requestedCut && !view.masterPath && view.scenes.every((scene) => scene.relativePath)
        ? await assembleMotionVideo(
            root,
            workspace,
            project,
            view,
            project.scenes.map(({ id }) => ({ sceneId: id })),
          )
        : undefined;
    let frame = 0;
    await writeManifest(workspace, {
      ...view,
      cut,
      outputPath: relativePath,
      ...(master
        ? {
            masterPath: master.relativePath,
            masterFrames: project.scenes.reduce(
              (sum, scene) => sum + Math.round(scene.seconds * MOTION_FPS),
              0,
            ),
            scenes: view.scenes.map((scene) => {
              const startFrame = frame;
              frame += Math.round(scene.seconds * MOTION_FPS);
              return { ...scene, startFrame };
            }),
          }
        : {}),
    });
    return {
      relativePath,
      sceneCount: cut.length,
      ...(threadId && { localFilePath: NodePath.join(root, relativePath) }),
    };
  });
}

async function importTimelineAudio(
  root: string,
  workspace: string,
  input: string,
  projectFolder = root,
) {
  const source = await NodeFSP.realpath(NodePath.resolve(projectFolder, input));
  if (!/\.(aac|flac|m4a|mp3|ogg|wav)$/i.test(source) || !(await hasMedia(source))) {
    throw new Error("Choose a supported audio file.");
  }
  if ((await NodeFSP.stat(source)).size > 100 * 1024 * 1024)
    throw new Error("Audio files may be up to 100 MB.");
  await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
  const relativePath = `${renderPrefix(root, workspace)}audio-${(await digestFile(source)).slice(0, 24)}.m4a`;
  const media = NodePath.join(root, relativePath);
  await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(workspace, ".audio-"));
  if (!(await hasMedia(media))) {
    const converted = NodePath.join(temporary.path, "audio.m4a");
    await requestedTool(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        source,
        "-map",
        "0:a:0",
        "-t",
        "300",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-movflags",
        "+faststart",
        converted,
      ],
      temporary.path,
    );
    await NodeFSP.rename(converted, media);
  }
  const samplesFile = NodePath.join(temporary.path, "peaks.pcm");
  await requestedTool(
    "ffmpeg",
    ["-nostdin", "-v", "error", "-i", media, "-ac", "1", "-ar", "600", "-f", "s16le", samplesFile],
    temporary.path,
  );
  const samples = await NodeFSP.readFile(samplesFile);
  const count = Math.floor(samples.length / 2);
  const frames = Math.min(MOTION_MAX_FRAMES, Math.floor((count * MOTION_FPS) / 600));
  if (frames < 1) throw new Error("The selected audio file has no playable samples.");
  const bucketSize = Math.ceil(count / 160);
  const peaks = Array.from({ length: Math.ceil(count / bucketSize) }, (_, index) => {
    let peak = 0;
    for (
      let sample = index * bucketSize;
      sample < Math.min(count, (index + 1) * bucketSize);
      sample++
    ) {
      peak = Math.max(peak, Math.abs(samples.readInt16LE(sample * 2)));
    }
    return Number((peak / 32768).toFixed(3));
  });
  return { path: relativePath, label: NodePath.basename(input).slice(0, 240), frames, peaks };
}

async function readTimeline(workspace: string, name: string) {
  const path = NodePath.join(workspace, name);
  const stat = await existingStat(path);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024)
    throw new Error("The saved edit is unavailable.");
  return decodeTimeline(await NodeFSP.readFile(path, "utf8"));
}

async function persistTimeline(workspace: string, timeline: MotionTimeline) {
  await writeMotionData(workspace, `timeline-${timeline.id ?? "main"}.json`, timeline);
  await writeMotionData(workspace, timelineName, timeline);
}

const proposalFile = "edit-proposal.json";
const storedProposal = Schema.Struct({
  id: MotionEditProposal.fields.id,
  summary: MotionEditProposal.fields.summary,
  baseToken: Schema.String,
  operations: MotionEditOperations,
});
const decodeProposal = Schema.decodeUnknownSync(Schema.fromJsonString(storedProposal));

async function currentCut(workspace: string, workflow: MotionWorkflow) {
  if (workflow.stage !== "post")
    throw new Error("Approve the creation before editing the timeline.");
  const id = workflow.timelineId ?? "main";
  const name = `timeline-${id}.json`;
  const timeline = await readTimeline(
    workspace,
    (await existingStat(NodePath.join(workspace, name))) ? name : timelineName,
  );
  if ((timeline.id ?? "main") !== id) throw new Error("Reopen the active edit before continuing.");
  const { lastExportPath: _export, ...content } = timeline;
  return { timeline, id, baseToken: digest([workspace, workflow.revisionId, id, content]) };
}

async function pendingEdit(workspace: string) {
  const file = NodePath.join(workspace, proposalFile);
  const info = await existingStat(file);
  if (!info) return undefined;
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 * 1024)
    throw new Error("Invalid edit proposal.");
  return decodeProposal(await NodeFSP.readFile(file, "utf8"));
}

function candidateCut(
  base: Awaited<ReturnType<typeof currentCut>>,
  proposal: typeof storedProposal.Type,
) {
  if (proposal.baseToken !== base.baseToken)
    throw new Error("This edit has changed. Ask the assistant for a new preview.");
  const { lastExportPath: _export, ...timeline } = applyMotionEdits(
    base.timeline,
    proposal.operations,
  );
  if (Buffer.byteLength(JSON.stringify(timeline, null, 2)) > 2 * 1024 * 1024 - 128)
    throw new Error("This edit is too large to save.");
  return timeline;
}

export function inspectMotionEdit(
  projectRoot: string,
  threadId: string,
  expectedTimelineId?: string,
  stateDir?: string,
) {
  return mutateRoot(projectRoot, async (root) => {
    const { workspace, manifest } = await getProject(root, threadId, stateDir);
    const { timeline, baseToken } = await currentCut(
      workspace,
      await readWorkflow(workspace, manifest),
    );
    if (expectedTimelineId !== undefined && expectedTimelineId !== (timeline.id ?? "main"))
      throw new Error("The active edit has changed. Reopen the selected timeline.");
    const { lastExportPath: _export, ...content } = timeline;
    return {
      baseToken,
      fps: MOTION_FPS,
      timeline: {
        ...content,
        video: timeline.video.map(({ media, ...clip }) => ({
          ...clip,
          title: media?.title,
          hasAudio: media?.hasAudio,
        })),
        audio: timeline.audio.map(({ peaks: _peaks, path: _path, ...clip }) => clip),
      },
    };
  });
}

export function analyzeMotionEdit(
  projectRoot: string,
  threadId: string,
  input: {
    readonly baseToken: string;
    readonly mode: "frames" | "quality" | "beats";
    readonly frames?: readonly number[];
  },
  stateDir?: string,
  signal = new AbortController().signal,
) {
  return mutateRoot(projectRoot, async (projectFolder) => {
    signal.throwIfAborted();
    const {
      workspace,
      storageRoot: root,
      project,
      manifest,
    } = await getProject(projectFolder, threadId, stateDir);
    const { timeline, baseToken } = await currentCut(
      workspace,
      await readWorkflow(workspace, manifest),
    );
    if (input.baseToken !== baseToken)
      throw new Error("The edit changed. Inspect the current cut again.");
    if (input.mode !== "frames" && input.frames)
      throw new Error("Specify frames only for image analysis.");
    const totalFrames = timeline.video.reduce((sum, clip) => sum + clip.outFrame - clip.inFrame, 0);
    const info = { mode: input.mode, baseToken, fps: MOTION_FPS, totalFrames };
    const frames =
      input.mode === "frames" ? analysisFrames(timeline.video, input.frames) : undefined;
    const { cutProject, cut, pinned } = await prepareTimelineCut(
      root,
      workspace,
      project,
      timeline,
    );
    if (input.mode === "beats") {
      const tracks = timeline.audio.filter(
        (clip) =>
          clip.lane === "music" &&
          !clip.muted &&
          (clip.gainDb !== undefined || clip.volume > 0) &&
          clip.startFrame < totalFrames,
      );
      if (tracks.length) {
        const beats = new Set<number>();
        for (const track of tracks) {
          signal.throwIfAborted();
          const { hits } = await cachedAudioSignal(NodePath.join(root, track.path));
          for (const frame of musicHitFrames(track, hits, totalFrames)) beats.add(frame);
        }
        const hitFrames = [...beats].sort((a, b) => a - b);
        const suggestedTrims = suggestBeatTrims(timeline.video, hitFrames);
        let reason: string | undefined;
        try {
          if (suggestedTrims.length) applyMotionEdits(timeline, suggestedTrims);
        } catch {
          reason = "The linked tracks cannot be safely trimmed together.";
        }
        return {
          report: {
            ...info,
            source: "music",
            hitFrames,
            suggestedTrims: reason ? [] : suggestedTrims,
            reason,
          },
        };
      }
    }
    const head = await projectView(root, workspace, project, manifest);
    const output = await assembleMotionVideo(
      root,
      workspace,
      cutProject,
      { ...head, scenes: [...head.scenes, ...pinned] },
      cut,
      timeline,
      "analysis",
      true,
    );
    signal.throwIfAborted();
    const file = NodePath.join(root, output.relativePath);
    if (input.mode === "beats") {
      const { hits } = await cachedAudioSignal(file);
      return {
        report: {
          ...info,
          source: "mix",
          hitFrames: hits
            .map((seconds) => Math.round(seconds * MOTION_FPS))
            .filter((frame) => frame < totalFrames),
          suggestedTrims: [],
          reason:
            "No independent music track. Mixed audio may contain speech and follows video edits.",
        },
      };
    }
    if (!frames) {
      const quality = await inspectMotionExportQuality(file, output.duration, signal);
      return { report: { ...info, source: "preview", quality } };
    }
    const { imageBase64, samples } = await analyzeMotionFrames(file, frames, signal);
    return {
      report: {
        ...info,
        source: "preview",
        samples: samples.map((sample) => ({
          ...sample,
          ...describeFrame(timeline.video, sample.frame),
        })),
      },
      screenshot: { mimeType: "image/jpeg" as const, data: imageBase64 },
    };
  });
}

export function proposeMotionEdit(
  projectRoot: string,
  threadId: string,
  input: {
    readonly baseToken: string;
    readonly summary: string;
    readonly operations: readonly MotionEditOperation[];
  },
  stateDir?: string,
) {
  return mutateRoot(projectRoot, async (root) => {
    const { workspace, manifest } = await getProject(root, threadId, stateDir);
    const base = await currentCut(workspace, await readWorkflow(workspace, manifest));
    const proposal = Schema.decodeSync(storedProposal)({
      ...input,
      id: NodeCrypto.randomUUID(),
      summary: input.summary.trim(),
    });
    if (!proposal.summary) throw new Error("Describe the changes for review.");
    const candidate = candidateCut(base, proposal);
    const { lastExportPath: _export, ...original } = base.timeline;
    if (NodeUtil.isDeepStrictEqual(original, candidate))
      throw new Error("This proposal makes no changes.");
    await writeMotionData(workspace, proposalFile, proposal);
    return { proposalId: proposal.id, summary: proposal.summary };
  });
}

async function makePostTimeline(
  root: string,
  view: MotionProject,
  master: boolean,
): Promise<MotionTimeline> {
  if (!view.masterPath || !view.masterFrames)
    throw new Error("Render and verify a complete master before editing.");
  const masterPath = view.masterPath;
  const masterInfo = await probeVideo(NodePath.join(root, masterPath));
  const video = master
    ? [
        {
          id: "master",
          sceneId: "master",
          inFrame: 0,
          outFrame: view.masterFrames,
          media: {
            path: masterPath,
            title: view.title,
            startFrame: 0,
            frames: view.masterFrames,
            hasAudio: masterInfo.hasAudio,
          },
        },
      ]
    : view.scenes.map((scene, index) => {
        const frames = Math.round(scene.seconds * MOTION_FPS);
        if (
          scene.startFrame === undefined ||
          !scene.rendered ||
          scene.startFrame + frames > view.masterFrames!
        ) {
          throw new Error("A scene does not have a verified range in the master.");
        }
        return {
          id: `scene-${index}-${scene.id}`.slice(0, 64),
          sceneId: scene.id,
          inFrame: 0,
          outFrame: frames,
          media: {
            path: masterPath,
            title: scene.title,
            startFrame: scene.startFrame,
            frames,
            hasAudio: masterInfo.hasAudio,
          },
        };
      });
  return { version: 1, id: NodeCrypto.randomUUID(), sourceVolume: 1, video, audio: [] };
}

async function importLegacy(
  projectFolder: string,
  threadId: string | undefined,
  stateDir?: string,
) {
  if (!threadId) throw new Error("Open a saved Motion conversation first.");
  const legacy = await getProject(projectFolder);
  const { workspace, storageRoot: root } = await resolveMotionStorage(
    projectFolder,
    threadId,
    true,
    stateDir,
  );
  if (!workspace || (await readManifest(workspace)))
    throw new Error("This conversation already has a Motion project.");
  const source = await workspaceDirectory(NodePath.join(legacy.workspace, renderDirectory), false);
  const target = await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
  const prefix = renderPrefix(root, workspace);
  if (source && target) {
    for (const item of await NodeFSP.readdir(source, { withFileTypes: true })) {
      if (!item.isFile() || !/^[a-z0-9-]+\.(?:mp4|jpg|m4a)$/.test(item.name)) continue;
      const file = NodePath.join(target, item.name);
      await NodeFSP.copyFile(
        NodePath.join(source, item.name),
        file,
        NodeFS.constants.COPYFILE_EXCL,
      ).catch(async (error: unknown) => {
        if (!(await hasMedia(file))) throw error;
      });
    }
  }
  const scopedCopy = (data: unknown): unknown =>
    JSON.parse(
      JSON.stringify(data, (key: string, value: unknown) => {
        if (
          typeof value === "string" &&
          /^(?:relativePath|thumbnailPath|outputPath|masterPath|lastExportPath|path)$/.test(key)
        ) {
          return value.replace(/^\.mewq-motion\/renders\//, prefix);
        }
        return value;
      }),
    );
  let imported = await projectView(
    root,
    workspace,
    legacy.project,
    asObject(scopedCopy(legacy.manifest)),
  );
  if (!imported.masterPath && imported.scenes.every(({ relativePath }) => relativePath)) {
    imported = await assembleMaster(root, workspace, imported);
  }
  if (await existingStat(NodePath.join(legacy.workspace, timelineName))) {
    const timeline = scopedCopy(
      await readTimeline(legacy.workspace, timelineName),
    ) as MotionTimeline;
    const video = timeline.video.map((clip) => {
      if (clip.media) return clip;
      const scene = imported.scenes.find(({ id }) => id === clip.sceneId);
      if (!scene) return clip;
      const path = imported.masterPath ?? scene.relativePath;
      return path
        ? {
            ...clip,
            media: {
              path,
              startFrame: scene.startFrame ?? 0,
              frames: Math.round(scene.seconds * MOTION_FPS),
              title: scene.title,
            },
          }
        : clip;
    });
    await persistTimeline(workspace, { ...timeline, video });
  }
  await writeManifest(workspace, imported);
}

const legacyVideo = { videoId: "legacy", videoRevisionId: "initial" } as const;
const videoMarker = "video.json";
const safeEntry = /^[a-z0-9-]{1,64}$/;

async function readMotionVideoMarker(
  workspace: string,
): Promise<(Record<string, unknown> & { updatedAt: string }) | undefined> {
  const path = NodePath.join(workspace, videoMarker);
  const info = await existingStat(path);
  if (!info) return undefined;
  if (!info.isFile() || info.isSymbolicLink() || info.size > 128 * 1024)
    throw new Error("Invalid Motion video metadata.");
  return {
    ...asObject(JSON.parse(await NodeFSP.readFile(path, "utf8"))),
    updatedAt: info.mtime.toISOString(),
  };
}

async function videoDirectories(path: string) {
  const info = await existingStat(path);
  if (!info?.isDirectory() || info.isSymbolicLink()) return [];
  return (await NodeFSP.readdir(path, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && safeEntry.test(entry.name))
    .map(({ name }) => name);
}

async function describeMotionVideo(
  target: MotionVideoTarget,
  directory: string,
  storageRoot: string,
): Promise<MotionVideoVersionSummary | undefined> {
  const [manifest, metadata] = await Promise.all([
    readManifest(directory),
    readMotionVideoMarker(directory),
  ]);
  if (!manifest && !metadata) return;
  const workflow = await readWorkflow(directory, manifest);
  const delivery = await readMotionDelivery(directory, "storyboard").catch(() => null);
  const deliveredCopy = delivery?.copy?.status === "completed" ? delivery.copy.content : undefined;
  const project = manifest ? parseProject(manifest) : undefined;
  const masterPath =
    typeof manifest?.masterPath === "string" && MOTION_VIDEO_ASSET_PATH.test(manifest.masterPath)
      ? manifest.masterPath
      : undefined;
  const view = asObject(manifest ?? {});
  const uploadedCover =
    typeof metadata?.uploadedCover === "string" &&
    /^cover-[a-f0-9]+\.png$/.test(metadata.uploadedCover)
      ? metadata.uploadedCover
      : undefined;
  const thumbnailPath = uploadedCover
    ? renderPrefix(storageRoot, directory) + uploadedCover
    : delivery?.cover?.status === "completed"
      ? delivery.cover.relativePath
      : masterPath
        ? masterPath.replace(/\.mp4$/, ".jpg")
        : undefined;
  const info = manifest ? await existingStat(NodePath.join(directory, manifestName)) : undefined;
  const updatedAt = [info?.mtime.toISOString(), metadata?.updatedAt].filter(Boolean).sort().at(-1);
  const title =
    typeof metadata?.displayTitle === "string"
      ? metadata.displayTitle
      : (deliveredCopy?.title ?? project?.title ?? metadata?.title ?? "Untitled video");
  return {
    ...target,
    title: String(title).slice(0, 180),
    updatedAt: updatedAt ?? "1970-01-01T00:00:00.000Z",
    status: workflow.stage === "post" ? "editing" : masterPath ? "ready" : "draft",
    ...(typeof view.masterFrames === "number" && {
      frames: Math.min(MOTION_MAX_FRAMES, view.masterFrames),
    }),
    ...(view.orientation === "portrait" || view.orientation === "landscape"
      ? { orientation: view.orientation }
      : {}),
    ...(masterPath && { masterPath }),
    ...(thumbnailPath && { thumbnailPath }),
    ...(typeof metadata?.summary === "string"
      ? { summary: metadata.summary }
      : deliveredCopy
        ? { summary: deliveredCopy.summary }
        : {}),
    ...(typeof metadata?.template === "string" && { template: metadata.template }),
  };
}

async function startVideoDelivery({
  workspace,
  storageRoot,
  projectRoot,
  kind,
  relativePath,
  project,
  preferences,
  candidate,
  retry,
  part,
  template,
  stateDir,
}: {
  workspace: string;
  storageRoot: string;
  projectRoot: string;
  kind: "storyboard" | "cut";
  relativePath: string;
  project: MotionProject;
  preferences: MotionDeliveryPreferences;
  candidate?: MotionDeliveryCandidate | undefined;
  retry?: boolean;
  part?: MotionDeliveryPart | undefined;
  template?: string | undefined;
  stateDir?: string | undefined;
}) {
  const mappedKitId = template ? (TEMPLATE_TO_STYLE_KIT_ID[template] ?? template) : undefined;
  const resolvedKit = mappedKitId
    ? await resolveMotionStyleKit(stateDir, mappedKitId).catch(() => undefined)
    : undefined;
  return startMotionDelivery(
    {
      workspace,
      storageRoot,
      projectRoot,
      preferences,
      ...(candidate && { candidate }),
      ...(part && { part }),
      ...(resolvedKit ? { styleKit: resolvedKit.kit } : {}),
      source: {
        kind,
        relativePath,
        title: project.title,
        ...(project.masterFrames !== undefined && kind === "storyboard"
          ? { frames: project.masterFrames }
          : {}),
        scenes: project.scenes.map(({ title, caption, startFrame, seconds }) => ({
          title,
          caption,
          ...(kind === "storyboard" && startFrame !== undefined && { startFrame }),
          frames: Math.round(seconds * MOTION_FPS),
        })),
      },
    },
    retry,
  );
}

export async function rewriteVideoDelivery(
  projectRoot: string,
  threadId: string,
  kind: MotionDeliverySourceKind,
  part: MotionDeliveryPart,
  candidate: MotionDeliveryCandidate,
  stateDir?: string,
) {
  return mutateVideo(projectRoot, threadId, stateDir, async (projectFolder) => {
    const { workspace, storageRoot, project, manifest } = await getProject(
      projectFolder,
      threadId,
      stateDir,
    );
    const options = await savedVideoDelivery(workspace);
    if (
      part === "copy"
        ? !options.preferences.copy || !candidate.copy
        : !options.preferences.cover || !candidate.cover
    )
      throw new Error("This publishing extra was not selected for this video.");
    const previous = await readMotionDelivery(workspace, kind);
    const view = await projectView(storageRoot, workspace, project, manifest);
    const relativePath = kind === "cut" ? previous?.source.relativePath : view.masterPath;
    if (!relativePath || !scopedVideo(storageRoot, workspace, relativePath))
      throw new Error("The delivery video is unavailable.");
    const cover =
      part === "layout"
        ? {
            ...options.candidate?.cover,
            ...candidate.cover,
            imagePath: options.candidate?.cover?.imagePath,
          }
        : part === "image"
          ? {
              ...options.candidate?.cover,
              imagePath: candidate.cover?.imagePath,
            }
          : undefined;
    const { imagePath, ...layout } = cover ?? {};
    const merged = {
      ...options.candidate,
      ...(cover && { cover: { ...layout, ...(imagePath && { imagePath }) } }),
      ...(part === "copy" && candidate.copy && { copy: candidate.copy }),
    };
    const job = await startVideoDelivery({
      workspace,
      storageRoot,
      projectRoot: projectFolder,
      kind,
      relativePath,
      project: view,
      ...options,
      candidate: merged,
      retry: true,
      part,
      ...(stateDir ? { stateDir } : {}),
    });
    await writeMotionData(workspace, videoMarker, {
      ...(await readMotionVideoMarker(workspace)),
      deliveryCandidate: merged,
    });
    return job;
  });
}

const isDeliveryPreferences = Schema.is(MotionDeliveryPreferences);
const isDeliveryCandidate = Schema.is(MotionDeliveryCandidate);

async function savedVideoDelivery(workspace: string) {
  const marker = await readMotionVideoMarker(workspace);
  if (!marker?.template || !isDeliveryPreferences(marker.delivery))
    throw new Error("Select template delivery options before generating the video.");
  return {
    template: typeof marker.template === "string" ? marker.template : undefined,
    preferences: marker.delivery,
    candidate: isDeliveryCandidate(marker.deliveryCandidate) ? marker.deliveryCandidate : undefined,
  };
}

async function storeManualCover(workspace: string, data: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match) throw new Error("Choose a PNG, JPEG or WebP cover.");
  const directory = (await workspaceDirectory(NodePath.join(workspace, renderDirectory), true))!;
  const id = NodeCrypto.randomUUID().replaceAll("-", "");
  const input = NodePath.join(directory, `.${id}.image`);
  const output = `cover-${id}.png`;
  const decoder =
    match[1] === "jpeg" ? "jpeg_pipe" : match[1] === "webp" ? "webp_pipe" : "png_pipe";
  await NodeFSP.writeFile(input, Buffer.from(match[2]!, "base64"), { flag: "wx" });
  try {
    await requestedTool(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-f",
        decoder,
        "-i",
        input,
        "-frames:v",
        "1",
        "-vf",
        "scale=w='min(1600,iw)':h='min(1600,ih)':force_original_aspect_ratio=decrease",
        NodePath.join(directory, output),
      ],
      directory,
    );
    return output;
  } finally {
    await NodeFSP.unlink(input).catch(() => {});
  }
}

const revisionBaseFile = "revision-base.json";

async function forkApprovedVideo({
  projectFolder,
  conversationId,
  source,
  root,
  target,
  view,
  workflow,
  stateDir,
}: {
  projectFolder: string;
  conversationId: ThreadId;
  source: string;
  root: string;
  target: MotionVideoTarget;
  view: MotionProject;
  workflow: MotionWorkflow;
  stateDir: string | undefined;
}): Promise<MotionVideoTarget> {
  const selected = { videoId: target.videoId, videoRevisionId: NodeCrypto.randomUUID() };
  const key = scopeMotionWorkspace(conversationId, selected);
  const { workspace, storageRoot } = await resolveMotionStorage(projectFolder, key, true, stateDir);
  if (!workspace || storageRoot !== root) throw new Error("The new video version is unavailable.");
  const sourceMedia = await workspaceDirectory(NodePath.join(source, renderDirectory), false);
  const destination = await workspaceDirectory(NodePath.join(workspace, renderDirectory), true);
  if (!sourceMedia || !destination || !view.masterPath)
    throw new Error("The current media is unavailable.");
  const from = renderPrefix(root, source);
  const to = renderPrefix(root, workspace);
  const names = (await NodeFSP.readdir(sourceMedia, { withFileTypes: true })).filter(
    (entry) =>
      entry.isFile() && !entry.isSymbolicLink() && /^[a-z0-9-]+\.(mp4|m4a|jpg)$/.test(entry.name),
  );
  for (const { name } of names)
    await NodeFSP.copyFile(NodePath.join(sourceMedia, name), NodePath.join(destination, name));
  const remap = <T>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(from, to));
  const prior = await readTimeline(source, `timeline-${workflow.timelineId ?? "main"}.json`).catch(
    () => readTimeline(source, timelineName),
  );
  const approved = remap(view);
  const base = {
    masterPath: approved.masterPath,
    scenes: approved.scenes.map(({ id, startFrame, seconds, relativePath }) => ({
      id,
      startFrame,
      seconds,
      relativePath,
    })),
    timeline: remap(prior),
  };
  await writeMotionData(workspace, revisionBaseFile, base);
  await writeManifest(workspace, {
    ...approved,
    workflow: { stage: "create", revisionId: NodeCrypto.randomUUID() },
  });
  const marker = await readMotionVideoMarker(source);
  await writeMotionData(workspace, videoMarker, { ...marker, title: view.title });
  return selected;
}

async function videoRevisionBase(workspace: string) {
  const file = NodePath.join(workspace, revisionBaseFile);
  const info = await existingStat(file);
  if (!info?.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024) return;
  return asObject(JSON.parse(await NodeFSP.readFile(file, "utf8")));
}

function editRebaseConflicts(base: Record<string, unknown>, view: MotionProject): string[] {
  const priorScenes = Array.isArray(base.scenes) ? base.scenes.map(asObject) : [];
  const conflicts = new Set<string>();
  for (const [index, scene] of view.scenes.entries()) {
    const previous = priorScenes[index];
    if (
      previous?.id !== scene.id ||
      previous.startFrame !== scene.startFrame ||
      previous.seconds !== scene.seconds
    )
      conflicts.add(scene.id);
  }
  const currentIds = new Set(view.scenes.map(({ id }) => id));
  for (const { id } of priorScenes)
    if (typeof id === "string" && !currentIds.has(id)) conflicts.add(id);
  return [...conflicts];
}

function rebaseApprovedEdit(
  base: Record<string, unknown>,
  view: MotionProject,
): MotionTimeline | undefined {
  const priorScenes = Array.isArray(base.scenes) ? base.scenes.map(asObject) : [];
  if (editRebaseConflicts(base, view).length || typeof base.masterPath !== "string") return;
  let rebased = JSON.stringify(base.timeline).replaceAll(base.masterPath, view.masterPath!);
  for (const [index, scene] of view.scenes.entries()) {
    const previous = priorScenes[index]?.relativePath;
    if (typeof previous === "string" && scene.relativePath)
      rebased = rebased.replaceAll(previous, scene.relativePath);
  }
  return {
    ...decodeTimeline(rebased),
    id: NodeCrypto.randomUUID(),
  };
}

async function readVideoBoard(
  projectFolder: string,
  threadId: string,
  stateDir?: string,
  selected?: MotionVideoTarget,
): Promise<Extract<MotionTimelineResult, { type: "videoBoard" }>> {
  const location = await resolveMotionStorage(projectFolder, threadId, false, stateDir);
  let summaries: MotionVideoVersionSummary[] = [];
  if (location.workspace) {
    const base = location.workspace;
    const legacy = await describeMotionVideo(legacyVideo, base, location.storageRoot);
    if (legacy) summaries.push(legacy);
    const videos = NodePath.join(base, "videos");
    for (const videoId of await videoDirectories(videos)) {
      const video = NodePath.join(videos, videoId);
      for (const videoRevisionId of await videoDirectories(video)) {
        const item = await describeMotionVideo(
          { videoId, videoRevisionId },
          NodePath.join(video, videoRevisionId),
          location.storageRoot,
        );
        if (item) summaries.push(item);
      }
    }
  }
  if (stateDir)
    summaries = updateMotionVideoIndex(
      stateDir,
      threadId,
      location.available ? summaries : undefined,
    );
  const groups = new Map<string, MotionVideoVersionSummary[]>();
  for (const item of summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const group = groups.get(item.videoId);
    if (group) group.push(item);
    else groups.set(item.videoId, [item]);
  }
  return {
    type: "videoBoard",
    videos: [...groups].map(([id, versions]) => ({ id, title: versions[0]!.title, versions })),
    ...(selected && { selected }),
  };
}

export async function requireMotionVideoWorkspace(
  root: string,
  threadId: ThreadId,
  target: MotionVideoTarget | undefined,
  stateDir?: string,
): Promise<ThreadId> {
  const key = scopeMotionWorkspace(threadId, target);
  if (key !== threadId) {
    const location = await resolveMotionStorage(root, key, false, stateDir);
    if (!location.workspace || !(await readMotionVideoMarker(location.workspace)))
      throw new Error("The requested video version is unavailable in this conversation.");
  }
  return ThreadId.make(key);
}

export async function applyMotionTimeline(
  { cwd, action, threadId: conversationId, videoId, videoRevisionId }: MotionTimelineCommand,
  stateDir?: string,
): Promise<MotionTimelineResult> {
  if (action.type === "transcribeCaptions") throw new Error("Transcribe narration on the host.");
  if (action.type === "videoLibrary") throw new Error("Open the video library on the host.");
  if (action.type === "personalTemplates" || action.type === "setPersonalTemplateDefault")
    throw new Error("Open the template library on the host.");
  if (
    action.type === "styleKits" ||
    action.type === "exportStyleKit" ||
    action.type === "importStyleKit" ||
    action.type === "deleteStyleKit" ||
    action.type === "setEntitlement"
  ) {
    throw new Error("Manage style kits on the host.");
  }
  if (action.type === "storageSettings") {
    return { type: "storageSettings", directory: await readMotionStorageDefault(stateDir) };
  }
  if (action.type === "setStorageDirectory") {
    return {
      type: "storageSettings",
      directory: await setMotionStorageDefault(stateDir, action.directory),
    };
  }
  if (!NodePath.isAbsolute(cwd)) throw new Error("Open a local motion project first.");
  const projectPath = await NodeFSP.realpath(cwd);
  if ((videoId === undefined) !== (videoRevisionId === undefined))
    throw new Error("Select a video and a version.");
  const target = videoId && videoRevisionId ? { videoId, videoRevisionId } : undefined;
  if (
    action.type === "videoBoard" ||
    action.type === "createVideo" ||
    action.type === "createVideoVersion" ||
    action.type === "setVideoMetadata"
  ) {
    if (!conversationId) throw new Error("Open a saved Motion conversation first.");
    return mutateRoot(projectPath, async (root) => {
      if (action.type === "videoBoard") return readVideoBoard(root, conversationId, stateDir);
      if (action.type === "setVideoMetadata") {
        const key = await requireMotionVideoWorkspace(root, conversationId, target, stateDir);
        const { workspace } = await resolveMotionStorage(root, key, false, stateDir);
        if (!workspace) throw new Error("The current video workspace is unavailable.");
        const old = await readMotionVideoMarker(workspace);
        const title = action.title.trim();
        if (!title) throw new Error("Enter a video title.");
        const uploadedCover = action.cover
          ? await storeManualCover(workspace, action.cover)
          : undefined;
        await writeMotionData(workspace, videoMarker, {
          ...old,
          displayTitle: title,
          summary: action.summary,
          ...(uploadedCover && { uploadedCover }),
        });
        return readVideoBoard(root, conversationId, stateDir, target ?? legacyVideo);
      }
      const board =
        action.type === "createVideoVersion"
          ? await readVideoBoard(root, conversationId, stateDir)
          : undefined;
      const existing =
        action.type === "createVideoVersion" &&
        board?.videos.find(({ id }) => id === action.videoId);
      if (action.type === "createVideoVersion" && !existing)
        throw new Error("Choose an existing video.");
      const selected = {
        videoId: action.type === "createVideoVersion" ? action.videoId : NodeCrypto.randomUUID(),
        videoRevisionId: NodeCrypto.randomUUID(),
      };
      const key = scopeMotionWorkspace(conversationId, selected);
      const { workspace } = await resolveMotionStorage(root, key, true, stateDir);
      if (!workspace) throw new Error("The current video workspace is unavailable.");
      const title =
        action.type === "createVideo" ? action.title.trim() : existing ? existing.title : "";
      if (!title) throw new Error("Enter a video title.");
      await writeMotionData(workspace, videoMarker, { title, displayTitle: title });
      return readVideoBoard(root, conversationId, stateDir, selected);
    });
  }
  const threadId = conversationId
    ? action.type === "moveStorage"
      ? ThreadId.make(scopeMotionWorkspace(conversationId, target))
      : await requireMotionVideoWorkspace(projectPath, conversationId, target, stateDir)
    : undefined;
  if (action.type === "audioAnalysis") {
    const file =
      conversationId && (await motionMediaPath(projectPath, conversationId, action.path, stateDir));
    if (!file) throw new Error("The soundtrack media is unavailable in this conversation.");
    const signal = await cachedAudioSignal(file);
    return { type: "audioAnalysis", path: action.path, ...signal };
  }
  if (action.type === "exportNleBundle") {
    if (!threadId) throw new Error("Open a saved Motion conversation first.");
    const bundle = await exportMotionNleProject(
      projectPath,
      threadId,
      {
        format: action.format,
        ...(action.title ? { title: action.title } : {}),
        ...(action.includeCover !== undefined ? { includeCover: action.includeCover } : {}),
        ...(action.timeline ? { timeline: action.timeline } : {}),
      },
      stateDir,
    );
    return { type: "nleBundle", bundle };
  }
  if (action.type === "readDelivery") {
    const { workspace } = await resolveMotionStorage(projectPath, threadId, false, stateDir);
    return {
      type: "delivery",
      job: workspace ? await readMotionDelivery(workspace, action.kind, action.id) : null,
      ...(workspace &&
        !action.id && { history: await listMotionDeliveries(workspace, action.kind) }),
    };
  }
  if (action.type === "exportStatus" || action.type === "cancelExport") {
    if (!threadId) throw new Error("Open a saved Motion conversation first.");
    const job =
      action.type === "exportStatus"
        ? await readMotionExport(projectPath, threadId, action.id, stateDir)
        : cancelMotionExport(projectPath, threadId, action.id);
    return { type: "exportJob", job };
  }
  const indexKey = action.type === "read" ? undefined : threadId;
  const perform = (
    job?: MotionExportRun,
  ): Promise<
    | MotionTimelineResult
    | ({ type: "exported" } & Omit<
        Extract<MotionExportJob, { status: "completed" }>,
        "status" | "id"
      >)
  > =>
    mutateVideo(projectPath, indexKey, stateDir, async (projectFolder) => {
      job?.signal.throwIfAborted();
      if (action.type === "read" || action.type === "moveStorage") {
        if (action.type === "moveStorage") {
          if (!threadId) throw new Error("Open a saved Motion conversation first.");
          await moveMotionStorage(projectFolder, conversationId!, action.directory, stateDir);
        }
        const { workspace, storageRoot, path, custom, available } = await resolveMotionStorage(
          projectFolder,
          threadId,
          false,
          stateDir,
        );
        const manifest = workspace && (await readManifest(workspace));
        const workflow =
          workspace && manifest ? await readWorkflow(workspace, manifest) : undefined;
        const view = workspace &&
          manifest && {
            ...(await projectView(storageRoot, workspace, parseProject(manifest), manifest)),
            ...(workflow && { workflow }),
          };
        const base =
          workspace && view && workflow?.stage === "create"
            ? await videoRevisionBase(workspace)
            : undefined;
        const conflicts = view && base ? editRebaseConflicts(base, view) : [];
        const reviewMarks = workspace ? await readReviewMarks(workspace).catch(() => []) : [];
        const timelineFile =
          workflow?.stage === "post" ? `timeline-${workflow.timelineId ?? "main"}.json` : undefined;
        let timeline;
        if (workspace && timelineFile) {
          if (await existingStat(NodePath.join(workspace, timelineFile)))
            timeline = await readTimeline(workspace, timelineFile);
          else timeline = await readTimeline(workspace, timelineName);
        }
        const pending =
          workspace && workflow?.stage === "post" && timeline
            ? await pendingEdit(workspace).catch(() => undefined)
            : undefined;
        const hasLegacyProject = Boolean(
          !manifest &&
          (await existingStat(NodePath.join(projectFolder, directoryName, manifestName))),
        );
        return {
          type: "workspace",
          ...(pending && { editProposalId: pending.id }),
          storage: { path, custom, available },
          hasLegacyProject,
          ...(view && { manifest: JSON.stringify(view) }),
          ...(timeline && { timeline }),
          ...(conflicts.length ? { rebaseConflicts: conflicts } : {}),
          ...(reviewMarks.length ? { reviewMarks } : {}),
        };
      }
      if (action.type === "importLegacy") {
        await importLegacy(projectFolder, threadId, stateDir);
        return { type: "saved" };
      }
      const {
        workspace,
        storageRoot: root,
        manifest,
        project,
      } = await getProject(projectFolder, threadId, stateDir);
      const workflow = threadId ? await readWorkflow(workspace, manifest) : undefined;
      if (action.type === "saveReviewMark" || action.type === "removeReviewMark") {
        if (!threadId) throw new Error("Open a saved Motion conversation first.");
        const marks = await readReviewMarks(workspace);
        if (action.type === "removeReviewMark") {
          const next = marks.filter(({ id }) => id !== action.id);
          if (next.length !== marks.length) await writeMotionData(workspace, reviewMarksFile, next);
          return { type: "reviewMarks", marks: next };
        }
        if (workflow?.revisionId !== action.revisionId || workflow.stage !== "create")
          throw new Error("The video changed. Reopen the scene before marking it.");
        const view = await projectView(root, workspace, project, manifest);
        const source = view.scenes.find(({ id }) => id === action.mark.sceneId);
        const { sceneFrame, mediaPath, region } = action.mark;
        const text = action.mark.text.trim();
        if (
          !text ||
          !source ||
          source.relativePath !== mediaPath ||
          sceneFrame >= Math.round(source.seconds * MOTION_FPS) ||
          (region && (region.left >= region.right || region.top >= region.bottom))
        )
          throw new Error("The mark does not match the current scene or frame.");
        const mark = { ...action.mark, text };
        const next = validateReviewMarks([...marks.filter(({ id }) => id !== mark.id), mark]);
        await writeMotionData(workspace, reviewMarksFile, next);
        return { type: "reviewMarks", marks: next };
      }
      if (action.type === "forkVideoRevision") {
        if (
          !conversationId ||
          workflow?.stage !== "post" ||
          workflow.revisionId !== action.revisionId
        )
          throw new Error("The approved revision has changed. Refresh the workspace.");
        const view = await projectView(root, workspace, project, manifest);
        const selected = await forkApprovedVideo({
          projectFolder,
          conversationId,
          source: workspace,
          root,
          target: target ?? legacyVideo,
          view,
          workflow,
          stateDir,
        });
        return readVideoBoard(projectFolder, conversationId, stateDir, selected);
      }
      if (action.type === "generateDelivery" && action.kind === "storyboard") {
        const view = await projectView(root, workspace, project, manifest);
        if (!view.masterPath) throw new Error("Publish a video before generating delivery assets.");
        const options = await savedVideoDelivery(workspace);
        return {
          type: "delivery",
          job: await startVideoDelivery({
            workspace,
            storageRoot: root,
            projectRoot: projectFolder,
            kind: "storyboard",
            relativePath: view.masterPath,
            project: view,
            ...options,
            retry: true,
            ...(stateDir ? { stateDir } : {}),
          }),
        };
      }
      if (action.type === "splitCreationScene" || action.type === "prepareCreationMaster") {
        if (!workflow) throw new Error("Open a saved Motion conversation first.");
        assertCreation(
          workflow,
          action.type === "splitCreationScene" ? action.revisionId : workflow.revisionId,
        );
        const view = await projectView(root, workspace, project, manifest);
        if (view.batch?.candidates.length || !view.scenes.every(({ rendered }) => rendered)) {
          throw new Error("Finish rendering and reviewing the current creation first.");
        }
        if (action.type === "prepareCreationMaster") {
          if (!view.masterPath)
            await writeManifest(workspace, await assembleMaster(root, workspace, view));
          return { type: "saved" };
        }
        const scene = view.scenes.find(({ id }) => id === action.sceneId);
        const lastFrame = Math.round((scene?.seconds ?? 0) * MOTION_FPS);
        if (!scene || scene.relativePath !== action.expectedRelativePath) {
          throw new Error(
            "The selected scene has changed. Refresh the storyboard before splitting.",
          );
        }
        if (
          view.scenes.length >= MOTION_MAX_SCENES ||
          action.frame < MOTION_MIN_SCENE_FRAMES ||
          lastFrame - action.frame < MOTION_MIN_SCENE_FRAMES ||
          !Number.isSafeInteger(action.frame)
        ) {
          throw new Error(
            "Allow at least half a second on either side of a creation split and keep at most 24 scenes.",
          );
        }
        const master = view.masterPath ? view : await assembleMaster(root, workspace, view);
        const path = NodePath.join(root, master.masterPath!);
        const info = await probeVideo(path);
        const orientation = info.height > info.width ? "portrait" : "landscape";
        const source = { path, hash: await digestFile(path) };
        const startFrame = master.scenes.find(({ id }) => id === scene.id)!.startFrame!;
        const origin = scene.origin ?? { sceneId: scene.id, inFrame: 0 };
        const rightId = `split-${NodeCrypto.randomBytes(10).toString("hex")}`;
        const left = await publishClip(
          root,
          workspace,
          source,
          { ...scene, seconds: action.frame / MOTION_FPS },
          startFrame / MOTION_FPS,
          orientation,
        );
        const right = await publishClip(
          root,
          workspace,
          source,
          { ...scene, id: rightId, seconds: (lastFrame - action.frame) / MOTION_FPS },
          (startFrame + action.frame) / MOTION_FPS,
          orientation,
        );
        const { cut: _cut, ...rest } = master;
        await writeManifest(workspace, {
          ...rest,
          source: "published",
          orientation,
          workflow,
          scenes: master.scenes.flatMap((item) =>
            item.id === scene.id
              ? [
                  { ...left, startFrame, origin },
                  {
                    ...right,
                    startFrame: startFrame + action.frame,
                    origin: { ...origin, inFrame: origin.inFrame + action.frame },
                  },
                ]
              : [item],
          ),
        });
        return { type: "creationSplit", sceneId: rightId };
      }
      if (
        action.type === "finalizeCreation" ||
        action.type === "resumeCreation" ||
        action.type === "newTimeline"
      ) {
        if (!workflow) throw new Error("Open a saved Motion conversation first.");
        const view = await projectView(root, workspace, project, manifest);
        if (action.type === "resumeCreation") {
          if (workflow.stage !== "post" || workflow.revisionId !== action.revisionId) {
            throw new Error("The approved revision has changed. Refresh the workspace.");
          }
          const next: MotionWorkflow = { stage: "create", revisionId: NodeCrypto.randomUUID() };
          await writeManifest(workspace, { ...view, workflow: next });
          return { type: "workflow", workflow: next };
        }
        if (action.type === "finalizeCreation") {
          if (
            workflow.stage !== "create" ||
            (view.masterPath ?? null) !== action.expectedMasterPath ||
            !view.scenes.every(({ rendered }) => rendered) ||
            view.batch?.candidates.length
          ) {
            throw new Error("Finish rendering and reviewing the current creation before approval.");
          }
        } else if (workflow.stage !== "post") {
          throw new Error("Approve the creation before opening the editing workspace.");
        }
        const approved =
          view.masterPath || action.type !== "finalizeCreation"
            ? view
            : await assembleMaster(root, workspace, view);
        const base =
          action.type === "finalizeCreation" ? await videoRevisionBase(workspace) : undefined;
        if (
          action.type === "finalizeCreation" &&
          base &&
          editRebaseConflicts(base, approved).length &&
          !action.allowFreshCut
        )
          throw new Error("Scene timing changed. Confirm creating a new cut before proceeding.");
        const inherited = base ? rebaseApprovedEdit(base, approved) : undefined;
        const timeline =
          inherited ??
          (await makePostTimeline(
            root,
            approved,
            action.type === "finalizeCreation" ? approved.scenes.length < 2 : action.master,
          ));
        const next: MotionWorkflow = {
          stage: "post",
          revisionId: workflow.revisionId,
          timelineId: timeline.id!,
        };
        await persistTimeline(workspace, timeline);
        await writeManifest(workspace, { ...approved, workflow: next });
        return { type: "workflow", workflow: next, timeline };
      }
      if (action.type === "readEditProposal" || action.type === "discardEditProposal") {
        if (!workflow || workflow.stage !== "post") throw new Error("Open an approved edit first.");
        const proposal = await pendingEdit(workspace);
        if (!proposal) return { type: "editProposal" };
        if (action.type === "discardEditProposal") {
          if (proposal.id !== action.proposalId)
            throw new Error("Refresh the assistant preview first.");
          await NodeFSP.unlink(NodePath.join(workspace, proposalFile));
          return { type: "editProposal" };
        }
        const base = await currentCut(workspace, workflow);
        if (proposal.baseToken !== base.baseToken) return { type: "editProposal" };
        return {
          type: "editProposal",
          proposal: {
            id: proposal.id,
            summary: proposal.summary,
            baseTimelineId: base.id,
            timeline: candidateCut(base, proposal),
          },
        };
      }
      if (action.type === "versions") {
        const ids = (await NodeFSP.readdir(workspace, { withFileTypes: true })).flatMap((entry) => {
          const match = /^timeline-([a-z0-9-]{1,64})\.json$/.exec(entry.name);
          return entry.isFile() && match?.[1] ? [match[1]] : [];
        });
        return { type: "versions", ids };
      }
      if (action.type === "openVersion") {
        if (workflow?.stage === "create")
          throw new Error("Approve the creation before opening an edit version.");
        if (!editIdPattern.test(action.id)) throw new Error("Invalid edit version.");
        const timeline = await readTimeline(workspace, `timeline-${action.id}.json`);
        await writeMotionData(workspace, timelineName, timeline);
        if (workflow) {
          const view = await projectView(root, workspace, project, manifest);
          await writeManifest(workspace, {
            ...view,
            workflow: { ...workflow, timelineId: action.id },
          });
        }
        return { type: "version", timeline };
      }
      if (action.type === "approveBatch" || action.type === "discardBatch") {
        if (workflow?.stage === "post")
          throw new Error("The creation is locked. Start a new creation revision first.");
        const view = await projectView(root, workspace, project, manifest);
        if (!view.batch || view.batch.id !== action.batchId)
          throw new Error("This batch is no longer available.");
        const { batch, ...approved } = view;
        if (action.type === "discardBatch") {
          await writeManifest(workspace, approved);
          return { type: "saved" };
        }
        const chosen = batch.candidates.filter(({ id }) => action.sceneIds.includes(id));
        if (chosen.length === 0 || chosen.length !== new Set(action.sceneIds).size)
          throw new Error("Select completed replacements first.");
        const remaining = batch.candidates.filter(({ id }) => !action.sceneIds.includes(id));
        const { cut: _cut, outputPath: _outputPath, ...prior } = approved;
        const result = await assembleMaster(
          root,
          workspace,
          {
            ...prior,
            scenes: approved.scenes.map(
              (scene) => chosen.find(({ id }) => id === scene.id) ?? scene,
            ),
            ...(remaining.length ? { batch: { id: action.batchId, candidates: remaining } } : {}),
          },
          view,
        );
        await writeManifest(workspace, result);
        return { type: "saved" };
      }
      if (action.type === "importAudio") {
        if (workflow?.stage === "create")
          throw new Error("Approve the creation before importing audio.");
        return {
          type: "audio",
          asset: await importTimelineAudio(root, workspace, action.path, projectFolder),
        };
      }
      let timeline: MotionTimeline | undefined;
      if (action.type === "applyEditProposal") {
        if (!workflow) throw new Error("Open an approved edit first.");
        const proposal = await pendingEdit(workspace);
        if (!proposal || proposal.id !== action.proposalId)
          throw new Error("Refresh the assistant preview first.");
        const base = await currentCut(workspace, workflow);
        timeline = candidateCut(base, proposal);
      } else {
        timeline = action.timeline;
      }
      if (!timeline) throw new Error("Save the current edit before generating delivery assets.");
      if (workflow?.stage === "create")
        throw new Error("Approve the creation before editing the timeline.");
      if (workflow && (timeline.id ?? "main") !== workflow.timelineId) {
        throw new Error("The active edit has changed. Reopen the saved version before editing.");
      }
      if (
        workflow &&
        action.type === "save" &&
        action.revisionId !== undefined &&
        action.revisionId !== workflow.revisionId
      ) {
        throw new Error("The creation revision changed before the edit could be saved.");
      }
      const { cutProject, cut, pinned } = await prepareTimelineCut(
        root,
        workspace,
        project,
        timeline,
      );
      if (action.type === "applyEditProposal" && workflow) {
        const view = await projectView(root, workspace, project, manifest);
        const id = NodeCrypto.randomUUID();
        const applied = { ...timeline, id };
        const oldFile = `timeline-${workflow.timelineId ?? "main"}.json`;
        if (!(await existingStat(NodePath.join(workspace, oldFile))))
          await writeMotionData(workspace, oldFile, await readTimeline(workspace, timelineName));
        await persistTimeline(workspace, applied);
        await writeManifest(workspace, { ...view, workflow: { ...workflow, timelineId: id } });
        await NodeFSP.unlink(NodePath.join(workspace, proposalFile)).catch(() => {});
        return { type: "editProposal", applied };
      }
      if (action.type === "save") {
        await persistTimeline(workspace, timeline);
        return { type: "saved" };
      }
      const projectHead = await projectView(root, workspace, project, manifest);
      const view = { ...projectHead, scenes: [...projectHead.scenes, ...pinned] };
      const settings = action.type === "startExport" ? action.settings : undefined;
      const title = settings ? validMotionExportTitle(settings.title) : undefined;
      if (settings && !title) throw new Error("Choose a valid name for the MP4 file.");
      const destination = settings
        ? settings.directory
          ? await checkedMotionExportDirectory(settings.directory)
          : await workspaceDirectory(NodePath.join(workspace, "exports"), true)
        : undefined;
      const output = await assembleMotionVideo(
        root,
        workspace,
        cutProject,
        view,
        cut,
        timeline,
        action.type === "preview",
        action.type === "preview" && action.bakeGrade === true,
        job && settings && { ...job, settings },
      );
      if (action.type === "preview") return { type: "preview", relativePath: output.relativePath };
      if (action.type === "generateDelivery") {
        const options = await savedVideoDelivery(workspace);
        return {
          type: "delivery",
          job: await startVideoDelivery({
            workspace,
            storageRoot: root,
            projectRoot: projectFolder,
            kind: "cut",
            relativePath: output.relativePath,
            project: projectHead,
            ...options,
            retry: true,
            ...(stateDir ? { stateDir } : {}),
          }),
        };
      }
      job?.signal.throwIfAborted();
      const quality = job
        ? await inspectMotionExportQuality(
            NodePath.join(root, output.relativePath),
            output.duration,
            job.signal,
          )
        : undefined;
      const saved = { ...timeline, lastExportPath: output.relativePath };
      await writeMotionData(workspace, `export-${digest(saved)}.json`, {
        workflow,
        timeline: saved,
        exportedAt: DateTime.formatIso(DateTime.nowUnsafe()),
        ...(settings && { settings }),
        ...(quality && { quality }),
      });
      await persistTimeline(workspace, saved);
      if (job && destination && title) {
        const file = await saveMotionExport(
          NodePath.join(root, output.relativePath),
          destination,
          title,
          job,
          { relativePath: output.relativePath, ...(quality && { quality }) },
        );
        return {
          type: "exported",
          relativePath: output.relativePath,
          ...file,
          ...(quality && { quality }),
        };
      }
      return { type: "exported", relativePath: output.relativePath };
    });
  if (action.type === "startExport") {
    if (!threadId) throw new Error("Open a saved Motion conversation first.");
    const job = await startMotionExport(
      projectPath,
      threadId,
      async (task) => {
        const result = await perform(task);
        if (result.type !== "exported" || !("filePath" in result))
          throw new Error("Video export did not produce a saved file.");
        const { type: _type, ...output } = result;
        return output;
      },
      {
        version: digest(action),
        target: NodePath.join(
          action.settings.directory ?? "exports",
          (validMotionExportTitle(action.settings.title) ?? "video") + ".mp4",
        ),
        ...(stateDir && { stateDir }),
      },
    );
    return { type: "exportJob", job };
  }
  return perform();
}

export async function readMotionNarration(
  { cwd, threadId, videoId, videoRevisionId }: MotionTimelineCommand,
  path: string,
  stateDir: string,
  signal: AbortSignal,
) {
  if (!threadId || (videoId === undefined) !== (videoRevisionId === undefined))
    throw new Error("Open a saved Motion video first.");
  const root = await NodeFSP.realpath(cwd);
  const target = videoId && videoRevisionId ? { videoId, videoRevisionId } : undefined;
  const scope = await requireMotionVideoWorkspace(root, threadId, target, stateDir);
  const { workspace, storageRoot } = await resolveMotionStorage(root, scope, false, stateDir);
  const file =
    workspace &&
    MOTION_AUDIO_ASSET_PATH.test(path) &&
    path.startsWith(renderPrefix(storageRoot, workspace)) &&
    (await motionMediaPath(root, threadId, path, stateDir));
  if (!file) throw new Error("The narration is unavailable in the selected video version.");
  const sampleRate = 16000;
  const maxSeconds = MOTION_MAX_FRAMES / MOTION_FPS;
  const { stdout } = await runFile(
    motionToolExecutable("ffmpeg"),
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-t",
      String(maxSeconds),
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "f32le",
      "pipe:1",
    ],
    {
      encoding: "buffer",
      maxBuffer: sampleRate * maxSeconds * 4,
      signal,
      timeout: 30_000,
      windowsHide: true,
    },
  );
  if (!stdout.length || stdout.length % 4 !== 0)
    throw new Error("The narration has no readable audio.");
  return new Float32Array(
    stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length),
  );
}

async function checkedMotionExportDirectory(directory: string) {
  if (!NodePath.isAbsolute(directory))
    throw new Error("Choose an absolute path for the export folder.");
  const path = await NodeFSP.realpath(directory);
  if (!(await NodeFSP.stat(path)).isDirectory())
    throw new Error("Choose a folder to save the export.");
  return path;
}
