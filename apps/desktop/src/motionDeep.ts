// @effect-diagnostics nodeBuiltinImport:off - The CLI owns a tree of decoder processes that must be reaped as a group.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeReadline from "node:readline";

export interface DeepOptions {
  audio: boolean;
  ocr: boolean;
  render: boolean;
}

// Run decompose and code_remake together. The pinned release keeps the absolute
// source path in memory and writes only its basename to the portable breakdown.
const deepScript = `
import sys, json, os, tempfile, math, shutil, subprocess
from pathlib import Path

def offline(*args, **kwargs):
    raise OSError("local models only")
def audit(event, args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        offline()
sys.addaudithook(audit)
from rea_video import util
util.fetch = offline
from rea_video import pipeline, overlay, speech, stems, shots, packaging
from rea_video.media import video_info

video, options = sys.argv[1], json.loads(sys.argv[2])
out = Path.cwd()
warnings = []
def progress(value):
    print("progress", value, flush=True)

progress(1)
info = video_info(video)
audio = options["audio"] and info.has_audio
ocr = options["ocr"] and overlay.get_ocr() is not None
models = stems.models_dir()
separate = audio and (models / stems.MODEL_NAME).is_file()
asr = audio and speech.available() and (models / speech.VAD_NAME).is_file() and all(
    (models / speech.MODEL_DIR / f).is_file() for f in speech.MODEL_FILES)
if options["ocr"] and not ocr:
    warnings.append("ocr-unavailable")

def monitor(module, start, end):
    read_frames = module.iter_frames
    def count_frames(*args, **kwargs):
        total = max(1, info.duration * (kwargs.get("fps") or info.fps))
        last = 0
        for index, frame in enumerate(read_frames(*args, **kwargs)):
            value = start + int((end - start) * min(1, index / total))
            if value > last:
                progress(value)
                last = value
            yield frame
    module.iter_frames = count_frames
monitor(shots, 2, 25)
monitor(packaging, 26, 51)

with tempfile.TemporaryDirectory(dir=out) as home:
    os.environ["REA_VIDEO_HOME"] = home
    data = pipeline.decompose(video, out, use_vlm=False, whole_vlm=False, survey=False,
        memory=False, moments=False, workers=2, speakers=False, ocr=ocr, stems=separate, asr=asr)
    if audio and not (data.get("stems") or {}).get("ok"):
        warnings.append("stems-unavailable")
    elif audio and not data["stems"].get("effects"):
        warnings.append("effects-unavailable")
    if audio and not (data.get("speech") or {}).get("ok"):
        warnings.append("asr-unavailable")
    progress(70)
    summary = dict(duration=info.duration, audio=info.has_audio, warnings=warnings,
        shots=[dict(start=s["start"], end=s["end"]) for s in data["shots"]],
        beats=((data.get("audio") or {}).get("music") or {}).get("beats") or [])
    if options["render"]:
        if not (out / "frames/scenes.json").is_file():
            warnings.append("no-code-scenes")
        else:
            try:
                from rea_video.code_remake import code_remake
                result = code_remake(out, render=True, score=True)
                progress(96)
                preview = Path(result["video"])
                verified = video_info(preview)
                if verified.duration <= 0 or verified.vcodec != "h264":
                    raise ValueError("invalid preview")
                score = float(result["compare"]["score"])
                if not math.isfinite(score):
                    raise ValueError("invalid score")
                target = out / "preview.mp4"
                if audio:
                    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(preview), "-i", video,
                        "-map", "0:v:0", "-map", "1:a:0", "-map_metadata", "-1", "-map_chapters", "-1",
                        "-c:v", "copy", "-c:a", "aac", "-t", str(verified.duration), "-movflags", "+faststart",
                        str(target)], check=True)
                    if not video_info(target).has_audio:
                        raise ValueError("missing soundtrack")
                else:
                    shutil.copyfile(preview, target)
                summary["score"] = score
                if score < 0.5:
                    warnings.append("low-match")
            except Exception:
                (out / "preview.mp4").unlink(missing_ok=True)
                warnings.append("render-failed")
    if not summary["shots"] or not (out / "storyboard.jpg").is_file():
        raise ValueError("incomplete breakdown")
    (out / "summary.json").write_text(json.dumps(summary, allow_nan=False), encoding="utf-8")
`;

export async function runDeep(
  python: string,
  file: string,
  out: string,
  progress: (n: number) => void,
  signal: AbortSignal,
  options: DeepOptions,
): Promise<void> {
  signal.throwIfAborted();
  if (
    !NodePath.isAbsolute(file) ||
    !/\.(mp4|m4v|mov|mkv|webm|avi|mpeg|mpg)$/i.test(file) ||
    !(await NodeFSP.stat(file)).isFile() ||
    !NodePath.isAbsolute(out) ||
    (await NodeFSP.readdir(out)).length
  )
    throw new Error("Invalid reference or output directory");
  signal.throwIfAborted();
  const win = NodePath.sep === "\\";
  const { PATH, SystemRoot, WINDIR, LOCALAPPDATA, REA_VIDEO_MODELS } = process.env;
  const child = NodeChildProcess.spawn(
    python,
    ["-I", "-X", "utf8", "-c", deepScript, file, JSON.stringify(options)],
    {
      cwd: out,
      windowsHide: true,
      detached: !win,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        PATH,
        SystemRoot,
        WINDIR,
        LOCALAPPDATA,
        HOME: out,
        USERPROFILE: out,
        TEMP: out,
        TMP: out,
        REA_VIDEO_MODELS:
          REA_VIDEO_MODELS || NodePath.join(NodeOS.homedir(), ".cache/rea-video/models"),
        REA_VIDEO_THREADS: "2",
        OMP_NUM_THREADS: "2",
        OPENBLAS_NUM_THREADS: "2",
      },
    },
  );
  let last = 0;
  NodeReadline.createInterface({ input: child.stdout }).on("line", (line) => {
    const match = /^progress (\d{1,2})$/.exec(line);
    if (match && Number(match[1]) > last && !signal.aborted) {
      last = Number(match[1]);
      progress(last);
    }
  });
  const abort = AbortSignal.any([signal, AbortSignal.timeout(60 * 60 * 1000)]);
  const terminate = () => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    if (win) {
      NodeChildProcess.execFile(
        NodePath.join(SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"),
        ["/PID", String(child.pid), "/T", "/F"],
        { windowsHide: true, timeout: 10_000 },
        (error) => {
          if (error) child.kill();
        },
      );
    } else {
      try {
        NodeProcess.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }
  };
  try {
    const closed = new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    abort.addEventListener("abort", terminate, { once: true });
    if (abort.aborted) terminate();
    const code = await closed;
    abort.throwIfAborted();
    if (code !== 0) throw new Error("rea-video decomposition failed");
    progress(100);
  } finally {
    abort.removeEventListener("abort", terminate);
  }
}
