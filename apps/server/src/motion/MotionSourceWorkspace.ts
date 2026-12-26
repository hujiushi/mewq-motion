// @effect-diagnostics nodeBuiltinImport:off -- Reject junctions before descending into project directories.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { motionSessionDirectory } from "@t3tools/shared/motionPaths";
import { motionStat } from "./MotionStorage.ts";

export async function ensureMotionSourceWorkspace(projectRoot: string, scopedThreadId: string) {
  // Creating a local session would override the user's default external media storage.
  const sourceDirectory =
    motionSessionDirectory(scopedThreadId).replace(
      ".mewq-motion/sessions/",
      ".mewq-motion/sources/",
    ) + "/source";
  let directory = await NodeFSP.realpath(projectRoot);
  for (const segment of sourceDirectory.split("/")) {
    directory = NodePath.join(directory, segment);
    try {
      await NodeFSP.mkdir(directory);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    const info = await motionStat(directory);
    if (!info?.isDirectory() || info.isSymbolicLink())
      throw new Error("Expected a regular Motion source directory.");
  }
  for (const name of ["index.html", "render.mp4"]) {
    const info = await motionStat(NodePath.join(directory, name));
    if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink > 1))
      throw new Error("Expected a regular, unlinked Motion source file.");
  }
  return {
    sourceDirectory,
    sourceEntryPath: sourceDirectory + "/index.html",
    renderPath: sourceDirectory + "/render.mp4",
  };
}
