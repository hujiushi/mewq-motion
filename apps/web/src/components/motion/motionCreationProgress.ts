import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import { MotionVideoTarget, type OrchestrationV2Run, type RunId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { defaultMotionVideoTarget, isSameMotionVideoTarget } from "./motionVideoSelection";

const stages = {
  mewq_motion_project: "project",
  mewq_motion_inspect_personal_template: "template",
  mewq_motion_prepare_personal_template: "render",
  mewq_motion_export: "export",
  mewq_motion_prepare_engraving: "soundtrack",
  mewq_motion_create: "storyboard",
  mewq_motion_render_engraving: "render",
  mewq_motion_render: "render",
  mewq_motion_publish: "publish",
} as const;

export type MotionCreationStage = (typeof stages)[keyof typeof stages];
type StageEvent = { stage: MotionCreationStage; status: "running" | "completed" | "failed" };
export type MotionCreationProgress = { steps?: readonly StageEvent[] } & (
  | { state: "running"; stage?: MotionCreationStage; completed?: boolean }
  | { state: "waiting" | "failed" | "unfinished" }
);

function stageForTool(toolName: string | null): MotionCreationStage | undefined {
  // MCP adapters expose bare, dotted, and mcp__server__tool names.
  const name = toolName?.split(/\.|__/).at(-1);
  return name && Object.hasOwn(stages, name) ? stages[name as keyof typeof stages] : undefined;
}

type VisibleItems = ReadonlyArray<Pick<ThreadStructureVisibleTurnItem, "item">>;
type RunLineage = Pick<
  OrchestrationV2Run,
  | "id"
  | "restartContinuationOfRunId"
  | "manualContinuationOfRunId"
  | "usageLimitContinuationOfRunId"
>;
const isMotionVideoTarget = Schema.is(MotionVideoTarget);

function workflowForRun(items: VisibleItems, runs: readonly RunLineage[], firstRunId: RunId) {
  const visited = new Set<RunId>();
  let runId: RunId | null | undefined = firstRunId;
  while (runId && !visited.has(runId)) {
    visited.add(runId);
    const message = items.findLast(
      ({ item }) => item.runId === runId && item.type === "user_message",
    )?.item;
    if (message?.type === "user_message") {
      const record = message.context?.records.find(({ kind }) => kind === "mewq-motion-workflow");
      if (record && "payload" in record) return record.payload;
    }
    const run = runs.find(({ id }) => id === runId);
    runId =
      run?.restartContinuationOfRunId ??
      run?.manualContinuationOfRunId ??
      run?.usageLimitContinuationOfRunId;
  }
  return undefined;
}

export function motionCreationProgress(
  items: VisibleItems,
  run: { runId: RunId; status: OrchestrationV2Run["status"] } | null,
  busy: boolean,
  waiting: boolean,
  selection?: { target?: MotionVideoTarget | undefined; runs: readonly RunLineage[] },
): MotionCreationProgress | null {
  const payload = run ? workflowForRun(items, selection?.runs ?? [], run.runId) : undefined;
  const workflow = typeof payload === "object" && payload !== null ? payload : undefined;
  if (selection && run) {
    const target =
      workflow && "motionVideo" in workflow && isMotionVideoTarget(workflow.motionVideo)
        ? workflow.motionVideo
        : defaultMotionVideoTarget;
    if (!isSameMotionVideoTarget(target, selection.target)) return null;
  }
  // A provider may repeat a stage or skip earlier tools entirely. Only show observed states.
  const observed = new Map<MotionCreationStage, StageEvent>();
  if (run) {
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index]?.item;
      if (!item || item.runId !== run.runId) continue;
      if (item.type === "user_message") break;
      if (item.type !== "dynamic_tool") continue;
      const stage = stageForTool(item.toolName);
      const status = item.status;
      if (!stage || observed.has(stage)) continue;
      if (status === "running" || status === "completed" || status === "failed")
        observed.set(stage, { stage, status });
    }
  }
  const steps = [...observed.values()].reverse();
  const current = steps.at(-1);
  const history = steps.length ? { steps } : {};
  if (busy) {
    if (waiting) return { state: "waiting", ...history };
    if (current && current.status !== "failed")
      return {
        state: "running",
        stage: current.stage,
        completed: current.status === "completed",
        ...history,
      };
    return { state: "running", ...history };
  }
  const templateTask = workflow && ("template" in workflow || "personalTemplate" in workflow);
  const produced = steps.some(({ stage }) => stage !== "project" && stage !== "template");
  if (!produced && !templateTask) return null;
  if (run?.status === "failed" || current?.status === "failed")
    return { state: "failed", ...history };
  if (run?.status === "completed" || run?.status === "cancelled" || run?.status === "interrupted")
    return { state: "unfinished", ...history };
  return null;
}
