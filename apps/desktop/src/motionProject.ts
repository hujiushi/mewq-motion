// @effect-diagnostics nodeBuiltinImport:off - Manage the private working directory shared with the isolated Python runtime.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  MotionDeepSummary,
  type MotionDeepOptions,
  type MotionDeepResult,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { runDeep } from "./motionDeep.ts";
import { runSurvey } from "./motionSurvey.ts";

const decodeSummary = Schema.decodeSync(Schema.fromJsonString(MotionDeepSummary));

type Options = typeof MotionDeepOptions.Type;
type Summary = typeof MotionDeepSummary.Type;

function projectRunner(python: string, file: string, options: Options, summary: Summary) {
  const flags = [
    "--no-vlm",
    "--no-speakers",
    "--workers",
    "2",
    ...(!options.ocr || summary.warnings.includes("ocr-unavailable") ? ["--no-ocr"] : []),
    ...(!options.audio || summary.warnings.includes("stems-unavailable") ? ["--no-stems"] : []),
    ...(!options.audio || summary.warnings.includes("asr-unavailable") ? ["--no-asr"] : []),
  ];
  return `"""MewQ Motion local project. Invoke with python mewq-run.py COMMAND."""
import json
import os
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
source = ${JSON.stringify(file)}
python = ${JSON.stringify(python)}
commands = {
    "survey": ["survey", source, "-o", str(root), "--no-vlm"],
    "decompose": ["decompose", source, "-o", str(root)] + ${JSON.stringify(flags)},
    "review": ["review", str(root)],
    "apply-review": ["apply-review", str(root), "--by", "MewQ"],
    "plan": ["plan", str(root)],
    "code-remake": ["code-remake", str(root)],
    "compare": ["compare", source, str(root / "draft.mp4"), "-o", str(root / "compare")],
    "remake-plan": ["remake-plan", str(root / "breakdown.json")],
    "remake-run": ["remake-run", str(root / "remake" / "jobs.json"), "--dry-run"],
}
if len(sys.argv) != 2 or sys.argv[1] not in commands:
    raise SystemExit("Commands: " + ", ".join(commands))
env = {k: os.environ[k] for k in ("PATH","SYSTEMROOT","WINDIR","LOCALAPPDATA","APPDATA","USERPROFILE","HOME","TMP","TEMP","LANG","CAPSULE_CINEMA_ROOT","REA_VIDEO_MODELS") if k in os.environ}
capsule = Path(env.get("CAPSULE_CINEMA_ROOT") or Path(python).parents[2] / "capsule-cinema")
if sys.argv[1] in ("remake-plan", "remake-run"):
    if not capsule.is_absolute() or not (capsule / "scripts" / "remake_reference.py").is_file():
        raise SystemExit("Configure CAPSULE_CINEMA_ROOT with a trusted installation.")
    env["CAPSULE_CINEMA_ROOT"] = str(capsule)
    if sys.argv[1] == "remake-run" and not (capsule / ".venv" / "bin" / "python").exists():
        # The full upstream preflight imports provider SDKs even with no paid shots.
        # Use its offline job validator when no dedicated provider runtime exists.
        import runpy
        validator = runpy.run_path(str(capsule / "lib" / "src" / "remake_runner.py"))
        spec = json.loads((root / "remake" / "jobs.json").read_text(encoding="utf-8"))
        todo = validator["select_jobs"](spec, capsule)
        print(json.dumps({"dry_run": True, "provider_checks": False, "jobs": [item.get("id", item.get("shot")) for item in todo]}))
        raise SystemExit(0)
local = root / ".local"
local.mkdir(exist_ok=True)
env["REA_VIDEO_HOME"] = str(local)
meta = json.loads((root / "breakdown.json").read_text(encoding="utf-8"))["source"]
key = meta.get("sha256_head") or f"{meta.get('filename')}:{meta.get('duration')}"
(local / "sources.json").write_text(json.dumps({key:source}), encoding="utf-8")
result = subprocess.run([python, "-I", "-X", "utf8", "-m", "rea_video"] + commands[sys.argv[1]], cwd=root, env=env)
raise SystemExit(result.returncode)
`;
}

export async function buildMotionProject(
  python: string,
  file: string,
  parent: string,
  options: Options,
  progress: (percent: number) => void,
  signal: AbortSignal,
): Promise<typeof MotionDeepResult.Type> {
  let staging: string | undefined;
  let directory: string | undefined;
  let complete = false;
  try {
    signal.throwIfAborted();
    await NodeFSP.mkdir(parent, { recursive: true, mode: 0o700 });
    const project = await NodeFSP.mkdtemp(NodePath.join(parent, "reference-"));
    directory = project;
    staging = await NodeFSP.mkdtemp(NodePath.join(parent, ".survey-"));
    const overview = await runSurvey(python, file, (n) => progress(Math.round(n * 0.25)), {
      directory: staging,
      signal,
    });
    signal.throwIfAborted();
    if (typeof overview === "string") return overview;
    await runDeep(
      python,
      file,
      project,
      (n) => progress(25 + Math.floor(n * 0.74)),
      signal,
      options,
    );
    signal.throwIfAborted();
    await NodeFSP.rename(NodePath.join(staging, "survey"), NodePath.join(project, "survey"));
    const summaryPath = NodePath.join(project, "summary.json");
    if ((await NodeFSP.stat(summaryPath)).size > 2 * 1024 * 1024) return "failed";
    const summary = decodeSummary(await NodeFSP.readFile(summaryPath, "utf8"));
    if (
      !(summary.duration > 0) ||
      !summary.shots.length ||
      summary.shots.some((s) => s.start < 0 || s.end <= s.start)
    )
      return "failed";
    await NodeFSP.access(NodePath.join(project, "breakdown.json"));
    const preview =
      options.render &&
      (await NodeFSP.stat(NodePath.join(project, "preview.mp4")).then(
        (s) => s.isFile() && s.size > 0,
        () => false,
      ));
    await NodeFSP.writeFile(
      NodePath.join(project, "mewq-run.py"),
      projectRunner(python, file, options, summary),
      { flag: "wx", mode: 0o600 },
    );
    signal.throwIfAborted();
    progress(100);
    complete = true;
    return { ...summary, project, preview, images: overview.images, times: overview.times };
  } catch {
    return signal.aborted ? "cancelled" : "failed";
  } finally {
    if (staging)
      await NodeFSP.rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(
        () => undefined,
      );
    if (!complete && directory)
      await NodeFSP.rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch(
        () => undefined,
      );
  }
}

export async function projectOpenPath(project: string, preview: boolean) {
  const target = preview ? NodePath.join(project, "preview.mp4") : project;
  if ((await NodeFSP.realpath(target)) !== target) throw new Error("Reference path changed");
  const info = await NodeFSP.lstat(target);
  if (preview ? !info.isFile() : !info.isDirectory()) throw new Error("Invalid reference output");
  return target;
}
