import { msg } from "gt-react";
import { MOTION_MAX_FRAMES, MOTION_VIDEO_ASSET_PATH, MotionWorkflow } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { m } from "../../i18n/messages";

export const MOTION_MANIFEST_PATH = ".mewq-motion/motion.json";
const isMotionWorkflow = Schema.is(MotionWorkflow);

export interface MotionScene {
  readonly id: string;
  readonly title: string;
  readonly caption?: string;
  readonly seconds: number;
  readonly focusX: number;
  readonly relativePath: string | null;
  readonly thumbnailPath: string | null;
  readonly startFrame?: number;
  readonly origin?: { readonly sceneId: string; readonly inFrame: number };
}

export interface MotionManifest {
  readonly title: string;
  readonly scenes: ReadonlyArray<MotionScene>;
  readonly outputPath: string | null;
  readonly published: boolean;
  readonly orientation?: "landscape" | "portrait";
  readonly masterPath?: string;
  readonly masterFrames?: number;
  readonly workflow?: MotionWorkflow;
  readonly batch?: { readonly id: string; readonly candidates: readonly MotionScene[] };
  readonly cut?: readonly {
    readonly sceneId: string;
    readonly inSeconds: number;
    readonly outSeconds: number;
    readonly brightness?: number;
    readonly saturation?: number;
  }[];
}

export const FINISHED_VIDEO_PROMPT =
  "Create a complete code-animation video from my description and any attached local files. Use my selected tools and render an MP4 inside this project. Decide scene boundaries from the animation's story and actual timing. Read mewq_motion_project and use workflow.revisionId as expectedRevisionId when available. After rendering, call mewq_motion_publish with the project-relative MP4 path and ordered scene IDs, titles, and contiguous time ranges covering the entire video. If the tool is deferred, find it first. Report the results after the workbench publication completes.\n\nMy video brief:\n";

export function sceneRevisionPrompt(
  scene: MotionScene,
  published: boolean,
  seconds: number,
  instruction: string,
) {
  const target = `${JSON.stringify(scene.id)} (${JSON.stringify(scene.title)})`;
  const change = instruction.trim();
  const replacement =
    scene.relativePath && !change && seconds < scene.seconds
      ? `Use the current MP4 ${JSON.stringify(scene.relativePath)} as videoPath so it can be trimmed to the target duration.`
      : "Edit its original animation source and render only that scene as a new project-relative MP4.";
  const guard = scene.relativePath
    ? ` Set expectedRelativePath to ${JSON.stringify(scene.relativePath)}.`
    : "";
  const approach = published
    ? `${replacement} Call mewq_motion_replace with sceneId, videoPath, and seconds.${guard} Keep all other scenes and their current clips as they are. If the prior storyboard had a finished export, use mewq_motion_export to assemble the updated cut after replacing the clip.`
    : "Keep the storyboard title and other scene entries identical. Use mewq_motion_create to update the target scene, then use mewq_motion_render for that scene only.";
  return m(
    msg(
      "Read mewq_motion_project and modify only scene {target}. Target duration: {seconds} seconds. {approach}\n\nMy instructions for this scene:\n{instructions}",
    ),
    {
      target,
      seconds: String(seconds),
      approach: `Pass workflow.revisionId from the project as expectedRevisionId to each write tool when available. ${approach}`,
      instructions:
        change || m(msg("Adjust only the duration and preserve the current visual design.")),
    },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function renderPath(value: unknown): string | null {
  return typeof value === "string" && MOTION_VIDEO_ASSET_PATH.test(value) ? value : null;
}

export function parseMotionManifest(contents: string): MotionManifest | null {
  let document: unknown;
  try {
    document = JSON.parse(contents);
  } catch {
    return null;
  }
  if (
    !isRecord(document) ||
    typeof document.title !== "string" ||
    !Array.isArray(document.scenes)
  ) {
    return null;
  }

  const scenes: MotionScene[] = [];
  const ids = new Set<string>();
  for (const scene of document.scenes) {
    if (
      !isRecord(scene) ||
      typeof scene.id !== "string" ||
      !/^[\w-]+$/.test(scene.id) ||
      ids.has(scene.id) ||
      typeof scene.title !== "string" ||
      typeof scene.seconds !== "number" ||
      !Number.isFinite(scene.seconds) ||
      scene.seconds <= 0
    ) {
      return null;
    }
    ids.add(scene.id);
    const relativePath = scene.rendered === true ? renderPath(scene.relativePath) : null;
    const expectedThumbnail = relativePath?.replace(/\.mp4$/, ".jpg");
    const origin =
      isRecord(scene.origin) &&
      typeof scene.origin.sceneId === "string" &&
      /^[a-z0-9][a-z0-9-]{0,31}$/.test(scene.origin.sceneId) &&
      typeof scene.origin.inFrame === "number" &&
      Number.isInteger(scene.origin.inFrame) &&
      scene.origin.inFrame >= 0 &&
      scene.origin.inFrame < MOTION_MAX_FRAMES
        ? { sceneId: scene.origin.sceneId, inFrame: scene.origin.inFrame }
        : undefined;
    scenes.push({
      id: scene.id,
      title: scene.title,
      ...(typeof scene.caption === "string" ? { caption: scene.caption } : {}),
      seconds: scene.seconds,
      ...(origin && { origin }),
      ...(typeof scene.startFrame === "number" &&
      Number.isInteger(scene.startFrame) &&
      scene.startFrame >= 0
        ? { startFrame: scene.startFrame }
        : {}),
      focusX:
        typeof scene.focusX === "number" && Number.isFinite(scene.focusX)
          ? Math.min(100, Math.max(0, scene.focusX))
          : 50,
      relativePath,
      thumbnailPath:
        expectedThumbnail && scene.thumbnailPath === expectedThumbnail ? expectedThumbnail : null,
    });
  }

  const cut = Array.isArray(document.cut)
    ? (document.cut as unknown[]).flatMap((item) => {
        if (!isRecord(item)) return [];
        const scene = scenes.find(({ id }) => item.sceneId === id);
        if (
          !scene ||
          typeof item.inSeconds !== "number" ||
          typeof item.outSeconds !== "number" ||
          !Number.isFinite(item.inSeconds) ||
          !Number.isFinite(item.outSeconds) ||
          item.inSeconds < 0 ||
          item.outSeconds <= item.inSeconds ||
          item.outSeconds - scene.seconds > 0.034
        )
          return [];
        return [
          {
            sceneId: scene.id,
            inSeconds: item.inSeconds,
            outSeconds: item.outSeconds,
            ...(typeof item.brightness === "number" ? { brightness: item.brightness } : {}),
            ...(typeof item.saturation === "number" ? { saturation: item.saturation } : {}),
          },
        ];
      })
    : [];
  const masterPath = renderPath(document.masterPath);
  const batch =
    isRecord(document.batch) &&
    typeof document.batch.id === "string" &&
    /^[a-z0-9-]{1,64}$/.test(document.batch.id)
      ? parseMotionManifest(
          JSON.stringify({ title: document.title, scenes: document.batch.candidates }),
        )?.scenes.filter(
          (candidate) => scenes.some(({ id }) => id === candidate.id) && candidate.relativePath,
        )
      : undefined;
  const workflow = isMotionWorkflow(document.workflow) ? document.workflow : undefined;
  return {
    title: document.title,
    scenes,
    outputPath: renderPath(document.outputPath),
    published: document.source === "published",
    ...(workflow ? { workflow } : {}),
    ...(document.orientation === "portrait" || document.orientation === "landscape"
      ? { orientation: document.orientation }
      : {}),
    ...(masterPath &&
    typeof document.masterFrames === "number" &&
    Number.isInteger(document.masterFrames) &&
    document.masterFrames > 0
      ? { masterPath, masterFrames: document.masterFrames }
      : {}),
    ...(batch && isRecord(document.batch) && typeof document.batch.id === "string"
      ? { batch: { id: document.batch.id, candidates: batch } }
      : {}),
    ...(cut.length > 0 ? { cut } : {}),
  };
}
