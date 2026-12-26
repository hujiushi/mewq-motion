// @effect-diagnostics nodeBuiltinImport:off - Check the native project directory boundary on a disposable filesystem.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { buildMotionProject, projectOpenPath } from "./motionProject.ts";

async function workspace() {
  const path = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "mewq-private-"));
  return {
    path,
    [Symbol.asyncDispose]: () => NodeFSP.rm(path, { recursive: true, force: true }),
  };
}

it("removes only the failed analysis and its survey staging area", async () => {
  await using parent = await workspace();
  await NodeFSP.mkdir(NodePath.join(parent.path, "previous"));
  const controller = new AbortController();
  const run = () =>
    buildMotionProject(
      NodePath.join(parent.path, "absent"),
      NodePath.join(parent.path, "sample.mp4"),
      parent.path,
      { audio: false, ocr: false, render: false },
      () => {},
      controller.signal,
    );
  expect(await run()).toBe("missing");
  controller.abort();
  expect(await run()).toBe("cancelled");
  expect(await NodeFSP.readdir(parent.path)).toEqual(["previous"]);
});

it("does not follow a redirected project or open a folder as a movie", async () => {
  await using parent = await workspace();
  const real = await NodeFSP.realpath(parent.path);
  const project = NodePath.join(real, "project");
  await NodeFSP.mkdir(project);
  expect(await projectOpenPath(project, false)).toBe(project);
  await NodeFSP.mkdir(NodePath.join(project, "preview.mp4"));
  await expect(projectOpenPath(project, true)).rejects.toThrow();
  const link = NodePath.join(real, "redirect");
  await NodeFSP.symlink(project, link, "junction");
  await expect(projectOpenPath(link, false)).rejects.toThrow();
});
