// @effect-diagnostics nodeBuiltinImport:off -- Style QA verifies local files, serves an ephemeral loopback folder for Playwright DOM checks, and runs FFmpeg analysis.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import {
  MOTION_FPS,
  MotionStyleQaReport,
  type MotionEpisodeSpec,
  type MotionStyleKitManifest,
  type MotionStyleQaFrameSample,
  type MotionStyleQaGateStatus,
  type MotionStyleQaIssue,
} from "@t3tools/contracts";
import { alignMotionBeatToFrame, findNearestMotionBeat } from "@t3tools/shared/motionBeats";
import { validateMotionEpisodeStatic } from "@t3tools/shared/motionStyleKitRuntime";
import * as Schema from "effect/Schema";

import { inspectMotionExportQuality } from "./MotionExportQuality.ts";
import { analyzeMotionFrames } from "./MotionFrameAnalysis.ts";
import { motionBrowserExecutable } from "./MotionToolchain.ts";

const decodeQaReport = Schema.decodeUnknownSync(MotionStyleQaReport);

interface MotionStyleQaGateInput {
  readonly kit: MotionStyleKitManifest;
  readonly episode: MotionEpisodeSpec;
  readonly projectRoot?: string;
  readonly htmlPath?: string;
  readonly videoPath?: string;
  readonly durationSeconds?: number;
  readonly contactSheetOutputPath?: string;
  readonly beats?: {
    readonly hits: readonly number[];
    readonly soft?: readonly number[];
  };
  readonly signal?: AbortSignal;
  readonly browserExecutable?: string | null;
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".ttc": "font/collection",
};

function clipText(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, Math.max(1, max - 1))}…`;
}

function summarizeGateStatus(
  issues: readonly MotionStyleQaIssue[],
  gate: 1 | 2 | 3 | 4,
): MotionStyleQaGateStatus {
  const relevant = issues.filter((item) => item.gate === gate);
  if (relevant.some((item) => item.severity === "block")) return "block";
  if (relevant.some((item) => item.severity === "warn")) return "warn";
  return "pass";
}

function isOutsideRoot(realRoot: string, targetPath: string): boolean {
  const relative = NodePath.relative(realRoot, targetPath);
  return (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${NodePath.sep}`) ||
    NodePath.isAbsolute(relative)
  );
}

function safeMotionBrowserExecutable(): string | undefined {
  try {
    return motionBrowserExecutable();
  } catch {
    return undefined;
  }
}

function sceneAtTime(episode: MotionEpisodeSpec, timeSeconds: number): string | undefined {
  for (let i = 0; i < episode.scenes.length; i++) {
    const scene = episode.scenes[i]!;
    if (
      timeSeconds >= scene.startSeconds - 0.001 &&
      (timeSeconds < scene.endSeconds || i === episode.scenes.length - 1)
    ) {
      return scene.id;
    }
  }
  return episode.scenes[0]?.id;
}

async function runGate1Schema(
  episode: MotionEpisodeSpec,
  kit: MotionStyleKitManifest,
  projectRoot?: string,
): Promise<MotionStyleQaIssue[]> {
  const issues: MotionStyleQaIssue[] = [...validateMotionEpisodeStatic(episode, kit)];
  const validFx = new Set(kit.fxModes);
  const validTransitions = new Set(kit.transitions);

  for (const scene of episode.scenes) {
    if (scene.fxMode && !validFx.has(scene.fxMode)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "unknown-fx-mode",
        sceneId: scene.id,
        message: `FX mode "${scene.fxMode}" is not declared in ${kit.id}@v${kit.version}.`,
        fixHint: `Choose one of: ${kit.fxModes.join(", ")}.`,
      });
    }
    if (scene.transitionIn && !validTransitions.has(scene.transitionIn)) {
      issues.push({
        gate: 1,
        severity: "block",
        code: "unknown-transition",
        sceneId: scene.id,
        message: `Transition "${scene.transitionIn}" is not declared in ${kit.id}@v${kit.version}.`,
        fixHint: `Choose one of: ${kit.transitions.join(", ")}.`,
      });
    }
  }

  if (projectRoot) {
    const realRoot = await NodeFSP.realpath(projectRoot);
    for (const scene of episode.scenes) {
      for (const plate of scene.plates ?? []) {
        const rawPath = plate.imagePath;
        const candidate = NodePath.resolve(realRoot, rawPath);
        if (
          NodePath.isAbsolute(rawPath) ||
          /^[a-z]:/i.test(rawPath) ||
          rawPath.includes("\0") ||
          isOutsideRoot(realRoot, candidate)
        ) {
          issues.push({
            gate: 1,
            severity: "block",
            code: "plate-path-outside-workspace",
            sceneId: scene.id,
            message: clipText(`Plate image path "${rawPath}" escapes the project workspace.`, 400),
            fixHint: "Use a project-relative image path inside the project root.",
          });
          continue;
        }
        try {
          const realCandidate = await NodeFSP.realpath(candidate);
          const stat = await NodeFSP.lstat(realCandidate);
          if (isOutsideRoot(realRoot, realCandidate) || !stat.isFile()) {
            issues.push({
              gate: 1,
              severity: "block",
              code: "plate-path-outside-workspace",
              sceneId: scene.id,
              message: clipText(
                `Plate image "${rawPath}" is not a regular file inside the project workspace.`,
                400,
              ),
              fixHint:
                "Point plates[].imagePath to an existing regular image file inside the project.",
            });
          }
        } catch {
          issues.push({
            gate: 1,
            severity: "block",
            code: "plate-file-missing",
            sceneId: scene.id,
            message: clipText(`Plate image "${rawPath}" does not exist on disk.`, 400),
            fixHint: "Generate or place the image inside the project before rendering.",
          });
        }
      }
    }
  }

  return issues;
}

async function startStaticDirServer(rootDir: string): Promise<{
  readonly port: number;
  readonly close: () => Promise<void>;
}> {
  const realRoot = await NodeFSP.realpath(rootDir);
  const server = NodeHttp.createServer((req, res) => {
    const reqUrl = (req.url ?? "/").split("?")[0] ?? "/";
    let decoded = "/";
    try {
      decoded = decodeURIComponent(reqUrl);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const rel = decoded.replace(/^\/+/, "");
    const target = NodePath.resolve(realRoot, rel);
    if (target !== realRoot && isOutsideRoot(realRoot, target)) {
      res.writeHead(403).end();
      return;
    }
    NodeFS.stat(target, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404).end();
        return;
      }
      const ext = NodePath.extname(target).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream" });
      NodeFS.createReadStream(target).pipe(res);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

interface DomProbeResult {
  readonly code: string;
  readonly severity: "block" | "warn";
  readonly selector?: string;
  readonly message: string;
  readonly fixHint: string;
}

interface BrowserRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface BrowserElement {
  readonly tagName: string;
  readonly classList: Iterable<string>;
  readonly clientWidth: number;
  readonly scrollWidth: number;
  getBoundingClientRect(): BrowserRect;
  getAttribute(name: string): string | null;
  querySelector(selector: string): BrowserElement | null;
  querySelectorAll(selector: string): Iterable<BrowserElement>;
  contains(other: BrowserElement): boolean;
}

interface BrowserGlobals {
  readonly __timelines?: {
    readonly main?: { time: (t: number) => void };
    readonly engraving?: { time: (t: number) => void };
  };
  readonly __mewqSeek?: (t: number) => void;
  readonly __mewqKitMeta?: {
    readonly scenes?: ReadonlyArray<{
      readonly id: string;
      readonly midSeconds: number;
      readonly plates?: ReadonlyArray<{
        readonly index: number;
        readonly startSeconds: number;
        readonly endSeconds: number;
      }>;
    }>;
  };
  readonly document: {
    readonly body: BrowserElement & { readonly offsetHeight: number };
    readonly fonts?: Iterable<{ readonly family: string; readonly status: string }> & {
      readonly ready: Promise<unknown>;
    };
    getElementById(id: string): BrowserElement | null;
  };
  getComputedStyle(el: BrowserElement): {
    readonly display: string;
    readonly visibility: string;
    readonly opacity: string;
  };
}

async function runGate2Layout(
  episode: MotionEpisodeSpec,
  kit: MotionStyleKitManifest,
  htmlPath: string,
  browserExecutable: string,
): Promise<MotionStyleQaIssue[]> {
  const issues: MotionStyleQaIssue[] = [];
  const dir = NodePath.dirname(htmlPath);
  const entry = NodePath.basename(htmlPath);
  const server = await startStaticDirServer(dir);
  const load = NodeModule.createRequire(import.meta.url);
  const { chromium } = load("playwright-core") as typeof import("playwright-core");

  const portrait = episode.ratio === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const safeZone = kit.safeZones[episode.ratio];

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({
      executablePath: browserExecutable,
      headless: true,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.port}/${encodeURIComponent(entry)}`, {
      waitUntil: "load",
      timeout: 20_000,
    });

    await page
      .waitForFunction(
        () => {
          const g = globalThis as unknown as BrowserGlobals;
          return Boolean(g.__timelines?.main ?? g.__timelines?.engraving);
        },
        undefined,
        { timeout: 5_000 },
      )
      .catch(() => undefined);

    const fontErrors = await page.evaluate(async () => {
      const g = globalThis as unknown as BrowserGlobals;
      if (!g.document.fonts) return [] as string[];
      await g.document.fonts.ready;
      const failed: string[] = [];
      for (const face of g.document.fonts) {
        if (face.status === "error") failed.push(face.family);
      }
      return [...new Set(failed)];
    });
    for (const family of fontErrors) {
      issues.push({
        gate: 2,
        severity: "warn",
        code: "font-load-failed",
        message: clipText(`Locked font face "${family}" failed to load in Chromium.`, 400),
        fixHint: "Provide a valid .woff2, .ttf, or .otf font file under the packaged fonts folder.",
      });
    }

    const kitMeta = await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      return g.__mewqKitMeta ?? null;
    });

    const seenKeys = new Set<string>();
    for (const scene of episode.scenes) {
      const metaScene = kitMeta?.scenes?.find((entryScene) => entryScene.id === scene.id);
      const probeTimes: number[] = [
        alignMotionBeatToFrame((scene.startSeconds + scene.endSeconds) / 2, MOTION_FPS),
      ];
      if (metaScene?.plates && metaScene.plates.length > 1) {
        for (const plate of metaScene.plates) {
          const mid = alignMotionBeatToFrame(
            (plate.startSeconds + plate.endSeconds) / 2,
            MOTION_FPS,
          );
          if (!probeTimes.some((existing) => Math.abs(existing - mid) < 0.04)) {
            probeTimes.push(mid);
          }
        }
      }

      for (const probeTime of probeTimes) {
        const findings = await page.evaluate(
          ({ sceneId, timeSec, stageW, stageH, safe }) => {
            const g = globalThis as unknown as BrowserGlobals;
            if (typeof g.__mewqSeek === "function") {
              g.__mewqSeek(timeSec);
            } else {
              const tl = g.__timelines?.main ?? g.__timelines?.engraving;
              if (tl && typeof tl.time === "function") tl.time(timeSec);
            }
            void g.document.body.offsetHeight;

            const results: DomProbeResult[] = [];
            const root = g.document.getElementById(`scene-${sceneId}`) ?? g.document.body;
            const safeRect = {
              left: safe.left,
              top: safe.top,
              right: stageW - safe.right,
              bottom: stageH - safe.bottom,
            };

            const isVisible = (el: BrowserElement) => {
              const style = g.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") return false;
              if (Number(style.opacity) <= 0.05) return false;
              const rect = el.getBoundingClientRect();
              return rect.width > 0.5 && rect.height > 0.5;
            };

            const describeSelector = (el: BrowserElement): string => {
              const tag = el.tagName.toLowerCase();
              const cls = [...el.classList]
                .filter((name) => !name.startsWith("is-") && !name.startsWith("align-"))
                .slice(0, 2)
                .map((name) => `.${name}`)
                .join("");
              return `#scene-${sceneId} ${cls ? `${tag}${cls}` : tag}`.slice(0, 120);
            };

            const overlapArea = (
              a: { left: number; top: number; right: number; bottom: number },
              b: { left: number; top: number; right: number; bottom: number },
            ) => {
              const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
              const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
              return x * y;
            };

            // 1. Text overflow check (scrollWidth > clientWidth + 2)
            const textEls = [
              ...root.querySelectorAll(
                "h1, h2, .kicker, .versus-label, .versus-value, .versus-verdict, .monument-note, .quote-attribution, .plate-caption, .timeline-year, .timeline-title, .timeline-detail, .diagram-step-title, .diagram-step-detail, .diagram-metric, .postcard-location, .postcard-signoff, .custom-slot-caption, .subtitles p",
              ),
            ];
            for (const el of textEls) {
              if (!isVisible(el)) continue;
              if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
                results.push({
                  code: "text-overflow",
                  severity: "block",
                  selector: describeSelector(el),
                  message: `Text overflow detected in ${describeSelector(el)} (scrollWidth=${el.scrollWidth}px > clientWidth=${el.clientWidth}px).`,
                  fixHint:
                    "Shorten copy or adjust line wrapping so text fits inside its container.",
                });
              }
            }

            // 2. Safe-zone boundary check
            const contentBlocks = [
              ...root.querySelectorAll(
                ".headline, .versus-card, .route-stage, .timeline-stage, .diagram-stage, .postcard-card, .custom-slot-stage, .monument-card, .quote-card, .plate-caption, .subtitles p",
              ),
            ].filter(isVisible);

            for (const el of contentBlocks) {
              const rect = el.getBoundingClientRect();
              if (
                rect.left < safeRect.left - 2 ||
                rect.top < safeRect.top - 2 ||
                rect.right > safeRect.right + 2 ||
                rect.bottom > safeRect.bottom + 2
              ) {
                results.push({
                  code: "safe-zone-breach",
                  severity: "block",
                  selector: describeSelector(el),
                  message: `Element ${describeSelector(el)} (${Math.round(rect.left)},${Math.round(rect.top)}..${Math.round(rect.right)},${Math.round(rect.bottom)}) breaches the safe zone (${safeRect.left},${safeRect.top}..${safeRect.right},${safeRect.bottom}).`,
                  fixHint:
                    "Keep headlines, cards, and subtitles strictly inside the kit safe zone.",
                });
              }
            }

            // 3. Title/foreground vs subtitle AABB overlap check
            const subtitleEl = root.querySelector(".subtitles p");
            if (subtitleEl && isVisible(subtitleEl)) {
              const subRect = subtitleEl.getBoundingClientRect();
              const foregroundBlocks = contentBlocks.filter((el) => el !== subtitleEl);
              for (const fg of foregroundBlocks) {
                if (fg.contains(subtitleEl) || subtitleEl.contains(fg)) continue;
                const fgRect = fg.getBoundingClientRect();
                if (overlapArea(fgRect, subRect) > 0) {
                  results.push({
                    code: "title-subtitle-overlap",
                    severity: "block",
                    selector: describeSelector(fg),
                    message: `Foreground block ${describeSelector(fg)} overlaps the subtitle band.`,
                    fixHint:
                      "Shorten title/card content or reposition the block above the subtitle reserve.",
                  });
                }
              }
            }

            // 4. Active plate focal-box occlusion check (>= 5% overlap)
            const activePlates = [...root.querySelectorAll("[data-focal-box]")].filter(isVisible);
            for (const plateEl of activePlates) {
              const parts = (plateEl.getAttribute("data-focal-box") ?? "")
                .split(",")
                .map((part: string) => Number(part.trim()));
              if (parts.length !== 4 || parts.some((num: number) => !Number.isFinite(num)))
                continue;
              const [fx, fy, fw, fh] = parts as [number, number, number, number];
              const focalRect = {
                left: fx * stageW,
                top: fy * stageH,
                right: (fx + fw) * stageW,
                bottom: (fy + fh) * stageH,
              };
              const focalArea =
                (focalRect.right - focalRect.left) * (focalRect.bottom - focalRect.top);
              if (focalArea <= 0) continue;
              for (const fg of contentBlocks) {
                const fgRect = fg.getBoundingClientRect();
                const ratio = overlapArea(fgRect, focalRect) / focalArea;
                if (ratio >= 0.05) {
                  results.push({
                    code: "focal-box-occlusion",
                    severity: "block",
                    selector: describeSelector(fg),
                    message: `${describeSelector(fg)} occludes ${Math.round(ratio * 100)}% of the plate focal box (threshold 5%).`,
                    fixHint:
                      "Move the headline/card away from the plate focalBox or adjust focalBox framing so faces stay unobstructed.",
                  });
                }
              }
            }

            return results;
          },
          {
            sceneId: scene.id,
            timeSec: probeTime,
            stageW: width,
            stageH: height,
            safe: safeZone,
          },
        );

        for (const item of findings) {
          const dedupeKey = `${item.code}:${scene.id}:${item.selector ?? ""}`;
          if (seenKeys.has(dedupeKey)) continue;
          seenKeys.add(dedupeKey);
          issues.push({
            gate: 2,
            severity: item.severity,
            code: item.code,
            sceneId: scene.id,
            timeSeconds: probeTime,
            ...(item.selector ? { selector: clipText(item.selector, 120) } : {}),
            message: clipText(item.message, 400),
            fixHint: clipText(item.fixHint, 400),
          });
        }
      }
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await server.close();
  }

  return issues;
}

function selectMidpointFrames(episode: MotionEpisodeSpec, durationSeconds: number): number[] {
  const maxFrame = Math.max(0, Math.floor(durationSeconds * MOTION_FPS) - 1);
  const scenes = episode.scenes;
  const chosenScenes =
    scenes.length <= 12
      ? scenes
      : Array.from({ length: 12 }, (_, idx) => {
          const mapped = Math.min(scenes.length - 1, Math.floor((idx * scenes.length) / 12));
          return scenes[mapped]!;
        });
  const frames = new Set<number>();
  for (const scene of chosenScenes) {
    const mid = (scene.startSeconds + scene.endSeconds) / 2;
    const frame = Math.min(maxFrame, Math.max(0, Math.round(mid * MOTION_FPS)));
    frames.add(frame);
  }
  if (frames.size === 0) frames.add(0);
  return [...frames].sort((a, b) => a - b).slice(0, 12);
}

async function runGate3Fingerprint(
  episode: MotionEpisodeSpec,
  kit: MotionStyleKitManifest,
  videoPath: string,
  durationSeconds: number,
  contactSheetOutputPath?: string,
  signal?: AbortSignal,
): Promise<{
  readonly issues: MotionStyleQaIssue[];
  readonly frameSamples: MotionStyleQaFrameSample[];
  readonly contactSheetPath?: string;
}> {
  const issues: MotionStyleQaIssue[] = [];
  const frames = selectMidpointFrames(episode, durationSeconds);
  const { imageBase64, samples } = await analyzeMotionFrames(videoPath, frames, signal);

  let contactSheetPath: string | undefined;
  if (contactSheetOutputPath) {
    await NodeFSP.mkdir(NodePath.dirname(contactSheetOutputPath), { recursive: true });
    await NodeFSP.writeFile(contactSheetOutputPath, Buffer.from(imageBase64, "base64"));
    contactSheetPath = contactSheetOutputPath;
  }

  const baseline = kit.baselineMetrics;
  const frameSamples: MotionStyleQaFrameSample[] = samples.map((sample) => ({
    frame: sample.frame,
    timeSeconds: Math.round((sample.frame / MOTION_FPS) * 1000) / 1000,
    meanLuma709_255: sample.meanLuma709_255,
    meanHsvSaturationPct: sample.meanHsvSaturationPct,
    lumaBelow26Pct: sample.lumaBelow26Pct,
    lumaAtLeast230Pct: sample.lumaAtLeast230Pct,
    edgeBlackPct: sample.edgeBlackPct,
  }));

  for (const sample of frameSamples) {
    const sceneId = sceneAtTime(episode, sample.timeSeconds);
    if (sample.meanLuma709_255 < baseline.meanLumaMin) {
      const severe = sample.meanLuma709_255 < Math.min(4, baseline.meanLumaMin * 0.5);
      issues.push({
        gate: 3,
        severity: severe ? "block" : "warn",
        code: severe ? "luma-too-dark" : "luma-below-baseline",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} mean luma (${sample.meanLuma709_255}) is below kit minimum (${baseline.meanLumaMin}).`,
        fixHint:
          "Increase dark engraving rim light or artwork visibility so the frame is not crushed black.",
      });
    }
    if (sample.meanLuma709_255 > baseline.meanLumaMax) {
      const severe = sample.meanLuma709_255 > baseline.meanLumaMax + 35;
      issues.push({
        gate: 3,
        severity: severe ? "block" : "warn",
        code: severe ? "luma-too-bright" : "luma-above-baseline",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} mean luma (${sample.meanLuma709_255}) exceeds kit maximum (${baseline.meanLumaMax}).`,
        fixHint: "Keep the background in deep obsidian charcoal rather than bright washes.",
      });
    }
    if (sample.lumaAtLeast230Pct > baseline.highlightMaxPct) {
      issues.push({
        gate: 3,
        severity: "block",
        code: "highlight-overexposed",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} highlights (${sample.lumaAtLeast230Pct}%) exceed kit cap (${baseline.highlightMaxPct}%).`,
        fixHint:
          "Reduce cut-flash intensity, bright fills, or overexposed source plate highlights.",
      });
    }
    if (baseline.shadowMinPct > 0 && sample.lumaBelow26Pct < baseline.shadowMinPct) {
      issues.push({
        gate: 3,
        severity: "warn",
        code: "shadow-too-shallow",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} deep shadow ratio (${sample.lumaBelow26Pct}%) is below kit floor (${baseline.shadowMinPct}%).`,
        fixHint:
          "Preserve dark charcoal negative space to match the style kit's visual baseline.",
      });
    }
    if (sample.meanHsvSaturationPct > baseline.saturationMaxPct) {
      issues.push({
        gate: 3,
        severity: "warn",
        code: "saturation-too-high",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} saturation (${sample.meanHsvSaturationPct}%) exceeds kit cap (${baseline.saturationMaxPct}%).`,
        fixHint: "Restrain color saturation to metallic engraving highlights over charcoal tones.",
      });
    }
    if ((sample.edgeBlackPct ?? 0) > 25) {
      issues.push({
        gate: 3,
        severity: "block",
        code: "edge-black-bleed",
        ...(sceneId ? { sceneId } : {}),
        timeSeconds: sample.timeSeconds,
        message: `Frame ${sample.frame} perimeter edge black ratio (${sample.edgeBlackPct}%) exceeds 25%, indicating camera-rig shake black border exposure.`,
        fixHint:
          "Ensure camera-rig has >=7% negative bleed and deep charcoal (#121010+) backdrop coverage.",
      });
    }
  }

  return { issues, frameSamples, ...(contactSheetPath ? { contactSheetPath } : {}) };
}

async function runGate4Technical(
  episode: MotionEpisodeSpec,
  videoPath: string,
  durationSeconds: number,
  beats?: { readonly hits: readonly number[]; readonly soft?: readonly number[] },
  signal?: AbortSignal,
): Promise<{
  readonly issues: MotionStyleQaIssue[];
  readonly integratedLufs?: number;
  readonly truePeakDbtp?: number;
}> {
  const issues: MotionStyleQaIssue[] = [];
  const exemptRanges = episode.scenes
    .filter((scene) => scene.allowPause === true)
    .map((scene) => ({ start: scene.startSeconds, end: scene.endSeconds }));

  const quality = await inspectMotionExportQuality(
    videoPath,
    durationSeconds,
    signal ?? new AbortController().signal,
    { exemptRanges },
  );

  let integratedLufs: number | undefined;
  let truePeakDbtp: number | undefined;

  if (quality.status === "unavailable") {
    issues.push({
      gate: 4,
      severity: "warn",
      code: "technical-check-unavailable",
      message: "FFmpeg export quality inspection did not complete for this video.",
      fixHint: "Verify ffmpeg is available and the output MP4 is readable.",
    });
  } else {
    integratedLufs = quality.integratedLufs;
    truePeakDbtp = quality.truePeakDbtp;
    if (truePeakDbtp !== undefined && truePeakDbtp > 0) {
      issues.push({
        gate: 4,
        severity: "block",
        code: "audio-clipping",
        message: `Audio true peak (${truePeakDbtp.toFixed(1)} dBTP) exceeds 0 dBTP clipping ceiling.`,
        fixHint: "Use the unboosted original soundtrack with no added gain.",
      });
    }
    for (const item of quality.issues) {
      const sceneId = sceneAtTime(episode, item.start);
      if (item.kind === "black") {
        issues.push({
          gate: 4,
          severity: "block",
          code: "black-screen",
          ...(sceneId ? { sceneId } : {}),
          timeSeconds: item.start,
          message: `Black screen detected from ${item.start}s to ${item.end}s.`,
          fixHint:
            "Ensure every scene renders active artwork and covers the timeline without gaps.",
        });
      } else if (item.kind === "freeze") {
        issues.push({
          gate: 4,
          severity: "warn",
          code: "freeze-frame",
          ...(sceneId ? { sceneId } : {}),
          timeSeconds: item.start,
          message: `Static frame detected from ${item.start}s to ${item.end}s.`,
          fixHint: "Add subtle motion or mark deliberate pause scenes with allowPause: true.",
        });
      } else {
        issues.push({
          gate: 4,
          severity: "warn",
          code: "audio-silence",
          ...(sceneId ? { sceneId } : {}),
          timeSeconds: item.start,
          message: `Audio silence detected from ${item.start}s to ${item.end}s.`,
          fixHint:
            "Check soundtrack alignment or mark deliberate breath scenes with allowPause: true.",
        });
      }
    }
  }

  if (beats && beats.hits.length > 0) {
    const tolerance = 2 / MOTION_FPS;
    for (let index = 1; index < episode.scenes.length; index++) {
      const scene = episode.scenes[index]!;
      const highImpact =
        (scene.beatIntensity ?? 0) >= 0.7 ||
        scene.archetype === "plate-montage" ||
        scene.archetype === "odds-versus-card";
      if (!highImpact) continue;
      const match = findNearestMotionBeat(scene.startSeconds, beats.hits, tolerance);
      if (!match) {
        const nearby = findNearestMotionBeat(scene.startSeconds, beats.hits, 1.5);
        issues.push({
          gate: 4,
          severity: "warn",
          code: "beat-cut-misaligned",
          sceneId: scene.id,
          timeSeconds: scene.startSeconds,
          message: `High-impact scene "${scene.id}" starts at ${scene.startSeconds}s, more than 2 frames off any strong beat.`,
          fixHint: nearby
            ? `Snap scene "${scene.id}" startSeconds to nearest strong beat ${alignMotionBeatToFrame(nearby.cue, MOTION_FPS)}s.`
            : "Align high-impact scene cuts to strong cues from beats.json.",
        });
      }
    }
  }

  return {
    issues,
    ...(integratedLufs !== undefined ? { integratedLufs } : {}),
    ...(truePeakDbtp !== undefined ? { truePeakDbtp } : {}),
  };
}

export async function runMotionStyleQaGate(
  input: MotionStyleQaGateInput,
): Promise<MotionStyleQaReport> {
  const {
    kit,
    episode,
    projectRoot,
    htmlPath,
    videoPath,
    durationSeconds,
    contactSheetOutputPath,
    beats,
    signal,
  } = input;
  const issues: MotionStyleQaIssue[] = [];

  // Gate 1: schema, static rules, and workspace plate paths
  const gate1Issues = await runGate1Schema(episode, kit, projectRoot);
  issues.push(...gate1Issues);
  const schemaStatus = summarizeGateStatus(gate1Issues, 1);

  // Gate 2: Playwright headless DOM layout & focal-box occlusion checks
  let layoutStatus: MotionStyleQaGateStatus = "skipped";
  if (htmlPath) {
    const browserPath =
      input.browserExecutable === null
        ? undefined
        : (input.browserExecutable ?? safeMotionBrowserExecutable());
    if (browserPath && NodeFS.statSync(browserPath, { throwIfNoEntry: false })?.isFile()) {
      const gate2Issues = await runGate2Layout(episode, kit, htmlPath, browserPath);
      issues.push(...gate2Issues);
      layoutStatus = summarizeGateStatus(gate2Issues, 2);
    }
  }

  // Gate 3: Visual fingerprint & contact sheet
  let fingerprintStatus: MotionStyleQaGateStatus = "skipped";
  let frameSamples: MotionStyleQaFrameSample[] | undefined;
  let contactSheetPath: string | undefined;
  if (videoPath && durationSeconds !== undefined && durationSeconds > 0) {
    const gate3 = await runGate3Fingerprint(
      episode,
      kit,
      videoPath,
      durationSeconds,
      contactSheetOutputPath,
      signal,
    );
    issues.push(...gate3.issues);
    frameSamples = gate3.frameSamples;
    contactSheetPath = gate3.contactSheetPath ? clipText(gate3.contactSheetPath, 260) : undefined;
    fingerprintStatus = summarizeGateStatus(gate3.issues, 3);
  }

  // Gate 4: Technical FFmpeg & beat alignment QA
  let technicalStatus: MotionStyleQaGateStatus = "skipped";
  let integratedLufs: number | undefined;
  let truePeakDbtp: number | undefined;
  if (videoPath && durationSeconds !== undefined && durationSeconds > 0) {
    const gate4 = await runGate4Technical(episode, videoPath, durationSeconds, beats, signal);
    issues.push(...gate4.issues);
    integratedLufs = gate4.integratedLufs;
    truePeakDbtp = gate4.truePeakDbtp;
    technicalStatus = summarizeGateStatus(gate4.issues, 4);
  }

  const passed = !issues.some((issue) => issue.severity === "block");
  return decodeQaReport({
    passed,
    kitId: kit.id,
    kitVersion: kit.version,
    gates: {
      schema: schemaStatus,
      layout: layoutStatus,
      fingerprint: fingerprintStatus,
      technical: technicalStatus,
    },
    issues,
    ...(contactSheetPath ? { contactSheetPath } : {}),
    ...(frameSamples ? { frameSamples } : {}),
    ...(integratedLufs !== undefined ? { integratedLufs } : {}),
    ...(truePeakDbtp !== undefined ? { truePeakDbtp } : {}),
  });
}
