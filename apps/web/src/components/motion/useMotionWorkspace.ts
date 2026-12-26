import { useEffect, useRef, useState } from "react";
import {
  type MotionTimelineResult,
  type MotionVideoTarget,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useAtomCommand } from "../../state/use-atom-command";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

export type MotionWorkspaceSnapshot = Extract<MotionTimelineResult, { type: "workspace" }>;

export function useMotionWorkspace(
  thread: ScopedThreadRef,
  cwd: string,
  enabled: boolean,
  revision: string | null,
  target?: MotionVideoTarget,
) {
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const scope = JSON.stringify([thread.environmentId, thread.threadId, cwd, target]);
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    data: MotionWorkspaceSnapshot | null;
  }>();
  const latest = useRef(0);
  const refresh = useStableCallback(async (signal?: AbortSignal) => {
    if (!enabled) return;
    const request = ++latest.current;
    const result = await run(
      {
        environmentId: thread.environmentId,
        input: { cwd, threadId: thread.threadId, ...target, action: { type: "read" } },
      },
      signal ? { signal } : undefined,
    );
    if (signal?.aborted || request !== latest.current) return;
    if (result._tag === "Success" && result.value.type === "workspace") {
      setSnapshot({ scope, data: result.value });
    } else {
      setSnapshot((current) => (current?.scope === scope ? current : { scope, data: null }));
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads the Motion workspace when the server reports a workspace mutation.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the scope and workspace revision invalidate the server read.
  }, [scope, enabled, revision, refresh]);
  return {
    data: enabled && snapshot?.scope === scope ? snapshot.data : null,
    isPending: enabled && snapshot?.scope !== scope,
    refresh,
  };
}
