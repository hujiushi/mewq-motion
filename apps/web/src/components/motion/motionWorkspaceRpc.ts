import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts";
import { connectionAtomRuntime } from "../../connection/runtime";

export const motionWorkspaceCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  tag: WS_METHODS.motionTimeline,
  label: "motion-timeline",
});
