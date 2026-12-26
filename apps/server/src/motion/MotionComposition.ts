import {
  HARBOR_LETTERS_KIT_ID,
  TEMPLATE_TO_STYLE_KIT_ID,
  type MotionEpisodeScene,
  type MotionEpisodeSpec,
  type MotionStyleKitArchetypeId,
} from "@t3tools/contracts";
import type { MotionTemplateRenderSelection } from "@t3tools/shared/motionTemplates";
import { compileMotionStyleKitEpisode } from "./MotionStyleKitCompiler.ts";
import { getBuiltinStyleKit } from "./MotionStyleKits.ts";
import { MOTION_HYPERFRAMES_VERSION } from "./MotionToolchain.ts";

export interface MotionSceneInput {
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly seconds: number;
  readonly accent?: string;
  readonly focusX?: number;
  readonly template?: MotionTemplateRenderSelection;
}

export const renderFramesPerSecond = 30;
export const motionRuntimeVersion = `hyperframes-${MOTION_HYPERFRAMES_VERSION}`;

function safeSceneSlug(id: string): string {
  const cleaned = id
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : `s-${cleaned || "scene"}`;
  return prefixed.slice(0, 48);
}

function chooseArchetypeForLegacyScene(
  kitId: string,
  sceneId: string,
  available: ReadonlySet<MotionStyleKitArchetypeId>,
): MotionStyleKitArchetypeId {
  const lower = sceneId.toLowerCase();
  if ((lower.includes("postcard") || lower.includes("return")) && available.has("postcard-closing")) {
    return "postcard-closing";
  }
  if (
    (lower.includes("legacy") ||
      lower.includes("aftermath") ||
      lower.includes("ending") ||
      lower.includes("quote")) &&
    available.has("quote-closing")
  ) {
    return "quote-closing";
  }
  if (
    (lower.includes("route") || lower.includes("landmark") || lower.includes("map")) &&
    available.has("tactical-route")
  ) {
    return "tactical-route";
  }
  if (
    (lower.includes("mechanism") || lower.includes("diagram") || lower.includes("how")) &&
    available.has("diagram-steps")
  ) {
    return "diagram-steps";
  }
  if (
    (lower.includes("timeline") || lower.includes("turning") || lower.includes("before")) &&
    kitId === "historical-timeline" &&
    available.has("timeline-chronicle")
  ) {
    return "timeline-chronicle";
  }
  return "hero-monolith";
}

function clipForSchema(value: string, max: number, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return Array.from(trimmed).slice(0, max).join("");
}

/**
 * Compiles a single-scene HTML composition backed by the real L1/L2 Style Kit engine
 * (replacing the legacy 3-ring CSS placeholder while keeping mewq_motion_create/render compatible).
 */
export function compositionHtml(projectTitle: string, scene: MotionSceneInput): string {
  const duration = Math.max(
    0.5,
    Math.round(scene.seconds * renderFramesPerSecond) / renderFramesPerSecond,
  );
  const kitId =
    (scene.template?.id ? TEMPLATE_TO_STYLE_KIT_ID[scene.template.id] : undefined) ??
    HARBOR_LETTERS_KIT_ID;
  const kit = getBuiltinStyleKit(kitId) ?? getBuiltinStyleKit(HARBOR_LETTERS_KIT_ID)!;
  const available = new Set(kit.archetypes.map((item) => item.id));
  const archetype = chooseArchetypeForLegacyScene(kit.id, scene.id, available);
  const ratio = scene.template?.aspectRatio === "9:16" ? "9:16" : "16:9";
  const safeTitle = clipForSchema(scene.title, 76, "Untitled");
  const hasCaption = scene.caption.trim().length > 0;
  const safeSubtitle = clipForSchema(scene.caption, 176, safeTitle);
  const safeKicker = clipForSchema(projectTitle, 46, kit.name);
  const safeProjectTitle = clipForSchema(projectTitle, 96, safeTitle);

  const sceneSpec: MotionEpisodeScene = {
    id: safeSceneSlug(scene.id),
    archetype,
    kicker: safeKicker,
    title: safeTitle,
    subtitle: safeSubtitle,
    startSeconds: 0,
    endSeconds: duration,
    fxMode: kit.fxModes[0] ?? "none",
    transitionIn: "monolith",
    beatIntensity: 0.4,
    ...(archetype === "tactical-route"
      ? {
          routePoints: [
            { label: safeKicker.slice(0, 18), x: 0.16, y: 0.66 },
            { label: safeTitle.slice(0, 18), x: 0.52, y: 0.38 },
            { label: safeSubtitle.slice(0, 18), x: 0.84, y: 0.54 },
          ],
        }
      : {}),
    ...(archetype === "timeline-chronicle"
      ? {
          timelineEvents: [
            { year: "01", title: safeKicker.slice(0, 24) },
            { year: "02", title: safeTitle.slice(0, 24), detail: safeSubtitle.slice(0, 48) },
          ],
        }
      : {}),
    ...(archetype === "diagram-steps"
      ? {
          diagramSteps: [
            { step: "01", title: safeKicker.slice(0, 22) },
            { step: "02", title: safeTitle.slice(0, 22), detail: safeSubtitle.slice(0, 48) },
          ],
        }
      : {}),
    ...(archetype === "postcard-closing"
      ? {
          postcard: {
            location: safeKicker.slice(0, 36),
            signOff: safeTitle.slice(0, 48),
          },
        }
      : {}),
  };

  const episode: MotionEpisodeSpec = {
    kitId: kit.id,
    kitVersion: kit.version,
    title: safeProjectTitle,
    subject: safeProjectTitle,
    ratio,
    ...(scene.accent ? { accent: scene.accent } : {}),
    soundtrackMode: "silent-preview",
    scenes: [sceneSpec],
  };

  const compiled = compileMotionStyleKitEpisode({
    kit,
    episode,
    standaloneInline: true,
    hideSubtitles: !hasCaption,
  });

  return compiled.html;
}
