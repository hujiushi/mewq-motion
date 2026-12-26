// @effect-diagnostics nodeBuiltinImport:off -- This test exercises the native output folder and staged files.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  saveMotionExport,
  startMotionExport,
  waitForMotionExport,
  recoverMotionExport,
  cancelMotionExport,
  type MotionExportRun,
} from "./MotionExport.ts";

describe("Motion export files", () => {
  it("publishes no partial MP4 and cleans the staging directory on cancellation", async () => {
    await using temporary = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-export-test-"),
    );
    const source = NodePath.join(temporary.path, "source");
    await NodeFSP.writeFile(source, Buffer.alloc(256 * 1024, 1));
    const controller = new AbortController();
    await expect(
      saveMotionExport(source, temporary.path, "Motion", {
        signal: controller.signal,
        progress: ({ completed }) => {
          if (completed && completed > 0) controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await NodeFSP.readdir(temporary.path)).toEqual(["source"]);
  });
});

it("recovers only the matching published bytes and retries without overwriting changed files", async () => {
  await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "motion-job-"));
  const source = NodePath.join(dir.path, "source");
  await NodeFSP.writeFile(source, "encoded");
  const metadata = { relativePath: ".mewq-motion/renders/final-abc.mp4" };
  const run = async (task: MotionExportRun) => ({
    ...metadata,
    ...(await saveMotionExport(source, dir.path, "Movie", task, metadata)),
  });
  const input = { stateDir: dir.path, version: "one", target: "Movie.mp4" };
  const first = await startMotionExport(dir.path, "v1", run, input);
  const done = await waitForMotionExport(dir.path, "v1", first.id);
  expect(done?.status).toBe("completed");
  expect(await recoverMotionExport(dir.path, dir.path, "v1")).toEqual(done);
  expect(await recoverMotionExport(dir.path, dir.path, "v2", first.id)).toBeNull();
  const path = NodePath.join(dir.path, "Movie.mp4");
  await NodeFSP.writeFile(path, "changed");
  expect(await recoverMotionExport(dir.path, dir.path, "v1")).toMatchObject({ status: "failed" });
  const retry = await startMotionExport(dir.path, "v1", run, input);
  expect(await waitForMotionExport(dir.path, "v1", retry.id)).toMatchObject({
    fileName: "Movie (2).mp4",
  });
  expect(await NodeFSP.readFile(path, "utf8")).toBe("changed");
  expect(await recoverMotionExport(dir.path, dir.path, "v1", first.id)).toBeNull();
});

it("isolates versions, detects interrupted exports and keeps both active slots cancellable", async () => {
  await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "motion-job-"));
  const run = ({ signal }: MotionExportRun) =>
    new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  const input = { stateDir: dir.path, version: "one", target: "Movie.mp4" };
  const first = await startMotionExport(dir.path, "v1", run, input);
  const second = await startMotionExport(dir.path, "v2", run, input);
  try {
    expect(await startMotionExport(dir.path, "v1", run, input)).toEqual(first);
    await expect(
      startMotionExport(dir.path, "v1", run, { ...input, version: "two" }),
    ).rejects.toThrow("Another export");
    await expect(startMotionExport(dir.path, "v3", run, input)).rejects.toThrow("Wait for");
    expect(await recoverMotionExport(dir.path, dir.path, "v1")).toMatchObject({
      id: first.id,
      status: "failed",
    });
    expect(cancelMotionExport(dir.path, "v1", second.id)).toBeNull();
  } finally {
    cancelMotionExport(dir.path, "v1", first.id);
    cancelMotionExport(dir.path, "v2", second.id);
    await Promise.all([
      waitForMotionExport(dir.path, "v1", first.id),
      waitForMotionExport(dir.path, "v2", second.id),
    ]);
  }
  expect(await recoverMotionExport(dir.path, dir.path, "v2")).toEqual({
    id: second.id,
    status: "cancelled",
  });
});
