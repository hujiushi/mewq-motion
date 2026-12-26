import {
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import { mewqMotionWorkflowRecord } from "@t3tools/shared/composerContextReferences";
import { makeUnsafe } from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import { motionCreationProgress } from "./motionCreationProgress";

const runId = RunId.make("run");
const active = { runId, status: "running" } as const;

function tool(toolName: string, status: OrchestrationV2TurnItem["status"], run = runId) {
  const item = {
    id: TurnItemId.make(toolName),
    threadId: ThreadId.make("thread"),
    runId: run,
    type: "dynamic_tool",
    toolName,
    status,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    title: null,
    startedAt: null,
    completedAt: null,
    updatedAt: makeUnsafe("2026-11-29T08:00:00.000Z"),
    input: {},
  } satisfies OrchestrationV2TurnItem;
  return { item };
}

describe("Motion creation progress", () => {
  it("uses actual Motion calls in the current run and gives waiting priority", () => {
    const soundtrack = tool("t3-code.mewq_motion_prepare_engraving", "completed");
    const render = tool("mcp__t3-code__mewq_motion_render_engraving", "running");
    expect(motionCreationProgress([soundtrack], active, true, false)).toEqual({
      state: "running",
      stage: "soundtrack",
      completed: true,
      steps: [{ stage: "soundtrack", status: "completed" }],
    });
    expect(motionCreationProgress([soundtrack, render], active, true, false)).toEqual({
      state: "running",
      stage: "render",
      completed: false,
      steps: [
        { stage: "soundtrack", status: "completed" },
        { stage: "render", status: "running" },
      ],
    });
    expect(motionCreationProgress([render], active, true, true)).toEqual({
      state: "waiting",
      steps: [{ stage: "render", status: "running" }],
    });
    expect(
      motionCreationProgress(
        [tool("t3-code.mewq_motion_publish", "completed", RunId.make("previous"))],
        active,
        true,
        false,
      ),
    ).toEqual({ state: "running" });
  });

  it("offers recovery when a generation tool fails or the run finishes without media", () => {
    const failed = tool("mewq_motion_render", "failed");
    expect(motionCreationProgress([failed], active, true, false)).toEqual({
      state: "running",
      steps: [{ stage: "render", status: "failed" }],
    });
    expect(motionCreationProgress([failed], { runId, status: "failed" }, false, false)).toEqual({
      state: "failed",
      steps: [{ stage: "render", status: "failed" }],
    });
    const scaffold = tool("mewq_motion_create", "completed");
    expect(
      motionCreationProgress([scaffold], { runId, status: "completed" }, false, false),
    ).toEqual({ state: "unfinished", steps: [{ stage: "storyboard", status: "completed" }] });
  });

  it("records only observed stages and replaces failed attempts on retry", () => {
    const steps = [
      tool("mewq_motion_project", "completed"),
      tool("mewq_motion_inspect_personal_template", "completed"),
      tool("mewq_motion_prepare_personal_template", "failed"),
      tool("mewq_motion_prepare_personal_template", "completed"),
      tool("mewq_motion_publish", "running"),
    ];
    expect(motionCreationProgress(steps, active, true, false)?.steps).toEqual([
      { stage: "project", status: "completed" },
      { stage: "template", status: "completed" },
      { stage: "render", status: "completed" },
      { stage: "publish", status: "running" },
    ]);
    expect(
      motionCreationProgress(steps.slice(0, 2), { runId, status: "completed" }, false, false),
    ).toBeNull();
  });

  it("only offers recovery on the version that ran the task", () => {
    const target = { videoId: "first", videoRevisionId: "original" };
    const failed = tool("mewq_motion_render", "failed");
    const message = {
      item: {
        ...failed.item,
        type: "user_message",
        messageId: MessageId.make("create-first"),
        text: "Create the first video",
        inputIntent: "turn_start",
        context: { version: 1, records: [mewqMotionWorkflowRecord({}, target)] },
        attachments: [],
        createdBy: "user",
        creationSource: "web",
      } satisfies OrchestrationV2TurnItem,
    };
    const run = { runId, status: "failed" } as const;
    expect(
      motionCreationProgress([message, failed], run, false, false, { target, runs: [] }),
    ).toEqual({
      state: "failed",
      steps: [{ stage: "render", status: "failed" }],
    });
    expect(
      motionCreationProgress([message, failed], run, false, false, {
        target: { ...target, videoRevisionId: "new-version" },
        runs: [],
      }),
    ).toBeNull();
  });
});
