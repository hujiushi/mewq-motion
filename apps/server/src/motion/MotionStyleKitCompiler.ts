// @effect-diagnostics nodeBuiltinImport:off -- Compiler computes deterministic relative font URLs from local file extensions.
import * as NodePath from "node:path";
import {
  MOTION_FPS,
  MotionEpisodeSpec,
  type MotionCoverRatio,
  type MotionEpisodeFocalBox,
  type MotionEpisodePlate,
  type MotionEpisodeScene,
  type MotionStyleKitManifest,
  type MotionStyleKitPaletteId,
  type MotionStyleKitVisualTheme,
} from "@t3tools/contracts";
import { alignMotionBeatToFrame } from "@t3tools/shared/motionBeats";
import {
  motionDisplayUnits,
  validateCustomSlotSvg,
  wrapMotionLines,
} from "@t3tools/shared/motionStyleKitRuntime";
import * as Schema from "effect/Schema";
import type { MotionFontFiles } from "./MotionToolchain.ts";

const decodeEpisode = Schema.decodeUnknownSync(MotionEpisodeSpec, {
  onExcessProperty: "error",
});

interface CompileMotionStyleKitInput {
  readonly kit: MotionStyleKitManifest;
  readonly episode: unknown;
  readonly beats?: {
    readonly durationSeconds: number;
    readonly hits: readonly number[];
    readonly soft: readonly number[];
  };
  readonly fonts?: MotionFontFiles;
  readonly plateAssetMap?: Readonly<Record<string, string>>;
  readonly standaloneInline?: boolean;
  readonly hideSubtitles?: boolean;
}

interface CompiledMotionFontAsset {
  readonly role: "display" | "body" | "mono";
  readonly sourcePath: string;
  readonly fileName: string;
  readonly relativeUrl: string;
  readonly family: string;
  readonly format: string;
}

interface CompiledMotionStyleKitEpisode {
  readonly html: string;
  readonly css: string;
  readonly script: string;
  readonly durationSeconds: number;
  readonly width: number;
  readonly height: number;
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
  readonly episodeJson: string;
  readonly copiedFonts: ReadonlyArray<CompiledMotionFontAsset>;
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function isLightHex(hex: string): boolean {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
}

function renderHighlightedLine(
  line: string,
  highlightTerms: readonly string[] | undefined,
): string {
  const terms = [...new Set((highlightTerms ?? []).map((t) => t.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  if (terms.length === 0) return escapeHtml(line);
  const pattern = new RegExp(
    terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "g",
  );
  let cursor = 0;
  let result = "";
  for (const match of line.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) result += escapeHtml(line.slice(cursor, start));
    result += `<mark>${escapeHtml(match[0])}</mark>`;
    cursor = start + match[0].length;
  }
  if (cursor < line.length) result += escapeHtml(line.slice(cursor));
  return result;
}

function renderWrappedHtml(
  text: string,
  maxUnitsPerLine: number,
  maxLines: number,
  highlightTerms?: readonly string[],
): { readonly html: string; readonly lines: readonly string[] } {
  const lines = wrapMotionLines(text, maxUnitsPerLine, maxLines);
  const html = lines.map((line) => renderHighlightedLine(line, highlightTerms)).join("<br>");
  return { html, lines };
}

function computeFittedFontSize(
  lines: readonly string[],
  containerWidthPx: number,
  minPx: number,
  maxPx: number,
): number {
  const maxUnits = Math.max(2, ...lines.map((line) => motionDisplayUnits(line)));
  const fitted = Math.floor((containerWidthPx * 0.86) / ((maxUnits / 2) * 1.14));
  return Math.max(minPx, Math.min(maxPx, fitted));
}

function fontFormat(filePath: string): { readonly format: string; readonly webSafe: boolean } {
  const ext = NodePath.extname(filePath).toLowerCase();
  if (ext === ".woff2") return { format: "woff2", webSafe: true };
  if (ext === ".ttf") return { format: "truetype", webSafe: true };
  if (ext === ".otf") return { format: "opentype", webSafe: true };
  return { format: "truetype", webSafe: false };
}

function buildFontAssets(fonts: MotionFontFiles | undefined): {
  readonly copiedFonts: CompiledMotionFontAsset[];
  readonly fontFaceCss: string;
} {
  if (!fonts) return { copiedFonts: [], fontFaceCss: "" };
  const roles = [
    { role: "display" as const, family: "MewQ Display", sourcePath: fonts.display },
    { role: "body" as const, family: "MewQ Body", sourcePath: fonts.body },
    { role: "mono" as const, family: "MewQ Mono", sourcePath: fonts.mono },
  ];
  const copiedFonts: CompiledMotionFontAsset[] = [];
  const rules: string[] = [];
  for (const item of roles) {
    if (!item.sourcePath) continue;
    const ext = NodePath.extname(item.sourcePath).toLowerCase() || ".ttf";
    const { format, webSafe } = fontFormat(item.sourcePath);
    const fileName = `${item.role}${ext}`;
    const relativeUrl = `./fonts/${fileName}`;
    // Chromium OTS rejects .ttc collections in @font-face; host collections stay in the CSS stack.
    if (webSafe) {
      copiedFonts.push({
        role: item.role,
        sourcePath: item.sourcePath,
        fileName,
        relativeUrl,
        family: item.family,
        format,
      });
      rules.push(
        `@font-face {\n  font-family: "${item.family}";\n  src: url("${relativeUrl}") format("${format}");\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: block;\n}`,
      );
    }
  }
  return { copiedFonts, fontFaceCss: rules.join("\n") };
}

interface PlateWindow {
  readonly index: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly plate: MotionEpisodePlate;
}

function schedulePlateWindows(
  scene: MotionEpisodeScene,
  startSeconds: number,
  endSeconds: number,
  strongHits: readonly number[],
): PlateWindow[] {
  const plates = scene.plates ?? [];
  if (plates.length === 0) return [];
  if (plates.length === 1) {
    return [{ index: 0, startSeconds, endSeconds, plate: plates[0]! }];
  }
  const duration = endSeconds - startSeconds;
  const minSlice = Math.min(0.6, duration / (plates.length * 1.6));
  const cuts: number[] = [startSeconds];
  const interiorBeats = strongHits.filter(
    (cue) => cue >= startSeconds + minSlice && cue <= endSeconds - minSlice,
  );
  for (let i = 1; i < plates.length; i++) {
    const target = startSeconds + (duration * i) / plates.length;
    const prev = cuts[i - 1]!;
    const maxAllowed = endSeconds - minSlice * (plates.length - i);
    let chosen: number | undefined;
    let bestDist = Infinity;
    for (const cue of interiorBeats) {
      if (cue < prev + minSlice || cue > maxAllowed) continue;
      const dist = Math.abs(cue - target);
      if (dist < bestDist) {
        bestDist = dist;
        chosen = cue;
      }
    }
    const explicitBeatRef = plates[i]?.beatRef;
    if (explicitBeatRef !== undefined) {
      const refCue = strongHits[explicitBeatRef];
      if (refCue !== undefined && refCue >= prev + minSlice && refCue <= maxAllowed) {
        chosen = refCue;
      }
    }
    cuts.push(alignMotionBeatToFrame(chosen ?? target, MOTION_FPS));
  }
  cuts.push(endSeconds);
  return plates.map((plate, index) => ({
    index,
    startSeconds: cuts[index]!,
    endSeconds: cuts[index + 1]!,
    plate,
  }));
}

interface FocalPlacement {
  readonly align: "left" | "right" | "top" | "bottom" | "center";
  readonly maxWidthPct: number;
}

function resolveHeadlinePlacement(
  plate: MotionEpisodePlate | undefined,
  portrait: boolean,
): FocalPlacement {
  const box = plate?.focalBox;
  if (!box) {
    return portrait ? { align: "center", maxWidthPct: 96 } : { align: "left", maxWidthPct: 62 };
  }
  const fx0 = box.x;
  const fx1 = box.x + box.width;
  const fy0 = box.y;
  const fy1 = box.y + box.height;
  if (portrait) {
    if (fy1 <= 0.52) return { align: "bottom", maxWidthPct: 94 };
    if (fy0 >= 0.42) return { align: "top", maxWidthPct: 94 };
    return { align: "bottom", maxWidthPct: 94 };
  }
  if (fx0 >= 0.48) {
    const available = Math.max(30, Math.min(54, Math.floor((fx0 - 0.08) * 100)));
    return { align: "left", maxWidthPct: available };
  }
  if (fx1 <= 0.52) {
    const available = Math.max(30, Math.min(54, Math.floor((0.92 - fx1) * 100)));
    return { align: "right", maxWidthPct: available };
  }
  if (fy0 >= 0.36) return { align: "top", maxWidthPct: 86 };
  return { align: "bottom", maxWidthPct: 86 };
}

function renderPlateElements(
  windows: readonly PlateWindow[],
  plateAssetMap: Readonly<Record<string, string>> | undefined,
): string {
  if (windows.length === 0) return "";
  return windows
    .map(({ index, startSeconds, endSeconds, plate }) => {
      const src = plateAssetMap?.[plate.imagePath] ?? plate.imagePath;
      const box = plate.focalBox;
      const objectPosition = box
        ? `${((box.x + box.width / 2) * 100).toFixed(1)}% ${((box.y + box.height / 2) * 100).toFixed(1)}%`
        : "50% 42%";
      const focalAttr = box ? ` data-focal-box="${box.x},${box.y},${box.width},${box.height}"` : "";
      const labelAttr = plate.label ? ` data-plate-label="${escapeHtml(plate.label)}"` : "";
      return `          <div class="plate-item${index === 0 ? " is-active" : ""}" data-plate-index="${index}" data-plate-start="${startSeconds}" data-plate-end="${endSeconds}"${focalAttr}${labelAttr}>
            <img src="${escapeHtml(src)}" alt="${escapeHtml(plate.label ?? "Historical engraving plate")}" style="object-position: ${objectPosition};">
          </div>`;
    })
    .join("\n");
}

function renderRouteSvg(scene: MotionEpisodeScene): {
  readonly html: string;
  readonly totalLength: number;
} {
  const points = scene.routePoints ?? [];
  const mapped = points.map((point) => ({
    ...point,
    sx: Math.round(90 + point.x * 820),
    sy: Math.round(76 + point.y * 320),
  }));
  let totalLength = 0;
  for (let i = 1; i < mapped.length; i++) {
    const dx = mapped[i]!.sx - mapped[i - 1]!.sx;
    const dy = mapped[i]!.sy - mapped[i - 1]!.sy;
    totalLength += Math.hypot(dx, dy);
  }
  totalLength = Math.max(1, Math.round(totalLength));
  const pathData = mapped
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.sx} ${point.sy}`)
    .join(" ");
  const gridLines = [120, 220, 320, 420]
    .map((y) => `<line x1="36" y1="${y}" x2="964" y2="${y}" class="route-grid-line" />`)
    .concat(
      [160, 330, 500, 670, 840].map(
        (x) => `<line x1="${x}" y1="36" x2="${x}" y2="444" class="route-grid-line" />`,
      ),
    )
    .join("\n              ");
  const nodes = mapped
    .map((point, index) => {
      const threshold = mapped.length <= 1 ? 0 : Number((index / (mapped.length - 1)).toFixed(3));
      const labelAbove = point.sy > 210;
      const labelY = labelAbove ? point.sy - 26 : point.sy + 38;
      const yearY = labelAbove ? point.sy - 54 : point.sy + 66;
      const anchor = point.sx < 180 ? "start" : point.sx > 820 ? "end" : "middle";
      return `              <g class="route-node" data-threshold="${threshold}" transform="translate(0,0)">
                <circle class="route-node-ring" cx="${point.sx}" cy="${point.sy}" r="18" />
                <circle class="route-node-dot" cx="${point.sx}" cy="${point.sy}" r="7" />
                <text class="route-node-label" x="${point.sx}" y="${labelY}" text-anchor="${anchor}">${escapeHtml(point.label)}</text>
                ${point.year ? `<text class="route-node-year" x="${point.sx}" y="${yearY}" text-anchor="${anchor}">${escapeHtml(point.year)}</text>` : ""}
              </g>`;
    })
    .join("\n");
  const html = `          <div class="route-stage">
            <svg class="route-svg" viewBox="0 0 1000 480" role="img" aria-label="${escapeHtml(scene.title)}">
              <rect x="24" y="24" width="952" height="432" rx="8" class="route-frame" />
              ${gridLines}
              <path class="route-path-base" d="${pathData}" />
              <path class="route-path-glow" d="${pathData}" stroke-dasharray="${totalLength}" stroke-dashoffset="${totalLength}" data-total-length="${totalLength}" />
              <path class="route-path-main" d="${pathData}" stroke-dasharray="${totalLength}" stroke-dashoffset="${totalLength}" data-total-length="${totalLength}" />
${nodes}
            </svg>
          </div>`;
  return { html, totalLength };
}

function renderTimelineChronicle(scene: MotionEpisodeScene): string {
  const events = scene.timelineEvents ?? [];
  const cards = events
    .map((event, index) => {
      const threshold = events.length <= 1 ? 0 : Number((index / (events.length - 1)).toFixed(3));
      return `              <article class="timeline-card" data-threshold="${threshold}">
                <span class="timeline-dot" aria-hidden="true"></span>
                <span class="timeline-year">${escapeHtml(event.year)}</span>
                <strong class="timeline-title">${escapeHtml(event.title)}</strong>
                ${event.detail ? `<p class="timeline-detail">${escapeHtml(event.detail)}</p>` : ""}
              </article>`;
    })
    .join("\n");
  return `          <div class="timeline-stage">
            <div class="timeline-spine" aria-hidden="true">
              <div class="timeline-spine-fill"></div>
            </div>
            <div class="timeline-grid" style="--timeline-cols: ${Math.min(4, Math.max(2, events.length))};">
${cards}
            </div>
          </div>`;
}

function renderDiagramSteps(scene: MotionEpisodeScene): string {
  const steps = scene.diagramSteps ?? [];
  const items = steps
    .map((item, index) => {
      const threshold = steps.length <= 1 ? 0 : Number((index / (steps.length - 1)).toFixed(3));
      const arrow =
        index < steps.length - 1
          ? `\n              <div class="diagram-connector" data-threshold="${threshold}" aria-hidden="true">→</div>`
          : "";
      return `              <article class="diagram-step" data-threshold="${threshold}">
                <div class="diagram-step-head">
                  <span class="diagram-badge">${escapeHtml(item.step)}</span>
                  ${item.metric ? `<span class="diagram-metric">${escapeHtml(item.metric)}</span>` : ""}
                </div>
                <strong class="diagram-step-title">${escapeHtml(item.title)}</strong>
                ${item.detail ? `<p class="diagram-step-detail">${escapeHtml(item.detail)}</p>` : ""}
              </article>${arrow}`;
    })
    .join("\n");
  return `          <div class="diagram-stage">
            <div class="diagram-flow">
${items}
            </div>
          </div>`;
}

function renderCustomSlotBlock(scene: MotionEpisodeScene): string {
  const slot = scene.customSlot;
  if (!slot) return "";
  const check = validateCustomSlotSvg(slot.svg);
  if (!check.ok) return "";
  const placement = slot.placement ?? "center";
  return `          <div class="custom-slot-stage placement-${placement}" data-custom-slot="true">
            <div class="custom-slot-canvas">${slot.svg.trim()}</div>
            ${slot.caption ? `<div class="custom-slot-caption">${escapeHtml(slot.caption)}</div>` : ""}
          </div>`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 19420419;
}

export function compileMotionStyleKitEpisode(
  input: CompileMotionStyleKitInput,
): CompiledMotionStyleKitEpisode {
  const episode = decodeEpisode(input.episode);
  const { kit, beats, fonts, plateAssetMap, standaloneInline, hideSubtitles } = input;
  const visualTheme: MotionStyleKitVisualTheme = kit.visualTheme ?? "dark-engraving";
  const paletteById = new Map(kit.palettes.map((palette) => [palette.id, palette]));
  const portrait = episode.ratio === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const safeZone = kit.safeZones[episode.ratio];
  const usableWidth = width - safeZone.left - safeZone.right;
  const subtitleReserve = portrait ? 210 : 170;
  const bleedX = Math.round(width * 0.07);
  const bleedY = Math.round(height * 0.07);

  const alignedHits = [
    ...new Set((beats?.hits ?? []).map((cue) => alignMotionBeatToFrame(cue, MOTION_FPS))),
  ].sort((a, b) => a - b);
  const alignedSoft = [
    ...new Set((beats?.soft ?? []).map((cue) => alignMotionBeatToFrame(cue, MOTION_FPS))),
  ]
    .filter((cue) => !alignedHits.includes(cue))
    .sort((a, b) => a - b);

  const normalizedScenes = episode.scenes.map((scene) => {
    const startSeconds = alignMotionBeatToFrame(scene.startSeconds, MOTION_FPS);
    const endSeconds = alignMotionBeatToFrame(scene.endSeconds, MOTION_FPS);
    return { scene, startSeconds, endSeconds, duration: Math.max(0.5, endSeconds - startSeconds) };
  });
  const durationSeconds = alignMotionBeatToFrame(
    normalizedScenes.at(-1)?.endSeconds ?? 0,
    MOTION_FPS,
  );
  const { copiedFonts, fontFaceCss } = buildFontAssets(fonts);

  const paletteRules = kit.palettes
    .map(
      (palette) =>
        `[data-palette="${palette.id}"] {\n  --bg: ${palette.background};\n  --surface: ${palette.surface};\n  --fg: ${palette.foreground};\n  --accent: ${palette.accent};\n  --scrim: ${palette.scrim};\n  --muted: ${palette.muted};\n}`,
    )
    .join("\n");

  const defaultPalette: MotionStyleKitPaletteId = kit.palettes[0]?.id ?? "obsidian-gold";
  const sceneMetaList: Array<{
    readonly id: string;
    readonly archetype: MotionEpisodeScene["archetype"];
    readonly startSeconds: number;
    readonly endSeconds: number;
    readonly midSeconds: number;
    readonly palette: MotionStyleKitPaletteId;
    readonly fxMode: string;
    readonly transitionIn: string;
    readonly beatIntensity: number;
    readonly allowPause: boolean;
    readonly plates: ReadonlyArray<{
      readonly index: number;
      readonly startSeconds: number;
      readonly endSeconds: number;
      readonly focalBox?: MotionEpisodePlate["focalBox"];
      readonly align: FocalPlacement["align"];
      readonly maxWidthPct: number;
    }>;
  }> = [];

  const sceneHtmlBlocks: string[] = [];
  const subtitleMaxUnits = portrait ? 32 : 50;

  for (const [sceneIndex, entry] of normalizedScenes.entries()) {
    const { scene, startSeconds, endSeconds, duration } = entry;
    const palette = scene.palette ?? defaultPalette;
    const fxMode = scene.fxMode ?? "ember";
    const transitionIn = scene.transitionIn ?? (sceneIndex === 0 ? "monolith" : "slash");
    const beatIntensity = scene.beatIntensity ?? (scene.archetype === "plate-montage" ? 1.15 : 0.8);
    const plateWindows = schedulePlateWindows(scene, startSeconds, endSeconds, alignedHits);
    const platePlacements = plateWindows.map((w) => resolveHeadlinePlacement(w.plate, portrait));
    const primaryPlacement = platePlacements[0] ?? resolveHeadlinePlacement(undefined, portrait);
    const minPlacementWidthPct =
      platePlacements.length > 0
        ? Math.min(...platePlacements.map((p) => p.maxWidthPct))
        : primaryPlacement.maxWidthPct;
    const kickerText = scene.kicker ?? episode.subject;

    const subtitleWrapped = renderWrappedHtml(
      scene.subtitle,
      subtitleMaxUnits,
      3,
      scene.highlightTerms,
    );
    const subtitleFontPx = computeFittedFontSize(
      subtitleWrapped.lines,
      usableWidth - 24,
      portrait ? 30 : 34,
      portrait ? Math.min(44, kit.typography.subtitlePx) : kit.typography.subtitlePx,
    );

    const isCardArchetype =
      scene.archetype === "odds-versus-card" ||
      scene.archetype === "tactical-route" ||
      scene.archetype === "timeline-chronicle" ||
      scene.archetype === "diagram-steps" ||
      scene.archetype === "postcard-closing" ||
      scene.archetype === "medal-monument" ||
      scene.archetype === "quote-closing";

    const paletteObj = paletteById.get(palette) ?? kit.palettes[0];
    const surfaceTone = paletteObj && isLightHex(paletteObj.background) ? "light" : "dark";
    const hasCustomSlot = Boolean(scene.customSlot && validateCustomSlotSvg(scene.customSlot.svg).ok);

    const headlineContainerPx = isCardArchetype
      ? usableWidth - 96
      : Math.floor((usableWidth * minPlacementWidthPct) / 100) - 56;
    const titleMaxUnits = isCardArchetype
      ? portrait
        ? 22
        : 34
      : Math.max(14, Math.floor((headlineContainerPx / (portrait ? 54 : 68)) * 2));
    const titleWrapped = renderWrappedHtml(
      scene.title,
      titleMaxUnits,
      2,
      scene.archetype === "quote-closing" ? scene.highlightTerms : undefined,
    );
    const titleMaxPx = isCardArchetype
      ? portrait
        ? 60
        : 66
      : portrait
        ? Math.min(84, kit.typography.titleMaxPx)
        : kit.typography.titleMaxPx;
    const titleFontPx = computeFittedFontSize(
      titleWrapped.lines,
      headlineContainerPx,
      Math.min(kit.typography.titleMinPx, isCardArchetype ? 38 : kit.typography.titleMinPx),
      titleMaxPx,
    );

    let stageContentHtml = "";
    const customSlotHtml = hasCustomSlot ? renderCustomSlotBlock(scene) : "";
    if (scene.archetype === "hero-monolith") {
      stageContentHtml = `          <div class="headline hero-headline has-sheen" style="max-width: ${primaryPlacement.maxWidthPct}%;">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
            <div class="monolith-rule" aria-hidden="true"></div>
            <div class="card-sheen" aria-hidden="true"></div>
          </div>${customSlotHtml ? `\n${customSlotHtml}` : ""}`;
    } else if (scene.archetype === "plate-montage") {
      const firstLabel = plateWindows[0]?.plate.label;
      stageContentHtml = `          <div class="headline montage-headline has-sheen" style="max-width: ${primaryPlacement.maxWidthPct}%;">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
            ${firstLabel ? `<div class="plate-caption">${escapeHtml(firstLabel)}</div>` : ""}
            <div class="card-sheen" aria-hidden="true"></div>
          </div>${customSlotHtml ? `\n${customSlotHtml}` : ""}`;
    } else if (scene.archetype === "odds-versus-card") {
      const stat = scene.stat ?? {
        leftLabel: "A",
        leftValue: "1",
        rightLabel: "B",
        rightValue: "1",
      };
      const statColWidth = portrait ? usableWidth - 112 : Math.floor((usableWidth - 220) / 2);
      const leftValPx = computeFittedFontSize(
        [stat.leftValue],
        statColWidth,
        34,
        portrait ? 72 : 84,
      );
      const rightValPx = computeFittedFontSize(
        [stat.rightValue],
        statColWidth,
        34,
        portrait ? 72 : 84,
      );
      const valuePx = Math.min(leftValPx, rightValPx);
      stageContentHtml = `          <div class="headline compact-headline">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
          </div>
          <div class="versus-card has-sheen">
            <div class="versus-grid">
              <div class="versus-side left">
                <span class="versus-label">${escapeHtml(stat.leftLabel)}</span>
                <strong class="versus-value" style="font-size: ${valuePx}px;">${escapeHtml(stat.leftValue)}</strong>
              </div>
              <div class="versus-divider" aria-hidden="true"><span>VS</span></div>
              <div class="versus-side right">
                <span class="versus-label">${escapeHtml(stat.rightLabel)}</span>
                <strong class="versus-value" style="font-size: ${valuePx}px;">${escapeHtml(stat.rightValue)}</strong>
              </div>
            </div>
            ${stat.verdict ? `<div class="versus-verdict">${escapeHtml(stat.verdict)}</div>` : ""}
            <div class="card-sheen" aria-hidden="true"></div>
          </div>`;
    } else if (scene.archetype === "tactical-route") {
      const route = renderRouteSvg(scene);
      stageContentHtml = `          <div class="headline compact-headline">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
          </div>
${route.html}`;
    } else if (scene.archetype === "timeline-chronicle") {
      stageContentHtml = `          <div class="headline compact-headline">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
          </div>
${renderTimelineChronicle(scene)}`;
    } else if (scene.archetype === "diagram-steps") {
      stageContentHtml = `          <div class="headline compact-headline">
            <span class="kicker">${escapeHtml(kickerText)}</span>
            <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
          </div>
${renderDiagramSteps(scene)}${customSlotHtml ? `\n${customSlotHtml}` : ""}`;
    } else if (scene.archetype === "postcard-closing") {
      const card = scene.postcard ?? { location: episode.subject };
      const postmark = card.postmark ?? "AIR MAIL";
      stageContentHtml = `          <div class="postcard-card has-sheen">
            <div class="postcard-header">
              <span class="postcard-location">${escapeHtml(card.location)}</span>
              <div class="postcard-stamp" aria-hidden="true">
                <span class="postcard-stamp-mark">${escapeHtml(postmark)}</span>
                ${card.date ? `<span class="postcard-stamp-date">${escapeHtml(card.date)}</span>` : ""}
              </div>
            </div>
            <div class="headline postcard-headline">
              <span class="kicker">${escapeHtml(kickerText)}</span>
              <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
            </div>
            ${card.signOff ? `<div class="postcard-signoff">${escapeHtml(card.signOff)}</div>` : ""}
            <div class="card-sheen" aria-hidden="true"></div>
          </div>`;
    } else if (scene.archetype === "medal-monument") {
      stageContentHtml = `          <div class="monument-card has-sheen">
            <svg class="monument-crest" viewBox="0 0 120 44" aria-hidden="true">
              <polygon points="60,4 66,18 82,18 69,27 74,41 60,32 46,41 51,27 38,18 54,18" />
              <line x1="4" y1="22" x2="30" y2="22" />
              <line x1="90" y1="22" x2="116" y2="22" />
            </svg>
            <div class="headline monument-headline">
              <span class="kicker">${escapeHtml(kickerText)}</span>
              <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
            </div>
            ${scene.sourceNote ? `<div class="monument-note">${escapeHtml(scene.sourceNote)}</div>` : ""}
            <div class="card-sheen" aria-hidden="true"></div>
          </div>${customSlotHtml ? `\n${customSlotHtml}` : ""}`;
    } else {
      const sourceText =
        scene.sourceNote ??
        (episode.sources && episode.sources.length > 0
          ? episode.sources.slice(0, 2).join(" · ")
          : "");
      stageContentHtml = `          <div class="quote-card">
            <div class="quote-mark" aria-hidden="true">“</div>
            <div class="headline quote-headline">
              <span class="kicker">${escapeHtml(kickerText)}</span>
              <h1 style="font-size: ${titleFontPx}px;">${titleWrapped.html}</h1>
            </div>
            ${sourceText ? `<div class="quote-attribution">${escapeHtml(sourceText)}</div>` : ""}
          </div>`;
    }

    const accentOverride =
      !scene.palette && episode.accent ? ` style="--accent: ${episode.accent};"` : "";
    const stageAlign = isCardArchetype ? "center" : primaryPlacement.align;
    const platesHtml = renderPlateElements(plateWindows, plateAssetMap);
    const subtitleBlock = hideSubtitles
      ? ""
      : `
      <div class="subtitle-scrim" aria-hidden="true"></div>
      <div class="subtitles">
        <p style="font-size: ${subtitleFontPx}px;">${subtitleWrapped.html}</p>
      </div>`;

    sceneHtmlBlocks.push(`    <section id="scene-${escapeHtml(scene.id)}" class="scene-clip archetype-${scene.archetype}" data-scene-id="${escapeHtml(scene.id)}" data-archetype="${scene.archetype}" data-palette="${palette}" data-surface-tone="${surfaceTone}" data-fx="${fxMode}" data-transition="${transitionIn}" data-start="${startSeconds}" data-duration="${duration}" data-track-index="${sceneIndex}"${accentOverride}>
      <div class="camera-rig">
        <div class="plate-layer">
          <div class="artwork-backdrop" aria-hidden="true"></div>
${platesHtml}
          <div class="plate-scrim" aria-hidden="true"></div>
        </div>
        <div class="viewport-frame">
          <div class="scene-stage align-${stageAlign}" data-align="${stageAlign}">
${stageContentHtml}
          </div>
        </div>
      </div>${subtitleBlock}
    </section>`);

    sceneMetaList.push({
      id: scene.id,
      archetype: scene.archetype,
      startSeconds,
      endSeconds,
      midSeconds: alignMotionBeatToFrame((startSeconds + endSeconds) / 2, MOTION_FPS),
      palette,
      fxMode,
      transitionIn,
      beatIntensity,
      allowPause: Boolean(scene.allowPause),
      plates: plateWindows.map((window) => {
        const placement = resolveHeadlinePlacement(window.plate, portrait);
        return {
          index: window.index,
          startSeconds: window.startSeconds,
          endSeconds: window.endSeconds,
          ...(window.plate.focalBox ? { focalBox: window.plate.focalBox } : {}),
          align: placement.align,
          maxWidthPct: placement.maxWidthPct,
        };
      }),
    });
  }

  const runtimeData = {
    kitId: kit.id,
    kitVersion: kit.version,
    ratio: episode.ratio,
    width,
    height,
    durationSeconds,
    seed: hashSeed(`${kit.id}:${kit.version}:${episode.title}:${episode.subject}`),
    safeZone,
    hits: alignedHits,
    soft: alignedSoft,
    scenes: sceneMetaList,
  };

  const css = `${fontFaceCss ? `${fontFaceCss}\n\n` : ""}* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000000; }
:root {
  --stage-w: ${width}px;
  --stage-h: ${height}px;
  --bleed-x: ${bleedX}px;
  --bleed-y: ${bleedY}px;
  --safe-top: ${safeZone.top}px;
  --safe-right: ${safeZone.right}px;
  --safe-bottom: ${safeZone.bottom}px;
  --safe-left: ${safeZone.left}px;
  --subtitle-reserve: ${subtitleReserve}px;
  --font-display: ${kit.typography.displayFamily};
  --font-body: ${kit.typography.bodyFamily};
  --font-mono: ${kit.typography.monoFamily};
  --subtitle-stroke: ${kit.typography.strokePx}px;
}
${paletteRules}
main[data-composition-id="main"] {
  position: relative;
  width: var(--stage-w);
  height: var(--stage-h);
  overflow: hidden;
  background: #000000;
  color: var(--fg, #f7ead4);
  font-family: var(--font-body);
}
.scene-clip {
  position: absolute;
  inset: 0;
  overflow: hidden;
  display: none;
  color: var(--fg);
  background: var(--bg);
}
.scene-clip.is-visible { display: block; }
.camera-rig {
  position: absolute;
  left: calc(-1 * var(--bleed-x));
  top: calc(-1 * var(--bleed-y));
  width: calc(var(--stage-w) + 2 * var(--bleed-x));
  height: calc(var(--stage-h) + 2 * var(--bleed-y));
  transform-origin: 50% 48%;
  will-change: transform, filter;
}
.plate-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--bg);
}
.artwork-backdrop {
  position: absolute;
  inset: 0;
  background:
    repeating-linear-gradient(124deg, transparent 0 6px, color-mix(in srgb, var(--accent) 16%, transparent) 7px 8px),
    radial-gradient(ellipse at 68% 36%, color-mix(in srgb, var(--accent) 26%, var(--surface)), var(--bg) 62%, var(--scrim) 100%);
}
.plate-item {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform-origin: 50% 46%;
  will-change: transform, opacity;
}
.plate-item.is-active { opacity: 1; }
.plate-item img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.plate-scrim {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse at 50% 44%, transparent 32%, color-mix(in srgb, var(--scrim) 64%, transparent) 100%),
    linear-gradient(180deg, color-mix(in srgb, var(--scrim) 44%, transparent) 0%, transparent 28%, transparent 66%, color-mix(in srgb, var(--scrim) 84%, transparent) 100%);
}
.viewport-frame {
  position: absolute;
  left: var(--bleed-x);
  top: var(--bleed-y);
  width: var(--stage-w);
  height: var(--stage-h);
}
.scene-stage {
  position: absolute;
  top: var(--safe-top);
  right: var(--safe-right);
  bottom: calc(var(--safe-bottom) + var(--subtitle-reserve));
  left: var(--safe-left);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 24px;
  z-index: 8;
}
.scene-stage.align-left { align-items: flex-start; justify-content: center; text-align: left; }
.scene-stage.align-right { align-items: flex-end; justify-content: center; text-align: right; }
.scene-stage.align-top { align-items: flex-start; justify-content: flex-start; text-align: left; }
.scene-stage.align-bottom { align-items: flex-start; justify-content: flex-end; text-align: left; }
.scene-stage.align-center { align-items: center; justify-content: center; text-align: center; }
.headline {
  position: relative;
  max-width: 100%;
  padding: 20px 26px;
  border-left: 4px solid var(--accent);
  background: color-mix(in srgb, var(--surface) 74%, transparent);
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.56);
}
.scene-stage.align-right .headline { border-left: none; border-right: 4px solid var(--accent); }
.scene-stage.align-center .headline { border-left: none; border-bottom: 3px solid var(--accent); }
.compact-headline {
  width: 100%;
  padding: 14px 24px;
  text-align: center;
  border-left: none;
  border-bottom: 2px solid color-mix(in srgb, var(--accent) 72%, transparent);
  background: color-mix(in srgb, var(--surface) 78%, transparent);
}
.kicker {
  display: block;
  color: var(--accent);
  font: 700 ${portrait ? 22 : 24}px/1.25 var(--font-body);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  overflow-wrap: break-word;
}
.headline h1 {
  margin: 12px 0 0;
  color: var(--fg);
  font-family: var(--font-display);
  font-weight: 800;
  line-height: 1.15;
  text-shadow: 0 6px 26px rgba(0, 0, 0, 0.82), 0 0 28px color-mix(in srgb, var(--accent) 32%, transparent);
}
.monolith-rule {
  margin-top: 18px;
  width: 132px;
  height: 3px;
  background: linear-gradient(90deg, var(--accent), transparent);
}
.plate-caption {
  margin-top: 12px;
  display: inline-block;
  padding: 6px 14px;
  border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
  color: var(--fg);
  font: 600 22px/1.25 var(--font-mono);
  background: color-mix(in srgb, var(--scrim) 76%, transparent);
}
.has-sheen { overflow: hidden; position: relative; }
.card-sheen {
  position: absolute;
  top: -30%;
  left: -48%;
  width: 34%;
  height: 160%;
  background: linear-gradient(90deg, transparent, rgba(255, 232, 176, 0.28) 45%, rgba(255, 255, 255, 0.48) 52%, transparent);
  transform: skewX(-24deg);
  pointer-events: none;
  z-index: 3;
}
.versus-card {
  width: 100%;
  padding: ${portrait ? "28px 24px" : "34px 40px"};
  border: 1.5px solid color-mix(in srgb, var(--accent) 65%, transparent);
  background: linear-gradient(135deg, color-mix(in srgb, var(--surface) 92%, transparent), color-mix(in srgb, var(--bg) 92%, transparent));
  box-shadow: 0 18px 54px rgba(0, 0, 0, 0.65);
}
.versus-grid {
  display: grid;
  grid-template-columns: ${portrait ? "1fr" : "1fr auto 1fr"};
  align-items: center;
  gap: ${portrait ? "20px" : "32px"};
}
.versus-side {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 18px;
  border: 1px solid color-mix(in srgb, var(--muted) 28%, transparent);
  background: color-mix(in srgb, var(--scrim) 55%, transparent);
}
.versus-label {
  color: var(--muted);
  font: 700 ${portrait ? 24 : 26}px/1.3 var(--font-body);
  letter-spacing: 0.08em;
}
.versus-value {
  color: var(--fg);
  font-family: var(--font-mono);
  font-weight: 800;
  line-height: 1.08;
  text-shadow: 0 0 26px color-mix(in srgb, var(--accent) 44%, transparent);
}
.versus-side.right .versus-value { color: var(--accent); }
.versus-divider {
  display: grid;
  place-items: center;
  width: 72px;
  height: 72px;
  margin: 0 auto;
  border: 2px solid var(--accent);
  border-radius: 50%;
  color: var(--accent);
  font: 800 26px/1 var(--font-mono);
  background: var(--bg);
}
.versus-verdict {
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
  text-align: center;
  color: var(--accent);
  font: 700 ${portrait ? 26 : 30}px/1.3 var(--font-display);
  letter-spacing: 0.08em;
}
.route-stage {
  width: 100%;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--accent) 46%, transparent);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
}
.route-svg {
  width: 100%;
  height: 100%;
  max-height: ${portrait ? "640px" : "460px"};
}
.route-frame {
  fill: color-mix(in srgb, var(--bg) 90%, transparent);
  stroke: color-mix(in srgb, var(--accent) 34%, transparent);
  stroke-width: 1.5;
}
.route-grid-line {
  stroke: color-mix(in srgb, var(--muted) 18%, transparent);
  stroke-width: 1;
  stroke-dasharray: 4 8;
}
.route-path-base {
  fill: none;
  stroke: color-mix(in srgb, var(--muted) 26%, transparent);
  stroke-width: 3;
  stroke-dasharray: 6 8;
}
.route-path-glow {
  fill: none;
  stroke: color-mix(in srgb, var(--accent) 45%, transparent);
  stroke-width: 11;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.route-path-main {
  fill: none;
  stroke: var(--accent);
  stroke-width: 4.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.route-node { opacity: 0.25; }
.route-node.is-lit { opacity: 1; }
.route-node-ring {
  fill: none;
  stroke: color-mix(in srgb, var(--accent) 72%, transparent);
  stroke-width: 2;
}
.route-node-dot { fill: var(--fg); stroke: var(--accent); stroke-width: 3; }
.route-node-label {
  fill: var(--fg);
  font: 700 22px var(--font-body);
}
.route-node-year {
  fill: var(--accent);
  font: 700 18px var(--font-mono);
}
.monument-card {
  width: min(100%, ${portrait ? "880px" : "1180px"});
  padding: ${portrait ? "42px 32px" : "46px 56px"};
  border-top: 3px solid var(--accent);
  border-bottom: 3px solid var(--accent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 90%, transparent), color-mix(in srgb, var(--bg) 94%, transparent));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  text-align: center;
}
.monument-crest { width: 120px; height: 44px; fill: var(--accent); stroke: var(--accent); stroke-width: 2; }
.monument-headline { border: none; background: transparent; box-shadow: none; padding: 0; }
.monument-note {
  max-width: 92%;
  color: var(--muted);
  font: 600 ${portrait ? 24 : 26}px/1.4 var(--font-body);
}
.quote-card {
  width: min(100%, ${portrait ? "880px" : "1260px"});
  padding: ${portrait ? "36px 28px" : "42px 54px"};
  border: 1px solid color-mix(in srgb, var(--accent) 44%, transparent);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  text-align: center;
}
.quote-mark {
  color: var(--accent);
  font: 800 76px/0.7 var(--font-display);
  opacity: 0.72;
}
.quote-headline { border: none; background: transparent; box-shadow: none; padding: 0; }
.quote-attribution {
  max-width: 94%;
  color: var(--muted);
  font: 600 ${portrait ? 22 : 24}px/1.35 var(--font-mono);
  letter-spacing: 0.04em;
}
.subtitle-scrim {
  position: absolute;
  inset: auto 0 0;
  height: calc(var(--safe-bottom) + var(--subtitle-reserve) + 40px);
  background: linear-gradient(transparent, color-mix(in srgb, var(--scrim) 78%, transparent) 44%, color-mix(in srgb, var(--scrim) 94%, transparent) 100%);
  pointer-events: none;
  z-index: 18;
}
.subtitles {
  position: absolute;
  left: var(--safe-left);
  right: var(--safe-right);
  bottom: var(--safe-bottom);
  text-align: center;
  pointer-events: none;
  z-index: 20;
}
.subtitles p {
  margin: 0;
  display: inline-block;
  max-width: 100%;
  color: var(--fg);
  font-family: var(--font-body);
  font-weight: 800;
  line-height: 1.28;
  -webkit-text-stroke: var(--subtitle-stroke) #0b0908;
  paint-order: stroke fill;
  text-shadow: 0 4px 18px rgba(0, 0, 0, 0.9);
}
.subtitles mark, .quote-headline mark {
  color: var(--accent);
  background: transparent;
  text-decoration: underline;
  text-decoration-thickness: 3px;
  text-underline-offset: 8px;
}
#cut-flash {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 52% 46%, rgba(255, 232, 178, 0.85), rgba(234, 183, 111, 0.35) 54%, transparent);
  opacity: 0;
  pointer-events: none;
  mix-blend-mode: screen;
  z-index: 15;
}
#fx-canvas {
  position: absolute;
  inset: 0;
  width: var(--stage-w);
  height: var(--stage-h);
  pointer-events: none;
  z-index: 16;
}
#pressure-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 17;
  background: radial-gradient(ellipse at 50% 48%, transparent 52%, rgba(234, 183, 111, 0.22) 88%, rgba(20, 16, 14, 0.42) 100%);
  opacity: 0.16;
  mix-blend-mode: screen;
}
.beam-border {
  position: absolute;
  inset: 24px;
  pointer-events: none;
  z-index: 19;
  border: 1.5px solid color-mix(in srgb, var(--accent, #eab76f) 70%, #141110);
  box-shadow: inset 0 0 90px color-mix(in srgb, var(--accent, #eab76f) 28%, transparent);
  opacity: 0;
}
/* New archetypes: timeline-chronicle, diagram-steps, postcard-closing, and L2 custom slots */
.timeline-stage {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: ${portrait ? "24px 20px" : "28px 34px"};
  border: 1px solid color-mix(in srgb, var(--accent) 44%, transparent);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.34);
}
.timeline-spine {
  position: relative;
  width: 100%;
  height: 4px;
  background: color-mix(in srgb, var(--muted) 28%, transparent);
  overflow: hidden;
}
.timeline-spine-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  background: var(--accent);
}
.timeline-grid {
  display: grid;
  grid-template-columns: ${portrait ? "1fr" : "repeat(var(--timeline-cols, 3), minmax(0, 1fr))"};
  gap: ${portrait ? "14px" : "20px"};
  text-align: left;
}
.timeline-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: ${portrait ? "14px 18px" : "18px 20px"};
  border: 1px solid color-mix(in srgb, var(--muted) 26%, transparent);
  background: color-mix(in srgb, var(--bg) 70%, transparent);
  opacity: 0.28;
  transform: translateY(10px);
}
.timeline-card.is-lit {
  opacity: 1;
  transform: translateY(0);
  border-color: color-mix(in srgb, var(--accent) 70%, transparent);
}
.timeline-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--accent);
}
.timeline-year {
  color: var(--accent);
  font: 700 22px/1.2 var(--font-mono);
}
.timeline-title {
  color: var(--fg);
  font: 700 ${portrait ? 24 : 26}px/1.25 var(--font-display);
  overflow-wrap: break-word;
}
.timeline-detail {
  margin: 0;
  color: var(--muted);
  font: 500 20px/1.4 var(--font-body);
  overflow-wrap: break-word;
}
.diagram-stage {
  width: 100%;
  padding: ${portrait ? "22px 18px" : "28px 32px"};
  border: 1.5px solid color-mix(in srgb, var(--accent) 44%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow: 0 12px 36px rgba(15, 23, 42, 0.12);
}
.diagram-flow {
  display: flex;
  flex-direction: ${portrait ? "column" : "row"};
  align-items: stretch;
  justify-content: center;
  gap: ${portrait ? "10px" : "14px"};
}
.diagram-step {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: ${portrait ? "14px 16px" : "18px 20px"};
  border-radius: 10px;
  border: 1.5px solid color-mix(in srgb, var(--muted) 28%, transparent);
  background: color-mix(in srgb, var(--bg) 76%, transparent);
  text-align: left;
  opacity: 0.3;
  transform: scale(0.96);
}
.diagram-step.is-lit {
  opacity: 1;
  transform: scale(1);
  border-color: var(--accent);
}
.diagram-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.diagram-badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--accent);
  color: #ffffff;
  font: 700 18px/1.2 var(--font-mono);
}
.diagram-metric {
  color: var(--accent);
  font: 700 18px/1.2 var(--font-mono);
}
.diagram-step-title {
  color: var(--fg);
  font: 700 ${portrait ? 22 : 24}px/1.25 var(--font-display);
  overflow-wrap: break-word;
}
.diagram-step-detail {
  margin: 0;
  color: var(--muted);
  font: 500 19px/1.38 var(--font-body);
  overflow-wrap: break-word;
}
.diagram-connector {
  display: grid;
  place-items: center;
  color: var(--accent);
  font: 800 28px/1 var(--font-mono);
  opacity: 0.25;
  transform: ${portrait ? "rotate(90deg)" : "none"};
}
.diagram-connector.is-lit { opacity: 1; }
.postcard-card {
  width: min(100%, ${portrait ? "880px" : "1220px"});
  padding: ${portrait ? "34px 28px" : "40px 52px"};
  border: 2px dashed color-mix(in srgb, var(--accent) 68%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.36);
  display: flex;
  flex-direction: column;
  gap: 20px;
  text-align: left;
}
.postcard-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--muted) 32%, transparent);
}
.postcard-location {
  color: var(--accent);
  font: 700 ${portrait ? 24 : 28}px/1.25 var(--font-mono);
  letter-spacing: 0.08em;
}
.postcard-stamp {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 112px;
  padding: 8px 14px;
  border: 2px solid color-mix(in srgb, var(--accent) 80%, transparent);
  border-radius: 6px;
  color: var(--accent);
  font: 700 16px/1.2 var(--font-mono);
  transform: rotate(-4deg);
}
.postcard-stamp-date { font-size: 14px; opacity: 0.85; }
.postcard-headline { border: none; background: transparent; box-shadow: none; padding: 0; }
.postcard-signoff {
  align-self: flex-end;
  color: var(--muted);
  font: italic 600 ${portrait ? 24 : 26}px/1.35 var(--font-display);
}
.custom-slot-stage {
  width: min(100%, ${portrait ? "860px" : "960px"});
  max-height: ${portrait ? "480px" : "360px"};
  padding: 16px 20px;
  border: 1px solid color-mix(in srgb, var(--accent) 42%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  overflow: hidden;
}
.custom-slot-stage.placement-right { align-self: flex-end; max-width: ${portrait ? "100%" : "48%"}; }
.custom-slot-stage.placement-bottom { margin-top: auto; }
.custom-slot-canvas {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.custom-slot-canvas svg {
  max-width: 100%;
  max-height: ${portrait ? "380px" : "270px"};
  height: auto;
  display: block;
}
.custom-slot-caption {
  color: var(--muted);
  font: 600 20px/1.3 var(--font-mono);
  text-align: center;
}
/* Visual theme skins */
[data-theme="archive-documentary"] .artwork-backdrop {
  background:
    repeating-linear-gradient(0deg, transparent 0 28px, color-mix(in srgb, var(--accent) 8%, transparent) 29px 30px),
    radial-gradient(ellipse at 72% 30%, color-mix(in srgb, var(--accent) 18%, var(--surface)), var(--bg) 68%, var(--scrim) 100%);
}
[data-theme="cartographic-timeline"] .artwork-backdrop {
  background:
    repeating-linear-gradient(0deg, transparent 0 44px, color-mix(in srgb, var(--accent) 10%, transparent) 45px 46px),
    repeating-linear-gradient(90deg, transparent 0 44px, color-mix(in srgb, var(--muted) 9%, transparent) 45px 46px),
    radial-gradient(ellipse at 64% 38%, color-mix(in srgb, var(--accent) 20%, var(--surface)), var(--bg) 70%, var(--scrim) 100%);
}
[data-theme="science-infographic"] .artwork-backdrop {
  background:
    radial-gradient(circle, color-mix(in srgb, var(--accent) 18%, transparent) 1.5px, transparent 1.5px) 0 0 / 34px 34px,
    linear-gradient(155deg, var(--surface) 0%, var(--bg) 65%, var(--scrim) 100%);
}
[data-theme="science-infographic"] .headline {
  border-radius: 12px;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.1);
}
[data-theme="travel-postcard"] .artwork-backdrop {
  background:
    repeating-linear-gradient(135deg, transparent 0 18px, color-mix(in srgb, var(--accent) 7%, transparent) 19px 20px),
    radial-gradient(ellipse at 78% 24%, color-mix(in srgb, var(--accent) 24%, var(--surface)), var(--bg) 68%, var(--scrim) 100%);
}
/* Light-surface adaptive contrast so bright kits stay crisp and legible */
.scene-clip[data-surface-tone="light"] .plate-scrim {
  background: linear-gradient(180deg, color-mix(in srgb, var(--bg) 32%, transparent) 0%, transparent 25%, transparent 72%, color-mix(in srgb, var(--bg) 78%, transparent) 100%);
}
.scene-clip[data-surface-tone="light"] .headline h1 {
  text-shadow: none;
}
.scene-clip[data-surface-tone="light"] .subtitle-scrim {
  background: linear-gradient(transparent, color-mix(in srgb, var(--bg) 72%, transparent) 48%, color-mix(in srgb, var(--bg) 94%, transparent) 100%);
}
.scene-clip[data-surface-tone="light"] .subtitles p {
  -webkit-text-stroke: 0 transparent;
  text-shadow: none;
  padding: 10px 22px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
}
`;

  const html = standaloneInline
    ? ""
    : `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(episode.title)}</title>
  <link rel="stylesheet" href="./style-kit.css">
</head>
<body>
  <main data-composition-id="main" data-kit-id="${escapeHtml(kit.id)}" data-kit-version="${kit.version}" data-theme="${visualTheme}" data-start="0" data-width="${width}" data-height="${height}" data-duration="${durationSeconds}" class="${portrait ? "portrait" : "landscape"}"${episode.accent ? ` style="--accent: ${episode.accent};"` : ""}>
${sceneHtmlBlocks.join("\n")}
    <div id="cut-flash" aria-hidden="true"></div>
    <canvas id="fx-canvas" width="${width}" height="${height}" aria-hidden="true"></canvas>
    <div id="pressure-vignette" aria-hidden="true"></div>
    <div id="beam-border" class="beam-border" aria-hidden="true"></div>
  </main>
  <script src="./mewq-gsap.min.js"></script>
  <script type="module" src="./style-kit.js"></script>
</body>
</html>
`;

  const script = `const KIT_DATA = ${JSON.stringify(runtimeData, null, 2)};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(u) {
  const k = 1 - clamp(u, 0, 1);
  return 1 - k * k * k;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let a = Math.imul(state ^ (state >>> 15), state | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHexRgb(hex) {
  const clean = String(hex || "#eab76f").trim().replace("#", "");
  if (clean.length !== 6) return [234, 183, 111];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

// Damped ballistic recoil on strong hits: settles cleanly within 0.28s with zero continuous jitter.
export function beatRecoil(t, cues, intensity = 1) {
  const amp = 15 * intensity;
  const rot = 0.65 * intensity;
  const zoom = 0.022 * intensity;
  const windowSec = 0.28;
  let x = 0;
  let y = 0;
  let rotation = 0;
  let scale = 1;
  let energy = 0;
  for (let i = 0; i < cues.length; i++) {
    const dt = t - cues[i];
    if (dt >= 0 && dt < windowSec) {
      const env = Math.exp(-13 * dt) * (1 - dt / windowSec);
      const phase = i * 1.37 + 0.4;
      x += Math.sin(dt * 45 + phase) * amp * env;
      y += Math.cos(dt * 54 + phase * 1.6) * amp * 0.78 * env;
      rotation += Math.sin(dt * 39 + phase) * rot * env;
      scale += zoom * Math.exp(-14.5 * dt);
      energy = Math.max(energy, Math.exp(-8.5 * dt));
    }
  }
  return { x, y, rotation, scale, energy };
}

const rand = mulberry32(KIT_DATA.seed);
const PARTICLES = Array.from({ length: 180 }, () => ({
  x0: rand(),
  y0: rand(),
  vx: (rand() - 0.3) * 140,
  vy: -(55 + rand() * 190),
  rainVx: -(140 + rand() * 90),
  rainVy: 760 + rand() * 520,
  ashVx: (rand() - 0.45) * 65,
  ashVy: 32 + rand() * 78,
  size: 1.5 + rand() * 3.4,
  phase: rand() * Math.PI * 2,
  spin: 1.4 + rand() * 3.6,
  hot: rand() > 0.4,
}));
const BURST = Array.from({ length: 36 }, () => ({
  angle: rand() * Math.PI * 2,
  speed: 320 + rand() * 920,
  size: 1.6 + rand() * 3.0,
  drag: 2.4 + rand() * 1.5,
  gravity: 250 + rand() * 300,
}));
const BOLTS = Array.from({ length: 6 }, () => {
  const startX = 0.14 + rand() * 0.72;
  const pts = [{ x: startX, y: 0 }];
  let x = startX;
  for (let s = 1; s <= 7; s++) {
    x = clamp(x + (rand() - 0.5) * 0.11, 0.08, 0.92);
    pts.push({ x, y: (s / 7) * 0.76 });
  }
  return pts;
});

function renderDeterministicFx(ctx, width, height, t, hits, soft, accentHex, fxMode, safeBottom) {
  const [ar, ag, ab] = parseHexRgb(accentHex);
  ctx.clearRect(0, 0, width, height);
  if (fxMode === "none") return;

  let beatEnergy = 0;
  for (const c of hits) {
    const dt = t - c;
    if (dt >= 0 && dt < 0.28) beatEnergy = Math.max(beatEnergy, Math.pow(1 - dt / 0.28, 1.8));
  }
  for (const c of soft) {
    const dt = t - c;
    if (dt >= 0 && dt < 0.18) beatEnergy = Math.max(beatEnergy, 0.4 * Math.pow(1 - dt / 0.18, 2));
  }

  if (fxMode === "grid-pulse") {
    ctx.save();
    for (let i = 0; i < 36; i++) {
      const p = PARTICLES[i];
      const gx = Math.round((p.x0 * width) / 68) * 68;
      const gy = Math.round((p.y0 * safeBottom) / 68) * 68;
      const pulse = 0.2 + 0.8 * Math.abs(Math.sin(t * 1.6 + p.phase));
      ctx.fillStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${(pulse * 0.22).toFixed(3)})\`;
      ctx.beginPath();
      ctx.arc(gx, gy, 3 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (fxMode === "dust" || fxMode === "sea-breeze") {
    ctx.save();
    const driftScale = fxMode === "sea-breeze" ? 1.4 : 0.65;
    for (let i = 0; i < 72; i++) {
      const p = PARTICLES[i];
      const x = (((p.x0 * width + p.ashVx * driftScale * t + Math.sin(t * 1.1 + p.phase) * 26) % width) + width) % width;
      const y = (((p.y0 * height + (fxMode === "sea-breeze" ? -18 : 16) * t) % height) + height) % height;
      if (y > safeBottom) continue;
      const alpha = (0.12 + 0.18 * Math.abs(Math.sin(t * 1.8 + p.phase))) * (1 + beatEnergy * 0.4);
      ctx.fillStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${alpha.toFixed(3)})\`;
      ctx.beginPath();
      ctx.arc(x, y, p.size * (fxMode === "sea-breeze" ? 1.45 : 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Sweeping diagonal light shafts
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const sweep = ((t * 135) % (width + 620)) - 310;
  const beamAlpha = (fxMode === "gold" ? 0.11 : 0.07) + beatEnergy * 0.1;
  for (let i = 0; i < 3; i++) {
    const bx = ((sweep + i * (width * 0.42)) % (width + 620)) - 310;
    const grad = ctx.createLinearGradient(bx, 0, bx + 220, height);
    grad.addColorStop(0, \`rgba(\${ar}, \${ag}, \${ab}, \${beamAlpha.toFixed(3)})\`);
    grad.addColorStop(1, \`rgba(\${ar}, \${ag}, \${ab}, 0)\`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx, 0);
    ctx.lineTo(bx + 155, 0);
    ctx.lineTo(bx - 150, height);
    ctx.lineTo(bx - 305, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  if (fxMode === "rain") {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.lineCap = "round";
    for (const p of PARTICLES) {
      const x = (((p.x0 * width + p.rainVx * t) % width) + width) % width;
      const y = (((p.y0 * height + p.rainVy * t) % height) + height) % height;
      if (y > safeBottom) continue;
      const alpha = 0.24 + beatEnergy * 0.28;
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${alpha.toFixed(3)})\`;
      ctx.lineWidth = Math.max(1, p.size * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - p.rainVx * 0.032, y - p.rainVy * 0.032);
      ctx.stroke();
    }
    ctx.restore();
  } else if (fxMode === "blitz") {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const activePulse = Math.max(beatEnergy, 0.22 + 0.15 * Math.sin(t * 7));
    for (let bi = 0; bi < BOLTS.length; bi++) {
      const bolt = BOLTS[bi];
      const gate = Math.sin(t * 14 + bi * 2.1);
      if (gate < 0.2 && beatEnergy < 0.25) continue;
      const alpha = clamp(activePulse * 0.65, 0.08, 0.72);
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${alpha.toFixed(3)})\`;
      ctx.lineWidth = 2.2 + beatEnergy * 2.4;
      ctx.beginPath();
      for (let pi = 0; pi < bolt.length; pi++) {
        const px = bolt[pi].x * width;
        const py = bolt[pi].y * safeBottom;
        if (pi === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  } else if (fxMode === "gold") {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of PARTICLES) {
      const x = (((p.x0 * width + p.ashVx * t + Math.sin(t * 1.8 + p.phase) * 28) % width) + width) % width;
      const y = (((p.y0 * height - p.ashVy * t) % height) + height) % height;
      if (y > safeBottom) continue;
      const shimmer = 0.45 + 0.55 * Math.abs(Math.cos(t * p.spin + p.phase));
      const w = p.size * 2.2 * Math.max(0.25, Math.abs(Math.cos(t * p.spin + p.phase)));
      const h = p.size * 1.4;
      ctx.fillStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${(shimmer * (0.48 + beatEnergy * 0.34)).toFixed(3)})\`;
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
    }
    ctx.restore();
  } else if (fxMode === "ash") {
    ctx.save();
    for (const p of PARTICLES) {
      const x = (((p.x0 * width + p.ashVx * t + Math.sin(t * 1.4 + p.phase) * 42) % width) + width) % width;
      const y = (((p.y0 * height + p.ashVy * t) % height) + height) % height;
      if (y > safeBottom) continue;
      const alpha = 0.2 + 0.25 * Math.abs(Math.sin(t * 2 + p.phase));
      ctx.fillStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${alpha.toFixed(3)})\`;
      ctx.beginPath();
      ctx.ellipse(x, y, p.size * 1.2, p.size * 0.65, p.phase + t * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else {
    // ember
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const p of PARTICLES) {
      const x = (((p.x0 * width + p.vx * t + Math.sin(t * 2.1 + p.phase) * 32) % width) + width) % width;
      const y = (((p.y0 * height + p.vy * t) % height) + height) % height;
      if (y > safeBottom) continue;
      const alpha = clamp((0.38 + beatEnergy * 0.44) * (0.55 + 0.45 * Math.sin(t * 5 + p.phase)), 0, 0.92);
      const tail = 0.075 * (1 + beatEnergy * 1.4);
      ctx.strokeStyle = p.hot
        ? \`rgba(\${ar}, \${ag}, \${ab}, \${(alpha * 0.9).toFixed(3)})\`
        : \`rgba(255, 206, 118, \${(alpha * 0.82).toFixed(3)})\`;
      ctx.lineWidth = p.size * (0.7 + beatEnergy * 0.35);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - p.vx * tail, y - p.vy * tail);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Heavy-beat deterministic spark bursts and shockwave rings
  const cx = width * 0.5;
  const cy = height * 0.44;
  for (let hi = 0; hi < hits.length; hi++) {
    const dt = t - hits[hi];
    if (dt < 0 || dt > 0.62) continue;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    if (dt < 0.4) {
      const p = dt / 0.4;
      const ease = 1 - Math.pow(1 - p, 3);
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${((1 - p) * 0.36).toFixed(3)})\`;
      ctx.lineWidth = 2.8 * (1 - p) + 0.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 80 + ease * Math.min(width, height) * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    }
    const life = 1 - dt / 0.62;
    const fade = Math.pow(life, 1.4);
    for (const sp of BURST) {
      const ang = sp.angle + hi * 1.1;
      const dist = (sp.speed * (1 - Math.exp(-sp.drag * dt))) / sp.drag;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist + 0.5 * sp.gravity * dt * dt;
      if (py > safeBottom) continue;
      const dt0 = Math.max(0, dt - 0.028);
      const d0 = (sp.speed * (1 - Math.exp(-sp.drag * dt0))) / sp.drag;
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${(fade * 0.84).toFixed(3)})\`;
      ctx.lineWidth = sp.size * (0.4 + life * 0.65);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(cx + Math.cos(ang) * d0, cy + Math.sin(ang) * d0 + 0.5 * sp.gravity * dt0 * dt0);
      ctx.stroke();
    }
    ctx.restore();
  }
}

async function loadBeatCues() {
  let hits = [...KIT_DATA.hits];
  let soft = [...KIT_DATA.soft];
  try {
    const res = await fetch("./beats.json");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.hits)) {
        hits = [...new Set(data.hits.map((s) => Math.round(Number(s) * 30) / 30))].filter(
          (s) => Number.isFinite(s) && s >= 0 && s < KIT_DATA.durationSeconds,
        );
      }
      if (Array.isArray(data.soft)) {
        soft = [...new Set(data.soft.map((s) => Math.round(Number(s) * 30) / 30))].filter(
          (s) => Number.isFinite(s) && s >= 0 && s < KIT_DATA.durationSeconds && !hits.includes(s),
        );
      }
    }
  } catch {
    // Fallback cleanly to compiled inline beat cues when beats.json is absent.
  }
  return { hits, soft };
}

const beats = await loadBeatCues();
const canvas = document.getElementById("fx-canvas");
const ctx = canvas?.getContext("2d");
const flashEl = document.getElementById("cut-flash");
const vignetteEl = document.getElementById("pressure-vignette");
const beamEl = document.getElementById("beam-border");
const sceneEls = new Map(
  KIT_DATA.scenes.map((scene) => [scene.id, document.getElementById(\`scene-\${scene.id}\`)]),
);
const safeBottomPx = KIT_DATA.height - KIT_DATA.safeZone.bottom - 30;

function activeSceneAt(t) {
  const clamped = clamp(t, 0, Math.max(0, KIT_DATA.durationSeconds - 0.0001));
  for (let i = 0; i < KIT_DATA.scenes.length; i++) {
    const s = KIT_DATA.scenes[i];
    if (clamped >= s.startSeconds && (clamped < s.endSeconds || i === KIT_DATA.scenes.length - 1)) {
      return s;
    }
  }
  return KIT_DATA.scenes[0];
}

function renderAt(rawTime) {
  const t = clamp(Number.isFinite(rawTime) ? rawTime : 0, 0, KIT_DATA.durationSeconds);
  const active = activeSceneAt(t);
  let flashOpacity = 0;

  for (const scene of KIT_DATA.scenes) {
    const el = sceneEls.get(scene.id);
    if (!el) continue;
    const isActive = active && scene.id === active.id;
    el.classList.toggle("is-visible", Boolean(isActive));
    if (!isActive) continue;

    const localT = Math.max(0, t - scene.startSeconds);
    const sceneDur = Math.max(0.5, scene.endSeconds - scene.startSeconds);
    const transDur = Math.min(0.34, sceneDur * 0.32);
    const u = transDur > 0 ? easeOutCubic(localT / transDur) : 1;

    // Scene transitionIn
    el.style.opacity = "1";
    el.style.clipPath = "none";
    let baseScale = 1;
    let baseShiftY = 0;
    if (localT < transDur) {
      if (scene.transitionIn === "slash") {
        const edge = Math.round(u * 130);
        el.style.clipPath = \`polygon(0 0, \${edge}% 0, \${Math.max(0, edge - 24)}% 100%, 0 100%)\`;
      } else if (scene.transitionIn === "monolith") {
        el.style.opacity = String(clamp(u, 0.05, 1));
        baseShiftY = (1 - u) * 28;
      } else if (scene.transitionIn === "flash-cut") {
        flashOpacity = Math.max(flashOpacity, Math.pow(1 - localT / transDur, 2) * 0.62);
      } else if (scene.transitionIn === "zoom-slam") {
        baseScale = 1 + (1 - u) * 0.12;
      } else if (scene.transitionIn === "fade") {
        el.style.opacity = String(clamp(u, 0.05, 1));
      }
    }

    // Damped beat recoil on camera-rig
    const recoil = scene.allowPause
      ? { x: 0, y: 0, rotation: 0, scale: 1, energy: 0 }
      : beatRecoil(t, beats.hits, scene.beatIntensity);
    const rig = el.querySelector(".camera-rig");
    if (rig) {
      const totalScale = recoil.scale * baseScale;
      const totalY = recoil.y + baseShiftY;
      rig.style.transform = \`translate3d(\${recoil.x.toFixed(2)}px, \${totalY.toFixed(2)}px, 0) scale(\${totalScale.toFixed(4)}) rotate(\${recoil.rotation.toFixed(3)}deg)\`;
      rig.style.filter =
        recoil.energy > 0.04
          ? \`contrast(\${(1 + recoil.energy * 0.14).toFixed(3)}) brightness(\${(1 + recoil.energy * 0.1).toFixed(3)})\`
          : "none";
    }

    // Multi-plate montage switching + focal-aware alignment + zoom push
    if (scene.plates.length > 0) {
      let currentPlate = scene.plates[0];
      for (const pw of scene.plates) {
        if (t >= pw.startSeconds && t <= pw.endSeconds + 0.001) currentPlate = pw;
      }
      const plateEls = el.querySelectorAll(".plate-item");
      for (const plateEl of plateEls) {
        const idx = Number(plateEl.dataset.plateIndex);
        const on = idx === currentPlate.index;
        plateEl.classList.toggle("is-active", on);
        if (on) {
          const pDur = Math.max(0.25, currentPlate.endSeconds - currentPlate.startSeconds);
          const pProgress = clamp((t - currentPlate.startSeconds) / pDur, 0, 1);
          const pScale = 1.09 - 0.06 * easeOutCubic(pProgress);
          plateEl.style.transform = \`scale(\${pScale.toFixed(4)})\`;
          if (idx > 0 && t - currentPlate.startSeconds < 0.16) {
            flashOpacity = Math.max(flashOpacity, (1 - (t - currentPlate.startSeconds) / 0.16) * 0.42);
          }
          const caption = el.querySelector(".plate-caption");
          if (caption && plateEl.dataset.plateLabel) {
            caption.textContent = plateEl.dataset.plateLabel;
          }
        }
      }
      if (scene.archetype === "plate-montage" || scene.archetype === "hero-monolith") {
        const stage = el.querySelector(".scene-stage");
        const headline = el.querySelector(".headline");
        if (stage && currentPlate.align) {
          stage.className = \`scene-stage align-\${currentPlate.align}\`;
          stage.dataset.align = currentPlate.align;
        }
        if (headline && currentPlate.maxWidthPct) {
          headline.style.maxWidth = \`\${currentPlate.maxWidthPct}%\`;
        }
      }
    }

    // Metallic sheen sweep on cards/headlines
    const sheenEl = el.querySelector(".card-sheen");
    if (sheenEl) {
      const sheenU = clamp((localT - 0.12) / 0.65, 0, 1);
      const sheenLeft = -48 + sheenU * 176;
      sheenEl.style.left = \`\${sheenLeft.toFixed(1)}%\`;
    }

    // Tactical route SVG stroke-dashoffset progression & waypoint lighting
    if (scene.archetype === "tactical-route") {
      const progress = clamp(localT / Math.max(0.4, sceneDur * 0.82), 0, 1);
      for (const pathEl of el.querySelectorAll(".route-path-main, .route-path-glow")) {
        const total = Number(pathEl.dataset.totalLength || 0);
        pathEl.style.strokeDashoffset = String(Math.round(total * (1 - easeOutCubic(progress))));
      }
      for (const nodeEl of el.querySelectorAll(".route-node")) {
        const threshold = Number(nodeEl.dataset.threshold || 0);
        nodeEl.classList.toggle("is-lit", progress + 0.02 >= threshold);
      }
    }

    // Chronological timeline spine & cards
    if (scene.archetype === "timeline-chronicle") {
      const progress = clamp(localT / Math.max(0.4, sceneDur * 0.78), 0, 1);
      const fill = el.querySelector(".timeline-spine-fill");
      if (fill) fill.style.width = \`\${(easeOutCubic(progress) * 100).toFixed(1)}%\`;
      for (const cardEl of el.querySelectorAll(".timeline-card")) {
        const threshold = Number(cardEl.dataset.threshold || 0);
        cardEl.classList.toggle("is-lit", progress + 0.06 >= threshold);
      }
    }

    // Sequential science mechanism diagram steps
    if (scene.archetype === "diagram-steps") {
      const progress = clamp(localT / Math.max(0.4, sceneDur * 0.78), 0, 1);
      for (const stepEl of el.querySelectorAll(".diagram-step, .diagram-connector")) {
        const threshold = Number(stepEl.dataset.threshold || 0);
        stepEl.classList.toggle("is-lit", progress + 0.06 >= threshold);
      }
    }

    // L2 controlled custom slot deterministic progress variable
    const slotStage = el.querySelector(".custom-slot-stage");
    if (slotStage) {
      slotStage.style.setProperty("--scene-progress", clamp(localT / sceneDur, 0, 1).toFixed(4));
    }

    // Subtitle gentle entry
    const subP = el.querySelector(".subtitles p");
    if (subP) {
      const subU = easeOutCubic(localT / Math.min(0.2, sceneDur * 0.25));
      subP.style.opacity = String(clamp(subU, 0.08, 1));
      subP.style.transform = \`translateY(\${((1 - subU) * 10).toFixed(1)}px)\`;
    }

    const accent = getComputedStyle(el).getPropertyValue("--accent").trim() || "#eab76f";
    if (vignetteEl) vignetteEl.style.opacity = String(clamp(0.16 + recoil.energy * 0.45, 0.14, 0.72));
    if (beamEl) {
      beamEl.style.setProperty("--accent", accent);
      beamEl.style.opacity = String(clamp(recoil.energy * 0.7, 0, 0.75));
    }
    if (ctx) {
      renderDeterministicFx(
        ctx,
        KIT_DATA.width,
        KIT_DATA.height,
        t,
        beats.hits,
        beats.soft,
        accent,
        scene.fxMode,
        safeBottomPx,
      );
    }
  }

  if (flashEl) flashEl.style.opacity = String(clamp(flashOpacity, 0, 0.65));
}

function createTimeline() {
  if (typeof window.gsap !== "undefined" && typeof window.gsap.timeline === "function") {
    const tl = window.gsap.timeline({ paused: true });
    tl.to({}, { duration: KIT_DATA.durationSeconds }, 0);
    tl.eventCallback("onUpdate", () => renderAt(tl.time()));
    const origTime = tl.time.bind(tl);
    tl.time = function (...args) {
      const result = origTime(...args);
      if (args.length > 0) renderAt(origTime());
      return result;
    };
    return tl;
  }
  let current = 0;
  return {
    duration: () => KIT_DATA.durationSeconds,
    totalDuration: () => KIT_DATA.durationSeconds,
    pause: () => {},
    play: () => {},
    progress(value) {
      if (value === undefined) return KIT_DATA.durationSeconds > 0 ? current / KIT_DATA.durationSeconds : 0;
      current = clamp(value, 0, 1) * KIT_DATA.durationSeconds;
      renderAt(current);
      return this;
    },
    time(value) {
      if (value === undefined) return current;
      current = clamp(Number(value) || 0, 0, KIT_DATA.durationSeconds);
      renderAt(current);
      return this;
    },
  };
}

const timeline = createTimeline();
renderAt(0);
window.__timelines ||= {};
window.__timelines.main = timeline;
window.__timelines.engraving = timeline;
window.__mewqKitMeta = KIT_DATA;
window.__mewqSeek = (seconds) => {
  timeline.time(seconds);
  renderAt(seconds);
};
`;

  const storyboard = {
    title: episode.title,
    scenes: normalizedScenes.map(({ scene, startSeconds, endSeconds }) => ({
      id: scene.id,
      title: scene.title,
      caption: scene.subtitle,
      startSeconds,
      endSeconds,
    })),
  };

  const finalHtml = standaloneInline
    ? `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(episode.title)}</title>
  <style>${css}</style>
</head>
<body>
  <main data-composition-id="main" data-kit-id="${escapeHtml(kit.id)}" data-kit-version="${kit.version}" data-theme="${visualTheme}" data-start="0" data-width="${width}" data-height="${height}" data-duration="${durationSeconds}" class="${portrait ? "portrait" : "landscape"}"${episode.accent ? ` style="--accent: ${episode.accent};"` : ""}>
${sceneHtmlBlocks.join("\n")}
    <div id="cut-flash" aria-hidden="true"></div>
    <canvas id="fx-canvas" width="${width}" height="${height}" aria-hidden="true"></canvas>
    <div id="pressure-vignette" aria-hidden="true"></div>
    <div id="beam-border" class="beam-border" aria-hidden="true"></div>
  </main>
  <script src="./mewq-gsap.min.js"></script>
  <script>
${script
  .replace("export function beatRecoil", "function beatRecoil")
  .replace("const beats = await loadBeatCues();", "const beats = { hits: KIT_DATA.hits, soft: KIT_DATA.soft };")}
  </script>
</body>
</html>
`
    : html;

  return {
    html: finalHtml,
    css,
    script,
    durationSeconds,
    width,
    height,
    storyboard,
    episodeJson: `${JSON.stringify(episode, null, 2)}\n`,
    copiedFonts,
  };
}

const COVER_DIMENSIONS: Readonly<Record<MotionCoverRatio, { readonly width: number; readonly height: number }>> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "3:4": { width: 900, height: 1200 },
};

export interface CompileMotionStyleKitCoverInput {
  readonly kit: MotionStyleKitManifest;
  readonly title: string;
  readonly subtitle?: string;
  readonly kicker?: string;
  readonly ratio: MotionCoverRatio;
  readonly paletteId?: MotionStyleKitPaletteId;
  readonly accent?: string;
  readonly imageSrc?: string;
  readonly focalBox?: MotionEpisodeFocalBox;
  readonly layout?: "bottom" | "center";
  readonly fonts?: MotionFontFiles;
}

export interface CompiledMotionStyleKitCover {
  readonly html: string;
  readonly width: number;
  readonly height: number;
  readonly copiedFonts: ReadonlyArray<CompiledMotionFontAsset>;
}

/**
 * Compiles a same-token standalone cover.html using the exact Style Kit palette,
 * typography, locked font faces, visual theme ornaments, and focal framing.
 */
export function compileMotionStyleKitCover(
  input: CompileMotionStyleKitCoverInput,
): CompiledMotionStyleKitCover {
  const { kit, ratio, fonts } = input;
  const { width, height } = COVER_DIMENSIONS[ratio];
  const portrait = height > width;
  const square = width === height;
  const palette =
    kit.palettes.find((item) => item.id === input.paletteId) ?? kit.palettes[0]!;
  const accent = input.accent ?? palette.accent;
  const light = isLightHex(palette.background);
  const visualTheme: MotionStyleKitVisualTheme = kit.visualTheme ?? "dark-engraving";
  const { copiedFonts, fontFaceCss } = buildFontAssets(fonts);

  const padX = Math.round(width * 0.08);
  const padY = Math.round(height * 0.08);
  const usableW = width - padX * 2;
  const titleWrapped = renderWrappedHtml(input.title, portrait ? 16 : square ? 18 : 24, portrait ? 3 : 2);
  const titlePx = computeFittedFontSize(
    titleWrapped.lines,
    usableW,
    Math.round(Math.min(width, height) * 0.052),
    Math.round(Math.min(width, height) * 0.11),
  );
  const subtitleText = input.subtitle?.trim();
  const subtitleWrapped = subtitleText
    ? renderWrappedHtml(subtitleText, portrait ? 26 : 38, 2)
    : null;
  const subtitlePx = subtitleWrapped
    ? computeFittedFontSize(
        subtitleWrapped.lines,
        usableW,
        Math.round(Math.min(width, height) * 0.028),
        Math.round(Math.min(width, height) * 0.044),
      )
    : 28;
  const objectPosition = input.focalBox
    ? `${((input.focalBox.x + input.focalBox.width / 2) * 100).toFixed(1)}% ${((input.focalBox.y + input.focalBox.height / 2) * 100).toFixed(1)}%`
    : "50% 38%";
  const alignCenter = input.layout === "center";
  const kicker = input.kicker?.trim() || kit.name.split("·")[0]?.trim() || "";

  const backdropCss =
    visualTheme === "science-infographic"
      ? `radial-gradient(circle, color-mix(in srgb, var(--accent) 20%, transparent) 1.5px, transparent 1.5px) 0 0 / 30px 30px, linear-gradient(155deg, var(--surface) 0%, var(--bg) 70%, var(--scrim) 100%)`
      : visualTheme === "travel-postcard"
        ? `repeating-linear-gradient(135deg, transparent 0 18px, color-mix(in srgb, var(--accent) 8%, transparent) 19px 20px), radial-gradient(ellipse at 78% 24%, color-mix(in srgb, var(--accent) 26%, var(--surface)), var(--bg) 70%, var(--scrim) 100%)`
        : `repeating-linear-gradient(124deg, transparent 0 6px, color-mix(in srgb, var(--accent) 16%, transparent) 7px 8px), radial-gradient(ellipse at 70% 34%, color-mix(in srgb, var(--accent) 28%, var(--surface)), var(--bg) 62%, var(--scrim) 100%)`;

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(input.title)}</title>
  <style>
${fontFaceCss ? `${fontFaceCss}\n` : ""}* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; }
:root {
  --bg: ${palette.background};
  --surface: ${palette.surface};
  --fg: ${palette.foreground};
  --accent: ${accent};
  --scrim: ${palette.scrim};
  --muted: ${palette.muted};
  --font-display: ${kit.typography.displayFamily};
  --font-body: ${kit.typography.bodyFamily};
  --font-mono: ${kit.typography.monoFamily};
}
.cover {
  position: relative;
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  background: ${backdropCss};
  color: var(--fg);
  font-family: var(--font-body);
}
.cover-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: ${objectPosition};
}
.cover-scrim {
  position: absolute;
  inset: 0;
  background: ${
    light
      ? `linear-gradient(180deg, color-mix(in srgb, var(--bg) 25%, transparent) 0%, color-mix(in srgb, var(--bg) 45%, transparent) 46%, color-mix(in srgb, var(--bg) 94%, transparent) 100%)`
      : alignCenter
        ? `radial-gradient(ellipse at 50% 48%, color-mix(in srgb, var(--scrim) 55%, transparent), color-mix(in srgb, var(--scrim) 90%, transparent) 100%)`
        : `linear-gradient(180deg, color-mix(in srgb, var(--scrim) 26%, transparent) 0%, transparent 34%, color-mix(in srgb, var(--scrim) 84%, transparent) 68%, color-mix(in srgb, var(--scrim) 96%, transparent) 100%)`
  };
}
.cover-frame {
  position: absolute;
  inset: ${Math.round(Math.min(width, height) * 0.032)}px;
  border: ${visualTheme === "travel-postcard" ? "2px dashed" : "1.5px solid"} color-mix(in srgb, var(--accent) 52%, transparent);
  pointer-events: none;
}
.cover-content {
  position: absolute;
  inset: ${padY}px ${padX}px;
  display: flex;
  flex-direction: column;
  justify-content: ${alignCenter ? "center" : "flex-end"};
  align-items: ${alignCenter ? "center" : "flex-start"};
  text-align: ${alignCenter ? "center" : "left"};
  gap: ${Math.round(Math.min(width, height) * 0.022)}px;
}
.cover-rule {
  width: ${Math.round(width * 0.11)}px;
  height: ${Math.max(4, Math.round(height * 0.006))}px;
  background: var(--accent);
}
.cover-kicker {
  display: inline-block;
  padding: 6px 14px;
  border: 1px solid color-mix(in srgb, var(--accent) 62%, transparent);
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  color: var(--accent);
  font: 700 ${Math.max(18, Math.round(Math.min(width, height) * 0.024))}px/1.2 var(--font-mono);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.cover-title {
  margin: 0;
  color: var(--fg);
  font-family: var(--font-display);
  font-size: ${titlePx}px;
  font-weight: 800;
  line-height: 1.12;
  ${light ? "" : "text-shadow: 0 8px 28px rgba(0, 0, 0, 0.85), 0 0 28px color-mix(in srgb, var(--accent) 30%, transparent);"}
}
.cover-subtitle {
  margin: 0;
  max-width: ${alignCenter ? "92%" : "96%"};
  color: ${light ? "var(--muted)" : "var(--fg)"};
  opacity: ${light ? "1" : "0.9"};
  font-family: var(--font-body);
  font-size: ${subtitlePx}px;
  font-weight: 600;
  line-height: 1.35;
}
  </style>
</head>
<body>
  <div class="cover" data-kit-id="${escapeHtml(kit.id)}" data-kit-version="${kit.version}" data-theme="${visualTheme}" data-ratio="${ratio}">
    ${input.imageSrc ? `<img class="cover-bg" src="${escapeHtml(input.imageSrc)}" alt="">` : ""}
    <div class="cover-scrim" aria-hidden="true"></div>
    <div class="cover-frame" aria-hidden="true"></div>
    <div class="cover-content">
      <div class="cover-rule" aria-hidden="true"></div>
      ${kicker ? `<span class="cover-kicker">${escapeHtml(kicker)}</span>` : ""}
      <h1 class="cover-title">${titleWrapped.html}</h1>
      ${subtitleWrapped ? `<p class="cover-subtitle">${subtitleWrapped.html}</p>` : ""}
    </div>
  </div>
</body>
</html>
`;

  return { html, width, height, copiedFonts };
}
