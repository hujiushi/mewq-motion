// @effect-diagnostics nodeBuiltinImport:off -- This test creates an actual Windows-style directory junction.
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeFSP from "node:fs/promises";
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import * as NodeCrypto from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { MOTION_TIMELINE_PATH, ThreadId, type MotionTimeline } from "@t3tools/contracts";
import { motionSessionDirectory, scopeMotionWorkspace } from "@t3tools/shared/motionPaths";
import { ensureMotionSourceWorkspace } from "./MotionSourceWorkspace.ts";
import { motionMediaPath, resolveMotionStorage } from "./MotionStorage.ts";
import { compositionHtml, motionRuntimeVersion } from "./MotionComposition.ts";
import {
  engravingStarterCss,
  engravingStarterHtml,
  engravingStarterScript,
} from "./MotionEngravingStarter.ts";
import { waitForMotionExport } from "./MotionExport.ts";

import {
  applyMotionTimeline,
  inspectMotionEdit,
  analyzeMotionEdit,
  proposeMotionEdit,
  createMotionProject,
  exportMotionVideo,
  publishMotionVideo,
  readMotionNarration,
  readMotionProject,
  renderMotionScene,
  replaceMotionVideoScene,
} from "./MotionWorkspace.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

describe("MewQ Motion workspace", () => {
  it("previews a scoped assistant cut, refuses stale edits and keeps the original version", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-assist-"),
    );
    const threadId = ThreadId.make("edit-owner");
    const { renderPath } = await ensureMotionSourceWorkspace(root.path, threadId);
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=320x180:r=30:d=2",
      "-c:v",
      "libx264",
      NodePath.join(root.path, renderPath),
    ]);
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd: root.path, threadId, action });
    const project = await publishMotionVideo(
      root.path,
      {
        title: "Edit",
        videoPath: renderPath,
        scenes: [
          { id: "first", title: "A", startSeconds: 0, endSeconds: 1 },
          { id: "second", title: "B", startSeconds: 1, endSeconds: 2 },
        ],
      },
      threadId,
    );
    const inspect = () => inspectMotionEdit(root.path, threadId);
    await expect(inspect()).rejects.toThrow(/approve/i);
    const initial = await run({
      type: "finalizeCreation",
      expectedMasterPath: project.masterPath!,
    });
    if (initial.type !== "workflow" || !initial.timeline?.id)
      throw new Error("No active timeline.");
    expect(initial.timeline.video.map((c) => c.media?.startFrame)).toEqual([0, 30]);
    const clipId = initial.timeline.video[1]!.id;
    const stage = (baseToken: string) =>
      proposeMotionEdit(root.path, threadId, {
        baseToken,
        summary: "Shorten and brighten B",
        operations: [
          { type: "trim", clipId, outFrame: 24 },
          { type: "grade", clipId, grade: { brightness: 0.15 } },
        ],
      });
    await expect(inspectMotionEdit(root.path, threadId, "other")).rejects.toThrow(/changed/);
    const first = await inspect();
    const analyze = (mode: "frames" | "beats" | "quality") =>
      analyzeMotionEdit(root.path, threadId, { mode, baseToken: first.baseToken });
    expect(await analyze("frames")).toMatchObject({
      report: {
        totalFrames: 60,
        samples: [
          { frame: 15, clipId: initial.timeline.video[0]!.id },
          { frame: 45, clipId, sourceFrame: 15 },
        ],
      },
      screenshot: { mimeType: "image/jpeg", data: expect.stringMatching(/^\/9j/) },
    });
    expect(await analyze("quality")).toMatchObject({
      report: { source: "preview", quality: { status: "checked" } },
    });
    expect(await analyze("beats")).toMatchObject({ report: { source: "mix", suggestedTrims: [] } });
    await expect(
      analyzeMotionEdit(root.path, threadId, {
        mode: "frames",
        baseToken: first.baseToken,
        frames: [60],
      }),
    ).rejects.toThrow(/inside/);
    const pending = await stage(first.baseToken);
    expect((await inspect()).baseToken).toBe(first.baseToken);
    const manual = { ...initial.timeline, sourceVolume: 0.6 };
    await run({ type: "save", timeline: manual });
    await expect(stage(first.baseToken)).rejects.toThrow(/changed/);
    await expect(analyze("frames")).rejects.toThrow(/changed/);
    await expect(
      run({ type: "applyEditProposal", proposalId: pending.proposalId }),
    ).rejects.toThrow(/changed/);
    const current = await inspect();
    const discard = await stage(current.baseToken);
    await run({ type: "discardEditProposal", proposalId: discard.proposalId });
    expect(await run({ type: "readEditProposal" })).toEqual({ type: "editProposal" });
    const revised = await stage(current.baseToken);
    await expect(
      run({ type: "discardEditProposal", proposalId: discard.proposalId }),
    ).rejects.toThrow(/refresh/i);
    expect(await run({ type: "read" })).toMatchObject({ editProposalId: revised.proposalId });
    const review = await run({ type: "readEditProposal" });
    if (review.type !== "editProposal" || !review.proposal) throw new Error("Missing preview");
    expect(review.proposal.timeline.video[1]).toMatchObject({
      outFrame: 24,
      grade: { brightness: 0.15 },
    });
    expect(
      await run({ type: "preview", timeline: review.proposal.timeline, bakeGrade: true }),
    ).toMatchObject({ type: "preview" });
    const applied = await run({ type: "applyEditProposal", proposalId: revised.proposalId });
    if (applied.type !== "editProposal" || !applied.applied?.id)
      throw new Error("No applied edit.");
    expect(applied.applied.id).not.toBe(initial.timeline.id);
    const appliedBase = await inspect();
    expect(
      await analyzeMotionEdit(root.path, threadId, {
        mode: "frames",
        baseToken: appliedBase.baseToken,
        frames: [53],
      }),
    ).toMatchObject({ report: { totalFrames: 54, samples: [{ clipId, sourceFrame: 23 }] } });
    expect(await run({ type: "read" })).toMatchObject({ timeline: applied.applied });
    await expect(run({ type: "save", timeline: manual })).rejects.toThrow(/changed/);
    expect(await run({ type: "openVersion", id: initial.timeline.id })).toMatchObject({
      timeline: manual,
    });
  }, 60000);

  it("reopens timed narration subtitles and burns them into only the mapped MP4 range", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-captions-"),
    );
    const source = NodePath.join(root.path, "source.mp4");
    const voice = NodePath.join(root.path, "voice.wav");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=320x180:r=30:d=2",
      "-pix_fmt",
      "yuv420p",
      source,
    ]);
    await execFile("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=660:d=2", voice]);
    const threadId = ThreadId.make("subtitle-owner");
    const input = { cwd: root.path, threadId };
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ ...input, action }, root.path);
    const published = await publishMotionVideo(
      root.path,
      {
        title: "Caption fixture",
        videoPath: "source.mp4",
        scenes: [{ id: "intro", title: "Intro", caption: "", startSeconds: 0, endSeconds: 2 }],
      },
      threadId,
      undefined,
      root.path,
    );
    const edit = await run({
      type: "finalizeCreation",
      expectedMasterPath: published.masterPath ?? null,
    });
    if (edit.type !== "workflow" || !edit.workflow.timelineId) throw new Error("Cut did not open.");
    const narration = await run({ type: "importAudio", path: voice });
    if (narration.type !== "audio") throw new Error("Missing narration asset.");
    const action = {
      type: "transcribeCaptions",
      sourceId: "voice",
      path: narration.asset.path,
      language: "zh",
      model: "base",
    } as const;
    await expect(
      readMotionNarration({ ...input, action }, action.path, root.path, AbortSignal.timeout(5000)),
    ).resolves.toHaveLength(32000);
    await expect(
      readMotionNarration(
        { ...input, threadId: ThreadId.make("subtitle-other"), action },
        action.path,
        root.path,
        AbortSignal.timeout(5000),
      ),
    ).rejects.toThrow(/unavailable/i);
    const timeline: MotionTimeline = {
      version: 1,
      id: edit.workflow.timelineId,
      sourceVolume: 1,
      video: [{ id: "intro", sceneId: "intro", inFrame: 0, outFrame: 60 }],
      audio: [
        {
          ...narration.asset,
          id: "voice",
          lane: "voice",
          startFrame: 24,
          inFrame: 15,
          outFrame: 45,
          volume: 1,
        },
      ],
      captions: [{ id: "cue", sourceId: "voice", startMs: 600, endMs: 1100, text: "周瑜 · 赤壁" }],
      captionStyle: "gold",
    };
    await run({ type: "save", revisionId: edit.workflow.revisionId, timeline });
    await expect(run({ type: "openVersion", id: edit.workflow.timelineId })).resolves.toMatchObject(
      { timeline: { captions: timeline.captions, captionStyle: "gold" } },
    );
    const { baseToken } = await inspectMotionEdit(root.path, threadId, undefined, root.path);
    const contact = await analyzeMotionEdit(
      root.path,
      threadId,
      { baseToken, mode: "frames", frames: [9, 30, 48] },
      root.path,
    );
    if (!("samples" in contact.report)) throw new Error("No contact sheet.");
    const luma = contact.report.samples.map((sample) => sample.meanLuma709_255);
    expect(luma[1]).toBeGreaterThan(luma[0]!);
    expect(luma[1]).toBeGreaterThan(luma[2]!);
    const exported = await run({ type: "export", timeline });
    if (exported.type !== "exported") throw new Error("Missing captioned video.");
    const frames = await Promise.all(
      ["0.3", "1.0", "1.6"].map(async (point) => {
        const { stdout } = await execFile(
          "ffmpeg",
          [
            "-v",
            "error",
            "-ss",
            point,
            "-i",
            NodePath.join(root.path, exported.relativePath),
            "-frames:v",
            "1",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "pipe:1",
          ],
          { encoding: "buffer", maxBuffer: 8 * 1024 * 1024 },
        );
        return stdout.some(
          (red, index) =>
            index % 3 === 0 &&
            red > 200 &&
            stdout[index + 1]! > 155 &&
            red - stdout[index + 2]! > 45,
        );
      }),
    );
    expect(frames).toEqual([false, true, false]);
    await using destination = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-captions-relocated-"),
    );
    await run({ type: "moveStorage", directory: destination.path });
    await expect(
      readMotionNarration({ ...input, action }, action.path, root.path, AbortSignal.timeout(5000)),
    ).resolves.toHaveLength(32000);
  });

  it("analyzes the published soundtrack in source time and keeps it inside the conversation", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-waveform-"),
    );
    const threadId = ThreadId.make("waveform-source");
    const source = NodePath.join(root.path, "pulses.mp4");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=160x90:r=30:d=3",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=sin(2*PI*90*t)*(0.7*between(t\\,0.5\\,0.55)+0.3*between(t\\,1.2\\,1.25)+0.9*between(t\\,2\\,2.05)):d=3",
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      source,
    ]);
    const project = await publishMotionVideo(
      root.path,
      {
        title: "Pulses",
        videoPath: "pulses.mp4",
        scenes: [{ id: "pulses", title: "Pulses", startSeconds: 0, endSeconds: 3 }],
      },
      threadId,
    );
    const action = { type: "audioAnalysis", path: project.masterPath! } as const;
    const result = await applyMotionTimeline({ cwd: root.path, threadId, action });
    expect(result.type).toBe("audioAnalysis");
    if (result.type !== "audioAnalysis") throw new Error("Soundtrack analysis was not returned.");
    const peaks = Buffer.from(result.peaks, "base64");
    expect(peaks).toHaveLength(90);
    expect(peaks[0]).toBeLessThan(5);
    expect(peaks[16]).toBeGreaterThan(100);
    expect(result.hits.some((time) => Math.abs(time - 2) < 0.04)).toBe(true);
    expect(result.soft.some((time) => Math.abs(time - 1.2) < 0.04)).toBe(true);
    await expect(applyMotionTimeline({ cwd: root.path, threadId, action })).resolves.toEqual(
      result,
    );
    await expect(
      applyMotionTimeline({ cwd: root.path, threadId: ThreadId.make("other"), action }),
    ).rejects.toThrow(/audio|media/i);
  });

  it("uses the engraving template accent on subtitle keywords, pulse lighting, and deterministic recoil/FX starter", () => {
    const html = engravingStarterHtml("An engraving", 2, "16:9", "#43b6be");
    expect(html).toContain('style="--accent: #43b6be"');
    expect(html).toContain('id="camera-rig"');
    expect(html).toContain('id="fx-canvas"');
    expect(html).toContain('id="pressure-vignette"');
    expect(engravingStarterCss).toMatch(/mark \{ color: var\(--accent\)/u);
    expect(engravingStarterCss).toMatch(/\.beam \{[^}]+var\(--accent\)/u);
    expect(engravingStarterCss).toContain("inset: -6.5%");
    expect(engravingStarterScript).toContain("export function beatRecoil");
    expect(engravingStarterScript).toContain("export function sheenSweep");
    expect(engravingStarterScript).toContain("export function renderEngravingFx");
  });

  it("keeps two works and their versions in one conversation with a rebuildable index", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-board-"),
    );
    const state = NodePath.join(root.path, "state");
    const threadId = ThreadId.make("multi-video");
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd: root.path, threadId, action }, state);
    await createMotionProject(
      root.path,
      {
        title: "My existing work",
        scenes: [{ id: "intro", title: "Intro", caption: "", seconds: 1 }],
      },
      threadId,
    );
    const first = await run({ type: "videoBoard" });
    expect(first).toMatchObject({ type: "videoBoard", videos: [{ title: "My existing work" }] });
    const second = await run({ type: "createVideo", title: "Another work" });
    if (second.type !== "videoBoard" || !second.selected) throw new Error("Expected another work.");
    const selected = second.selected;
    const draft = await applyMotionTimeline(
      { cwd: root.path, threadId, ...selected, action: { type: "read" } },
      state,
    );
    expect(draft).toMatchObject({ type: "workspace" });
    expect(draft).not.toHaveProperty("manifest");
    await createMotionProject(
      root.path,
      {
        title: "Agent-generated title",
        scenes: [{ id: "intro", title: "Intro", caption: "", seconds: 1 }],
      },
      scopeMotionWorkspace(threadId, selected),
      undefined,
      state,
    );
    const generated = await run({ type: "videoBoard" });
    expect(
      generated.type === "videoBoard" && generated.videos.find(({ id }) => id === selected.videoId),
    ).toMatchObject({ title: "Another work" });
    await applyMotionTimeline(
      {
        cwd: root.path,
        threadId,
        ...selected,
        action: { type: "setVideoMetadata", title: "Renamed work", summary: "" },
      },
      state,
    );
    const renamed = await run({ type: "videoBoard" });
    expect(
      renamed.type === "videoBoard" && renamed.videos.find(({ id }) => id === selected.videoId),
    ).toMatchObject({ title: "Renamed work" });
    const third = await run({ type: "createVideoVersion", videoId: selected.videoId });
    if (third.type !== "videoBoard" || !third.selected)
      throw new Error("Expected another version.");
    expect(third.selected).toMatchObject({ videoId: selected.videoId });
    expect(third.selected.videoRevisionId).not.toBe(selected.videoRevisionId);
    expect(third.videos).toHaveLength(2);
    expect(third.videos.find(({ id }) => id === selected.videoId)?.versions).toHaveLength(2);
    const legacy = await run({ type: "read" });
    expect(legacy.type === "workspace" && JSON.parse(legacy.manifest ?? "")?.title).toBe(
      "My existing work",
    );
  });

  it("forks an approved cut with a separate media path and keeps compatible edit settings", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-fork-"),
    );
    const state = NodePath.join(root.path, "state");
    const threadId = ThreadId.make("fork-work");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=320x180:r=30",
      "-t",
      "1",
      "-c:v",
      "libx264",
      NodePath.join(root.path, "source.mp4"),
    ]);
    const published = await publishMotionVideo(
      root.path,
      {
        title: "Approved",
        videoPath: "source.mp4",
        scenes: [{ id: "intro", title: "Intro", startSeconds: 0, endSeconds: 1 }],
      },
      threadId,
      undefined,
      state,
    );
    const run = (
      action: Parameters<typeof applyMotionTimeline>[0]["action"],
      target?: { videoId: string; videoRevisionId: string },
    ) => applyMotionTimeline({ cwd: root.path, threadId, ...target, action }, state);
    const initial = await run({
      type: "finalizeCreation",
      expectedMasterPath: published.masterPath!,
    });
    if (initial.type !== "workflow" || !initial.timeline) throw new Error("Missing original cut.");
    await run({ type: "save", timeline: { ...initial.timeline, sourceVolume: 0.4 } });
    const fork = await run({ type: "forkVideoRevision", revisionId: initial.workflow.revisionId });
    if (fork.type !== "videoBoard" || !fork.selected) throw new Error("Missing fork.");
    const current = await run({ type: "read" }, fork.selected);
    if (current.type !== "workspace") throw new Error("Missing workspace.");
    const manifest = JSON.parse(current.manifest ?? "") as { masterPath: string };
    expect(manifest.masterPath).not.toBe(published.masterPath);
    expect(await motionMediaPath(root.path, threadId, manifest.masterPath, state)).toBeDefined();
    expect(
      await motionMediaPath(root.path, ThreadId.make("other"), manifest.masterPath, state),
    ).toBeUndefined();
    const newEdit = await run(
      { type: "finalizeCreation", expectedMasterPath: manifest.masterPath },
      fork.selected,
    );
    expect(newEdit).toMatchObject({ type: "workflow", timeline: { sourceVolume: 0.4 } });
    const original = await run({ type: "read" });
    expect(original).toMatchObject({
      type: "workspace",
      timeline: { id: initial.timeline.id, sourceVolume: 0.4 },
    });
  });

  it("preserves a rendered engraving master byte for byte on publication", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-engraving-"),
    );
    const threadId = ThreadId.make("engraving-thread");
    const sessionKey = NodePath.basename(motionSessionDirectory(threadId));
    const directory = `.mewq-motion/engraving/${sessionKey}/${NodeCrypto.randomUUID()}`;
    await NodeFSP.mkdir(NodePath.join(root.path, directory), { recursive: true });
    const videoPath = `${directory}/engraving-${NodeCrypto.randomUUID()}.mp4`;
    const source = NodePath.join(root.path, videoPath);
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=black:s=1920x1080:r=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=250:sample_rate=44100",
      "-t",
      "0.5",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      source,
    ]);
    const published = await publishMotionVideo(
      root.path,
      {
        title: "Engraving",
        videoPath,
        scenes: [{ id: "intro", title: "Intro", startSeconds: 0, endSeconds: 0.5 }],
      },
      threadId,
    );
    expect(published.masterPath).toBeDefined();
    expect(await NodeFSP.readFile(NodePath.join(root.path, published.masterPath!))).toEqual(
      await NodeFSP.readFile(source),
    );
    expect(published.scenes[0]?.thumbnailPath).toMatch(/\.jpg$/);
  });

  it("finalizes rendered scenes without a master and lets a split segment be replaced independently", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-split-"),
    );
    const threadId = ThreadId.make("creation-split");
    const scene = { id: "shot", title: "Shot", caption: "Original", seconds: 1.2 };
    const title = "Scene-only creation";
    await createMotionProject(root.path, { title, scenes: [scene] }, threadId);
    const digest = NodeCrypto.createHash("sha256")
      .update(JSON.stringify([motionRuntimeVersion, compositionHtml(title, scene)]))
      .digest("hex")
      .slice(0, 24);
    const renders = NodePath.join(root.path, motionSessionDirectory(threadId), "renders");
    await NodeFSP.mkdir(renders);
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=320x180:r=30",
      "-t",
      "1.2",
      "-c:v",
      "libx264",
      NodePath.join(renders, `shot-${digest}.mp4`),
    ]);
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd: root.path, threadId, action });
    const draft = await readMotionProject(root.path, threadId);
    expect(draft.masterPath).toBeUndefined();
    expect(draft.scenes[0]?.rendered).toBe(true);
    const finalized = await run({ type: "finalizeCreation", expectedMasterPath: null });
    if (finalized.type !== "workflow") throw new Error("Expected finalization.");
    const resumed = await run({
      type: "resumeCreation",
      revisionId: finalized.workflow.revisionId,
    });
    if (resumed.type !== "workflow") throw new Error("Expected an editable creation.");
    const approved = await readMotionProject(root.path, threadId);
    const revisionId = resumed.workflow.revisionId;
    await run({
      type: "splitCreationScene",
      sceneId: "shot",
      frame: 18,
      expectedRelativePath: draft.scenes[0]!.relativePath!,
      revisionId,
    });
    const split = await readMotionProject(root.path, threadId);
    expect(split.masterPath).toBe(approved.masterPath);
    expect(split.scenes.map(({ startFrame, seconds }) => [startFrame, seconds])).toEqual([
      [0, 0.6],
      [18, 0.6],
    ]);
    const [left, right] = split.scenes;
    expect(left?.relativePath).not.toBe(right?.relativePath);
    const replaced = await replaceMotionVideoScene(
      root.path,
      {
        sceneId: right!.id,
        videoPath: right!.relativePath!,
        seconds: 0.6,
        expectedRelativePath: right!.relativePath!,
        expectedMasterPath: split.masterPath!,
        caption: "Rewritten only on the right",
      },
      threadId,
      revisionId,
    );
    expect(replaced.scenes[0]).toEqual(left);
    expect(replaced.scenes[1]?.caption).toBe("Rewritten only on the right");
  });

  it("moves a complete session to the chosen storage root while keeping logical media paths stable", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-storage-"),
    );
    const cwd = NodePath.join(root.path, "project");
    const state = NodePath.join(root.path, "state");
    const start = NodePath.join(root.path, "first");
    const target = NodePath.join(root.path, "second");
    await Promise.all([cwd, start, target].map((folder) => NodeFSP.mkdir(folder)));
    const threadId = ThreadId.make("storage-proof");
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd, threadId, action }, state);
    await run({ type: "setStorageDirectory", directory: start });
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=320x180:r=30",
      "-t",
      "0.5",
      "-c:v",
      "libx264",
      NodePath.join(cwd, "short.mp4"),
    ]);
    const published = await publishMotionVideo(
      cwd,
      {
        title: "Stored",
        videoPath: "short.mp4",
        scenes: [{ id: "one", title: "One", startSeconds: 0, endSeconds: 0.5 }],
      },
      threadId,
      undefined,
      state,
    );
    const media = published.masterPath!;
    const approved = await run({ type: "finalizeCreation", expectedMasterPath: media });
    if (approved.type !== "workflow" || !approved.timeline) throw new Error("Expected a new edit.");
    const canonical = await NodeFSP.realpath(cwd);
    const oldPath = (await motionMediaPath(cwd, threadId, media, state))!;
    expect(oldPath).toContain(start);
    const before = await NodeFSP.readFile(oldPath);
    const moved = await run({ type: "moveStorage", directory: target });
    expect(moved).toMatchObject({
      type: "workspace",
      storage: { custom: true, available: true },
      timeline: approved.timeline,
    });
    const newPath = (await motionMediaPath(cwd, threadId, media, state))!;
    expect(newPath).toContain(target);
    expect(await NodeFSP.readFile(newPath)).toEqual(before);
    expect(await NodeFSP.readFile(oldPath)).toEqual(before);
    expect(await NodeFSP.readFile(NodePath.join(cwd, "short.mp4"))).not.toHaveLength(0);
    expect(
      (await resolveMotionStorage(canonical, "another-thread", false, state)).workspace,
    ).toBeUndefined();
    await NodeFSP.rename(target, NodePath.join(root.path, "disconnected"));
    expect(await run({ type: "read" })).toMatchObject({
      type: "workspace",
      storage: { custom: true, available: false },
    });
    expect(await motionMediaPath(cwd, threadId, media, state)).toBeUndefined();
  });

  it("locks the approved source, then preserves its cut when a new creation revision begins", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-stage-"),
    );
    const threadId = ThreadId.make("motion-stage");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=320x180:r=30",
      "-t",
      "0.6",
      "-c:v",
      "libx264",
      NodePath.join(root.path, "clip.mp4"),
    ]);
    const publication = {
      title: "Draft",
      videoPath: "clip.mp4",
      scenes: [{ id: "shot", title: "Shot", startSeconds: 0, endSeconds: 0.6 }],
    };
    const first = await publishMotionVideo(root.path, publication, threadId);
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd: root.path, threadId, action });
    const approved = await run({ type: "finalizeCreation", expectedMasterPath: first.masterPath! });
    if (approved.type !== "workflow") throw new Error("Expected the approved workflow.");
    expect(approved.workflow.stage).toBe("post");
    await expect(publishMotionVideo(root.path, publication, threadId)).rejects.toThrow(/locked/i);
    const cutId = approved.workflow.timelineId!;
    const returned = await run({
      type: "resumeCreation",
      revisionId: approved.workflow.revisionId,
    });
    if (returned.type !== "workflow") throw new Error("Expected the new workflow.");
    expect(returned.workflow.stage).toBe("create");
    expect(returned.workflow.revisionId).not.toBe(approved.workflow.revisionId);
    await expect(
      publishMotionVideo(root.path, publication, threadId, approved.workflow.revisionId),
    ).rejects.toThrow(/revision/i);
    await publishMotionVideo(root.path, publication, threadId, returned.workflow.revisionId);
    const next = await run({ type: "finalizeCreation", expectedMasterPath: first.masterPath! });
    expect(next).toMatchObject({ type: "workflow", workflow: { stage: "post" } });
    expect(await run({ type: "versions" })).toMatchObject({
      type: "versions",
      ids: expect.arrayContaining([cutId]),
    });
    expect(await run({ type: "openVersion", id: cutId })).toMatchObject({
      type: "version",
      timeline: { id: cutId, video: [{ media: { path: first.masterPath } }] },
    });
  });

  it("publishes the Agent's cuts from a finished video and replaces only the targeted scene", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-publish-"),
    );
    const source = NodePath.join(root.path, "finished.mp4");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=180x320:r=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440",
      "-t",
      "1.5",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      source,
    ]);
    const scenes = [
      { id: "intro", title: "Intro", startSeconds: 0, endSeconds: 0.5 },
      { id: "ending", title: "Ending", startSeconds: 0.5, endSeconds: 1.5 },
    ];
    const input = { title: "Finished", videoPath: "finished.mp4", scenes };
    await expect(
      publishMotionVideo(root.path, { ...input, videoPath: "../finished.mp4" }),
    ).rejects.toThrow(/inside the project/i);
    const published = await publishMotionVideo(root.path, input);
    expect(published.outputPath).toBe(published.masterPath);
    expect(published.masterFrames).toBe(45);
    expect(published.scenes.map(({ startFrame }) => startFrame)).toEqual([0, 15]);
    expect(
      published.scenes.map(({ id, seconds, rendered }) => ({ id, seconds, rendered })),
    ).toEqual([
      { id: "intro", seconds: 0.5, rendered: true },
      { id: "ending", seconds: 1, rendered: true },
    ]);
    expect(published.scenes[0]?.thumbnailPath).toMatch(/\.jpg$/);
    expect(await readMotionProject(root.path)).toEqual(published);
    await expect(publishMotionVideo(root.path, { ...input, scenes: [scenes[1]!] })).rejects.toThrow(
      /cover/i,
    );
    expect(await readMotionProject(root.path)).toEqual(published);

    const replaced = await replaceMotionVideoScene(root.path, {
      sceneId: "ending",
      videoPath: "finished.mp4",
      seconds: 0.8,
      title: "New ending",
      caption: "Updated scene text",
    });
    expect(replaced.scenes[0]).toEqual(published.scenes[0]);
    expect(replaced.scenes[1]).toMatchObject({
      seconds: 0.8,
      rendered: true,
      title: "New ending",
      caption: "Updated scene text",
    });
    expect(replaced.scenes[1]?.relativePath).not.toBe(published.scenes[1]?.relativePath);
    expect(replaced.outputPath).toBeUndefined();
    expect(await readMotionProject(root.path)).toEqual(replaced);
    const output = await exportMotionVideo(root.path);
    const probe = await execFile("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type:format=duration",
      "-of",
      "json",
      NodePath.join(root.path, output.relativePath),
    ]);
    expect(JSON.parse(probe.stdout)).toMatchObject({
      streams: [{ codec_type: "video" }, { codec_type: "audio" }],
    });

    const voice = NodePath.join(root.path, "voice.wav");
    await execFile("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=700",
      "-t",
      "1",
      voice,
    ]);
    const imported = await applyMotionTimeline({
      cwd: root.path,
      action: { type: "importAudio", path: voice },
    });
    expect(imported.type).toBe("audio");
    if (imported.type !== "audio") throw new Error("Audio import did not return an asset.");
    expect(imported.asset.peaks.some((height) => height > 0)).toBe(true);
    const timeline: MotionTimeline = {
      version: 1,
      sourceVolume: 0,
      video: [
        { id: "b", sceneId: "ending", inFrame: 6, outFrame: 24 },
        { id: "a", sceneId: "intro", inFrame: 0, outFrame: 12 },
      ],
      audio: [
        {
          ...imported.asset,
          id: "voice",
          lane: "voice",
          startFrame: 9,
          inFrame: 0,
          outFrame: 21,
          volume: 0.8,
        },
      ],
    };
    const exported = await applyMotionTimeline({
      cwd: root.path,
      action: { type: "export", timeline },
    });
    if (exported.type !== "exported") throw new Error("Timeline export did not return a video.");
    const edited = await execFile("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type:format=duration",
      "-of",
      "json",
      NodePath.join(root.path, exported.relativePath),
    ]);
    expect(JSON.parse(edited.stdout)).toMatchObject({
      streams: [{ codec_type: "video" }, { codec_type: "audio" }],
      format: { duration: "1.000000" },
    });
    expect(
      JSON.parse(await NodeFSP.readFile(NodePath.join(root.path, MOTION_TIMELINE_PATH), "utf8")),
    ).toEqual({ ...timeline, lastExportPath: exported.relativePath });

    const session = ThreadId.make("motion-session");
    const other = ThreadId.make("another-session");
    await expect(readMotionProject(root.path, session)).rejects.toThrow();
    const run = (action: Parameters<typeof applyMotionTimeline>[0]["action"]) =>
      applyMotionTimeline({ cwd: root.path, threadId: session, action });
    await run({ type: "importLegacy" });
    await expect(readMotionProject(root.path, other)).rejects.toThrow();
    expect(await readMotionProject(root.path)).toMatchObject({ masterPath: replaced.masterPath });
    const copied = await readMotionProject(root.path, session);
    expect(copied.masterPath).toContain(motionSessionDirectory(session));
    const original = await run({ type: "openVersion", id: "main" });
    if (original.type !== "version") throw new Error("Imported edit was not found.");
    expect(original.timeline.video.map((clip) => clip.media?.startFrame)).toEqual([15, 0]);
    const resumed = await run({ type: "resumeCreation", revisionId: "initial" });
    if (resumed.type !== "workflow") throw new Error("Creation did not reopen.");
    const revisionId = resumed.workflow.revisionId;
    const mark = {
      id: "intro-note",
      sceneId: "intro",
      sceneFrame: 8,
      mediaPath: copied.scenes[0]!.relativePath!,
      text: "Keep the title clear of the face.",
      region: { left: 0.2, top: 0.1, right: 0.5, bottom: 0.8 },
    };
    await expect(run({ type: "saveReviewMark", revisionId, mark })).resolves.toEqual({
      type: "reviewMarks",
      marks: [mark],
    });
    await expect(run({ type: "read" })).resolves.toMatchObject({ reviewMarks: [mark] });
    await expect(
      run({
        type: "saveReviewMark",
        revisionId,
        mark: { ...mark, sceneFrame: 300 },
      }),
    ).rejects.toThrow(/scene or frame/i);
    const otherWorkspace = await applyMotionTimeline({
      cwd: root.path,
      threadId: other,
      action: { type: "read" },
    });
    expect(otherWorkspace).not.toHaveProperty("reviewMarks");
    const replacement = {
      batchId: "batch",
      expectedMasterPath: copied.masterPath!,
      videoPath: "finished.mp4",
      seconds: 0.5,
    };
    await NodeFSP.copyFile(
      NodePath.join(root.path, exported.relativePath),
      NodePath.join(root.path, "review-replacement.mp4"),
    );
    await replaceMotionVideoScene(
      root.path,
      {
        ...replacement,
        videoPath: "review-replacement.mp4",
        sceneId: "intro",
        title: "Changed intro",
      },
      session,
      revisionId,
    );
    const staged = await replaceMotionVideoScene(
      root.path,
      { ...replacement, sceneId: "ending", title: "Changed ending" },
      session,
      revisionId,
    );
    expect(staged.masterPath).toBe(copied.masterPath);
    expect(staged.scenes).toEqual(copied.scenes);
    expect(staged.batch?.candidates.map(({ id }) => id)).toEqual(["intro", "ending"]);
    await run({ type: "approveBatch", batchId: "batch", sceneIds: ["intro"] });
    const approved = await readMotionProject(root.path, session);
    expect(approved.masterPath).not.toBe(copied.masterPath);
    expect(approved.scenes.map(({ title }) => title)).toEqual(["Changed intro", "New ending"]);
    expect(approved.scenes[1]?.relativePath).toBe(copied.scenes[1]?.relativePath);
    expect(approved.batch?.candidates.map(({ id }) => id)).toEqual(["ending"]);
    await expect(run({ type: "read" })).resolves.toMatchObject({ reviewMarks: [mark] });
    await expect(
      run({
        type: "saveReviewMark",
        revisionId: approved.workflow!.revisionId,
        mark,
      }),
    ).rejects.toThrow(/scene or frame/i);
    await expect(run({ type: "removeReviewMark", id: mark.id })).resolves.toEqual({
      type: "reviewMarks",
      marks: [],
    });
    await expect(
      replaceMotionVideoScene(
        root.path,
        { ...replacement, sceneId: "ending" },
        session,
        revisionId,
      ),
    ).rejects.toThrow(/master has changed/i);
    await run({ type: "discardBatch", batchId: "batch" });
    const pinnedEdit = original.timeline;
    await run({ type: "finalizeCreation", expectedMasterPath: approved.masterPath! });
    await run({ type: "openVersion", id: "main" });
    const effectTimeline: MotionTimeline = {
      ...pinnedEdit,
      sourceVolume: 1,
      audio: pinnedEdit.audio.map((clip) => ({
        ...clip,
        gainDb: 3,
        pitch: 3,
        fadeIn: { startFrame: 0, endFrame: 4 },
        fadeOut: { startFrame: 17, endFrame: 21 },
      })),
      video: pinnedEdit.video.map((clip, index) =>
        index === 0
          ? {
              ...clip,
              grade: {
                saturation: 0.8,
                temperature: 0.15,
                "red.hue": 0.3,
                grain: 0.1,
                keyframes: {
                  saturation: [
                    { frame: 0, value: 0.8 },
                    { frame: 12, value: 1.2 },
                  ],
                },
              },
              keyframes: [
                { frame: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
                { frame: 12, x: 20, y: 0, scale: 1.1, rotation: 5, opacity: 0.8 },
              ],
            }
          : clip,
      ),
      adjustments: [{ id: "grade", startFrame: 10, endFrame: 25, grade: { contrast: 1.2 } }],
    };
    const proxy = await run({ type: "preview", timeline: effectTimeline, bakeGrade: true });
    expect(proxy).toMatchObject({
      type: "preview",
      relativePath: expect.stringContaining("/proxy-"),
    });
    const settings = {
      title: "Silk Road",
      resolution: 720,
      frameRate: 24,
      quality: "high",
      audioSampleRate: 44100,
      fastStart: true,
      directory: root.path,
    } as const;
    await NodeFSP.writeFile(NodePath.join(root.path, "Silk Road.mp4"), "keep this file");
    const started = await run({ type: "startExport", timeline: effectTimeline, settings });
    if (started.type !== "exportJob" || !started.job) throw new Error("Export did not start.");
    expect(started.job.status).not.toBe("completed");
    const foreign = await applyMotionTimeline({
      cwd: root.path,
      threadId: other,
      action: { type: "exportStatus", id: started.job.id },
    });
    expect(foreign).toEqual({ type: "exportJob", job: null });
    const graded = await waitForMotionExport(
      await NodeFSP.realpath(root.path),
      session,
      started.job.id,
    );
    if (graded?.status !== "completed")
      throw new Error(graded?.status === "failed" ? graded.error : "Graded edit did not export.");
    expect(graded.filePath).toBe(NodePath.join(root.path, "Silk Road (2).mp4"));
    expect(graded.quality).toMatchObject({ status: "checked", audio: true, issues: [] });
    expect(await NodeFSP.readFile(NodePath.join(root.path, "Silk Road.mp4"), "utf8")).toBe(
      "keep this file",
    );
    expect(await NodeFSP.readFile(graded.filePath)).toEqual(
      await NodeFSP.readFile(NodePath.join(root.path, graded.relativePath)),
    );
    const gradedProbe = await execFile("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_name,width,height,r_frame_rate,sample_rate:format=duration",
      "-of",
      "json",
      NodePath.join(root.path, graded.relativePath),
    ]);
    expect(JSON.parse(gradedProbe.stdout)).toMatchObject({
      streams: [
        { codec_name: "h264", width: 720, height: 1280, r_frame_rate: "24/1" },
        { codec_name: "aac", sample_rate: "44100" },
      ],
    });
    const reopened = await run({ type: "openVersion", id: "main" });
    expect(reopened).toMatchObject({
      type: "version",
      timeline: { ...effectTimeline, lastExportPath: graded.relativePath },
    });
  });

  it("persists a new demo without treating arbitrary text as rendered media", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-motion-test-"),
    );
    const project = await createMotionProject(root.path);

    expect(project.scenes.map((scene) => scene.rendered)).toEqual([false, false, false]);
    expect(await readMotionProject(root.path)).toEqual(project);

    const masterPath = ".mewq-motion/renders/final-aaaaaaaaaaaaaaaaaaaaaaaa.mp4";
    const masterFile = NodePath.join(root.path, masterPath);
    await NodeFSP.mkdir(NodePath.dirname(masterFile), { recursive: true });
    await NodeFSP.writeFile(masterFile, "existing master");
    await NodeFSP.writeFile(
      NodePath.join(root.path, ".mewq-motion", "motion.json"),
      JSON.stringify({ ...project, masterPath, outputPath: masterPath, masterFrames: 270 }),
    );
    expect((await createMotionProject(root.path, project)).masterPath).toBe(masterPath);

    const input = {
      title: project.title,
      scenes: project.scenes.map((scene) =>
        scene.id === project.scenes[0]?.id
          ? { ...scene, focusX: 65, caption: "一段新旁白" }
          : scene,
      ),
    };
    const edited = await createMotionProject(root.path, input);
    expect(edited.scenes[0]).toMatchObject({ focusX: 65, caption: "一段新旁白", rendered: false });
    expect(edited.scenes.slice(1)).toEqual(project.scenes.slice(1));
    expect(edited.masterPath).toBeUndefined();
    expect(edited.outputPath).toBeUndefined();
    expect(await NodeFSP.readFile(masterFile, "utf8")).toBe("existing master");
    expect(
      JSON.parse(
        await NodeFSP.readFile(NodePath.join(root.path, ".mewq-motion", "motion.json"), "utf8"),
      ),
    ).toEqual(edited);
  });

  it("rejects invalid scene IDs or style values before writing or spawning anything", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-motion-test-"),
    );
    const valid = { id: "first", title: "First", caption: "test", seconds: 2 };
    await expect(
      createMotionProject(root.path, { title: "test", scenes: [{ ...valid, id: "../escape" }] }),
    ).rejects.toThrow(/scene ID/i);
    await expect(
      createMotionProject(root.path, {
        title: "test",
        scenes: [{ ...valid, accent: "url(https://outside.invalid)" }],
      }),
    ).rejects.toThrow(/accent/i);
    await createMotionProject(root.path, { title: "test", scenes: [valid] });
    await expect(renderMotionScene(root.path, "../first")).rejects.toThrow(/scene ID/i);
    expect((await readMotionProject(root.path)).scenes).toEqual([{ ...valid, rendered: false }]);
  });

  it("does not follow an existing work directory junction or trust user-supplied output paths", async () => {
    await using root = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-motion-test-"),
    );
    const outside = NodePath.join(root.path, "unrelated");
    const project = NodePath.join(root.path, "project");
    await NodeFSP.mkdir(outside);
    await NodeFSP.mkdir(project);
    await NodeFSP.symlink(outside, NodePath.join(project, ".mewq-motion"), "junction");
    await expect(createMotionProject(project)).rejects.toThrow(/directory/i);
    await expect(NodeFSP.readFile(NodePath.join(outside, "motion.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });

    const workspace = await createMotionProject(root.path);
    await NodeFSP.writeFile(
      NodePath.join(root.path, ".mewq-motion", "motion.json"),
      JSON.stringify({
        ...workspace,
        outputPath: "../secret.mp4",
        scenes: workspace.scenes.map((scene) => ({
          ...scene,
          rendered: true,
          relativePath: "../secret.mp4",
        })),
      }),
    );
    expect(await readMotionProject(root.path)).toEqual(workspace);
  });
});
