// @effect-diagnostics nodeBuiltinImport:off - Run the isolated Python CLI with hidden Windows subprocesses and a private temporary working directory.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeUtil from "node:util";
import type { MotionSurveyResult } from "@t3tools/contracts";

// The pinned CLI decodes once for change detection and again for the overview.
// Report frame-based estimates from those passes, reserving completion for validated output.
const surveyScript = `
from rea_video import shots, survey
from rea_video.cli import main
def monitor(module, start, end):
    original = module.iter_frames
    def frames(path, info, *args, **kwargs):
        fps = kwargs.get("fps") or info.fps
        total = (kwargs.get("duration") or info.duration) * fps
        last = -1
        for index, frame in enumerate(original(path, info, *args, **kwargs)):
            value = start + int((end - start) * min(1, index / max(1, total)))
            if value > last:
                print("progress", value, flush=True)
                last = value
            yield frame
    module.iter_frames = frames
monitor(shots, 0, 50)
monitor(survey, 50, 99)
raise SystemExit(main())
`;

type SurveyExport = { directory: string; signal: AbortSignal };
type Progress = (percent: number) => void;
let current:
  | {
      file: string;
      exports: Set<SurveyExport>;
      listeners: Set<Progress>;
      result: Promise<typeof MotionSurveyResult.Type>;
    }
  | undefined;
let latest = 0;

export async function runSurvey(
  python: string,
  file: string,
  progress?: Progress,
  save?: SurveyExport,
): Promise<typeof MotionSurveyResult.Type> {
  if (!NodePath.isAbsolute(file) || !/\.(mp4|m4v|mov|mkv|webm|avi|mpeg|mpg)$/i.test(file))
    return "failed";
  const id = ++latest;
  if (current?.file === file) {
    if (progress) current.listeners.add(progress);
    if (save) current.exports.add(save);
    return current.result;
  }
  if (current) await current.result;
  if (id !== latest) return "busy";
  const listeners = new Set<Progress>(progress ? [progress] : []);
  const destinations = new Set<SurveyExport>(save ? [save] : []);
  const job = {
    exports: destinations,
    file,
    listeners,
    result: readOverview(
      python,
      file,
      (value) => {
        for (const notify of listeners) notify(value);
      },
      destinations,
      save?.signal,
    ),
  };
  current = job;
  try {
    return await job.result;
  } finally {
    if (current === job) current = undefined;
  }
}

async function readOverview(
  python: string,
  file: string,
  progress: Progress,
  destinations: Set<SurveyExport>,
  signal?: AbortSignal,
): Promise<typeof MotionSurveyResult.Type> {
  try {
    try {
      await NodeFSP.access(python);
    } catch {
      return "missing";
    }
    if (!(await NodeFSP.stat(file)).isFile()) return "failed";
    const cwd = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "mewq-survey-"));
    try {
      const { PATH, SystemRoot, LOCALAPPDATA, WINDIR } = process.env;
      const execution = NodeUtil.promisify(NodeChildProcess.execFile)(
        python,
        ["-I", "-X", "utf8", "-c", surveyScript, "survey", file, "--no-vlm", "-o", cwd],
        {
          cwd,
          windowsHide: true,
          timeout: 300_000,
          ...(signal ? { signal } : {}),
          maxBuffer: 1024 * 1024,
          env: {
            PATH,
            SystemRoot,
            LOCALAPPDATA,
            WINDIR,
            HOME: cwd,
            USERPROFILE: cwd,
            TEMP: cwd,
            TMP: cwd,
            OMP_NUM_THREADS: "2",
          },
        },
      );
      const output = execution.child.stdout;
      if (output) {
        NodeReadline.createInterface({ input: output }).on("line", (line) => {
          const match = /^progress (\d{1,2})$/.exec(line);
          if (match) progress(Number(match[1]));
        });
      }
      await execution;
      const task = JSON.parse(
        await NodeFSP.readFile(NodePath.join(cwd, "survey", "overview.task.json"), "utf8"),
      );
      const { duration, times } = task.state;
      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        !Array.isArray(times) ||
        times.length < 1 ||
        times.length > 512 ||
        !times.every(Number.isFinite) ||
        !Array.isArray(task.images) ||
        task.images.length < 1 ||
        task.images.length > 8
      )
        return "failed";
      const images: string[] = [];
      let remaining = 4 * 1024 * 1024;
      for (const name of task.images) {
        if (typeof name !== "string" || !/^survey\/overview(?:_\d+)?\.jpg$/.test(name))
          return "failed";
        const path = NodePath.join(cwd, name);
        remaining -= (await NodeFSP.stat(path)).size;
        if (remaining < 0) return "failed";
        images.push((await NodeFSP.readFile(path)).toString("base64"));
      }
      for (const target of destinations) {
        if (!target.signal.aborted) {
          await NodeFSP.cp(
            NodePath.join(cwd, "survey"),
            NodePath.join(target.directory, "survey"),
            { recursive: true },
          );
        }
      }
      progress(100);
      return { duration, times, images };
    } finally {
      await NodeFSP.rm(cwd, { recursive: true, force: true, maxRetries: 3 });
    }
  } catch {
    return "failed";
  }
}
