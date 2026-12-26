// @effect-diagnostics nodeBuiltinImport:off -- Exercise real directory junctions on Windows.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import { scopeMotionWorkspace } from "@t3tools/shared/motionPaths";
import { ensureMotionSourceWorkspace } from "./MotionSourceWorkspace.ts";
import { resolveMotionStorage, setMotionStorageDefault } from "./MotionStorage.ts";

const version = (videoRevisionId: string) =>
  scopeMotionWorkspace("thread", { videoId: "work", videoRevisionId });

it("keeps editable files local and isolated without claiming the media session", async () => {
  await using tmp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "source-"));
  const root = await NodeFSP.realpath(tmp.path);
  const external = await NodeFSP.mkdtemp(NodePath.join(root, "external-"));
  const state = NodePath.join(root, "state");
  await setMotionStorageDefault(state, external);
  await NodeFSP.writeFile(NodePath.join(root, "index.html"), "root");
  const paths = await Promise.all(
    ["thread", "other", version("one"), version("two")].map((key) =>
      ensureMotionSourceWorkspace(root, key),
    ),
  );
  expect(new Set(paths.map((path) => path.sourceDirectory)).size).toBe(4);
  const legacy = paths[0]!;
  await NodeFSP.writeFile(NodePath.join(root, legacy.sourceEntryPath), "old");
  const key = scopeMotionWorkspace("thread", { videoId: "legacy", videoRevisionId: "initial" });
  expect(await ensureMotionSourceWorkspace(root, key)).toEqual(legacy);
  expect(await NodeFSP.readFile(NodePath.join(root, legacy.sourceEntryPath), "utf8")).toBe("old");
  expect(await NodeFSP.readFile(NodePath.join(root, "index.html"), "utf8")).toBe("root");
  expect((await resolveMotionStorage(root, key, true, state)).custom).toBe(true);
  for (const { renderPath } of paths) {
    expect(NodePath.isAbsolute(renderPath)).toBe(false);
    await NodeFSP.writeFile(NodePath.join(root, renderPath), "video", { flag: "wx" });
  }
});

it("rejects a junction before creating descendants and rejects linked entry files", async () => {
  await using tmp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "source-"));
  const outside = await NodeFSP.mkdtemp(NodePath.join(tmp.path, "outside-"));
  const root = await NodeFSP.mkdtemp(NodePath.join(tmp.path, "project-"));
  await NodeFSP.symlink(outside, NodePath.join(root, ".mewq-motion"), "junction");
  await expect(ensureMotionSourceWorkspace(root, "thread")).rejects.toThrow();
  expect(await NodeFSP.readdir(outside)).toEqual([]);
  const paths = await ensureMotionSourceWorkspace(tmp.path, version("one"));
  await NodeFSP.symlink(outside, NodePath.join(tmp.path, paths.sourceEntryPath), "junction");
  await expect(ensureMotionSourceWorkspace(tmp.path, version("one"))).rejects.toThrow();
});
