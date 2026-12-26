// @effect-diagnostics nodeBuiltinImport:off -- Delivery validates and writes local immutable media with FFmpeg and renders same-token Style Kit HTML covers via Playwright Chromium.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  MOTION_FPS,
  MotionDeliveryCandidate,
  MotionDeliveryJob,
  type MotionCoverRatio,
  type MotionDeliveryCopy,
  type MotionDeliveryPreferences,
  type MotionDeliveryPart,
  type MotionDeliverySourceKind,
  type MotionEpisodeFocalBox,
  type MotionStyleKitManifest,
  type MotionStyleKitPaletteId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { compileMotionStyleKitCover } from "./MotionStyleKitCompiler.ts";
import {
  bundledMotionTools,
  motionBrowserExecutable,
  motionFontFiles,
  motionToolExecutable,
} from "./MotionToolchain.ts";

interface MotionDeliveryRequest {
  readonly workspace: string;
  readonly storageRoot: string;
  readonly projectRoot: string;
  readonly source: MotionDeliveryJob["source"] & {
    readonly frames?: number;
    readonly scenes: ReadonlyArray<{
      readonly title: string;
      readonly caption?: string;
      readonly startFrame?: number;
      readonly frames?: number;
    }>;
  };
  readonly preferences: MotionDeliveryPreferences;
  readonly candidate?: MotionDeliveryCandidate;
  readonly authorizedImagePath?: string;
  readonly part?: MotionDeliveryPart;
  readonly styleKit?: MotionStyleKitManifest;
}

const runFile = NodeUtil.promisify(NodeChildProcess.execFile);
const decodeJob = Schema.decodeUnknownSync(Schema.fromJsonString(MotionDeliveryJob));
const decodeCandidate = Schema.decodeUnknownOption(MotionDeliveryCandidate);
const idPattern = /^[0-9a-f]{32}$/;
const running = new Map<string, Promise<MotionDeliveryJob>>();
const reservations = new Map<string, Promise<unknown>>();

const coverSizes = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "3:4": { width: 900, height: 1200 },
} satisfies Record<MotionCoverRatio, { width: number; height: number }>;

const outputPath = (workspace: string, kind: MotionDeliverySourceKind, id: string) =>
  NodePath.join(workspace, `delivery-${kind}-${id}.json`);
const indexPath = (workspace: string, kind: MotionDeliverySourceKind) =>
  NodePath.join(workspace, `delivery-${kind}.json`);

async function regularFile(path: string) {
  const info = await NodeFSP.lstat(path).catch((error: unknown) => {
    if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") return;
    throw error;
  });
  return info?.isFile() && !info.isSymbolicLink() ? info : undefined;
}

async function readRecord(path: string) {
  const file = await regularFile(path);
  return file && file.size <= 32_768 ? NodeFSP.readFile(path, "utf8") : undefined;
}

async function writeRecord(path: string, content: string) {
  const next = `${path}.${NodeCrypto.randomUUID()}`;
  try {
    await NodeFSP.writeFile(next, content, { encoding: "utf8", flag: "wx" });
    await NodeFSP.rename(next, path);
  } finally {
    await NodeFSP.unlink(next).catch(() => {});
  }
}

function closeJob(
  original: MotionDeliveryJob,
  cover: MotionDeliveryJob["cover"],
  copy: MotionDeliveryJob["copy"],
): MotionDeliveryJob {
  const failed = cover?.status === "failed" || copy?.status === "failed";
  return {
    ...original,
    status: failed
      ? cover?.status === "completed" || copy?.status === "completed"
        ? "partial"
        : "failed"
      : "completed",
    ...(cover && { cover }),
    ...(copy && { copy }),
  };
}

export async function readMotionDelivery(
  workspace: string,
  kind: MotionDeliverySourceKind,
  id?: string,
): Promise<MotionDeliveryJob | null> {
  const key = id ?? (await readRecord(indexPath(workspace, kind)));
  if (!key || !idPattern.test(key)) return null;
  const path = outputPath(workspace, kind, key);
  const content = await readRecord(path);
  if (!content) return null;
  const job = decodeJob(content);
  if (job.id !== key || job.source.kind !== kind) return null;
  if (job.status !== "running" || running.has(path)) return job;
  const lost = { status: "failed", reason: "interrupted" } as const;
  return closeJob(
    job,
    job.cover?.status === "pending" ? lost : job.cover,
    job.copy?.status === "pending" ? lost : job.copy,
  );
}

export async function listMotionDeliveries(workspace: string, kind: MotionDeliverySourceKind) {
  const prefix = `delivery-${kind}-`;
  const entries = await NodeFSP.readdir(workspace, { withFileTypes: true });
  const records = await Promise.all(
    entries.flatMap((entry) => {
      if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith(".json"))
        return [];
      const id = entry.name.slice(prefix.length, -5);
      return idPattern.test(id)
        ? [
            regularFile(NodePath.join(workspace, entry.name)).then((file) => ({
              id,
              time: file?.mtimeMs ?? 0,
            })),
          ]
        : [];
    }),
  );
  const recent = records
    .filter(({ time }) => time > 0)
    .sort((a, b) => b.time - a.time)
    .slice(0, 24);
  return (
    await Promise.all(
      recent.map(({ id }) => readMotionDelivery(workspace, kind, id).catch(() => null)),
    )
  ).filter((job) => job !== null);
}

function sourcePath(root: string, relative: string) {
  const pieces = relative.split("/");
  if (
    pieces.some(
      (piece) => !piece || piece === "." || piece === ".." || /[:\\\x00-\x1f]/.test(piece),
    )
  )
    throw new Error("The Motion delivery path is invalid.");
  return NodePath.join(root, ...pieces);
}

function isInside(directory: string, path: string) {
  const relative = NodePath.relative(directory, path);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${NodePath.sep}`) &&
    !NodePath.isAbsolute(relative)
  );
}

async function checkedInput(path: string, directory?: string) {
  const file = await regularFile(path);
  if (!file) throw new Error("The Motion delivery media is unavailable.");
  const actual = await NodeFSP.realpath(path);
  if (directory && !isInside(await NodeFSP.realpath(directory), actual))
    throw new Error("The Motion delivery media is outside the designated workspace.");
  return { path: actual, bytes: file.size };
}

async function checkedRenderDirectory(input: MotionDeliveryRequest) {
  const workspace = await NodeFSP.realpath(input.workspace);
  if (!isInside(await NodeFSP.realpath(input.storageRoot), workspace))
    throw new Error("The Motion delivery workspace is invalid.");
  const directory = NodePath.join(workspace, "renders");
  if (
    !(await NodeFSP.lstat(directory)).isDirectory() ||
    (await NodeFSP.realpath(directory)) !== directory
  )
    throw new Error("The Motion delivery render directory is unavailable.");
  const video = await checkedInput(
    sourcePath(input.storageRoot, input.source.relativePath),
    directory,
  );
  if (
    !/^[a-z0-9-]+\.mp4$/.test(NodePath.basename(video.path)) ||
    NodePath.dirname(video.path) !== directory
  )
    throw new Error("The validated Motion render is unavailable.");
  return { directory, video: video.path };
}

function outputRelativePath(root: string, path: string) {
  if (!isInside(root, path)) throw new Error("The Motion delivery destination is invalid.");
  return NodePath.relative(root, path).split(NodePath.sep).join("/");
}

function processMedia(command: "ffmpeg" | "ffprobe", args: ReadonlyArray<string>, cwd: string) {
  return runFile(motionToolExecutable(command), [...args], {
    cwd,
    timeout: 45_000,
    maxBuffer: 262_144,
    windowsHide: true,
  });
}

async function probe(path: string, format: string) {
  const { stdout } = await processMedia(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-protocol_whitelist",
      "file",
      "-f",
      format,
      "-show_entries",
      "stream=width,height,duration:format=duration",
      "-of",
      "json",
      path,
    ],
    NodePath.dirname(path),
  );
  const result = JSON.parse(stdout) as {
    streams?: ReadonlyArray<{ width?: number; height?: number; duration?: string }>;
    format?: { duration?: string };
  };
  const stream = result.streams?.[0];
  if (
    !stream?.width ||
    !stream.height ||
    stream.width > 8192 ||
    stream.height > 8192 ||
    stream.width * stream.height > 24_000_000
  )
    throw new Error("The Motion delivery media dimensions are invalid.");
  const duration = Number(stream.duration ?? result.format?.duration);
  return { width: stream.width, height: stream.height, duration };
}

function videoRatio({ width, height }: { width: number; height: number }): MotionCoverRatio {
  const actual = Math.log(width / height);
  return (Object.keys(coverSizes) as MotionCoverRatio[]).reduce((closest, candidate) => {
    const distance = ({ width: w, height: h }: { width: number; height: number }) =>
      Math.abs(actual - Math.log(w / h));
    return distance(coverSizes[candidate]) < distance(coverSizes[closest]) ? candidate : closest;
  }, "16:9");
}

function coverTime(source: MotionDeliveryRequest["source"], duration: number) {
  const scene = source.scenes.reduce<(typeof source.scenes)[number] | undefined>(
    (longest, current) =>
      (current.frames ?? 0) > (longest?.frames ?? 0) && current.startFrame !== undefined
        ? current
        : longest,
    undefined,
  );
  const target =
    scene?.startFrame !== undefined && scene.frames
      ? (scene.startFrame + Math.floor(scene.frames / 2)) / MOTION_FPS
      : duration * 0.25;
  return Math.max(0, Math.min(target, duration - 1 / MOTION_FPS));
}

const imageFormats = new Map([
  [".png", "png_pipe"],
  [".jpg", "jpeg_pipe"],
  [".jpeg", "jpeg_pipe"],
  [".webp", "webp_pipe"],
]);

async function coverImage(
  input: MotionDeliveryRequest,
  candidate: MotionDeliveryCandidate["cover"],
) {
  try {
    const requested =
      input.authorizedImagePath ??
      (candidate?.imagePath && sourcePath(input.projectRoot, candidate.imagePath));
    const format = requested && imageFormats.get(NodePath.extname(requested).toLowerCase());
    if (!requested || !format) return;
    const image = await checkedInput(
      requested,
      input.authorizedImagePath ? undefined : input.projectRoot,
    );
    if (image.bytes > 24 * 1024 * 1024) return;
    await probe(image.path, format);
    return { path: image.path, format };
  } catch {
    return undefined;
  }
}

function clean(text: string | undefined, limit: number) {
  return Array.from(
    text?.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, " ").trim() ?? "",
  )
    .slice(0, limit)
    .join("");
}

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

async function coverFont(text: string) {
  const windows = process.env.WINDIR ?? "C:/Windows";
  const cjkFonts = [
    NodePath.join(windows, "Fonts", "NotoSansSC-VF.ttf"),
    NodePath.join(windows, "Fonts", "msyhbd.ttc"),
    NodePath.join(windows, "Fonts", "simhei.ttf"),
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/AssetsV2/com_apple_MobileAsset_Font7/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
  ];
  const latinFonts = [
    NodePath.join(windows, "Fonts", "arialbd.ttf"),
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
  ];
  for (const font of [
    process.env.MEWQ_COVER_FONT_PATH,
    bundledMotionTools().coverFont,
    ...(cjk.test(text) ? cjkFonts : [...latinFonts, ...cjkFonts]),
  ]) {
    if (
      font &&
      NodePath.isAbsolute(font) &&
      (await NodeFSP.stat(font).catch(() => undefined))?.isFile()
    )
      return font;
  }
  throw new Error("No compatible Motion cover font is installed.");
}

function wrap(text: string, lineLimit: number, maxLines: number) {
  const characters = Array.from(text);
  const lines: string[] = [];
  let line = "";
  let used = 0;
  for (const char of characters) {
    const width = cjk.test(char) ? 1 : /[MW@#]/.test(char) ? 0.9 : 0.62;
    if (used + width > lineLimit) {
      if (lines.length === maxLines - 1) {
        line = `${Array.from(line.trimEnd()).slice(0, -1).join("")}…`;
        break;
      }
      lines.push(line.trimEnd());
      line = "";
      used = 0;
    }
    if (line || char !== " ") {
      line += char;
      used += width;
    }
  }
  return [...lines, line.trimEnd()].join("\n");
}

const COVER_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

export interface RenderStyleKitCoverInput {
  readonly kit: MotionStyleKitManifest;
  readonly title: string;
  readonly subtitle?: string;
  readonly kicker?: string;
  readonly ratio: MotionCoverRatio;
  readonly paletteId?: MotionStyleKitPaletteId;
  readonly accent?: string;
  readonly imagePath?: string;
  readonly focalBox?: MotionEpisodeFocalBox;
  readonly layout?: "bottom" | "center";
  readonly outputPngPath: string;
  readonly outputHtmlPath?: string;
  readonly browserExecutable?: string | null;
}

/**
 * Renders a same-token Style Kit cover.html to an exact-resolution lossless PNG via headless Chromium.
 */
export async function renderStyleKitCoverPng(input: RenderStyleKitCoverInput): Promise<{
  readonly width: number;
  readonly height: number;
  readonly pngPath: string;
  readonly htmlPath?: string;
}> {
  const browserPath =
    input.browserExecutable === undefined
      ? (() => {
          try {
            return motionBrowserExecutable();
          } catch {
            return undefined;
          }
        })()
      : input.browserExecutable;
  if (!browserPath) {
    throw new Error("A Chromium browser executable is required to render Style Kit covers.");
  }

  await NodeFSP.mkdir(NodePath.dirname(input.outputPngPath), { recursive: true });
  await using scratch = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodePath.dirname(input.outputPngPath), ".cover-kit-"),
  );

  let imageSrc: string | undefined;
  if (input.imagePath) {
    const ext = NodePath.extname(input.imagePath).toLowerCase() || ".png";
    const bgName = `bg${ext}`;
    await NodeFSP.copyFile(input.imagePath, NodePath.join(scratch.path, bgName));
    imageSrc = `./${bgName}`;
  }

  const compiled = compileMotionStyleKitCover({
    kit: input.kit,
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    ...(input.kicker ? { kicker: input.kicker } : {}),
    ratio: input.ratio,
    ...(input.paletteId ? { paletteId: input.paletteId } : {}),
    ...(input.accent ? { accent: input.accent } : {}),
    ...(imageSrc ? { imageSrc } : {}),
    ...(input.focalBox ? { focalBox: input.focalBox } : {}),
    ...(input.layout ? { layout: input.layout } : {}),
    fonts: motionFontFiles(),
  });

  if (compiled.copiedFonts.length > 0) {
    const fontsDir = NodePath.join(scratch.path, "fonts");
    await NodeFSP.mkdir(fontsDir, { recursive: true });
    for (const font of compiled.copiedFonts) {
      await NodeFSP.copyFile(font.sourcePath, NodePath.join(fontsDir, font.fileName));
    }
  }
  const scratchHtml = NodePath.join(scratch.path, "cover.html");
  await NodeFSP.writeFile(scratchHtml, compiled.html, "utf8");
  if (input.outputHtmlPath) {
    await NodeFSP.mkdir(NodePath.dirname(input.outputHtmlPath), { recursive: true });
    await NodeFSP.writeFile(input.outputHtmlPath, compiled.html, "utf8");
  }

  const realRoot = await NodeFSP.realpath(scratch.path);
  const server = NodeHttp.createServer((req, res) => {
    const raw = (req.url ?? "/").split("?")[0] ?? "/";
    const rel = decodeURIComponent(raw).replace(/^\/+/, "");
    const target = NodePath.resolve(realRoot, rel);
    if (target !== realRoot && !isInside(realRoot, target)) {
      res.writeHead(403).end();
      return;
    }
    NodeFS.stat(target, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404).end();
        return;
      }
      const ext = NodePath.extname(target).toLowerCase();
      res.writeHead(200, { "Content-Type": COVER_MIME_BY_EXT[ext] ?? "application/octet-stream" });
      NodeFS.createReadStream(target).pipe(res);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  const load = NodeModule.createRequire(import.meta.url);
  const { chromium } = load("playwright-core") as typeof import("playwright-core");
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext({
      viewport: { width: compiled.width, height: compiled.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/cover.html`, {
      waitUntil: "load",
      timeout: 20_000,
    });
    await page.evaluate(async () => {
      const fonts = (globalThis as unknown as { document?: { fonts?: { ready: Promise<unknown> } } })
        .document?.fonts;
      if (fonts) await fonts.ready;
    });
    const tempPng = NodePath.join(scratch.path, "cover.png");
    await page.screenshot({ path: tempPng, type: "png" });
    const info = await probe(tempPng, "png_pipe");
    if (info.width !== compiled.width || info.height !== compiled.height) {
      throw new Error("The Style Kit PNG cover failed dimension validation.");
    }
    await NodeFSP.copyFile(tempPng, input.outputPngPath);
  } finally {
    await browser?.close().catch(() => undefined);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return {
    width: compiled.width,
    height: compiled.height,
    pngPath: input.outputPngPath,
    ...(input.outputHtmlPath ? { htmlPath: input.outputHtmlPath } : {}),
  };
}

async function drawCover(
  input: MotionDeliveryRequest,
  id: string,
  candidate: MotionDeliveryCandidate["cover"],
): Promise<NonNullable<MotionDeliveryJob["cover"]>> {
  const { directory: renders, video } = await checkedRenderDirectory(input);
  const videoInfo = await probe(video, "mov");
  if (!Number.isFinite(videoInfo.duration) || videoInfo.duration <= 0)
    throw new Error("The validated Motion render is unavailable.");
  const ratio = input.preferences.coverRatio ?? videoRatio(videoInfo);
  const { width, height } = coverSizes[ratio];
  const candidateImage = await coverImage(input, candidate);
  const coverTitle = clean(candidate?.title, 100) || clean(input.source.title, 100);
  const subtitle = clean(candidate?.subtitle, 120);

  if (input.styleKit) {
    await using kitScratch = await NodeFSP.mkdtempDisposable(
      NodePath.join(renders, ".cover-kit-frame-"),
    );
    let bgPath = candidateImage?.path;
    let usedImage = Boolean(bgPath);
    if (!bgPath) {
      const extracted = NodePath.join(kitScratch.path, "frame.png");
      await processMedia(
        "ffmpeg",
        [
          "-nostdin",
          "-hide_banner",
          "-v",
          "error",
          "-y",
          "-protocol_whitelist",
          "file",
          "-ss",
          String(coverTime(input.source, videoInfo.duration)),
          "-f",
          "mov",
          "-i",
          video,
          "-frames:v",
          "1",
          "-c:v",
          "png",
          "-update",
          "1",
          extracted,
        ],
        kitScratch.path,
      ).then(
        () => {
          bgPath = extracted;
        },
        () => {
          bgPath = undefined;
        },
      );
      usedImage = false;
    }
    const destination = NodePath.join(renders, `cover-${id}.png`);
    const renderedByKit = await renderStyleKitCoverPng({
      kit: input.styleKit,
      title: coverTitle,
      ...(subtitle ? { subtitle } : {}),
      ratio,
      ...(candidate?.accent ? { accent: candidate.accent } : {}),
      ...(candidate?.layout ? { layout: candidate.layout } : {}),
      ...(bgPath ? { imagePath: bgPath } : {}),
      outputPngPath: destination,
    }).then(
      () => true,
      () => false,
    );
    if (renderedByKit) {
      return {
        status: "completed",
        origin: usedImage ? "image" : "frame",
        relativePath: outputRelativePath(input.storageRoot, destination),
        ratio,
        width,
        height,
      };
    }
  }
  const font = await coverFont(`${coverTitle}${subtitle}`);
  const center = candidate?.layout === "center";
  const size = Math.round(Math.min(width, height) * 0.072);
  const lineSpacing = Math.round(size * 0.22);
  const subtitleSize = Math.round(size * 0.47);
  const inset = Math.round(width * 0.075);
  const top = Math.round(height * (center ? 0.31 : 0.55));
  const lineLimit = Math.floor((width - 2 * inset) / size) - 1;
  const titleBlock = wrap(coverTitle, lineLimit, height > width ? 4 : 3);
  const lineCount = titleBlock.split("\n").length;
  const baseline = top + Math.round(size * 0.42);
  const captionTop = baseline + lineCount * (size + lineSpacing);
  const accent = candidate?.accent ?? "#f3a35c";
  const x = center ? "(w-text_w)/2" : String(inset);
  const textStyle = "fontfile=font:expansion=none:line_spacing=" + lineSpacing;
  const filters = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
    `drawbox=x=0:y=${top}:w=iw:h=ih-${top}:color=0x091019@0.78:t=fill`,
    `drawbox=x=${center ? Math.round(width * 0.46) : inset}:y=${top}:w=${Math.round(width * 0.08)}:h=${Math.max(5, Math.round(height * 0.006))}:color=0x${accent.slice(1)}:t=fill`,
    `drawtext=${textStyle}:textfile=title.txt:fontcolor=white:fontsize=${size}:x=${x}:y=${baseline}`,
    ...(subtitle
      ? [
          `drawtext=${textStyle}:textfile=subtitle.txt:fontcolor=0xe1e9ee:fontsize=${subtitleSize}:x=${x}:y=${captionTop}`,
        ]
      : []),
  ];

  await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(renders, ".cover-"));
  const output = NodePath.join(temporary.path, "cover.png");
  await Promise.all([
    NodeFSP.copyFile(font, NodePath.join(temporary.path, "font")),
    NodeFSP.writeFile(NodePath.join(temporary.path, "title.txt"), titleBlock),
    NodeFSP.writeFile(
      NodePath.join(temporary.path, "subtitle.txt"),
      wrap(subtitle, lineLimit * 2, 1),
    ),
  ]);
  const render = async (path: string, format: string, seconds?: number) => {
    await processMedia(
      "ffmpeg",
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "error",
        "-y",
        "-protocol_whitelist",
        "file",
        ...(seconds === undefined ? [] : ["-ss", String(seconds)]),
        "-f",
        format,
        "-i",
        path,
        "-vf",
        filters.join(","),
        "-map_metadata",
        "-1",
        "-frames:v",
        "1",
        "-threads:v",
        "1",
        "-c:v",
        "png",
        "-update",
        "1",
        output,
      ],
      temporary.path,
    );
    const info = await probe(output, "png_pipe");
    if (info.width !== width || info.height !== height)
      throw new Error("The PNG cover failed validation.");
  };
  let usedImage = false;
  if (candidateImage) {
    usedImage = await render(candidateImage.path, candidateImage.format).then(
      () => true,
      () => false,
    );
  }
  if (!usedImage) await render(video, "mov", coverTime(input.source, videoInfo.duration));
  const destination = NodePath.join(renders, `cover-${id}.png`);
  await NodeFSP.rename(output, destination);
  return {
    status: "completed",
    origin: usedImage ? "image" : "frame",
    relativePath: outputRelativePath(input.storageRoot, destination),
    ratio,
    width,
    height,
  };
}

function generatedCopy(source: MotionDeliveryRequest["source"]): MotionDeliveryCopy {
  const title = clean(source.title, 240) || "Untitled video";
  const captions = [
    ...new Set(source.scenes.map((scene) => clean(scene.caption, 240) || clean(scene.title, 240))),
  ].filter(Boolean);
  const summary = clean(captions.slice(0, 3).join(" "), 800) || title;
  const platformCopy = clean(
    [title, ...captions.filter((caption) => caption !== title)].join(" "),
    2400,
  );
  return { title, summary, platformCopy };
}

async function writeCopy(
  input: MotionDeliveryRequest,
  id: string,
  candidate: MotionDeliveryCopy | undefined,
): Promise<NonNullable<MotionDeliveryJob["copy"]>> {
  const sanitized = candidate && {
    title: clean(candidate.title, 240),
    summary: clean(candidate.summary, 800),
    platformCopy: candidate.platformCopy
      .trim()
      .replace(
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
        "",
      ),
  };
  const agentCopy =
    sanitized?.title && sanitized.summary && sanitized.platformCopy ? sanitized : undefined;
  const content = agentCopy ?? generatedCopy(input.source);
  const { directory } = await checkedRenderDirectory(input);
  const destination = NodePath.join(directory, `copy-${id}.txt`);
  await writeRecord(
    destination,
    `${content.title}\n\n${content.summary}\n\n${content.platformCopy}\n`,
  );
  return {
    status: "completed",
    origin: agentCopy ? "agent" : "draft",
    relativePath: outputRelativePath(input.storageRoot, destination),
    content,
  };
}

export function startMotionDelivery(
  input: MotionDeliveryRequest,
  retry = false,
): Promise<MotionDeliveryJob | null> {
  if (!input.preferences.cover && !input.preferences.copy) return Promise.resolve(null);
  const kind = input.source.kind;
  const index = indexPath(input.workspace, kind);
  const reservation = (reservations.get(index) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const previous = await readMotionDelivery(input.workspace, kind);
      if (previous && (!retry || previous.status === "running")) return previous;
      const id = NodeCrypto.randomUUID().replaceAll("-", "");
      const path = outputPath(input.workspace, kind, id);
      const job: MotionDeliveryJob = {
        id,
        status: "running",
        source: {
          kind,
          relativePath: input.source.relativePath,
          title: clean(input.source.title, 240) || "Untitled video",
        },
        ...(input.preferences.cover && {
          cover: input.part === "copy" && previous?.cover ? previous.cover : { status: "pending" },
        }),
        ...(input.preferences.copy && {
          copy:
            input.part && input.part !== "copy" && previous?.copy
              ? previous.copy
              : { status: "pending" },
        }),
      };
      const candidate = input.candidate && Option.getOrUndefined(decodeCandidate(input.candidate));
      await checkedRenderDirectory(input);
      await writeRecord(path, JSON.stringify(job));
      const publish = writeRecord(index, id);
      const task = publish
        .then(async () => {
          const [cover, copy] = await Promise.all([
            job.cover?.status === "pending"
              ? drawCover(input, id, candidate?.cover).catch(
                  () => ({ status: "failed", reason: "render" }) as const,
                )
              : job.cover,
            job.copy?.status === "pending"
              ? writeCopy(input, id, candidate?.copy).catch(
                  () => ({ status: "failed", reason: "write" }) as const,
                )
              : job.copy,
          ]);
          const result = closeJob(job, cover, copy);
          await writeRecord(path, JSON.stringify(result));
          return result;
        })
        .finally(() => running.delete(path));
      running.set(path, task);
      void task.catch(() => {});
      await publish;
      return job;
    });
  reservations.set(index, reservation);
  void reservation
    .finally(() => {
      if (reservations.get(index) === reservation) reservations.delete(index);
    })
    .catch(() => {});
  return reservation;
}

export async function waitForMotionDelivery(workspace: string, kind: MotionDeliverySourceKind) {
  const job = await readMotionDelivery(workspace, kind);
  return job && (running.get(outputPath(workspace, kind, job.id)) ?? job);
}
