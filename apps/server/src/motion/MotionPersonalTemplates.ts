// @effect-diagnostics nodeBuiltinImport:off -- Isolated projects, local media inspection and the pinned renderer require Node's filesystem and process APIs.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  MOTION_FPS,
  MOTION_PERSONAL_TEMPLATE_ENGINE,
  MotionPersonalTemplateCandidate,
  MotionPersonalTemplateRef,
  MotionPersonalTemplateRequestId,
  MotionPersonalTemplateReference,
  MotionPersonalTemplateVersion,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";

import { compileMotionPersonalTemplate } from "./MotionPersonalTemplateComposition.ts";
import { motionStat } from "./MotionStorage.ts";
import {
  bundledMotionTools,
  motionBrowserExecutable,
  motionHyperframesEnvironment,
  motionToolExecutable,
} from "./MotionToolchain.ts";

export { compileMotionPersonalTemplate } from "./MotionPersonalTemplateComposition.ts";

const exec = NodeUtil.promisify(NodeChildProcess.execFile);
const library = (stateDir: string) => NodePath.join(stateDir, "motion-personal-templates");
const manifestFile = "template.json";
const gsapFile = "mewq-gsap.min.js";
const decodeRef = Schema.decodeUnknownSync(MotionPersonalTemplateRef);
const decodeRequestId = Schema.decodeUnknownSync(MotionPersonalTemplateRequestId);
const isRequestId = Schema.is(MotionPersonalTemplateRequestId);
const templateVersion = Schema.Struct({
  version: MotionPersonalTemplateVersion,
  requestId: MotionPersonalTemplateRequestId,
  base: Schema.optionalKey(MotionPersonalTemplateRef),
  candidate: MotionPersonalTemplateCandidate,
});
const request = Schema.Struct({
  requestId: MotionPersonalTemplateRequestId,
  reference: MotionPersonalTemplateReference,
  base: Schema.optionalKey(MotionPersonalTemplateRef),
});
type Request = typeof request.Type;
const decodeRequest = Schema.decodeUnknownSync(request);
const readVersionData = Schema.decodeUnknownSync(templateVersion);
const decodePackage = Schema.decodeUnknownSync(
  Schema.Struct({ name: Schema.String, version: Schema.String }),
);
const decodeVideoStreams = Schema.decodeUnknownSync(
  Schema.Struct({
    streams: Schema.Array(
      Schema.Struct({
        width: Schema.Int.check(Schema.isGreaterThan(0)),
        height: Schema.Int.check(Schema.isGreaterThan(0)),
        codec_name: Schema.String,
        r_frame_rate: Schema.String,
        duration: Schema.optionalKey(Schema.String),
      }),
    ),
    format: Schema.Struct({ duration: Schema.optionalKey(Schema.String) }),
  }),
);

async function directory(parent: string, parts: readonly string[], create = false) {
  let path = parent;
  for (const part of parts) {
    path = NodePath.join(path, part);
    if (create) {
      await NodeFSP.mkdir(path).catch((error: unknown) => {
        if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST")
          throw error;
      });
    }
    const entry = await motionStat(path);
    if (!entry) return undefined;
    if (!entry.isDirectory() || entry.isSymbolicLink())
      throw new Error("The personal template folder is invalid.");
  }
  return path;
}

async function readJson(path: string): Promise<unknown> {
  const file = await motionStat(path);
  if (!file?.isFile() || file.isSymbolicLink() || file.size > 128 * 1024)
    throw new Error("The personal template manifest is unavailable.");
  return JSON.parse(await NodeFSP.readFile(path, "utf8"));
}

async function templateDirectory(stateDir: string, parts: readonly string[], create = false) {
  return directory(stateDir, [NodePath.basename(library(stateDir)), ...parts], create);
}

function versionNumber(name: string) {
  return /^[1-9][0-9]{0,4}$/.test(name) && Number(name) <= 10_000 ? Number(name) : 0;
}

async function versions(stateDir: string, id: string) {
  const parent = await templateDirectory(stateDir, [id]);
  if (!parent) return [];
  return (await NodeFSP.readdir(parent, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => versionNumber(name))
    .filter((version) => version > 0)
    .sort((left, right) => right - left);
}

export async function readMotionPersonalTemplate(
  stateDir: string,
  inputRef: MotionPersonalTemplateRef,
) {
  const ref = decodeRef(inputRef);
  const folder = await templateDirectory(stateDir, [ref.id, String(ref.version)]);
  if (!folder) throw new Error("The selected personal template version is unavailable.");
  const value = readVersionData(await readJson(NodePath.join(folder, manifestFile)));
  if (value.version.ref.id !== ref.id || value.version.ref.version !== ref.version)
    throw new Error("The personal template manifest does not match its version.");
  return { ...value, folder };
}

export async function listMotionPersonalTemplates(stateDir: string) {
  const parent = await templateDirectory(stateDir, []);
  if (!parent) return [];
  const output: MotionPersonalTemplateVersion[] = [];
  for (const entry of await NodeFSP.readdir(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isRequestId(entry.name)) continue;
    const all = await versions(stateDir, entry.name);
    const preferred = await readJson(NodePath.join(parent, entry.name, "default.json")).catch(
      () => null,
    );
    const chosen =
      preferred &&
      typeof preferred === "object" &&
      "head" in preferred &&
      preferred.head === all[0] &&
      "version" in preferred &&
      typeof preferred.version === "number" &&
      all.includes(preferred.version)
        ? preferred.version
        : all[0];
    for (const version of all) {
      const saved = await readMotionPersonalTemplate(stateDir, { id: entry.name, version }).catch(
        () => undefined,
      );
      if (saved) output.push({ ...saved.version, isDefault: version === chosen });
    }
  }
  return output.sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.ref.version - a.ref.version,
  );
}

export async function setMotionPersonalTemplateDefault(
  stateDir: string,
  ref: MotionPersonalTemplateRef,
) {
  const { version, folder } = await readMotionPersonalTemplate(stateDir, ref);
  const existing = await versions(stateDir, version.ref.id);
  const parent = NodePath.dirname(folder);
  const temporary = NodePath.join(parent, `${NodeCrypto.randomUUID()}.json`);
  await NodeFSP.writeFile(
    temporary,
    JSON.stringify({ version: version.ref.version, head: existing[0] }),
    { flag: "wx" },
  );
  try {
    await NodeFSP.rename(temporary, NodePath.join(parent, "default.json"));
  } finally {
    await NodeFSP.unlink(temporary).catch(() => {});
  }
  return listMotionPersonalTemplates(stateDir);
}

export async function motionPersonalTemplateMediaPath(
  stateDir: string,
  inputRef: MotionPersonalTemplateRef,
  media: "sample" | "cover" | "reference" | "alternate",
) {
  const ref = decodeRef(inputRef);
  const folder = await templateDirectory(await NodeFSP.realpath(stateDir), [
    ref.id,
    String(ref.version),
  ]);
  if (!folder) return undefined;
  const file = NodePath.join(
    folder,
    {
      sample: "sample.mp4",
      cover: "cover.jpg",
      reference: "reference.jpg",
      alternate: "alternate.mp4",
    }[media],
  );
  const entry = await motionStat(file);
  return entry?.isFile() && !entry.isSymbolicLink() ? file : undefined;
}

async function run(command: string, args: string[], cwd: string, timeout = 30_000) {
  return exec(motionToolExecutable(command), args, {
    cwd,
    env: { ...process.env, DO_NOT_TRACK: "1", HYPERFRAMES_NO_TELEMETRY: "1" },
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
}

async function writeCompiled(
  project: string,
  compiled: ReturnType<typeof compileMotionPersonalTemplate>,
) {
  const content = compiled.candidate;
  await Promise.all([
    NodeFSP.writeFile(NodePath.join(project, "index.html"), compiled.html, { flag: "wx" }),
    NodeFSP.writeFile(
      NodePath.join(project, "template-source.json"),
      JSON.stringify(content, null, 2),
      { flag: "wx" },
    ),
    NodeFSP.writeFile(
      NodePath.join(project, "storyboard.json"),
      JSON.stringify(compiled.storyboard, null, 2),
      { flag: "wx" },
    ),
    NodeFSP.writeFile(NodePath.join(project, "SKILL.md"), content.skill + "\n", { flag: "wx" }),
    NodeFSP.writeFile(
      NodePath.join(project, "INSTRUCTIONS.md"),
      [
        content.instructions,
        ...(content.treatment === "archive-engraving"
          ? ["## Scene artwork", "Use the `data-mewq-art-slot` with the scene ID for optional subject-specific artwork. Put the approved file in this starter's media folder and add an image with a project-relative source inside that slot. Each scene has a fallback illustration drawn by the template."]
          : []),
        "## Cover",
        content.coverPrompt,
        "## Copy",
        content.copyRules,
        "",
      ].join("\n\n"),
      { flag: "wx" },
    ),
  ]);
}

async function inspectVideoFile(video: string, container: "mov" | "matroska") {
  const { stdout } = await run(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-f",
      container,
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,codec_name,r_frame_rate,duration:format=duration",
      "-of",
      "json",
      video,
    ],
    NodePath.dirname(video),
  ).catch((cause: unknown) => {
    throw new Error("The video could not be read by the local FFprobe installation.", { cause });
  });
  const value = decodeVideoStreams(JSON.parse(stdout));
  const stream = value.streams[0];
  const durationSeconds = Number(stream?.duration ?? value.format.duration);
  if (!stream || !Number.isFinite(durationSeconds) || durationSeconds <= 0)
    throw new Error("Choose a video with a readable picture and duration.");
  return {
    width: stream.width,
    height: stream.height,
    durationSeconds,
    codec: stream.codec_name,
    frameRate: stream.r_frame_rate,
  };
}

type SmokeRender = (
  project: string,
  compiled: ReturnType<typeof compileMotionPersonalTemplate>,
) => Promise<void>;

const smokeRender: SmokeRender = async (project, compiled) => {
  const tools = bundledMotionTools();
  const cli = process.env.MEWQ_HYPERFRAMES_CLI ?? tools.hyperframes;
  if (!cli || !NodePath.isAbsolute(cli))
    throw new Error("Install the local HyperFrames 0.9.97 renderer first.");
  const runtime = NodePath.resolve(NodePath.dirname(cli), "..");
  const manifest = decodePackage(await readJson(NodePath.join(runtime, "package.json")));
  if (`${manifest.name}-${manifest.version}` !== MOTION_PERSONAL_TEMPLATE_ENGINE)
    throw new Error("Personal templates require HyperFrames 0.9.97.");
  const gsap = NodePath.join(project, gsapFile);
  await NodeFSP.copyFile(
    NodePath.join(runtime, "dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js"),
    gsap,
  );
  const browser = motionBrowserExecutable();
  if (!browser) throw new Error("The local HyperFrames browser is unavailable.");
  const video = NodePath.join(project, "sample.mp4");
  try {
    await exec(
      process.execPath,
      [cli, "render", "--fps", String(MOTION_FPS), "--output", video, project],
      {
        cwd: project,
        env: {
          ...motionHyperframesEnvironment(),
          ...process.env,
          HYPERFRAMES_BROWSER_PATH: browser,
          DO_NOT_TRACK: "1",
          HYPERFRAMES_NO_TELEMETRY: "1",
        },
        timeout: 300_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
    );
  } catch (cause) {
    throw new Error("The local HyperFrames smoke render failed.", { cause });
  }
  const result = await inspectVideoFile(video, "mov");
  if (
    result.width !== compiled.width ||
    result.height !== compiled.height ||
    result.codec !== "h264" ||
    result.frameRate !== `${MOTION_FPS}/1` ||
    Math.abs(result.durationSeconds - compiled.durationSeconds) > 1 / MOTION_FPS
  )
    throw new Error("The rendered sample failed video verification.");
  await run(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-threads",
      "1",
      "-ss",
      String(Math.min(0.5, compiled.durationSeconds / 2)),
      "-i",
      video,
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2",
      "-q:v",
      "3",
      NodePath.join(project, "cover.jpg"),
    ],
    project,
  );
};

export async function saveMotionPersonalTemplate(
  stateDir: string,
  inputRequest: Request & { readonly sheetPath: string },
  inputCandidate: unknown,
  render: SmokeRender = smokeRender,
) {
  const request = decodeRequest(inputRequest);
  const { base, reference } = request;
  const id = base?.id ?? request.requestId;
  const existing = await versions(stateDir, id);
  for (const version of existing) {
    const saved = await readMotionPersonalTemplate(stateDir, { id, version });
    if (saved.requestId === request.requestId) return saved.version;
  }
  const expected = (existing[0] ?? 0) + 1;
  const ref = decodeRef({ id, version: expected });
  const source = base
    ? (await readMotionPersonalTemplate(stateDir, base)).version.source
    : reference.source;
  const compiled = compileMotionPersonalTemplate(inputCandidate);
  const { name, description, ratio, fields, evidence, alternate } = compiled.candidate;
  if (!evidence?.length || evidence.some(({ sample }) => sample > reference.sampleTimes.length))
    throw new Error("Cite a valid reference sample for each style rule.");
  if (
    new Set(evidence.map(({ sample, rule }) => JSON.stringify([sample, rule]))).size !==
    evidence.length
  )
    throw new Error("Each style rule must cite its reference sample only once.");
  const subject = alternate && fields.find(({ id }) => id === alternate.subjectField);
  const alternateSubject = subject && alternate?.values[subject.id]?.trim();
  if (
    !subject ||
    !alternate ||
    !alternateSubject ||
    alternateSubject.normalize("NFKC").toLowerCase() ===
      subject.example.trim().normalize("NFKC").toLowerCase()
  )
    throw new Error("Choose a different subject for the second template sample.");
  const withAlternateSubject = compileMotionPersonalTemplate(compiled.candidate, alternate.values);
  const sheet = await motionStat(inputRequest.sheetPath);
  if (!sheet?.isFile() || sheet.isSymbolicLink() || sheet.size <= 0 || sheet.size > 1024 * 1024)
    throw new Error("The reference sample sheet is unavailable. Inspect the source again.");
  const parent = (await templateDirectory(stateDir, [id], true))!;
  await using temporary = await NodeFSP.mkdtempDisposable(NodePath.join(parent, ".pending-"));
  await writeCompiled(temporary.path, compiled);
  await render(temporary.path, compiled);
  await using second = await NodeFSP.mkdtempDisposable(NodePath.join(parent, ".alternate-"));
  await writeCompiled(second.path, withAlternateSubject);
  await render(second.path, withAlternateSubject).catch((cause: unknown) => {
    throw new Error(
      `The alternate render failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  });
  await Promise.all([
    NodeFSP.copyFile(
      NodePath.join(second.path, "sample.mp4"),
      NodePath.join(temporary.path, "alternate.mp4"),
    ),
    NodeFSP.copyFile(inputRequest.sheetPath, NodePath.join(temporary.path, "reference.jpg")),
  ]);
  const version: MotionPersonalTemplateVersion = {
    ref,
    engine: MOTION_PERSONAL_TEMPLATE_ENGINE,
    name,
    description,
    ratio,
    fields,
    source,
    durationSeconds: compiled.durationSeconds,
    createdAt: DateTime.formatIso(DateTime.nowUnsafe()),
    validation: { reference, evidence, alternateSubject },
  };
  await NodeFSP.writeFile(
    NodePath.join(temporary.path, manifestFile),
    JSON.stringify(
      {
        version,
        requestId: request.requestId,
        ...(base && { base }),
        candidate: compiled.candidate,
      },
      null,
      2,
    ),
    { flag: "wx" },
  );
  try {
    await NodeFSP.rename(temporary.path, NodePath.join(parent, String(expected)));
  } catch (error) {
    const saved = await readMotionPersonalTemplate(stateDir, ref).catch(() => undefined);
    if (!saved) throw error;
    if (saved.requestId === request.requestId) return saved.version;
    throw new Error("The template changed during rendering. Retry the optimization.", {
      cause: error,
    });
  }
  return version;
}

export async function materializeMotionPersonalTemplate(
  stateDir: string,
  projectRoot: string,
  ref: MotionPersonalTemplateRef,
  values: unknown,
  render?: SmokeRender,
) {
  const template = await readMotionPersonalTemplate(stateDir, ref);
  const compiled = compileMotionPersonalTemplate(template.candidate, values);
  const root = await NodeFSP.realpath(projectRoot);
  const target = (await directory(root, [".mewq-motion", "template-starters"], true))!;
  const stagingRoot = render ? await templateDirectory(stateDir, ["staging"], true) : undefined;
  const folder = await NodeFSP.mkdtemp(NodePath.join(target, "starter-"));
  let created = false;
  try {
    await writeCompiled(folder, compiled);
    if (render && stagingRoot) {
      await using scratch = await NodeFSP.mkdtempDisposable(NodePath.join(stagingRoot, "starter-"));
      await writeCompiled(scratch.path, compiled);
      await render(scratch.path, compiled);
      for (const name of [gsapFile, "sample.mp4", "cover.jpg"])
        await NodeFSP.copyFile(NodePath.join(scratch.path, name), NodePath.join(folder, name));
    } else {
      await NodeFSP.copyFile(
        NodePath.join(template.folder, gsapFile),
        NodePath.join(folder, gsapFile),
      );
    }
    await NodeFSP.writeFile(
      NodePath.join(folder, "template-version.json"),
      JSON.stringify(template.version, null, 2),
      { flag: "wx" },
    );
    created = true;
    return {
      directory: NodePath.relative(root, folder).split(NodePath.sep).join("/"),
      storyboard: compiled.storyboard,
    };
  } finally {
    if (!created) await NodeFSP.rm(folder, { recursive: true, force: true });
  }
}

export async function prepareMotionPersonalTemplate(
  stateDir: string,
  projectRoot: string,
  ref: MotionPersonalTemplateRef,
  values: unknown,
) {
  const starter = await materializeMotionPersonalTemplate(
    stateDir,
    projectRoot,
    ref,
    values,
    smokeRender,
  );
  return { ...starter, videoPath: `${starter.directory}/sample.mp4` };
}

async function requestDirectory(stateDir: string, threadId: string, create: boolean) {
  const key = NodeCrypto.createHash("sha256").update(threadId).digest("hex");
  return templateDirectory(stateDir, ["requests", key], create);
}

async function recordRequest(
  stateDir: string,
  threadId: string,
  request: Request,
  sheetPath: string,
) {
  const parent = (await requestDirectory(stateDir, threadId, true))!;
  const info = await motionStat(sheetPath);
  if (!info?.isFile() || info.isSymbolicLink() || info.size <= 0 || info.size > 1024 * 1024)
    throw new Error("The reference sample sheet is unavailable. Inspect the source again.");
  const sheet = await NodeFSP.readFile(sheetPath);
  const image = NodePath.join(parent, `${request.requestId}.jpg`);
  await NodeFSP.writeFile(image, sheet, { flag: "wx" });
  try {
    await NodeFSP.writeFile(
      NodePath.join(parent, `${request.requestId}.json`),
      JSON.stringify(request),
      { flag: "wx" },
    );
  } catch (error) {
    await NodeFSP.unlink(image).catch(() => {});
    throw error;
  }
  return {
    mimeType: "image/jpeg" as const,
    width: 1216,
    height: 460,
    data: sheet.toString("base64"),
  };
}

export async function readMotionPersonalTemplateRequest(
  stateDir: string,
  threadId: string,
  requestId: string,
) {
  const key = decodeRequestId(requestId);
  const parent = await requestDirectory(stateDir, threadId, false);
  if (!parent) throw new Error("Inspect the source first in this conversation.");
  const parsed = await readJson(NodePath.join(parent, `${key}.json`));
  if (!Schema.is(request)(parsed))
    throw new Error("Inspect this source again to capture reference frames for the template.");
  return { ...parsed, sheetPath: NodePath.join(parent, `${key}.jpg`) };
}

export async function inspectMotionPersonalTemplate(
  stateDir: string,
  threadId: string,
  ref: MotionPersonalTemplateRef,
) {
  const decodedRef = decodeRef(ref);
  const saved = await readMotionPersonalTemplate(stateDir, decodedRef);
  const reference = saved.version.validation?.reference;
  const inspected = reference
    ? {
        requestId: NodeCrypto.randomUUID(),
        reference,
        screenshot: undefined,
      }
    : await inspectMotionPersonalTemplateVideo(
        stateDir,
        threadId,
        NodePath.join(saved.folder, "sample.mp4"),
        `${saved.version.name} sample.mp4`,
        decodedRef,
      );
  const screenshot =
    inspected.screenshot ??
    (await recordRequest(
      stateDir,
      threadId,
      {
        requestId: inspected.requestId,
        reference: inspected.reference,
        base: decodedRef,
      },
      NodePath.join(saved.folder, "reference.jpg"),
    ));
  return {
    requestId: inspected.requestId,
    reference: inspected.reference,
    screenshot,
    template: saved.version,
    candidate: saved.candidate,
  };
}

export async function inspectMotionPersonalTemplateVideo(
  stateDir: string,
  threadId: string,
  video: string,
  label: string,
  base?: MotionPersonalTemplateRef,
) {
  const entry = await motionStat(video);
  const extension = NodePath.extname(label).toLowerCase();
  if (!entry?.isFile() || entry.isSymbolicLink() || ![".mp4", ".mov", ".webm"].includes(extension))
    throw new Error("Choose an MP4, MOV or WebM video.");
  const container = extension === ".webm" ? "matroska" : "mov";
  const { width, height, durationSeconds } = await inspectVideoFile(video, container);
  const staging = (await templateDirectory(stateDir, ["staging"], true))!;
  await using scratch = await NodeFSP.mkdtempDisposable(NodePath.join(staging, "analysis-"));
  const requestId = NodeCrypto.randomUUID();
  const image = NodePath.join(scratch.path, "sheet.jpg");
  const interval = durationSeconds / 6;
  const { stderr } = await run(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "info",
      "-threads",
      "1",
      "-filter_threads",
      "1",
      "-protocol_whitelist",
      "file",
      "-f",
      container,
      "-i",
      video,
      "-an",
      "-frames:v",
      "1",
      "-vf",
      `setpts=PTS-STARTPTS,select='lt(selected_n,6)*(isnan(prev_selected_t)+gte(t,selected_n*${interval}))',showinfo,scale=400:224:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=400:224:(ow-iw)/2:(oh-ih)/2,tile=3x2:padding=4:margin=4`,
      "-q:v",
      "3",
      image,
    ],
    scratch.path,
  ).catch((cause: unknown) => {
    throw new Error("The local FFmpeg installation could not extract frames from this video.", {
      cause,
    });
  });
  const sampleTimes = Array.from(
    stderr.matchAll(/\bn:\s*\d+\s+pts:\s*\d+\s+pts_time:([\d.e+-]+)/giu),
    (match) => Number(match[1]),
  );
  const imageInfo = await motionStat(image);
  if (!imageInfo || imageInfo.size < 1 || imageInfo.size > 1024 * 1024 || sampleTimes.length === 0)
    throw new Error("No inspection frames could be extracted from this video.");
  const source = { label, durationSeconds, width, height };
  const reference = { source, sampleTimes };
  const screenshot = await recordRequest(
    stateDir,
    threadId,
    { requestId, reference, ...(base && { base }) },
    image,
  );
  return {
    requestId,
    source,
    reference,
    sampleIntervalSeconds: interval,
    screenshot,
  };
}
