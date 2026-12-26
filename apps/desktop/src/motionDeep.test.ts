// @effect-diagnostics nodeBuiltinImport:off - Exercise the optional Python installation against private disposable directories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { expect, it } from "vite-plus/test";
import { runDeep } from "./motionDeep.ts";

const runtime = NodePath.resolve(import.meta.dirname, "../../../.git/mewq-toolchain/rea-video");
const python = NodePath.join(runtime, NodePath.sep === "\\" ? "Scripts/python.exe" : "bin/python");
const sample = NodePath.resolve(
  import.meta.dirname,
  "../../web/public/mewq-samples/science-explainer.mp4",
);
const options = { audio: false, ocr: false, render: true };

async function workspace() {
  const out = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "mewq-deep-"));
  return {
    out,
    [Symbol.asyncDispose]: () => NodeFSP.rm(out, { recursive: true, force: true, maxRetries: 3 }),
  };
}

it("rejects network sources, pre-cancelled jobs and reuse of a previous output", async () => {
  await using directory = await workspace();
  const controller = new AbortController();
  const start = (path: string) =>
    runDeep(python, path, directory.out, () => {}, controller.signal, options);
  await expect(start("https://example.org/sample.mp4")).rejects.toThrow("Invalid reference");
  await NodeFSP.writeFile(NodePath.join(directory.out, "summary.json"), "untouched");
  await expect(start(sample)).rejects.toThrow("Invalid reference");
  controller.abort();
  await expect(start(sample)).rejects.toMatchObject({ name: "AbortError" });
  expect(await NodeFSP.readFile(NodePath.join(directory.out, "summary.json"), "utf8")).toBe(
    "untouched",
  );
});

it.runIf(NodeFS.existsSync(python))(
  "stops live decoding without reporting completion",
  async () => {
    await using directory = await workspace();
    const controller = new AbortController();
    const progress: number[] = [];
    await expect(
      runDeep(
        python,
        sample,
        directory.out,
        (value) => {
          progress.push(value);
          if (value >= 2) controller.abort();
        },
        controller.signal,
        options,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(progress).toContain(2);
    expect(progress).not.toContain(100);
    expect(await NodeFSP.readdir(directory.out)).not.toContain("summary.json");
  },
);

it.runIf(NodeFS.existsSync(python))(
  "decomposes, renders and compares the science reference",
  async () => {
    await using directory = await workspace();
    await using source = await workspace();
    const clip = NodePath.join(source.out, "reference.mp4");
    await NodeUtil.promisify(NodeChildProcess.execFile)(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-i",
        sample,
        "-t",
        "2",
        "-vf",
        "fps=12,scale=320:180",
        "-c:v",
        "libx264",
        clip,
      ],
      { windowsHide: true },
    );
    const progress: number[] = [];
    await runDeep(
      python,
      clip,
      directory.out,
      (n) => progress.push(n),
      new AbortController().signal,
      options,
    );
    expect(progress.at(-1)).toBe(100);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    const summary = JSON.parse(
      await NodeFSP.readFile(NodePath.join(directory.out, "summary.json"), "utf8"),
    );
    expect(summary.duration).toBeCloseTo(2);
    expect(summary.shots[0].start).toBe(0);
    expect(summary.shots.at(-1).end).toBeCloseTo(2);
    expect(summary.score).toBeGreaterThanOrEqual(0);
    expect(summary.score).toBeLessThanOrEqual(1);
    expect(summary.warnings.includes("low-match")).toBe(summary.score < 0.5);
    for (const file of ["breakdown.json", "storyboard.jpg", "preview.mp4", "code/spec.json"]) {
      expect((await NodeFSP.stat(NodePath.join(directory.out, file))).size).toBeGreaterThan(0);
    }
  },
);
