// @effect-diagnostics nodeBuiltinImport:off -- Tests use disposable local workspaces and real FFmpeg output.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { describe, expect, it } from "@effect/vitest";

import {
  readMotionDelivery,
  startMotionDelivery,
  waitForMotionDelivery,
} from "./MotionDelivery.ts";

const ffmpeg = NodeUtil.promisify(NodeChildProcess.execFile);

async function fixture(root: string) {
  const workspace = NodePath.join(root, ".mewq-motion", "sessions", "example");
  const renderDirectory = NodePath.join(workspace, "renders");
  const relativePath = ".mewq-motion/sessions/example/renders/source-master-example.mp4";
  await NodeFSP.mkdir(renderDirectory, { recursive: true });
  await ffmpeg("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=teal:s=320x180:r=30",
    "-t",
    "1",
    "-pix_fmt",
    "yuv420p",
    NodePath.join(root, relativePath),
  ]);
  return {
    workspace,
    projectRoot: root,
    storageRoot: root,
    source: {
      kind: "storyboard" as const,
      relativePath,
      title: "海港来信",
      frames: 30,
      scenes: [{ title: "晨雾", caption: "一艘渔船驶入港口。", startFrame: 0, frames: 30 }],
    },
  };
}

describe("Motion delivery", () => {
  it("only creates selected outputs and pins local fallback copy to the validated revision", async () => {
    await using directory = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-delivery-"),
    );
    const input = await fixture(directory.path);
    expect(
      await startMotionDelivery({ ...input, preferences: { cover: false, copy: false } }),
    ).toBeNull();
    const started = await startMotionDelivery({
      ...input,
      preferences: { cover: false, copy: true },
    });
    const result = await waitForMotionDelivery(input.workspace, "storyboard");
    expect(result).toMatchObject({
      id: started?.id,
      status: "completed",
      source: { relativePath: input.source.relativePath },
      copy: { status: "completed", origin: "draft", content: { title: "海港来信" } },
    });
    expect(result?.cover).toBeUndefined();
    if (result?.copy?.status !== "completed") throw new Error("Missing delivery copy.");
    expect(
      await NodeFSP.readFile(NodePath.join(directory.path, result.copy.relativePath), "utf8"),
    ).toContain("一艘渔船驶入港口。");
    expect(await readMotionDelivery(input.workspace, "storyboard")).toEqual(result);
    expect(
      (await startMotionDelivery({ ...input, preferences: { cover: true, copy: true } }))?.id,
    ).toBe(started?.id);
  });

  it("generates PNG at the chosen ratio after an invalid image and keeps the original package when retried", async () => {
    await using directory = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-delivery-"),
    );
    const input = await fixture(directory.path);
    const request = {
      ...input,
      preferences: { cover: true, copy: false, coverRatio: "3:4" as const },
      candidate: { cover: { imagePath: "../outside.png", title: "港口 100% {time}: '一封信'" } },
    };
    await startMotionDelivery(request);
    const first = await waitForMotionDelivery(input.workspace, "storyboard");
    expect(first?.cover).toMatchObject({
      status: "completed",
      origin: "frame",
      ratio: "3:4",
      width: 900,
      height: 1200,
    });
    if (first?.cover?.status !== "completed") throw new Error("Missing delivery PNG.");
    const original = NodePath.join(directory.path, first.cover.relativePath);
    const originalBytes = await NodeFSP.readFile(original);
    expect(originalBytes.subarray(1, 4).toString("ascii")).toBe("PNG");

    await startMotionDelivery({ ...request, preferences: { cover: true, copy: false } }, true);
    const second = await waitForMotionDelivery(input.workspace, "storyboard");
    expect(second?.cover).toMatchObject({ status: "completed", ratio: "16:9" });
    expect(second?.id).not.toBe(first.id);
    expect(await NodeFSP.readFile(original)).toEqual(originalBytes);
  });

  it("uses validated agent artwork and copy for a separate current-cut package", async () => {
    await using directory = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-delivery-"),
    );
    const input = await fixture(directory.path);
    await ffmpeg("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      NodePath.join(directory.path, input.source.relativePath),
      "-frames:v",
      "1",
      "-c:v",
      "png",
      NodePath.join(directory.path, "background.png"),
    ]);
    const copy = {
      title: "The harbor",
      summary: "One letter at sunrise.",
      platformCopy: "The harbor\n#animation",
    };
    await startMotionDelivery({
      ...input,
      source: { ...input.source, kind: "cut" },
      preferences: { cover: true, copy: true, coverRatio: "1:1" },
      candidate: { cover: { imagePath: "background.png", layout: "center" }, copy },
    });
    expect(await waitForMotionDelivery(input.workspace, "cut")).toMatchObject({
      status: "completed",
      cover: { status: "completed", origin: "image", ratio: "1:1", width: 1080, height: 1080 },
      copy: { status: "completed", origin: "agent", content: copy },
    });
    expect(await readMotionDelivery(input.workspace, "storyboard")).toBeNull();
  });
});
