// @effect-diagnostics nodeBuiltinImport:off -- Bundled executables resolve relative to the pinned runtime on the host.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as HostProcess from "@t3tools/shared/HostProcess";

export const WINDOWS_MOTION_RUNTIME_DIRECTORY = "mewq-motion-runtime";
export const MOTION_HYPERFRAMES_VERSION = "0.9.97";
export const WINDOWS_MOTION_RUNTIME_FILES = {
  ffmpeg: "ffmpeg/bin/ffmpeg.exe",
  ffprobe: "ffmpeg/bin/ffprobe.exe",
  hyperframes: "hyperframes/node_modules/hyperframes/bin/hyperframes.mjs",
  chromium: "chromium/chrome.exe",
  coverFont: "font/cover.ttf",
} as const;

type MotionTools = Partial<Record<keyof typeof WINDOWS_MOTION_RUNTIME_FILES, string>>;

export interface MotionFontFiles {
  readonly display?: string;
  readonly body?: string;
  readonly mono?: string;
}

const FONT_FILE_PATTERN = /\.(woff2|ttf|otf|ttc)$/i;

function existingFile(path: string | undefined): string | undefined {
  if (!path || !NodePath.isAbsolute(path)) return undefined;
  return NodeFS.statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;
}

function resolveRuntimeDirectory(
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  executable: string,
): string | undefined {
  const configured = environment.MEWQ_MOTION_RUNTIME_DIR;
  if (configured && NodePath.isAbsolute(configured)) return configured;
  if (platform === "win32" && NodePath.isAbsolute(executable)) {
    return NodePath.join(NodePath.dirname(executable), "resources", WINDOWS_MOTION_RUNTIME_DIRECTORY);
  }
  return undefined;
}

export function findMotionTools(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = HostProcess.Platform.defaultValue(),
  executable = process.execPath,
): MotionTools {
  if (platform !== "win32") return {};
  const directory = resolveRuntimeDirectory(environment, platform, executable);
  if (!directory) return {};
  const result: MotionTools = {};
  for (const key of Object.keys(WINDOWS_MOTION_RUNTIME_FILES) as Array<keyof MotionTools>) {
    const path = NodePath.join(directory, WINDOWS_MOTION_RUNTIME_FILES[key]);
    try {
      if (NodeFS.lstatSync(path).isFile()) result[key] = path;
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "ENOENT"
      )
        throw error;
    }
  }
  return result;
}

export function findMotionFonts(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = HostProcess.Platform.defaultValue(),
  executable = process.execPath,
): MotionFontFiles {
  let display: string | undefined;
  let body: string | undefined;
  let mono: string | undefined;

  const runtimeDirectory = resolveRuntimeDirectory(environment, platform, executable);
  if (runtimeDirectory) {
    const fontsDirectory = NodePath.join(runtimeDirectory, "fonts");
    if (NodeFS.statSync(fontsDirectory, { throwIfNoEntry: false })?.isDirectory()) {
      const files = NodeFS.readdirSync(fontsDirectory)
        .filter((name) => FONT_FILE_PATTERN.test(name))
        .sort((a, b) => a.localeCompare(b))
        .map((name) => NodePath.join(fontsDirectory, name))
        .filter((file) => Boolean(existingFile(file)));
      const pickByName = (pattern: RegExp) =>
        files.find((file) => pattern.test(NodePath.basename(file)));
      display = pickByName(/display|serif|heading|title|song|cover/i);
      body = pickByName(/body|sans|text|ui|hei|yahei/i);
      mono = pickByName(/mono|code|consol|jetbrains|fira/i);
      if (!display) display = files[0];
      if (!body) body = files.find((file) => file !== display && file !== mono) ?? files[0];
    }
    if (!display) {
      display = existingFile(NodePath.join(runtimeDirectory, WINDOWS_MOTION_RUNTIME_FILES.coverFont));
    }
  }

  const pickFirst = (candidates: readonly string[]) => candidates.find((candidate) => existingFile(candidate));
  if (platform === "win32") {
    const winDir =
      environment.WINDIR && NodePath.isAbsolute(environment.WINDIR)
        ? environment.WINDIR
        : "C:\\Windows";
    const systemFonts = NodePath.join(winDir, "Fonts");
    display ??= pickFirst([
      NodePath.join(systemFonts, "msyhbd.ttc"),
      NodePath.join(systemFonts, "simsun.ttc"),
      NodePath.join(systemFonts, "msyh.ttc"),
      NodePath.join(systemFonts, "simhei.ttf"),
    ]);
    body ??= pickFirst([
      NodePath.join(systemFonts, "msyh.ttc"),
      NodePath.join(systemFonts, "msyhbd.ttc"),
      NodePath.join(systemFonts, "simsun.ttc"),
    ]);
    mono ??= pickFirst([
      NodePath.join(systemFonts, "consola.ttf"),
      NodePath.join(systemFonts, "lucon.ttf"),
    ]);
  } else if (platform === "darwin") {
    display ??= pickFirst([
      "/System/Library/Fonts/Supplemental/Songti.ttc",
      "/System/Library/Fonts/STHeiti Medium.ttc",
      "/System/Library/Fonts/PingFang.ttc",
    ]);
    body ??= pickFirst([
      "/System/Library/Fonts/PingFang.ttc",
      "/System/Library/Fonts/Hiragino Sans GB.ttc",
      "/System/Library/Fonts/STHeiti Light.ttc",
    ]);
    mono ??= pickFirst([
      "/System/Library/Fonts/SFNSMono.ttf",
      "/System/Library/Fonts/Menlo.ttc",
    ]);
  } else {
    display ??= pickFirst([
      "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
      "/usr/share/fonts/noto-cjk/NotoSerifCJK-Bold.ttc",
      "/usr/share/fonts/truetype/noto/NotoSerifCJK-Bold.ttf",
      "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    ]);
    body ??= pickFirst([
      "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
      "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
      "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttf",
      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]);
    mono ??= pickFirst([
      "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
      "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ]);
  }

  return {
    ...(display ? { display } : {}),
    ...(body ? { body } : {}),
    ...(mono ? { mono } : {}),
  };
}

export function motionFontFiles(): MotionFontFiles {
  return findMotionFonts();
}

let bundled: MotionTools | undefined;
export const bundledMotionTools = () => (bundled ??= findMotionTools());

export function findMotionBrowser(
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  bundledBrowser?: string,
  playwrightBrowser?: string,
): string | undefined {
  const candidates = [environment.HYPERFRAMES_BROWSER_PATH, bundledBrowser, playwrightBrowser];
  if (platform === "win32") {
    const roots = new Set([
      environment.ProgramW6432,
      environment.ProgramFiles,
      environment["ProgramFiles(x86)"],
      environment.LOCALAPPDATA,
    ]);
    for (const root of roots) {
      if (!root || !NodePath.isAbsolute(root)) continue;
      candidates.push(
        NodePath.join(root, "Google", "Chrome", "Application", "chrome.exe"),
        NodePath.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
      );
    }
  }
  return candidates.find(
    (path) =>
      path &&
      NodePath.isAbsolute(path) &&
      NodeFS.statSync(path, { throwIfNoEntry: false })?.isFile(),
  );
}

export function motionBrowserExecutable() {
  const load = NodeModule.createRequire(import.meta.url);
  const { chromium } = load("playwright-core") as typeof import("playwright-core");
  return findMotionBrowser(
    process.env,
    HostProcess.Platform.defaultValue(),
    bundledMotionTools().chromium,
    chromium.executablePath(),
  );
}

export function motionToolExecutable(command: string) {
  return command === "ffmpeg" || command === "ffprobe"
    ? (bundledMotionTools()[command] ?? command)
    : command;
}

export function motionHyperframesEnvironment() {
  const tools = bundledMotionTools();
  return {
    ...(tools.ffmpeg ? { HYPERFRAMES_FFMPEG_PATH: tools.ffmpeg } : {}),
    ...(tools.ffprobe ? { HYPERFRAMES_FFPROBE_PATH: tools.ffprobe } : {}),
  };
}
