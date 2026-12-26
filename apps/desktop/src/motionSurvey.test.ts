// @effect-diagnostics nodeBuiltinImport:off - Exercise the optional Python installation against a real bundled video.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { runSurvey } from "./motionSurvey.ts";

const runtime = NodePath.resolve(import.meta.dirname, "../../../.git/mewq-toolchain/rea-video");
const python = NodePath.join(runtime, NodePath.sep === "\\" ? "Scripts/python.exe" : "bin/python");
const sample = NodePath.resolve(
  import.meta.dirname,
  "../../web/public/mewq-samples/science-explainer.mp4",
);

it("accepts only local video paths and reports a missing installation", async () => {
  expect(await runSurvey(python, "https://example.org/movie.mp4")).toBe("failed");
  expect(await runSurvey(python, "../movie.mp4")).toBe("failed");
  expect(await runSurvey(python, import.meta.filename)).toBe("failed");
  expect(await runSurvey(NodePath.join(runtime, "absent"), sample)).toBe("missing");
});

it.runIf(NodeFS.existsSync(python))("returns timed JPEG sheets for a local reference", async () => {
  const progress: number[] = [];
  const [result, duplicate] = await Promise.all([
    runSurvey(python, sample, (value) => progress.push(value)),
    runSurvey(python, sample),
  ]);
  expect(result).toBe(duplicate);
  if (typeof result === "string") throw new Error(result);
  expect(progress.at(-1)).toBe(100);
  expect(progress.some((n) => n > 0 && n < 50)).toBe(true);
  expect(progress.some((n) => n > 50 && n < 100)).toBe(true);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  expect(result.duration).toBeCloseTo(7.5);
  expect(result.images[0]).toMatch(/^\/9j\//);
  expect(result.times.length).toBeGreaterThan(1);
  expect(result.times).toEqual([...result.times].sort((a, b) => a - b));
  expect(JSON.stringify(result)).not.toContain("science-explainer");
});
