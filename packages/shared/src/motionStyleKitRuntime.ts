import type {
  MotionEpisodeSpec,
  MotionStyleKitManifest,
  MotionStyleQaIssue,
} from "@t3tools/contracts";
import { MOTION_FPS } from "@t3tools/contracts";
import { alignMotionBeatToFrame } from "./motionBeats.ts";
import { motionCaptionReadingHint } from "./motionCaptions.ts";

export function motionDisplayUnits(text: string): number {
  let units = 0;
  for (const char of text) {
    if (/[\s\p{M}]/u.test(char)) continue;
    units += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char)
      ? 2
      : 1;
  }
  return units;
}

export function wrapMotionLines(text: string, maxUnitsPerLine: number, maxLines = 3): string[] {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const lines: string[] = [];
  let current = "";
  let currentUnits = 0;
  for (const char of clean) {
    const charUnits =
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char) ? 2 : 1;
    if (current && currentUnits + charUnits > maxUnitsPerLine) {
      lines.push(current.trim());
      if (lines.length >= maxLines) return lines;
      current = char === " " ? "" : char;
      currentUnits = char === " " ? 0 : charUnits;
    } else {
      current += char;
      currentUnits += charUnits;
    }
  }
  if (current.trim() && lines.length < maxLines) lines.push(current.trim());
  return lines;
}

const FORBIDDEN_CUSTOM_SLOT_PATTERNS: ReadonlyArray<{
  readonly code: string;
  readonly pattern: RegExp;
  readonly reason: string;
}> = [
  {
    code: "custom-slot-script",
    pattern: /<\s*script\b/i,
    reason: "Inline <script> elements are forbidden in L2 custom slots.",
  },
  {
    code: "custom-slot-handler",
    pattern: /\bon[a-z]+\s*=/i,
    reason: "Inline event handlers (on*=) are forbidden in L2 custom slots.",
  },
  {
    code: "custom-slot-embedded",
    pattern: /<\s*(?:iframe|object|embed|foreignobject|link|meta|base)\b/i,
    reason: "Embedded frames, foreignObject, and document tags are forbidden in L2 custom slots.",
  },
  {
    code: "custom-slot-external-url",
    pattern: /(?:https?:|javascript:|vbscript:|data\s*:\s*text\/html|file:)/i,
    reason: "External or executable URLs are forbidden in deterministic offline L2 custom slots.",
  },
  {
    code: "custom-slot-nondeterministic",
    pattern: /\b(?:Math\.random|eval\s*\(|Function\s*\()\b/,
    reason: "Non-deterministic or dynamic code tokens are forbidden in L2 custom slots.",
  },
];

export function validateCustomSlotSvg(
  svg: string,
): { readonly ok: true } | { readonly ok: false; readonly code: string; readonly reason: string } {
  const trimmed = svg.trim();
  if (!/^<svg\b[\s\S]*<\/svg>$/i.test(trimmed)) {
    return {
      ok: false,
      code: "custom-slot-not-svg",
      reason: "L2 customSlot.svg must be a self-contained <svg>...</svg> graphic.",
    };
  }
  const withoutStandardXmlns = trimmed
    .replace(/\bxmlns\s*=\s*(["'])http:\/\/www\.w3\.org\/2000\/svg\1/gi, "")
    .replace(/\bxmlns:xlink\s*=\s*(["'])http:\/\/www\.w3\.org\/1999\/xlink\1/gi, "");
  for (const rule of FORBIDDEN_CUSTOM_SLOT_PATTERNS) {
    if (rule.pattern.test(withoutStandardXmlns)) {
      return { ok: false, code: rule.code, reason: rule.reason };
    }
  }
  return { ok: true };
}

export function validateMotionEpisodeStatic(
  episode: MotionEpisodeSpec,
  kit: MotionStyleKitManifest,
): MotionStyleQaIssue[] {
  const issues: MotionStyleQaIssue[] = [];
  if (episode.kitId !== kit.id || episode.kitVersion !== kit.version) {
    issues.push({
      gate: 1,
      severity: "block",
      code: "kit-mismatch",
      message: `Episode targets ${episode.kitId}@v${episode.kitVersion}, expected ${kit.id}@v${kit.version}.`,
      fixHint: `Set kitId="${kit.id}" and kitVersion=${kit.version}.`,
    });
  }
  if (!kit.ratios.includes(episode.ratio)) {
    issues.push({
      gate: 1,
      severity: "block",
      code: "unsupported-ratio",
      message: `Ratio ${episode.ratio} is not supported by ${kit.id}@v${kit.version}.`,
      fixHint: `Use one of: ${kit.ratios.join(", ")}.`,
    });
  }
  if (episode.companionRatio !== undefined) {
    if (!kit.ratios.includes(episode.companionRatio)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "unsupported-companion-ratio",
        message: `Companion ratio ${episode.companionRatio} is not supported by ${kit.id}@v${kit.version}.`,
        fixHint: `Choose companionRatio from: ${kit.ratios.join(", ")}.`,
      });
    } else if (episode.companionRatio === episode.ratio) {
      issues.push({
        gate: 1,
        severity: "warn",
        code: "duplicate-companion-ratio",
        message: `Companion ratio matches primary ratio (${episode.ratio}).`,
        fixHint: "Omit companionRatio or pick the opposite aspect ratio for dual-ratio rendering.",
      });
    }
  }

  const archetypeById = new Map(kit.archetypes.map((item) => [item.id, item]));
  const paletteIds = new Set(kit.palettes.map((item) => item.id));
  const seenIds = new Set<string>();
  const allowsCustomSlots = kit.freedom === "L2" || kit.allowCustomSlot === true;
  let expectedStart = 0;

  for (const scene of episode.scenes) {
    if (seenIds.has(scene.id)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "duplicate-scene-id",
        sceneId: scene.id,
        message: `Duplicate scene id "${scene.id}".`,
        fixHint: "Give every scene a unique slug id.",
      });
    }
    seenIds.add(scene.id);

    const start = alignMotionBeatToFrame(scene.startSeconds, MOTION_FPS);
    const end = alignMotionBeatToFrame(scene.endSeconds, MOTION_FPS);
    if (Math.abs(start - expectedStart) > 1 / MOTION_FPS + 0.0005) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "non-contiguous-timeline",
        sceneId: scene.id,
        timeSeconds: start,
        message: `Scene "${scene.id}" starts at ${start}s, expected ${expectedStart}s.`,
        fixHint: `Set startSeconds to ${expectedStart} so scenes cover the timeline continuously.`,
      });
    }
    if (end - start < 0.5) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "scene-too-short",
        sceneId: scene.id,
        timeSeconds: start,
        message: `Scene "${scene.id}" duration (${(end - start).toFixed(2)}s) is under 0.5s.`,
        fixHint: "Extend the scene to at least 0.5 seconds.",
      });
    }
    expectedStart = end;

    const archetype = archetypeById.get(scene.archetype);
    if (!archetype) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "unknown-archetype",
        sceneId: scene.id,
        message: `Archetype "${scene.archetype}" is not declared in ${kit.id}@v${kit.version}.`,
        fixHint: `Pick one of: ${kit.archetypes.map((item) => item.id).join(", ")}.`,
      });
      continue;
    }
    if (scene.palette && !paletteIds.has(scene.palette)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "unknown-palette",
        sceneId: scene.id,
        message: `Palette "${scene.palette}" is not in ${kit.id}@v${kit.version}.`,
        fixHint: `Pick one of: ${[...paletteIds].join(", ")}.`,
      });
    }
    if (scene.title.length > archetype.maxTitleChars) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "title-too-long",
        sceneId: scene.id,
        selector: `#scene-${scene.id} .headline h1`,
        message: `Title length ${scene.title.length} exceeds ${archetype.maxTitleChars} for ${archetype.id}.`,
        fixHint: `Shorten title to <= ${archetype.maxTitleChars} characters.`,
      });
    }
    if (scene.subtitle.length > archetype.maxSubtitleChars) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "subtitle-too-long",
        sceneId: scene.id,
        selector: `#scene-${scene.id} .subtitles p`,
        message: `Subtitle length ${scene.subtitle.length} exceeds ${archetype.maxSubtitleChars} for ${archetype.id}.`,
        fixHint: `Shorten subtitle to <= ${archetype.maxSubtitleChars} characters.`,
      });
    }
    const hint = motionCaptionReadingHint({
      text: scene.subtitle,
      startMs: Math.round(start * 1000),
      endMs: Math.round(end * 1000),
    });
    if (hint === "brief") {
      issues.push({
        gate: 1,
        severity: "warn",
        code: "subtitle-brief",
        sceneId: scene.id,
        timeSeconds: start,
        selector: `#scene-${scene.id} .subtitles p`,
        message: `Scene "${scene.id}" subtitle stays on screen for under 0.8s.`,
        fixHint: "Give the scene at least 0.8s or combine with an adjacent shot.",
      });
    } else if (hint === "dense") {
      issues.push({
        gate: 1,
        severity: "warn",
        code: "subtitle-dense",
        sceneId: scene.id,
        timeSeconds: start,
        selector: `#scene-${scene.id} .subtitles p`,
        message: `Scene "${scene.id}" subtitle exceeds comfortable reading speed (~10 CJK/s).`,
        fixHint: "Trim subtitle wording or increase scene duration.",
      });
    }
    if (archetype.id === "odds-versus-card" && !scene.stat) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "missing-stat",
        sceneId: scene.id,
        message: `Archetype "odds-versus-card" requires a stat comparison block.`,
        fixHint: "Provide stat { leftLabel, leftValue, rightLabel, rightValue }.",
      });
    }
    if (archetype.id === "tactical-route" && (!scene.routePoints || scene.routePoints.length < 2)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "missing-route-points",
        sceneId: scene.id,
        message: `Archetype "tactical-route" requires at least 2 routePoints.`,
        fixHint: "Provide 2 to 6 normalized routePoints [{ label, x, y, year }].",
      });
    }
    if (
      archetype.id === "timeline-chronicle" &&
      (!scene.timelineEvents || scene.timelineEvents.length < 2)
    ) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "missing-timeline-events",
        sceneId: scene.id,
        message: `Archetype "timeline-chronicle" requires at least 2 timelineEvents.`,
        fixHint: "Provide 2 to 6 ordered timelineEvents [{ year, title, detail? }].",
      });
    }
    if (
      archetype.id === "diagram-steps" &&
      (!scene.diagramSteps || scene.diagramSteps.length < 2)
    ) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "missing-diagram-steps",
        sceneId: scene.id,
        message: `Archetype "diagram-steps" requires at least 2 diagramSteps.`,
        fixHint: "Provide 2 to 5 mechanism diagramSteps [{ step, title, detail?, metric? }].",
      });
    }
    if (scene.customSlot) {
      if (!allowsCustomSlots) {
        issues.push({
          gate: 1,
          severity: "block",
          code: "custom-slot-disallowed",
          sceneId: scene.id,
          selector: `#scene-${scene.id} .custom-slot-stage`,
          message: `Style kit "${kit.id}@v${kit.version}" does not allow L2 custom slots.`,
          fixHint: "Remove customSlot or select an L2-enabled Style Kit.",
        });
      } else {
        const check = validateCustomSlotSvg(scene.customSlot.svg);
        if (!check.ok) {
          issues.push({
            gate: 1,
            severity: "block",
            code: check.code,
            sceneId: scene.id,
            selector: `#scene-${scene.id} .custom-slot-stage`,
            message: check.reason,
            fixHint:
              "Provide a clean static/CSS-variable inline <svg>...</svg> with no scripts, handlers, or external URLs.",
          });
        }
      }
    }
  }
  return issues;
}
